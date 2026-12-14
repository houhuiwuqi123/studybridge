package course

import (
	"bytes"
	"context"
	"crypto/sha1"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"
)

// 故事课 3D 纸艺舞台的素材（2026-12-13）：本地出图（ChatGPT，方向图的画风）→ 抠成透明底 → 存进素材库 → 故事课脚本的 art 表写图的地址。
// 图按内容存在 storage/media/stage-art/xx/<sha1>.<webp|png>（/media 是静态目录），换了图就是新文件，旧课照样能用；
// 导出故事课时把脚本里用到的图带上，生产导入后直接能演（生产不用素材库这张表）。

// StageArtRow 素材库的一条
type StageArtRow struct {
	Id         int64   `json:"id"`
	Akey       string  `json:"akey"`
	Name       string  `json:"name"`
	Kind       string  `json:"kind"`
	H          float64 `json:"h"`
	IsCross    int     `json:"is_cross"`
	Sha        string  `json:"sha"`
	Ext        string  `json:"ext"`
	Width      int     `json:"width"`
	Height     int     `json:"height"`
	Prompt     string  `json:"prompt"`
	Tags       string  `json:"tags"`
	CreatedOn  int64   `json:"created_on"`
	ModifiedOn int64   `json:"modified_on"`
}

// URL 图的地址（写进故事课脚本的 art 表）
func (r *StageArtRow) URL() string { return StageArtURL(r.Sha, r.Ext) }

var (
	artKeyRe  = regexp.MustCompile(`^[a-z0-9-]{1,40}$`)
	artURLRe  = regexp.MustCompile(`/media/stage-art/([0-9a-f]{2})/([0-9a-f]{40})\.(webp|png|jpg)`)
	artFileRe = regexp.MustCompile(`^([0-9a-f]{40})\.(webp|png|jpg)$`)
	artKinds  = map[string]bool{"figure": true, "animal": true, "prop": true, "plant": true, "building": true, "ground": true}
)

func stageArtDir(ctx context.Context) string {
	return filepath.Join(g.Cfg().MustGet(ctx, "app.storagePath", "storage").String(), "media", "stage-art")
}

// StageArtPath 图在硬盘上的位置
func StageArtPath(ctx context.Context, sha, ext string) string {
	return filepath.Join(stageArtDir(ctx), sha[:2], sha+"."+ext)
}

// StageArtURL 图的地址
func StageArtURL(sha, ext string) string {
	return "/media/stage-art/" + sha[:2] + "/" + sha + "." + ext
}

// artExt 认得的图：PNG、WebP（看文件头，不看扩展名）
func artExt(b []byte) string {
	switch {
	case len(b) > 8 && bytes.HasPrefix(b, []byte("\x89PNG\r\n\x1a\n")):
		return "png"
	case len(b) > 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP":
		return "webp"
	case len(b) > 3 && b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff:
		return "jpg" // 地面纹理这种不透明的图
	}
	return ""
}

// artSize 图的宽高（WebP 只认常见的三种头）
func artSize(b []byte, ext string) (int, int) {
	if ext == "png" || ext == "jpg" {
		if c, _, err := image.DecodeConfig(bytes.NewReader(b)); err == nil {
			return c.Width, c.Height
		}
		return 0, 0
	}
	if len(b) < 30 {
		return 0, 0
	}
	switch string(b[12:16]) {
	case "VP8X":
		return 1 + int(b[24]) | int(b[25])<<8 | int(b[26])<<16, 1 + int(b[27]) | int(b[28])<<8 | int(b[29])<<16
	case "VP8L":
		v := uint32(b[21]) | uint32(b[22])<<8 | uint32(b[23])<<16 | uint32(b[24])<<24
		return int(v&0x3fff) + 1, int((v>>14)&0x3fff) + 1
	case "VP8 ":
		return int(uint16(b[26])|uint16(b[27])<<8) & 0x3fff, int(uint16(b[28])|uint16(b[29])<<8) & 0x3fff
	}
	return 0, 0
}

// saveArtFile 按内容存图，返回 sha1 和扩展名（已经有了就不再写）
func saveArtFile(ctx context.Context, b []byte) (string, string, error) {
	ext := artExt(b)
	if ext == "" {
		return "", "", errors.New("只认 PNG、WebP、JPEG 图片")
	}
	if len(b) > 6<<20 {
		return "", "", errors.New("图片太大（超过 6 MB）")
	}
	sum := sha1.Sum(b)
	sha := hex.EncodeToString(sum[:])
	p := StageArtPath(ctx, sha, ext)
	if _, err := os.Stat(p); err == nil {
		return sha, ext, nil
	}
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return "", "", err
	}
	tmp := p + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return "", "", err
	}
	return sha, ext, os.Rename(tmp, p)
}

// StageArtInput 存一张素材
type StageArtInput struct {
	Key, Name, Kind, Prompt, Tags string
	H                             float64
	Cross                         bool
}

// SaveStageArt 存进素材库（同一个 key 再存就是换图：旧图文件留着，用过它的课照样能演）
func SaveStageArt(ctx context.Context, img []byte, in StageArtInput) (*StageArtRow, error) {
	if !artKeyRe.MatchString(in.Key) {
		return nil, errors.New("素材名只能用小写字母、数字、横线（如 kid-panda）")
	}
	if !artKinds[in.Kind] {
		return nil, errors.New("素材种类只能是 figure / animal / prop / plant / building / ground")
	}
	if in.H <= 0 || in.H > 14 {
		return nil, errors.New("高度要在 0～14 之间（纸偶小明 3.8）")
	}
	sha, ext, err := saveArtFile(ctx, img)
	if err != nil {
		return nil, err
	}
	w, h := artSize(img, ext)
	now := time.Now().Unix()
	cross := 0
	if in.Cross {
		cross = 1
	}
	data := g.Map{"name": clip(in.Name, 40), "kind": in.Kind, "h": in.H, "is_cross": cross, "sha": sha, "ext": ext, "width": w, "height": h, "prompt": in.Prompt, "tags": clip(in.Tags, 200), "modified_on": now}
	n, err := g.Model("stage_art").Ctx(ctx).Where("akey", in.Key).Count()
	if err != nil {
		return nil, err
	}
	if n > 0 {
		_, err = g.Model("stage_art").Ctx(ctx).Where("akey", in.Key).Data(data).Update()
	} else {
		data["akey"], data["created_on"] = in.Key, now
		_, err = g.Model("stage_art").Ctx(ctx).Data(data).Insert()
	}
	if err != nil {
		return nil, err
	}
	var row *StageArtRow
	err = g.Model("stage_art").Ctx(ctx).Where("akey", in.Key).Scan(&row)
	return row, err
}

// ListStageArt 素材库（kind 为空是全部）
func ListStageArt(ctx context.Context, kind string) ([]StageArtRow, error) {
	m := g.Model("stage_art").Ctx(ctx).OrderAsc("kind").OrderAsc("akey")
	if kind != "" {
		m = m.Where("kind", kind)
	}
	var out []StageArtRow
	err := m.Scan(&out)
	return out, err
}

// ArtTable 素材库里这些 key 的 art 表（写进故事课脚本）：key → {url, h, name, cross}
func ArtTable(ctx context.Context, keys []string) (map[string]g.Map, error) {
	var rows []StageArtRow
	if err := g.Model("stage_art").Ctx(ctx).WhereIn("akey", keys).Scan(&rows); err != nil {
		return nil, err
	}
	out := map[string]g.Map{}
	for i := range rows {
		r := &rows[i]
		m := g.Map{"url": r.URL(), "h": r.H, "name": r.Name}
		if r.IsCross == 1 {
			m["cross"] = true
		}
		out[r.Akey] = m
	}
	var miss []string
	for _, k := range keys {
		if _, ok := out[k]; !ok {
			miss = append(miss, k)
		}
	}
	if len(miss) > 0 {
		return out, fmt.Errorf("素材库里没有：%s", strings.Join(miss, "、"))
	}
	return out, nil
}

// ---------------------------------------------------------------- 导出、导入时带上图

// exportArts 这些课的脚本里用到的素材图：文件名（<sha1>.<ext>）→ base64
func exportArts(ctx context.Context, scripts []string) map[string]string {
	out := map[string]string{}
	for _, s := range scripts {
		for _, m := range artURLRe.FindAllStringSubmatch(s, -1) {
			name := m[2] + "." + m[3]
			if _, ok := out[name]; ok {
				continue
			}
			if b, err := os.ReadFile(StageArtPath(ctx, m[2], m[3])); err == nil {
				out[name] = base64.StdEncoding.EncodeToString(b)
			}
		}
	}
	return out
}

// importArts 存下导入文件里的素材图（文件名要和内容的 sha1 对得上）；返回存了几张
func importArts(ctx context.Context, files map[string]string) (int, error) {
	n := 0
	for name, b64 := range files {
		m := artFileRe.FindStringSubmatch(name)
		if m == nil {
			continue
		}
		b, err := base64.StdEncoding.DecodeString(b64)
		if err != nil {
			continue
		}
		sum := sha1.Sum(b)
		if hex.EncodeToString(sum[:]) != m[1] || artExt(b) != m[2] {
			continue
		}
		if _, _, err := saveArtFile(ctx, b); err != nil {
			return n, err
		}
		n++
	}
	return n, nil
}
