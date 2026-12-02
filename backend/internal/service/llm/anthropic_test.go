package llm

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// 请求格式和官方 SDK 一致；529 按 retry-after-ms 重试；只取 text 块
func TestChatAnthropicRequestAndRetry(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Method != http.MethodPost || r.URL.Path != "/v1/messages" || r.URL.Query().Get("beta") != "true" {
			t.Errorf("请求地址不对：%s %s", r.Method, r.URL)
		}
		for k, want := range map[string]string{
			"x-api-key": "sk-test", "anthropic-version": anthropicVersion,
			"anthropic-beta": betaServerSideFallback, "content-type": "application/json",
		} {
			if got := r.Header.Get(k); got != want {
				t.Errorf("头 %s = %q，应为 %q", k, got, want)
			}
		}
		raw, _ := io.ReadAll(r.Body)
		var body map[string]any
		if err := json.Unmarshal(raw, &body); err != nil {
			t.Fatalf("请求体不是 JSON：%s", raw)
		}
		if body["model"] != "claude-opus-5-5" || body["max_tokens"] != float64(16000) || body["fallbacks"] != "default" {
			t.Errorf("model / max_tokens / fallbacks 不对：%s", raw)
		}
		if oc, _ := body["output_config"].(map[string]any); oc["effort"] != "medium" {
			t.Errorf("output_config.effort 不对：%s", raw)
		}
		sys, _ := body["system"].([]any)
		if len(sys) != 1 || !strings.Contains(sys[0].(map[string]any)["text"].(string), "只输出一个 JSON 对象") {
			t.Errorf("system 不对：%s", raw)
		}
		msgs, _ := body["messages"].([]any)
		if len(msgs) != 2 || msgs[0].(map[string]any)["role"] != "user" || msgs[1].(map[string]any)["role"] != "assistant" {
			t.Errorf("messages 不对：%s", raw)
		}
		if calls == 1 {
			w.Header().Set("retry-after-ms", "1")
			w.WriteHeader(529)
			_, _ = io.WriteString(w, `{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`)
			return
		}
		_, _ = io.WriteString(w, `{"model":"claude-opus-5-5","stop_reason":"end_turn",
			"content":[{"type":"thinking","thinking":""},{"type":"text","text":"你好"},{"type":"text","text":"！"}],
			"usage":{"input_tokens":12,"output_tokens":34}}`)
	}))
	defer srv.Close()

	p := &Provider{Vendor: "anthropic", BaseUrl: srv.URL + "/", ApiKey: "sk-test", Model: "claude-opus-5-5"}
	res, err := chatAnthropic(context.Background(), p, Request{
		System: "你是导师", JSON: true, MaxTokens: 800,
		Messages: []Message{{Role: "user", Content: "你好"}, {Role: "assistant", Content: "嗯"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if calls != 2 {
		t.Errorf("529 应该重试一次，实际请求 %d 次", calls)
	}
	if res.Text != "你好！" || res.InputTokens != 12 || res.OutputTokens != 34 || res.Model != "claude-opus-5-5" {
		t.Errorf("结果不对：%+v", res)
	}
}

// 不支持回退 / effort 的模型不发这两项；拒答、401 给出中文提示，401 不重试
func TestChatAnthropicRefusalAndErrors(t *testing.T) {
	status, calls := 200, 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		raw, _ := io.ReadAll(r.Body)
		if r.Header.Get("anthropic-beta") != "" || strings.Contains(string(raw), "fallbacks") || strings.Contains(string(raw), "output_config") {
			t.Errorf("这个模型不该带回退 / effort：%s %v", raw, r.Header)
		}
		w.WriteHeader(status)
		if status == 200 {
			_, _ = io.WriteString(w, `{"stop_reason":"refusal","content":[],"usage":{}}`)
		} else {
			_, _ = io.WriteString(w, `{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}`)
		}
	}))
	defer srv.Close()
	p := &Provider{BaseUrl: srv.URL, ApiKey: "k", Model: "claude-haiku-4-5"}
	req := Request{Messages: []Message{{Role: "user", Content: "hi"}}}

	if _, err := chatAnthropic(context.Background(), p, req); err == nil || !strings.Contains(err.Error(), "拒绝") {
		t.Errorf("拒答应报错，得到 %v", err)
	}
	status, calls = 401, 0
	if _, err := chatAnthropic(context.Background(), p, req); err == nil || !strings.Contains(err.Error(), "API Key") {
		t.Errorf("401 应提示 API Key，得到 %v", err)
	}
	if calls != 1 {
		t.Errorf("401 不该重试，实际请求 %d 次", calls)
	}
	status = 400
	if _, err := chatAnthropic(context.Background(), p, req); err == nil || !strings.Contains(err.Error(), "invalid x-api-key") {
		t.Errorf("其他错误应带上接口的说明，得到 %v", err)
	}
}

// 模型列表按 after_id 翻页
func TestListModelsAnthropicPaging(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/models" || r.Header.Get("x-api-key") != "k" {
			t.Errorf("请求不对：%s %v", r.URL, r.Header)
		}
		if r.URL.Query().Get("after_id") == "" {
			_, _ = io.WriteString(w, `{"data":[{"id":"claude-opus-5-5","display_name":"Claude Opus 5.5"}],"has_more":true,"last_id":"claude-opus-5-5"}`)
			return
		}
		if r.URL.Query().Get("after_id") != "claude-opus-5-5" {
			t.Errorf("after_id 不对：%s", r.URL)
		}
		_, _ = io.WriteString(w, `{"data":[{"id":"claude-haiku-5-5","display_name":""}],"has_more":false,"last_id":"claude-haiku-5-5"}`)
	}))
	defer srv.Close()
	got, err := ListModels(context.Background(), &Provider{Vendor: "anthropic", BaseUrl: srv.URL, ApiKey: "k"})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Label != "Claude Opus 5.5（claude-opus-5-5）" || got[1].Value != "claude-haiku-5-5" || got[1].Label != "claude-haiku-5-5" {
		t.Errorf("模型列表不对：%+v", got)
	}
}
