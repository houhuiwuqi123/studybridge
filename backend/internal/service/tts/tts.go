// Package tts 语音合成：讲一讲的老师、学习助手、故事、英语……所有朗读都可以走服务器合成，
// 每台设备听到的都是同一个真人感的声音（不再依赖各家浏览器自带的语音），合成好的声音存下来反复用。
//
// 引擎（config.yaml 的 app.tts.engine，默认 auto：本地语音服务开着就用它，其次配了哪个用哪个，都没有就用浏览器语音）：
//   - local   本地语音服务（voice/ 的 Go 程序，sherpa-onnx：Kokoro 朗读 + ZipVoice 克隆家人的声音），不连任何外部服务
//   - azure   微软 Azure 语音服务（官方接口，要 Key，每月有免费额度）：Xiaoxiao、Yunxi 这些 Neural 声音，
//     还能用 express-as 指定说话风格（温柔、欢快、讲故事……）
//   - openai  OpenAI 兼容的 /audio/speech：OpenAI gpt-4o-mini-tts（按“声音设计”的说明调语气），
//     或者自己在有显卡的机器上部署的语音服务（VoiceStudio、CosyVoice 等提供兼容接口的）
//   - browser 不用服务器合成，只用浏览器自带的语音
//
// 设计参考 VoiceStudio：多引擎可换、按角色设计声音（老师、各个助手形象）、按句切分、合成结果缓存。
package tts

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gogf/gf/v2/frame/g"
)

// Req 一段要读的话
type Req struct {
	Text    string `json:"text"`
	Voice   string `json:"voice"`    // 声音 id（Voices 里的 id）
	RatePct int    `json:"rate_pct"` // 语速：-50 ~ +100（%）
	PitchHz int    `json:"pitch_hz"` // 音调：-50 ~ +50（Hz）
	// Mood 说话风格（azure 的 express-as：gentle、cheerful、affectionate、narration-relaxed……）
	Mood string `json:"mood"`
	// Style 声音设计的说明（openai 引擎用来调语气，如“像温和的小学老师，不急不慢”）
	Style string `json:"style"`
	// RefWav、RefText 家人的声音（clone:<id>）的录音文件和原文：由后端按 id 查出来填，不从前端收
	RefWav  string `json:"-"`
	RefText string `json:"-"`
}

// Voice 可选的声音
type Voice struct {
	Id     string `json:"id"`
	Name   string `json:"name"`
	Lang   string `json:"lang"`
	Gender string `json:"gender"`
	Desc   string `json:"desc"`
}

// Voices 挑出来适合小学生的 Neural 声音（id 同 Azure 的声音名）
var Voices = []Voice{
	{"zh-CN-XiaoxiaoNeural", "晓晓", "zh-CN", "女", "温暖亲切"},
	{"zh-CN-XiaoyiNeural", "晓伊", "zh-CN", "女", "活泼可爱"},
	{"zh-CN-YunxiNeural", "云希", "zh-CN", "男", "阳光少年"},
	{"zh-CN-YunxiaNeural", "云夏", "zh-CN", "男", "童声"},
	{"zh-CN-YunjianNeural", "云健", "zh-CN", "男", "沉稳有力"},
	{"zh-CN-YunyangNeural", "云扬", "zh-CN", "男", "专业播音"},
	{"zh-CN-liaoning-XiaobeiNeural", "晓北", "zh-CN", "女", "东北口音"},
	{"zh-CN-shaanxi-XiaoniNeural", "晓妮", "zh-CN", "女", "陕西口音"},
	{"en-US-AnaNeural", "Ana", "en-US", "女", "美式童声"},
	{"en-US-JennyNeural", "Jenny", "en-US", "女", "美式，清楚亲切"},
	{"en-US-AriaNeural", "Aria", "en-US", "女", "美式，自然"},
	{"en-US-GuyNeural", "Guy", "en-US", "男", "美式，沉稳"},
}

// moods 允许的说话风格（Azure 不支持的风格会忽略，按普通语气读）
var moods = map[string]bool{"gentle": true, "cheerful": true, "affectionate": true, "calm": true, "friendly": true, "lyrical": true,
	"narration-relaxed": true, "narration-professional": true, "poetry-reading": true, "excited": true, "chat": true, "serious": true}

func validVoice(id string) bool {
	if IsClone(id) {
		return len(id) > 6 && strings.Trim(id[6:], "0123456789") == ""
	}
	for _, v := range Voices {
		if v.Id == id {
			return true
		}
	}
	return false
}

func azureReady(ctx context.Context) bool {
	return g.Cfg().MustGet(ctx, "app.tts.azure.key", "").String() != "" && g.Cfg().MustGet(ctx, "app.tts.azure.region", "").String() != ""
}

func openaiReady(ctx context.Context) bool {
	if g.Cfg().MustGet(ctx, "app.tts.openai.baseUrl", "").String() != "" {
		return true
	}
	n, _ := g.Model("ai_provider").Ctx(ctx).Where("status", 1).Where("vendor", "openai").WhereNot("api_key", "").Count()
	return n > 0
}

// 引擎坏了（Key 不对、没余额、被限流）先停 10 分钟：这段时间告诉前端用浏览器语音，
// 免得每读一句都要等服务器失败一次
var (
	downMu     sync.Mutex
	downUntil  = map[string]time.Time{}
	downReason = map[string]string{}
)

const downFor = 10 * time.Minute

func markDown(engine string, err error) {
	msg := err.Error()
	for _, code := range []string{"HTTP 401", "HTTP 403", "HTTP 429", "key 或 region 不对", "没有配置"} {
		if strings.Contains(msg, code) {
			downMu.Lock()
			downUntil[engine], downReason[engine] = time.Now().Add(downFor), clip(msg, 160)
			downMu.Unlock()
			return
		}
	}
}

// Down 引擎暂停中的原因（没暂停返回空）
func Down(engine string) string {
	downMu.Lock()
	defer downMu.Unlock()
	if time.Now().Before(downUntil[engine]) {
		return downReason[engine]
	}
	return ""
}

// Engine 现在用的引擎：local / azure / openai / browser（配置的引擎暂停中时是 browser）
func Engine(ctx context.Context) string {
	if e := configured(ctx); e != "browser" && Down(e) == "" {
		return e
	}
	return "browser"
}

// Configured 配置上选中的引擎（不管它现在能不能用）
func Configured(ctx context.Context) string { return configured(ctx) }

func configured(ctx context.Context) string {
	switch e := strings.ToLower(g.Cfg().MustGet(ctx, "app.tts.engine", "auto").String()); e {
	case "local", "azure", "openai", "browser":
		return e
	}
	// auto：本地语音服务开着就用它；其次配了 Azure 用 Azure，配了 OpenAI（或兼容服务）用它；都没有就用浏览器
	if Local(ctx).Ok {
		return "local"
	}
	if azureReady(ctx) {
		return "azure"
	}
	if g.Cfg().MustGet(ctx, "app.tts.openai.enabled", true).Bool() && openaiReady(ctx) {
		return "openai"
	}
	return "browser"
}

// MaxText 一段最多多少字（前端按句切好再来）
const MaxText = 400

var (
	flightMu sync.Mutex
	flight   = map[string]chan struct{}{}
	// sem 同时最多合成几段，别把语音服务打得太快
	sem = make(chan struct{}, 4)
)

func storageDir(ctx context.Context) string {
	return filepath.Join(g.Cfg().MustGet(ctx, "app.storagePath", "storage").String(), "media", "tts")
}

// Normalize 整理请求：去掉首尾空白、限制长度、语速音调限制在范围里、声音和风格不认识就用默认
func Normalize(r Req) Req {
	r.Text = strings.TrimSpace(r.Text)
	if utf8.RuneCountInString(r.Text) > MaxText {
		r.Text = string([]rune(r.Text)[:MaxText])
	}
	r.RatePct = max(-50, min(100, r.RatePct))
	r.PitchHz = max(-50, min(50, r.PitchHz))
	if !validVoice(r.Voice) {
		r.Voice = "zh-CN-XiaoxiaoNeural"
	}
	if !moods[r.Mood] {
		r.Mood = ""
	}
	if utf8.RuneCountInString(r.Style) > 200 {
		r.Style = string([]rune(r.Style)[:200])
	}
	return r
}

// URL 这段话的声音地址（/media/tts/…mp3）：存过的直接给，没有就合成、存好再给；同样的话同时来只合成一次
func URL(ctx context.Context, r Req) (string, error) {
	engine := Engine(ctx)
	if engine == "browser" {
		return "", errors.New("没有开服务器朗读")
	}
	r = Normalize(r)
	if r.Text == "" {
		return "", errors.New("没有要读的字")
	}
	extra := r.Mood
	switch {
	case engine == "openai":
		extra = r.Style
	case IsClone(r.Voice):
		extra = r.RefWav
	case engine == "local":
		extra = ""
	}
	// 家人的声音只有本地语音服务能读
	if IsClone(r.Voice) && engine != "local" {
		return "", errors.New("家人的声音要用本地语音服务")
	}
	sum := sha1.Sum([]byte(fmt.Sprintf("%s|%s|%d|%d|%s|%s", engine, r.Voice, r.RatePct, r.PitchHz, extra, r.Text)))
	name := hex.EncodeToString(sum[:])
	path := filepath.Join(storageDir(ctx), name[:2], name+".mp3")
	url := "/media/tts/" + name[:2] + "/" + name + ".mp3"
	if fi, err := os.Stat(path); err == nil && fi.Size() > 0 {
		return url, nil
	}

	flightMu.Lock()
	if ch, ok := flight[name]; ok {
		flightMu.Unlock()
		select {
		case <-ch:
		case <-ctx.Done():
			return "", ctx.Err()
		}
		if fi, err := os.Stat(path); err == nil && fi.Size() > 0 {
			return url, nil
		}
		return "", errors.New("合成失败")
	}
	ch := make(chan struct{})
	flight[name] = ch
	flightMu.Unlock()
	defer func() {
		flightMu.Lock()
		delete(flight, name)
		flightMu.Unlock()
		close(ch)
	}()

	select {
	case sem <- struct{}{}:
	case <-ctx.Done():
		return "", ctx.Err()
	}
	defer func() { <-sem }()
	var audio []byte
	var err error
	switch engine {
	case "local":
		audio, err = localSynth(ctx, r)
	case "openai":
		audio, err = openaiSynth(ctx, r)
	default:
		audio, err = azureSynth(ctx, r)
	}
	if err != nil {
		g.Log().Warning(ctx, "语音合成失败：", err)
		markDown(engine, err)
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return "", err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, audio, 0o644); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, path); err != nil {
		return "", err
	}
	return url, nil
}
