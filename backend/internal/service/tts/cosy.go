package tts

import (
	"bytes"
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gogf/gf/v2/frame/g"
)

// ---------------------------------------------------------------- 故事课提前合成的声音（CosyVoice 3，2026-12-13 试听后选定）
// 故事课声音合成服务（voice/cosyvoice，纯 Go 小程序，只听 127.0.0.1:8007，./local.sh cosy-setup 安装）开着才能合成：
// 一句要几十秒，所以只在做故事课的电脑上、确认一课后在后台一句句合成，
// 存在 storage/media/lesson-voice/，导出故事课时带上，生产导入后直接播（生产不合成）。
// 文件名 = sha1(引擎|声音|语气|这句话)：同样的话不管在哪一课都只合成一次；改了台词只合成改了的句子。

// LessonVoice 故事课用哪个参考声音（voice/cosyvoice/main.go 的 voices）。换声音就改这里：文件名跟着变，旧的不会被当成新声音
const LessonVoice = "story"

// LessonMoods 台词能写的语气（故事课脚本里 step 的 mood）→ 给 CosyVoice 的语气说明。
// 试听时“好奇、温柔、悄悄话、夸奖”加语气读更好，平常的话（兴奋、欢快、提问、讲故事）照原声读更自然，所以只在需要时才写 mood
var LessonMoods = map[string]string{
	"温柔":  "请用温柔、耐心的语气说这句话。",
	"好奇":  "请用好奇、疑惑的语气说这句话。",
	"悄悄话": "请用悄悄话的语气，轻声细语地说这句话。",
	"夸奖":  "请用热情夸奖的语气说这句话。",
	"惊讶":  "请用惊讶的语气说这句话。",
	"着急":  "请用着急的语气说这句话。",
	"难过":  "请用难过、失落的语气说这句话。",
	"神秘":  "请用神秘兮兮的语气，慢慢地说这句话。",
	// 英语课的英文示范句（2026-12-30 产品定：零基础孩子要模仿，稍慢、连着读，同一句全课一个读法）
	"慢读": "请用清楚、稍慢的标准英语发音说这句话，句子连着读，不要一个词一个词地停顿。",
}

// LessonVoiceKey 一句台词的声音文件名（不带扩展名）：语气不认识的当没写
func LessonVoiceKey(text, mood string) string {
	if _, ok := LessonMoods[mood]; !ok {
		mood = ""
	}
	sum := sha1.Sum([]byte("cosyvoice3|" + LessonVoice + "|" + mood + "|" + strings.TrimSpace(text)))
	return hex.EncodeToString(sum[:])
}

// ValidLessonVoiceKey 是不是 LessonVoiceKey 那样的名字（导入时检查，免得写出目录外）
func ValidLessonVoiceKey(key string) bool {
	if len(key) != 40 {
		return false
	}
	_, err := hex.DecodeString(key)
	return err == nil && strings.ToLower(key) == key
}

func lessonVoiceDir(ctx context.Context) string {
	return filepath.Join(g.Cfg().MustGet(ctx, "app.storagePath", "storage").String(), "media", "lesson-voice")
}

// LessonVoicePath 声音文件在硬盘上的位置
func LessonVoicePath(ctx context.Context, key string) string {
	return filepath.Join(lessonVoiceDir(ctx), key[:2], key+".mp3")
}

// LessonVoiceURL 声音的地址（/media 是静态目录）
func LessonVoiceURL(key string) string { return "/media/lesson-voice/" + key[:2] + "/" + key + ".mp3" }

// HasLessonVoice 这句合成过没有
func HasLessonVoice(ctx context.Context, key string) bool {
	fi, err := os.Stat(LessonVoicePath(ctx, key))
	return err == nil && fi.Size() > 0
}

// SaveLessonVoice 存一句的声音（先写临时文件再改名，不会留下半个文件）
func SaveLessonVoice(ctx context.Context, key string, mp3 []byte) error {
	if !ValidLessonVoiceKey(key) {
		return errors.New("声音文件名不对")
	}
	p := LessonVoicePath(ctx, key)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	tmp := p + ".tmp"
	if err := os.WriteFile(tmp, mp3, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, p)
}

func cosyURL(ctx context.Context) string {
	return strings.TrimRight(g.Cfg().MustGet(ctx, "app.tts.cosyvoice.url", "http://127.0.0.1:8007").String(), "/")
}

var (
	cosyMu sync.Mutex
	cosyAt time.Time
	cosyOk bool
)

// CosyReady 故事课声音合成服务开着、装好了没有（能不能提前合成故事课的声音；30 秒内问过就用上次的结果）
func CosyReady(ctx context.Context) bool {
	cosyMu.Lock()
	defer cosyMu.Unlock()
	if time.Since(cosyAt) < 30*time.Second {
		return cosyOk
	}
	cosyAt, cosyOk = time.Now(), false
	// 探测不跟着请求取消：后台点一下就走开，请求被取消会把 false 缓存 30 s（架构师候选 5 技术关低项）
	cctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(cctx, http.MethodGet, cosyURL(ctx)+"/health", nil)
	if res, err := http.DefaultClient.Do(req); err == nil {
		defer res.Body.Close()
		var h struct {
			Ok bool `json:"ok"`
		}
		_ = json.NewDecoder(io.LimitReader(res.Body, 1<<16)).Decode(&h)
		cosyOk = h.Ok
	}
	return cosyOk
}

// SynthLessonVoice 合成一句存起来（已经有的跳过）。一句要几十秒，调用方自己排队
func SynthLessonVoice(ctx context.Context, text, mood string) error {
	text = strings.TrimSpace(text)
	if text == "" || utf8.RuneCountInString(text) > MaxText {
		return errors.New("台词是空的或太长")
	}
	key := LessonVoiceKey(text, mood)
	if HasLessonVoice(ctx, key) {
		return nil
	}
	buf, _ := json.Marshal(map[string]string{"text": text, "instruct": LessonMoods[mood], "voice": LessonVoice})
	cctx, cancel := context.WithTimeout(ctx, 11*time.Minute)
	defer cancel()
	hr, err := http.NewRequestWithContext(cctx, http.MethodPost, cosyURL(ctx)+"/cosy", bytes.NewReader(buf))
	if err != nil {
		return err
	}
	hr.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(hr)
	if err != nil {
		return fmt.Errorf("故事课声音合成服务没有响应：%v", err)
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 20<<20))
	if res.StatusCode >= 300 {
		return fmt.Errorf("故事课声音合成服务 HTTP %d：%s", res.StatusCode, clip(string(data), 300))
	}
	if len(data) == 0 {
		return errors.New("故事课声音合成服务没有返回声音")
	}
	return SaveLessonVoice(ctx, key, data)
}
