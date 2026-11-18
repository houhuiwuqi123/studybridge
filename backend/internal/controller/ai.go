package controller

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
	"studybridge/internal/service/llm"
	"studybridge/manifest"
)

// 管理大模型只给超级管理员
func mustSuper(r *ghttp.Request) error {
	if s := account.Current(r); s == nil || !s.Super {
		return resp.Fail("只有管理员可以管理大模型")
	}
	return nil
}

func maskKey(k string) string {
	if k == "" {
		return ""
	}
	r := []rune(k)
	if len(r) <= 6 {
		return "****"
	}
	return string(r[:4]) + "****" + string(r[len(r)-3:])
}

type seedFile struct {
	Vendors []map[string]any `json:"vendors"`
	Scenes  []map[string]any `json:"scenes"`
}

func seedLists() seedFile {
	var s seedFile
	if raw, err := manifest.Data.ReadFile("data/seed.json"); err == nil {
		_ = json.Unmarshal(raw, &s)
	}
	return s
}

// AiModelList GET ai/model/list → {list, vendors}
func AiModelList(r *ghttp.Request) (any, error) {
	rows, err := g.Model("ai_provider").Ctx(r.Context()).OrderDesc("is_default").OrderAsc("id").All()
	if err != nil {
		return nil, err
	}
	list := rows.List()
	for _, m := range list {
		m["api_key"] = maskKey(g.NewVar(m["api_key"]).String())
	}
	return g.Map{"list": list, "vendors": seedLists().Vendors}, nil
}

func providerData(r *ghttp.Request) g.Map {
	d := g.Map{
		"name":       strings.TrimSpace(r.Get("name").String()),
		"vendor":     r.Get("vendor").String(),
		"base_url":   strings.TrimSpace(r.Get("base_url").String()),
		"model":      strings.TrimSpace(r.Get("model").String()),
		"max_tokens": r.Get("max_tokens", 4096).Int(),
		"status":     r.Get("status", 1).Int(),
		"remark":     r.Get("remark").String(),
	}
	// api_key 只有填了才更新（编辑时留空表示不改）
	if k := strings.TrimSpace(r.Get("api_key").String()); k != "" && !strings.Contains(k, "****") {
		d["api_key"] = k
	}
	return d
}

// checkProvider 保存前检查：接口地址要么留空（用厂商默认地址）要么是完整的 http(s) 地址；模型没填就用厂商默认模型
func checkProvider(d g.Map) error {
	if g.NewVar(d["name"]).String() == "" {
		return resp.Fail("请填写名称")
	}
	vendor := g.NewVar(d["vendor"]).String()
	base := g.NewVar(d["base_url"]).String()
	if base != "" && !llm.ValidBase(base) {
		return resp.Fail("接口地址要以 http:// 或 https:// 开头（如果里面是 admin 之类的账号，多半是浏览器自动填进去的，清空即可）")
	}
	// DeepSeek、OpenAI、Claude、通义千问的 Key 都以 sk- 开头；不是的话多半是浏览器把登录密码自动填进来了
	if k := g.NewVar(d["api_key"]).String(); k != "" && vendor != "custom" && !strings.HasPrefix(k, "sk-") {
		return resp.Fail("API Key 看起来不对：DeepSeek / OpenAI / Claude / 通义千问的 Key 都以 sk- 开头（可能是浏览器把登录密码自动填进来了，请重新粘贴）")
	}
	if base == "" && vendor == "custom" {
		return resp.Fail("OpenAI 兼容接口要填写接口地址")
	}
	if g.NewVar(d["model"]).String() == "" {
		if m := llm.DefaultModel[vendor]; m != "" {
			d["model"] = m
		} else {
			return resp.Fail("请填写模型名称")
		}
	}
	return nil
}

// AiModelAdd POST ai/model/add
func AiModelAdd(r *ghttp.Request) (any, error) {
	if err := mustSuper(r); err != nil {
		return nil, err
	}
	d := providerData(r)
	if err := checkProvider(d); err != nil {
		return nil, err
	}
	d["created_on"] = time.Now().Unix()
	cnt, _ := g.Model("ai_provider").Ctx(r.Context()).Count()
	if cnt == 0 {
		d["is_default"] = 1 // 第一个模型自动设为默认
	}
	_, err := g.Model("ai_provider").Ctx(r.Context()).Data(d).Insert()
	return nil, err
}

// AiModelEdit POST ai/model/edit
func AiModelEdit(r *ghttp.Request) (any, error) {
	if err := mustSuper(r); err != nil {
		return nil, err
	}
	d := providerData(r)
	if err := checkProvider(d); err != nil {
		return nil, err
	}
	_, err := g.Model("ai_provider").Ctx(r.Context()).Where("id", r.Get("id").Int64()).Data(d).Update()
	return nil, err
}

// AiModelRemove POST ai/model/remove {id}
func AiModelRemove(r *ghttp.Request) (any, error) {
	if err := mustSuper(r); err != nil {
		return nil, err
	}
	_, err := g.Model("ai_provider").Ctx(r.Context()).Where("id", r.Get("id").Int64()).Delete()
	return nil, err
}

// AiModelDefault POST ai/model/default {id}
func AiModelDefault(r *ghttp.Request) (any, error) {
	if err := mustSuper(r); err != nil {
		return nil, err
	}
	ctx := r.Context()
	id := r.Get("id").Int64()
	if _, err := g.Model("ai_provider").Ctx(ctx).Where("1=1").Data(g.Map{"is_default": 0}).Update(); err != nil {
		return nil, err
	}
	_, err := g.Model("ai_provider").Ctx(ctx).Where("id", id).Data(g.Map{"is_default": 1}).Update()
	return nil, err
}

// AiModelModels POST ai/model/models {id?, vendor, base_url, api_key}：读这个 Key 能用的模型（下拉框用）
//
//	编辑时 API Key 留空就用已经存着的
func AiModelModels(r *ghttp.Request) (any, error) {
	if err := mustSuper(r); err != nil {
		return nil, err
	}
	p := &llm.Provider{}
	if id := r.Get("id").Int64(); id > 0 {
		if err := g.Model("ai_provider").Ctx(r.Context()).Where("id", id).Scan(&p); err != nil {
			return nil, err
		}
		if p == nil {
			return nil, resp.Fail("模型不存在")
		}
	}
	if v := r.Get("vendor").String(); v != "" {
		p.Vendor = v
	}
	if v := r.Get("base_url"); !v.IsNil() {
		p.BaseUrl = strings.TrimSpace(v.String())
	}
	if k := strings.TrimSpace(r.Get("api_key").String()); k != "" && !strings.Contains(k, "****") {
		p.ApiKey = k
	}
	list, err := llm.ListModels(r.Context(), p)
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	return list, nil
}

// AiModelTest POST ai/model/test {id} → {reply, ms}：真的调一次模型
func AiModelTest(r *ghttp.Request) (any, error) {
	if err := mustSuper(r); err != nil {
		return nil, err
	}
	p, err := llm.Pick(r.Context(), r.Get("id").Int64())
	if err != nil {
		return nil, resp.Fail("模型不存在或已停用")
	}
	start := time.Now()
	res, err := llm.ChatWith(r.Context(), p, llm.Request{
		Scene:     "model_test",
		System:    "你是孩子的学习助手。",
		Messages:  []llm.Message{{Role: "user", Content: "用一句话向小朋友打个招呼，并说明你已经连接成功。"}},
		MaxTokens: 200,
	})
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	return g.Map{"reply": res.Text, "ms": time.Since(start).Milliseconds()}, nil
}

// AiLogList GET ai/log/list?days&scene&ok&page&page_size
func AiLogList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	since := time.Now().Unix() - int64(r.Get("days", 1).Int())*86400
	m := g.Model("ai_log l").Ctx(ctx).LeftJoin("ai_provider p", "p.id = l.provider_id").WhereGTE("l.created_on", since)
	if s := r.Get("scene").String(); s != "" {
		m = m.Where("l.scene", s)
	}
	if ok := r.Get("ok").String(); ok != "" {
		m = m.Where("l.ok", r.Get("ok").Int())
	}
	page, size := r.Get("page", 1).Int(), r.Get("page_size", 20).Int()
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	rows, err := m.Fields("l.id, l.provider_id, p.name AS provider_name, l.model, l.scene, l.child_id, l.input_tokens, l.output_tokens, l.ms AS duration_ms, l.ok, l.error, l.created_on").
		OrderDesc("l.id").Page(page, size).All()
	if err != nil {
		return nil, err
	}
	out := resp.Page(rows.List(), page, size, total)
	out["scenes"] = seedLists().Scenes
	return out, nil
}

// AiLogDetail GET ai/log/detail?id
func AiLogDetail(r *ghttp.Request) (any, error) {
	rec, err := g.Model("ai_log").Ctx(r.Context()).Where("id", r.Get("id").Int64()).One()
	if err != nil {
		return nil, err
	}
	if rec.IsEmpty() {
		return nil, resp.Fail("记录不存在")
	}
	m := rec.Map()
	m["duration_ms"] = m["ms"]
	return m, nil
}

// AiLogStats GET ai/log/stats?days → {total, by_scene, by_model}
func AiLogStats(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	since := time.Now().Unix() - int64(r.Get("days", 1).Int())*86400
	agg := "COUNT(*) AS calls, SUM(ok=0) AS fails, COALESCE(SUM(input_tokens),0) AS input_tokens, COALESCE(SUM(output_tokens),0) AS output_tokens, COALESCE(AVG(ms),0) AS avg_ms"
	total, err := g.Model("ai_log").Ctx(ctx).WhereGTE("created_on", since).Fields(agg).One()
	if err != nil {
		return nil, err
	}
	byScene, err := g.Model("ai_log").Ctx(ctx).WhereGTE("created_on", since).Fields("scene, " + agg).Group("scene").All()
	if err != nil {
		return nil, err
	}
	names := map[string]string{}
	for _, s := range seedLists().Scenes {
		names[g.NewVar(s["value"]).String()] = g.NewVar(s["label"]).String()
	}
	scenes := byScene.List()
	for _, s := range scenes {
		k := g.NewVar(s["scene"]).String()
		s["scene_name"] = names[k]
		if s["scene_name"] == "" {
			s["scene_name"] = k
		}
	}
	byModel, err := g.Model("ai_log l").Ctx(ctx).LeftJoin("ai_provider p", "p.id = l.provider_id").WhereGTE("l.created_on", since).
		Fields("l.provider_id, l.model, p.name AS provider_name, COUNT(*) AS calls, SUM(l.ok=0) AS fails, COALESCE(SUM(l.input_tokens),0) AS input_tokens, COALESCE(SUM(l.output_tokens),0) AS output_tokens, COALESCE(AVG(l.ms),0) AS avg_ms").
		Group("l.provider_id, l.model, p.name").All()
	if err != nil {
		return nil, err
	}
	return g.Map{"total": total.Map(), "by_scene": scenes, "by_model": byModel.List()}, nil
}
