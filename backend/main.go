// Study Bridges 后端（Go + GoFrame）：为 frontadmin 提供 /admin/* 接口，监听 :8005
//
//	go run .            # 开发
//	go build -o studybridge.exe . && studybridge.exe
//
// 配置在 manifest/config/config.yaml（真实配置，不提交）；第一次用先从 config.example.yaml 复制一份再改
package main

import (
	"fmt"
	"os"

	_ "github.com/gogf/gf/contrib/drivers/mysql/v2"
	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/os/gcfg"
	"github.com/gogf/gf/v2/os/gctx"

	"studybridge/internal/cmd"
)

func main() {
	ctx := gctx.GetInitCtx()
	// 只读 config.yaml；没有就说清楚怎么建，不要带着空配置启动
	if a, ok := g.Cfg().GetAdapter().(*gcfg.AdapterFile); ok && !a.Available(ctx, "config.yaml") {
		fmt.Fprintln(os.Stderr, "没有找到配置文件 manifest/config/config.yaml：请把同目录的 config.example.yaml 复制成 config.yaml，填好数据库账号密码和 app.jwtSecret")
		os.Exit(1)
	}
	// 课程库快照：studybridge course export|import <目录>（deploy.sh 调用），做完就退出，不启动服务
	if len(os.Args) > 1 && os.Args[1] == "course" {
		if err := cmd.CourseCLI(ctx, os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, "错误：", err)
			os.Exit(1)
		}
		return
	}
	// 一键生成故事 / 一键合成声音：studybridge story-batch -book <id> -what story|voice（后台点按钮时另起进程跑），做完就退出
	if len(os.Args) > 1 && os.Args[1] == "story-batch" {
		if err := cmd.StoryBatchCLI(ctx, os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, "错误：", err)
			os.Exit(1)
		}
		return
	}
	// 故事课随 git 上线：studybridge story export|import <目录>（deploy.sh build story / install 调用），做完就退出
	if len(os.Args) > 1 && os.Args[1] == "story" {
		if err := cmd.StorySeedCLI(ctx, os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, "错误：", err)
			os.Exit(1)
		}
		return
	}
	// 本地写故事、存素材：studybridge story-put … / stage-art add|list …（见 internal/cmd/story_put.go），做完就退出
	if len(os.Args) > 1 && (os.Args[1] == "story-put" || os.Args[1] == "stage-art") {
		run := cmd.StoryPutCLI
		if os.Args[1] == "stage-art" {
			run = cmd.StageArtCLI
		}
		if err := run(ctx, os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, "错误：", err)
			os.Exit(1)
		}
		return
	}
	if err := cmd.Run(ctx); err != nil {
		g.Log().Fatal(ctx, err)
	}
}
