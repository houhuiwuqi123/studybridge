package llm

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"
)

// 支持服务端拒答回退（fallbacks: "default"）的模型：安全分类器拒答时，API 在同一次调用里自动换模型重答
var fallbackModels = map[string]bool{
	"claude-fable-5-2": true, "claude-fable-5-1": true,
	"claude-opus-5-5": true, "claude-opus-5": true,
	"claude-sonnet-5-5": true,
}

// 支持 effort（思考深度）参数的模型
func supportsEffort(model string) bool {
	for _, p := range []string{"claude-fable-5", "claude-mythos-5", "claude-opus-5", "claude-opus-4-8", "claude-opus-4-7", "claude-opus-4-6", "claude-sonnet-5", "claude-haiku-5-5"} {
		if strings.HasPrefix(model, p) {
			return true
		}
	}
	return false
}

// chatAnthropic 用 Anthropic 官方 Go SDK 调 Claude（Messages API）
func chatAnthropic(ctx context.Context, p *Provider, req Request) (*Result, error) {
	opts := []option.RequestOption{option.WithAPIKey(p.ApiKey), option.WithMaxRetries(2)}
	if b := strings.TrimRight(p.BaseUrl, "/"); b != "" && b != "https://api.anthropic.com" {
		opts = append(opts, option.WithBaseURL(b))
	}
	client := anthropic.NewClient(opts...)

	msgs := make([]anthropic.BetaMessageParam, 0, len(req.Messages))
	for _, m := range req.Messages {
		block := anthropic.NewBetaTextBlock(m.Content)
		if m.Role == "assistant" {
			msgs = append(msgs, anthropic.BetaMessageParam{OfAssistant: &anthropic.BetaAssistantMessageParam{Content: []anthropic.BetaContentBlockParamUnion{block}}})
		} else {
			msgs = append(msgs, anthropic.NewBetaUserMessage(block))
		}
	}
	// 新模型的思考也计入 max_tokens：太小会在思考中途被截断，非流式请求给到 16000
	maxTokens := req.MaxTokens
	if maxTokens < 16000 {
		maxTokens = 16000
	}
	params := anthropic.BetaMessageNewParams{
		Model:     anthropic.Model(p.Model),
		MaxTokens: int64(maxTokens),
		Messages:  msgs,
	}
	system := req.System
	if req.JSON {
		system = strings.TrimSpace(system + "\n\n只输出一个 JSON 对象，不要输出其他任何文字。")
	}
	if system != "" {
		params.System = []anthropic.BetaTextBlockParam{{Text: system}}
	}
	// 孩子的学习内容不需要很深的推理：medium 兼顾质量、速度和费用（Claude Opus 5.5 默认也是 medium，这里显式写上）
	if supportsEffort(p.Model) {
		params.OutputConfig = anthropic.BetaOutputConfigParam{Effort: anthropic.BetaOutputConfigEffortMedium}
	}
	if fallbackModels[p.Model] {
		params.Betas = []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01}
		params.Fallbacks = anthropic.BetaFallbacksParamOfDefault()
	}

	msg, err := client.Beta.Messages.New(ctx, params)
	if err != nil {
		var apiErr *anthropic.Error
		if errors.As(err, &apiErr) {
			switch apiErr.StatusCode {
			case 401, 403:
				return nil, errors.New("API Key 不正确或没有权限")
			case 404:
				return nil, fmt.Errorf("模型 %s 不存在", p.Model)
			case 429:
				return nil, errors.New("请求太频繁或额度不足，请稍后再试")
			case 529:
				return nil, errors.New("Claude 服务繁忙，请稍后再试")
			}
		}
		return nil, err
	}
	if msg.StopReason == anthropic.BetaStopReasonRefusal {
		return nil, errors.New("模型拒绝回答这个请求")
	}
	var b strings.Builder
	for _, block := range msg.Content {
		if t, ok := block.AsAny().(anthropic.BetaTextBlock); ok {
			b.WriteString(t.Text)
		}
	}
	return &Result{Text: b.String(), InputTokens: int(msg.Usage.InputTokens), OutputTokens: int(msg.Usage.OutputTokens), Model: string(msg.Model)}, nil
}
