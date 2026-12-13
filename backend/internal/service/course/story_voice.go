package course

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/os/gctx"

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
	runnerFixed  = []string{"全都找到啦！", "不是这个哦。", "再想想，换个方向看看？", "讲完啦！最后做一做作业，看看你都学会了没有。"}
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
				for i := range jarr(q, "options") {
					if i < 4 {
						add(fmt.Sprintf("答案是第 %d 个。", i+1), "")
					}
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
						if w := vstr(xm["word"], 12); w != "" {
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
			}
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

// ---------------------------------------------------------------- 排队合成：一次只合成一句（CPU 上一句几十秒），一课一课按先后来

var (
	voiceMu      sync.Mutex
	voiceQueue   []int64
	voiceCurrent int64
	voiceErr     = map[int64]string{}
)

// StoryVoiceStatus 这一课的声音：一共几句、合成好几句、是不是在排队 / 正在合成、上次失败的原因
func StoryVoiceStatus(ctx context.Context, id int64, script string) VoiceStatus {
	lines := StoryLines(script)
	s := VoiceStatus{Total: len(lines)}
	for _, l := range lines {
		if tts.HasLessonVoice(ctx, tts.LessonVoiceKey(l.Text, l.Mood)) {
			s.Ready++
		}
	}
	voiceMu.Lock()
	defer voiceMu.Unlock()
	s.Working = voiceCurrent == id
	for _, q := range voiceQueue {
		if q == id {
			s.Queued = true
		}
	}
	s.Error = voiceErr[id]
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

// QueueStoryVoice 把这一课排进合成队列（已经在排的不重复排）；本地语音服务没装 CosyVoice 返回错误
func QueueStoryVoice(ctx context.Context, id int64) error {
	if !tts.CosyReady(ctx) {
		return errors.New("这台电脑没开故事课声音合成服务（CosyVoice）：./local.sh cosy-setup 装一次，./local.sh start 会一起启动")
	}
	voiceMu.Lock()
	defer voiceMu.Unlock()
	delete(voiceErr, id)
	if voiceCurrent == id {
		// 正在合成：做完这一轮再来一轮（中间改过脚本的话，新句子也能合成上）
		voiceQueue = append(voiceQueue, id)
		return nil
	}
	for _, q := range voiceQueue {
		if q == id {
			return nil
		}
	}
	voiceQueue = append(voiceQueue, id)
	if voiceCurrent == 0 && len(voiceQueue) == 1 {
		go voiceWorker()
	}
	return nil
}

func voiceWorker() {
	ctx := gctx.New()
	for {
		voiceMu.Lock()
		if len(voiceQueue) == 0 {
			voiceCurrent = 0
			voiceMu.Unlock()
			return
		}
		id := voiceQueue[0]
		voiceQueue = voiceQueue[1:]
		voiceCurrent = id
		voiceMu.Unlock()
		if err := synthStory(ctx, id); err != nil {
			g.Log().Warning(ctx, "故事课声音合成失败：", id, err)
			voiceMu.Lock()
			voiceErr[id] = err.Error()
			voiceMu.Unlock()
		}
	}
}

// synthStory 一句一句合成这一课还没有的声音；连着 3 句失败就停（语音服务多半出问题了）
func synthStory(ctx context.Context, id int64) error {
	row, err := LoadStory(ctx, id)
	if err != nil {
		return err
	}
	if row == nil || row.Status != "done" {
		return nil
	}
	fails := 0
	for _, l := range StoryLines(row.Script) {
		if tts.HasLessonVoice(ctx, tts.LessonVoiceKey(l.Text, l.Mood)) {
			continue
		}
		if err := tts.SynthLessonVoice(ctx, l.Text, l.Mood); err != nil {
			if fails++; fails >= 3 {
				return fmt.Errorf("连着 %d 句没合成出来：%v", fails, err)
			}
			continue
		}
		fails = 0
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

// importVoices 存下文件里带的声音（已有的跳过）：文件名要像 LessonVoiceKey、内容要像 MP3、一句不超过 2MB。返回存了几句
func importVoices(ctx context.Context, voices map[string]string) (int, error) {
	n := 0
	for k, v := range voices {
		if !tts.ValidLessonVoiceKey(k) || tts.HasLessonVoice(ctx, k) {
			continue
		}
		b, err := base64.StdEncoding.DecodeString(v)
		if err != nil || len(b) < 4 || len(b) > 2<<20 || !isMP3(b) {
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
