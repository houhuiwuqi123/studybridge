package llm

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"
)

// ---------------------------------------------------------------- 画图（讲一讲的情境图）
// 三家里只有 OpenAI 能画图：用模型管理里第一个启用、填了 API Key 的 OpenAI 模型的地址和 Key，
// 调 POST {地址}/images/generations。配置（config.yaml 的 app.image）：
//   enabled 默认 true；model 默认 gpt-image-1；quality 默认 medium（low / medium / high）

// ErrNoImageProvider 没有可以画图的模型：讲稿里的图就用占位
var ErrNoImageProvider = errors.New("没有可以画图的模型（需要在模型管理里添加 OpenAI）")

// ImageProvider 能画图的模型；没有返回 nil
func ImageProvider(ctx context.Context) *Provider {
	if !g.Cfg().MustGet(ctx, "app.image.enabled", true).Bool() {
		return nil
	}
	var p *Provider
	if err := g.Model("ai_provider").Ctx(ctx).Where("status", 1).Where("vendor", "openai").WhereNot("api_key", "").OrderDesc("is_default").OrderAsc("id").Limit(1).Scan(&p); err != nil {
		return nil
	}
	return p
}

// Image 画一张图，返回图片内容和扩展名（webp / png）
func Image(ctx context.Context, scene string, childID int64, prompt string) ([]byte, string, error) {
	p := ImageProvider(ctx)
	if p == nil {
		return nil, "", ErrNoImageProvider
	}
	if err := guard(ctx, &childID); err != nil {
		return nil, "", err
	}
	model := g.Cfg().MustGet(ctx, "app.image.model", "gpt-image-1").String()
	quality := g.Cfg().MustGet(ctx, "app.image.quality", "medium").String()
	base := strings.TrimRight(p.BaseUrl, "/")
	if !ValidBase(base) {
		base = defaultBase["openai"]
	}
	body := map[string]any{"model": model, "prompt": prompt, "n": 1}
	ext := "png"
	if strings.HasPrefix(model, "gpt-image") {
		body["size"], body["quality"], body["output_format"], body["output_compression"] = "1536x1024", quality, "webp", 80
		ext = "webp"
	} else {
		// dall-e-3 这类：要 base64，横图尺寸不同
		body["size"], body["response_format"] = "1792x1024", "b64_json"
	}
	buf, _ := json.Marshal(body)
	ctx, cancel := context.WithTimeout(ctx, 170*time.Second)
	defer cancel()
	start := time.Now()
	img, err := func() ([]byte, error) {
		hr, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/images/generations", bytes.NewReader(buf))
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
		raw, _ := io.ReadAll(io.LimitReader(res.Body, 40<<20))
		var out struct {
			Data []struct {
				B64 string `json:"b64_json"`
			} `json:"data"`
			Error *struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if err := json.Unmarshal(raw, &out); err != nil {
			return nil, fmt.Errorf("HTTP %d：%s", res.StatusCode, clip(string(raw), 200))
		}
		if out.Error != nil {
			return nil, fmt.Errorf("HTTP %d：%s", res.StatusCode, out.Error.Message)
		}
		if len(out.Data) == 0 || out.Data[0].B64 == "" {
			return nil, fmt.Errorf("HTTP %d：没有返回图片", res.StatusCode)
		}
		return base64.StdEncoding.DecodeString(out.Data[0].B64)
	}()
	pm := *p
	pm.Model = model
	var res *Result
	if err == nil {
		res = &Result{Text: fmt.Sprintf("[图片 %d KB]", len(img)/1024)}
	}
	logCall(ctx, &pm, Request{Scene: scene, ChildID: childID, Messages: []Message{{Role: "user", Content: prompt}}}, res, err, int(time.Since(start).Milliseconds()))
	if err != nil {
		return nil, "", fmt.Errorf("%s 画图失败：%w", p.Name, err)
	}
	return img, ext, nil
}
