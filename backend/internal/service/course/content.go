package course

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/os/gctx"

	"studybridge/internal/service/llm"
)

// 电子课本 AI 整理（异步、只整理一次）
//
//	一份电子课本按文件内容的 SHA-256 记（course_doc），一页一页整理（course_doc_page）：
//	  - 家长点「AI 整理全书」（或上传后自动）时，浏览器从 PDF 里读出每一页的文字（raw）、按规则整理一份（rules），一次交上来；
//	  - 这里排队，一页一页交给大模型整理成结构化内容，存进数据库；模型出错重试两次，还不行就用 rules；
//	  - 整理过的页再也不会交给大模型：同一份文件（哪怕别的家庭上传）、目录标记改了，都直接用存着的；
//	  - 目录、人员名单、插图这类页（rules.pageType 不是 content）不用模型；
//	  - 每一页的材料都存在库里，服务重启后没整理完的接着整理。
//	一课的学习页内容 = 这一课的页按顺序拼起来（Merge）。

// Raw 从电子课本里读出的一页文字：段落（小标题以 \u0000H 开头）+ 课本注释
type Raw struct {
	Paras []string          `json:"paras"`
	Notes map[string]string `json:"notes"`
}

// Hint 这一页属于哪一课
type Hint struct {
	Subject    string `json:"subject"`
	LessonKind string `json:"lesson_kind"`
	UnitTitle  string `json:"unit_title"`
	Title      string `json:"title"`
}

// Content 整理好的内容（与前端 api/course.ts 的 LessonContent 一致）
type Content struct {
	Subject  string            `json:"subject"`
	PageType string            `json:"pageType"`
	Blocks   []map[string]any  `json:"blocks"`
	Notes    map[string]string `json:"notes"`
	// 课本里的阅读提示、学习提示、课后练习要求：不进学习页正文，放到“注意事项”
	Tips    []string `json:"tips,omitempty"`
	Source  string   `json:"source"`
	BuiltOn int64    `json:"built_on"`
}

type pageJob struct {
	sha  string
	page int
}

type queue struct {
	mu   sync.Mutex
	jobs []pageJob
	wake chan struct{}
	once sync.Once
}

var q0 = &queue{wake: make(chan struct{}, 1)}

// QueueLen 整理队列里还有几页（服务监控用）
func QueueLen() int {
	q0.mu.Lock()
	defer q0.mu.Unlock()
	return len(q0.jobs)
}

func push(jobs ...pageJob) {
	q0.mu.Lock()
	seen := map[pageJob]bool{}
	for _, j := range q0.jobs {
		seen[j] = true
	}
	for _, j := range jobs {
		if !seen[j] {
			q0.jobs = append(q0.jobs, j)
			seen[j] = true
		}
	}
	q0.mu.Unlock()
	select {
	case q0.wake <- struct{}{}:
	default:
	}
}

// StartWorker 启动整理队列：先把上次没整理完的页接着排上
func StartWorker() {
	q0.once.Do(func() {
		ctx := gctx.New()
		_, _ = g.Model("course_doc_page").Ctx(ctx).Where("status", "running").Data(g.Map{"status": "queued"}).Update()
		if rows, err := g.Model("course_doc_page").Ctx(ctx).Fields("sha256, page").Where("status", "queued").OrderAsc("modified_on").OrderAsc("page").All(); err == nil {
			var jobs []pageJob
			for _, r := range rows {
				jobs = append(jobs, pageJob{r["sha256"].String(), r["page"].Int()})
			}
			if len(jobs) > 0 {
				g.Log().Info(ctx, "电子课本整理：接着整理上次没完成的 ", len(jobs), " 页")
				push(jobs...)
			}
		}
		go func() {
			for {
				q0.mu.Lock()
				if len(q0.jobs) == 0 {
					q0.mu.Unlock()
					<-q0.wake
					continue
				}
				j := q0.jobs[0]
				q0.mu.Unlock()
				runPage(ctx, j)
				q0.mu.Lock()
				q0.jobs = q0.jobs[1:]
				q0.mu.Unlock()
			}
		}()
	})
}

// PageInput 交上来的一页
type PageInput struct {
	Page  int      `json:"page"`
	Raw   Raw      `json:"raw"`
	Hint  Hint     `json:"hint"`
	Rules *Content `json:"rules"`
}

// ErrOrganized 这份文件交上来的页都已经整理过了
var ErrOrganized = errors.New("这本电子课本已经整理过了，不会重复整理")

const maxAttempts = 3

// Organize 交一份电子课本去整理：只有没整理过的页、整理失败且没超过次数的页会排进队列，其余的跳过。返回排上的页数
func Organize(ctx context.Context, sha string, pageCount int, userID int64, pages []PageInput) (int, error) {
	StartWorker()
	now := time.Now().Unix()
	existing := map[int]string{}
	attempts := map[int]int{}
	if rows, err := g.Model("course_doc_page").Ctx(ctx).Fields("page, status, attempts").Where("sha256", sha).All(); err == nil {
		for _, r := range rows {
			existing[r["page"].Int()], attempts[r["page"].Int()] = r["status"].String(), r["attempts"].Int()
		}
	} else {
		return 0, err
	}
	var jobs []pageJob
	for _, p := range pages {
		if p.Page <= 0 || (pageCount > 0 && p.Page > pageCount) {
			continue
		}
		st, ok := existing[p.Page]
		if ok && (st != "failed" || attempts[p.Page] >= maxAttempts) {
			continue // 整理过（或正在整理）的页不再交给模型
		}
		raw, _ := json.Marshal(p.Raw)
		hint, _ := json.Marshal(p.Hint)
		var rules []byte
		if p.Rules != nil {
			p.Rules.Blocks = ValidBlocks(p.Rules.Blocks)
			p.Rules.Source = "rules"
			if p.Rules.Notes == nil {
				p.Rules.Notes = map[string]string{}
			}
			rules, _ = json.Marshal(p.Rules)
		}
		data := g.Map{"sha256": sha, "page": p.Page, "status": "queued", "raw": clip(string(raw), 200000), "hint": string(hint), "rules": string(rules), "error": "", "modified_on": now}
		if _, err := g.Model("course_doc_page").Ctx(ctx).Data(data).Save(); err != nil {
			return 0, err
		}
		jobs = append(jobs, pageJob{sha, p.Page})
	}
	if len(jobs) == 0 {
		return 0, ErrOrganized
	}
	if _, err := g.Model("course_doc").Ctx(ctx).Data(g.Map{"sha256": sha, "page_count": pageCount, "status": "organizing", "created_by": userID, "created_on": now}).OnDuplicate("status").Save(); err != nil {
		return 0, err
	}
	refreshDoc(ctx, sha)
	push(jobs...)
	return len(jobs), nil
}

// refreshDoc 重新数一下这份文件整理了多少页
func refreshDoc(ctx context.Context, sha string) {
	r, err := g.Model("course_doc_page").Ctx(ctx).Fields("COUNT(*) total, COALESCE(SUM(status = 'done'), 0) done, COALESCE(SUM(status = 'failed'), 0) failed").Where("sha256", sha).One()
	if err != nil || r.IsEmpty() {
		return
	}
	total, done, failed := r["total"].Int(), r["done"].Int(), r["failed"].Int()
	data := g.Map{"total": total, "done": done, "failed": failed}
	switch {
	case done+failed < total:
		data["status"] = "organizing"
	case failed > 0:
		data["status"], data["finished_on"] = "partial", time.Now().Unix()
	default:
		data["status"], data["finished_on"] = "done", time.Now().Unix()
	}
	_, _ = g.Model("course_doc").Ctx(ctx).Where("sha256", sha).Data(data).Update()
}

func runPage(ctx context.Context, j pageJob) {
	where := g.Map{"sha256": j.sha, "page": j.page}
	row, err := g.Model("course_doc_page").Ctx(ctx).Where(where).One()
	if err != nil || row.IsEmpty() || row["status"].String() != "queued" {
		return
	}
	_, _ = g.Model("course_doc_page").Ctx(ctx).Where(where).Data(g.Map{"status": "running", "attempts": row["attempts"].Int() + 1}).Update()
	var raw Raw
	var hint Hint
	var rules *Content
	_ = json.Unmarshal([]byte(row["raw"].String()), &raw)
	_ = json.Unmarshal([]byte(row["hint"].String()), &hint)
	if s := row["rules"].String(); s != "" {
		_ = json.Unmarshal([]byte(s), &rules)
	}
	c, err := buildPage(ctx, j.page, raw, hint, rules)
	data := g.Map{"modified_on": time.Now().Unix()}
	if err != nil {
		data["status"], data["error"] = "failed", clip(err.Error(), 250)
	} else {
		b, _ := json.Marshal(c)
		data["status"], data["content"], data["error"] = "done", string(b), ""
		data["raw"], data["rules"] = nil, nil // 整理好了，原始材料不用留着
	}
	if _, err := g.Model("course_doc_page").Ctx(ctx).Where(where).Data(data).Update(); err != nil {
		g.Log().Warning(ctx, "save doc page:", err)
	}
	refreshDoc(ctx, j.sha)
}

func clip(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}

func buildPage(ctx context.Context, page int, raw Raw, hint Hint, rules *Content) (*Content, error) {
	if rules != nil && rules.PageType != "" && rules.PageType != "content" {
		return rules, nil
	}
	if len(raw.Paras) == 0 {
		if rules != nil {
			return rules, nil
		}
		return &Content{Subject: hint.Subject, PageType: "empty", Blocks: []map[string]any{}, Notes: map[string]string{}, Source: "rules", BuiltOn: time.Now().Unix()}, nil
	}
	var lastErr error
	for try := 0; try < 2; try++ {
		c, err := buildAI(ctx, page, raw, hint)
		if err == nil {
			return c, nil
		}
		lastErr = err
		if errors.Is(err, llm.ErrNoProvider) {
			break
		}
		time.Sleep(2 * time.Second)
	}
	g.Log().Info(ctx, "电子课本第 ", page, " 页改用规则整理：", lastErr)
	if rules != nil {
		return rules, nil
	}
	return nil, lastErr
}

const heading = "\u0000H"

var contentSystem = `你在帮小学生整理电子课本里的一页，输入是从 PDF 读出的文字（顺序可能有点乱，可能夹着页码、页眉、插图说明）。
把它整理成学习页用的结构化内容，只输出一个 JSON 对象：{"blocks":[...],"tips":["..."]}。block 只能是这几种：
{"t":"heading","text":"小标题"}
{"t":"poem","title":"诗题","author":"作者","lines":["一行","一行"]}   —— 古诗、儿歌、识字韵文按行
{"t":"para","text":"一段"}                                            —— 语文文章按自然段
{"t":"sentence","text":"英文句子","speaker":"说话人或空","zh":""}     —— 英语一句一块
{"t":"math","no":"题号或空","text":"题目","sub":false}                 —— 数学一题一块，（1）这类小题 sub=true
要求：
- 只保留课本正文，去掉页码、页眉页脚、出版信息、版权说明；不要加入课本里没有的内容，不要改写原文。
- 圈码注释（①②）保留在原位置。
- 这一页如果从上一页接着写，开头那段照原样保留，不要补全。
- 语文按诗 / 文整理；数学算式照原样写，分数写成 a/b；英语保持原句。
- 课本里给学生的提示和要求不是正文，不要放进 blocks，原样放进 tips：阅读提示、学习提示、泡泡框里的提问、课后练习
  （比如“用较快的速度默读课文，记下所用的时间。”“朗读课文。背诵第 2 自然段。”“说说……”）；没有就给空数组。
- 数学的题目本身就是正文，照常放进 blocks。`

func buildAI(ctx context.Context, page int, raw Raw, hint Hint) (*Content, error) {
	var b strings.Builder
	for _, p := range raw.Paras {
		if strings.HasPrefix(p, heading) {
			b.WriteString("【小标题】" + strings.TrimPrefix(p, heading) + "\n")
		} else {
			b.WriteString(p + "\n")
		}
	}
	user := fmt.Sprintf("学科：%s\n单元：%s\n这一页属于：%s（%s）\nPDF 第 %d 页\n\n课本文字：\n%s", map[string]string{"chinese": "语文", "math": "数学", "english": "英语"}[hint.Subject], hint.UnitTitle, hint.Title, hint.LessonKind, page, clip(b.String(), 6000))
	res, err := llm.Chat(ctx, llm.Request{Scene: "course_content", System: contentSystem, Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 4000, JSON: true, Timeout: 5 * time.Minute})
	if err != nil {
		return nil, err
	}
	var out struct {
		Blocks []map[string]any `json:"blocks"`
		Tips   []string         `json:"tips"`
	}
	if err := llm.DecodeJSON(res.Text, &out); err != nil {
		return nil, errors.New("模型返回的格式不对")
	}
	blocks := ValidBlocks(out.Blocks)
	var tips []string
	for _, t := range out.Tips {
		if t = strings.TrimSpace(t); t != "" {
			tips = append(tips, t)
		}
	}
	if len(blocks) == 0 && len(tips) == 0 {
		return nil, errors.New("模型没有整理出内容")
	}
	notes := raw.Notes
	if notes == nil {
		notes = map[string]string{}
	}
	return &Content{Subject: hint.Subject, PageType: "content", Blocks: blocks, Notes: notes, Tips: tips, Source: "ai", BuiltOn: time.Now().Unix()}, nil
}

// PageState 一份文件里每一页的状态
type PageState struct {
	Page    int      `json:"page"`
	Status  string   `json:"status"`
	Content *Content `json:"-"`
}

// Pages 读这份文件 from~to 页的整理结果
func Pages(ctx context.Context, sha string, from, to int) ([]PageState, error) {
	rows, err := g.Model("course_doc_page").Ctx(ctx).Fields("page, status, content").Where("sha256", sha).WhereBetween("page", from, to).OrderAsc("page").All()
	if err != nil {
		return nil, err
	}
	out := make([]PageState, 0, len(rows))
	for _, r := range rows {
		ps := PageState{Page: r["page"].Int(), Status: r["status"].String()}
		if s := r["content"].String(); s != "" && ps.Status == "done" {
			_ = json.Unmarshal([]byte(s), &ps.Content)
		}
		out = append(out, ps)
	}
	return out, nil
}

// Merge 把一课的几页拼成一份学习页内容：上一页最后一段没写完（没有句末标点）就和下一页第一段接起来
func Merge(pages []PageState) *Content {
	out := &Content{PageType: "", Blocks: []map[string]any{}, Notes: map[string]string{}}
	for _, p := range pages {
		c := p.Content
		if c == nil {
			continue
		}
		if out.Subject == "" {
			out.Subject = c.Subject
		}
		if c.BuiltOn > out.BuiltOn {
			out.BuiltOn = c.BuiltOn
		}
		if out.Source != "ai" {
			out.Source = c.Source
		}
		if c.PageType != "content" {
			if out.PageType == "" {
				out.PageType = c.PageType
			}
			continue
		}
		out.PageType = "content"
		for k, v := range c.Notes {
			out.Notes[k] = v
		}
		out.Tips = append(out.Tips, c.Tips...)
		for i, b := range c.Blocks {
			// 已经整理好的页里混进来的提示（以前整理的、或按规则整理的）：挪到注意事项
			if c.Subject != "math" && b["t"] == "para" && IsTip(fmt.Sprint(b["text"])) {
				out.Tips = append(out.Tips, strings.TrimSpace(fmt.Sprint(b["text"])))
				continue
			}
			if i == 0 && len(out.Blocks) > 0 {
				last := out.Blocks[len(out.Blocks)-1]
				lt, bt := fmt.Sprint(last["text"]), fmt.Sprint(b["text"])
				if last["t"] == "para" && b["t"] == "para" && lt != "" && !strings.ContainsAny(lastRune(lt), "。！？”…；：") {
					last["text"] = lt + bt
					continue
				}
			}
			out.Blocks = append(out.Blocks, b)
		}
	}
	if out.PageType == "" {
		out.PageType = "empty"
	}
	return out
}

// 课本里给学生的提示 / 要求（不是课文）：开头是提示类标记，或者是“默读课文”“说一说”这类学习要求的短句
var (
	tipHead = regexp.MustCompile(`^\s*(阅读提示|学习提示|提示[:：]|小贴士|交流平台|◎|★|☆)`)
	tipWord = regexp.MustCompile(`默读课文|朗读课文|背诵课文|复述课文|背诵第|默读第|读课文|读了课文|读一读|说一说|(^|[。！？\s])说说|想一想|议一议|找一找|圈一圈|画一画|写一写|抄一抄|记下所用的时间|阅读视域|连词成句|一个字一个字地读|边读边|联系上下文|和同学交流|与同学交流|你还知道|课文中|课文里`)
)

// IsTip 这一段是不是课本给学生的提示 / 学习要求
func IsTip(text string) bool {
	t := strings.TrimSpace(text)
	if t == "" || utf8.RuneCountInString(t) > 160 {
		return false
	}
	if tipHead.MatchString(t) {
		return true
	}
	// 人物对话（某某说：“……”）里也可能出现“想一想”，不算
	if strings.Contains(t, "：“") || strings.Contains(t, ":“") {
		return false
	}
	return tipWord.MatchString(t)
}

func lastRune(s string) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) == 0 {
		return ""
	}
	return string(r[len(r)-1])
}

// ValidBlocks 只留下格式正确的块，字段补齐
func ValidBlocks(in []map[string]any) []map[string]any {
	str := func(m map[string]any, k string) string { return strings.TrimSpace(g.NewVar(m[k]).String()) }
	out := []map[string]any{}
	for _, b := range in {
		switch str(b, "t") {
		case "heading":
			if t := str(b, "text"); t != "" {
				out = append(out, map[string]any{"t": "heading", "text": t})
			}
		case "para":
			if t := str(b, "text"); t != "" {
				out = append(out, map[string]any{"t": "para", "text": t})
			}
		case "poem":
			var lines []string
			for _, l := range g.NewVar(b["lines"]).Strings() {
				if l = strings.TrimSpace(l); l != "" {
					lines = append(lines, l)
				}
			}
			if len(lines) > 0 {
				out = append(out, map[string]any{"t": "poem", "title": str(b, "title"), "author": str(b, "author"), "lines": lines})
			}
		case "sentence":
			if t := str(b, "text"); t != "" {
				out = append(out, map[string]any{"t": "sentence", "text": t, "speaker": str(b, "speaker"), "zh": str(b, "zh")})
			}
		case "math":
			if t := str(b, "text"); t != "" {
				out = append(out, map[string]any{"t": "math", "no": str(b, "no"), "text": t, "sub": g.NewVar(b["sub"]).Bool()})
			}
		}
	}
	return out
}
