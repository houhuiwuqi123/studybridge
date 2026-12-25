package cmd

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"sort"
	"strconv"

	"studybridge/internal/service/course"
)

// StoryLearnedCLI 批量存“今天我学会了”（2026-12-25：本地由 Claude Code 写，只换 learned，故事别的地方不动）：
//
//	studybridge story-learned -file <learned.json>    文件内容 {"<故事 id>": ["第 1 句", "第 2 句", "第 3 句"], ...}
//
// 存好的课要补合成声音（纸条那几句）：story-batch -book <id> -what voice
func StoryLearnedCLI(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("story-learned", flag.ContinueOnError)
	file := fs.String("file", "", "{故事 id: [2～3 句]} 的 JSON 文件")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *file == "" {
		return errors.New("用法：studybridge story-learned -file <learned.json>（{\"故事 id\": [\"..\", \"..\"]}）")
	}
	if err := migrate(ctx); err != nil {
		return err
	}
	b, err := os.ReadFile(*file)
	if err != nil {
		return err
	}
	var in map[string][]string
	if err := json.Unmarshal(b, &in); err != nil {
		return errors.New("文件格式不对：" + err.Error())
	}
	ids := make([]int64, 0, len(in))
	for k := range in {
		id, err := strconv.ParseInt(k, 10, 64)
		if err != nil || id <= 0 {
			return fmt.Errorf("「%s」不是故事 id", k)
		}
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
	bad := 0
	for _, id := range ids {
		notes, err := course.SaveLearned(ctx, id, in[strconv.FormatInt(id, 10)], false)
		if err != nil {
			bad++
			fmt.Printf("id %d 没存：%v\n", id, err)
			continue
		}
		fmt.Printf("id %d 存好了\n", id)
		for _, n := range notes {
			if n.Level == "check" {
				fmt.Printf("  [要核对] %s\n", n.Text)
			}
		}
	}
	fmt.Printf("共 %d 课，存好 %d，没存 %d\n", len(ids), len(ids)-bad, bad)
	if bad > 0 {
		return fmt.Errorf("%d 课没存", bad)
	}
	return nil
}

// StoryCheckCLI 按现在的核对规则把一本书写好的课重新核对一遍（程序能改的照改，后台「核对」跟着更新）：
//
//	studybridge story-check -book <教材 id>
func StoryCheckCLI(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("story-check", flag.ContinueOnError)
	book := fs.Int64("book", 0, "教材 id")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *book <= 0 {
		return errors.New("用法：studybridge story-check -book <教材 id>")
	}
	if err := migrate(ctx); err != nil {
		return err
	}
	t, err := course.Load(ctx, *book)
	if err != nil {
		return err
	}
	if t == nil || t.Book == nil {
		return errors.New("教材不存在")
	}
	list, err := course.RecheckStories(ctx, course.BookKey(t.Book))
	if err != nil {
		return err
	}
	changed, checks := 0, 0
	for _, r := range list {
		var left []string
		for _, n := range r.Notes {
			if n.Level == "check" {
				left = append(left, n.Text)
			}
		}
		if r.Changed {
			changed++
		}
		if len(left) > 0 {
			checks++
		}
		if !r.Changed && len(left) == 0 {
			continue
		}
		mark := ""
		if r.Changed {
			mark = "（程序改了脚本）"
		}
		fmt.Printf("id %d「%s」%s\n", r.Id, r.Name, mark)
		for _, s := range left {
			fmt.Printf("  [要核对] %s\n", s)
		}
	}
	fmt.Printf("「%s」共 %d 课：程序改了 %d 课，要核对 %d 课\n", t.Book.Title, len(list), changed, checks)
	return nil
}
