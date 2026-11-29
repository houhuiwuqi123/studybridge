package controller

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/academy"
	"studybridge/internal/service/account"
)

// 星辰学院的学习闭环：课后动手做、复习卡、综合工程任务、家长端 AI 学习点评

// ---------------------------------------------------------------- 课后动手做

// LabStarTryit POST lab/star/tryit {child_id, course, node, text, photo?}：做了课后动手做，说一句结果（可以带照片，照片先传 lab/photo）
func LabStarTryit(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	co, node := r.Get("course").String(), r.Get("node").String()
	if _, err := nodeOr404(co, node); err != nil {
		return nil, err
	}
	text := clipStr(strings.TrimSpace(r.Get("text").String()), 500)
	photo := clipStr(strings.TrimSpace(r.Get("photo").String()), 250)
	if text == "" && photo == "" {
		return nil, resp.Fail("说一句你做出来的结果吧，也可以拍张照片")
	}
	if photo != "" && !strings.Contains(photo, "/media/lab/") {
		return nil, resp.Fail("照片地址不对")
	}
	m := g.Model("lab_star").Ctx(ctx).Where("child_id", c.Id).Where("course", co).Where("node", node).WhereGT("learned_on", 0)
	if n, err := m.Clone().Count(); err != nil {
		return nil, err
	} else if n == 0 {
		return nil, resp.Fail("先学完这颗星")
	}
	if _, err := m.Data(g.Map{"tryit": text, "tryit_photo": photo, "tryit_on": time.Now().Unix()}).Update(); err != nil {
		return nil, err
	}
	return progressOf(ctx, c.Id)
}

// ---------------------------------------------------------------- 复习卡

// LabReview GET lab/review?child_id：今天该复习的星（每颗一道题，一天最多 5 张，最该复习的在前）
func LabReview(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	rows, err := g.Model("lab_star").Ctx(ctx).Where("child_id", c.Id).WhereGT("learned_on", 0).Fields("course, node, learned_on, review_on, review_step").All()
	if err != nil {
		return nil, err
	}
	now := time.Now()
	band := academy.Band(c.Grade)
	type due struct {
		at   int64
		item g.Map
	}
	list := []due{}
	var next int64
	for _, row := range rows {
		co, id := row["course"].String(), row["node"].String()
		learnedOn, reviewOn := row["learned_on"].Int64(), row["review_on"].Int64()
		n := academy.NodeOf(co, id)
		if n == nil {
			continue
		}
		if !academy.ReviewDue(learnedOn, reviewOn, now) {
			if reviewOn > 0 && (next == 0 || reviewOn < next) {
				next = reviewOn
			}
			continue
		}
		ch := academy.ReviewCheck(ctx, co, n, band)
		if ch == nil {
			continue
		}
		at := reviewOn
		if at == 0 {
			at = learnedOn
		}
		list = append(list, due{at, g.Map{"course": co, "node": id, "name": n.Name, "step": row["review_step"].Int(), "check": ch}})
	}
	// 最早到期的先复习
	for i := 1; i < len(list); i++ {
		for j := i; j > 0 && list[j].at < list[j-1].at; j-- {
			list[j], list[j-1] = list[j-1], list[j]
		}
	}
	items := []g.Map{}
	for i, d := range list {
		if i >= academy.ReviewDailyMax {
			break
		}
		items = append(items, d.item)
	}
	return g.Map{"items": items, "due": len(list), "next_at": next, "days": academy.ReviewDays}, nil
}

// LabReviewAnswer POST lab/review/answer {child_id, course, node, right}：答完一张复习卡，排下一次
func LabReviewAnswer(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	co, node := r.Get("course").String(), r.Get("node").String()
	row, err := g.Model("lab_star").Ctx(ctx).Where("child_id", c.Id).Where("course", co).Where("node", node).WhereGT("learned_on", 0).One()
	if err != nil {
		return nil, err
	}
	if row.IsEmpty() {
		return nil, resp.Fail("先学完这颗星")
	}
	step, at := academy.NextReview(row["review_step"].Int(), r.Get("right").Bool(), time.Now())
	if _, err := g.Model("lab_star").Ctx(ctx).Where("id", row["id"].Int64()).Data(g.Map{"review_step": step, "review_on": at}).Update(); err != nil {
		return nil, err
	}
	return g.Map{"step": step, "next_at": at}, nil
}

// ---------------------------------------------------------------- 综合工程任务

func projectOf(ctx context.Context, childID int64, co string) (g.Map, error) {
	row, err := g.Model("lab_project").Ctx(ctx).Where("child_id", childID).Where("course", co).OrderDesc("id").One()
	if err != nil || row.IsEmpty() {
		return nil, err
	}
	var brief academy.ProjectBrief
	_ = json.Unmarshal([]byte(row["brief"].String()), &brief)
	return g.Map{"id": row["id"].Int64(), "course": co, "brief": brief, "plan": row["plan"].String(), "photo": row["photo"].String(), "status": row["status"].Int(), "created_on": row["created_on"].Int64(), "done_on": row["done_on"].Int64()}, nil
}

// LabProject GET lab/project?child_id&course：这门课的综合任务（点亮 4 颗星解锁）；project 为 null 是还没开始
func LabProject(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	co := r.Get("course").String()
	if len(academy.Get().Graphs[co]) == 0 {
		return nil, resp.Fail("没有这门课")
	}
	rows, err := starsOf(ctx, c.Id)
	if err != nil {
		return nil, err
	}
	p, err := projectOf(ctx, c.Id, co)
	if err != nil {
		return nil, err
	}
	lit := len(litSet(rows, co))
	return g.Map{"lit": lit, "need": academy.ProjectUnlock, "unlocked": lit >= academy.ProjectUnlock, "project": p}, nil
}

// LabProjectMake POST lab/project/make {child_id, course, again?}：按点亮的星设计一个综合任务（again：做完了再来一个新的）
func LabProjectMake(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	co := r.Get("course").String()
	rows, err := starsOf(ctx, c.Id)
	if err != nil {
		return nil, err
	}
	lit := []string{}
	for _, n := range academy.Get().Graphs[co] {
		if litSet(rows, co)[n.Id] {
			lit = append(lit, n.Id)
		}
	}
	if p, err := projectOf(ctx, c.Id, co); err != nil {
		return nil, err
	} else if p != nil && (p["status"].(int) == 0 || !r.Get("again").Bool()) {
		return p, nil
	}
	brief, err := academy.BuildProject(ctx, co, lit, c.Grade, c.Id)
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	b, _ := json.Marshal(brief)
	if _, err := g.Model("lab_project").Ctx(ctx).Data(g.Map{"child_id": c.Id, "course": co, "title": brief.Title, "brief": string(b), "created_on": time.Now().Unix()}).Insert(); err != nil {
		return nil, err
	}
	return projectOf(ctx, c.Id, co)
}

func projectRow(r *ghttp.Request) (*account.Child, g.Map, *academy.ProjectBrief, error) {
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, nil, nil, err
	}
	row, err := g.Model("lab_project").Ctx(r.Context()).Where("id", r.Get("id").Int64()).Where("child_id", c.Id).One()
	if err != nil {
		return nil, nil, nil, err
	}
	if row.IsEmpty() {
		return nil, nil, nil, resp.Fail("找不到这个综合任务")
	}
	var brief academy.ProjectBrief
	_ = json.Unmarshal([]byte(row["brief"].String()), &brief)
	return c, g.Map{"id": row["id"].Int64(), "course": row["course"].String(), "status": row["status"].Int()}, &brief, nil
}

// LabProjectMentor POST lab/project/mentor {child_id, id, plan, followup?, reply?}：综合任务的方案交给导师（和情境挑战的导师一样，两轮）
func LabProjectMentor(r *ghttp.Request) (any, error) {
	c, p, brief, err := projectRow(r)
	if err != nil {
		return nil, err
	}
	plan := strings.TrimSpace(r.Get("plan").String())
	if plan == "" {
		return nil, resp.Fail("先写下你的方案")
	}
	co := p["course"].(string)
	return academy.Mentor(r.Context(), academy.MentorInput{
		Course: co, Node: academy.ProjectNode(co, brief), Grade: c.Grade,
		Scene: brief.Scene, Task: brief.Goal + "（最后交：" + brief.Deliver + "）",
		Plan: clipStr(plan, 1500), Followup: clipStr(r.Get("followup").String(), 200), Reply: clipStr(strings.TrimSpace(r.Get("reply").String()), 500),
		ChildID: c.Id,
	})
}

// LabProjectDone POST lab/project/done {child_id, id, plan, photo?}：完成综合任务（plan 是方案 + 和导师的问答）
func LabProjectDone(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, p, brief, err := projectRow(r)
	if err != nil {
		return nil, err
	}
	plan := clipStr(strings.TrimSpace(r.Get("plan").String()), 2000)
	if plan == "" {
		return nil, resp.Fail("先写下你的方案")
	}
	photo := clipStr(strings.TrimSpace(r.Get("photo").String()), 250)
	if photo != "" && !strings.Contains(photo, "/media/lab/") {
		photo = ""
	}
	now := time.Now().Unix()
	if _, err := g.Model("lab_project").Ctx(ctx).Where("id", p["id"]).Data(g.Map{"plan": plan, "photo": photo, "status": 1, "done_on": now}).Update(); err != nil {
		return nil, err
	}
	// 家长端的点亮记录里也记一笔
	if p["status"].(int) == 0 {
		if _, err := g.Model("lab_star_event").Ctx(ctx).Data(g.Map{"child_id": c.Id, "course": p["course"], "node": "project", "challenge": clipStr("综合任务："+brief.Title, 60), "thought": plan, "team": "[]", "created_on": now}).Insert(); err != nil {
			return nil, err
		}
	}
	return projectOf(ctx, c.Id, p["course"].(string))
}

// ---------------------------------------------------------------- 家长端 AI 学习点评

// summaryOf 最近一次点评
func summaryOf(ctx context.Context, childID int64) (g.Map, error) {
	row, err := g.Model("lab_summary").Ctx(ctx).Where("child_id", childID).One()
	if err != nil || row.IsEmpty() {
		return nil, err
	}
	var s academy.Summary
	_ = json.Unmarshal([]byte(row["content"].String()), &s)
	return g.Map{"content": s, "ai": row["ai"].Int() == 1, "created_on": row["created_on"].Int64()}, nil
}

// LabStarSummary POST lab/star/summary {child_id}：写一份学习点评（家长 / 管理员），存下来
func LabStarSummary(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := parentOnly(r, "请爸爸妈妈来看学习点评"); err != nil {
		return nil, err
	}
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	in := academy.SummaryInput{Grade: c.Grade, Name: firstNonEmptyStr(c.Nickname, c.Name), ChildID: c.Id}
	rows, err := g.Model("lab_star").Ctx(ctx).Where("child_id", c.Id).WhereGT("learned_on", 0).OrderDesc("learned_on").All()
	if err != nil {
		return nil, err
	}
	now := time.Now()
	for _, row := range rows {
		co, id := row["course"].String(), row["node"].String()
		n := academy.NodeOf(co, id)
		if n == nil {
			continue
		}
		label := courseName(co) + "·" + n.Name
		if m := row["mastery"].Int(); m >= 0 {
			label += fmt.Sprintf("（掌握度 %d%%）", m)
			if m < 60 {
				in.Weak = append(in.Weak, n.Name)
			}
		}
		in.Learned = append(in.Learned, label)
		if len(in.Recent) < 4 {
			in.Recent = append(in.Recent, n)
		}
		if academy.ReviewDue(row["learned_on"].Int64(), row["review_on"].Int64(), now) {
			in.Overdue++
		}
		if t := strings.TrimSpace(row["tryit"].String()); t != "" || row["tryit_photo"].String() != "" {
			in.Tryits = append(in.Tryits, n.Name+"："+clipStr(firstNonEmptyStr(t, "拍了照片"), 120))
		}
	}
	evs, err := g.Model("lab_star_event").Ctx(ctx).Where("child_id", c.Id).WhereGT("created_on", now.AddDate(0, 0, -30).Unix()).OrderDesc("id").Limit(12).All()
	if err != nil {
		return nil, err
	}
	for _, e := range evs {
		if e["node"].String() == "project" {
			in.Projects = append(in.Projects, e["challenge"].String()+"："+clipStr(e["thought"].String(), 300))
			continue
		}
		name := e["node"].String()
		if n := academy.NodeOf(e["course"].String(), name); n != nil {
			name = n.Name
		}
		in.Records = append(in.Records, fmt.Sprintf("「%s」%s：%s", name, e["challenge"].String(), clipStr(e["thought"].String(), 300)))
	}
	s, ai := academy.BuildSummary(ctx, in)
	b, _ := json.Marshal(s)
	ts := now.Unix()
	if _, err := g.Model("lab_summary").Ctx(ctx).Data(g.Map{"child_id": c.Id, "content": string(b), "ai": map[bool]int{true: 1, false: 0}[ai], "created_on": ts}).Save(); err != nil {
		return nil, err
	}
	return g.Map{"content": s, "ai": ai, "created_on": ts}, nil
}

func firstNonEmptyStr(xs ...string) string {
	for _, x := range xs {
		if strings.TrimSpace(x) != "" {
			return x
		}
	}
	return ""
}
