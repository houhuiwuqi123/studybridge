package course

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/os/gctx"

	"studybridge/internal/service/llm"
)

// 讲一讲：大模型把一课备成一节“白板课”
//
//	本课要点（这一课的知识库）+ 讲稿（小节 → 步骤：讲解词 + 板书元素 + 停下来的提问）
//	讲稿按 talk_key 存（course_talk），同一份电子课本的同一段页码 / 同一课只备一次；
//	讲稿里的情境图（image）备好课以后在后台一张张画，画好写回讲稿（没有能画图的模型就一直是占位）

// TalkVersion 讲稿格式 / 提示词改了就加一，老讲稿自动作废重备
const TalkVersion = 1

type TalkPoint struct {
	Title  string `json:"title"`
	Detail string `json:"detail"`
}

type TalkLine struct {
	Speaker string `json:"speaker,omitempty"`
	En      string `json:"en"`
	Zh      string `json:"zh,omitempty"`
}

type TalkBar struct {
	Label string `json:"label"`
	Parts int    `json:"parts"`
}

type TalkBrace struct {
	Bar  int    `json:"bar"`
	From int    `json:"from"`
	To   int    `json:"to"`
	Text string `json:"text"`
}

type TalkAxis struct {
	From float64 `json:"from"`
	To   float64 `json:"to"`
	Step float64 `json:"step"`
}

type TalkMark struct {
	At   float64 `json:"at"`
	Text string  `json:"text"`
}

type TalkJump struct {
	From float64 `json:"from"`
	To   float64 `json:"to"`
	Text string  `json:"text"`
}

type TalkGroup struct {
	Emoji string `json:"emoji"`
	Count int    `json:"count"`
}

// TalkEl 板书上的一个元素（t 决定用哪些字段）
type TalkEl struct {
	T      string            `json:"t"`
	Text   string            `json:"text,omitempty"`
	Size   string            `json:"size,omitempty"`
	Mark   []string          `json:"mark,omitempty"`
	Circle []string          `json:"circle,omitempty"`
	Lines  []string          `json:"lines,omitempty"`
	Title  string            `json:"title,omitempty"`
	Author string            `json:"author,omitempty"`
	Dialog []TalkLine        `json:"dialog,omitempty"`
	Op     string            `json:"op,omitempty"`
	A      string            `json:"a,omitempty"`
	B      string            `json:"b,omitempty"`
	Bars   []TalkBar         `json:"bars,omitempty"`
	Braces []TalkBrace       `json:"braces,omitempty"`
	Unit   string            `json:"unit,omitempty"`
	Axis   *TalkAxis         `json:"axis,omitempty"`
	Marks  []TalkMark        `json:"marks,omitempty"`
	Jumps  []TalkJump        `json:"jumps,omitempty"`
	Shape  string            `json:"shape,omitempty"`
	Labels map[string]string `json:"labels,omitempty"`
	Groups []TalkGroup       `json:"groups,omitempty"`
	Head   []string          `json:"head,omitempty"`
	Rows   [][]string        `json:"rows,omitempty"`
	Items  []string          `json:"items,omitempty"`
	Prompt string            `json:"prompt,omitempty"`
	Alt    string            `json:"alt,omitempty"`
	URL    string            `json:"url,omitempty"`
	// 图：pending 等着画 / done 画好了 / none 没有能画图的模型 / failed 画失败了
	Status string `json:"status,omitempty"`
}

// TalkAsk 讲完这一步停下来问孩子
type TalkAsk struct {
	Type    string   `json:"type"` // choice / fill / say
	Q       string   `json:"q"`
	Options []string `json:"options,omitempty"`
	// choice：正确选项的原文（一项）；fill：可以接受的答案
	Answer  []string `json:"answer,omitempty"`
	Explain string   `json:"explain,omitempty"`
	Sample  string   `json:"sample,omitempty"`
	Lang    string   `json:"lang,omitempty"`
}

type TalkStep struct {
	Say  string   `json:"say"`
	Show []TalkEl `json:"show"`
	Ask  *TalkAsk `json:"ask,omitempty"`
	Page int      `json:"page,omitempty"`
}

type TalkSection struct {
	Title string     `json:"title"`
	Steps []TalkStep `json:"steps"`
}

// Talk 一节课
type Talk struct {
	Subject  string        `json:"subject"`
	Title    string        `json:"title"`
	Goal     string        `json:"goal"`
	Points   []TalkPoint   `json:"points"`
	Mistakes []string      `json:"mistakes"`
	Sections []TalkSection `json:"sections"`
	BuiltOn  int64         `json:"built_on"`
}

// TalkInput 备课用的材料
type TalkInput struct {
	Subject     string
	Grade       int
	Term        int
	BookTitle   string
	UnitNo      string
	UnitTitle   string
	UnitGoal    string
	LessonNo    string
	LessonTitle string
	LessonKind  string
	Author      string
	// Material 课本内容（按页写好“【第 N 页】”）；没有电子课本时为空，只按知识点讲
	Material string
	PageFrom int
	PageTo   int
	Points   []Point
}

// ---------------------------------------------------------------- 材料

// PagesMaterial 电子课本几页整理好的内容 → 备课材料（每页前面标上 PDF 页码）
func PagesMaterial(pages []PageState) string {
	var b strings.Builder
	for _, p := range pages {
		if p.Content == nil || p.Content.PageType != "content" {
			continue
		}
		text := ContentPlain(p.Content)
		if strings.TrimSpace(text) == "" {
			continue
		}
		fmt.Fprintf(&b, "【第 %d 页】\n%s\n", p.Page, text)
	}
	return b.String()
}

// ContentPlain 整理好的一页 → 纯文字
func ContentPlain(c *Content) string {
	var b strings.Builder
	str := func(m map[string]any, k string) string { s, _ := m[k].(string); return strings.TrimSpace(s) }
	for _, x := range c.Blocks {
		switch str(x, "t") {
		case "heading":
			b.WriteString("【" + str(x, "text") + "】\n")
		case "poem":
			if t := str(x, "title"); t != "" {
				b.WriteString(t + "\n")
			}
			if a := str(x, "author"); a != "" {
				b.WriteString(a + "\n")
			}
			if ls, ok := x["lines"].([]any); ok {
				for _, l := range ls {
					if s, ok := l.(string); ok {
						b.WriteString(s + "\n")
					}
				}
			}
		case "sentence":
			if sp := str(x, "speaker"); sp != "" {
				b.WriteString(sp + ": ")
			}
			b.WriteString(str(x, "text") + "\n")
		case "math":
			if no := str(x, "no"); no != "" {
				b.WriteString(no + " ")
			}
			b.WriteString(str(x, "text") + "\n")
		default:
			b.WriteString(str(x, "text") + "\n")
		}
	}
	for k, v := range c.Notes {
		b.WriteString("注释" + k + "：" + v + "\n")
	}
	for _, t := range c.Tips {
		b.WriteString("课本提示：" + t + "\n")
	}
	return b.String()
}

// ---------------------------------------------------------------- 存取

// TalkRow course_talk 的一行
type TalkRow struct {
	Status     string
	Talk       *Talk
	Error      string
	ModifiedOn int64
}

// staleAfter 备课中的记录多久没动静就当作失败（服务重启过）
const staleAfter = 6 * time.Minute

// LoadTalk 读讲稿；没有返回 nil
func LoadTalk(ctx context.Context, key string) (*TalkRow, error) {
	row, err := g.Model("course_talk").Ctx(ctx).Where("talk_key", key).One()
	if err != nil || row.IsEmpty() {
		return nil, err
	}
	out := &TalkRow{Status: row["status"].String(), Error: row["error"].String(), ModifiedOn: row["modified_on"].Int64()}
	if out.Status == "working" && time.Since(time.Unix(out.ModifiedOn, 0)) > staleAfter && !inFlight(key) {
		out.Status, out.Error = "failed", "上次备课被打断了"
	}
	if s := row["talk"].String(); s != "" {
		var t Talk
		if json.Unmarshal([]byte(s), &t) == nil {
			out.Talk = &t
		}
	}
	return out, nil
}

var (
	makingMu sync.Mutex
	making   = map[string]chan struct{}{}
)

func inFlight(key string) bool {
	makingMu.Lock()
	defer makingMu.Unlock()
	_, ok := making[key]
	return ok
}

// MakeTalk 备课：已经在备的（别人刚点的）就等它备完；备好存进 course_talk 并在后台开始画图
func MakeTalk(ctx context.Context, key string, in TalkInput, userID, childID int64) (*Talk, error) {
	makingMu.Lock()
	if ch, ok := making[key]; ok {
		makingMu.Unlock()
		select {
		case <-ch:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
		row, err := LoadTalk(ctx, key)
		if err != nil {
			return nil, err
		}
		if row == nil || row.Status != "done" || row.Talk == nil {
			msg := "备课没有成功，请再试一次"
			if row != nil && row.Error != "" {
				msg = row.Error
			}
			return nil, errors.New(msg)
		}
		return row.Talk, nil
	}
	ch := make(chan struct{})
	making[key] = ch
	makingMu.Unlock()
	defer func() {
		makingMu.Lock()
		delete(making, key)
		makingMu.Unlock()
		close(ch)
	}()

	now := time.Now().Unix()
	if _, err := g.Model("course_talk").Ctx(ctx).Data(g.Map{"talk_key": key, "status": "working", "error": "", "created_by": userID, "created_on": now, "modified_on": now}).Save(); err != nil {
		return nil, err
	}
	t, model, err := buildTalk(ctx, in, childID)
	if err != nil {
		_, _ = g.Model("course_talk").Ctx(ctx).Where("talk_key", key).Data(g.Map{"status": "failed", "error": clip(err.Error(), 250), "modified_on": time.Now().Unix()}).Update()
		return nil, err
	}
	if _, err := g.Model("course_talk").Ctx(ctx).Where("talk_key", key).Data(g.Map{"status": "done", "talk": mustJSON(t), "model": clip(model, 64), "error": "", "modified_on": time.Now().Unix()}).Update(); err != nil {
		return nil, err
	}
	if hasPendingImage(t) {
		go drawTalkImages(key, childID)
	}
	return t, nil
}

func mustJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

// ---------------------------------------------------------------- 备课（调大模型）

var talkSystem = `你是一位特别会讲课的小学老师，要把课本里的一课备成一节“白板课”：你一边讲（讲解词会用语音读出来），一边在白板上写板书、画图；讲到关键处停下来问孩子，孩子也可以随时举手提问。

只输出一个 JSON 对象：
{"title":"这节课的标题","goal":"一句话：学完能做到什么","points":[{"title":"要点","detail":"一两句解释"}],"mistakes":["容易错的地方"],"sections":[{"title":"小节标题","steps":[{"say":"讲解词","show":[板书元素],"ask":提问（可省略）,"page":PDF页码（可省略）}]}]}

板书元素（每一步 0~3 个）只能是这几种：
{"t":"text","text":"板书文字","size":"title|big|normal|small","mark":["要用荧光笔划出的词"],"circle":["要圈出来的词"]}
{"t":"calc","lines":["算式，一步一行"]}            —— 分数写成 3/4，乘除号用 × ÷
{"t":"vertical","op":"+","a":"356","b":"127"}      —— 竖式：op 只能是 + - ×，两个整数，结果由程序算
{"t":"bars","bars":[{"label":"小明","parts":3},{"label":"小红","parts":5}],"unit":"1份表示4个","braces":[{"bar":1,"from":3,"to":5,"text":"多8个"}]}
                                                   —— 线段图：每条线段分几份（同样长的一份代表同样多）；braces 在第 bar 条（从 0 数）线段的第 from 份到第 to 份下面画大括号
{"t":"numberline","from":0,"to":10,"step":1,"marks":[{"at":3,"text":"3"}],"jumps":[{"from":0,"to":3,"text":"+3"}]}
                                                   —— 数轴：刻度不超过 20 格；jumps 画成从 from 跳到 to 的弧线
{"t":"shape","shape":"rect|square|triangle|circle|parallelogram|trapezoid|cuboid|cube","labels":{"w":"6厘米","h":"4厘米"},"text":"图下的说明"}
                                                   —— 几何图形：labels 标在边上（w 底边或长，h 高或宽，r 半径，top 梯形上底，d 长方体的高）
{"t":"objects","groups":[{"emoji":"🍎","count":4},{"emoji":"🍎","count":4}],"text":"2 盘，每盘 4 个"}
                                                   —— 摆实物，一共不超过 30 个
{"t":"table","head":["列名"],"rows":[["格子"]]}
{"t":"flow","items":["起因","经过","结果"],"text":"说明"}  —— 方框加箭头：结构、顺序、关系
{"t":"poem","title":"诗题","author":"作者","lines":["一句一行"]}
{"t":"en","dialog":[{"speaker":"说话人","en":"英文原句","zh":"中文意思"}]}
{"t":"image","prompt":"画面描述","alt":"图注"}    —— 情境插图：整节课最多 2 张，只描述画面（人物、场景、物品、动作），不能要求画里出现文字、数字、算式

提问（ask）：讲完这一步停下来问孩子，三种：
{"type":"choice","q":"问题","options":["选项","选项","选项"],"answer":"正确选项的原文","explain":"为什么"}
{"type":"fill","q":"问题","answer":["可以接受的答案"],"explain":"为什么"}   —— 答案要短（一个数、一个词）
{"type":"say","q":"请孩子说一说的要求","sample":"参考说法","lang":"zh 或 en"}

怎么上这节课：
- 讲给 %s 的孩子听：讲解词像老师当面说话，亲切、口语、短句，每步 1~3 句、不超过 80 字；讲解词不要念板书，板书只写关键词、算式和图。
- 先抛问题再讲道理：从生活里的情境或一个小疑问开始，让孩子先想、先猜，再一步步讲清楚“为什么”，不要直接给结论。全课提问 3~5 次，要能引人思考，不要只问记忆题。
- 只依据给你的课本内容和知识点来讲，例题、数据用课本里的，可以补 1 道同类的变式题；不要编造课本里没有的事实；不要提页码、版权、出版信息。
- 3~5 个小节、一共 8~16 步；最后一个小节做总结：回顾要点、提醒易错点。
- 讲到课本某一页的内容时，用 page 标出那一页的 PDF 页码（材料里“【第 N 页】”的 N）。
- points 是这一课的知识库：3~6 条，覆盖这一课全部重要知识，学完能拿它复习；mistakes 0~4 条。
- 所有算式、答案必须正确：写之前自己验算一遍。`

var talkSubjectRules = map[string]string{
	"math": `数学：每个新知识都要配图讲道理——数量关系用线段图（bars），数的大小和加减用数轴（numberline），低年级多用实物（objects），图形用 shape，计算过程用 calc 或竖式（vertical）。
讲例题按“读题 → 找出知道什么、要求什么 → 画图分析 → 列式计算 → 检验”的顺序，画图要和题里的数量一致。`,
	"english": `英语：用一个贴近生活的情境把这一课的对话、句型串起来；课文对话用 en 写上板书（en 必须是课本原句）。讲解词用中文，带出的英文单词和句子原样写英文。
重点句型用 text 写出来并 mark；至少 2 次 say 提问让孩子开口说英语（lang 用 en），sample 给出可以照着说的英文。`,
	"chinese": `语文：古诗、儿歌把原文用 poem 写上板书；现代文不要整篇抄，只摘关键句。讲清楚写了什么、怎么写的、为什么这样写（结构用 flow），挑重点字词讲（text + circle）；最后给朗读或背诵的方法。`,
	"oral":    `口语交际：这节课是练“说”的。先用情境讲清楚要说什么、怎样说清楚、怎样听别人说（要点用 flow 或 text），再给一段示范说法；然后至少 3 次 say 提问让孩子自己说（lang 用 zh），要求一次比一次高。`,
	"writing": `习作：讲清楚写什么、按什么顺序写（flow）、怎样写具体（举一两个好句子），最后用 say 让孩子先口头说一说打算怎么写。`,
}

var kindLabel = map[string]string{"text": "课文", "poem": "古诗文", "oral": "口语交际", "writing": "习作", "garden": "语文园地", "reading": "阅读", "part": "部分", "practice": "练习"}
var subjectLabel = map[string]string{"chinese": "语文", "math": "数学", "english": "英语"}

func gradeText(grade int) string {
	names := []string{"", "一", "二", "三", "四", "五", "六", "七", "八", "九"}
	if grade >= 1 && grade < len(names) {
		return names[grade] + "年级"
	}
	return "小学"
}

func talkRules(in TalkInput) string {
	if in.Subject == "chinese" {
		if r, ok := talkSubjectRules[in.LessonKind]; ok {
			return r
		}
	}
	return talkSubjectRules[in.Subject]
}

func buildTalk(ctx context.Context, in TalkInput, childID int64) (*Talk, string, error) {
	sys := fmt.Sprintf(talkSystem, gradeText(in.Grade)) + "\n\n" + talkRules(in)
	var b strings.Builder
	term := map[int]string{1: "上册", 2: "下册"}[in.Term]
	fmt.Fprintf(&b, "学科：%s；%s%s《%s》\n", subjectLabel[in.Subject], gradeText(in.Grade), term, in.BookTitle)
	fmt.Fprintf(&b, "单元：%s %s", in.UnitNo, in.UnitTitle)
	if in.UnitGoal != "" {
		fmt.Fprintf(&b, "（单元要点：%s）", strings.TrimSuffix(in.UnitGoal, "（参考）"))
	}
	b.WriteString("\n")
	if in.LessonTitle != "" {
		fmt.Fprintf(&b, "这节课：%s %s", in.LessonNo, in.LessonTitle)
		if l := kindLabel[in.LessonKind]; l != "" {
			b.WriteString("（" + l + "）")
		}
		if in.Author != "" {
			b.WriteString(" 作者：" + in.Author)
		}
		b.WriteString("\n")
	} else {
		b.WriteString("这节课：整个单元的导学\n")
	}
	if len(in.Points) > 0 {
		b.WriteString("知识点：\n")
		for _, p := range in.Points {
			fmt.Fprintf(&b, "- %s", p.Title)
			if p.Detail != "" {
				b.WriteString("：" + p.Detail)
			}
			if len(p.Items) > 0 {
				b.WriteString("（" + strings.Join(p.Items, "、") + "）")
			}
			b.WriteString("\n")
		}
	}
	if strings.TrimSpace(in.Material) != "" {
		b.WriteString("\n课本内容：\n" + clip(in.Material, 9000))
	} else {
		b.WriteString("\n课本内容：（没有电子课本的内容，只按课题和知识点来讲；不要写 page）")
	}
	var lastErr error
	for try := 0; try < 2; try++ {
		res, err := llm.Chat(ctx, llm.Request{Scene: "course_talk", ChildID: childID, System: sys, Messages: []llm.Message{{Role: "user", Content: b.String()}}, MaxTokens: 8000, JSON: true})
		if err != nil {
			if errors.Is(err, llm.ErrNoProvider) {
				return nil, "", errors.New("还没有配置大模型：请管理员在「AI 模型管理」里添加并填好 API Key")
			}
			lastErr = err
			continue
		}
		var raw map[string]any
		if err := llm.DecodeJSON(res.Text, &raw); err != nil {
			lastErr = errors.New("老师备的课格式不对")
			continue
		}
		t := NormalizeTalk(raw, in, llm.ImageProvider(ctx) != nil)
		if t == nil {
			lastErr = errors.New("老师没有备出内容")
			continue
		}
		t.Subject = in.Subject
		t.BuiltOn = time.Now().Unix()
		return t, res.Model, nil
	}
	return nil, "", lastErr
}

// ---------------------------------------------------------------- 讲稿清理：只留格式对的，数量、长度都限制住

func jstr(m map[string]any, k string) string {
	switch v := m[k].(type) {
	case string:
		return strings.TrimSpace(v)
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	}
	return ""
}

func jnum(m map[string]any, k string) (float64, bool) {
	switch v := m[k].(type) {
	case float64:
		return v, true
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
		return f, err == nil
	}
	return 0, false
}

func jarr(m map[string]any, k string) []any {
	a, _ := m[k].([]any)
	return a
}

func jobj(v any) map[string]any {
	m, _ := v.(map[string]any)
	return m
}

func jstrs(v any, max, n int) []string {
	var out []string
	switch x := v.(type) {
	case string:
		if s := strings.TrimSpace(x); s != "" {
			out = append(out, clip(s, n))
		}
	case float64:
		out = append(out, strconv.FormatFloat(x, 'f', -1, 64))
	case []any:
		for _, it := range x {
			if len(out) >= max {
				break
			}
			switch s := it.(type) {
			case string:
				if s = strings.TrimSpace(s); s != "" {
					out = append(out, clip(s, n))
				}
			case float64:
				out = append(out, strconv.FormatFloat(s, 'f', -1, 64))
			}
		}
	}
	return out
}

var digitsRe = regexp.MustCompile(`^\d{1,7}$`)

// NormalizeTalk 大模型给的 JSON → 讲稿；一步都没有返回 nil
func NormalizeTalk(raw map[string]any, in TalkInput, canDraw bool) *Talk {
	t := &Talk{Title: clip(jstr(raw, "title"), 40), Goal: clip(jstr(raw, "goal"), 80), Points: []TalkPoint{}, Mistakes: []string{}}
	if t.Title == "" {
		t.Title = in.LessonTitle
	}
	for _, x := range jarr(raw, "points") {
		if m := jobj(x); m != nil && len(t.Points) < 8 {
			if ti := clip(jstr(m, "title"), 40); ti != "" {
				t.Points = append(t.Points, TalkPoint{Title: ti, Detail: clip(jstr(m, "detail"), 160)})
			}
		}
	}
	t.Mistakes = jstrs(raw["mistakes"], 6, 120)
	if t.Mistakes == nil {
		t.Mistakes = []string{}
	}
	images, steps := 0, 0
	for _, sx := range jarr(raw, "sections") {
		sm := jobj(sx)
		if sm == nil || len(t.Sections) >= 8 {
			continue
		}
		sec := TalkSection{Title: clip(jstr(sm, "title"), 30)}
		for _, stx := range jarr(sm, "steps") {
			st := jobj(stx)
			if st == nil || steps >= 24 {
				continue
			}
			step := TalkStep{Say: clip(jstr(st, "say"), 220), Show: []TalkEl{}}
			for _, ex := range jarr(st, "show") {
				if len(step.Show) >= 4 {
					break
				}
				el := normEl(jobj(ex))
				if el == nil {
					continue
				}
				if el.T == "image" {
					if images >= 2 {
						continue
					}
					images++
					el.Status = "none"
					if canDraw {
						el.Status = "pending"
					}
				}
				step.Show = append(step.Show, *el)
			}
			step.Ask = normAsk(jobj(st["ask"]))
			if p, ok := jnum(st, "page"); ok && in.PageFrom > 0 && int(p) >= in.PageFrom && int(p) <= in.PageTo {
				step.Page = int(p)
			}
			if step.Say == "" && len(step.Show) == 0 && step.Ask == nil {
				continue
			}
			sec.Steps = append(sec.Steps, step)
			steps++
		}
		if len(sec.Steps) > 0 {
			t.Sections = append(t.Sections, sec)
		}
	}
	if steps == 0 {
		return nil
	}
	return t
}

// keepIn 只留在 text 里出现过的词（荧光笔、圈词要能在板书上找到）
func keepIn(text string, words []string) []string {
	var out []string
	for _, w := range words {
		if w != "" && strings.Contains(text, w) {
			out = append(out, w)
		}
	}
	return out
}

func normEl(m map[string]any) *TalkEl {
	if m == nil {
		return nil
	}
	el := &TalkEl{T: jstr(m, "t")}
	switch el.T {
	case "text":
		el.Text = clip(jstr(m, "text"), 140)
		if el.Text == "" {
			return nil
		}
		el.Size = jstr(m, "size")
		if el.Size != "title" && el.Size != "big" && el.Size != "small" {
			el.Size = "normal"
		}
		el.Mark = keepIn(el.Text, jstrs(m["mark"], 4, 30))
		el.Circle = keepIn(el.Text, jstrs(m["circle"], 4, 20))
	case "calc":
		el.Lines = jstrs(m["lines"], 8, 60)
		if len(el.Lines) == 0 {
			return nil
		}
	case "vertical":
		el.Op = strings.NewReplacer("x", "×", "X", "×", "*", "×", "－", "-", "＋", "+").Replace(jstr(m, "op"))
		el.A, el.B = jstr(m, "a"), jstr(m, "b")
		if (el.Op != "+" && el.Op != "-" && el.Op != "×") || !digitsRe.MatchString(el.A) || !digitsRe.MatchString(el.B) {
			return nil
		}
		a, _ := strconv.Atoi(el.A)
		b, _ := strconv.Atoi(el.B)
		if el.Op == "-" && a < b {
			return nil
		}
		if el.Op == "×" && len(el.B) > 3 {
			return nil
		}
	case "bars":
		for _, x := range jarr(m, "bars") {
			bm := jobj(x)
			if bm == nil || len(el.Bars) >= 4 {
				continue
			}
			n, _ := jnum(bm, "parts")
			if n < 1 || n > 12 {
				continue
			}
			el.Bars = append(el.Bars, TalkBar{Label: clip(jstr(bm, "label"), 8), Parts: int(n)})
		}
		if len(el.Bars) == 0 {
			return nil
		}
		el.Unit = clip(jstr(m, "unit"), 24)
		for _, x := range jarr(m, "braces") {
			bm := jobj(x)
			if bm == nil || len(el.Braces) >= 3 {
				continue
			}
			bi, _ := jnum(bm, "bar")
			from, _ := jnum(bm, "from")
			to, _ := jnum(bm, "to")
			i := int(bi)
			if i < 0 || i >= len(el.Bars) || from < 0 || to <= from || int(to) > el.Bars[i].Parts {
				continue
			}
			el.Braces = append(el.Braces, TalkBrace{Bar: i, From: int(from), To: int(to), Text: clip(jstr(bm, "text"), 16)})
		}
	case "numberline":
		src := m
		if ax := jobj(m["axis"]); ax != nil {
			src = ax
		}
		from, ok1 := jnum(src, "from")
		to, ok2 := jnum(src, "to")
		step, ok3 := jnum(src, "step")
		if !ok3 || step <= 0 {
			step = 1
		}
		if !ok1 || !ok2 || to <= from || (to-from)/step > 20 || (to-from)/step < 2 || math.IsNaN(step) {
			return nil
		}
		el.Axis = &TalkAxis{From: from, To: to, Step: step}
		for _, x := range jarr(m, "marks") {
			mm := jobj(x)
			if at, ok := jnum(mm, "at"); mm != nil && ok && at >= from && at <= to && len(el.Marks) < 10 {
				el.Marks = append(el.Marks, TalkMark{At: at, Text: clip(jstr(mm, "text"), 10)})
			}
		}
		for _, x := range jarr(m, "jumps") {
			jm := jobj(x)
			if jm == nil || len(el.Jumps) >= 8 {
				continue
			}
			a, ok1 := jnum(jm, "from")
			b, ok2 := jnum(jm, "to")
			if ok1 && ok2 && a != b && a >= from && a <= to && b >= from && b <= to {
				el.Jumps = append(el.Jumps, TalkJump{From: a, To: b, Text: clip(jstr(jm, "text"), 10)})
			}
		}
	case "shape":
		el.Shape = jstr(m, "shape")
		switch el.Shape {
		case "rect", "square", "triangle", "circle", "parallelogram", "trapezoid", "cuboid", "cube":
		default:
			return nil
		}
		if lm := jobj(m["labels"]); lm != nil {
			el.Labels = map[string]string{}
			for _, k := range []string{"w", "h", "r", "top", "d"} {
				if v := clip(jstr(lm, k), 12); v != "" {
					el.Labels[k] = v
				}
			}
		}
		el.Text = clip(jstr(m, "text"), 50)
	case "objects":
		total := 0
		for _, x := range jarr(m, "groups") {
			gm := jobj(x)
			if gm == nil || len(el.Groups) >= 6 {
				continue
			}
			n, _ := jnum(gm, "count")
			e := jstr(gm, "emoji")
			if n < 1 || e == "" || total+int(n) > 40 {
				continue
			}
			if utf8.RuneCountInString(e) > 4 {
				e = string([]rune(e)[:4])
			}
			el.Groups = append(el.Groups, TalkGroup{Emoji: e, Count: int(n)})
			total += int(n)
		}
		if len(el.Groups) == 0 {
			return nil
		}
		el.Text = clip(jstr(m, "text"), 40)
	case "table":
		el.Head = jstrs(m["head"], 6, 20)
		for _, r := range jarr(m, "rows") {
			if len(el.Rows) >= 8 {
				break
			}
			if cells := jstrs(r, 6, 24); len(cells) > 0 {
				el.Rows = append(el.Rows, cells)
			}
		}
		if len(el.Rows) == 0 {
			return nil
		}
	case "flow":
		el.Items = jstrs(m["items"], 6, 18)
		if len(el.Items) < 2 {
			return nil
		}
		el.Text = clip(jstr(m, "text"), 40)
	case "poem":
		el.Lines = jstrs(m["lines"], 16, 40)
		if len(el.Lines) == 0 {
			return nil
		}
		el.Title, el.Author = clip(jstr(m, "title"), 20), clip(jstr(m, "author"), 20)
	case "en":
		for _, x := range jarr(m, "dialog") {
			lm := jobj(x)
			if lm == nil || len(el.Dialog) >= 8 {
				continue
			}
			if en := clip(jstr(lm, "en"), 160); en != "" {
				el.Dialog = append(el.Dialog, TalkLine{Speaker: clip(jstr(lm, "speaker"), 16), En: en, Zh: clip(jstr(lm, "zh"), 80)})
			}
		}
		if len(el.Dialog) == 0 {
			return nil
		}
	case "image":
		el.Prompt, el.Alt = clip(jstr(m, "prompt"), 300), clip(jstr(m, "alt"), 30)
		if el.Prompt == "" {
			return nil
		}
	default:
		return nil
	}
	return el
}

var letterIdx = map[string]int{"A": 0, "B": 1, "C": 2, "D": 3}

func normAsk(m map[string]any) *TalkAsk {
	if m == nil {
		return nil
	}
	a := &TalkAsk{Type: jstr(m, "type"), Q: clip(jstr(m, "q"), 120), Explain: clip(jstr(m, "explain"), 160)}
	if a.Q == "" {
		return nil
	}
	switch a.Type {
	case "choice":
		a.Options = jstrs(m["options"], 4, 40)
		ans := jstr(m, "answer")
		if len(a.Options) < 2 || ans == "" {
			return nil
		}
		hit := ""
		for _, o := range a.Options {
			if o == ans {
				hit = o
			}
		}
		// 有的模型答案写成 “B” 或 “B. xxx”
		if hit == "" {
			if i, ok := letterIdx[strings.ToUpper(ans[:1])]; ok && i < len(a.Options) && (len(ans) == 1 || strings.ContainsAny(ans[1:2], ".、．:： ")) {
				hit = a.Options[i]
			}
		}
		if hit == "" {
			return nil
		}
		a.Answer = []string{hit}
	case "fill":
		a.Answer = jstrs(m["answer"], 6, 30)
		if len(a.Answer) == 0 {
			return nil
		}
	case "say":
		a.Sample = clip(jstr(m, "sample"), 200)
		a.Lang = jstr(m, "lang")
		if a.Lang != "en" {
			a.Lang = "zh"
		}
	default:
		return nil
	}
	return a
}

// ---------------------------------------------------------------- 情境图：备好课以后在后台一张张画

var imgMu sync.Mutex

func hasPendingImage(t *Talk) bool {
	for _, s := range t.Sections {
		for _, st := range s.Steps {
			for _, el := range st.Show {
				if el.T == "image" && el.Status == "pending" {
					return true
				}
			}
		}
	}
	return false
}

const imageStyle = "儿童绘本风格的水彩插画，柔和明亮的色彩，线条干净，留白多，适合小学生看。画面里不要出现任何文字、字母、数字、算式或符号。画面："

func drawTalkImages(key string, childID int64) {
	ctx := gctx.New()
	dir := filepath.Join(g.Cfg().MustGet(ctx, "app.storagePath", "storage").String(), "media", "talk")
	for n := 0; n < 3; n++ { // 一节课最多 2 张图，多一轮防止漏掉
		row, err := LoadTalk(ctx, key)
		if err != nil || row == nil || row.Talk == nil {
			return
		}
		prompt := ""
		for _, s := range row.Talk.Sections {
			for _, st := range s.Steps {
				for _, el := range st.Show {
					if prompt == "" && el.T == "image" && el.Status == "pending" {
						prompt = el.Prompt
					}
				}
			}
		}
		if prompt == "" {
			return
		}
		status, url := "done", ""
		img, ext, err := llm.Image(ctx, "talk_image", childID, imageStyle+prompt)
		if err == nil {
			sum := sha1.Sum([]byte(key + "|" + prompt))
			name := hex.EncodeToString(sum[:10]) + "." + ext
			if err = os.MkdirAll(dir, 0o755); err == nil {
				err = os.WriteFile(filepath.Join(dir, name), img, 0o644)
			}
			url = "/media/talk/" + name
		}
		if err != nil {
			g.Log().Warning(ctx, "讲一讲画图失败：", err)
			status = "failed"
			if errors.Is(err, llm.ErrNoImageProvider) {
				status = "none"
			}
		}
		setImage(ctx, key, prompt, status, url)
	}
}

// setImage 把画好的图写回讲稿（重新读一遍，讲稿可能已经重备过了）
func setImage(ctx context.Context, key, prompt, status, url string) {
	imgMu.Lock()
	defer imgMu.Unlock()
	row, err := LoadTalk(ctx, key)
	if err != nil || row == nil || row.Talk == nil {
		return
	}
	hit := false
	for i := range row.Talk.Sections {
		for j := range row.Talk.Sections[i].Steps {
			for k := range row.Talk.Sections[i].Steps[j].Show {
				el := &row.Talk.Sections[i].Steps[j].Show[k]
				if el.T == "image" && el.Prompt == prompt && el.Status == "pending" {
					el.Status, el.URL, hit = status, url, true
				}
			}
		}
	}
	if hit {
		_, _ = g.Model("course_talk").Ctx(ctx).Where("talk_key", key).Data(g.Map{"talk": mustJSON(row.Talk), "modified_on": time.Now().Unix()}).Update()
	}
}

// ResumeTalkImages 服务启动时：把上次没画完的图接着画
func ResumeTalkImages() {
	ctx := gctx.New()
	rows, err := g.Model("course_talk").Ctx(ctx).Fields("talk_key").Where("status", "done").WhereLike("talk", `%"status":"pending"%`).All()
	if err != nil {
		return
	}
	go func() {
		for _, r := range rows {
			drawTalkImages(r["talk_key"].String(), 0)
		}
	}()
}

// ---------------------------------------------------------------- 举手提问

// AnswerHand 孩子上课时举手提问：老师用几句话回答
func AnswerHand(ctx context.Context, in TalkInput, t *Talk, context_, question string, childID int64) (string, error) {
	sys := fmt.Sprintf(`你正在给%s的孩子上《%s》这节课（%s），孩子举手提了一个问题。
用 1~4 句口语回答，不超过 120 字，不要用 Markdown、不要列表。先肯定孩子会提问；能引导孩子自己想的，先给一点提示再说答案；
和这节课无关的问题简短回答后把话题拉回课堂；不确定的事情直说不确定，不要编。`, gradeText(in.Grade), firstNonEmpty(in.LessonTitle, in.UnitTitle), subjectLabel[in.Subject])
	var b strings.Builder
	if t != nil {
		b.WriteString("这节课的要点：\n")
		for _, p := range t.Points {
			b.WriteString("- " + p.Title + "：" + p.Detail + "\n")
		}
	}
	if context_ != "" {
		b.WriteString("刚才讲到：" + clip(context_, 400) + "\n")
	}
	b.WriteString("孩子的问题：" + clip(question, 200))
	res, err := llm.Chat(ctx, llm.Request{Scene: "course_talk_hand", ChildID: childID, System: sys, Messages: []llm.Message{{Role: "user", Content: b.String()}}, MaxTokens: 600})
	if err != nil {
		if errors.Is(err, llm.ErrNoProvider) {
			return "", errors.New("还没有配置大模型，老师暂时没法回答")
		}
		return "", err
	}
	return clip(strings.TrimSpace(strings.ReplaceAll(res.Text, "*", "")), 300), nil
}

func firstNonEmpty(xs ...string) string {
	for _, x := range xs {
		if x != "" {
			return x
		}
	}
	return ""
}
