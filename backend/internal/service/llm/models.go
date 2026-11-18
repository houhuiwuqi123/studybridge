package llm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"
)

// ModelOption 模型管理里下拉框的一项
type ModelOption struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// ListModels 向厂商读这个 API Key 能用的模型：Claude 用官方 SDK（Models API），其余走 OpenAI 兼容的 GET {地址}/models
func ListModels(ctx context.Context, p *Provider) ([]ModelOption, error) {
	if strings.TrimSpace(p.ApiKey) == "" {
		return nil, fmt.Errorf("先填写 API Key 才能读取可用的模型")
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	base := strings.TrimRight(p.BaseUrl, "/")
	if !ValidBase(base) {
		base = ""
	}
	var out []ModelOption
	if p.Vendor == "anthropic" {
		opts := []option.RequestOption{option.WithAPIKey(p.ApiKey), option.WithMaxRetries(1)}
		if base != "" && base != "https://api.anthropic.com" {
			opts = append(opts, option.WithBaseURL(base))
		}
		client := anthropic.NewClient(opts...)
		pager := client.Models.ListAutoPaging(ctx, anthropic.ModelListParams{})
		for pager.Next() {
			m := pager.Current()
			label := m.ID
			if m.DisplayName != "" && m.DisplayName != m.ID {
				label = m.DisplayName + "（" + m.ID + "）"
			}
			out = append(out, ModelOption{m.ID, label})
		}
		if err := pager.Err(); err != nil {
			return nil, friendly(err)
		}
		return out, nil
	}
	if base == "" {
		base = defaultBase[p.Vendor]
	}
	if base == "" {
		return nil, fmt.Errorf("先填写接口地址")
	}
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, base+"/models", nil)
	req.Header.Set("Authorization", "Bearer "+p.ApiKey)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("连不上 %s：%v", base, err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return nil, fmt.Errorf("API Key 不对或没有权限（HTTP %d）", resp.StatusCode)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("读取模型列表失败（HTTP %d）：%s", resp.StatusCode, clip(string(body), 200))
	}
	var d struct {
		Data []struct {
			Id string `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &d); err != nil {
		return nil, fmt.Errorf("这个接口不支持读取模型列表，请手动填写模型名")
	}
	for _, m := range d.Data {
		if m.Id != "" {
			out = append(out, ModelOption{m.Id, m.Id})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Value < out[j].Value })
	return out, nil
}

func friendly(err error) error {
	var ae *anthropic.Error
	if errors.As(err, &ae) && (ae.StatusCode == http.StatusUnauthorized || ae.StatusCode == http.StatusForbidden) {
		return fmt.Errorf("API Key 不对或没有权限（HTTP %d）", ae.StatusCode)
	}
	return fmt.Errorf("读取模型列表失败：%v", err)
}
