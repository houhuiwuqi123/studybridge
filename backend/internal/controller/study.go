package controller

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand"
	"sort"
	"strings"
	"time"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
	"studybridge/internal/service/course"
	"studybridge/internal/service/llm"
	"studybridge/internal/service/study"
)

// 学习主流程：任务、支线（盲盒 / 愿望）、打卡与进度、练习、错题本、勋章、亲子反馈。规则同前端 src/mock/index.ts

// ---------------------------------------------------------------- 公共

func pageArgs(r *ghttp.Request) (int, int) {
	p, s := r.Get("page").Int(), r.Get("page_size").Int()
	if p < 1 {
		p = 1
	}
	if s < 1 || s > 200 {
		s = 20
	}
	return p, s
}

// needPerm 写操作要有对应的权限（超级管理员都有）
func needPerm(r *ghttp.Request, perm string) error {
	s := account.Current(r)
	if s == nil {
		return resp.Expired("请先登录")
	}
	if !account.HasPerm(r.Context(), s, perm) {
		return resp.Fail("没有权限进行这个操作")
	}
	return nil
}

func visibleChildIDs(r *ghttp.Request) ([]int64, bool, error) {
	return account.VisibleChildIDs(r.Context(), account.Current(r))
}

// taskOr404 取任务，并检查当前账号能不能看这个孩子
func taskOr404(r *ghttp.Request, id int64) (*study.Task, *account.Child, error) {
	var t *study.Task
	if err := g.Model("task").Ctx(r.Context()).Where("id", id).Scan(&t); err != nil {
		return nil, nil, err
	}
	if t == nil {
		return nil, nil, resp.Fail("任务不存在")
	}
	c, err := account.ChildOr404(r, t.ChildId)
	if err != nil {
		return nil, nil, err
	}
	return t, c, nil
}

func idsOf(r *ghttp.Request) []int64 {
	if ids := r.Get("ids").Int64s(); len(ids) > 0 {
		return ids
	}
	if id := r.Get("id").Int64(); id > 0 {
		return []int64{id}
	}
	return nil
}

func scanQuestions(ctx context.Context, m *gdb.Model) ([]course.Question, error) {
	var list []course.Question
	if err := m.Ctx(ctx).OrderAsc("sort").OrderAsc("id").Scan(&list); err != nil {
		return nil, err
	}
	for i := range list {
		if list[i].Options == nil {
			list[i].Options = []string{}
		}
		if list[i].Answer == nil {
			list[i].Answer = []string{}
		}
	}
	if list == nil {
		list = []course.Question{}
	}
	return list, nil
}

func taskQuestions(ctx context.Context, taskID int64) ([]course.Question, error) {
	return scanQuestions(ctx, g.Model("question").Where("task_id", taskID))
}

// saveTaskQuestions 替换一个任务的题目（旧题如果在错题本里，留着不删，只是不再挂在任务上）
func saveTaskQuestions(ctx context.Context, tx gdb.TX, taskID int64, qs []course.Question) (int, error) {
	m := func(t string) *gdb.Model {
		if tx != nil {
			return tx.Model(t).Ctx(ctx)
		}
		return g.Model(t).Ctx(ctx)
	}
	old, err := m("question").Where("task_id", taskID).Array("id")
	if err != nil {
		return 0, err
	}
	if len(old) > 0 {
		inWrong, err := m("wrong_book").WhereIn("question_id", old).Array("question_id")
		if err != nil {
			return 0, err
		}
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
			if _, err := m("question").WhereIn("id", del).Delete(); err != nil {
				return 0, err
			}
		}
		if len(detach) > 0 {
			// 错题本还要用：记成“任务已删除的题”（task_id 改成负数，错题本里还能找回任务名）
			if _, err := m("question").WhereIn("id", detach).Data(g.Map{"task_id": gdb.Raw("-task_id")}).Update(); err != nil {
				return 0, err
			}
		}
	}
	saved, err := insertQuestions(ctx, tx, study.ValidQuestions(qs, ""), taskID, 0)
	return len(saved), err
}

// ---------------------------------------------------------------- 任务

// TaskList GET task/list
func TaskList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	ids, all, err := visibleChildIDs(r)
	if err != nil {
		return nil, err
	}
	m := g.Model("task").Ctx(ctx).Where("track", r.Get("track", "main").String())
	if !all {
		if len(ids) == 0 {
			return resp.Page([]g.Map{}, 1, 20, 0), nil
		}
		m = m.WhereIn("child_id", ids)
	}
	if v := r.Get("child_id").Int64(); v > 0 {
		m = m.Where("child_id", v)
	}
	if v := r.Get("week_start").String(); v != "" {
		m = m.Where("week_start", v)
	}
	if v := r.Get("subject").String(); v != "" {
		m = m.Where("subject", v)
	}
	if v := r.Get("status"); v.String() != "" {
		m = m.Where("status", v.Int())
	}
	if v := r.Get("keyword").String(); v != "" {
		m = m.WhereLike("title", "%"+v+"%")
	}
	page, size := pageArgs(r)
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	var list []*study.Task
	if err := m.OrderDesc("plan_date").OrderAsc("sort").OrderAsc("id").Page(page, size).Scan(&list); err != nil {
		return nil, err
	}
	return resp.Page(study.TaskOut(ctx, list), page, size, total), nil
}

var taskFields = []string{"track", "subject", "title", "content", "minutes", "weight", "points", "plan_date"}

func taskData(r *ghttp.Request) (g.Map, error) {
	d := pickReq(r, "", taskFields)
	if t := strings.TrimSpace(g.NewVar(d["title"]).String()); t == "" {
		return nil, resp.Fail("请填写任务标题")
	}
	day := g.NewVar(d["plan_date"]).String()
	if !study.ValidDate(day) {
		return nil, resp.Fail("请选择日期")
	}
	d["week_start"] = study.WeekStart(day)
	if v, ok := d["track"]; ok && v != "main" && v != "side" {
		d["track"] = "main"
	}
	return d, nil
}

func trackPerm(r *ghttp.Request, track, action string) error {
	if track == "side" {
		return needPerm(r, "task:side:"+action)
	}
	return needPerm(r, "task:main:"+action)
}

// TaskAdd POST task/add
func TaskAdd(r *ghttp.Request) (any, error) {
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	if err := trackPerm(r, r.Get("track", "main").String(), "add"); err != nil {
		return nil, err
	}
	d, err := taskData(r)
	if err != nil {
		return nil, err
	}
	d["child_id"], d["source"], d["status"], d["sort"], d["created_on"] = c.Id, "manual", 0, 0, time.Now().Unix()
	if d["track"] == nil {
		d["track"] = "main"
	}
	id, err := g.Model("task").Ctx(r.Context()).Data(d).InsertAndGetId()
	return g.Map{"id": id}, err
}

// TaskEdit POST task/edit
func TaskEdit(r *ghttp.Request) (any, error) {
	t, _, err := taskOr404(r, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	if err := trackPerm(r, t.Track, "edit"); err != nil {
		return nil, err
	}
	d, err := taskData(r)
	if err != nil {
		return nil, err
	}
	d["modified_on"] = time.Now().Unix()
	_, err = g.Model("task").Ctx(r.Context()).Where("id", t.Id).Data(d).Update()
	return nil, err
}

// TaskRemove POST task/remove
func TaskRemove(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	for _, id := range idsOf(r) {
		t, _, err := taskOr404(r, id)
		if err != nil {
			return nil, err
		}
		if err := trackPerm(r, t.Track, "remove"); err != nil {
			return nil, err
		}
		if _, err := saveTaskQuestions(ctx, nil, t.Id, nil); err != nil {
			return nil, err
		}
		if _, err := g.Model("task").Ctx(ctx).Where("id", t.Id).Delete(); err != nil {
			return nil, err
		}
	}
	return nil, nil
}

// TaskStatus POST task/status：开始 / 跳过 / 恢复（完成要走打卡）
func TaskStatus(r *ghttp.Request) (any, error) {
	t, _, err := taskOr404(r, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	st := r.Get("status").Int()
	if st < 0 || st > 3 {
		return nil, resp.Fail("状态不对")
	}
	if st == 2 && t.Status != 2 {
		return nil, resp.Fail("完成任务请打卡")
	}
	_, err = g.Model("task").Ctx(r.Context()).Where("id", t.Id).Data(g.Map{"status": st, "modified_on": time.Now().Unix()}).Update()
	return nil, err
}

// TaskSplit POST task/split：AI 把大纲拆成一周的小任务（没配置模型时按规则拆）
func TaskSplit(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "task:main:split"); err != nil {
		return nil, err
	}
	outline := strings.TrimSpace(r.Get("outline").String())
	if outline == "" {
		return nil, resp.Fail("请先填写大纲")
	}
	week := study.WeekStart(r.Get("week_start").String())
	lo, hi := max(5, r.Get("minutes_min", 10).Int()), max(5, r.Get("minutes_max", 15).Int())
	withQ := r.Get("gen_questions").Bool()
	items, err := study.SplitAI(r.Context(), r.Get("subject").String(), outline, week, lo, hi, withQ)
	source := "ai"
	if err != nil {
		if !errors.Is(err, llm.ErrNoProvider) {
			g.Log().Info(r.Context(), "大纲拆解改用规则：", err)
		}
		items, source = study.SplitRules(outline, week, lo, hi), "rules"
	}
	if items == nil {
		items = []study.SplitItem{}
	}
	return g.Map{"items": items, "source": source}, nil
}

// TaskBatchAdd POST task/batchAdd：把拆好的任务（带题目）排给一个或几个孩子
func TaskBatchAdd(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	track := r.Get("track", "main").String()
	if err := trackPerm(r, track, "add"); err != nil {
		return nil, err
	}
	var items []study.SplitItem
	if err := r.Get("items").Scan(&items); err != nil {
		return nil, resp.Fail("参数不对")
	}
	childIDs := r.Get("child_ids").Int64s()
	for _, cid := range childIDs {
		if _, err := account.ChildOr404(r, cid); err != nil {
			return nil, err
		}
	}
	week := study.WeekStart(r.Get("week_start").String())
	subject := r.Get("subject").String()
	added := 0
	err := g.DB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		for _, cid := range childIDs {
			for i, it := range items {
				day := it.PlanDate
				if !study.ValidDate(day) {
					day = week
				}
				id, err := tx.Model("task").Ctx(ctx).Data(g.Map{"child_id": cid, "track": track, "subject": subject, "title": clipStr(it.Title, 100), "content": clipStr(it.Content, 1000),
					"minutes": max(1, it.Minutes), "weight": min(max(it.Weight, 1), 5), "points": 5, "week_start": study.WeekStart(day), "plan_date": day,
					"source": "outline", "status": 0, "sort": i, "created_on": time.Now().Unix()}).InsertAndGetId()
				if err != nil {
					return err
				}
				if len(it.Questions) > 0 {
					if _, err := saveTaskQuestions(ctx, tx, id, it.Questions); err != nil {
						return err
					}
				}
				added++
			}
		}
		return nil
	})
	return g.Map{"added": added}, err
}

// TaskToday GET task/today
func TaskToday(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	var list []*study.Task
	if err := g.Model("task").Ctx(ctx).Where("child_id", c.Id).Where("plan_date", study.Today()).OrderAsc("sort").OrderAsc("id").Scan(&list); err != nil {
		return nil, err
	}
	main, side := []g.Map{}, []g.Map{}
	for _, t := range study.TaskOut(ctx, list) {
		if t["track"] == "side" {
			side = append(side, t)
		} else {
			main = append(main, t)
		}
	}
	return g.Map{"date": study.Today(), "main": main, "side": side}, nil
}

// ---------------------------------------------------------------- 支线：兴趣盲盒 / 愿望清单

var boxFields = []string{"category", "title", "content", "minutes", "difficulty", "points", "grade_min", "grade_max", "status"}

// SideBoxList GET side/box/list
func SideBoxList(r *ghttp.Request) (any, error) {
	m := g.Model("side_box").Ctx(r.Context())
	if v := r.Get("keyword").String(); v != "" {
		m = m.WhereLike("title", "%"+v+"%")
	}
	if v := r.Get("category").String(); v != "" {
		m = m.Where("category", v)
	}
	page, size := pageArgs(r)
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	list, err := m.OrderAsc("id").Page(page, size).All()
	if err != nil {
		return nil, err
	}
	return resp.Page(list.List(), page, size, total), nil
}

func SideBoxAdd(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "task:side:edit"); err != nil {
		return nil, err
	}
	d := pickReq(r, "", boxFields)
	if strings.TrimSpace(g.NewVar(d["title"]).String()) == "" {
		return nil, resp.Fail("请填写标题")
	}
	d["created_on"] = time.Now().Unix()
	id, err := g.Model("side_box").Ctx(r.Context()).Data(d).InsertAndGetId()
	return g.Map{"id": id}, err
}

func SideBoxEdit(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "task:side:edit"); err != nil {
		return nil, err
	}
	_, err := g.Model("side_box").Ctx(r.Context()).Where("id", r.Get("id").Int64()).Data(pickReq(r, "", boxFields)).Update()
	return nil, err
}

func SideBoxRemove(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "task:side:remove"); err != nil {
		return nil, err
	}
	ids := idsOf(r)
	if len(ids) == 0 {
		return nil, nil
	}
	_, err := g.Model("side_box").Ctx(r.Context()).WhereIn("id", ids).Delete()
	return nil, err
}

// SideBoxDraw POST side/box/draw：从适合孩子年级的盲盒里抽一个，变成今天的支线任务
func SideBoxDraw(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	m := g.Model("side_box").Ctx(ctx).Where("status", 1).WhereLTE("grade_min", c.Grade).WhereGTE("grade_max", c.Grade)
	if v := r.Get("category").String(); v != "" {
		m = m.Where("category", v)
	}
	pool, err := m.All()
	if err != nil {
		return nil, err
	}
	if len(pool) == 0 {
		return nil, resp.Fail("这个类别还没有适合的盲盒，换一个试试")
	}
	item := pool[rand.Intn(len(pool))]
	_, _ = g.Model("side_box").Ctx(ctx).Where("id", item["id"]).Data(g.Map{"draw_count": gdb.Raw("draw_count + 1")}).Update()
	item["draw_count"] = g.NewVar(item["draw_count"].Int() + 1)
	t := &study.Task{ChildId: c.Id, Track: "side", Subject: item["category"].String(), Title: item["title"].String(), Content: item["content"].String(), Minutes: item["minutes"].Int(),
		Weight: item["difficulty"].Int(), Points: item["points"].Int(), WeekStart: study.WeekStart(""), PlanDate: study.Today(), Source: "blindbox", Sort: 99, CreatedOn: time.Now().Unix()}
	id, err := g.Model("task").Ctx(ctx).Data(g.Map{"child_id": t.ChildId, "track": t.Track, "subject": t.Subject, "title": t.Title, "content": t.Content, "minutes": t.Minutes,
		"weight": t.Weight, "points": t.Points, "week_start": t.WeekStart, "plan_date": t.PlanDate, "source": t.Source, "status": 0, "sort": t.Sort, "created_on": t.CreatedOn}).InsertAndGetId()
	if err != nil {
		return nil, err
	}
	t.Id = id
	return g.Map{"item": item.Map(), "task": study.TaskOut(ctx, []*study.Task{t})[0]}, nil
}

// SideWishList GET side/wish/list
func SideWishList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	ids, all, err := visibleChildIDs(r)
	if err != nil {
		return nil, err
	}
	m := g.Model("side_wish w").Ctx(ctx).Safe().LeftJoin("family_child c", "c.id = w.child_id")
	if !all {
		if len(ids) == 0 {
			return resp.Page([]g.Map{}, 1, 20, 0), nil
		}
		m = m.WhereIn("w.child_id", ids)
	}
	if v := r.Get("child_id").Int64(); v > 0 {
		m = m.Where("w.child_id", v)
	}
	if v := r.Get("status"); v.String() != "" {
		m = m.Where("w.status", v.Int())
	}
	page, size := pageArgs(r)
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	list, err := m.Fields("w.*, IF(c.nickname <> '', c.nickname, c.name) child_name").OrderDesc("w.created_on").Page(page, size).All()
	if err != nil {
		return nil, err
	}
	return resp.Page(list.List(), page, size, total), nil
}

// SideWishAdd POST side/wish/add：孩子许愿
func SideWishAdd(r *ghttp.Request) (any, error) {
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	title := clipStr(strings.TrimSpace(r.Get("title").String()), 60)
	if title == "" {
		return nil, resp.Fail("想做什么呢？写一写吧")
	}
	_, err = g.Model("side_wish").Ctx(r.Context()).Data(g.Map{"child_id": c.Id, "category": r.Get("category").String(), "title": title, "reason": clipStr(r.Get("reason").String(), 300), "created_on": time.Now().Unix()}).Insert()
	return nil, err
}

// SideWishAudit POST side/wish/audit：家长同意后变成一个支线任务
func SideWishAudit(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "task:wish:audit"); err != nil {
		return nil, err
	}
	w, err := g.Model("side_wish").Ctx(ctx).Where("id", r.Get("id").Int64()).One()
	if err != nil {
		return nil, err
	}
	if w.IsEmpty() {
		return nil, resp.Fail("愿望不存在")
	}
	if _, err := account.ChildOr404(r, w["child_id"].Int64()); err != nil {
		return nil, err
	}
	st, points, reply := r.Get("status").Int(), r.Get("points").Int(), clipStr(r.Get("reply").String(), 300)
	data := g.Map{"status": st, "points": points, "reply": reply, "audited_on": time.Now().Unix()}
	if st == 1 && w["task_id"].Int64() == 0 {
		day := r.Get("plan_date").String()
		if !study.ValidDate(day) {
			day = study.Today()
		}
		content := reply
		if content == "" {
			content = w["reason"].String()
		}
		id, err := g.Model("task").Ctx(ctx).Data(g.Map{"child_id": w["child_id"], "track": "side", "subject": w["category"], "title": w["title"], "content": content, "minutes": max(5, r.Get("minutes", 30).Int()),
			"weight": 3, "points": points, "week_start": study.WeekStart(day), "plan_date": day, "source": "wish", "status": 0, "sort": 50, "created_on": time.Now().Unix()}).InsertAndGetId()
		if err != nil {
			return nil, err
		}
		data["task_id"] = id
	}
	_, err = g.Model("side_wish").Ctx(ctx).Where("id", w["id"]).Data(data).Update()
	return nil, err
}

// ---------------------------------------------------------------- 打卡与进度

// finishTask 完成任务：写打卡、加积分、更新连续天数、自动颁发勋章
func finishTask(ctx context.Context, t *study.Task, minutes, mood int, note string, points int, score any, correct, total int) (g.Map, error) {
	now := time.Now().Unix()
	n, err := g.Model("task").Ctx(ctx).Where("id", t.Id).WhereNot("status", 2).Data(g.Map{"status": 2, "done_on": now}).UpdateAndGetAffected()
	if err != nil {
		return nil, err
	}
	if n == 0 {
		return nil, resp.Fail("这个任务已经打过卡啦")
	}
	if _, err := g.Model("checkin").Ctx(ctx).Data(g.Map{"child_id": t.ChildId, "task_id": t.Id, "date": study.Today(), "minutes": max(0, min(minutes, 600)), "mood": min(max(mood, 1), 5),
		"note": clipStr(note, 500), "points": points, "score": score, "correct": correct, "total": total, "created_on": now}).Insert(); err != nil {
		return nil, err
	}
	if err := study.AddPoints(ctx, t.ChildId, points); err != nil {
		return nil, err
	}
	streak := study.RefreshStreak(ctx, t.ChildId)
	left, err := g.Model("task").Ctx(ctx).Where("child_id", t.ChildId).Where("plan_date", study.Today()).WhereNot("status", 2).Count()
	if err != nil {
		return nil, err
	}
	return g.Map{"points": points, "streak": streak, "new_badges": study.AutoAward(ctx, t.ChildId), "all_done": left == 0}, nil
}

// ProgressCheckin POST progress/checkin：没有练习题的任务直接打卡
func ProgressCheckin(r *ghttp.Request) (any, error) {
	t, _, err := taskOr404(r, r.Get("task_id").Int64())
	if err != nil {
		return nil, err
	}
	if t.Status == 2 {
		return nil, resp.Fail("这个任务已经打过卡啦")
	}
	mood := r.Get("mood", 3).Int()
	bonus := 0
	if mood >= 4 {
		bonus = 1
	}
	return finishTask(r.Context(), t, r.Get("minutes").Int(), mood, r.Get("note").String(), t.Points+bonus, nil, 0, 0)
}

// ProgressList GET progress/list：打卡记录
func ProgressList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	m := g.Model("checkin k").Ctx(ctx).Safe().LeftJoin("task t", "t.id = k.task_id").Where("k.child_id", c.Id)
	if d := r.Get("date").String(); d != "" {
		m = m.Where("k.date", d)
	} else if mo := r.Get("month").String(); mo != "" {
		m = m.WhereLike("k.date", mo+"%")
	}
	page, size := pageArgs(r)
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	rows, err := m.Fields("k.*, COALESCE(t.title, '(已删除)') task_title, COALESCE(t.track, 'main') track, COALESCE(t.subject, '') subject").OrderDesc("k.created_on").OrderDesc("k.id").Page(page, size).All()
	if err != nil {
		return nil, err
	}
	list := rows.List()
	for _, x := range list {
		x["child_name"] = c.DisplayName()
	}
	return resp.Page(list, page, size, total), nil
}

// ProgressCalendar GET progress/calendar?month=YYYY-MM
func ProgressCalendar(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	first, err := time.ParseInLocation("2006-01", r.Get("month").String(), time.Local)
	if err != nil {
		return nil, resp.Fail("月份不对")
	}
	last := first.AddDate(0, 1, -1)
	from, to := first.Format(study.DateFmt), last.Format(study.DateFmt)
	tasks, err := g.Model("task").Ctx(ctx).Fields("plan_date, COUNT(*) total, SUM(status = 2) done").Where("child_id", c.Id).WhereBetween("plan_date", from, to).Group("plan_date").All()
	if err != nil {
		return nil, err
	}
	mins, err := g.Model("checkin").Ctx(ctx).Fields("date, SUM(minutes) m").Where("child_id", c.Id).WhereBetween("date", from, to).Group("date").All()
	if err != nil {
		return nil, err
	}
	tm := map[string]gdb.Record{}
	for _, x := range tasks {
		tm[x["plan_date"].String()] = x
	}
	mm := map[string]int{}
	for _, x := range mins {
		mm[x["date"].String()] = x["m"].Int()
	}
	days := []g.Map{}
	for d := 0; d < last.Day(); d++ {
		day := first.AddDate(0, 0, d).Format(study.DateFmt)
		x := tm[day]
		days = append(days, g.Map{"date": day, "total": x["total"].Int(), "done": x["done"].Int(), "minutes": mm[day]})
	}
	return g.Map{"days": days}, nil
}

// ProgressBoard GET progress/board：成长看板
func ProgressBoard(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	today := study.Today()
	minutesOn := func(day string) int {
		v, _ := g.Model("checkin").Ctx(ctx).Where("child_id", c.Id).Where("date", day).Sum("minutes")
		return int(v)
	}
	week := []g.Map{}
	for i := -6; i <= 0; i++ {
		day := study.AddDays(today, i)
		row, err := g.Model("task").Ctx(ctx).Fields("COUNT(*) total, COALESCE(SUM(track = 'main' AND status = 2), 0) main_done, COALESCE(SUM(track = 'side' AND status = 2), 0) side_done").Where("child_id", c.Id).Where("plan_date", day).One()
		if err != nil {
			return nil, err
		}
		week = append(week, g.Map{"date": day, "main_done": row["main_done"].Int(), "side_done": row["side_done"].Int(), "total": row["total"].Int(), "minutes": minutesOn(day)})
	}
	tr, err := g.Model("task").Ctx(ctx).Fields("COUNT(*) total, COALESCE(SUM(status = 2), 0) done").Where("child_id", c.Id).Where("plan_date", today).One()
	if err != nil {
		return nil, err
	}
	earned, err := g.Model("child_badge").Ctx(ctx).Where("child_id", c.Id).OrderDesc("awarded_on").All()
	if err != nil {
		return nil, err
	}
	recent := []g.Map{}
	got := map[int64]bool{}
	for i, e := range earned {
		got[e["badge_id"].Int64()] = true
		if i < 6 {
			recent = append(recent, study.ChildBadgeOut(ctx, e.Map()))
		}
	}
	var badges []*study.Badge
	if err := g.Model("badge").Ctx(ctx).Where("status", 1).WhereNot("rule", "manual").Scan(&badges); err != nil {
		return nil, err
	}
	type nb struct {
		b   *study.Badge
		cur int
	}
	var next []nb
	for _, b := range badges {
		if !got[b.Id] {
			next = append(next, nb{b, study.BadgeProgress(ctx, c.Id, b)})
		}
	}
	ratio := func(x nb) float64 { return float64(x.cur) / float64(max(1, x.b.Threshold)) }
	sort.SliceStable(next, func(i, j int) bool { return ratio(next[i]) > ratio(next[j]) })
	nextOut := []g.Map{}
	for i, x := range next {
		if i >= 3 {
			break
		}
		nextOut = append(nextOut, g.Map{"badge": x.b, "current": x.cur})
	}
	streak := study.Streak(ctx, c.Id)
	child := g.Map{}
	raw, _ := json.Marshal(c)
	_ = json.Unmarshal(raw, &child)
	child["streak"], child["max_streak"], child["badge_count"] = streak, max(c.MaxStreak, streak), len(earned)
	ws := study.WeekStart("")
	return g.Map{
		"child":         child,
		"today":         g.Map{"done": tr["done"].Int(), "total": tr["total"].Int(), "minutes": minutesOn(today)},
		"week":          week,
		"subjects":      study.SubjectStats(ctx, c.Id, ws, study.AddDays(ws, 6)),
		"badges_recent": recent,
		"next_badges":   nextOut,
	}, nil
}

// ---------------------------------------------------------------- 练习

// PracticeQuestions GET practice/questions
func PracticeQuestions(r *ghttp.Request) (any, error) {
	t, _, err := taskOr404(r, r.Get("task_id").Int64())
	if err != nil {
		return nil, err
	}
	qs, err := taskQuestions(r.Context(), t.Id)
	if err != nil {
		return nil, err
	}
	return g.Map{"task": study.TaskOut(r.Context(), []*study.Task{t})[0], "questions": qs}, nil
}

// PracticeSubmit POST practice/submit：后端复核判分、写打卡（带得分），答错的进错题本
func PracticeSubmit(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	t, c, err := taskOr404(r, r.Get("task_id").Int64())
	if err != nil {
		return nil, err
	}
	if t.Status == 2 {
		return nil, resp.Fail("这个任务已经完成啦")
	}
	qs, err := taskQuestions(ctx, t.Id)
	if err != nil {
		return nil, err
	}
	var answers []course.Answer
	if err := r.Get("answers").Scan(&answers); err != nil {
		return nil, resp.Fail("答案格式不对")
	}
	score, correct, ok, got := course.Grade(qs, answers)
	wrongAdded := 0
	for _, q := range qs {
		if ok[q.Id] {
			continue
		}
		if err := addWrong(ctx, c.Id, q.Id, got[q.Id].Answer); err != nil {
			return nil, err
		}
		wrongAdded++
		addWordFromCard(ctx, c.Id, q)
	}
	stars := course.StarsOf(score)
	points := t.Points
	switch stars {
	case 3:
		points += 3
	case 2:
		points++
	}
	out, err := finishTask(ctx, t, r.Get("minutes").Int(), r.Get("mood", 3).Int(), r.Get("note").String(), points, score, correct, len(qs))
	if err != nil {
		return nil, err
	}
	out["correct"], out["total"], out["score"], out["stars"], out["wrong_added"] = correct, len(qs), score, stars, wrongAdded
	return out, nil
}

// addWordFromCard 英语单词卡“还不认识”：同时放进“我的单词”（英语精读迁移后才有这张表）
func addWordFromCard(ctx context.Context, childID int64, q course.Question) {
	word := strings.ToLower(strings.TrimSpace(q.Stem))
	if q.Type != "word" || q.Lang != "en-US" || word == "" || !study.HasTable(ctx, "en_word_book") {
		return
	}
	if n, _ := g.Model("en_word_book").Ctx(ctx).Where("child_id", childID).Where("word", word).Count(); n > 0 {
		return
	}
	_, _ = g.Model("en_word_book").Ctx(ctx).Data(g.Map{"child_id": childID, "word": word, "zh": q.Meaning, "phonetic": q.Phonetic, "sentence": q.Example, "mark": "meaning",
		"stage": 0, "next_review": study.AddDays(study.Today(), 1), "created_on": time.Now().Unix()}).Insert()
}

// questionOr404 取一道题，并检查当前账号能不能看（任务 / 课本练习 / 视频）
func questionOr404(r *ghttp.Request, id int64) (*course.Question, error) {
	qs, err := scanQuestions(r.Context(), g.Model("question").Where("id", id))
	if err != nil {
		return nil, err
	}
	if len(qs) == 0 {
		return nil, resp.Fail("题目不存在")
	}
	q := qs[0]
	if q.TaskId != 0 {
		tid := q.TaskId
		if tid < 0 {
			tid = -tid
		}
		if _, _, err := taskOr404(r, tid); err != nil && tid == q.TaskId {
			return nil, err
		}
	}
	return &q, nil
}

// PracticeHint POST practice/hint
func PracticeHint(r *ghttp.Request) (any, error) {
	q, err := questionOr404(r, r.Get("question_id").Int64())
	if err != nil {
		return nil, err
	}
	return g.Map{"hint": study.Hint(r.Context(), r.Get("child_id").Int64(), *q, r.Get("answer").String())}, nil
}

// QuestionList GET question/list?task_id=
func QuestionList(r *ghttp.Request) (any, error) {
	t, _, err := taskOr404(r, r.Get("task_id").Int64())
	if err != nil {
		return nil, err
	}
	return taskQuestions(r.Context(), t.Id)
}

// QuestionSave POST question/save：替换任务的全部题目
func QuestionSave(r *ghttp.Request) (any, error) {
	t, _, err := taskOr404(r, r.Get("task_id").Int64())
	if err != nil {
		return nil, err
	}
	if err := trackPerm(r, t.Track, "edit"); err != nil {
		return nil, err
	}
	var qs []course.Question
	if err := r.Get("questions").Scan(&qs); err != nil {
		return nil, resp.Fail("题目格式不对")
	}
	n, err := saveTaskQuestions(r.Context(), nil, t.Id, qs)
	return g.Map{"saved": n}, err
}

// QuestionGenerate POST question/generate：大模型按任务出题（只返回，保存走 question/save）
func QuestionGenerate(r *ghttp.Request) (any, error) {
	t, c, err := taskOr404(r, r.Get("task_id").Int64())
	if err != nil {
		return nil, err
	}
	qs, err := study.GenQuestions(r.Context(), c.Id, c.Grade, t.Subject, t.Title, t.Content, r.Get("count", 5).Int(), r.Get("types").Strings())
	if err != nil {
		if errors.Is(err, llm.ErrNoProvider) {
			return nil, resp.Fail("还没有配置大模型：请管理员在「AI 模型管理」里添加，或者手动出题")
		}
		return nil, resp.Fail("出题失败：" + err.Error())
	}
	return g.Map{"questions": qs}, nil
}

// ---------------------------------------------------------------- 错题本

// WrongList GET wrong/list
func WrongList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	rows, err := g.Model("wrong_book").Ctx(ctx).Where("child_id", c.Id).All()
	if err != nil {
		return nil, err
	}
	var qids []int64
	for _, w := range rows {
		qids = append(qids, w["question_id"].Int64())
	}
	qmap := map[int64]course.Question{}
	if len(qids) > 0 {
		qs, err := scanQuestions(ctx, g.Model("question").WhereIn("id", qids))
		if err != nil {
			return nil, err
		}
		for _, q := range qs {
			qmap[q.Id] = q
		}
	}
	// 题目出自哪里：任务 / 课本练习 / 视频
	var taskIDs, lessonIDs, unitIDs, videoIDs []int64
	for _, q := range qmap {
		switch {
		case q.VideoId > 0:
			videoIDs = append(videoIDs, q.VideoId)
		case q.LessonId > 0:
			lessonIDs = append(lessonIDs, q.LessonId)
		case q.LessonId < 0:
			unitIDs = append(unitIDs, -q.LessonId)
		default:
			tid := q.TaskId
			if tid < 0 {
				tid = -tid
			}
			taskIDs = append(taskIDs, tid)
		}
	}
	tasks := map[int64]gdb.Record{}
	if len(taskIDs) > 0 {
		trs, _ := g.Model("task").Ctx(ctx).Fields("id, title, subject").WhereIn("id", taskIDs).All()
		for _, x := range trs {
			tasks[x["id"].Int64()] = x
		}
	}
	lessons := map[int64]gdb.Record{}
	if len(lessonIDs) > 0 {
		lrs, _ := g.Model("course_lesson l").Ctx(ctx).InnerJoin("course_unit u", "u.id = l.unit_id").InnerJoin("course_book b", "b.id = u.book_id").Fields("l.id, l.no, l.title, b.subject").WhereIn("l.id", lessonIDs).All()
		for _, x := range lrs {
			lessons[x["id"].Int64()] = x
		}
	}
	units := map[int64]gdb.Record{}
	if len(unitIDs) > 0 {
		urs, _ := g.Model("course_unit u").Ctx(ctx).InnerJoin("course_book b", "b.id = u.book_id").Fields("u.id, u.title, b.subject").WhereIn("u.id", unitIDs).All()
		for _, x := range urs {
			units[x["id"].Int64()] = x
		}
	}
	videos := map[int64]gdb.Record{}
	if len(videoIDs) > 0 && study.HasTable(ctx, "video") {
		vrs, _ := g.Model("video").Ctx(ctx).Fields("id, title, subject").WhereIn("id", videoIDs).All()
		for _, x := range vrs {
			videos[x["id"].Int64()] = x
		}
	}
	all := []g.Map{}
	pending, mastered := 0, 0
	for _, w := range rows {
		q, ok := qmap[w["question_id"].Int64()]
		if !ok {
			continue
		}
		item := w.Map()
		item["question"] = q
		switch {
		case q.VideoId > 0:
			if v, ok := videos[q.VideoId]; ok {
				item["task_title"], item["subject"] = "🎬 "+v["title"].String(), v["subject"].String()
			} else {
				item["task_title"], item["subject"] = "(已删除的视频)", ""
			}
		case q.LessonId > 0:
			l := lessons[q.LessonId]
			item["task_title"], item["subject"] = "📖 "+joinWords(l["no"].String(), l["title"].String())+" · 课本练习", l["subject"].String()
		case q.LessonId < 0:
			u := units[-q.LessonId]
			title := u["title"].String()
			if title == "" {
				title = "课本"
			}
			item["task_title"], item["subject"] = "📖 "+title+" · 课本练习", u["subject"].String()
		default:
			tid := q.TaskId
			if tid < 0 {
				tid = -tid
			}
			if t, ok := tasks[tid]; ok {
				item["task_title"], item["subject"] = t["title"].String(), t["subject"].String()
			} else {
				item["task_title"], item["subject"] = "(已删除)", ""
			}
		}
		if w["status"].Int() == 1 {
			mastered++
		} else {
			pending++
		}
		all = append(all, item)
	}
	var list []g.Map
	st, subj := r.Get("status").String(), r.Get("subject").String()
	for _, x := range all {
		if (st == "" || g.NewVar(x["status"]).String() == st) && (subj == "" || x["subject"] == subj) {
			list = append(list, x)
		}
	}
	review := r.Get("order").String() == "review"
	sort.SliceStable(list, func(i, j int) bool {
		a, b := list[i], list[j]
		if review {
			if ca, cb := g.NewVar(a["wrong_count"]).Int(), g.NewVar(b["wrong_count"]).Int(); ca != cb {
				return ca > cb
			}
			return g.NewVar(a["last_wrong_on"]).Int64() < g.NewVar(b["last_wrong_on"]).Int64()
		}
		return g.NewVar(a["last_wrong_on"]).Int64() > g.NewVar(b["last_wrong_on"]).Int64()
	})
	page, size := pageArgs(r)
	from, to := min((page-1)*size, len(list)), min(page*size, len(list))
	out := resp.Page(append([]g.Map{}, list[from:to]...), page, size, len(list))
	out["stats"] = g.Map{"pending": pending, "mastered": mastered}
	return out, nil
}

// WrongReview POST wrong/review：答对标记为已掌握（+2 积分），答错累计次数
func WrongReview(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	var results []struct {
		Id      int64  `json:"id"`
		Correct bool   `json:"correct"`
		Answer  string `json:"answer"`
	}
	if err := r.Get("results").Scan(&results); err != nil {
		return nil, resp.Fail("参数不对")
	}
	mastered := 0
	now := time.Now().Unix()
	for _, x := range results {
		m := g.Model("wrong_book").Ctx(ctx).Where("id", x.Id).Where("child_id", c.Id)
		if x.Correct {
			n, err := m.WhereNot("status", 1).Data(g.Map{"status": 1, "mastered_on": now}).UpdateAndGetAffected()
			if err != nil {
				return nil, err
			}
			mastered += int(n)
		} else if _, err := m.Data(g.Map{"wrong_count": gdb.Raw("wrong_count + 1"), "last_answer": clipStr(x.Answer, 1000), "last_wrong_on": now}).Update(); err != nil {
			return nil, err
		}
	}
	if err := study.AddPoints(ctx, c.Id, mastered*2); err != nil {
		return nil, err
	}
	study.AutoAward(ctx, c.Id)
	return g.Map{"mastered": mastered, "points": mastered * 2}, nil
}

// WrongRemove POST wrong/remove
func WrongRemove(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "growth:wrong:remove"); err != nil {
		return nil, err
	}
	ids, all, err := visibleChildIDs(r)
	if err != nil {
		return nil, err
	}
	m := g.Model("wrong_book").Ctx(ctx).WhereIn("id", idsOf(r))
	if !all {
		m = m.WhereIn("child_id", append(ids, 0))
	}
	_, err = m.Delete()
	return nil, err
}

// ---------------------------------------------------------------- 勋章

var badgeFields = []string{"name", "icon", "description", "rule", "subject", "threshold", "points", "level", "status"}

// BadgeList GET badge/list
func BadgeList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	page, size := pageArgs(r)
	m := g.Model("badge b").Ctx(ctx).Safe()
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	list, err := m.Fields("b.*, (SELECT COUNT(*) FROM child_badge cb WHERE cb.badge_id = b.id) awarded_count").OrderAsc("b.id").Page(page, size).All()
	if err != nil {
		return nil, err
	}
	return resp.Page(list.List(), page, size, total), nil
}

func BadgeAdd(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "growth:badge:edit"); err != nil {
		return nil, err
	}
	d := pickReq(r, "", badgeFields)
	if strings.TrimSpace(g.NewVar(d["name"]).String()) == "" {
		return nil, resp.Fail("请填写勋章名称")
	}
	d["created_on"] = time.Now().Unix()
	id, err := g.Model("badge").Ctx(r.Context()).Data(d).InsertAndGetId()
	return g.Map{"id": id}, err
}

func BadgeEdit(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "growth:badge:edit"); err != nil {
		return nil, err
	}
	_, err := g.Model("badge").Ctx(r.Context()).Where("id", r.Get("id").Int64()).Data(pickReq(r, "", badgeFields)).Update()
	return nil, err
}

func BadgeRemove(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "growth:badge:edit"); err != nil {
		return nil, err
	}
	ids := idsOf(r)
	if len(ids) == 0 {
		return nil, nil
	}
	_, err := g.Model("badge").Ctx(r.Context()).WhereIn("id", ids).Delete()
	return nil, err
}

// BadgeAward POST badge/award：家长手动颁发
func BadgeAward(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "growth:badge:award"); err != nil {
		return nil, err
	}
	var b *study.Badge
	if err := g.Model("badge").Ctx(ctx).Where("id", r.Get("badge_id").Int64()).Scan(&b); err != nil {
		return nil, err
	}
	if b == nil {
		return nil, resp.Fail("勋章不存在")
	}
	awarded := 0
	for _, cid := range r.Get("child_ids").Int64s() {
		if _, err := account.ChildOr404(r, cid); err != nil {
			return nil, err
		}
		n, err := g.Model("child_badge").Ctx(ctx).Data(g.Map{"badge_id": b.Id, "child_id": cid, "reason": clipStr(r.Get("reason").String(), 200), "awarded_on": time.Now().Unix()}).InsertIgnore()
		if err != nil {
			return nil, err
		}
		if affected, _ := n.RowsAffected(); affected > 0 {
			_ = study.AddPoints(ctx, cid, b.Points)
			awarded++
		}
	}
	return g.Map{"awarded": awarded}, nil
}

// BadgeChild GET badge/child：孩子的勋章墙（每个勋章的进度和获得时间）
func BadgeChild(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	var badges []*study.Badge
	if err := g.Model("badge").Ctx(ctx).Where("status", 1).OrderAsc("id").Scan(&badges); err != nil {
		return nil, err
	}
	earned, err := g.Model("child_badge").Ctx(ctx).Where("child_id", c.Id).All()
	if err != nil {
		return nil, err
	}
	em := map[int64]gdb.Record{}
	for _, e := range earned {
		em[e["badge_id"].Int64()] = e
	}
	list := []g.Map{}
	for _, b := range badges {
		raw, _ := json.Marshal(b)
		m := g.Map{}
		_ = json.Unmarshal(raw, &m)
		e := em[b.Id]
		m["awarded_count"], m["earned_on"], m["reason"], m["current"] = 0, e["awarded_on"].Int64(), e["reason"].String(), study.BadgeProgress(ctx, c.Id, b)
		list = append(list, m)
	}
	return g.Map{"list": list}, nil
}

// ---------------------------------------------------------------- 亲子反馈

// FeedbackDaily GET feedback/daily
func FeedbackDaily(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	day := r.Get("date", study.Today()).String()
	var tasks []*study.Task
	if err := g.Model("task").Ctx(ctx).Where("child_id", c.Id).Where("plan_date", day).OrderDesc("track = 'main'").OrderAsc("sort").OrderAsc("id").Scan(&tasks); err != nil {
		return nil, err
	}
	done := 0
	for _, t := range tasks {
		if t.Status == 2 {
			done++
		}
	}
	cks, err := g.Model("checkin").Ctx(ctx).Where("child_id", c.Id).Where("date", day).OrderAsc("id").All()
	if err != nil {
		return nil, err
	}
	minutes, points, mood := 0, 0, 0
	checkins := []g.Map{}
	for _, k := range cks {
		minutes += k["minutes"].Int()
		points += k["points"].Int()
		mood += k["mood"].Int()
		x := k.Map()
		x["child_name"], x["task_title"], x["track"], x["subject"] = c.Name, "", "main", ""
		checkins = append(checkins, x)
	}
	avgMood := 0.0
	if len(cks) > 0 {
		avgMood = float64(mood) / float64(len(cks))
	}
	t0, _ := time.ParseInLocation(study.DateFmt, day, time.Local)
	wrongAdded, _ := g.Model("wrong_book").Ctx(ctx).Where("child_id", c.Id).WhereBetween("last_wrong_on", t0.Unix(), t0.Unix()+86399).Count()
	cm, err := g.Model("feedback_comment").Ctx(ctx).Where("child_id", c.Id).Where("date", day).One()
	if err != nil {
		return nil, err
	}
	return g.Map{
		"date": day, "child_id": c.Id, "done": done, "total": len(tasks), "minutes": minutes, "points": points,
		"accuracy": study.Accuracy(ctx, c.Id, day, day), "wrong_added": wrongAdded, "mood": avgMood,
		"tasks": study.TaskOut(ctx, tasks), "stories": dailyStories(ctx, c.Id, t0), "videos": dailyVideos(ctx, c.Id, day), "checkins": checkins,
		"comment": cm["comment"].String(), "liked": cm["liked"].Bool(), "parent_name": cm["parent_name"].String(), "commented_on": cm["commented_on"].Int64(),
	}, nil
}

// dailyStories / dailyVideos 当天读的故事、看的视频（故事、视频迁移到后端之后才有数据）
func dailyStories(ctx context.Context, childID int64, day time.Time) []g.Map {
	out := []g.Map{}
	if !study.HasTable(ctx, "story_read") || !study.HasTable(ctx, "story") {
		return out
	}
	rows, err := g.Model("story_read r").Ctx(ctx).LeftJoin("story s", "s.id = r.story_id").Fields("r.*, COALESCE(s.title, '(已删除)') story_title, COALESCE(s.category, 'history') category").
		Where("r.child_id", childID).WhereBetween("r.created_on", day.Unix(), day.Unix()+86399).All()
	if err == nil {
		out = rows.List()
	}
	return out
}

func dailyVideos(ctx context.Context, childID int64, day string) []g.Map {
	out := []g.Map{}
	if !study.HasTable(ctx, "video_watch") || !study.HasTable(ctx, "video") {
		return out
	}
	rows, err := g.Model("video_watch w").Ctx(ctx).LeftJoin("video v", "v.id = w.video_id").Fields("w.*, COALESCE(v.title, '(已删除)') video_title, COALESCE(v.subject, '') subject").
		Where("w.child_id", childID).Where("w.date", day).All()
	if err == nil {
		out = rows.List()
	}
	return out
}

// FeedbackComment POST feedback/comment：家长寄语
func FeedbackComment(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "feedback:daily:comment"); err != nil {
		return nil, err
	}
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	day := r.Get("date").String()
	if !study.ValidDate(day) {
		return nil, resp.Fail("日期不对")
	}
	_, err = g.Model("feedback_comment").Ctx(r.Context()).Data(g.Map{"child_id": c.Id, "date": day, "comment": clipStr(r.Get("comment").String(), 500), "liked": r.Get("liked").Bool(),
		"parent_name": account.Current(r).User.Nickname, "commented_on": time.Now().Unix()}).Save()
	return nil, err
}

func weeklyOut(row gdb.Record, childName string) g.Map {
	out := g.Map{}
	_ = json.Unmarshal([]byte(row["data"].String()), &out)
	ws := row["week_start"].String()
	out["id"], out["child_id"], out["child_name"], out["week_start"], out["week_end"] = row["id"].Int64(), row["child_id"].Int64(), childName, ws, study.AddDays(ws, 6)
	out["guidance"], out["status"], out["created_on"], out["source"] = row["guidance"].String(), row["status"].Int(), row["created_on"].Int64(), row["source"].String()
	return out
}

// FeedbackWeeklyList GET feedback/weekly/list
func FeedbackWeeklyList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	m := g.Model("feedback_weekly").Ctx(ctx).Where("child_id", c.Id)
	page, size := pageArgs(r)
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	rows, err := m.OrderDesc("week_start").Page(page, size).All()
	if err != nil {
		return nil, err
	}
	list := []g.Map{}
	for _, x := range rows {
		list = append(list, weeklyOut(x, c.DisplayName()))
	}
	return resp.Page(list, page, size, total), nil
}

// FeedbackWeeklyGenerate POST feedback/weekly/generate：统计这一周的数据，让大模型写周报（没配置模型时用模板）
func FeedbackWeeklyGenerate(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "feedback:weekly:generate"); err != nil {
		return nil, err
	}
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	ws := study.WeekStart(r.Get("week_start").String())
	end := study.AddDays(ws, 6)
	tr, err := g.Model("task").Ctx(ctx).Fields("COUNT(*) total, COALESCE(SUM(status = 2), 0) done").Where("child_id", c.Id).WhereBetween("plan_date", ws, end).One()
	if err != nil {
		return nil, err
	}
	kr, err := g.Model("checkin").Ctx(ctx).Fields("COALESCE(SUM(minutes), 0) minutes, COALESCE(SUM(points), 0) points, COALESCE(AVG(mood), 0) mood").Where("child_id", c.Id).WhereBetween("date", ws, end).One()
	if err != nil {
		return nil, err
	}
	notes, _ := g.Model("checkin").Ctx(ctx).Where("child_id", c.Id).WhereBetween("date", ws, end).WhereNot("note", "").OrderDesc("id").Limit(5).Array("note")
	t0, _ := time.ParseInLocation(study.DateFmt, ws, time.Local)
	badges, _ := g.Model("child_badge").Ctx(ctx).Where("child_id", c.Id).WhereGTE("awarded_on", t0.Unix()).Count()
	wrongPending, _ := g.Model("wrong_book").Ctx(ctx).Where("child_id", c.Id).Where("status", 0).Count()
	done, total := tr["done"].Int(), tr["total"].Int()
	rate := 0
	if total > 0 {
		rate = int(float64(done)/float64(total)*100 + 0.5)
	}
	stats := g.Map{"done": done, "total": total, "minutes": kr["minutes"].Int(), "streak": study.Streak(ctx, c.Id), "points": kr["points"].Int(), "badges": badges,
		"accuracy": study.Accuracy(ctx, c.Id, ws, end), "wrong_pending": wrongPending}
	subjects := study.SubjectStats(ctx, c.Id, ws, end)
	brief := study.Brief(ctx, c.Id)

	var subjLines []string
	for _, s := range subjects {
		track := "主线"
		if s["track"] == "side" {
			track = "支线"
		}
		subjLines = append(subjLines, fmt.Sprintf("%s%s %v/%v", track, study.Label(g.NewVar(s["subject"]).String()), s["done"], s["total"]))
	}
	var noteLines []string
	for _, n := range notes {
		noteLines = append(noteLines, "“"+n.String()+"”")
	}
	facts := fmt.Sprintf("孩子：%s，%d 年级，兴趣：%s\n这一周：%s ~ %s\n完成任务 %d/%d（完成率 %d%%），学习 %d 分钟，连续打卡 %v 天，获得积分 %d，新得勋章 %d 枚\n练习正确率：%v，错题本里还有 %d 道待复习\n打卡心情平均 %.1f（1~5）\n各科：%s\n孩子打卡时写的话：%s",
		brief.Name, brief.Grade, strings.Join(brief.Interests, "、"), ws, end, done, total, rate, kr["minutes"].Int(), stats["streak"], kr["points"].Int(), badges,
		orText(stats["accuracy"], "没有练习"), wrongPending, kr["mood"].Float64(), orText(strings.Join(subjLines, "；"), "没有任务"), orText(strings.Join(noteLines, " "), "没有"))
	text, source := (*study.WeeklyText)(nil), "ai"
	if total > 0 {
		text, err = study.WeeklyAI(ctx, c.Id, facts)
		if err != nil && !errors.Is(err, llm.ErrNoProvider) {
			g.Log().Info(ctx, "周报改用模板：", err)
		}
	}
	if text == nil {
		text, source = weeklyTemplate(brief, subjects, done, rate, noteLines), "rules"
	}
	data := g.Map{"stats": stats, "subjects": subjects, "summary": text.Summary, "highlights": text.Highlights, "suggestions": text.Suggestions}
	if _, err := g.Model("feedback_weekly").Ctx(ctx).Data(g.Map{"child_id": c.Id, "week_start": ws, "data": jsonStr(data), "source": source, "created_on": time.Now().Unix()}).OnDuplicate("data", "source", "created_on").Save(); err != nil {
		return nil, err
	}
	row, err := g.Model("feedback_weekly").Ctx(ctx).Where("child_id", c.Id).Where("week_start", ws).One()
	if err != nil {
		return nil, err
	}
	return weeklyOut(row, c.DisplayName()), nil
}

func orText(v any, empty string) string {
	s := fmt.Sprint(v)
	if v == nil || s == "" || s == "<nil>" {
		return empty
	}
	return s
}

// weeklyTemplate 没有大模型时的周报（同前端演示的模板）
func weeklyTemplate(c *study.ChildBrief, subjects []g.Map, done, rate int, notes []string) *study.WeeklyText {
	ratio := func(s g.Map) float64 {
		return float64(g.NewVar(s["done"]).Int()) / float64(max(1, g.NewVar(s["total"]).Int()))
	}
	var best, weak g.Map
	for _, s := range subjects {
		if best == nil || ratio(s) > ratio(best) {
			best = s
		}
		if weak == nil || ratio(s) < ratio(weak) {
			weak = s
		}
	}
	name := func(s g.Map) string { return study.Label(g.NewVar(s["subject"]).String()) }
	sum := fmt.Sprintf("本周%s共完成 **%d** 个任务，完成率 **%d%%**。", c.Name, done, rate)
	if best != nil {
		sum += "其中" + name(best) + "表现最稳定，"
	}
	sum += "继续保持现在的节奏。"
	if weak != nil && best != nil && name(weak) != name(best) {
		sum += "\n\n" + name(weak) + "有几次没有按时完成，可以把任务拆得更小，或者调整到精力更好的时段。"
	}
	hl := []string{fmt.Sprintf("完成率 %d%%，%s", rate, map[bool]string{true: "非常棒！", false: "继续加油！"}[rate >= 80])}
	if best != nil {
		hl = append(hl, fmt.Sprintf("%s %s完成 %v/%v", study.Emoji(g.NewVar(best["subject"]).String()), name(best), best["done"], best["total"]))
	} else {
		hl = append(hl, "按时完成了主线任务")
	}
	if len(notes) > 0 {
		hl = append(hl, "主动写下学习感受："+notes[0])
	} else {
		hl = append(hl, "每次打卡都认真记录了心情")
	}
	interest := "兴趣"
	if len(c.Interests) > 0 {
		interest = c.Interests[0]
	}
	sg := []string{"保持现在的节奏"}
	if weak != nil {
		sg[0] = name(weak) + "的任务可以拆得更小，每次 10 分钟"
	}
	sg = append(sg, "结合 TA 喜欢的「"+interest+"」安排 1~2 个支线任务作为奖励", "每天睡前花 3 分钟和孩子聊聊今天最有收获的一件事")
	return &study.WeeklyText{Summary: sum, Highlights: hl, Suggestions: sg}
}

// FeedbackWeeklyGuidance POST feedback/weekly/guidance：家长写给孩子的引导
func FeedbackWeeklyGuidance(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	row, err := g.Model("feedback_weekly").Ctx(ctx).Where("id", r.Get("id").Int64()).One()
	if err != nil {
		return nil, err
	}
	if row.IsEmpty() {
		return nil, resp.Fail("周报不存在")
	}
	if _, err := account.ChildOr404(r, row["child_id"].Int64()); err != nil {
		return nil, err
	}
	if err := parentOnly(r, "引导语请爸爸妈妈来写"); err != nil {
		return nil, err
	}
	_, err = g.Model("feedback_weekly").Ctx(ctx).Where("id", row["id"]).Data(g.Map{"guidance": clipStr(r.Get("guidance").String(), 1000), "status": 2}).Update()
	return nil, err
}
