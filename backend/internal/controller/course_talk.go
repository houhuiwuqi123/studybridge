package controller

import (
	"fmt"
	"strings"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
	"studybridge/internal/service/course"
	"studybridge/internal/service/llm"
)

// 我的课本「讲一讲」：老师把这一课备成一节白板课（讲稿存下来反复用）、上课时举手提问
//
//	参数都是 child_id、book_id、unit_id、lesson_id（单元页为 0）、from、to（这一课在电子课本里的页码，没有电子课本为 0）

// talkTarget 这一课的讲稿 key 和备课材料
//
//	课里存着原文的（古诗文）用原文；有电子课本的用整理好的那几页（要全部整理好）；都没有就只按课题和知识点讲
func talkTarget(r *ghttp.Request) (string, course.TalkInput, error) {
	ctx := r.Context()
	_, t, s, err := lessonTarget(r)
	if err != nil {
		return "", course.TalkInput{}, err
	}
	if id := r.Get("book_id").Int64(); id > 0 && id != t.Book.Id {
		return "", course.TalkInput{}, resp.Fail("课本和单元对不上")
	}
	in := course.TalkInput{Subject: t.Book.Subject, Edition: t.Book.Edition, Grade: t.Book.Grade, Term: t.Book.Term, BookTitle: t.Book.Title, UnitNo: s.Unit.No, UnitTitle: s.Unit.Title, UnitGoal: s.Unit.Goal, Points: s.Points}
	key := fmt.Sprintf("u:%d", s.Unit.Id)
	if l := s.Lesson; l != nil {
		in.LessonNo, in.LessonTitle, in.LessonKind, in.Author = l.No, l.Title, l.Kind, l.Author
		key = fmt.Sprintf("l:%d", l.Id)
	}
	if s.Lesson != nil && strings.TrimSpace(s.Lesson.Content) != "" {
		in.Material = s.Lesson.Content
	} else {
		f, sha, err := bookFileFor(r)
		if err != nil {
			return "", in, err
		}
		from, to := r.Get("from").Int(), r.Get("to").Int()
		if f != nil && from > 0 && to >= from && to-from <= 40 {
			pages, err := course.Pages(ctx, sha, from, to)
			if err != nil {
				return "", in, err
			}
			done := 0
			for _, p := range pages {
				if p.Status == "done" {
					done++
				}
			}
			if done < to-from+1 {
				return "", in, resp.Fail("这一课的电子课本还没整理好，整理好以后老师才能备课")
			}
			in.Material, in.PageFrom, in.PageTo = course.PagesMaterial(pages), from, to
			key = fmt.Sprintf("d:%s:%d-%d", sha, from, to)
		}
	}
	return fmt.Sprintf("v%d|%s", course.TalkVersion, key), in, nil
}

// CourseLessonTalk GET course/lesson/talk：这一课的讲稿备好了没有（只读，不会去备课）
//
//	status：none 还没备 / working 正在备 / done 备好了（talk）/ failed 上次没备成（error）
func CourseLessonTalk(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	key, _, err := talkTarget(r)
	if err != nil {
		return nil, err
	}
	out := g.Map{"status": "none", "talk": nil, "error": "", "model_ready": modelReady(ctx), "can_draw": llm.ImageProvider(ctx) != nil}
	row, err := course.LoadTalk(ctx, key)
	if err != nil || row == nil {
		return out, err
	}
	out["status"], out["error"] = row.Status, row.Error
	if row.Status == "done" {
		out["talk"] = row.Talk
	}
	return out, nil
}

// CourseLessonTalkMake POST course/lesson/talk/make：备课（第一次上这节课时；regen=true 重新备，只有爸爸妈妈能点）
func CourseLessonTalkMake(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	key, in, err := talkTarget(r)
	if err != nil {
		return nil, err
	}
	regen := r.Get("regen").Bool()
	if regen {
		if err := parentOnly(r, "请爸爸妈妈来让老师重新备课"); err != nil {
			return nil, err
		}
	} else if row, err := course.LoadTalk(ctx, key); err != nil {
		return nil, err
	} else if row != nil && row.Status == "done" && row.Talk != nil {
		return g.Map{"status": "done", "talk": row.Talk}, nil
	}
	if !modelReady(ctx) {
		return nil, resp.Fail("还没有配置大模型：请管理员在「AI 模型管理」里添加并填好 API Key，老师才能备课")
	}
	se := account.Current(r)
	t, err := course.MakeTalk(ctx, key, in, se.User.Id, r.Get("child_id").Int64())
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	return g.Map{"status": "done", "talk": t}, nil
}

// CourseLessonTalkAsk POST course/lesson/talk/ask：上课时举手提问（question；context 是刚才讲到的地方）
func CourseLessonTalkAsk(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	q := strings.TrimSpace(r.Get("question").String())
	if q == "" {
		return nil, resp.Fail("想问什么呀？")
	}
	key, in, err := talkTarget(r)
	if err != nil {
		return nil, err
	}
	var t *course.Talk
	if row, _ := course.LoadTalk(ctx, key); row != nil {
		t = row.Talk
	}
	answer, err := course.AnswerHand(ctx, in, t, r.Get("context").String(), q, r.Get("child_id").Int64())
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	return g.Map{"answer": answer}, nil
}
