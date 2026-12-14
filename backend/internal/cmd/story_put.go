package cmd

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"

	"studybridge/internal/service/course"
)

// StoryPutCLI 本地写故事、存素材（2026-12-13：故事由 Claude Code 在本地写，素材在 ChatGPT 出图）：
//
//	studybridge story-put -book <教材 id> -unit <单元名> [-lesson <课名>] -file <脚本.json> [-outline <拆解单.json>]
//	studybridge stage-art add -file <图.webp|png> -key <素材名> -name <中文名> -kind <figure|animal|prop|plant|building|ground> -h <高度> [-cross] [-prompt <提示词文件>] [-tags <词>]
//	studybridge stage-art list [-kind <种类>]
func StoryPutCLI(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("story-put", flag.ContinueOnError)
	book := fs.Int64("book", 0, "教材 id")
	unit := fs.String("unit", "", "单元名")
	lesson := fs.String("lesson", "", "课名（单元没有课时不写）")
	file := fs.String("file", "", "脚本 JSON 文件")
	outline := fs.String("outline", "", "拆解单 JSON 文件")
	model := fs.String("model", "claude-code", "写的人（记在 model）")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *book <= 0 || *unit == "" || *file == "" {
		return errors.New("用法：studybridge story-put -book <教材 id> -unit <单元名> [-lesson <课名>] -file <脚本.json> [-outline <拆解单.json>]")
	}
	if err := migrate(ctx); err != nil {
		return err
	}
	script, err := os.ReadFile(*file)
	if err != nil {
		return err
	}
	var ol []byte
	if *outline != "" {
		if ol, err = os.ReadFile(*outline); err != nil {
			return err
		}
	}
	row, notes, err := course.PutStory(ctx, *book, *unit, *lesson, script, ol, *model)
	if err != nil {
		return err
	}
	fmt.Printf("存好了：id %d「%s」（待确认）\n", row.Id, row.Title)
	for _, n := range notes {
		fmt.Printf("  [%s] %s\n", n.Level, n.Text)
	}
	return nil
}

// StageArtCLI 素材库：add 存一张、list 列出来
func StageArtCLI(ctx context.Context, args []string) error {
	if len(args) == 0 || (args[0] != "add" && args[0] != "list") {
		return errors.New("用法：studybridge stage-art add|list …（见 internal/cmd/story_put.go）")
	}
	if err := migrate(ctx); err != nil {
		return err
	}
	fs := flag.NewFlagSet("stage-art", flag.ContinueOnError)
	file := fs.String("file", "", "图（PNG / WebP，透明底）")
	key := fs.String("key", "", "素材名（小写字母、数字、横线）")
	name := fs.String("name", "", "中文名")
	kind := fs.String("kind", "", "figure / animal / prop / plant / building / ground")
	h := fs.Float64("h", 0, "立起来多高（纸偶小明 3.8）")
	cross := fs.Bool("cross", false, "两张十字插（树、灌木）")
	prompt := fs.String("prompt", "", "提示词文件")
	tags := fs.String("tags", "", "找素材用的词，逗号隔开")
	if err := fs.Parse(args[1:]); err != nil {
		return err
	}
	if args[0] == "list" {
		rows, err := course.ListStageArt(ctx, *kind)
		if err != nil {
			return err
		}
		for _, r := range rows {
			c := ""
			if r.IsCross == 1 {
				c = " 十字"
			}
			fmt.Printf("%-22s %-8s %-10s h=%.1f%s %dx%d %s\n", r.Akey, r.Kind, r.Name, r.H, c, r.Width, r.Height, r.URL())
		}
		return nil
	}
	img, err := os.ReadFile(*file)
	if err != nil {
		return err
	}
	var p string
	if *prompt != "" {
		b, err := os.ReadFile(*prompt)
		if err != nil {
			return err
		}
		p = string(b)
	}
	row, err := course.SaveStageArt(ctx, img, course.StageArtInput{Key: *key, Name: *name, Kind: *kind, H: *h, Cross: *cross, Prompt: p, Tags: *tags})
	if err != nil {
		return err
	}
	out, _ := json.Marshal(map[string]any{"key": row.Akey, "url": row.URL(), "w": row.Width, "h": row.Height})
	fmt.Println(string(out))
	return nil
}

// StorySeedCLI 故事课随 git 上线：
//
//	studybridge story export <目录>   本机：确认过的故事课 + 素材图 + 声音 → 目录（./deploy.sh build story 调用，目录进 git）
//	studybridge story import <目录>   服务器：git pull 后 deploy.sh install 调用，存下图和声音、导入故事课
func StorySeedCLI(ctx context.Context, args []string) error {
	if len(args) != 2 || (args[0] != "export" && args[0] != "import") {
		return errors.New("用法：studybridge story export <目录> | studybridge story import <目录>")
	}
	if err := migrate(ctx); err != nil {
		return err
	}
	run := course.ExportStorySeed
	if args[0] == "import" {
		run = course.ImportStorySeed
	}
	sum, err := run(ctx, args[1])
	if sum != nil {
		verb := "导出"
		if args[0] == "import" {
			verb = "导入"
		}
		fmt.Printf("%s故事课 %d 课（%d 本教材），素材图 %d 张，声音 %d 句\n", verb, sum.Stories, len(sum.Books), sum.Arts, sum.Voices)
		for _, b := range sum.Books {
			fmt.Println("  ", b)
		}
		for _, n := range sum.Notes {
			fmt.Println("  ! ", n)
		}
	}
	return err
}
