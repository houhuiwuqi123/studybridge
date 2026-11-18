package controller

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
	"studybridge/internal/service/course"
	"studybridge/internal/service/study"
	"studybridge/internal/service/video"
)

// 视频库：孩子端（看视频、答题，受每天观看时长限制）、管理端（视频、题目、观看记录、观看设置）、内容自动化（B 站订阅源）

const completeRatio = 0.8

func scanVideos(ctx context.Context, m *gdb.Model) ([]*video.Video, error) {
	var list []*video.Video
	if err := m.Ctx(ctx).Scan(&list); err != nil {
		return nil, err
	}
	for _, v := range list {
		if v.Words == nil {
			v.Words = []video.Word{}
		}
		if v.Sentences == nil {
			v.Sentences = []video.Sentence{}
		}
	}
	// 同一合集按集数排，没有合集的放最后
	sort.SliceStable(list, func(i, j int) bool {
		a, b := list[i], list[j]
		if a.Series == b.Series {
			if a.Episode != b.Episode {
				return a.Episode < b.Episode
			}
			return a.Id < b.Id
		}
		if a.Series == "" || b.Series == "" {
			return b.Series == ""
		}
		return a.Series < b.Series
	})
	return list, nil
}

func videoOr404(ctx context.Context, id int64) (*video.Video, error) {
	list, err := scanVideos(ctx, g.Model("video").Where("id", id))
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, resp.Fail("视频不存在")
	}
	return list[0], nil
}

func videoQuestions(ctx context.Context, videoID int64) ([]course.Question, error) {
	return scanQuestions(ctx, g.Model("question").Where("video_id", videoID).Where("task_id", 0))
}

func videoQuestionCounts(ctx context.Context) map[int64]int {
	out := map[int64]int{}
	if rows, err := g.Model("question").Ctx(ctx).Fields("video_id, COUNT(*) n").WhereGT("video_id", 0).Where("task_id", 0).Group("video_id").All(); err == nil {
		for _, x := range rows {
			out[x["video_id"].Int64()] = x["n"].Int()
		}
	}
	return out
}

// saveVideoQuestions 替换视频的题（在错题本里的旧题留着，只是不再挂在视频上：task_id 记成 -1）
func saveVideoQuestions(ctx context.Context, videoID int64, qs []course.Question) (int, error) {
	old, err := g.Model("question").Ctx(ctx).Where("video_id", videoID).Where("task_id", 0).Array("id")
	if err != nil {
		return 0, err
	}
	if len(old) > 0 {
		inWrong, _ := g.Model("wrong_book").Ctx(ctx).WhereIn("question_id", old).Array("question_id")
		keep := map[int64]bool{}
		for _, v := range inWrong {
			keep[v.Int64()] = true
		}
		var del, detach []int64
		for _, v := range old {
			if keep[v.Int64()] {
				detach = append(detach, v.Int64())
			} else {
				del = append(del, v.Int64())
			}
		}
		if len(del) > 0 {
			if _, err := g.Model("question").Ctx(ctx).WhereIn("id", del).Delete(); err != nil {
				return 0, err
			}
		}
		if len(detach) > 0 {
			if _, err := g.Model("question").Ctx(ctx).WhereIn("id", detach).Data(g.Map{"task_id": -1}).Update(); err != nil {
				return 0, err
			}
		}
	}
	valid := study.ValidQuestions(qs, "")
	now := time.Now().Unix()
	for i, x := range valid {
		if _, err := g.Model("question").Ctx(ctx).Data(g.Map{"task_id": 0, "video_id": videoID, "type": x.Type, "stem": x.Stem, "options": jsonStr(x.Options), "answer": jsonStr(x.Answer),
			"explain": x.Explain, "lang": x.Lang, "phonetic": x.Phonetic, "meaning": x.Meaning, "example": x.Example, "emoji": x.Emoji, "sort": i, "created_on": now}).Insert(); err != nil {
			return 0, err
		}
	}
	return len(valid), nil
}

// SaveVideoQuestionsFunc 给自动化用
var SaveVideoQuestionsFunc video.SaveFunc = saveVideoQuestions

type videoSetting struct {
	ChildId      int64    `json:"child_id"`
	DailyMinutes int      `json:"daily_minutes"`
	RestMinutes  int      `json:"rest_minutes"`
	RestSeconds  int      `json:"rest_seconds"`
	Sources      []string `json:"sources"`
}

func videoSettingOf(ctx context.Context, childID int64) *videoSetting {
	var s *videoSetting
	_ = g.Model("video_setting").Ctx(ctx).Where("child_id", childID).Scan(&s)
	if s == nil {
		s = &videoSetting{ChildId: childID, DailyMinutes: 30, RestMinutes: 15, RestSeconds: 20, Sources: []string{"bilibili", "upload"}}
	}
	if s.Sources == nil {
		s.Sources = []string{}
	}
	return s
}

func todayVideoSeconds(ctx context.Context, childID int64) int {
	v, _ := g.Model("video_watch").Ctx(ctx).Where("child_id", childID).Where("date", study.Today()).Sum("seconds")
	return int(v)
}

func watchedEnough(ctx context.Context, childID int64, v *video.Video) bool {
	if v.Duration <= 0 {
		return true
	}
	sum, _ := g.Model("video_watch").Ctx(ctx).Where("child_id", childID).Where("video_id", v.Id).Sum("seconds")
	return sum >= float64(v.Duration)*completeRatio
}

func everCompleted(ctx context.Context, childID, videoID int64) bool {
	n, _ := g.Model("video_watch").Ctx(ctx).Where("child_id", childID).Where("video_id", videoID).Where("completed", 1).Count()
	return n > 0
}

// todayWatch 今天这个视频的观看记录（同一天合并）
func todayWatch(ctx context.Context, childID, videoID int64) (gdb.Record, error) {
	_, err := g.Model("video_watch").Ctx(ctx).Data(g.Map{"child_id": childID, "video_id": videoID, "date": study.Today(), "modified_on": time.Now().Unix()}).InsertIgnore()
	if err != nil {
		return nil, err
	}
	return g.Model("video_watch").Ctx(ctx).Where("child_id", childID).Where("video_id", videoID).Where("date", study.Today()).One()
}

func videoItem(v *video.Video, qn int) g.Map {
	raw, _ := json.Marshal(v)
	m := g.Map{}
	_ = json.Unmarshal(raw, &m)
	m["question_count"] = qn
	return m
}

func contains(xs []string, x string) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}

// ---------------------------------------------------------------- 孩子端

// VideoHall GET video/hall：上架的、来源允许的、适合年级的视频 + 自己的观看情况
func VideoHall(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	st := videoSettingOf(ctx, c.Id)
	list, err := scanVideos(ctx, g.Model("video").Where("status", 1))
	if err != nil {
		return nil, err
	}
	qn := videoQuestionCounts(ctx)
	type agg struct {
		done         bool
		watched, pos int
		best         *int
	}
	ws := map[int64]*agg{}
	if rows, err := g.Model("video_watch").Ctx(ctx).Where("child_id", c.Id).OrderAsc("date").All(); err == nil {
		for _, x := range rows {
			a := ws[x["video_id"].Int64()]
			if a == nil {
				a = &agg{}
				ws[x["video_id"].Int64()] = a
			}
			a.done = a.done || x["completed"].Bool()
			a.watched += x["seconds"].Int()
			if x["position"].Int() > 0 {
				a.pos = x["position"].Int()
			}
			if !x["score"].IsNil() {
				if s := x["score"].Int(); a.best == nil || s > *a.best {
					a.best = &s
				}
			}
		}
	}
	items := []g.Map{}
	done := 0
	for _, v := range list {
		if !contains(st.Sources, v.Source) {
			continue
		}
		m := videoItem(v, qn[v.Id])
		a := ws[v.Id]
		if a == nil {
			a = &agg{}
		}
		m["done"], m["position"], m["watched"], m["best_score"] = a.done, a.pos, a.watched, a.best
		if a.done {
			done++
		}
		items = append(items, m)
	}
	return g.Map{"list": items, "today": g.Map{"seconds": todayVideoSeconds(ctx, c.Id)}, "setting": st, "stats": g.Map{"done": done, "total": len(items)}}, nil
}

func VideoDetail(r *ghttp.Request) (any, error) {
	v, err := videoOr404(r.Context(), r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	if v.Status != 1 && !account.HasPerm(r.Context(), account.Current(r), "video:manage:list") {
		return nil, resp.Fail("视频不存在")
	}
	return v, nil
}

func VideoQuestions(r *ghttp.Request) (any, error) {
	v, err := videoOr404(r.Context(), r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	return videoQuestions(r.Context(), v.Id)
}

// VideoWatch POST video/watch：上报观看；按每天的限制截断，单次最多 1 小时；没有题的视频看够时长即完成
func VideoWatch(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	v, err := videoOr404(ctx, r.Get("video_id").Int64())
	if err != nil {
		return nil, err
	}
	st := videoSettingOf(ctx, c.Id)
	add := max(0, min(r.Get("seconds").Int(), 3600))
	if st.DailyMinutes > 0 {
		add = min(add, max(0, st.DailyMinutes*60-todayVideoSeconds(ctx, c.Id)))
	}
	w, err := todayWatch(ctx, c.Id, v.Id)
	if err != nil {
		return nil, err
	}
	if w["seconds"].Int() == 0 && add > 0 {
		_, _ = g.Model("video").Ctx(ctx).Where("id", v.Id).Data(g.Map{"view_count": gdb.Raw("view_count + 1")}).Update()
	}
	if _, err := g.Model("video_watch").Ctx(ctx).Where("id", w["id"]).Data(g.Map{"seconds": gdb.Raw(fmt.Sprintf("seconds + %d", add)), "position": max(0, r.Get("position").Int()), "modified_on": time.Now().Unix()}).Update(); err != nil {
		return nil, err
	}
	points := 0
	badges := []g.Map{}
	qs, err := videoQuestions(ctx, v.Id)
	if err != nil {
		return nil, err
	}
	if len(qs) == 0 && !w["completed"].Bool() && watchedEnough(ctx, c.Id, v) {
		first := !everCompleted(ctx, c.Id, v.Id)
		data := g.Map{"completed": 1}
		if first {
			points = v.Points
			data["points"] = gdb.Raw(fmt.Sprintf("points + %d", points))
		}
		if _, err := g.Model("video_watch").Ctx(ctx).Where("id", w["id"]).Data(data).Update(); err != nil {
			return nil, err
		}
		if first {
			_ = study.AddPoints(ctx, c.Id, points)
			badges = study.AutoAward(ctx, c.Id)
		}
	}
	return g.Map{"today_seconds": todayVideoSeconds(ctx, c.Id), "points": points, "new_badges": badges}, nil
}

// VideoFinish POST video/finish：看够时长才能答题；后端复核判分，答错的进错题本，第一次完成加积分（三星再 +2）
func VideoFinish(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	v, err := videoOr404(ctx, r.Get("video_id").Int64())
	if err != nil {
		return nil, err
	}
	if !watchedEnough(ctx, c.Id, v) {
		return nil, resp.Fail("先把视频看完再来答题吧")
	}
	qs, err := videoQuestions(ctx, v.Id)
	if err != nil {
		return nil, err
	}
	var answers []course.Answer
	_ = r.Get("answers").Scan(&answers)
	score, correct, ok, got := course.Grade(qs, answers)
	if len(qs) == 0 {
		score = 100
	}
	wrongAdded := 0
	for _, q := range qs {
		if !ok[q.Id] {
			if err := addWrong(ctx, c.Id, q.Id, got[q.Id].Answer); err != nil {
				return nil, err
			}
			wrongAdded++
		}
	}
	stars := course.StarsOf(score)
	first := !everCompleted(ctx, c.Id, v.Id)
	points := 0
	if first {
		points = v.Points
		if stars == 3 {
			points += 2
		}
	}
	w, err := todayWatch(ctx, c.Id, v.Id)
	if err != nil {
		return nil, err
	}
	best := score
	if !w["score"].IsNil() {
		best = max(best, w["score"].Int())
	}
	if _, err := g.Model("video_watch").Ctx(ctx).Where("id", w["id"]).Data(g.Map{"completed": 1, "score": best, "correct": correct, "total": len(qs), "points": gdb.Raw(fmt.Sprintf("points + %d", points)), "modified_on": time.Now().Unix()}).Update(); err != nil {
		return nil, err
	}
	if err := study.AddPoints(ctx, c.Id, points); err != nil {
		return nil, err
	}
	return g.Map{"points": points, "first_time": first, "correct": correct, "total": len(qs), "score": score, "stars": stars, "wrong_added": wrongAdded, "new_badges": study.AutoAward(ctx, c.Id)}, nil
}

// ---------------------------------------------------------------- 管理

// VideoList GET video/list
func VideoList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "video:manage:list"); err != nil {
		return nil, err
	}
	m := g.Model("video").Safe()
	if v := r.Get("keyword").String(); v != "" {
		m = m.Where(m.Builder().WhereLike("title", "%"+v+"%").WhereOrLike("summary", "%"+v+"%").WhereOrLike("series", "%"+v+"%"))
	}
	for _, k := range []string{"subject", "source", "series"} {
		if v := r.Get(k).String(); v != "" {
			m = m.Where(k, v)
		}
	}
	if v := r.Get("status"); v.String() != "" {
		m = m.Where("status", v.Int())
	}
	list, err := scanVideos(ctx, m)
	if err != nil {
		return nil, err
	}
	qn := videoQuestionCounts(ctx)
	items := make([]g.Map, 0, len(list))
	for _, v := range list {
		items = append(items, videoItem(v, qn[v.Id]))
	}
	page, size := pageArgs(r)
	from, to := min((page-1)*size, len(items)), min(page*size, len(items))
	return resp.Page(append([]g.Map{}, items[from:to]...), page, size, len(items)), nil
}

func VideoSeries(r *ghttp.Request) (any, error) {
	arr, err := g.Model("video").Ctx(r.Context()).WhereNot("series", "").Distinct().OrderAsc("series").Array("series")
	out := []string{}
	for _, v := range arr {
		out = append(out, v.String())
	}
	return out, err
}

var videoFields = []string{"title", "cover", "cover_url", "summary", "subject", "source", "bvid", "page", "file_url", "file_name", "file_size", "duration", "series", "episode", "grade_min", "grade_max", "points", "status"}

func videoData(r *ghttp.Request) (g.Map, error) {
	d := pickReq(r, "", videoFields)
	if strings.TrimSpace(g.NewVar(d["title"]).String()) == "" {
		return nil, resp.Fail("请填写标题")
	}
	src := g.NewVar(d["source"]).String()
	if src != "bilibili" && src != "upload" {
		return nil, resp.Fail("请选择视频来源")
	}
	if src == "bilibili" && !strings.HasPrefix(g.NewVar(d["bvid"]).String(), "BV") {
		return nil, resp.Fail("请填写 B 站视频的 BV 号或链接")
	}
	if src == "upload" && g.NewVar(d["file_url"]).String() == "" {
		return nil, resp.Fail("请先上传视频文件")
	}
	for _, k := range []string{"words", "sentences"} {
		if v := r.Get(k); !v.IsNil() {
			d[k] = jsonStr(v.Val())
		}
	}
	return d, nil
}

func VideoAdd(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "video:manage:add"); err != nil {
		return nil, err
	}
	d, err := videoData(r)
	if err != nil {
		return nil, err
	}
	for _, k := range []string{"words", "sentences"} {
		if d[k] == nil {
			d[k] = "[]"
		}
	}
	d["created_by"], d["created_on"] = account.Current(r).User.Id, time.Now().Unix()
	id, err := g.Model("video").Ctx(r.Context()).Data(d).InsertAndGetId()
	return g.Map{"id": id}, err
}

func VideoEdit(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "video:manage:edit"); err != nil {
		return nil, err
	}
	v, err := videoOr404(r.Context(), r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	d, err := videoData(r)
	if err != nil {
		return nil, err
	}
	_, err = g.Model("video").Ctx(r.Context()).Where("id", v.Id).Data(d).Update()
	return nil, err
}

func VideoRemove(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "video:manage:remove"); err != nil {
		return nil, err
	}
	v, err := videoOr404(ctx, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	if _, err := saveVideoQuestions(ctx, v.Id, nil); err != nil {
		return nil, err
	}
	if v.Source == "upload" && strings.Contains(v.FileUrl, "/media/video/") {
		name := filepath.Base(v.FileUrl)
		_ = os.Remove(filepath.Join(storageDir(), "media", "video", name))
	}
	_, err = g.Model("video").Ctx(ctx).Where("id", v.Id).Delete()
	return nil, err
}

// VideoUpload POST video/upload：存到 storage/media/video，随机文件名，<video> 直接播放
func VideoUpload(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "video:manage:add"); err != nil {
		return nil, err
	}
	up := r.GetUploadFile("file")
	if up == nil {
		return nil, resp.Fail("请选择视频文件")
	}
	ext := strings.ToLower(filepath.Ext(up.Filename))
	if ext != ".mp4" && ext != ".webm" && ext != ".ogg" && ext != ".ogv" {
		return nil, resp.Fail("只能上传 mp4 / webm / ogg 视频")
	}
	if up.Size > 500<<20 {
		return nil, resp.Fail("视频不能超过 500 MB")
	}
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	origName := up.Filename
	up.Filename = hex.EncodeToString(b) + ext
	dir := filepath.Join(storageDir(), "media", "video")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	if _, err := up.Save(dir); err != nil {
		return nil, err
	}
	scheme := "http"
	if r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https" {
		scheme = "https"
	}
	return g.Map{"url": fmt.Sprintf("%s://%s/media/video/%s", scheme, r.Host, up.Filename), "name": origName, "size": up.Size}, nil
}

func VideoQuestionsSave(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "video:manage:edit"); err != nil {
		return nil, err
	}
	v, err := videoOr404(r.Context(), r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	var qs []course.Question
	_ = r.Get("questions").Scan(&qs)
	n, err := saveVideoQuestions(r.Context(), v.Id, qs)
	return g.Map{"saved": n}, err
}

// VideoQuestionsGenerate POST video/questions/generate：按视频内容出题（只返回预览）
func VideoQuestionsGenerate(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "video:manage:edit"); err != nil {
		return nil, err
	}
	v, err := videoOr404(r.Context(), r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	qs, source, err := video.GenQuestions(r.Context(), v, r.Get("types").Strings(), r.Get("count", 4).Int())
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	return g.Map{"questions": qs, "source": source}, nil
}

// VideoWatches GET video/watches：观看记录
func VideoWatches(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	ids, all, err := visibleChildIDs(r)
	if err != nil {
		return nil, err
	}
	m := g.Model("video_watch w").Ctx(ctx).Safe().LeftJoin("video v", "v.id = w.video_id").LeftJoin("family_child c", "c.id = w.child_id")
	if !all {
		m = m.WhereIn("w.child_id", append(ids, 0))
	}
	if v := r.Get("child_id").Int64(); v > 0 {
		m = m.Where("w.child_id", v)
	}
	page, size := pageArgs(r)
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	rows, err := m.Fields("w.*, COALESCE(v.title, '(已删除)') video_title, COALESCE(v.subject, '') subject, IF(c.nickname <> '', c.nickname, c.name) child_name").
		OrderDesc("w.modified_on").Page(page, size).All()
	if err != nil {
		return nil, err
	}
	list := rows.List()
	for _, x := range list {
		x["completed"] = g.NewVar(x["completed"]).Bool()
	}
	return resp.Page(list, page, size, total), nil
}

func VideoSettingGet(r *ghttp.Request) (any, error) {
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	return videoSettingOf(r.Context(), c.Id), nil
}

// VideoSettingSave POST video/setting/save：家长设置每天能看多久、多久提醒休息、允许哪些来源
func VideoSettingSave(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "video:setting:edit"); err != nil {
		return nil, err
	}
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	var srcs []string
	for _, s := range r.Get("sources").Strings() {
		if s == "bilibili" || s == "upload" {
			srcs = append(srcs, s)
		}
	}
	if len(srcs) == 0 {
		return nil, resp.Fail("至少允许一种视频来源")
	}
	_, err = g.Model("video_setting").Ctx(r.Context()).Data(g.Map{"child_id": c.Id, "daily_minutes": max(0, min(r.Get("daily_minutes").Int(), 600)), "rest_minutes": max(0, min(r.Get("rest_minutes").Int(), 120)),
		"rest_seconds": max(5, min(r.Get("rest_seconds", 20).Int(), 600)), "sources": jsonStr(srcs)}).Save()
	return nil, err
}

// ---------------------------------------------------------------- 内容自动化：视频

func VideoAuto(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "video:manage:list"); err != nil {
		return nil, err
	}
	sources, err := g.Model("video_source").Ctx(ctx).OrderAsc("id").All()
	if err != nil {
		return nil, err
	}
	srcList := sources.List()
	for _, s := range srcList {
		s["enabled"] = g.NewVar(s["enabled"]).Bool()
		delete(s, "created_on")
	}
	runs, err := g.Model("auto_run").Ctx(ctx).Fields("id, at, by, added, note").Where("kind", "video").OrderDesc("id").Limit(20).All()
	if err != nil {
		return nil, err
	}
	all, err := g.Model("video").Ctx(ctx).Array("id")
	if err != nil {
		return nil, err
	}
	qn := videoQuestionCounts(ctx)
	noQ := 0
	for _, id := range all {
		if qn[id.Int64()] == 0 {
			noQ++
		}
	}
	pending, err := g.Model("video").Ctx(ctx).Where("status", 0).Count()
	if err != nil {
		return nil, err
	}
	return g.Map{"setting": video.LoadSetting(ctx), "sources": srcList, "runs": runs.List(), "no_questions": noQ, "pending": pending, "next_at": nextMorning()}, nil
}

func nextMorning() int64 {
	t := time.Now().AddDate(0, 0, 1)
	return time.Date(t.Year(), t.Month(), t.Day(), 6, 0, 0, 0, time.Local).Unix()
}

func VideoAutoSave(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "video:manage:edit"); err != nil {
		return nil, err
	}
	st := video.LoadSetting(ctx)
	raw, _ := json.Marshal(r.GetMap())
	_ = json.Unmarshal(raw, &st)
	if st.Publish != "auto" {
		st.Publish = "review"
	}
	_, err := g.Model("auto_setting").Ctx(ctx).Data(g.Map{"kind": "video", "setting": jsonStr(st), "modified_on": time.Now().Unix()}).Save()
	return nil, err
}

// VideoSourceSave POST video/source/save：订阅 B 站合集 / 系列 / 收藏夹
func VideoSourceSave(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "video:manage:edit"); err != nil {
		return nil, err
	}
	url := strings.TrimSpace(r.Get("url").String())
	if !strings.Contains(url, "bilibili.com") && !strings.Contains(url, "b23.tv") {
		return nil, resp.Fail("请粘贴 B 站合集、系列或收藏夹的链接")
	}
	if strings.Contains(url, "b23.tv") {
		return nil, resp.Fail("短链接读不出来：请在浏览器里打开后，复制地址栏里的完整链接")
	}
	kind, err := video.ParseSource(url)
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	name := clipStr(strings.TrimSpace(r.Get("name").String()), 60)
	if name == "" {
		// 没起名字：用合集 / 收藏夹自己的名字
		if _, title, err := video.FetchArcs(ctx, kind, 1); err == nil && title != "" {
			name = clipStr(title, 60)
		} else {
			name = "B 站订阅"
		}
	}
	data := g.Map{"url": clipStr(url, 500), "name": name, "subject": r.Get("subject", "english").String(), "grade_min": max(1, r.Get("grade_min", 1).Int()), "grade_max": min(9, r.Get("grade_max", 6).Int()),
		"enabled": r.Get("enabled", true).Bool()}
	if id := r.Get("id").Int64(); id > 0 {
		_, err := g.Model("video_source").Ctx(ctx).Where("id", id).Data(data).Update()
		return g.Map{"id": id}, err
	}
	data["created_on"] = time.Now().Unix()
	id, err := g.Model("video_source").Ctx(ctx).Data(data).InsertAndGetId()
	return g.Map{"id": id}, err
}

func VideoSourceRemove(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "video:manage:edit"); err != nil {
		return nil, err
	}
	_, err := g.Model("video_source").Ctx(r.Context()).Where("id", r.Get("id").Int64()).Delete()
	return nil, err
}

// VideoAutoRun POST video/auto/run：立即检查订阅源
func VideoAutoRun(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "video:manage:add"); err != nil {
		return nil, err
	}
	ids, run, err := video.AutoRun(ctx, "manual", r.Get("source_id").Int64(), saveVideoQuestions)
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	list, err := scanVideos(ctx, g.Model("video").WhereIn("id", append(ids, 0)))
	if err != nil {
		return nil, err
	}
	qn := videoQuestionCounts(ctx)
	added := []g.Map{}
	for _, v := range list {
		added = append(added, videoItem(v, qn[v.Id]))
	}
	return g.Map{"added": added, "run": run}, nil
}

// VideoQuestionsFill POST video/questions/fill：给所有还没有题的视频出题
func VideoQuestionsFill(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "video:manage:edit"); err != nil {
		return nil, err
	}
	list, err := scanVideos(ctx, g.Model("video"))
	if err != nil {
		return nil, err
	}
	qn := videoQuestionCounts(ctx)
	count := 0
	for _, v := range list {
		if qn[v.Id] > 0 || (len(v.Words) == 0 && len(v.Sentences) == 0) {
			continue
		}
		types := []string{"choice", "read"}
		if len(v.Words) > 0 {
			types = []string{"listen", "match", "order"}
		}
		qs, _, err := video.GenQuestions(ctx, v, types, 3)
		if err != nil {
			continue
		}
		if n, err := saveVideoQuestions(ctx, v.Id, qs); err == nil && n > 0 {
			count++
		}
	}
	return g.Map{"count": count}, nil
}

func VideoPublish(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "video:manage:edit"); err != nil {
		return nil, err
	}
	ids := r.Get("ids").Int64s()
	if len(ids) == 0 {
		return g.Map{"count": 0}, nil
	}
	n, err := g.Model("video").Ctx(r.Context()).WhereIn("id", ids).Where("status", 0).Data(g.Map{"status": 1}).UpdateAndGetAffected()
	return g.Map{"count": n}, err
}
