package cmd

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"

	"github.com/gogf/gf/v2/frame/g"

	"studybridge/internal/service/course"
)

// StoryExportCLI 本地导出一本教材的故事课（和后台「导出故事课」同一个文件，给生产后台「导入故事课」用）：
//
//	studybridge story-export -book <教材 id> -out <文件.json>
//
// 2026-12-25 加：本机网页服务还在跑旧版、又不能重启（会停掉正在合成的声音）时，用新版程序直接导出
func StoryExportCLI(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("story-export", flag.ContinueOnError)
	book := fs.Int64("book", 0, "教材 id")
	out := fs.String("out", "", "导出到哪个文件")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *book <= 0 || *out == "" {
		return errors.New("用法：studybridge story-export -book <教材 id> -out <文件.json>")
	}
	var b *course.Book
	if err := g.Model("course_book").Ctx(ctx).Where("id", *book).Scan(&b); err != nil {
		return err
	}
	if b == nil {
		return fmt.Errorf("教材 %d 不存在", *book)
	}
	f, err := course.ExportStories(ctx, b)
	if err != nil {
		return err
	}
	if len(f.Stories) == 0 {
		return errors.New("这本教材还没有上线的故事课")
	}
	w, err := os.Create(*out)
	if err != nil {
		return err
	}
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", " ")
	if err := enc.Encode(f); err != nil {
		w.Close()
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	fmt.Printf("导出了 %d 课，带 %d 句声音、%d 张素材图：%s\n", len(f.Stories), len(f.Voice), len(f.Art), *out)
	return nil
}
