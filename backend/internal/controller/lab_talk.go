package controller

import (
	"context"
	"strings"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/academy"
	"studybridge/internal/service/account"
	"studybridge/internal/service/course"
	"studybridge/internal/service/llm"
)

// 星辰学院「学一学」：每颗知识星按年级段（一二 / 三四 / 五六年级）备一节白板课，讲稿存在 course_talk 反复用
//
//	参数都是 child_id、course、node；年级段按孩子的年级算

type starTalkTarget struct {
	key    string
	course string
	node   *academy.Node
	band   string
	child  *account.Child
}

func starTalkOf(r *ghttp.Request) (*starTalkTarget, error) {
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	co := r.Get("course").String()
	n, err := nodeOr404(co, r.Get("node").String())
	if err != nil {
		return nil, err
	}
	band := academy.Band(c.Grade)
	return &starTalkTarget{key: academy.TalkKey(co, n.Id, band), course: co, node: n, band: band, child: c}, nil
}

// LabStarTalk GET lab/star/talk：这颗星的讲稿备好了没有（只读）
//
//	status：none 还没备 / working 正在备 / done 备好了（talk）/ failed 上次没备成（error）
func LabStarTalk(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	t, err := starTalkOf(r)
	if err != nil {
		return nil, err
	}
	out := g.Map{"status": "none", "talk": nil, "error": "", "model_ready": modelReady(ctx), "can_draw": llm.ImageProvider(ctx) != nil, "band": t.band}
	row, err := course.LoadTalk(ctx, t.key)
	if err != nil || row == nil {
		return out, err
	}
	out["status"], out["error"] = row.Status, row.Error
	if row.Status == "done" {
		out["talk"] = row.Talk
	}
	return out, nil
}

// LabStarTalkMake POST lab/star/talk/make：备课（这个年级段第一次学这颗星时；regen=true 重新备，只有爸爸妈妈能点）
func LabStarTalkMake(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	t, err := starTalkOf(r)
	if err != nil {
		return nil, err
	}
	if r.Get("regen").Bool() {
		if err := parentOnly(r, "请爸爸妈妈来让老师重新备课"); err != nil {
			return nil, err
		}
	} else if row, err := course.LoadTalk(ctx, t.key); err != nil {
		return nil, err
	} else if row != nil && row.Status == "done" && row.Talk != nil {
		return g.Map{"status": "done", "talk": row.Talk}, nil
	}
	if !modelReady(ctx) {
		return nil, resp.Fail("还没有配置大模型：请管理员在「AI 模型管理」里添加并填好 API Key，老师才能备课")
	}
	se := account.Current(r)
	talk, err := course.MakeTalkWith(ctx, t.key, se.User.Id, t.child.Id, func(ctx2 context.Context) (*course.Talk, string, error) {
		return academy.BuildTalk(ctx2, t.course, t.node, t.band, t.child.Id)
	})
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	return g.Map{"status": "done", "talk": talk}, nil
}

// LabStarTalkAsk POST lab/star/talk/ask：上课时举手提问（question；context 是刚才讲到的地方）
func LabStarTalkAsk(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	q := strings.TrimSpace(r.Get("question").String())
	if q == "" {
		return nil, resp.Fail("想问什么呀？")
	}
	t, err := starTalkOf(r)
	if err != nil {
		return nil, err
	}
	var talk *course.Talk
	if row, _ := course.LoadTalk(ctx, t.key); row != nil {
		talk = row.Talk
	}
	in := course.TalkInput{Subject: "academy", BookTitle: "星辰学院·" + courseName(t.course), LessonTitle: t.node.Name, Grade: academy.BandGrade(t.band)}
	answer, err := course.AnswerHand(ctx, in, talk, r.Get("context").String(), q, t.child.Id)
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	return g.Map{"answer": answer}, nil
}

// LabAiMentor POST lab/ai/mentor {child_id, course, node, scene, task, plan, followup?, reply?}
//
//	第一轮（没有 reply）：导师看方案，回 praise + checks + followup；第二轮：看孩子对追问的回应，回 wrap
//	retry=true 是写得太敷衍，请孩子再写一次（前端最多要求重写两次，之后照样放行）
func LabAiMentor(r *ghttp.Request) (any, error) {
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	co := r.Get("course").String()
	n, err := nodeOr404(co, r.Get("node").String())
	if err != nil {
		return nil, err
	}
	plan := strings.TrimSpace(r.Get("plan").String())
	if plan == "" {
		return nil, resp.Fail("先写下你的办法")
	}
	return academy.Mentor(r.Context(), academy.MentorInput{
		Course: co, Node: n, Grade: c.Grade,
		Scene: clipStr(r.Get("scene").String(), 400), Task: clipStr(r.Get("task").String(), 300),
		Plan: clipStr(plan, 800), Followup: clipStr(r.Get("followup").String(), 200), Reply: clipStr(strings.TrimSpace(r.Get("reply").String()), 500),
		ChildID: c.Id,
	})
}
