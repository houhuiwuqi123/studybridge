// Package study 学习主流程的公共规则：日期、连续打卡、勋章进度与自动颁发、任务输出。
// 规则同前端 src/mock/index.ts（streakOf / badgeProgress / autoAward / taskOut / subjectStats）
package study

import (
	"context"
	"sort"
	"sync"
	"time"

	"github.com/gogf/gf/v2/frame/g"
)

const DateFmt = "2006-01-02"

func Today() string { return time.Now().Format(DateFmt) }

func AddDays(day string, n int) string {
	t, err := time.ParseInLocation(DateFmt, day, time.Local)
	if err != nil {
		return day
	}
	return t.AddDate(0, 0, n).Format(DateFmt)
}

// WeekStart 所在周的周一（空字符串表示今天所在的周）
func WeekStart(day string) string {
	if day == "" {
		day = Today()
	}
	t, err := time.ParseInLocation(DateFmt, day, time.Local)
	if err != nil {
		return day
	}
	wd := int(t.Weekday())
	if wd == 0 {
		wd = 7
	}
	return t.AddDate(0, 0, 1-wd).Format(DateFmt)
}

// DateOf Unix 秒 → 日期
func DateOf(ts int64) string { return time.Unix(ts, 0).Format(DateFmt) }

func ValidDate(day string) bool {
	_, err := time.ParseInLocation(DateFmt, day, time.Local)
	return err == nil
}

// ---------------------------------------------------------------- 表是否存在（故事、视频的表在后面的批次建：没建之前相关的勋章进度算 0）

var tables sync.Map // name → bool

func HasTable(ctx context.Context, name string) bool {
	if v, ok := tables.Load(name); ok && v.(bool) {
		return true
	}
	n, err := g.DB().GetCount(ctx, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?", name)
	ok := err == nil && n > 0
	if ok {
		tables.Store(name, true)
	}
	return ok
}

// ---------------------------------------------------------------- 连续打卡

// Streak 连续打卡天数：今天没打卡就从昨天往前数
func Streak(ctx context.Context, childID int64) int {
	arr, err := g.Model("checkin").Ctx(ctx).Where("child_id", childID).WhereGTE("date", AddDays(Today(), -400)).Distinct().Array("date")
	if err != nil {
		return 0
	}
	dates := map[string]bool{}
	for _, v := range arr {
		dates[v.String()] = true
	}
	day := Today()
	if !dates[day] {
		day = AddDays(day, -1)
	}
	n := 0
	for dates[day] {
		n++
		day = AddDays(day, -1)
	}
	return n
}

// AddPoints 给孩子加积分（可以是负数）
func AddPoints(ctx context.Context, childID int64, n int) error {
	if n == 0 {
		return nil
	}
	_, err := g.DB().Exec(ctx, "UPDATE family_child SET points = GREATEST(0, points + ?) WHERE id = ?", n, childID)
	return err
}

// RefreshStreak 打卡后更新连续天数和最长纪录，返回当前连续天数
func RefreshStreak(ctx context.Context, childID int64) int {
	s := Streak(ctx, childID)
	_, _ = g.DB().Exec(ctx, "UPDATE family_child SET streak = ?, max_streak = GREATEST(max_streak, ?) WHERE id = ?", s, s, childID)
	return s
}

// ---------------------------------------------------------------- 勋章

type Badge struct {
	Id          int64  `json:"id"`
	Name        string `json:"name"`
	Icon        string `json:"icon"`
	Description string `json:"description"`
	Rule        string `json:"rule"`
	Subject     string `json:"subject"`
	Threshold   int    `json:"threshold"`
	Points      int    `json:"points"`
	Level       int    `json:"level"`
	Status      int    `json:"status"`
	CreatedOn   int64  `json:"created_on"`
}

func count(ctx context.Context, sql string, args ...any) int {
	n, err := g.DB().GetCount(ctx, sql, args...)
	if err != nil {
		return 0
	}
	return n
}

// BadgeProgress 某个勋章的进度（和 threshold 比）
func BadgeProgress(ctx context.Context, childID int64, b *Badge) int {
	switch b.Rule {
	case "streak":
		v, _ := g.Model("family_child").Ctx(ctx).Where("id", childID).Value("max_streak")
		return max(Streak(ctx, childID), v.Int())
	case "tasks":
		return count(ctx, "SELECT COUNT(*) FROM task WHERE child_id = ? AND status = 2", childID)
	case "subject":
		return count(ctx, "SELECT COUNT(*) FROM task WHERE child_id = ? AND status = 2 AND subject = ?", childID, b.Subject)
	case "side":
		return count(ctx, "SELECT COUNT(*) FROM task WHERE child_id = ? AND status = 2 AND track = 'side'", childID)
	case "points":
		v, _ := g.Model("family_child").Ctx(ctx).Where("id", childID).Value("points")
		return v.Int()
	case "perfect":
		return count(ctx, "SELECT COUNT(*) FROM checkin WHERE child_id = ? AND total > 0 AND correct = total", childID)
	case "mastered":
		return count(ctx, "SELECT COUNT(*) FROM wrong_book WHERE child_id = ? AND status = 1", childID)
	case "story":
		if HasTable(ctx, "story_read") {
			return count(ctx, "SELECT COUNT(DISTINCT story_id) FROM story_read WHERE child_id = ?", childID)
		}
	case "creature":
		if HasTable(ctx, "story_read") && HasTable(ctx, "story") {
			return count(ctx, "SELECT COUNT(DISTINCT s.id) FROM story s JOIN story_read r ON r.story_id = s.id WHERE r.child_id = ? AND s.creature <> ''", childID)
		}
	case "era":
		if HasTable(ctx, "story_read") && HasTable(ctx, "story") {
			return count(ctx, "SELECT COUNT(DISTINCT s.era) FROM story s JOIN story_read r ON r.story_id = s.id WHERE r.child_id = ?", childID)
		}
	case "video":
		if HasTable(ctx, "video_watch") {
			return count(ctx, "SELECT COUNT(DISTINCT video_id) FROM video_watch WHERE child_id = ? AND completed = 1", childID)
		}
	}
	return 0
}

// ChildBadgeOut 孩子获得的一枚勋章（带勋章信息）
func ChildBadgeOut(ctx context.Context, row g.Map) g.Map {
	var b *Badge
	_ = g.Model("badge").Ctx(ctx).Where("id", row["badge_id"]).Scan(&b)
	name, _ := g.Model("family_child").Ctx(ctx).Where("id", row["child_id"]).Fields("IF(nickname <> '', nickname, name)").Value()
	out := g.Map{"id": row["id"], "badge_id": row["badge_id"], "child_id": row["child_id"], "reason": row["reason"], "awarded_on": row["awarded_on"], "child_name": name.String()}
	if b != nil {
		out["name"], out["icon"], out["level"], out["description"] = b.Name, b.Icon, b.Level, b.Description
	}
	return out
}

// AutoAward 按规则自动颁发勋章（打卡、复习错题之后调用），返回新得到的
func AutoAward(ctx context.Context, childID int64) []g.Map {
	got := []g.Map{}
	var list []*Badge
	if err := g.Model("badge").Ctx(ctx).Where("status", 1).WhereNot("rule", "manual").OrderAsc("id").Scan(&list); err != nil {
		return got
	}
	earned := map[int64]bool{}
	arr, _ := g.Model("child_badge").Ctx(ctx).Where("child_id", childID).Array("badge_id")
	for _, v := range arr {
		earned[v.Int64()] = true
	}
	for _, b := range list {
		if earned[b.Id] || BadgeProgress(ctx, childID, b) < b.Threshold {
			continue
		}
		now := time.Now().Unix()
		id, err := g.Model("child_badge").Ctx(ctx).Data(g.Map{"badge_id": b.Id, "child_id": childID, "reason": "", "awarded_on": now}).InsertAndGetId()
		if err != nil {
			continue // 并发时另一个请求已经发了
		}
		_ = AddPoints(ctx, childID, b.Points)
		got = append(got, ChildBadgeOut(ctx, g.Map{"id": id, "badge_id": b.Id, "child_id": childID, "reason": "", "awarded_on": now}))
	}
	return got
}

// ---------------------------------------------------------------- 任务

type Task struct {
	Id        int64  `json:"id"`
	ChildId   int64  `json:"child_id"`
	Track     string `json:"track"`
	Subject   string `json:"subject"`
	Title     string `json:"title"`
	Content   string `json:"content"`
	Minutes   int    `json:"minutes"`
	Weight    int    `json:"weight"`
	Points    int    `json:"points"`
	WeekStart string `json:"week_start"`
	PlanDate  string `json:"plan_date"`
	Source    string `json:"source"`
	PointId   int64  `json:"point_id"`
	Status    int    `json:"status"`
	Sort      int    `json:"sort"`
	DoneOn    int64  `json:"done_on"`
	CreatedOn int64  `json:"created_on"`
}

// TaskOut 任务列表的一项：加上孩子名字、题数、练习得分、课本知识点的类型和单元
func TaskOut(ctx context.Context, tasks []*Task) []g.Map {
	out := make([]g.Map, 0, len(tasks))
	if len(tasks) == 0 {
		return out
	}
	var ids, childIDs, pointIDs []int64
	for _, t := range tasks {
		ids = append(ids, t.Id)
		childIDs = append(childIDs, t.ChildId)
		if t.PointId > 0 {
			pointIDs = append(pointIDs, t.PointId)
		}
	}
	names := map[int64]string{}
	if rows, err := g.Model("family_child").Ctx(ctx).Fields("id, IF(nickname <> '', nickname, name) n").WhereIn("id", childIDs).All(); err == nil {
		for _, r := range rows {
			names[r["id"].Int64()] = r["n"].String()
		}
	}
	qn := map[int64]int{}
	if rows, err := g.Model("question").Ctx(ctx).Fields("task_id, COUNT(*) n").WhereIn("task_id", ids).Group("task_id").All(); err == nil {
		for _, r := range rows {
			qn[r["task_id"].Int64()] = r["n"].Int()
		}
	}
	score := map[int64]any{}
	if rows, err := g.Model("checkin").Ctx(ctx).Fields("task_id, score").WhereIn("task_id", ids).OrderAsc("id").All(); err == nil {
		for _, r := range rows {
			if r["score"].IsNil() {
				score[r["task_id"].Int64()] = nil
			} else {
				score[r["task_id"].Int64()] = r["score"].Int()
			}
		}
	}
	points := map[int64]g.Map{}
	if len(pointIDs) > 0 {
		if rows, err := g.Model("course_point").Ctx(ctx).Fields("id, kind, unit_id").WhereIn("id", pointIDs).All(); err == nil {
			for _, r := range rows {
				points[r["id"].Int64()] = g.Map{"point_kind": r["kind"].String(), "unit_id": r["unit_id"].Int64()}
			}
		}
	}
	for _, t := range tasks {
		m := g.Map{"id": t.Id, "child_id": t.ChildId, "track": t.Track, "subject": t.Subject, "title": t.Title, "content": t.Content, "minutes": t.Minutes,
			"weight": t.Weight, "points": t.Points, "week_start": t.WeekStart, "plan_date": t.PlanDate, "source": t.Source, "status": t.Status, "sort": t.Sort,
			"done_on": t.DoneOn, "created_on": t.CreatedOn, "child_name": names[t.ChildId], "question_count": qn[t.Id], "score": score[t.Id]}
		if t.PointId > 0 {
			m["point_id"] = t.PointId
			for k, v := range points[t.PointId] {
				m[k] = v
			}
		}
		out = append(out, m)
	}
	return out
}

// SubjectStats 一段时间里每条线每科的完成情况：主线在前
func SubjectStats(ctx context.Context, childID int64, from, to string) []g.Map {
	rows, err := g.Model("task").Ctx(ctx).Fields("track, subject, COUNT(*) total, SUM(status = 2) done").Where("child_id", childID).WhereBetween("plan_date", from, to).Group("track, subject").OrderAsc("MIN(id)").All()
	out := []g.Map{}
	if err != nil {
		return out
	}
	for _, r := range rows {
		out = append(out, g.Map{"subject": r["subject"].String(), "track": r["track"].String(), "done": r["done"].Int(), "total": r["total"].Int()})
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i]["track"] == "main" && out[j]["track"] != "main" })
	return out
}

// Accuracy 练习正确率（只算有练习的打卡），没有练习为 nil
func Accuracy(ctx context.Context, childID int64, from, to string) any {
	r, err := g.Model("checkin").Ctx(ctx).Fields("SUM(correct) c, SUM(total) t").Where("child_id", childID).WhereBetween("date", from, to).WhereGT("total", 0).One()
	if err != nil || r.IsEmpty() || r["t"].Int() == 0 {
		return nil
	}
	return int(float64(r["c"].Int())/float64(r["t"].Int())*100 + 0.5)
}
