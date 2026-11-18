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
			Content string `json:"content"`
		} `json:"message"`
		FinishReason string `json:"finish_reason"`
	} `json:"choices"`
	Usage struct {
		PromptTokens     int `json:"prompt_tokens"`
		CompletionTokens int `json:"completion_tokens"`
	} `json:"usage"`
	Error *struct {
		Message string `json:"message"`
	} `json:"error"`
}

// chatOpenAI POST {base}/chat/completions —— DeepSeek、OpenAI、通义千问兼容模式等都是这个格式
func chatOpenAI(ctx context.Context, p *Provider, req Request) (*Result, error) {
	base := strings.TrimRight(p.BaseUrl, "/")
	if base == "" {
		base = defaultBase[p.Vendor]
	}
	if base == "" {
		return nil, errors.New("没有填写接口地址")
	}
	body := oaRequest{Model: p.Model, MaxTokens: req.MaxTokens}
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
	return &Result{Text: out.Choices[0].Message.Content, InputTokens: out.Usage.PromptTokens, OutputTokens: out.Usage.CompletionTokens, Model: p.Model}, nil
}
