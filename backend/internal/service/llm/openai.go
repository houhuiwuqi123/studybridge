package llm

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
)

// 各厂商 OpenAI 兼容接口的默认地址（模型管理里可以改）
var defaultBase = map[string]string{
	"openai":   "https://api.openai.com/v1",
	"deepseek": "https://api.deepseek.com",
	"qwen":     "https://dashscope.aliyuncs.com/compatible-mode/v1",
}

type oaMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type oaRequest struct {
	Model          string            `json:"model"`
	Messages       []oaMessage       `json:"messages"`
	MaxTokens      int               `json:"max_tokens,omitempty"`
	ResponseFormat map[string]string `json:"response_format,omitempty"`
}

type oaResponse struct {
	Choices []struct {
		Message struct {
			Content          string `json:"content"`
			ReasoningContent string `json:"reasoning_content"`
		} `json:"message"`
		FinishReason string `json:"finish_reason"`
	} `json:"choices"`
	Usage struct {
		PromptTokens            int `json:"prompt_tokens"`
		CompletionTokens        int `json:"completion_tokens"`
		CompletionTokensDetails struct {
			ReasoningTokens int `json:"reasoning_tokens"`
		} `json:"completion_tokens_details"`
	} `json:"usage"`
	Error *struct {
		Message string `json:"message"`
	} `json:"error"`
}

// ---------------------------------------------------------------- 会“先思考再回答”的模型
// DeepSeek 的 pro / reasoner 这类模型，max_tokens 里包含思考用掉的部分：调用方按“回答要多长”给的上限，
// 常常思考就用完了，回答是空的。所以：
//   - 回复里带了思考内容（reasoning_content / reasoning_tokens）的模型记下来，以后的调用自动多给一份思考的额度；
//   - 第一次碰到“回答是空的、因为到了上限才停”，记下来并多给额度重试一次；
//   - 额度给多了接口不收（报 max_tokens 不对），就按原来的上限再来一次。

var thinkers sync.Map // "提供方 id|模型" → true

// thinkBudget 思考的额度：回答的上限再加 16000，最多 32000
func thinkBudget(n int) int {
	return min(n+16000, 32000)
}

type oaResult struct {
	res      *Result
	finish   string
	thinking bool
}

// chatOpenAI POST {base}/chat/completions —— DeepSeek、OpenAI、通义千问兼容模式等都是这个格式
func chatOpenAI(ctx context.Context, p *Provider, req Request) (*Result, error) {
	key := fmt.Sprintf("%d|%s", p.Id, p.Model)
	budget := req.MaxTokens
	if _, ok := thinkers.Load(key); ok {
		budget = thinkBudget(req.MaxTokens)
	}
	r, err := postOpenAI(ctx, p, req, budget)
	if err != nil && budget > req.MaxTokens && strings.Contains(strings.ToLower(err.Error()), "max_tokens") {
		r, err = postOpenAI(ctx, p, req, req.MaxTokens)
	}
	if err != nil {
		return nil, err
	}
	if r.thinking {
		thinkers.Store(key, true)
	}
	// 回答是空的（或被截断）而且是到了上限才停：多半是思考把额度用完了，多给额度再来一次
	if r.finish == "length" && budget == req.MaxTokens && (r.thinking || strings.TrimSpace(r.res.Text) == "") {
		thinkers.Store(key, true)
		if r2, err := postOpenAI(ctx, p, req, thinkBudget(req.MaxTokens)); err == nil {
			r = r2
		}
	}
	if strings.TrimSpace(r.res.Text) == "" {
		if r.finish == "length" {
			return nil, errors.New("模型思考用完了输出上限，没有给出回答")
		}
		return nil, errors.New("模型没有返回内容")
	}
	return r.res, nil
}

func postOpenAI(ctx context.Context, p *Provider, req Request, maxTokens int) (*oaResult, error) {
	base := strings.TrimRight(p.BaseUrl, "/")
	if base == "" {
		base = defaultBase[p.Vendor]
	}
	if base == "" {
		return nil, errors.New("没有填写接口地址")
	}
	body := oaRequest{Model: p.Model, MaxTokens: maxTokens}
	if req.System != "" {
		body.Messages = append(body.Messages, oaMessage{Role: "system", Content: req.System})
	}
	for _, m := range req.Messages {
		body.Messages = append(body.Messages, oaMessage{Role: m.Role, Content: m.Content})
	}
	// DeepSeek / OpenAI 支持 JSON 模式；其他兼容服务不一定支持，靠提示词约束
	if req.JSON && (p.Vendor == "deepseek" || p.Vendor == "openai") {
		body.ResponseFormat = map[string]string{"type": "json_object"}
	}
	buf, _ := json.Marshal(body)
	hr, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/chat/completions", bytes.NewReader(buf))
	if err != nil {
		return nil, err
	}
	hr.Header.Set("Content-Type", "application/json")
	hr.Header.Set("Authorization", "Bearer "+p.ApiKey)
	res, err := http.DefaultClient.Do(hr)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	var out oaResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("HTTP %d：%s", res.StatusCode, clip(string(raw), 200))
	}
	if out.Error != nil {
		return nil, fmt.Errorf("HTTP %d：%s", res.StatusCode, out.Error.Message)
	}
	if res.StatusCode >= 300 || len(out.Choices) == 0 {
		return nil, fmt.Errorf("HTTP %d：没有返回内容", res.StatusCode)
	}
	c := out.Choices[0]
	return &oaResult{
		res:      &Result{Text: c.Message.Content, InputTokens: out.Usage.PromptTokens, OutputTokens: out.Usage.CompletionTokens, Model: p.Model},
		finish:   c.FinishReason,
		thinking: c.Message.ReasoningContent != "" || out.Usage.CompletionTokensDetails.ReasoningTokens > 0,
	}, nil
}
