package course

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gogf/gf/v2/frame/g"

	"studybridge/internal/service/llm"
	"studybridge/internal/service/tts"
)

// “今天我学会了”（learned）单独补写：2026-12-25 起后台「核对」里能手写 / 让大模型写，story-learned 命令批量存。
// 只换 learned，故事别的地方不动（台词、纸片、坐标都不变）；改完的课要补合成纸条那几句声音。

// scriptMD5 写回前确认脚本没被别人改过用：按字节比（直接 script = ? 按列的排序规则比，大小写、拼音声调不同会被当成一样）
func scriptMD5(s string) string {
	sum := md5.Sum([]byte(s))
	return hex.EncodeToString(sum[:])
}

// gradeOfKey 版本|学科|年级|学期 里的年级（不对返回 0）
func gradeOfKey(bookKey string) int {
	parts := strings.Split(bookKey, "|")
	if len(parts) != 4 {
		return 0
	}
	n, _ := strconv.Atoi(parts[2])
	return n
}

// LearnedOf 一课现在的“今天我学会了”和每句最多几个字（后台打开编辑框时用）
func LearnedOf(ctx context.Context, id int64) (lines []string, max int, err error) {
	r, err := LoadStory(ctx, id)
	if err != nil {
		return nil, 0, err
	}
	if r == nil {
		return nil, 0, errors.New("故事不存在")
	}
	var raw map[string]any
	_ = json.Unmarshal([]byte(r.Script), &raw)
	for _, v := range jarr(raw, "learned") {
		if s, _ := v.(string); strings.TrimSpace(s) != "" {
			lines = append(lines, strings.TrimSpace(s))
		}
	}
	return lines, learnedMax(gradeOfKey(r.BookKey)), nil
}

// learnedLimit 2～3 句、每句不超过年级的字数
func learnedLimit(lines []string, max int) ([]string, error) {
	var out []string
	for _, s := range lines {
		if s = strings.TrimSpace(s); s != "" {
			out = append(out, s)
		}
	}
	if len(out) < 2 || len(out) > 3 {
		return nil, fmt.Errorf("写 2～3 句（现在 %d 句）", len(out))
	}
	for i, s := range out {
		if n := utf8.RuneCountInString(s); n > max {
			return nil, fmt.Errorf("第 %d 句 %d 个字，这个年级每句最多 %d 个字", i+1, n, max)
		}
	}
	return out, nil
}

// SaveLearned 换掉一课的“今天我学会了”并整课再核对一遍（程序能改的照改），上线状态不变。
// voice：这台电脑装了 CosyVoice、课已上线，就把这一课排进声音队列（网页服务里用；命令行进程马上退出，不排）
func SaveLearned(ctx context.Context, id int64, lines []string, voice bool) ([]StoryNote, error) {
	r, err := LoadStory(ctx, id)
	if err != nil {
		return nil, err
	}
	if r == nil {
		return nil, errors.New("故事不存在")
	}
	if r.Status != "done" {
		return nil, errors.New("故事还没写好")
	}
	if storyBusy(storyKey(r.BookKey, r.UnitTitle, r.LessonTitle)) {
		return nil, errors.New("这一课正在重新生成，等它写完再改")
	}
	lines, err = learnedLimit(lines, learnedMax(gradeOfKey(r.BookKey)))
	if err != nil {
		return nil, err
	}
	var raw map[string]any
	if err := json.Unmarshal([]byte(r.Script), &raw); err != nil {
		return nil, errors.New("脚本坏了：" + err.Error())
	}
	list := make([]any, len(lines))
	for i, s := range lines {
		list[i] = s
	}
	raw["learned"] = list
	script, notes := checkStory(mustJSON(raw), subjectOfKey(r.BookKey))
	// 读完到写回之间别人改过（后台另一个人存、重新生成、story-check 命令行）就不写：整段 script 写回会把别人改的盖掉
	res, err := g.Model("course_story").Ctx(ctx).Where("id", id).Where("MD5(script) = ?", scriptMD5(r.Script)).Data(g.Map{"script": script, "notes": notesJSON(notes), "modified_on": time.Now().Unix()}).Update()
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 && script != r.Script {
		return nil, errors.New("这一课刚被别人改过，重新打开再改")
	}
	if voice && r.Confirmed == 1 && tts.CosyReady(ctx) {
		_ = QueueStoryVoice(ctx, id)
	}
	return notes, nil
}

// RecheckResult 重新核对一课的结果
type RecheckResult struct {
	Id      int64
	Name    string
	Changed bool // 程序改了脚本（找一找里点不到的去掉了、答案序号改正了……）
	Notes   []StoryNote
}

// RecheckStories 按现在的核对规则把一本书写好的课重新核对一遍：程序能改的照改，后台「核对」里显示的结果跟着更新
// （核对结果是存的时候算的，后来加的规则——比如“今天我学会了”——要这样重算一遍才显示）
func RecheckStories(ctx context.Context, bookKey string) ([]RecheckResult, error) {
	var rows []StoryRow
	if err := g.Model("course_story").Ctx(ctx).Fields("id, unit_title, lesson_title, script, notes").Where("book_key", bookKey).Where("status", "done").OrderAsc("id").Scan(&rows); err != nil {
		return nil, err
	}
	var out []RecheckResult
	for _, r := range rows {
		if storyBusy(storyKey(bookKey, r.UnitTitle, r.LessonTitle)) {
			continue
		}
		script, notes := checkStory(r.Script, subjectOfKey(bookKey))
		nj := notesJSON(notes)
		name := r.UnitTitle
		if r.LessonTitle != "" {
			name += " · " + r.LessonTitle
		}
		res := RecheckResult{Id: r.Id, Name: name, Changed: script != r.Script, Notes: notes}
		if res.Changed || nj != r.Notes {
			data := g.Map{"notes": nj}
			if res.Changed {
				data["script"], data["modified_on"] = script, time.Now().Unix()
			}
			// 只在读出来以后没人改过时写（和 SaveLearned 一样）；被改过的这次跳过，下次再核
			if _, err := g.Model("course_story").Ctx(ctx).Where("id", r.Id).Where("MD5(script) = ?", scriptMD5(r.Script)).Data(data).Update(); err != nil {
				return out, err
			}
		}
		out = append(out, res)
	}
	return out, nil
}

const learnedSystem = `你是小学%[1]s的老师，给一节图画书故事课写结尾的“今天我学会了”。故事讲完时由学习助手一句一句读给孩子听。
- 写 2～3 句，从这一课最重要的 2～3 个知识点里挑，一个知识点一句，按课里讲的顺序。
- 用孩子自己的话：像孩子回家跟爸爸妈妈说“我今天学会了……”后面接的那半句；最好带上故事里的一个例子（“5 比 3 大，写成 5>3”）。
- 不写“了解”“掌握”“能够”“知识点”“本课”“学生”这类老师的话；不写故事情节（“帮小红找到了小鸟”不算学会的东西）。
- 每句不超过 %[2]d 个字；算式、数、字词必须对。
只输出 JSON：{"learned":["..",".."]}`

// DraftLearned 让大模型照拆解单和故事写“今天我学会了”（不存，后台编辑框里看过再存）
func DraftLearned(ctx context.Context, id int64) ([]string, error) {
	r, err := LoadStory(ctx, id)
	if err != nil {
		return nil, err
	}
	if r == nil || r.Status != "done" {
		return nil, errors.New("故事还没写好")
	}
	max := learnedMax(gradeOfKey(r.BookKey))
	var raw map[string]any
	_ = json.Unmarshal([]byte(r.Script), &raw)
	var b strings.Builder
	name := r.UnitTitle
	if r.LessonTitle != "" {
		name += " · " + r.LessonTitle
	}
	fmt.Fprintf(&b, "课：%s\n故事：%s\n", name, r.Title)
	if goal := jstr(raw, "goal"); goal != "" {
		b.WriteString("这一课学会什么：" + goal + "\n")
	}
	if o := parseOutline(r.Outline); o != nil {
		b.WriteString(outlineText(o))
	}
	// 故事里讲的话（例子从这里挑）
	var says strings.Builder
	for _, sp := range jarr(raw, "spreads") {
		for _, st := range jarr(jobj(sp), "steps") {
			if s := jstr(jobj(st), "say"); s != "" {
				says.WriteString(s + "\n")
			}
		}
	}
	b.WriteString("\n故事里讲的话：\n" + clip(says.String(), 3000))
	sys := fmt.Sprintf(learnedSystem, gradeText(gradeOfKey(r.BookKey)), max)
	msgs := []llm.Message{{Role: "user", Content: b.String()}}
	var lastErr error
	for try := 0; try < 2; try++ {
		res, err := storyChat(ctx, llm.Request{Scene: "course_story", System: sys, Messages: msgs, MaxTokens: 800, JSON: true, Timeout: 2 * time.Minute})
		if err != nil {
			if errors.Is(err, llm.ErrNoProvider) {
				return nil, errNoModel
			}
			return nil, err
		}
		var out struct {
			Learned []string `json:"learned"`
		}
		if err := llm.DecodeJSON(res.Text, &out); err != nil {
			lastErr = errors.New("写出来的格式不对")
			continue
		}
		lines, err := learnedLimit(out.Learned, max)
		if err == nil {
			return lines, nil
		}
		lastErr = err
		msgs = append(msgs, llm.Message{Role: "assistant", Content: res.Text}, llm.Message{Role: "user", Content: err.Error() + "，请改好再输出 JSON。"})
	}
	return nil, lastErr
}
