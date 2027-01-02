package course

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/gogf/gf/v2/frame/g"

	"studybridge/internal/service/tts"
)

// 故事课的声音提前合成（2026-12-13，CosyVoice 3，见 service/tts/cosy.go）
//
//	做故事课的电脑（本地语音服务装了 CosyVoice）：确认一课后在后台把这一课会读出来的每一句排队合成，一句几十秒；
//	导出文件带上声音（voice：文件名 → MP3 的 base64），生产导入后存进 storage/media/lesson-voice，孩子端直接播。
//	没合成到的句子孩子端照常用服务器朗读 / 浏览器语音。

// VoiceLine 一句会读出来的话和它的语气
type VoiceLine struct {
	Text string `json:"text"`
	Mood string `json:"mood,omitempty"`
}

// 孩子端讲课时自己说的话（web/src/book/lessons/runner.ts 的 PRAISE、RIGHT、FOUND 等，改了要两边一起改）
var (
	runnerPraise = []string{"做到了！", "真棒！", "太厉害了！", "对啦！"}
	runnerRight  = []string{"答对啦！", "完全正确！", "你真会观察！"}
	runnerFound  = []string{"找到啦！", "对啦！", "真会找！"}
	// 数一数（打磨第 10 条；runner.ts 的 COUNTED、COUNT_LEFT、CN_NUMS、countTotal，story.ts 的 COUNT_HINT）：只在这一课有数一数时加
	runnerCountHint  = "一个一个点着数"
	runnerCountLines = []string{"这个数过啦。", "还有没数到的，找一找。"}
	runnerNums       = []string{"一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十"}
	// 英文数一数（runner.ts 的 EN_NUMS，慢读）：只在这一课有 lang:"en" 的数一数时加
	runnerNumsEn = []string{"one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"}
	// 读选项（runner.ts 的 OPT_NO：“第 1 个，”+ 选项）和作业页的固定句（JUDGE_ASK、RIGHT_AGAIN、answerIs），2026-12-22
	runnerOptNo    = []string{"第 1 个，", "第 2 个，", "第 3 个，", "第 4 个，"}
	runnerHomework = []string{"对，还是错？", "对啦！改对了！", "答对啦！"}
	runnerFixed    = []string{"全都找到啦！", "不是这个哦。", "再想想，再仔细看看图。", "你猜好啦，我们掀开看看！", "讲完啦！最后做一做作业，看看你都学会了没有。", "这课你学过啦，想再听一遍就点这里。",
		// 故事讲完的纸条（打磨第 9 条；孩子端 runner.ts 的 LEARNED_HEAD … GO_HOMEWORK）
		"今天我学会了！", "故事讲完啦！", "点一下徽章，把它挂到书屋的荣誉墙上！", "挂好啦！回到书屋就能看到它。", "我们去做一做作业吧！"}
)

// vstr 和孩子端 story.ts 的 str() 一样：字符串（或数字）去掉首尾空白、最多 max 个字
func vstr(v any, max int) string {
	switch x := v.(type) {
	case string:
		return clip(strings.TrimSpace(x), max)
	case float64:
		return clip(fmt.Sprint(x), max)
	}
	return ""
}

// StoryLines 这一课孩子端会读出来的每一句（去重）。
// 和孩子端一致：怎么截字照 web/src/book/lessons/story.ts，讲课时怎么拼句子照 runner.ts（拼起来的句子在那边分段读，每段对上这里的一句）
func StoryLines(script string) []VoiceLine {
	var m map[string]any
	if json.Unmarshal([]byte(script), &m) != nil {
		return nil
	}
	seen := map[string]bool{}
	var out []VoiceLine
	add := func(text, mood string) {
		if text == "" {
			return
		}
		if _, ok := tts.LessonMoods[mood]; !ok {
			mood = ""
		}
		k := mood + "|" + text
		if seen[k] {
			return
		}
		seen[k] = true
		out = append(out, VoiceLine{text, mood})
	}
	asked := false
	counted := false                     // 有数一数
	countedCn, countedEn := false, false // 用中文 / 英文数（英语课 lang:"en"）
	for _, sp := range jarr(m, "spreads") {
		spm := jobj(sp)
		if spm == nil {
			continue
		}
		for _, s := range jarr(spm, "steps") {
			st := jobj(s)
			if st == nil {
				continue
			}
			say := vstr(st["say"], 80)
			if say == "" {
				continue
			}
			add(say, vstr(st["mood"], 8))
			// 书包卡片翻出来读名字（runner.ts readGot，和 story.ts 一样截 12 个字）
			for _, a := range jarr(st, "acts") {
				if am := jobj(a); am != nil && vstr(am["op"], 10) == "gain" {
					add(vstr(am["name"], 12), "")
				}
			}
			if q := jobj(st["ask"]); q != nil {
				asked = true
				ex := vstr(q["explain"], 80)
				if ex == "" {
					ex = "答对了！"
				}
				add(ex, "")
				for _, w := range jarr(q, "wrong") {
					if wm := jobj(w); wm != nil {
						add(vstr(wm["say"], 60), "")
					}
				}
				for i, o := range jarr(q, "options") {
					if i >= 4 {
						break
					}
					// 说完问题按顺序读选项（story.ts：选项是字符串或 {text}，最多 20 个字）
					add(runnerOptNo[i], "")
					if om := jobj(o); om != nil {
						add(vstr(om["text"], 40), "")
					} else {
						add(vstr(o, 40), "")
					}
					add(fmt.Sprintf("答案是第 %d 个。", i+1), "")
				}
				// 不 continue：选择题有毛病被孩子端去掉时，会改用这一步的 task（多合成几句不要紧，少了就会突然换成别的声音）
			}
			t := jobj(st["task"])
			if t == nil {
				continue
			}
			switch vstr(t["type"], 10) {
			case "tap":
				hint := vstr(t["hint"], 24)
				if hint == "" {
					hint = "点一点它"
				}
				add(hint, "")
			case "find":
				words := map[string]string{}
				for i, x := range jarr(t, "things") {
					if i >= 8 {
						break
					}
					if xm := jobj(x); xm != nil {
						if w := vstr(xm["word"], 16); w != "" {
							words[vstr(xm["id"], 40)] = w
							add(w, "")
						}
					}
				}
				for _, a := range jarr(t, "asks") {
					if w := words[vstr(a, 40)]; w != "" {
						add(w+"在哪里？点一点它。", "")
						add(w+"在哪儿呢？", "")
						add("看，"+w+"在这儿！", "")
					}
				}
			case "count":
				// 数一数（runner.ts runCount / countTap）：提示、一到二十（全站共用，合成一次）、“一共几”、三句插话
				hint := vstr(t["hint"], 24)
				if hint == "" {
					hint = runnerCountHint
				}
				add(hint, "")
				counted = true
				n, _ := jnum(t, "n")
				if vstr(t["lang"], 4) == "en" {
					countedEn = true
					if k := int(n); k >= 2 && k <= 20 {
						add(countTotalEn(k, EnCountUnit(vstr(t["unit"], 16))), "慢读")
					}
					break
				}
				countedCn = true
				unit := vstr(t["unit"], 4)
				if unit == "" || utf8.RuneCountInString(unit) > 2 {
					unit = "个"
				}
				if k := int(n); k >= 2 && k <= 20 {
					add(countTotal(k, unit), "")
				}
			}
		}
	}
	// 作业页（HomeworkPage.vue）：读题、读选项，答完读“答对啦 / 答案是“xx”。”和为什么；和 story.ts 的 homework() 一样截字
	hw := 0
	for _, h := range jarr(m, "homework") {
		hm := jobj(h)
		if hm == nil || hw >= 5 {
			continue
		}
		stem := vstr(hm["stem"], 80)
		if stem == "" {
			continue
		}
		var opts []string
		if vstr(hm["type"], 10) == "judge" {
			opts = []string{"错", "对"}
		} else {
			for _, o := range jarr(hm, "options") {
				if t := vstr(o, 40); t != "" && len(opts) < 4 {
					opts = append(opts, t)
				}
			}
			if len(opts) < 2 {
				continue
			}
		}
		hw++
		add(stem, "")
		for i, o := range opts {
			if vstr(hm["type"], 10) != "judge" {
				add(runnerOptNo[i], "")
				add(o, "")
			}
			add("答案是“"+o+"”。", "")
		}
		add(vstr(hm["explain"], 80), "")
	}
	if hw > 0 {
		for _, s := range runnerHomework {
			add(s, "")
		}
	}
	for _, s := range runnerPraise {
		add(s, "")
	}
	if asked {
		for _, s := range runnerRight {
			add(s, "")
		}
	}
	for _, s := range runnerFound {
		add(s, "")
	}
	for _, s := range runnerFixed {
		add(s, "")
	}
	// 数一数的句子只在这一课有数一数时才加（加进 runnerFixed 的话，600 多课都会显示没合成完，架构师 12-23）
	if counted {
		for _, s := range runnerCountLines {
			add(s, "")
		}
		if countedCn {
			for _, s := range runnerNums {
				add(s, "")
			}
		}
		if countedEn {
			for _, s := range runnerNumsEn {
				add(s, "慢读")
			}
		}
	}
	// 今天我学会了每一句（孩子端 story.ts 裁到 45 个字）
	for _, v := range jarr(m, "learned") {
		if s, _ := v.(string); strings.TrimSpace(s) != "" {
			add(clip(strings.TrimSpace(s), 45), "")
		}
	}
	return out
}

// VoiceStatus 一课的声音合成到哪儿了
type VoiceStatus struct {
	Total   int    `json:"total"`
	Ready   int    `json:"ready"`
	Queued  bool   `json:"queued"`
	Working bool   `json:"working"`
	Error   string `json:"error,omitempty"`
}

// StoryVoiceMap 孩子端用：这句话 → 提前合成好的声音地址（只给合成好了的）
func StoryVoiceMap(ctx context.Context, script string) map[string]string {
	out := map[string]string{}
	for _, l := range StoryLines(script) {
		if _, ok := out[l.Text]; ok {
			continue
		}
		if k := tts.LessonVoiceKey(l.Text, l.Mood); tts.HasLessonVoice(ctx, k) {
			out[l.Text] = tts.LessonVoiceURL(k)
		}
	}
	return out
}

// ---------------------------------------------------------------- 合成：在另一个进程里一课一课合成（一键合成声音，见 story_batch.go）

// StoryVoiceStatus 这一课的声音：一共几句、合成好几句（排队、正在合成由 BatchOverlay 填）
func StoryVoiceStatus(ctx context.Context, id int64, script string) VoiceStatus {
	lines := StoryLines(script)
	s := VoiceStatus{Total: len(lines)}
	for _, l := range lines {
		if tts.HasLessonVoice(ctx, tts.LessonVoiceKey(l.Text, l.Mood)) {
			s.Ready++
		}
	}
	return s
}

// FillVoiceStat 后台列表：写好了的课填上声音合成到哪儿了（列表不带脚本，这里另外取）
func FillVoiceStat(ctx context.Context, list []StoryRow) {
	var ids []int64
	for _, r := range list {
		if r.Status == "done" {
			ids = append(ids, r.Id)
		}
	}
	if len(ids) == 0 {
		return
	}
	rows, err := g.Model("course_story").Ctx(ctx).Fields("id, script").WhereIn("id", ids).All()
	if err != nil {
		return
	}
	scripts := map[int64]string{}
	for _, r := range rows {
		scripts[r["id"].Int64()] = r["script"].String()
	}
	for i := range list {
		if s, ok := scripts[list[i].Id]; ok {
			st := StoryVoiceStatus(ctx, list[i].Id, s)
			list[i].VoiceStat = &st
		}
	}
}

// QueueStoryVoice 合成这一课所在教材里确认过的课的声音（另起一个进程，已经在合成的不重复开）；本地没开 CosyVoice 返回错误
func QueueStoryVoice(ctx context.Context, id int64) error {
	row, err := LoadStory(ctx, id)
	if err != nil {
		return err
	}
	if row == nil {
		return errors.New("这个故事不存在")
	}
	b, err := bookOfKey(ctx, row.BookKey)
	if err != nil {
		return err
	}
	_, err = StartBatch(ctx, b, "voice")
	return err
}

// synthStory 一句一句合成这一课还没有的声音；连着 3 句失败就停（语音服务多半出问题了）。
// onLine 每句前后报进度（合成好几句 / 一共几句），返回 false 就停下（一键合成声音时点了停止）
func synthStory(ctx context.Context, id int64, onLine func(done, total int) bool) error {
	row, err := LoadStory(ctx, id)
	if err != nil {
		return err
	}
	if row == nil || row.Status != "done" {
		return nil
	}
	lines := StoryLines(row.Script)
	ready := 0
	for _, l := range lines {
		if tts.HasLessonVoice(ctx, tts.LessonVoiceKey(l.Text, l.Mood)) {
			ready++
		}
	}
	fails, failed := 0, 0 // 连着失败几句、一共失败几句
	var lastErr error
	for _, l := range lines {
		if tts.HasLessonVoice(ctx, tts.LessonVoiceKey(l.Text, l.Mood)) {
			continue
		}
		if onLine != nil && !onLine(ready, len(lines)) {
			return nil
		}
		if err := tts.SynthLessonVoice(ctx, l.Text, l.Mood); err != nil {
			failed++
			lastErr = err
			if fails++; fails >= 3 {
				return fmt.Errorf("连着 %d 句没合成出来：%v", fails, err)
			}
			continue
		}
		fails = 0
		ready++
	}
	if onLine != nil {
		onLine(ready, len(lines))
	}
	// 零星几句没合成出来也要报出来，别算成“声音齐了”（12-24 升国旗缺一句却显示齐了）
	if failed > 0 {
		return fmt.Errorf("有 %d 句没合成出来：%v", failed, lastErr)
	}
	return nil
}

// ---------------------------------------------------------------- 导出、导入时带上声音

// exportVoices 这些课合成好的声音：文件名 → MP3 的 base64
func exportVoices(ctx context.Context, scripts []string) map[string]string {
	out := map[string]string{}
	for _, s := range scripts {
		for _, l := range StoryLines(s) {
			k := tts.LessonVoiceKey(l.Text, l.Mood)
			if _, ok := out[k]; ok {
				continue
			}
			if b, err := os.ReadFile(tts.LessonVoicePath(ctx, k)); err == nil && len(b) > 0 {
				out[k] = base64.StdEncoding.EncodeToString(b)
			}
		}
	}
	return out
}

// importVoices 存下文件里带的声音：文件名要像 LessonVoiceKey、内容要像 MP3、一句不超过 2MB。
// 已有的一模一样就跳过，内容不同就覆盖（2026-12-20：本地换了合成参数重新合成过，文件名没变，生产要换成新的）。返回存了几句（新的 + 覆盖的）
func importVoices(ctx context.Context, voices map[string]string) (int, error) {
	n := 0
	for k, v := range voices {
		if !tts.ValidLessonVoiceKey(k) {
			continue
		}
		b, err := base64.StdEncoding.DecodeString(v)
		if err != nil || len(b) < 4 || len(b) > 2<<20 || !isMP3(b) {
			continue
		}
		if old, err := os.ReadFile(tts.LessonVoicePath(ctx, k)); err == nil && bytes.Equal(old, b) {
			continue
		}
		if err := tts.SaveLessonVoice(ctx, k, b); err != nil {
			return n, err
		}
		n++
	}
	return n, nil
}

// isMP3 开头是 ID3 标签或 MP3 帧同步字
func isMP3(b []byte) bool {
	return string(b[:3]) == "ID3" || (b[0] == 0xFF && b[1]&0xE0 == 0xE0)
}

// EnCountUnit 英文数一数的 unit（story.ts 一样）：英文字母和空格、最多 16 个字，不合格的用 things
func EnCountUnit(u string) string {
	u = strings.TrimSpace(u)
	if u == "" || len(u) > 16 || !enUnitRe.MatchString(u) {
		return "things"
	}
	return u
}

var enUnitRe = regexp.MustCompile(`^[A-Za-z][A-Za-z ]*$`)

// countTotalEn 英文数完说的那句（runner.ts 的 countTotalEn，一字不差）：“Seven apples!”
func countTotalEn(n int, unit string) string {
	w := runnerNumsEn[n-1]
	return strings.ToUpper(w[:1]) + w[1:] + " " + unit + "!"
}

// countTotal 数完说的那句（runner.ts 的 countTotal，一字不差）
func countTotal(n int, unit string) string {
	return fmt.Sprintf("数到 %d，一共 %d %s！", n, n, unit)
}
