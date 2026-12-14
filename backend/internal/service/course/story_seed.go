package course

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/gogf/gf/v2/frame/g"
)

// 故事课随 git 上线（2026-12-14）：本机生成的故事、素材图、声音导出到 backend/seed/story（进 git），
// 服务器 git pull 后 deploy.sh install 导入。目录里：
//
//	books/<教材>.json   每本教材确认过的故事课（和后台“导出故事课”的文件同一种格式，只是不带 art / voice）
//	art/<sha1>.<ext>    素材图（文件名就是内容的 sha1）
//	voice/<key>.mp3     提前合成的声音（key 是这句话和语气的摘要）
//
// 每次导出都重新写这三个目录：图和声音按内容命名，没变的文件 git 看不出变化。

// SeedSum 导出、导入了多少
type SeedSum struct {
	Books   []string
	Stories int
	Arts    int
	Voices  int
	// Notes 要人看一眼的：找不到的教材、对不上的课、正在生成没导入的课
	Notes []string
}

var seedNameRe = regexp.MustCompile(`[\\/:*?"<>|\s]+`)

// ExportStorySeed 本机：把平台教材里确认过的故事课连同素材图、声音导出到 dir
func ExportStorySeed(ctx context.Context, dir string) (*SeedSum, error) {
	var keys []string
	vals, err := g.Model("course_story").Ctx(ctx).Fields("DISTINCT book_key").Where("confirmed", 1).Where("status", "done").Array()
	if err != nil {
		return nil, err
	}
	for _, v := range vals {
		keys = append(keys, v.String())
	}
	sort.Strings(keys)
	for _, sub := range []string{"books", "art", "voice"} {
		if err := os.RemoveAll(filepath.Join(dir, sub)); err != nil {
			return nil, err
		}
		if err := os.MkdirAll(filepath.Join(dir, sub), 0o755); err != nil {
			return nil, err
		}
	}
	sum := &SeedSum{}
	for _, key := range keys {
		b, err := bookOfKey(ctx, key)
		if err != nil {
			sum.Notes = append(sum.Notes, "没有这本平台教材，跳过："+key)
			continue
		}
		f, err := ExportStories(ctx, b)
		if err != nil {
			return nil, err
		}
		if len(f.Stories) == 0 {
			continue
		}
		for name, b64 := range f.Art {
			if err := writeSeedFile(filepath.Join(dir, "art", name), b64); err != nil {
				return nil, err
			}
		}
		for k, b64 := range f.Voice {
			if err := writeSeedFile(filepath.Join(dir, "voice", k+".mp3"), b64); err != nil {
				return nil, err
			}
		}
		f.Art, f.Voice = nil, nil
		js, err := json.MarshalIndent(f, "", " ")
		if err != nil {
			return nil, err
		}
		name := seedNameRe.ReplaceAllString(strings.ReplaceAll(key, "|", "-"), "_") + ".json"
		if err := os.WriteFile(filepath.Join(dir, "books", name), append(js, '\n'), 0o644); err != nil {
			return nil, err
		}
		sum.Books = append(sum.Books, b.Title+"（"+name+"）")
		sum.Stories += len(f.Stories)
	}
	sum.Arts = countFiles(filepath.Join(dir, "art"))
	sum.Voices = countFiles(filepath.Join(dir, "voice"))
	return sum, nil
}

func writeSeedFile(p, b64 string) error {
	b, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return err
	}
	return os.WriteFile(p, b, 0o644)
}

func countFiles(dir string) int {
	es, _ := os.ReadDir(dir)
	n := 0
	for _, e := range es {
		if !e.IsDir() {
			n++
		}
	}
	return n
}

// readSeedFiles 读 dir 下的文件，name（去掉 trim 后缀）→ base64，交给 importArts / importVoices 核对后存下
func readSeedFiles(dir, trim string) (map[string]string, error) {
	es, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return map[string]string{}, nil
	}
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for _, e := range es {
		if e.IsDir() {
			continue
		}
		b, err := os.ReadFile(filepath.Join(dir, e.Name()))
		if err != nil {
			return nil, err
		}
		out[strings.TrimSuffix(e.Name(), trim)] = base64.StdEncoding.EncodeToString(b)
	}
	return out, nil
}

// ImportStorySeed 服务器：存下 dir 里的素材图和声音（已有的跳过），再把每本教材的故事课导进去（确认过，孩子马上能看）
func ImportStorySeed(ctx context.Context, dir string) (*SeedSum, error) {
	books, err := filepath.Glob(filepath.Join(dir, "books", "*.json"))
	if err != nil {
		return nil, err
	}
	if len(books) == 0 {
		return nil, fmt.Errorf("%s 里没有故事课（books/*.json）", dir)
	}
	sum := &SeedSum{}
	art, err := readSeedFiles(filepath.Join(dir, "art"), "")
	if err != nil {
		return nil, err
	}
	if sum.Arts, err = importArts(ctx, art); err != nil {
		return sum, fmt.Errorf("存素材图失败：%w", err)
	}
	voice, err := readSeedFiles(filepath.Join(dir, "voice"), ".mp3")
	if err != nil {
		return nil, err
	}
	if sum.Voices, err = importVoices(ctx, voice); err != nil {
		return sum, fmt.Errorf("存声音失败：%w", err)
	}
	sort.Strings(books)
	for _, p := range books {
		raw, err := os.ReadFile(p)
		if err != nil {
			return sum, err
		}
		var f StoryFile
		if err := json.Unmarshal(raw, &f); err != nil {
			return sum, fmt.Errorf("%s 不是故事课文件：%w", filepath.Base(p), err)
		}
		b, err := bookOfKey(ctx, f.Book.Key)
		if err != nil {
			sum.Notes = append(sum.Notes, fmt.Sprintf("服务器上没有教材《%s》（%s），先导入课程库再导一次", f.Book.Title, f.Book.Key))
			continue
		}
		t, err := Load(ctx, b.Id)
		if err != nil {
			return sum, err
		}
		f.Art, f.Voice = nil, nil
		res, err := ImportStories(ctx, b, t, &f, 0)
		if err != nil {
			return sum, fmt.Errorf("《%s》：%w", b.Title, err)
		}
		sum.Books = append(sum.Books, b.Title)
		sum.Stories += res.Saved
		for _, n := range res.Unmatched {
			sum.Notes = append(sum.Notes, fmt.Sprintf("《%s》里找不到这一课（照样导入了）：%s", b.Title, n))
		}
		for _, n := range res.Busy {
			sum.Notes = append(sum.Notes, fmt.Sprintf("《%s》这一课正在生成，没有导入：%s", b.Title, n))
		}
		if res.Skipped > 0 {
			sum.Notes = append(sum.Notes, fmt.Sprintf("《%s》有 %d 课脚本不对，跳过了", b.Title, res.Skipped))
		}
	}
	return sum, nil
}
