package tts

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gogf/gf/v2/frame/g"
)

// ---------------------------------------------------------------- 本地语音服务（voice/，Go + sherpa-onnx）
// 和后端在同一台服务器上、只听 127.0.0.1，不连任何外部服务：
//   普通朗读用 Kokoro（声音和现有的风格一一对应），家人的声音用 ZipVoice 克隆（录音 + 原文）
// 地址：config.yaml 的 app.tts.local.url，默认 http://127.0.0.1:8006

// kokoroSpeaker 声音 id → Kokoro 的声音
var kokoroSpeaker = map[string]string{
	"zh-CN-XiaoxiaoNeural": "zf_xiaoxiao", "zh-CN-XiaoyiNeural": "zf_xiaoyi", "zh-CN-YunxiNeural": "zm_yunxi", "zh-CN-YunxiaNeural": "zm_yunxia",
	"zh-CN-YunjianNeural": "zm_yunjian", "zh-CN-YunyangNeural": "zm_yunyang", "zh-CN-liaoning-XiaobeiNeural": "zf_xiaobei", "zh-CN-shaanxi-XiaoniNeural": "zf_xiaoni",
	"en-US-AnaNeural": "af_sky", "en-US-JennyNeural": "af_heart", "en-US-AriaNeural": "af_bella", "en-US-GuyNeural": "am_michael",
}

func localURL(ctx context.Context) string {
	return strings.TrimRight(g.Cfg().MustGet(ctx, "app.tts.local.url", "http://127.0.0.1:8006").String(), "/")
}

// LocalHealth 本地语音服务的状态（30 秒内问过就用上次的结果）
type LocalHealth struct {
	Ok       bool `json:"ok"`
	Kokoro   bool `json:"kokoro"`
	Zipvoice bool `json:"zipvoice"`
}

var (
	healthMu sync.Mutex
	healthAt time.Time
	health   LocalHealth
)

// Local 本地语音服务现在能不能用
func Local(ctx context.Context) LocalHealth {
	if !g.Cfg().MustGet(ctx, "app.tts.local.enabled", true).Bool() {
		return LocalHealth{}
	}
	healthMu.Lock()
	defer healthMu.Unlock()
	if time.Since(healthAt) < 30*time.Second {
		return health
	}
	healthAt = time.Now()
	health = LocalHealth{}
	cctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(cctx, http.MethodGet, localURL(ctx)+"/health", nil)
	if res, err := http.DefaultClient.Do(req); err == nil {
		defer res.Body.Close()
		_ = json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&health)
	}
	health.Ok = health.Ok && health.Kokoro
	return health
}

func localSynth(ctx context.Context, r Req) ([]byte, error) {
	body := map[string]any{"text": r.Text, "speed": max(0.5, min(2.0, 1+float64(r.RatePct)/100))}
	path := "/tts"
	if IsClone(r.Voice) {
		if r.RefWav == "" || r.RefText == "" {
			return nil, errors.New("找不到这个家人的录音")
		}
		path, body["ref_wav"], body["ref_text"] = "/clone", r.RefWav, r.RefText
	} else {
		body["speaker"] = kokoroSpeaker[r.Voice]
	}
	buf, _ := json.Marshal(body)
	// 克隆比普通朗读慢得多（CPU 上一句可能要十几秒）
	ctx, cancel := context.WithTimeout(ctx, 120*time.Second)
	defer cancel()
	hr, err := http.NewRequestWithContext(ctx, http.MethodPost, localURL(ctx)+path, bytes.NewReader(buf))
	if err != nil {
		return nil, err
	}
	hr.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(hr)
	if err != nil {
		return nil, fmt.Errorf("本地语音服务没有响应：%v", err)
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 20<<20))
	if res.StatusCode >= 300 {
		return nil, fmt.Errorf("本地语音服务 HTTP %d：%s", res.StatusCode, clip(string(data), 200))
	}
	if len(data) == 0 {
		return nil, errors.New("本地语音服务没有返回声音")
	}
	return data, nil
}

// IsClone 是不是家人的声音（clone:<id>）
func IsClone(voice string) bool { return strings.HasPrefix(voice, "clone:") }
