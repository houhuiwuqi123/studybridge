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
	"studybridge/internal/service/tts"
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
	// Outline 拆解单（JSON，见 StoryOutline）；列表里不带，HasOutline 表示有没有
	Outline    string `json:"outline,omitempty"`
	HasOutline bool   `json:"has_outline"`
	// Notes 程序核对的结果：数学算得对不对、每页有没有让孩子动手（JSON [{level, text}]，见 StoryNote）
	Notes      string `json:"notes,omitempty"`
	Status     string `json:"status"`
	Error      string `json:"error"`
	Confirmed  int    `json:"confirmed"`
	Model      string `json:"model"`
	ModifiedOn int64  `json:"modified_on"`
	// Voice 孩子端用：这句话 → 提前合成好的声音地址（取一课时填，见 story_voice.go）
	Voice map[string]string `json:"voice,omitempty"`
	// VoiceStat 后台列表用：声音合成到哪儿了
	VoiceStat *VoiceStatus `json:"voice_stat,omitempty"`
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
	m := g.Model("course_story").Ctx(ctx).Fields("id, book_key, unit_title, lesson_title, title, scenes, notes, status, error, confirmed, model, modified_on").Where("book_key", bookKey)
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
	withOutline := map[int64]bool{}
	if ids, err := g.Model("course_story").Ctx(ctx).Fields("id").Where("book_key", bookKey).WhereNot("outline", "").Array(); err == nil {
		for _, v := range ids {
			withOutline[v.Int64()] = true
		}
	}
	for i := range list {
		list[i].HasOutline = withOutline[list[i].Id]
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
	if r != nil {
		r.HasOutline = strings.TrimSpace(r.Outline) != ""
	}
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
//	两步：先拆课本（拆解单，存进 outline），再照拆解单写故事、程序核对（数学、每页动手）。已有拆解单的沿用（后台可能改过），redoOutline 才重新拆
//	写好了直接上线给孩子看（2026-12-15 定：故事都是 AI 写的，不用一课课确认，写好就能去合成声音；不想给孩子看的在后台点“下线”）
//	重新生成：写好之前库里还是旧版；写好了换成新版；没写成就保留旧版，原因记在 error
func MakeStory(ctx context.Context, bookKey string, in TalkInput, scenes, assets []Option, userID int64, opt MakeOptions) (int64, error) {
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
	var outline *StoryOutline
	if row != nil {
		id, hadScript = row.Id, row.Status == "done" && strings.TrimSpace(row.Script) != ""
		if !opt.RedoOutline {
			outline = parseOutline(row.Outline)
		}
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
		var data g.Map
		if outline == nil {
			o, err := makeOutline(bg, in)
			if err != nil {
				data = storyFail(hadScript, err.Error())
				if _, err := g.Model("course_story").Ctx(bg).Where("id", id).Data(data).Update(); err != nil {
					g.Log().Warning(bg, "故事课存不进去：", err)
				}
				return
			}
			outline = o
			// 拆解单先存上：故事没写成，下次重新生成也能接着用
			if _, err := g.Model("course_story").Ctx(bg).Where("id", id).Data(g.Map{"outline": mustJSON(o)}).Update(); err != nil {
				g.Log().Warning(bg, "拆解单存不进去：", err)
			}
		}
		// 拆解单说这一课更适合白板课：不写故事（孩子的课本里这一课用白板课讲），后台可以点“还是写故事”
		if outline.Fit == FitBoard && !opt.Force {
			why := "这一课更适合白板课"
			if outline.FitWhy != "" {
				why += "：" + outline.FitWhy
			}
			if hadScript {
				data = g.Map{"error": clip(why+"（原来的故事还留着）", 250), "modified_on": time.Now().Unix()}
			} else {
				data = g.Map{"status": "board", "error": clip(why, 250), "modified_on": time.Now().Unix()}
			}
			if _, err := g.Model("course_story").Ctx(bg).Where("id", id).Data(data).Update(); err != nil {
				g.Log().Warning(bg, "故事课存不进去：", err)
			}
			return
		}
		script, scenesOut, title, model, notes, err := buildStory(bg, in, outline, scenes, assets)
		if err != nil {
			data = storyFail(hadScript, err.Error())
		} else {
			data = g.Map{"status": "done", "error": "", "script": script, "scenes": scenesOut, "notes": notes, "title": clip(title, 190), "model": model, "confirmed": 1, "modified_on": time.Now().Unix()}
		}
		if _, err := g.Model("course_story").Ctx(bg).Where("id", id).Data(data).Update(); err != nil {
			g.Log().Warning(bg, "故事课存不进去：", err)
		}
	}()
	return id, nil
}

// MakeOptions 生成故事的选项：RedoOutline 重新拆课本（默认沿用已有的拆解单）；Force 拆解单说适合白板课也照样写故事
type MakeOptions struct {
	RedoOutline bool
	Force       bool
}

// storyFail 没写成：原来有故事的保留原来的（状态不变），只记原因；原来没有的记成 failed
func storyFail(hadScript bool, reason string) g.Map {
	data := g.Map{"error": clip(reason, 250), "modified_on": time.Now().Unix()}
	if !hadScript {
		data["status"] = "failed"
	}
	return data
}

// SaveStory 改脚本 / 上线、下线（confirmed；脚本先过粗检查）。改脚本不改上线状态
func SaveStory(ctx context.Context, id int64, script *string, confirmed *bool) error {
	r, err := LoadStory(ctx, id)
	if err != nil {
		return err
	}
	if r == nil {
		return errors.New("故事不存在")
	}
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
		// 手改的也核对一遍数学（答案序号标错的照样改正）
		s, notes := checkStory(s, subjectOfKey(r.BookKey))
		data["script"], data["scenes"], data["notes"], data["title"], data["status"], data["error"] = s, scenes, notesJSON(notes), clip(title, 190), "done", ""
	}
	if confirmed != nil {
		if *confirmed {
			if r.Status != "done" && script == nil {
				return errors.New("故事还没写好，不能上线")
			}
			data["confirmed"], data["error"] = 1, ""
		} else {
			data["confirmed"] = 0
		}
	}
	if _, err = g.Model("course_story").Ctx(ctx).Where("id", id).Data(data).Update(); err != nil {
		return err
	}
	// 点了上线：这台电脑装了 CosyVoice 就在后台把这一课的声音合成好（没装就算了，没声音的句子孩子端不出声）
	if confirmed != nil && *confirmed && tts.CosyReady(ctx) {
		_ = QueueStoryVoice(ctx, id)
	}
	return nil
}

// SaveOutline 后台改拆解单（下次重新生成故事照它写）
func SaveOutline(ctx context.Context, id int64, outline string) (*StoryOutline, error) {
	var raw map[string]any
	if err := json.Unmarshal([]byte(outline), &raw); err != nil {
		return nil, errors.New("拆解单不是正确的 JSON：" + err.Error())
	}
	o, err := NormalizeOutline(raw)
	if err != nil {
		return nil, err
	}
	if n, err := g.Model("course_story").Ctx(ctx).Where("id", id).Count(); err != nil || n == 0 {
		if err == nil {
			err = errors.New("故事不存在")
		}
		return nil, err
	}
	_, err = g.Model("course_story").Ctx(ctx).Where("id", id).Data(g.Map{"outline": mustJSON(o), "modified_on": time.Now().Unix()}).Update()
	return o, err
}

// subjectOfKey 教材名字（版本|学科|年级|学期）里的学科
func subjectOfKey(bookKey string) string {
	parts := strings.Split(bookKey, "|")
	if len(parts) == 4 {
		return parts[1]
	}
	return ""
}

func notesJSON(notes []StoryNote) string {
	if notes == nil {
		notes = []StoryNote{}
	}
	return mustJSON(notes)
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
	// Voice 提前合成好的声音（2026-12-13）：文件名（tts.LessonVoiceKey）→ MP3 的 base64
	Voice map[string]string `json:"voice,omitempty"`
	// Art 故事课 3D 舞台用到的纸艺素材图（2026-12-13）：文件名（<sha1>.<webp|png>）→ 图的 base64
	Art map[string]string `json:"art,omitempty"`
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
	UnitTitle   string `json:"unit_title"`
	LessonTitle string `json:"lesson_title"`
	// UnitNo / LessonNo 这一课在目录里的位置（2026-12-15 起带上）：同名的课本地改了课名
	// （如两课「古诗二首」改成「古诗二首（村居 咏柳）」），导入时按位置把这边的课名一起改过去
	UnitNo   string          `json:"unit_no,omitempty"`
	LessonNo string          `json:"lesson_no,omitempty"`
	Title    string          `json:"title"`
	Script   json.RawMessage `json:"script"`
	// Outline 拆解单（2026-12-09 起带上；生产不用它，导回本地改的时候有用）
	Outline json.RawMessage `json:"outline,omitempty"`
}

// ExportStories 一本教材里确认过、写好了的故事课
func ExportStories(ctx context.Context, b *Book) (*StoryFile, error) {
	key := BookKey(b)
	var rows []StoryRow
	if err := g.Model("course_story").Ctx(ctx).Where("book_key", key).Where("confirmed", 1).Where("status", "done").OrderAsc("id").Scan(&rows); err != nil {
		return nil, err
	}
	f := &StoryFile{Format: StoryFileFormat, Version: 1, Book: StoryFileBook{key, b.Title, b.Edition, b.Subject, b.Grade, b.Term}, Stories: []StoryFileItem{}}
	// 课在目录里的位置：单元名 + 课名只对上一课时才带（同名的对不准，不带）
	type pos struct{ unit, lesson string }
	where, seen := map[string]pos{}, map[string]int{}
	if t, err := Load(ctx, b.Id); err == nil && t != nil {
		for _, l := range t.Lessons {
			if u := t.Unit(l.UnitId); u != nil {
				k := u.Title + "\x00" + l.Title
				seen[k]++
				where[k] = pos{u.No, l.No}
			}
		}
	}
	var scripts []string
	for _, r := range rows {
		if !json.Valid([]byte(r.Script)) {
			continue
		}
		scripts = append(scripts, r.Script)
		it := StoryFileItem{UnitTitle: r.UnitTitle, LessonTitle: r.LessonTitle, Title: r.Title, Script: json.RawMessage(r.Script)}
		if k := r.UnitTitle + "\x00" + r.LessonTitle; seen[k] == 1 {
			it.UnitNo, it.LessonNo = where[k].unit, where[k].lesson
		}
		if o := parseOutline(r.Outline); o != nil {
			it.Outline = json.RawMessage(mustJSON(o))
		}
		f.Stories = append(f.Stories, it)
	}
	if a := exportArts(ctx, scripts); len(a) > 0 {
		f.Art = a
	}
	if v := exportVoices(ctx, scripts); len(v) > 0 {
		f.Voice = v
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
	// Voices 存下了几句提前合成的声音
	Voices int `json:"voices"`
	// Arts 存下了几张纸艺素材图
	Arts int `json:"arts"`
	// Renamed 按文件改了名的课（「古诗二首 → 古诗二首（村居 咏柳）」）
	Renamed []string `json:"renamed"`
}

// ImportStories 把导出的文件导进 b 这本教材（直接算确认过）；同一课已有的覆盖
func ImportStories(ctx context.Context, b *Book, t *Tree, f *StoryFile, userID int64) (*ImportResult, error) {
	if f.Format != StoryFileFormat {
		return nil, errors.New("这不是故事课的导出文件")
	}
	key := BookKey(b)
	known := map[string]bool{}
	at := map[string]*Lesson{} // 单元序号 + 单元名 + 课序号 → 课
	if t != nil {
		for _, u := range t.Units {
			known[u.Title+"\x00"] = true
		}
		for i, l := range t.Lessons {
			if u := t.Unit(l.UnitId); u != nil {
				known[u.Title+"\x00"+l.Title] = true
				at[u.No+"\x00"+u.Title+"\x00"+l.No] = &t.Lessons[i]
			}
		}
	}
	res := &ImportResult{Unmatched: []string{}, Busy: []string{}, Renamed: []string{}}
	// 先存声音：课存进去以后孩子一打开就能用上
	na, err := importArts(ctx, f.Art)
	res.Arts = na
	if err != nil {
		return res, fmt.Errorf("存素材图失败：%w", err)
	}
	n, err := importVoices(ctx, f.Voice)
	res.Voices = n
	if err != nil {
		return res, fmt.Errorf("存声音失败：%w", err)
	}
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
		if !known[it.UnitTitle+"\x00"+it.LessonTitle] && it.LessonNo != "" {
			// 同名的课本地加了括号区分（「古诗二首」→「古诗二首（村居 咏柳）」）：按位置把这边的课名也改了。
			// 只认“原名 + 括号”这一种改法，别的对不上照旧算没找到
			if l := at[it.UnitNo+"\x00"+it.UnitTitle+"\x00"+it.LessonNo]; l != nil && strings.HasPrefix(it.LessonTitle, l.Title+"（") {
				if _, err := g.Model("course_lesson").Ctx(ctx).Where("id", l.Id).Data(g.Map{"title": it.LessonTitle}).Update(); err != nil {
					return res, err
				}
				res.Renamed = append(res.Renamed, l.Title+" → "+it.LessonTitle)
				l.Title = it.LessonTitle
				known[it.UnitTitle+"\x00"+it.LessonTitle] = true
			}
		}
		if !known[it.UnitTitle+"\x00"+it.LessonTitle] {
			res.Unmatched = append(res.Unmatched, name)
		}
		script, notes := checkStory(script, b.Subject)
		data := g.Map{"book_key": key, "unit_title": it.UnitTitle, "lesson_title": it.LessonTitle, "title": clip(title, 190), "script": script, "scenes": scenes, "notes": notesJSON(notes), "status": "done", "error": "", "confirmed": 1, "model": "导入", "modified_on": now}
		if o := parseOutline(string(it.Outline)); o != nil {
			data["outline"] = mustJSON(o)
		}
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

// learnedMax “今天我学会了”每句最多几个字（和孩子端 PRODUCT 第 5 节一样）：一二年级 25、三四年级 35、五六年级 45，不知道年级按 45
func learnedMax(grade int) int {
	switch {
	case grade >= 1 && grade <= 2:
		return 25
	case grade >= 3 && grade <= 4:
		return 35
	}
	return 45
}

// learnedLines 脚本里的 learned：去空、每句最多 60 个字、最多 3 句
func learnedLines(raw map[string]any) []any {
	var out []any
	for _, v := range jarr(raw, "learned") {
		s, _ := v.(string)
		if s = strings.TrimSpace(s); s == "" {
			continue
		}
		out = append(out, clip(s, 60))
		if len(out) == 3 {
			break
		}
	}
	return out
}

// storySystem 故事课的系统提示词：%[1]s 年级、%[2]s 能用的场景、%[3]s 能用的素材、%[4]d “今天我学会了”每句最多几个字
const storySystem = `你是给小学生做立体图画书课的编剧兼老师。把课本里的一课写成一个连着的小故事：孩子在 iPad 上翻一本立体图画书，一边听故事一边动手，把这一课的知识点学会。

【故事】
- 一课是一个完整的故事，2～4 跨页（给的是整个单元、下面没有分课时，用 3～4 跨页把单元的主要知识点讲到）（翻一页故事往前走一步）。有固定的主角（1～2 个小朋友或小动物；素材库里有的话，小明用 person.kid-blue、小红用 person.kid-red，名字别换），有一个要解决的小问题，最后解决了。
- 照下面的拆解单，把要教的知识点按顺序一个一个讲到，由浅入深；“孩子容易错”的地方，让故事里的角色先错一次、再弄明白。故事是为了把知识点讲明白，不要为了热闹跑题。
- 情境、例题、数字都自己编，不要照搬课本原文和原题（语文要学的字词、古诗、课文原句可以引用）。
- 给%[1]s的孩子听：句子短（每句不超过 30 个字），口语，温暖有趣，不吓人。
- 每跨页 5～12 步（steps），每步的 say 是印在书页底下、同时读出来的一句话。
- 每跨页都要让孩子在书页上动手（task：数一数（count）、点一点、掀开翻盖、找一找）。能在画面上做的就别出成选择题：选择题（ask）每跨页最多 1～2 道，用在要孩子想一想、做判断的地方。数学课每跨页最好有 1 道要孩子自己算一算的选择题或一次数一数，翻盖用来看提示或验证，不要光掀翻盖看答案。
- 一二年级的课、识字课、英语单词课，每课至少用一次“找一找”（find）：角色一样一样地要，孩子在画面里点（识字课 word 写要认的字词，英语课写英文单词）。
- 一二年级数学课，课里有“数”的知识点（数数、认数、比多少、加减的意义）时，每课至少一次数一数（count）。
- 选择题每个错误选项都写 wrong：说清为什么不对、提示怎么想，不要直接说出正确答案（wrong 里的 acts 只用 hop 让相关的纸片跳一下、或 wait；不要出场、退场、走动——选错时演的动作不会撤回，会把页上的数量弄乱）。
- 用书包把各页串起来：前一页得到的东西（gain）后一页接着用。最后一页结尾奖励一枚徽章（gain，比如 🏅 小小数学家）。
- 数字、算式、数量一定要对，和书页上摆的纸片个数一致。不讲超出拆解单的内容。

【书页】
- 跨页坐标 1200 × 800：左页 x 0～600，右页 x 600～1200；y 从远处 0 到近处 800。
- 左页的 prints 放一个标题；左页 y > 560、右页 y > 620 印着字幕，不要摆东西。纸片摆在右页 x 650～1150、y 260～600；翻盖可以摆在左页 x 80～520、y 300～520。东西之间留出空隙，别叠在一起。
- art 从这些场景里挑一个铺满整个跨页：%[2]s。都不合适就写 "scene:中文场景名"，并在 scenes 里写下它（name 同名，desc 用一句英文描述画面，不要人物），以后补画。

【纸片 items】只用这几种：
- 立起来的纸片 {"kind":"stand","id":"apple1","asset":"emoji:🍎","x":700,"y":420,"w":56,"label":"名字","hidden":true}：底边中点在 (x, y)；asset 写 "emoji:" 加一个 emoji，或素材库的 key（%[3]s）；w：人物、动物 50～70，东西 36～120。一开始藏着的写 hidden: true，讲到时用 show 出场；label 只给角色写。
- 翻盖 {"kind":"flap","id":"f1","x":200,"y":420,"w":140,"h":170,"cover":"盖子上的字","color":"#e0775a","under":{"t":"text","text":"掀开看到的字","size":"big"}}
- 小牌子 {"kind":"sign","x":1080,"y":560,"text":"牌子上的字","w":90}
- 立着的卡片 {"kind":"panel","id":"card1","x":900,"y":360,"w":160,"h":120,"color":"#fbe7c6","lines":["大字","小字"],"emoji":"🍎"}
要数的东西一个一个摆成 stand（5 个苹果就是 5 个 stand，id 不同），排成一排或两排，间隔 60 左右。要孩子点着数的，按下面数一数的尺寸摆。

【步骤 steps】每步可以有：
- "who"：说这句话的角色 id（旁白不写）
- "mood"：这句话要特别的语气才写（朗读时按它的语气读），只能是 温柔、好奇、悄悄话、夸奖、惊讶、着急、难过、神秘 之一；平常讲故事、开心、提问都不写（照原来的声音读更自然），一页最多写两三句
- "oops"：true 表示这一步的话是角色故意说错的（先错一次、下一步再弄明白），程序核对算式时跳过这一步；别的步骤里的算式都必须是对的
- "focus"：["纸片 id"]，让纸片一闪一闪
- "acts"：按顺序演：{"op":"show","id":".."} 出场、{"op":"hide","id":".."} 退场、{"op":"hop","id":".."} 跳一下、{"op":"move","id":"..","to":[x,y],"ms":1200,"walk":true} 走过去（walk 只给人和动物）、{"op":"open","id":"翻盖 id"} 掀开、{"op":"wait","ms":600}、{"op":"gain","emoji":"🍎","name":"三个苹果"} 放进书包
- "task"：{"type":"tap","id":"立着的纸片 id（只能点 stand）","hint":"点一点小兔"} 或 {"type":"open","id":"翻盖 id","hint":"掀开绿色的翻盖"}。要点的纸片在这一步之前要已经出场（不是 hidden，或前面 show 过）
  找一找：{"type":"find","who":"要东西的角色 id","hint":"找一找","things":[{"id":"apple1","word":"苹果"},{"id":"tree1","word":"树"}],"asks":["tree1","apple1"]}。things 列这一页上 4～8 个立着的纸片（stand），每个都是能一眼认出来、分得开的整样东西，word 是它的名字（孩子点到哪个都会念出名字，所以看得见的都列上）；asks 是要孩子找的 2～4 个（things 里的 id，按顺序要）。这一步的 say 只说一句让孩子做什么（“帮小红找一找！听好了，点她要的东西。”），角色要东西的话由书自己说
  数一数：{"type":"count","prefix":"tulip","n":5,"unit":"朵","hint":"一朵一朵点着数郁金香","who":"xiaoming"}。孩子一个一个点着数，点到的头上出现 1、2、3……并读出来，点过的不重复数，数完角色说“数到 5，一共 5 朵！”。
  prefix 是要数的纸片 id 前缀（同 calc 的 count），要数的纸片 id 写成“前缀 + 数字”（tulip1、tulip2……），别的东西换个前缀；n 是这一步书页上看得见的这种纸片的个数，unit 是量词（个、朵、只、根、本……），hint 要说出数的是什么（“点着数小鸭”“只数玩具，水果不数”）。要数的纸片宽 w ≥ 48，同一排中心距 ≥ 56（头上要出数字），放不下就排两排，两排底边 y 差 ≥ 90；最多 20 个。11～20 的数一数，第一排摆满 10 个，多出来的摆第二排（孩子端按一排一排、从左到右的顺序帮着数）。
  要数的东西 2～10 个（11～20 的课最多 20 个），每个 w 不小于 38，间隔不小于 50，一排超过 8 个就排两排。旁边可以摆别的东西让孩子分清“数什么、不数什么”（干扰的东西 id 用别的前缀）。
  “有几个”就用数一数：不要写“点一点最后一个”再出“有几个”的选择题；数完不要再问同一个数，可以接着问用到这个数的新问题（比多少、合起来、还剩几个）。
- "ask"：{"q":"问题","options":[{"text":"3 个"},{"text":"4 个"},{"asset":"emoji:🍐","text":"梨"}],"answer":正确选项的序号（从 0 开始）,"explain":"答对后说的话","wrong":[{"say":"为什么不对","acts":[]}, null, ...]}（wrong 和 options 一样长，正确的位置写 null；选项 2～4 个，正确答案的位置要随机）
  答案是一个数的选择题（算的、数的）都要加 "calc"：得出答案的算式，如 "calc":"5-2"、"calc":"(3+4)*2"、"calc":"3/4-1/4"；要数书页上的东西就写 count(纸片 id 的前缀)，如 "calc":"count(apple)" 数这一步看得见的 apple1、apple2……（所以同一种东西的 id 用同一个英文前缀加序号）。有余数的除法：商写 "a//b"，余数写 "a%%b"。程序会按 calc 算一遍核对答案。
一步里 task 和 ask 只能用一个。task、ask、focus、acts 里的 id 都必须是这一跨页 items 里有的。

【今天我学会了 learned】2～3 句，故事讲完时由学习助手一句一句读给孩子听。
- 从拆解单里“掌握”“理解”的知识点挑最重要的 2～3 个，一个知识点一句，按讲的顺序。
- 用孩子自己的话：像孩子回家跟爸爸妈妈说“我今天学会了……”后面接的那半句；最好带上故事里的一个例子（“5 比 3 大，写成 5>3”）。
- 不写“了解”“掌握”“能够”“知识点”“本课”这类老师的话；不写故事情节（“帮小红找到了小鸟”不算学会的东西）。
- 每句不超过 %[4]d 个字；算式、数、字词必须对。
- 最后一页的最后一步发一枚徽章（gain），它会挂到孩子书屋的荣誉墙上。

【作业 homework】3～4 道，照拆解单里“课后练习考的本领”出新题：{"type":"choice","stem":"..","options":["..",".."],"answer":0,"explain":"..","calc":"算式（答案是一个数时写，不能用 count）"} 或 {"type":"judge","stem":"..","answer":1,"explain":".."}（judge 的 answer：1 对、0 错）。

只输出一个 JSON 对象，不要别的字：
{"title":"故事名","goal":"这一课学会什么（一句话）","learned":["..",".."],"scenes":[],"spreads":[{"title":"这一页的小标题","art":"art:草地","left":{"prints":[{"t":"title","text":"这一页的小标题","sub":"课名 · 第一章"}]},"items":[],"steps":[]}],"homework":[]}`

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

// storyPrompt 写故事的材料：出处 + 拆解单。数学不给课本原文（例题要自己编）；语文、英语附一段课本内容，要学的字词、句子可以引用
func storyPrompt(in TalkInput, o *StoryOutline) string {
	var b strings.Builder
	b.WriteString(storyHead(in))
	b.WriteString("\n【拆解单】\n")
	b.WriteString(outlineText(o))
	if in.Subject != "math" && strings.TrimSpace(in.Material) != "" {
		b.WriteString("\n课本内容（只作参考：要学的字词、古诗、课文原句可以引用，别的不要照抄）：\n" + clip(in.Material, 4000))
	}
	return b.String()
}

// buildStory 照拆解单写故事，程序核对（数学、每页动手）；有要核对的地方，把问题告诉大模型改一轮（改完更少才用改过的）
func buildStory(ctx context.Context, in TalkInput, o *StoryOutline, scenes, assets []Option) (script, scenesOut, title, model, notes string, err error) {
	sys := fmt.Sprintf(storySystem, gradeText(in.Grade), optionText(scenes, true), optionText(assets, true), learnedMax(in.Grade))
	msgs := []llm.Message{{Role: "user", Content: storyPrompt(in, o)}}
	var lastErr error
	var found []StoryNote
	for try := 0; try < 2 && script == ""; try++ {
		script, scenesOut, title, model, lastErr = writeStory(ctx, sys, msgs)
		if lastErr != nil && errors.Is(lastErr, errNoModel) {
			return "", "", "", "", "", lastErr
		}
	}
	if script == "" {
		return "", "", "", "", "", lastErr
	}
	script, found = checkStory(script, in.Subject)
	if n := checkCount(found); n > 0 {
		var fb strings.Builder
		fb.WriteString("程序核对发现下面这些问题：\n")
		for _, x := range found {
			if x.Level == "check" {
				fb.WriteString("- " + x.Text + "\n")
			}
		}
		fb.WriteString("请只改这些地方（故事里故意写错、让孩子找错的算式可以保留），别的不要动，输出改好后的完整 JSON。")
		msgs = append(msgs, llm.Message{Role: "assistant", Content: script}, llm.Message{Role: "user", Content: fb.String()})
		if s2, sc2, t2, m2, err := writeStory(ctx, sys, msgs); err == nil {
			s2, f2 := checkStory(s2, in.Subject)
			if checkCount(f2) < n {
				script, scenesOut, title, model, found = s2, sc2, t2, m2, f2
			}
		}
	}
	return script, scenesOut, title, model, notesJSON(found), nil
}

var errNoModel = errors.New("还没有配置大模型：请管理员在「AI 模型管理」里添加并填好 API Key")

// writeStory 调一次大模型写（改）故事，过粗检查
func writeStory(ctx context.Context, sys string, msgs []llm.Message) (script, scenes, title, model string, err error) {
	res, err := storyChat(ctx, llm.Request{Scene: "course_story", System: sys, Messages: msgs, MaxTokens: 12000, JSON: true, Timeout: 8 * time.Minute})
	if err != nil {
		if errors.Is(err, llm.ErrNoProvider) {
			return "", "", "", "", errNoModel
		}
		return "", "", "", "", err
	}
	var raw map[string]any
	if err := llm.DecodeJSON(res.Text, &raw); err != nil {
		return "", "", "", "", errors.New("写出来的故事格式不对")
	}
	s, sc, t, err := NormalizeStory(raw)
	if err != nil {
		return "", "", "", "", err
	}
	return s, sc, t, res.Model, nil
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
	// 3D 纸艺舞台：stage 是内置场景名（如 "schoolyard"）或数据场景（对象），art 是素材表（key → 图）。
	// 少了它们孩子端就退回翻书，导入、后台改稿都要原样留着
	switch v := raw["stage"].(type) {
	case string:
		if s := strings.TrimSpace(v); s != "" {
			out["stage"] = clip(s, 40)
		}
	case map[string]any:
		out["stage"] = v
	}
	if a := jobj(raw["art"]); a != nil {
		out["art"] = a
	}
	// 今天我学会了（打磨第 9 条）：不留的话导入、生成都会把它丢掉
	if l := learnedLines(raw); len(l) > 0 {
		out["learned"] = l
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
