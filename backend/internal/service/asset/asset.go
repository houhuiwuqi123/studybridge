// Package asset 素材库：纸片素材（SVG / 图片），孩子端立体书、故事、星辰学院等各处通用
//
//	内置素材在 manifest/assets（index.json + <key>.svg），启动时同步进 asset 表：
//	新的插进去；内容变了、管理员又没改过（edited=0）的跟着更新；管理员改过的不动
package asset

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"

	"studybridge/manifest"
)

// Categories 分类（前端按这个顺序显示）
var Categories = []g.Map{
	{"value": "room", "label": "房间"},
	{"value": "prop", "label": "物品"},
	{"value": "nature", "label": "自然"},
	{"value": "person", "label": "人物"},
	{"value": "animal", "label": "动物"},
	{"value": "math", "label": "数学"},
	{"value": "decor", "label": "装饰"},
	// 图画书铺满跨页的整幅插图（3:2），立体书脚本的 Spread.art 用
	{"value": "scene", "label": "场景插图"},
}

// ValidCategory 分类是不是认识的
func ValidCategory(c string) bool {
	for _, x := range Categories {
		if x["value"] == c {
			return true
		}
	}
	return false
}

var keyRe = regexp.MustCompile(`^[a-z][a-z0-9]*\.[a-z0-9][a-z0-9-]{0,50}$`)

// ValidKey 素材名：小写英文，“分类.名字”，如 room.desk、nature.tree-pine
func ValidKey(k string) bool { return keyRe.MatchString(k) }

type builtin struct {
	Key      string `json:"key"`
	Name     string `json:"name"`
	Category string `json:"category"`
	Tags     string `json:"tags"`
}

// Sync 把内置素材同步进 asset 表
func Sync(ctx context.Context) error {
	raw, err := manifest.Assets.ReadFile("assets/index.json")
	if err != nil {
		return err
	}
	var list []builtin
	if err := json.Unmarshal(raw, &list); err != nil {
		return fmt.Errorf("manifest/assets/index.json 格式不对：%w", err)
	}
	now := time.Now().Unix()
	for i, b := range list {
		svgRaw, err := manifest.Assets.ReadFile("assets/" + b.Key + ".svg")
		if err != nil {
			return fmt.Errorf("内置素材 %s 缺少 SVG 文件", b.Key)
		}
		svg, err := Sanitize(string(svgRaw))
		if err != nil {
			return fmt.Errorf("内置素材 %s：%w", b.Key, err)
		}
		sum := sha1.Sum([]byte(b.Name + "|" + b.Category + "|" + b.Tags + "|" + svg))
		hash := hex.EncodeToString(sum[:])
		row := g.Map{"name": b.Name, "category": b.Category, "tags": b.Tags, "kind": "svg", "svg": svg, "url": "", "ratio": Ratio(svg), "hash": hash, "sort": i, "updated_on": now}
		old, err := g.Model("asset").Ctx(ctx).Where("akey", b.Key).Fields("id", "builtin", "edited", "hash").One()
		if err != nil {
			return err
		}
		if old.IsEmpty() {
			row["akey"], row["builtin"], row["status"], row["created_on"] = b.Key, 1, 1, now
			if _, err := g.Model("asset").Ctx(ctx).Data(row).Insert(); err != nil {
				return err
			}
			continue
		}
		if old["builtin"].Int() == 1 && old["edited"].Int() == 0 && old["hash"].String() != hash {
			if _, err := g.Model("asset").Ctx(ctx).Where("id", old["id"].Int64()).Data(row).Update(); err != nil {
				return err
			}
		}
	}
	return nil
}

var (
	svgOpenRe   = regexp.MustCompile(`(?is)<svg\b[^>]*>`)
	dangerTagRe = regexp.MustCompile(`(?is)<(script|foreignObject|iframe|object|embed|audio|video)\b.*?(</\s*(script|foreignObject|iframe|object|embed|audio|video)\s*>|/>)`)
	onAttrRe    = regexp.MustCompile(`(?i)\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)`)
	hrefRe      = regexp.MustCompile(`(?i)\s+(xlink:)?href\s*=\s*("[^"]*"|'[^']*')`)
	viewBoxRe   = regexp.MustCompile(`(?i)viewBox\s*=\s*["']\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']`)
	sizeAttrRe  = regexp.MustCompile(`(?i)\b(width|height)\s*=\s*["']\s*([\d.]+)(px)?\s*["']`)
)

// Sanitize 只留下画图的部分：去掉脚本、内嵌网页、事件属性、指向外部的链接（只允许 #id 引用自己里面的渐变 / 图形）
func Sanitize(svg string) (string, error) {
	svg = strings.TrimSpace(svg)
	if i := strings.Index(strings.ToLower(svg), "<svg"); i > 0 {
		svg = svg[i:]
	}
	if !svgOpenRe.MatchString(svg) || !strings.HasSuffix(strings.ToLower(svg), "</svg>") {
		return "", fmt.Errorf("不是 SVG 文件")
	}
	if len(svg) > 512*1024 {
		return "", fmt.Errorf("SVG 太大了（最多 512KB）")
	}
	svg = dangerTagRe.ReplaceAllString(svg, "")
	svg = onAttrRe.ReplaceAllString(svg, "")
	svg = hrefRe.ReplaceAllStringFunc(svg, func(m string) string {
		v := m[strings.IndexAny(m, `"'`)+1 : len(m)-1]
		if strings.HasPrefix(strings.TrimSpace(v), "#") {
			return m
		}
		return ""
	})
	if !strings.Contains(svgOpenRe.FindString(svg), "xmlns") {
		svg = strings.Replace(svg, "<svg", `<svg xmlns="http://www.w3.org/2000/svg"`, 1)
	}
	return svg, nil
}

// Ratio 宽 / 高：按 viewBox，没有就按 width / height，都没有当 1
func Ratio(svg string) float64 {
	head := svgOpenRe.FindString(svg)
	if m := viewBoxRe.FindStringSubmatch(head); m != nil {
		w, _ := strconv.ParseFloat(m[3], 64)
		h, _ := strconv.ParseFloat(m[4], 64)
		if w > 0 && h > 0 {
			return round3(w / h)
		}
	}
	var w, h float64
	for _, m := range sizeAttrRe.FindAllStringSubmatch(head, -1) {
		v, _ := strconv.ParseFloat(m[2], 64)
		if strings.EqualFold(m[1], "width") {
			w = v
		} else {
			h = v
		}
	}
	if w > 0 && h > 0 {
		return round3(w / h)
	}
	return 1
}

func round3(v float64) float64 {
	if v > 999 {
		v = 999
	}
	return float64(int(v*1000+0.5)) / 1000
}
