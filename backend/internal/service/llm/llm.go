// Package llm 大模型网关：一个入口 Chat，按配置的模型路由到
//   - Anthropic Claude（直接用 net/http 调 Messages API，anthropic.go）
//   - OpenAI 兼容接口：DeepSeek、OpenAI ChatGPT、通义千问、其他兼容服务（openai.go）
//
// 每次调用记到 ai_log（场景、孩子、用时、token、成败），并更新模型的调用次数 / 最近错误
package llm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"
)

// Provider ai_provider 表的一行
type Provider struct {
	Id        int64  `json:"id"`
	Name      string `json:"name"`
	Vendor    string `json:"vendor"`
	BaseUrl   string `json:"base_url"`
	ApiKey    string `json:"-"`
	Model     string `json:"model"`
	MaxTokens int    `json:"max_tokens"`
	IsDefault int    `json:"is_default"`
	Status    int    `json:"status"`
}

type Message struct {
	Role    string `json:"role"` // user / assistant
	Content string `json:"content"`
}

type Request struct {
	Scene      string // 调用场景，记日志用：tutor_chat / lab_lesson / lab_scenario …
	ChildID    int64
	ProviderID int64 // 0 用默认模型
	System     string
	Messages   []Message
	MaxTokens  int
	// JSON 要求只输出一个 JSON 对象（OpenAI 兼容接口会打开 response_format）
	JSON bool
	// Timeout 这次调用最多等多久，0 为 170 秒（备课这种长输出要更久）
	Timeout time.Duration
}

type Result struct {
	Text         string
	InputTokens  int
	OutputTokens int
	Model        string
	ProviderID   int64
}

// ErrNoProvider 还没配置可用的大模型：调用方应退回规则 / 模板
var ErrNoProvider = errors.New("还没有配置可用的大模型")

// Pick 取模型：指定 id，或默认（is_default=1），再没有就取第一个启用的
func Pick(ctx context.Context, id int64) (*Provider, error) {
	var p *Provider
	m := g.Model("ai_provider").Ctx(ctx).Where("status", 1)
	if id > 0 {
		m = m.Where("id", id)
	} else {
		// 没填 API Key 的不算可用：用到 AI 的地方会退回规则 / 模板
		m = m.WhereNot("api_key", "").OrderDesc("is_default").OrderAsc("id")
	}
	if err := m.Limit(1).Scan(&p); err != nil {
		return nil, err
	}
	if p == nil {
		return nil, ErrNoProvider
	}
	return p, nil
}

// Guard 每次调大模型（包括画图）之前问一下能不能调：返回 error 就不调（体验账号每天的次数用完了）；
// childID > 0 时这次调用记到这个孩子名下（ai_log.child_id，按它数次数）。启动时由 controller 设置，没设就不限
var Guard func(ctx context.Context) (childID int64, err error)

func guard(ctx context.Context, childID *int64) error {
	if Guard == nil {
		return nil
	}
	id, err := Guard(ctx)
	if err != nil {
		return err
	}
	if id > 0 {
		*childID = id
	}
	return nil
}

// Chat 调一次大模型
func Chat(ctx context.Context, req Request) (*Result, error) {
	p, err := Pick(ctx, req.ProviderID)
	if err != nil {
		return nil, err
	}
	return ChatWith(ctx, p, req)
}

// DefaultModel 各厂商没填模型名时用的默认模型（同前端模型管理里的建议值）
var DefaultModel = map[string]string{
	"anthropic": "claude-opus-5-5",
	"openai":    "gpt-4o-mini",
	"deepseek":  "deepseek-chat",
	"qwen":      "qwen-plus",
}

// ValidBase 接口地址是不是完整的 http(s) 地址（浏览器自动填充常把登录账号填进这一栏）
func ValidBase(s string) bool {
	s = strings.ToLower(strings.TrimSpace(s))
	return strings.HasPrefix(s, "https://") || strings.HasPrefix(s, "http://")
}

// ChatWith 用指定的模型调用（模型管理里的“测试连接”也走这里）
func ChatWith(ctx context.Context, p *Provider, req Request) (*Result, error) {
	if err := guard(ctx, &req.ChildID); err != nil {
		return nil, err
	}
	if req.MaxTokens <= 0 {
		req.MaxTokens = p.MaxTokens
	}
	if req.MaxTokens <= 0 {
		req.MaxTokens = 4096
	}
	// 已经存进去的不合格配置也能用：地址不是 http(s) 开头就用厂商默认地址，没填模型就用厂商默认模型
	cp := *p
	p = &cp
	if !ValidBase(p.BaseUrl) {
		p.BaseUrl = ""
	}
	if strings.TrimSpace(p.Model) == "" {
		p.Model = DefaultModel[p.Vendor]
	}
	if p.Model == "" {
		return nil, fmt.Errorf("%s 没有填写模型名称", p.Name)
	}
	if strings.TrimSpace(p.ApiKey) == "" {
		return nil, fmt.Errorf("%s 还没有填写 API Key", p.Name)
	}
	timeout := req.Timeout
	if timeout <= 0 {
		timeout = 170 * time.Second
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	start := time.Now()
	var res *Result
	var err error
	if p.Vendor == "anthropic" {
		res, err = chatAnthropic(ctx, p, req)
	} else {
		res, err = chatOpenAI(ctx, p, req)
	}
	ms := int(time.Since(start).Milliseconds())
	logCall(ctx, p, req, res, err, ms)
	if err != nil {
		return nil, fmt.Errorf("%s 调用失败：%w", p.Name, err)
	}
	res.ProviderID = p.Id
	return res, nil
}

func logCall(ctx context.Context, p *Provider, req Request, res *Result, err error, ms int) {
	ctx = context.WithoutCancel(ctx)
	now := time.Now().Unix()
	var b strings.Builder
	if req.System != "" {
		b.WriteString("[system] " + req.System + "\n")
	}
	for _, m := range req.Messages {
		b.WriteString("[" + m.Role + "] " + m.Content + "\n")
	}
	row := g.Map{"provider_id": p.Id, "model": p.Model, "scene": req.Scene, "child_id": req.ChildID, "ms": ms, "ok": 1, "request": clip(b.String(), 60000), "created_on": now}
	if err != nil {
		row["ok"] = 0
		row["error"] = clip(err.Error(), 490)
	} else if res != nil {
		row["input_tokens"] = res.InputTokens
		row["output_tokens"] = res.OutputTokens
		row["response"] = clip(res.Text, 60000)
	}
	if _, e := g.Model("ai_log").Ctx(ctx).Data(row).Insert(); e != nil {
		g.Log().Warning(ctx, "ai_log insert:", e)
	}
	q := g.Model("ai_provider").Ctx(ctx).Where("id", p.Id)
	if err != nil {
		_, _ = q.Data("call_count = call_count + 1, fail_count = fail_count + 1, last_used_on = ?, last_error = ?", now, clip(err.Error(), 490)).Update()
	} else {
		_, _ = q.Data("call_count = call_count + 1, last_used_on = ?", now).Update()
	}
}

func clip(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}

// DecodeJSON 从模型回复里取出第一个 JSON 对象（有的模型会包一层 ```json）
func DecodeJSON(text string, v any) error {
	s := strings.TrimSpace(text)
	if i := strings.Index(s, "{"); i >= 0 {
		if j := strings.LastIndex(s, "}"); j > i {
			s = s[i : j+1]
		}
	}
	return json.Unmarshal([]byte(s), v)
}
