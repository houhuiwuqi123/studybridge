package course

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/os/gctx"

	"studybridge/internal/service/llm"
)

// 图画书故事课（2026-12-07）：大模型把课本的一课写成一个连着的小故事，孩子端的图画书演出来
//
//	脚本格式同孩子端 web/src/book/types.ts 的 PopLesson（layout: picture），这里只做粗检查（结构对、数量限住），
//	细的检查（坐标、引用的 id、选项序号……）在孩子端 web/src/book/lessons/story.ts 演之前做，不合格的地方去掉
//	流程：本地生成 → 预览、修改、确认 → 导出文件 → 生产后台导入（按 教材 + 单元名 + 课名 对上同一课，见 BookKey）

// StoryRow course_story 的一行
type StoryRow struct {
	Id          int64  `json:"id"`
	BookKey     string `json:"book_key"`
	UnitTitle   string `json:"unit_title"`
	LessonTitle string `json:"lesson_title"`
	Title       string `json:"title"`
	Script      string `json:"script,omitempty"`
	Scenes      string `json:"scenes,omitempty"`
	Status      string `json:"status"`
	Error       string `json:"error"`
	Confirmed   int    `json:"confirmed"`
	Model       string `json:"model"`
	ModifiedOn  int64  `json:"modified_on"`
}

// StoryScene 故事里要用、还没有插图的场景（以后按 /extract-alpha-prompt 出图）
type StoryScene struct {
	Name string `json:"name"`
	Desc string `json:"desc"`
}

// Option 给大模型挑的东西：key + 说明
type Option struct {
	Key  string
	Name string
}

// BookKey 一本教材在不同环境里的名字：版本|学科|年级|学期（两边数据库 id 不一样，导入导出靠它对上）
func BookKey(b *Book) string {
	return strings.Join([]string{strings.TrimSpace(b.Edition), b.Subject, strconv.Itoa(b.Grade), strconv.Itoa(b.Term)}, "|")
}

// LoadStories 一本教材的全部故事课（不带脚本）。
//
//	管理员看：正在写的显示 working（重新生成时库里还是旧版，旧版照常给孩子看）；库里是 working 却没人在写的（服务重启过）显示 failed
//	孩子看（confirmedOnly）：只有确认过、写好的
func LoadStories(ctx context.Context, bookKey string, confirmedOnly bool) ([]StoryRow, error) {
	m := g.Model("course_story").Ctx(ctx).Fields("id, book_key, unit_title, lesson_title, title, scenes, status, error, confirmed, model, modified_on").Where("book_key", bookKey)
	if confirmedOnly {
		m = m.Where("confirmed", 1).Where("status", "done")
	}
	var list []StoryRow
	if err := m.OrderAsc("id").Scan(&list); err != nil {
		return nil, err
	}
	if confirmedOnly {
		return list, nil
	}
	for i := range list {
		busy := storyBusy(storyKey(list[i].BookKey, list[i].UnitTitle, list[i].LessonTitle))
		if busy {
			list[i].Status, list[i].Error = "working", ""
		} else if list[i].Status == "working" {
			list[i].Status, list[i].Error = "failed", "上次没写完（服务重启过），请重新生成"
		}
	}
	return list, nil
}

// LoadStory 按 id 取一个故事课（带脚本）
func LoadStory(ctx context.Context, id int64) (*StoryRow, error) {
	var r *StoryRow
	err := g.Model("course_story").Ctx(ctx).Where("id", id).Scan(&r)
	return r, err
}

// 正在写的课（按 教材|单元|课 记，第一次生成还没有 id 时也能防住同时点两下）
var (
	storyMu      sync.Mutex
	storyWorking = map[string]bool{}
)

func storyKey(bookKey, unitTitle, lessonTitle string) string {
	return bookKey + "\x00" + unitTitle + "\x00" + lessonTitle
}

func storyBusy(key string) bool {
	storyMu.Lock()
	defer storyMu.Unlock()
	return storyWorking[key]
}

// storyClaim 占住这一课（已经有人在写返回 false）
func storyClaim(key string) bool {
	storyMu.Lock()
	defer storyMu.Unlock()
	if storyWorking[key] {
		return false
	}
	storyWorking[key] = true
	return true
}

func storyRelease(key string) {
	storyMu.Lock()
	delete(storyWorking, key)
	storyMu.Unlock()
}

func storyRowOf(ctx context.Context, bookKey, unitTitle, lessonTitle string) (*StoryRow, error) {
	var row *StoryRow
	err := g.Model("course_story").Ctx(ctx).Where("book_key", bookKey).Where("unit_title", unitTitle).Where("lesson_title", lessonTitle).Scan(&row)
	return row, err
}

// MakeStory 开始写一课的故事（后台写一两分钟，写好存进 course_story）。已经在写的不重复写。返回这一行的 id。
//
//	重新生成：写好之前库里还是旧版（确认过的照常给孩子看）；写好了换成新版、要重新确认；没写成就保留旧版，原因记在 error
func MakeStory(ctx context.Context, bookKey string, in TalkInput, scenes, assets []Option, userID int64) (int64, error) {
	key := storyKey(bookKey, in.UnitTitle, in.LessonTitle)
	if !storyClaim(key) {
		row, err := storyRowOf(ctx, bookKey, in.UnitTitle, in.LessonTitle)
		if err != nil || row == nil {
			return 0, err
		}
		return row.Id, nil
	}
	started := false
	defer func() {
		if !started {
			storyRelease(key)
		}
	}()
	now := time.Now().Unix()
	row, err := storyRowOf(ctx, bookKey, in.UnitTitle, in.LessonTitle)
	if err != nil {
		return 0, err
	}
	var id int64
	hadScript := false
	if row != nil {
		id, hadScript = row.Id, row.Status == "done" && strings.TrimSpace(row.Script) != ""
		// 先记下“没写完”：写成清掉、没写成换成真正的原因；服务中途重启就留着这句（列表里正在写时不显示它）
		if _, err := g.Model("course_story").Ctx(ctx).Where("id", id).Data(g.Map{"error": "上次重新生成没写完（服务重启过），请再点一次", "modified_on": now}).Update(); err != nil {
			return 0, err
		}
	} else {
		id, err = g.Model("course_story").Ctx(ctx).Data(g.Map{"book_key": bookKey, "unit_title": in.UnitTitle, "lesson_title": in.LessonTitle, "status": "working", "created_by": userID, "created_on": now, "modified_on": now}).InsertAndGetId()
		if err != nil {
			return 0, err
		}
	}
	started = true
	go func() {
		bg := gctx.New()
		defer storyRelease(key)
		defer func() {
			if p := recover(); p != nil {
				g.Log().Error(bg, "写故事课时出错：", p)
				_, _ = g.Model("course_story").Ctx(bg).Where("id", id).Data(storyFail(hadScript, fmt.Sprint("写的时候出错了：", p))).Update()
			}
		}()
		script, scenesOut, title, model, err := buildStory(bg, in, scenes, assets)
		var data g.Map
		if err != nil {
			data = storyFail(hadScript, err.Error())
		} else {
			data = g.Map{"status": "done", "error": "", "script": script, "scenes": scenesOut, "title": clip(title, 190), "model": model, "confirmed": 0, "modified_on": time.Now().Unix()}
		}
		if _, err := g.Model("course_story").Ctx(bg).Where("id", id).Data(data).Update(); err != nil {
			g.Log().Warning(bg, "故事课存不进去：", err)
		}
	}()
	return id, nil
}

// storyFail 没写成：原来有故事的保留原来的（状态不变），只记原因；原来没有的记成 failed
func storyFail(hadScript bool, reason string) g.Map {
	data := g.Map{"error": clip(reason, 250), "modified_on": time.Now().Unix()}
	if !hadScript {
		data["status"] = "failed"
	}
	return data
}

// SaveStory 改脚本 / 确认（脚本先过粗检查）。改了脚本没同时说确认的，要重新确认（改过的内容要再看一遍才给孩子）
func SaveStory(ctx context.Context, id int64, script *string, confirmed *bool) error {
	data := g.Map{"modified_on": time.Now().Unix()}
	if script != nil {
		var raw map[string]any
		if err := json.Unmarshal([]byte(*script), &raw); err != nil {
			return errors.New("脚本不是正确的 JSON：" + err.Error())
		}
		s, scenes, title, err := NormalizeStory(raw)
		if err != nil {
			return err
		}
		data["script"], data["scenes"], data["title"], data["status"], data["error"] = s, scenes, clip(title, 190), "done", ""
		if confirmed == nil {
			data["confirmed"] = 0
		}
	}
	if confirmed != nil {
		if *confirmed {
			r, err := LoadStory(ctx, id)
			if err != nil {
				return err
			}
			if r == nil || (r.Status != "done" && script == nil) {
				return errors.New("故事还没写好，不能确认")
			}
			data["confirmed"], data["error"] = 1, ""
		} else {
			data["confirmed"] = 0
		}
	}
	_, err := g.Model("course_story").Ctx(ctx).Where("id", id).Data(data).Update()
	return err
}

// ---------------------------------------------------------------- 预览还没确认的稿子：后台签一个限时令牌（孩子端登录的是孩子 / 体验账号）

// PreviewHours 预览链接多久有效
const PreviewHours = 24

func previewSig(ctx context.Context, id, exp int64) string {
	m := hmac.New(sha256.New, []byte("course-story-preview|"+g.Cfg().MustGet(ctx, "app.jwtSecret").String()))
	fmt.Fprintf(m, "%d|%d", id, exp)
	return hex.EncodeToString(m.Sum(nil))[:32]
}

// PreviewToken 给这个故事签一个预览令牌：过期时间.签名
func PreviewToken(ctx context.Context, id int64) string {
	exp := time.Now().Add(PreviewHours * time.Hour).Unix()
	return strconv.FormatInt(exp, 10) + "." + previewSig(ctx, id, exp)
}

// PreviewOK 令牌对得上这个故事、没过期
func PreviewOK(ctx context.Context, id int64, token string) bool {
	expStr, sig, ok := strings.Cut(token, ".")
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if !ok || err != nil || exp < time.Now().Unix() {
		return false
	}
	return hmac.Equal([]byte(sig), []byte(previewSig(ctx, id, exp)))
}

// ---------------------------------------------------------------- 导出、导入

// StoryFileFormat 导出文件的格式名（导入时认它）
const StoryFileFormat = "studybridge-story"

// StoryFile 导出的文件：一本教材里确认过的故事课
type StoryFile struct {
	Format  string          `json:"format"`
	Version int             `json:"version"`
	Book    StoryFileBook   `json:"book"`
	Stories []StoryFileItem `json:"stories"`
}

type StoryFileBook struct {
	Key     string `json:"key"`
	Title   string `json:"title"`
	Edition string `json:"edition"`
	Subject string `json:"subject"`
	Grade   int    `json:"grade"`
	Term    int    `json:"term"`
}

type StoryFileItem struct {
	UnitTitle   string          `json:"unit_title"`
	LessonTitle string          `json:"lesson_title"`
	Title       string          `json:"title"`
	Script      json.RawMessage `json:"script"`
}

// ExportStories 一本教材里确认过、写好了的故事课
func ExportStories(ctx context.Context, b *Book) (*StoryFile, error) {
	key := BookKey(b)
	var rows []StoryRow
	if err := g.Model("course_story").Ctx(ctx).Where("book_key", key).Where("confirmed", 1).Where("status", "done").OrderAsc("id").Scan(&rows); err != nil {
		return nil, err
	}
	f := &StoryFile{Format: StoryFileFormat, Version: 1, Book: StoryFileBook{key, b.Title, b.Edition, b.Subject, b.Grade, b.Term}, Stories: []StoryFileItem{}}
	for _, r := range rows {
		if !json.Valid([]byte(r.Script)) {
			continue
		}
		f.Stories = append(f.Stories, StoryFileItem{r.UnitTitle, r.LessonTitle, r.Title, json.RawMessage(r.Script)})
	}
	return f, nil
}

// ImportResult 导入结果：unmatched 是这本教材里找不到的课（照样导进去，课名改对以后就能对上）
type ImportResult struct {
	Saved     int      `json:"saved"`
	Skipped   int      `json:"skipped"`
	Unmatched []string `json:"unmatched"`
	// Busy 这几课正在生成，没有导入（不然写完会把导入的盖掉），写完再导一次
	Busy []string `json:"busy"`
}

// ImportStories 把导出的文件导进 b 这本教材（直接算确认过）；同一课已有的覆盖
func ImportStories(ctx context.Context, b *Book, t *Tree, f *StoryFile, userID int64) (*ImportResult, error) {
	if f.Format != StoryFileFormat {
		return nil, errors.New("这不是故事课的导出文件")
	}
	key := BookKey(b)
	known := map[string]bool{}
	if t != nil {
		for _, u := range t.Units {
			known[u.Title+"\x00"] = true
		}
		for _, l := range t.Lessons {
			if u := t.Unit(l.UnitId); u != nil {
				known[u.Title+"\x00"+l.Title] = true
			}
		}
	}
	res := &ImportResult{Unmatched: []string{}, Busy: []string{}}
	now := time.Now().Unix()
	for _, it := range f.Stories {
		var raw map[string]any
		if err := json.Unmarshal(it.Script, &raw); err != nil {
			res.Skipped++
			continue
		}
		script, scenes, title, err := NormalizeStory(raw)
		if err != nil {
			res.Skipped++
			continue
		}
		name := it.UnitTitle
		if it.LessonTitle != "" {
			name += " · " + it.LessonTitle
		}
		// 正在生成的课不导入：写完会把导入的盖掉
		if storyBusy(storyKey(key, it.UnitTitle, it.LessonTitle)) {
			res.Busy = append(res.Busy, name)
			continue
		}
		if !known[it.UnitTitle+"\x00"+it.LessonTitle] {
			res.Unmatched = append(res.Unmatched, name)
		}
		data := g.Map{"book_key": key, "unit_title": it.UnitTitle, "lesson_title": it.LessonTitle, "title": clip(title, 190), "script": script, "scenes": scenes, "status": "done", "error": "", "confirmed": 1, "model": "导入", "modified_on": now}
		var id int64
		if v, err := g.Model("course_story").Ctx(ctx).Fields("id").Where("book_key", key).Where("unit_title", it.UnitTitle).Where("lesson_title", it.LessonTitle).Value(); err == nil && v != nil {
			id = v.Int64()
		}
		if id > 0 {
			_, err = g.Model("course_story").Ctx(ctx).Where("id", id).Data(data).Update()
		} else {
			data["created_by"], data["created_on"] = userID, now
			_, err = g.Model("course_story").Ctx(ctx).Data(data).Insert()
		}
		if err != nil {
			return res, err
		}
		res.Saved++
	}
	return res, nil
}

// ---------------------------------------------------------------- 写故事（调大模型）

// storySystem 故事课的系统提示词：%[1]s 年级、%[2]s 能用的场景、%[3]s 能用的素材
const storySystem = `你是给小学生做立体图画书课的编剧兼老师。把课本里的一课写成一个连着的小故事：孩子在 iPad 上翻一本立体图画书，一边听故事一边动手，把这一课的知识点学会。

【故事】
- 一课是一个完整的故事，2～4 跨页（翻一页故事往前走一步）。有固定的主角（1～2 个小朋友或小动物），有一个要解决的小问题，最后解决了。
- 每一跨页都要用上这一课的知识点，按课本的顺序由浅入深；故事是为了把知识点讲明白，不要为了热闹跑题。
- 给%[1]s的孩子听：句子短（每句不超过 30 个字），口语，温暖有趣，不吓人。
- 每跨页 5～12 步（steps），每步的 say 是印在书页底下、同时读出来的一句话。
- 每跨页至少一个让孩子动手的地方：task（点一点、掀翻盖）或 ask（选择题）。选择题每个错误选项都写 wrong：说清为什么不对（wrong 里的 acts 只用 hop 让相关的纸片跳一下、或 wait；不要出场、退场、走动——选错时演的动作不会撤回，会把页上的数量弄乱）。
- 用书包把各页串起来：前一页得到的东西（gain）后一页接着用。最后一页结尾奖励一枚徽章（gain，比如 🏅 小小数学家）。
- 数字、算式、数量一定要对，和书页上摆的纸片个数一致。不讲超出课本的内容。

【书页】
- 跨页坐标 1200 × 800：左页 x 0～600，右页 x 600～1200；y 从远处 0 到近处 800。
- 左页的 prints 放一个标题；左页 y > 560、右页 y > 620 印着字幕，不要摆东西。纸片摆在右页 x 650～1150、y 260～600；翻盖可以摆在左页 x 80～520、y 300～520。东西之间留出空隙，别叠在一起。
- art 从这些场景里挑一个铺满整个跨页：%[2]s。都不合适就写 "scene:中文场景名"，并在 scenes 里写下它（name 同名，desc 用一句英文描述画面，不要人物），以后补画。

【纸片 items】只用这几种：
- 立起来的纸片 {"kind":"stand","id":"apple1","asset":"emoji:🍎","x":700,"y":420,"w":56,"label":"名字","hidden":true}：底边中点在 (x, y)；asset 写 "emoji:" 加一个 emoji，或素材库的 key（%[3]s）；w：人物、动物 50～70，东西 36～120。一开始藏着的写 hidden: true，讲到时用 show 出场；label 只给角色写。
- 翻盖 {"kind":"flap","id":"f1","x":200,"y":420,"w":140,"h":170,"cover":"盖子上的字","color":"#e0775a","under":{"t":"text","text":"掀开看到的字","size":"big"}}
- 小牌子 {"kind":"sign","x":1080,"y":560,"text":"牌子上的字","w":90}
- 立着的卡片 {"kind":"panel","id":"card1","x":900,"y":360,"w":160,"h":120,"color":"#fbe7c6","lines":["大字","小字"],"emoji":"🍎"}
要数的东西一个一个摆成 stand（5 个苹果就是 5 个 stand，id 不同），排成一排或两排，间隔 60 左右。

【步骤 steps】每步可以有：
- "who"：说这句话的角色 id（旁白不写）
- "focus"：["纸片 id"]，让纸片一闪一闪
- "acts"：按顺序演：{"op":"show","id":".."} 出场、{"op":"hide","id":".."} 退场、{"op":"hop","id":".."} 跳一下、{"op":"move","id":"..","to":[x,y],"ms":1200,"walk":true} 走过去（walk 只给人和动物）、{"op":"open","id":"翻盖 id"} 掀开、{"op":"wait","ms":600}、{"op":"gain","emoji":"🍎","name":"三个苹果"} 放进书包
- "task"：{"type":"tap","id":"立着的纸片 id（只能点 stand）","hint":"点一点小兔"} 或 {"type":"open","id":"翻盖 id","hint":"掀开绿色的翻盖"}。要点的纸片在这一步之前要已经出场（不是 hidden，或前面 show 过）
- "ask"：{"q":"问题","options":[{"text":"3 个"},{"text":"4 个"},{"asset":"emoji:🍐","text":"梨"}],"answer":正确选项的序号（从 0 开始）,"explain":"答对后说的话","wrong":[{"say":"为什么不对","acts":[]}, null, ...]}（wrong 和 options 一样长，正确的位置写 null；选项 2～4 个，正确答案的位置要随机）
一步里 task 和 ask 只能用一个。task、ask、focus、acts 里的 id 都必须是这一跨页 items 里有的。

【作业 homework】3～4 道：{"type":"choice","stem":"..","options":["..",".."],"answer":0,"explain":".."} 或 {"type":"judge","stem":"..","answer":1,"explain":".."}（judge 的 answer：1 对、0 错）。

只输出一个 JSON 对象，不要别的字：
{"title":"故事名","goal":"这一课学会什么（一句话）","scenes":[],"spreads":[{"title":"这一页的小标题","art":"art:草地","left":{"prints":[{"t":"title","text":"这一页的小标题","sub":"课名 · 第一章"}]},"items":[],"steps":[]}],"homework":[]}`

// codeScenes 孩子端用代码画好的场景（web/src/book/art.ts）
var codeScenes = []Option{
	{"art:校园早晨", "学校门口、操场、小路和圆形广场，早上"},
	{"art:教室", "教室：黑板、课桌、窗户"},
	{"art:草地", "公园 / 野外的大草地，有树、小河、野花（野餐、小动物、果园都能用）"},
	{"art:小明的房间", "孩子的房间：窗户、书架、木地板，白天"},
	{"art:小明的房间傍晚", "同一个房间，傍晚台灯亮了"},
}

// StoryScenes 能用的场景：代码画的 + 素材库里的场景插图（scene.*）
func StoryScenes(ctx context.Context) []Option {
	out := append([]Option{}, codeScenes...)
	if rows, err := g.Model("asset").Ctx(ctx).Fields("akey, name, tags").Where("category", "scene").Where("status", 1).OrderAsc("sort").Limit(40).All(); err == nil {
		for _, r := range rows {
			out = append(out, Option{r["akey"].String(), strings.Trim(r["name"].String()+"，"+r["tags"].String(), "，")})
		}
	}
	return out
}

// StoryAssets 能用的纸片素材（人物、动物、植物、道具）
func StoryAssets(ctx context.Context) []Option {
	var out []Option
	if rows, err := g.Model("asset").Ctx(ctx).Fields("akey, name").WhereIn("category", []string{"person", "animal", "nature", "prop"}).Where("status", 1).OrderAsc("category").OrderAsc("sort").Limit(80).All(); err == nil {
		for _, r := range rows {
			out = append(out, Option{r["akey"].String(), r["name"].String()})
		}
	}
	return out
}

func optionText(list []Option, quoteKey bool) string {
	parts := make([]string, 0, len(list))
	for _, o := range list {
		k := o.Key
		if quoteKey {
			k = `"` + k + `"`
		}
		if o.Name != "" {
			k += "（" + o.Name + "）"
		}
		parts = append(parts, k)
	}
	if len(parts) == 0 {
		return "（素材库里还没有，全部用 emoji）"
	}
	return strings.Join(parts, "、")
}

// storyPrompt 这一课的材料（课题、知识点、课本内容）
func storyPrompt(in TalkInput) string {
	var b strings.Builder
	term := map[int]string{1: "上册", 2: "下册"}[in.Term]
	fmt.Fprintf(&b, "学科：%s；%s%s《%s》", subjectLabel[in.Subject], gradeText(in.Grade), term, in.BookTitle)
	if in.Edition != "" {
		b.WriteString("（" + in.Edition + "）")
	}
	fmt.Fprintf(&b, "\n单元：%s %s", in.UnitNo, in.UnitTitle)
	if in.UnitGoal != "" {
		fmt.Fprintf(&b, "（单元要点：%s）", strings.TrimSuffix(in.UnitGoal, "（参考）"))
	}
	b.WriteString("\n")
	if in.LessonTitle != "" {
		fmt.Fprintf(&b, "这一课：%s %s\n", in.LessonNo, in.LessonTitle)
	} else {
		b.WriteString("这一课：整个单元\n")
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
		b.WriteString("\n课本内容：\n" + clip(in.Material, 8000))
	} else {
		ed := in.Edition
		if ed == "" {
			ed = map[string]string{"chinese": "统编版", "math": "人教版", "english": "人教版 PEP"}[in.Subject]
		}
		fmt.Fprintf(&b, "\n课本内容：（没有电子课本的内容。请按%s%s%s这一课通常教的内容来写：情境、例题可以自己编，但要符合这个年级的水平，紧扣课题和上面的知识点）", ed, gradeText(in.Grade), term)
	}
	return b.String()
}

func buildStory(ctx context.Context, in TalkInput, scenes, assets []Option) (script, scenesOut, title, model string, err error) {
	sys := fmt.Sprintf(storySystem, gradeText(in.Grade), optionText(scenes, true), optionText(assets, true))
	user := storyPrompt(in)
	var lastErr error
	for try := 0; try < 2; try++ {
		res, err := llm.Chat(ctx, llm.Request{Scene: "course_story", System: sys, Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 12000, JSON: true, Timeout: 8 * time.Minute})
		if err != nil {
			if errors.Is(err, llm.ErrNoProvider) {
				return "", "", "", "", errors.New("还没有配置大模型：请管理员在「AI 模型管理」里添加并填好 API Key")
			}
			lastErr = err
			continue
		}
		var raw map[string]any
		if err := llm.DecodeJSON(res.Text, &raw); err != nil {
			lastErr = errors.New("写出来的故事格式不对")
			continue
		}
		s, sc, t, err := NormalizeStory(raw)
		if err != nil {
			lastErr = err
			continue
		}
		return s, sc, t, res.Model, nil
	}
	return "", "", "", "", lastErr
}

// ---------------------------------------------------------------- 粗检查

const (
	maxSpreads = 5
	maxSteps   = 16
	maxItems   = 24
	maxHW      = 5
)

// NormalizeStory 大模型给的 / 手改的脚本 → 存起来的 JSON：结构对（有跨页、每页有步骤、每步有一句话），数量限住，固定成图画书。
// 返回脚本、缺插图的场景（JSON）、故事名
func NormalizeStory(raw map[string]any) (script, scenes, title string, err error) {
	spreads := jarr(raw, "spreads")
	var keep []any
	for _, sp := range spreads {
		m := jobj(sp)
		if m == nil {
			continue
		}
		var steps []any
		for _, st := range jarr(m, "steps") {
			sm := jobj(st)
			if sm == nil || strings.TrimSpace(jstr(sm, "say")) == "" {
				continue
			}
			sm["say"] = clip(strings.TrimSpace(jstr(sm, "say")), 80)
			steps = append(steps, sm)
			if len(steps) == maxSteps {
				break
			}
		}
		if len(steps) == 0 {
			continue
		}
		m["steps"] = steps
		if items := jarr(m, "items"); len(items) > maxItems {
			m["items"] = items[:maxItems]
		}
		if strings.TrimSpace(jstr(m, "title")) == "" {
			m["title"] = fmt.Sprintf("第 %d 页", len(keep)+1)
		}
		if jobj(m["left"]) == nil {
			m["left"] = map[string]any{}
		}
		if jobj(m["right"]) == nil {
			m["right"] = map[string]any{}
		}
		keep = append(keep, m)
		if len(keep) == maxSpreads {
			break
		}
	}
	if len(keep) == 0 {
		return "", "", "", errors.New("故事里一页能讲的内容都没有")
	}
	title = strings.TrimSpace(jstr(raw, "title"))
	if title == "" {
		title = jstr(jobj(keep[0]), "title")
	}
	out := map[string]any{"title": title, "goal": jstr(raw, "goal"), "layout": "picture", "spreads": keep, "homework": []any{}}
	if s := jstr(raw, "subject"); s != "" {
		out["subject"] = s
	}
	if hw := jarr(raw, "homework"); len(hw) > 0 {
		if len(hw) > maxHW {
			hw = hw[:maxHW]
		}
		out["homework"] = hw
	}
	var sc []StoryScene
	for _, v := range jarr(raw, "scenes") {
		m := jobj(v)
		if m == nil || strings.TrimSpace(jstr(m, "name")) == "" {
			continue
		}
		sc = append(sc, StoryScene{clip(jstr(m, "name"), 30), clip(jstr(m, "desc"), 300)})
		if len(sc) == 8 {
			break
		}
	}
	if sc == nil {
		sc = []StoryScene{}
	}
	out["scenes"] = sc
	return mustJSON(out), mustJSON(sc), title, nil
}

