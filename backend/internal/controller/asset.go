package controller

import (
	"crypto/rand"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
	"studybridge/internal/service/asset"
)

// 素材库：纸片素材（SVG / 图片），孩子端立体书等各处通用。登录了就能看（孩子端按 key 取），改要 content:asset:edit 权限

type assetRow struct {
	Id        int64   `json:"id"`
	Key       string  `json:"key" c:"akey"`
	Name      string  `json:"name"`
	Category  string  `json:"category"`
	Tags      string  `json:"tags"`
	Kind      string  `json:"kind"`
	Svg       string  `json:"svg,omitempty"`
	Url       string  `json:"url"`
	Ratio     float64 `json:"ratio"`
	Builtin   int     `json:"builtin"`
	Edited    int     `json:"edited"`
	Status    int     `json:"status"`
	Sort      int     `json:"sort"`
	UpdatedOn int64   `json:"updated_on"`
}

func assetEditor(r *ghttp.Request) error {
	s := account.Current(r)
	if s == nil || !account.HasPerm(r.Context(), s, "content:asset:edit") {
		return resp.Fail("没有管理素材库的权限")
	}
	return nil
}

// AssetCategories GET asset/categories
func AssetCategories(r *ghttp.Request) (any, error) {
	return asset.Categories, nil
}

// AssetList GET asset/list：keys=a,b（按名字取，孩子端用，只返回启用的）或 category / keyword 筛选；
// all=1 连停用的也要（管理页，要权限）；svg=0 不带 SVG 源码（列表页省流量）
// AssetPick GET asset/pick?keys=a,b：按 key 取启用的素材，不用登录。
// 孩子端没设置的设备也能看样课、故事馆（立体书的纸片从素材库取）；只读、只能按 key 取，不能浏览整个素材库
func AssetPick(r *ghttp.Request) (any, error) {
	if strings.TrimSpace(r.Get("keys").String()) == "" {
		return nil, resp.Fail("缺少 keys")
	}
	return AssetList(r)
}

func AssetList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	m := g.Model("asset").Ctx(ctx).Safe()
	if keys := strings.TrimSpace(r.Get("keys").String()); keys != "" {
		list := []string{}
		for _, k := range strings.Split(keys, ",") {
			if k = strings.TrimSpace(k); k != "" && len(list) < 200 {
				list = append(list, k)
			}
		}
		m = m.WhereIn("akey", list).Where("status", 1)
	} else {
		if c := r.Get("category").String(); c != "" {
			m = m.Where("category", c)
		}
		if kw := strings.TrimSpace(r.Get("keyword").String()); kw != "" {
			like := "%" + kw + "%"
			m = m.Where("(akey LIKE ? OR name LIKE ? OR tags LIKE ?)", like, like, like)
		}
		if r.Get("all").Bool() {
			if err := assetEditor(r); err != nil {
				return nil, err
			}
		} else {
			m = m.Where("status", 1)
		}
	}
	fields := "id,akey,name,category,tags,kind,url,ratio,builtin,edited,status,sort,updated_on"
	if r.Get("svg", 1).Int() != 0 {
		fields += ",svg"
	}
	var rows []assetRow
	if err := m.Fields(fields).OrderAsc("category").OrderAsc("sort").OrderAsc("id").Limit(1000).Scan(&rows); err != nil {
		return nil, err
	}
	if rows == nil {
		rows = []assetRow{}
	}
	return rows, nil
}

// AssetSave POST asset/save：新建或修改；kind=svg 传 svg 源码，kind=image 传 url（先用 asset/upload 传图）
func AssetSave(r *ghttp.Request) (any, error) {
	if err := assetEditor(r); err != nil {
		return nil, err
	}
	ctx := r.Context()
	id := r.Get("id").Int64()
	key := strings.TrimSpace(r.Get("key").String())
	name := strings.TrimSpace(r.Get("name").String())
	category := r.Get("category").String()
	kind := r.Get("kind", "svg").String()
	if !asset.ValidKey(key) {
		return nil, resp.Fail("素材名要用小写英文，写成“分类.名字”，如 room.desk、nature.tree-pine")
	}
	if name == "" || len([]rune(name)) > 40 {
		return nil, resp.Fail("请填中文名（最多 40 个字）")
	}
	if !asset.ValidCategory(category) {
		return nil, resp.Fail("分类不对")
	}
	tags := []string{}
	for _, t := range strings.FieldsFunc(r.Get("tags").String(), func(c rune) bool { return c == ',' || c == '，' || c == ' ' || c == '、' }) {
		if t = strings.TrimSpace(t); t != "" {
			tags = append(tags, t)
		}
	}
	row := g.Map{"akey": key, "name": name, "category": category, "tags": strings.Join(tags, ","), "kind": kind, "sort": r.Get("sort").Int(), "updated_on": time.Now().Unix()}
	switch kind {
	case "svg":
		svg, err := asset.Sanitize(r.Get("svg").String())
		if err != nil {
			return nil, resp.Fail(err.Error())
		}
		row["svg"], row["url"], row["ratio"] = svg, "", asset.Ratio(svg)
	case "image":
		url := r.Get("url").String()
		if !strings.HasPrefix(url, "/media/asset/") || strings.Contains(url, "..") {
			return nil, resp.Fail("请先上传图片")
		}
		ratio := r.Get("ratio").Float64()
		if ratio <= 0 || ratio > 50 {
			ratio = 1
		}
		row["svg"], row["url"], row["ratio"] = nil, url, ratio
	default:
		return nil, resp.Fail("素材类型不对")
	}
	if n, err := g.Model("asset").Ctx(ctx).Where("akey", key).WhereNot("id", id).Count(); err != nil {
		return nil, err
	} else if n > 0 {
		return nil, resp.Fail("已经有叫 " + key + " 的素材了")
	}
	if id == 0 {
		row["status"], row["created_on"] = 1, time.Now().Unix()
		if s := account.Current(r); s != nil && s.User != nil {
			row["created_by"] = s.User.Id
		}
		newId, err := g.Model("asset").Ctx(ctx).Data(row).InsertAndGetId()
		if err != nil {
			return nil, err
		}
		return g.Map{"id": newId}, nil
	}
	old, err := g.Model("asset").Ctx(ctx).Where("id", id).Fields("builtin", "akey").One()
	if err != nil {
		return nil, err
	}
	if old.IsEmpty() {
		return nil, resp.Fail("这个素材不存在")
	}
	if old["builtin"].Int() == 1 {
		// 内置素材的名字被页面脚本引用着，不能改；改过内容以后启动时不再用内置的覆盖
		if key != old["akey"].String() {
			return nil, resp.Fail("内置素材不能改素材名")
		}
		row["edited"] = 1
	}
	if _, err := g.Model("asset").Ctx(ctx).Where("id", id).Data(row).Update(); err != nil {
		return nil, err
	}
	return g.Map{"id": id}, nil
}

// AssetStatus POST asset/status：启用 / 停用
func AssetStatus(r *ghttp.Request) (any, error) {
	if err := assetEditor(r); err != nil {
		return nil, err
	}
	st := 0
	if r.Get("status").Int() == 1 {
		st = 1
	}
	_, err := g.Model("asset").Ctx(r.Context()).Where("id", r.Get("id").Int64()).Data(g.Map{"status": st, "updated_on": time.Now().Unix()}).Update()
	return nil, err
}

// AssetRestore POST asset/restore：改过的内置素材恢复成程序自带的（下次启动同步时写回，这里先清掉 edited 并马上同步）
func AssetRestore(r *ghttp.Request) (any, error) {
	if err := assetEditor(r); err != nil {
		return nil, err
	}
	ctx := r.Context()
	if _, err := g.Model("asset").Ctx(ctx).Where("id", r.Get("id").Int64()).Where("builtin", 1).Data(g.Map{"edited": 0, "hash": ""}).Update(); err != nil {
		return nil, err
	}
	return nil, asset.Sync(ctx)
}

// AssetRemove POST asset/remove：内置素材不能删（可以停用）；图片文件一起删
func AssetRemove(r *ghttp.Request) (any, error) {
	if err := assetEditor(r); err != nil {
		return nil, err
	}
	ctx := r.Context()
	var a *assetRow
	if err := g.Model("asset").Ctx(ctx).Where("id", r.Get("id").Int64()).Fields("id,akey,kind,url,builtin").Scan(&a); err != nil {
		return nil, err
	}
	if a == nil {
		return nil, resp.Fail("这个素材不存在")
	}
	if a.Builtin == 1 {
		return nil, resp.Fail("内置素材不能删除，可以停用")
	}
	if _, err := g.Model("asset").Ctx(ctx).Where("id", a.Id).Delete(); err != nil {
		return nil, err
	}
	if a.Kind == "image" && strings.HasPrefix(a.Url, "/media/asset/") {
		_ = os.Remove(filepath.Join(storageDir(), "media", "asset", filepath.Base(a.Url)))
	}
	return nil, nil
}

// AssetUpload POST asset/upload：传一张图片（png / webp / jpg / svg，最多 5MB），返回 url；
// svg 文件直接读成源码返回（存成 svg 素材，能清理掉脚本）
func AssetUpload(r *ghttp.Request) (any, error) {
	if err := assetEditor(r); err != nil {
		return nil, err
	}
	up := r.GetUploadFile("file")
	if up == nil {
		return nil, resp.Fail("请选一个文件")
	}
	if up.Size > 5<<20 {
		return nil, resp.Fail("文件不能超过 5 MB")
	}
	ext := strings.ToLower(filepath.Ext(up.Filename))
	if ext == ".svg" {
		f, err := up.Open()
		if err != nil {
			return nil, err
		}
		defer f.Close()
		buf := make([]byte, up.Size)
		if _, err := io.ReadFull(f, buf); err != nil {
			return nil, err
		}
		svg, err := asset.Sanitize(string(buf))
		if err != nil {
			return nil, resp.Fail(err.Error())
		}
		return g.Map{"kind": "svg", "svg": svg, "ratio": asset.Ratio(svg)}, nil
	}
	if ext != ".png" && ext != ".webp" && ext != ".jpg" && ext != ".jpeg" {
		return nil, resp.Fail("只支持 svg / png / webp / jpg")
	}
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	up.Filename = hex.EncodeToString(b) + ext
	dir := filepath.Join(storageDir(), "media", "asset")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	if _, err := up.Save(dir); err != nil {
		return nil, err
	}
	return g.Map{"kind": "image", "url": "/media/asset/" + up.Filename}, nil
}
