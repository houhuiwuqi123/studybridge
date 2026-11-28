package llm

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// 会思考的模型：额度小时思考用完、回答是空的 → 网关多给额度重试，之后的调用直接多给
func TestChatOpenAIThinkingBudget(t *testing.T) {
	var got []int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body oaRequest
		_ = json.NewDecoder(r.Body).Decode(&body)
		got = append(got, body.MaxTokens)
		msg := map[string]any{"content": "", "reasoning_content": "想了很久……"}
		finish := "length"
		if body.MaxTokens > 5000 {
			msg["content"], finish = "好的", "stop"
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": msg, "finish_reason": finish}}})
	}))
	defer srv.Close()
	p := &Provider{Id: 99, Vendor: "deepseek", BaseUrl: srv.URL, ApiKey: "k", Model: "think-pro"}
	res, err := chatOpenAI(context.Background(), p, Request{MaxTokens: 600})
	if err != nil || res.Text != "好的" {
		t.Fatalf("first call: %v %+v", err, res)
	}
	if len(got) != 2 || got[0] != 600 || got[1] != 16600 {
		t.Fatalf("budgets: %v", got)
	}
	// 记住了：下一次直接多给
	got = nil
	if _, err := chatOpenAI(context.Background(), p, Request{MaxTokens: 300}); err != nil || len(got) != 1 || got[0] != 16300 {
		t.Fatalf("second call: %v %v", err, got)
	}
}

// 额度给多了接口不收：退回原来的上限
func TestChatOpenAIBudgetRejected(t *testing.T) {
	var got []int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body oaRequest
		_ = json.NewDecoder(r.Body).Decode(&body)
		got = append(got, body.MaxTokens)
		if body.MaxTokens > 8192 {
			w.WriteHeader(400)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": map[string]any{"message": "Invalid max_tokens value, the valid range of max_tokens is [1, 8192]"}})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]any{"content": "ok"}, "finish_reason": "stop"}}})
	}))
	defer srv.Close()
	p := &Provider{Id: 98, Vendor: "deepseek", BaseUrl: srv.URL, ApiKey: "k", Model: "chat"}
	thinkers.Store("98|chat", true)
	res, err := chatOpenAI(context.Background(), p, Request{MaxTokens: 4000})
	if err != nil || res.Text != "ok" || len(got) != 2 || got[1] != 4000 {
		t.Fatalf("%v %+v %v", err, res, got)
	}
}
