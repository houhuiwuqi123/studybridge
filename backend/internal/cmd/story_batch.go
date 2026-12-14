package cmd

import (
	"context"
	"errors"
	"flag"

	"studybridge/internal/service/course"
)

// StoryBatchCLI studybridge story-batch -book <教材 id> -what story|voice：一键生成故事 / 一键合成声音（后台点按钮时由网页服务另起进程跑它，也可以手动跑）
func StoryBatchCLI(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("story-batch", flag.ContinueOnError)
	book := fs.Int64("book", 0, "教材 id")
	what := fs.String("what", "", "story 生成故事 / voice 合成声音")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *book <= 0 || (*what != "story" && *what != "voice") {
		return errors.New("用法：studybridge story-batch -book <教材 id> -what story|voice")
	}
	return course.RunBatch(ctx, *book, *what)
}
