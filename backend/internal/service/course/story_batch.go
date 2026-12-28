package course

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gogf/gf/v2/frame/g"

	"studybridge/internal/service/tts"
)

// 一键生成故事 / 一键合成声音（2026-12-13）：后台点一下，后端另起一个自己的进程（studybridge story-batch，命令行模式）把整本书做完，
// 网页服务不受影响（等大模型、合成声音都在另一个进程里）。进度写在 storage/run/story-<story|voice>-<教材>.json，两个进程都读它：
// 后台轮询看进度；课程库列表据它显示“正在写”“正在合成声音”。中途停了（重启、点了停止）再点一次就接着做：做过的都会跳过。
//
//	story：这本书里还没有故事（或上次没写成）的课，一课一课生成（先拆课本再写，和单独点“生成故事”一样），写好直接上线
//	voice：上线的课，一课一课把声音合成齐（要开着故事课声音合成服务 CosyVoice）；做完一遍再看有没有新上线的课。点一课的“合成声音”、“上线”也是开它
//	两种可以同时做（一个等大模型、一个用 CPU）；同一本书同一种只开一个。合成服务一次只合成一句，几本书一起合成也只是排队

// BatchState 一键任务的进度
type BatchState struct {
	BookKey string `json:"book_key"`
	BookId  int64  `json:"book_id"`
	// What story 生成故事 / voice 合成声音
	What    string `json:"what"`
	Pid     int    `json:"pid"`
	Started int64  `json:"started"`
	Updated int64  `json:"updated"`
	Total   int    `json:"total"`
	Done    int    `json:"done"`
	Skipped int    `json:"skipped"`
	Failed  int    `json:"failed"`
	// Current 正在做的课；CurKey、CurId 给列表用（正在写的课 / 正在合成声音的课）
	Current  string `json:"current"`
	CurKey   string `json:"cur_key"`
	CurId    int64  `json:"cur_id"`
	Finished bool   `json:"finished"`
	Stopped  bool   `json:"stopped"`
	Error    string `json:"error,omitempty"`
	// Log 最近的几条记录（哪一课没做成、为什么）
	Log []string `json:"log"`
	// Running 算出来的：没做完、进程还在
	Running bool `json:"running"`
}

func batchDir(ctx context.Context) string {
	return filepath.Join(g.Cfg().MustGet(ctx, "app.storagePath", "storage").String(), "run")
}

func batchFile(ctx context.Context, bookKey, what string) string {
	sum := sha1.Sum([]byte(bookKey))
	return filepath.Join(batchDir(ctx), "story-"+what+"-"+hex.EncodeToString(sum[:6]))
}

var batchMu sync.Mutex

func readBatch(ctx context.Context, bookKey, what string) *BatchState {
	b, err := os.ReadFile(batchFile(ctx, bookKey, what) + ".json")
	if err != nil {
		return nil
	}
	var s BatchState
	if json.Unmarshal(b, &s) != nil {
		return nil
	}
	return &s
}

func writeBatch(ctx context.Context, s *BatchState) {
	s.Updated = time.Now().Unix()
	if len(s.Log) > 30 {
		s.Log = s.Log[len(s.Log)-30:]
	}
	b, _ := json.Marshal(s)
	p := batchFile(ctx, s.BookKey, s.What) + ".json"
	_ = os.MkdirAll(filepath.Dir(p), 0o755)
	tmp := p + ".tmp"
	if os.WriteFile(tmp, b, 0o644) == nil {
		_ = os.Rename(tmp, p)
	}
}

// BatchStatus 这本书的一键任务（没做过返回 nil）
func BatchStatus(ctx context.Context, bookKey, what string) *BatchState {
	s := readBatch(ctx, bookKey, what)
	if s == nil {
		return nil
	}
	if !s.Finished {
		if processAlive(s.Pid) {
			s.Running = true
		} else {
			s.Error = "中途停了（后端重启过？）：再点一次接着做，做过的会跳过"
		}
	}
	return s
}

// runningBatch 这本书正在跑的这种一键任务
func runningBatch(ctx context.Context, bookKey, what string) *BatchState {
	s := BatchStatus(ctx, bookKey, what)
	if s == nil || !s.Running {
		return nil
	}
	return s
}

// BatchBusy 这本书在一键生成故事（这时不能单独生成，免得两个进程写同一课）
func BatchBusy(ctx context.Context, bookKey string) bool {
	return runningBatch(ctx, bookKey, "story") != nil
}

// StartBatch 另起一个进程做一键任务（马上返回）。已经在做的不重复开
func StartBatch(ctx context.Context, b *Book, what string) (*BatchState, error) {
	if what != "story" && what != "voice" {
		return nil, errors.New("不认识的任务")
	}
	if what == "voice" && !tts.CosyReady(ctx) {
		return nil, errors.New("这台电脑没开故事课声音合成服务（CosyVoice）：./local.sh cosy-setup 装一次，./local.sh start 会一起启动")
	}
	batchMu.Lock()
	defer batchMu.Unlock()
	key := BookKey(b)
	if s := runningBatch(ctx, key, what); s != nil {
		return s, nil
	}
	exe, err := os.Executable()
	if err != nil {
		return nil, err
	}
	wd, _ := os.Getwd()
	base := batchFile(ctx, key, what)
	_ = os.MkdirAll(filepath.Dir(base), 0o755)
	_ = os.Remove(base + ".stop")
	logf, err := os.OpenFile(base+".log", os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return nil, err
	}
	defer logf.Close()
	fmt.Fprintf(logf, "===== %s 开始 %s =====\n", time.Now().Format("2006-01-02 15:04:05"), what)
	cmd := exec.Command(exe, "story-batch", "-book", strconv.FormatInt(b.Id, 10), "-what", what)
	cmd.Dir = wd
	cmd.Stdout, cmd.Stderr = logf, logf
	detach(cmd)
	s := &BatchState{BookKey: key, BookId: b.Id, What: what, Started: time.Now().Unix(), Log: []string{}}
	writeBatch(ctx, s)
	if err := cmd.Start(); err != nil {
		s.Finished, s.Error = true, "没启动起来："+err.Error()
		writeBatch(ctx, s)
		return nil, err
	}
	s.Pid = cmd.Process.Pid
	writeBatch(ctx, s)
	go func() { _ = cmd.Wait() }() // 收尸（Linux 上不留僵尸进程）
	s.Running = true
	return s, nil
}

// StopBatch 让一键任务停下：生成故事写完手上这一课停，合成声音合成完手上这一句停
func StopBatch(ctx context.Context, bookKey, what string) error {
	if runningBatch(ctx, bookKey, what) == nil {
		return errors.New("现在没有在做")
	}
	return os.WriteFile(batchFile(ctx, bookKey, what)+".stop", []byte("stop"), 0o644)
}

func stopAsked(ctx context.Context, bookKey, what string) bool {
	_, err := os.Stat(batchFile(ctx, bookKey, what) + ".stop")
	return err == nil
}

// BatchOverlay 课程库列表：一键任务正在做的课显示成“正在写”/“正在合成声音”，排在后面的声音显示“排队”
func BatchOverlay(ctx context.Context, bookKey string, list []StoryRow) {
	if s := runningBatch(ctx, bookKey, "story"); s != nil && s.CurKey != "" {
		for i := range list {
			if r := &list[i]; storyKey(r.BookKey, r.UnitTitle, r.LessonTitle) == s.CurKey {
				r.Status, r.Error = "working", ""
			}
		}
	}
	s := BatchStatus(ctx, bookKey, "voice")
	if s != nil && !s.Running && s.Error != "" {
		// 上次没合成完的原因，写在还缺声音的课上
		for i := range list {
			if v := list[i].VoiceStat; v != nil && list[i].Confirmed == 1 && v.Ready < v.Total {
				v.Error = s.Error
			}
		}
	}
	if s != nil && s.Running {
		for i := range list {
			if v := list[i].VoiceStat; v != nil && list[i].Confirmed == 1 && v.Ready < v.Total {
				v.Error = ""
				if list[i].Id == s.CurId {
					v.Working = true
				} else {
					v.Queued = true
				}
			}
		}
	}
}

// StoryTargets 课程库里一本书要有故事的地方：有课的单元每课一个，没有课的单元整个单元一个（和后台课程库显示的一样）
func StoryTargets(t *Tree) []*Scope {
	var out []*Scope
	for _, u := range t.Units {
		n := 0
		for _, l := range t.Lessons {
			if l.UnitId == u.Id {
				if s := t.Scope(u.Id, l.Id); s != nil {
					out = append(out, s)
					n++
				}
			}
		}
		if n == 0 {
			if s := t.Scope(u.Id, 0); s != nil {
				out = append(out, s)
			}
		}
	}
	return out
}

// StoryInputOf 写一课故事要给大模型的东西
func StoryInputOf(b *Book, s *Scope) TalkInput {
	in := TalkInput{Subject: b.Subject, Edition: b.Edition, Grade: b.Grade, Term: b.Term, BookTitle: b.Title, UnitNo: s.Unit.No, UnitTitle: s.Unit.Title, UnitGoal: s.Unit.Goal, Points: s.Points}
	if l := s.Lesson; l != nil {
		in.LessonNo, in.LessonTitle, in.LessonKind, in.Author = l.No, l.Title, l.Kind, l.Author
		if strings.TrimSpace(l.Content) != "" {
			in.Material = l.Content
		}
	}
	return in
}

func scopeName(s *Scope) string {
	if s.Lesson != nil {
		return s.Unit.Title + " · " + s.Lesson.Title
	}
	return s.Unit.Title
}

// RunBatch 命令行模式里真正做事（studybridge story-batch -book <id> -what story|voice）
func RunBatch(ctx context.Context, bookID int64, what string) error {
	t, err := Load(ctx, bookID)
	if err != nil {
		return err
	}
	if t == nil || t.Book == nil {
		return errors.New("教材不存在")
	}
	key := BookKey(t.Book)
	s := readBatch(ctx, key, what)
	if s == nil || s.Finished || s.What != what {
		s = &BatchState{BookKey: key, BookId: bookID, What: what, Started: time.Now().Unix(), Log: []string{}}
	}
	s.Pid = os.Getpid()
	logf := func(format string, a ...any) {
		msg := fmt.Sprintf(format, a...)
		g.Log().Info(ctx, msg)
		s.Log = append(s.Log, time.Now().Format("15:04 ")+msg)
		writeBatch(ctx, s)
	}
	switch what {
	case "story":
		err = batchStories(ctx, t, s, logf)
	case "voice":
		err = batchVoices(ctx, key, s, logf)
	default:
		err = errors.New("不认识的任务：" + what)
	}
	s.Finished, s.Current, s.CurKey, s.CurId = true, "", "", 0
	if err != nil {
		s.Error = err.Error()
	}
	writeBatch(ctx, s)
	_ = os.Remove(batchFile(ctx, key, what) + ".stop")
	return err
}

func batchStories(ctx context.Context, t *Tree, s *BatchState, logf func(string, ...any)) error {
	key := BookKey(t.Book)
	targets := StoryTargets(t)
	scenes, assets := StoryScenes(ctx), StoryAssets(ctx)
	s.Total, s.Done, s.Skipped, s.Failed = len(targets), 0, 0, 0
	writeBatch(ctx, s)
	for _, sc := range targets {
		if stopAsked(ctx, key, s.What) {
			s.Stopped = true
			logf("按要求停下了")
			return nil
		}
		in := StoryInputOf(t.Book, sc)
		row, err := storyRowOf(ctx, key, in.UnitTitle, in.LessonTitle)
		if err != nil {
			return err
		}
		// 写好了的、建议用白板课的不动（要重写的单独点“重新生成”）
		if row != nil && (row.Status == "done" || row.Status == "board") {
			s.Skipped++
			writeBatch(ctx, s)
			continue
		}
		name := scopeName(sc)
		s.Current, s.CurKey = name, storyKey(key, in.UnitTitle, in.LessonTitle)
		writeBatch(ctx, s)
		if _, err := MakeStory(ctx, key, in, scenes, assets, 0, MakeOptions{}); err != nil {
			s.Failed++
			logf("「%s」没开始写：%v", name, err)
			continue
		}
		// MakeStory 在这个进程里另开协程写：等它写完再写下一课（一次只写一课）
		for storyBusy(s.CurKey) {
			time.Sleep(2 * time.Second)
		}
		row, _ = storyRowOf(ctx, key, in.UnitTitle, in.LessonTitle)
		switch {
		case row != nil && row.Status == "done":
			s.Done++
			logf("「%s」写好了：%s", name, row.Title)
		case row != nil && row.Status == "board":
			s.Done++
			logf("「%s」更适合白板课，没写故事", name)
		default:
			s.Failed++
			reason := "没写成"
			if row != nil && row.Error != "" {
				reason = row.Error
			}
			logf("「%s」%s", name, reason)
			// 大模型账号没余额、Key 不对、被限流：后面的课也一样写不成，先停下（充值 / 换模型后再点接着做）
			if accountProblem(reason) {
				return errors.New("大模型用不了（" + clip(reason, 80) + "）：充值或在「AI 模型管理」换个模型后再点一次，接着做")
			}
		}
	}
	return nil
}

func batchVoices(ctx context.Context, key string, s *BatchState, logf func(string, ...any)) error {
	// 一遍一遍做，直到没有要合成的（做的时候又确认了新的课也能带上）
	tried := map[int64]bool{}
	for {
		var rows []StoryRow
		if err := g.Model("course_story").Ctx(ctx).Fields("id, unit_title, lesson_title, title, script").Where("book_key", key).Where("confirmed", 1).Where("status", "done").OrderAsc("id").Scan(&rows); err != nil {
			return err
		}
		var todo []StoryRow
		for _, r := range rows {
			if st := StoryVoiceStatus(ctx, r.Id, r.Script); st.Ready < st.Total && !tried[r.Id] {
				todo = append(todo, r)
			}
		}
		if s.Total == 0 {
			s.Total = len(rows)
			s.Skipped = len(rows) - len(todo)
		} else {
			s.Total = s.Done + s.Failed + s.Skipped + len(todo)
		}
		writeBatch(ctx, s)
		if len(todo) == 0 {
			return nil
		}
		for _, r := range todo {
			if stopAsked(ctx, key, s.What) {
				s.Stopped = true
				logf("按要求停下了")
				return nil
			}
			tried[r.Id] = true
			if !cosyUp(ctx) {
				return errors.New("故事课声音合成服务（CosyVoice）没开着：./local.sh start 以后再点一次")
			}
			name := r.UnitTitle
			if r.LessonTitle != "" {
				name += " · " + r.LessonTitle
			}
			s.CurId = r.Id
			err := synthStory(ctx, r.Id, func(done, total int) bool {
				s.Current = fmt.Sprintf("%s（%d/%d 句）", name, done, total)
				writeBatch(ctx, s)
				return !stopAsked(ctx, key, s.What)
			})
			if err != nil {
				s.Failed++
				logf("「%s」没合成完：%v", name, err)
				continue
			}
			if stopAsked(ctx, key, s.What) {
				s.Stopped = true
				logf("按要求停下了（「%s」合成了一部分，下次接着合成）", name)
				return nil
			}
			s.Done++
			logf("「%s」声音齐了", name)
		}
	}
}

// bookOfKey 按 版本|学科|年级|学期 找平台教材（故事课只认平台教材）
func bookOfKey(ctx context.Context, key string) (*Book, error) {
	var books []*Book
	if err := g.Model("course_book").Ctx(ctx).Where("owner_id", 0).Scan(&books); err != nil {
		return nil, err
	}
	for _, b := range books {
		if BookKey(b) == key {
			return b, nil
		}
	}
	return nil, errors.New("找不到这一课的教材")
}

// accountProblem 大模型账号的问题（余额、Key、限流），不是这一课本身的问题
func accountProblem(reason string) bool {
	r := strings.ToLower(reason)
	for _, k := range []string{"http 401", "http 402", "http 403", "http 429", "insufficient", "credit", "balance", "quota", "余额", "api key"} {
		if strings.Contains(r, k) {
			return true
		}
	}
	return false
}

// cosyUp 合成服务在不在：机器忙时 /health 2 秒内可能答不上来（12-26 语文二上因此整本放弃了 16 课），
// 隔 31 秒（CosyReady 缓存 30 秒）再问，最多问 4 次，都不在才算没开着
func cosyUp(ctx context.Context) bool {
	for i := 0; i < 4; i++ {
		if i > 0 {
			select {
			case <-ctx.Done():
				return false
			case <-time.After(31 * time.Second):
			}
		}
		if tts.CosyReady(ctx) {
			return true
		}
	}
	return false
}
