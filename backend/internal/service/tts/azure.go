package tts

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"
)

// azureSynth 微软 Azure 语音服务（官方 REST 接口）
//
//	POST https://{区域}.tts.speech.microsoft.com/cognitiveservices/v1，SSML 里指定声音、语速、音调和说话风格
//	配置：app.tts.azure.key、app.tts.azure.region（如 eastasia）；app.tts.azure.endpoint 可整个替换地址（世纪互联版等）
func azureSynth(ctx context.Context, r Req) ([]byte, error) {
	key := g.Cfg().MustGet(ctx, "app.tts.azure.key", "").String()
	region := g.Cfg().MustGet(ctx, "app.tts.azure.region", "").String()
	endpoint := g.Cfg().MustGet(ctx, "app.tts.azure.endpoint", "").String()
	if endpoint == "" {
		if key == "" || region == "" {
			return nil, errors.New("Azure 语音没有配置 key 和 region（config.yaml 的 app.tts.azure）")
		}
		endpoint = "https://" + region + ".tts.speech.microsoft.com/cognitiveservices/v1"
	}
	body := azureSSML(r)
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	hr, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(body))
	if err != nil {
		return nil, err
	}
	hr.Header.Set("Ocp-Apim-Subscription-Key", key)
	hr.Header.Set("Content-Type", "application/ssml+xml")
	hr.Header.Set("X-Microsoft-OutputFormat", "audio-24khz-48kbitrate-mono-mp3")
	hr.Header.Set("User-Agent", "StudyBridges")
	res, err := http.DefaultClient.Do(hr)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 20<<20))
	if res.StatusCode == http.StatusUnauthorized || res.StatusCode == http.StatusForbidden {
		return nil, fmt.Errorf("Azure 语音的 key 或 region 不对（HTTP %d）", res.StatusCode)
	}
	if res.StatusCode >= 300 {
		return nil, fmt.Errorf("Azure 语音 HTTP %d：%s", res.StatusCode, clip(string(data), 200))
	}
	if len(data) == 0 {
		return nil, errors.New("Azure 语音没有返回声音")
	}
	return data, nil
}

// azureSSML 拼 SSML：声音 + 说话风格（express-as）+ 语速音调
func azureSSML(r Req) string {
	lang := "zh-CN"
	if strings.HasPrefix(r.Voice, "en-") {
		lang = "en-US"
	}
	inner := fmt.Sprintf(`<prosody rate="%+d%%" pitch="%+dHz">%s</prosody>`, r.RatePct, r.PitchHz, xmlEscape(r.Text))
	if r.Mood != "" {
		inner = fmt.Sprintf(`<mstts:express-as style="%s">%s</mstts:express-as>`, r.Mood, inner)
	}
	var b bytes.Buffer
	fmt.Fprintf(&b, `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="%s"><voice name="%s">%s</voice></speak>`, lang, r.Voice, inner)
	return b.String()
}

func xmlEscape(s string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;", "'", "&apos;").Replace(s)
}

func clip(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}
