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
	"time"

	"github.com/gogf/gf/v2/frame/g"
)

// openaiVoice 声音 id → OpenAI 的声音（同样的角色用相近的音色）
var openaiVoice = map[string]string{
	"zh-CN-XiaoxiaoNeural": "nova", "zh-CN-XiaoyiNeural": "shimmer", "zh-CN-YunxiNeural": "echo", "zh-CN-YunxiaNeural": "fable",
	"zh-CN-YunjianNeural": "onyx", "zh-CN-YunyangNeural": "ash", "zh-CN-liaoning-XiaobeiNeural": "coral", "zh-CN-shaanxi-XiaoniNeural": "coral",
	"en-US-AnaNeural": "shimmer", "en-US-JennyNeural": "nova", "en-US-AriaNeural": "alloy", "en-US-GuyNeural": "onyx",
}

// openaiSynth POST {地址}/audio/speech（OpenAI 的格式）
//
//	地址和 Key：app.tts.openai.baseUrl / apiKey；没填就用模型管理里第一个启用的 OpenAI 模型的
//	模型：app.tts.openai.model，默认 gpt-4o-mini-tts（支持 instructions，按声音设计的说明调语气）
//	声音：app.tts.openai.voice 填了就都用它（自建服务的声音名），否则按角色对应到 OpenAI 的声音
func openaiSynth(ctx context.Context, r Req) ([]byte, error) {
	base := strings.TrimRight(g.Cfg().MustGet(ctx, "app.tts.openai.baseUrl", "").String(), "/")
	key := g.Cfg().MustGet(ctx, "app.tts.openai.apiKey", "").String()
	if base == "" {
		row, err := g.Model("ai_provider").Ctx(ctx).Fields("base_url, api_key").Where("status", 1).Where("vendor", "openai").WhereNot("api_key", "").OrderDesc("is_default").OrderAsc("id").One()
		if err != nil || row.IsEmpty() {
			return nil, errors.New("openai 语音没有配置地址（app.tts.openai.baseUrl，或在模型管理里添加 OpenAI）")
		}
		base = strings.TrimRight(row["base_url"].String(), "/")
		if key == "" {
			key = row["api_key"].String()
		}
	}
	if !strings.HasPrefix(base, "http") {
		base = "https://api.openai.com/v1"
	}
	model := g.Cfg().MustGet(ctx, "app.tts.openai.model", "gpt-4o-mini-tts").String()
	voice := g.Cfg().MustGet(ctx, "app.tts.openai.voice", "").String()
	if voice == "" {
		voice = openaiVoice[r.Voice]
	}
	if voice == "" {
		voice = "nova"
	}
	body := map[string]any{"model": model, "input": r.Text, "voice": voice, "response_format": "mp3", "speed": max(0.5, min(2.0, 1+float64(r.RatePct)/100))}
	if r.Style != "" && strings.Contains(model, "gpt-4o") {
		body["instructions"] = r.Style
	}
	buf, _ := json.Marshal(body)
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	hr, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/audio/speech", bytes.NewReader(buf))
	if err != nil {
		return nil, err
	}
	hr.Header.Set("Content-Type", "application/json")
	if key != "" {
		hr.Header.Set("Authorization", "Bearer "+key)
	}
	res, err := http.DefaultClient.Do(hr)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 20<<20))
	if res.StatusCode >= 300 {
		return nil, fmt.Errorf("语音接口 HTTP %d：%s", res.StatusCode, clip(string(data), 200))
	}
	if len(data) == 0 {
		return nil, errors.New("语音接口没有返回声音")
	}
	return data, nil
}
