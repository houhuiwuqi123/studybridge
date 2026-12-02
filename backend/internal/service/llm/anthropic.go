package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// 直接用 net/http 调 Claude 的 Messages API / Models API。
// 不用官方 Go SDK：它的主包有 7MB 源码，编译峰值约 2.4GB 内存，小内存服务器（2 核 4G）上编不动；
// 这里只用到两个接口，请求格式、版本头、重试规则都和官方 SDK（anthropic-sdk-go v2.9.0）保持一致。

const (
	anthropicBase    = "https://api.anthropic.com"
	anthropicVersion = "2026-10-21" // 和 anthropic-sdk-go v2.9.0 发的 anthropic-version 一致
	// 服务端拒答回退：安全分类器拒答时，API 在同一次调用里自动换模型重答
	betaServerSideFallback = "server-side-fallback-2026-07-01"
)

// 支持服务端拒答回退（fallbacks: "default"）的模型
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

type antTextBlock struct {
	Type string `json:"type"` // "text"
	Text string `json:"text"`
}

type antMessage struct {
	Role    string         `json:"role"` // user / assistant
	Content []antTextBlock `json:"content"`
}

type antOutputConfig struct {
	Effort string `json:"effort,omitempty"`
}

type antRequest struct {
	Model        string           `json:"model"`
	MaxTokens    int              `json:"max_tokens"`
	System       []antTextBlock   `json:"system,omitempty"`
	Messages     []antMessage     `json:"messages"`
	OutputConfig *antOutputConfig `json:"output_config,omitempty"`
	Fallbacks    string           `json:"fallbacks,omitempty"` // "default"：按拒答类别自动选回退模型
}

type antResponse struct {
	Model      string `json:"model"`
	StopReason string `json:"stop_reason"`
	Content    []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	} `json:"content"`
	Usage struct {
		InputTokens  int `json:"input_tokens"`
		OutputTokens int `json:"output_tokens"`
	} `json:"usage"`
}

// antError 接口返回的错误：{"type":"error","error":{"type":"…","message":"…"}}
type antError struct {
	Status  int
	Type    string
	Message string
}

func (e *antError) Error() string {
	if e.Message != "" {
		return fmt.Sprintf("Claude 接口报错（HTTP %d %s）：%s", e.Status, e.Type, e.Message)
	}
	return fmt.Sprintf("Claude 接口报错（HTTP %d）", e.Status)
}

// chatAnthropic 调 Claude（Messages API）
func chatAnthropic(ctx context.Context, p *Provider, req Request) (*Result, error) {
	msgs := make([]antMessage, 0, len(req.Messages))
	for _, m := range req.Messages {
		role := "user"
		if m.Role == "assistant" {
			role = "assistant"
		}
		msgs = append(msgs, antMessage{Role: role, Content: []antTextBlock{{Type: "text", Text: m.Content}}})
	}
	// 新模型的思考也计入 max_tokens：太小会在思考中途被截断，非流式请求给到 16000
	maxTokens := req.MaxTokens
	if maxTokens < 16000 {
		maxTokens = 16000
	}
	body := antRequest{Model: p.Model, MaxTokens: maxTokens, Messages: msgs}
	system := req.System
	if req.JSON {
		system = strings.TrimSpace(system + "\n\n只输出一个 JSON 对象，不要输出其他任何文字。")
	}
	if system != "" {
		body.System = []antTextBlock{{Type: "text", Text: system}}
	}
	// 孩子的学习内容不需要很深的推理：medium 兼顾质量、速度和费用（Claude Opus 5.5 默认也是 medium，这里显式写上）
	if supportsEffort(p.Model) {
		body.OutputConfig = &antOutputConfig{Effort: "medium"}
	}
	var betas []string
	if fallbackModels[p.Model] {
		betas = append(betas, betaServerSideFallback)
		body.Fallbacks = "default"
	}
	buf, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}

	var msg antResponse
	if err := anthropicDo(ctx, p, http.MethodPost, "/v1/messages?beta=true", buf, betas, 2, &msg); err != nil {
		var ae *antError
		if errors.As(err, &ae) {
			switch ae.Status {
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
	if msg.StopReason == "refusal" {
		return nil, errors.New("模型拒绝回答这个请求")
	}
	var b strings.Builder
	for _, block := range msg.Content {
		if block.Type == "text" {
			b.WriteString(block.Text)
		}
	}
	model := msg.Model
	if model == "" {
		model = p.Model
	}
	return &Result{Text: b.String(), InputTokens: msg.Usage.InputTokens, OutputTokens: msg.Usage.OutputTokens, Model: model}, nil
}

// anthropicModels 读这个 API Key 能用的 Claude 模型（Models API，按 after_id 翻页）
func anthropicModels(ctx context.Context, p *Provider) ([]ModelOption, error) {
	var out []ModelOption
	after := ""
	for page := 0; page < 20; page++ {
		path := "/v1/models?limit=100"
		if after != "" {
			path += "&after_id=" + url.QueryEscape(after)
		}
		var d struct {
			Data []struct {
				ID          string `json:"id"`
				DisplayName string `json:"display_name"`
			} `json:"data"`
			HasMore bool   `json:"has_more"`
			LastID  string `json:"last_id"`
		}
		if err := anthropicDo(ctx, p, http.MethodGet, path, nil, nil, 1, &d); err != nil {
			var ae *antError
			if errors.As(err, &ae) && (ae.Status == http.StatusUnauthorized || ae.Status == http.StatusForbidden) {
				return nil, fmt.Errorf("API Key 不对或没有权限（HTTP %d）", ae.Status)
			}
			return nil, fmt.Errorf("读取模型列表失败：%v", err)
		}
		for _, m := range d.Data {
			label := m.ID
			if m.DisplayName != "" && m.DisplayName != m.ID {
				label = m.DisplayName + "（" + m.ID + "）"
			}
			out = append(out, ModelOption{m.ID, label})
		}
		if !d.HasMore || d.LastID == "" {
			break
		}
		after = d.LastID
	}
	return out, nil
}

// anthropicDo 发一次请求并解析 JSON；连接失败、408 / 409 / 429 / 5xx 按官方 SDK 的规则重试（最多 retries 次）：
// 服务端用 x-should-retry 明确说了要不要重试就听它的；等多久优先看 retry-after-ms / retry-after，否则 0.5s 起指数退避、最多 8s
func anthropicDo(ctx context.Context, p *Provider, method, path string, body []byte, betas []string, retries int, out any) error {
	base := strings.TrimRight(p.BaseUrl, "/")
	if base == "" {
		base = anthropicBase
	}
	for attempt := 0; ; attempt++ {
		var rd io.Reader
		if body != nil {
			rd = bytes.NewReader(body)
		}
		hr, err := http.NewRequestWithContext(ctx, method, base+path, rd)
		if err != nil {
			return err
		}
		hr.Header.Set("x-api-key", p.ApiKey)
		hr.Header.Set("anthropic-version", anthropicVersion)
		hr.Header.Set("Accept", "application/json")
		if body != nil {
			hr.Header.Set("Content-Type", "application/json")
		}
		if len(betas) > 0 {
			hr.Header.Set("anthropic-beta", strings.Join(betas, ","))
		}

		res, err := http.DefaultClient.Do(hr)
		if err != nil {
			if ctx.Err() != nil || attempt >= retries {
				return err
			}
			if !sleepCtx(ctx, backoff(nil, attempt)) {
				return ctx.Err()
			}
			continue
		}
		raw, readErr := io.ReadAll(io.LimitReader(res.Body, 16<<20))
		res.Body.Close()
		if res.StatusCode < 300 {
			if readErr != nil {
				return readErr
			}
			if err := json.Unmarshal(raw, out); err != nil {
				return fmt.Errorf("Claude 接口返回的内容看不懂（HTTP %d）：%s", res.StatusCode, clip(string(raw), 200))
			}
			return nil
		}
		if attempt < retries && shouldRetryStatus(res) {
			if !sleepCtx(ctx, backoff(res, attempt)) {
				return ctx.Err()
			}
			continue
		}
		ae := &antError{Status: res.StatusCode}
		var e struct {
			Error struct {
				Type    string `json:"type"`
				Message string `json:"message"`
			} `json:"error"`
		}
		if json.Unmarshal(raw, &e) == nil && e.Error.Message != "" {
			ae.Type, ae.Message = e.Error.Type, e.Error.Message
		} else {
			ae.Message = clip(strings.TrimSpace(string(raw)), 200)
		}
		return ae
	}
}

func shouldRetryStatus(res *http.Response) bool {
	switch res.Header.Get("x-should-retry") {
	case "true":
		return true
	case "false":
		return false
	}
	return res.StatusCode == http.StatusRequestTimeout || res.StatusCode == http.StatusConflict ||
		res.StatusCode == http.StatusTooManyRequests || res.StatusCode >= http.StatusInternalServerError
}

// backoff 第 attempt 次重试前等多久（和官方 SDK 一样）
func backoff(res *http.Response, attempt int) time.Duration {
	if res != nil {
		if ms, err := strconv.ParseFloat(res.Header.Get("retry-after-ms"), 64); err == nil && ms >= 0 && ms <= 60000 {
			return time.Duration(ms * float64(time.Millisecond))
		}
		if ra := res.Header.Get("retry-after"); ra != "" {
			if s, err := strconv.ParseFloat(ra, 64); err == nil && s >= 0 && s <= 60 {
				return time.Duration(s * float64(time.Second))
			}
			if t, err := http.ParseTime(ra); err == nil {
				if d := time.Until(t); d >= 0 && d <= time.Minute {
					return d
				}
			}
		}
	}
	d := time.Duration(float64(500*time.Millisecond) * float64(int(1)<<attempt))
	if d > 8*time.Second {
		d = 8 * time.Second
	}
	return d - time.Duration(rand.Int64N(int64(d/4)+1))
}

func sleepCtx(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
		return true
	case <-ctx.Done():
		return false
	}
}
