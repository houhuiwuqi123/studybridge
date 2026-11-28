package tts

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/os/gcfg"
)

func setCfg(t *testing.T, kv map[string]any) {
	t.Helper()
	ad, ok := g.Cfg().GetAdapter().(*gcfg.AdapterFile)
	if !ok {
		t.Skip("config adapter is not file adapter")
	}
	for k, v := range kv {
		if err := ad.Set(k, v); err != nil {
			t.Fatal(err)
		}
	}
}

// 假的 Azure：检查请求头和 SSML，返回一段“声音”；同一句第二次直接用存着的
func TestAzureURLCached(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		body, _ := io.ReadAll(r.Body)
		if r.Header.Get("Ocp-Apim-Subscription-Key") != "k1" || r.Header.Get("X-Microsoft-OutputFormat") != "audio-24khz-48kbitrate-mono-mp3" || !strings.Contains(string(body), `<voice name="zh-CN-YunyangNeural">`) || !strings.Contains(string(body), `style="narration-relaxed"`) {
			w.WriteHeader(400)
			return
		}
		_, _ = w.Write([]byte("ID3fake-mp3"))
	}))
	defer srv.Close()
	dir := t.TempDir()
	setCfg(t, map[string]any{"app.storagePath": dir, "app.tts.engine": "auto", "app.tts.local.enabled": false, "app.tts.azure.key": "k1", "app.tts.azure.region": "eastasia", "app.tts.azure.endpoint": srv.URL})
	ctx := context.Background()
	if e := Engine(ctx); e != "azure" {
		t.Fatalf("engine %s", e)
	}
	req := Req{Text: "同学们好", Voice: "zh-CN-YunyangNeural", Mood: "narration-relaxed", RatePct: -5}
	u1, err := URL(ctx, req)
	if err != nil || !strings.HasPrefix(u1, "/media/tts/") {
		t.Fatalf("%v %s", err, u1)
	}
	u2, _ := URL(ctx, req)
	if u1 != u2 || calls != 1 {
		t.Fatalf("cache: %s %s calls=%d", u1, u2, calls)
	}
	data, _ := os.ReadFile(filepath.Join(dir, "media", strings.TrimPrefix(u1, "/media/")))
	if string(data) != "ID3fake-mp3" {
		t.Fatalf("file: %q", data)
	}
	setCfg(t, map[string]any{"app.tts.azure.key": "", "app.tts.azure.endpoint": ""})
}

// 假的 OpenAI 兼容服务：声音按角色对应、语气说明放进 instructions
func TestOpenAISynth(t *testing.T) {
	var got map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/audio/speech" || r.Header.Get("Authorization") != "Bearer sk" {
			w.WriteHeader(404)
			return
		}
		_ = json.NewDecoder(r.Body).Decode(&got)
		_, _ = w.Write([]byte("mp3"))
	}))
	defer srv.Close()
	setCfg(t, map[string]any{"app.tts.openai.baseUrl": srv.URL + "/v1", "app.tts.openai.apiKey": "sk", "app.tts.openai.model": "gpt-4o-mini-tts", "app.tts.openai.voice": ""})
	audio, err := openaiSynth(context.Background(), Normalize(Req{Text: "你好", Voice: "zh-CN-YunxiaNeural", RatePct: 10, Style: "天真的小男孩"}))
	if err != nil || string(audio) != "mp3" {
		t.Fatalf("%v %q", err, audio)
	}
	if got["voice"] != "fable" || got["instructions"] != "天真的小男孩" || got["speed"].(float64) != 1.1 || got["input"] != "你好" {
		t.Fatalf("%+v", got)
	}
}

// 没余额、Key 不对：引擎先停 10 分钟；网络抖一下这类不停
func TestMarkDown(t *testing.T) {
	markDown("azure", errors.New("Azure 语音 HTTP 500：busy"))
	if Down("azure") != "" {
		t.Fatal("5xx should not pause")
	}
	markDown("openai", errors.New("语音接口 HTTP 429：no credits"))
	if !strings.Contains(Down("openai"), "429") {
		t.Fatal("429 should pause")
	}
	downMu.Lock()
	delete(downUntil, "openai")
	downMu.Unlock()
}

func TestNormalize(t *testing.T) {
	r := Normalize(Req{Text: "  你好  ", Voice: "bad", RatePct: 500, PitchHz: -90, Mood: "evil"})
	if r.Text != "你好" || r.Voice != "zh-CN-XiaoxiaoNeural" || r.RatePct != 100 || r.PitchHz != -50 || r.Mood != "" {
		t.Fatalf("%+v", r)
	}
	if r := Normalize(Req{Text: "x", Voice: "en-US-AnaNeural", Mood: "cheerful"}); r.Voice != "en-US-AnaNeural" || r.Mood != "cheerful" {
		t.Fatalf("%+v", r)
	}
}

func TestAzureSSML(t *testing.T) {
	s := azureSSML(Req{Text: "3 < 5 & 小明's", Voice: "zh-CN-XiaoxiaoNeural", RatePct: -10, PitchHz: 5, Mood: "gentle"})
	for _, want := range []string{`xml:lang="zh-CN"`, `<voice name="zh-CN-XiaoxiaoNeural">`, `<mstts:express-as style="gentle">`, `rate="-10%"`, `pitch="+5Hz"`, `3 &lt; 5 &amp; 小明&apos;s`} {
		if !strings.Contains(s, want) {
			t.Fatalf("missing %q in %s", want, s)
		}
	}
	if s := azureSSML(Req{Text: "Hi", Voice: "en-US-AnaNeural"}); !strings.Contains(s, `xml:lang="en-US"`) || strings.Contains(s, "express-as") {
		t.Fatalf("%s", s)
	}
}
