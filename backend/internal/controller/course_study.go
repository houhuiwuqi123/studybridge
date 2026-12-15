package controller

import (
	"context"
	"encoding/json"
	"errors"
	"time"
	"unicode/utf8"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
	"studybridge/internal/service/course"
	"studybridge/internal/service/llm"
)

// 我的课本：学习页（知识总结 + 注意事项 + 知识关联）、练习页、学习页内容的异步整理

// lessonTarget 取 child_id / unit_id / lesson_id 对应的孩子、教材和这一课的范围
func lessonTarget(r *ghttp.Request) (*account.Child, *course.Tree, *course.Scope, error) {
	ctx := r.Context()
	// 管理员不选孩子看课本：没有孩子（c 为 nil）
	var c *account.Child
	if !staffView(r) {
		var err error
		if c, err = account.ChildOr404(r, r.Get("child_id").Int64()); err != nil {
			return nil, nil, nil, err
		}
	}
	b, err := bookOfUnit(ctx, r.Get("unit_id").Int64())
	if err != nil {
		return nil, nil, nil, err
	}
	if b == nil {
		return nil, nil, nil, resp.Fail("单元不存在")
	}
	t, err := course.Load(ctx, b.Id)
	if err != nil {
		return nil, nil, nil, err
	}
	s := t.Scope(r.Get("unit_id").Int64(), r.Get("lesson_id").Int64())
	if s == nil {
		return nil, nil, nil, resp.Fail("课不存在")
	}
	return c, t, s, nil
}

// lessonKeyOf 课 id；单元页用单元 id 取负数
func lessonKeyOf(r *ghttp.Request) int64 {
	if id := r.Get("lesson_id").Int64(); id > 0 {
		return id
	}
	return -r.Get("unit_id").Int64()
}

// CourseLessonGuide GET course/lesson/guide
func CourseLessonGuide(r *ghttp.Request) (any, error) {
	_, t, s, err := lessonTarget(r)
	if err != nil {
		return nil, err
	}
	return t.Guide(s), nil
}

// enSentencesOf 英语单元的课文句子（出跟读题用）
func enSentencesOf(ctx context.Context, unitID int64) []course.Sentence {
	var out []course.Sentence
	for _, x := range enSentencesForUnit(ctx, unitID) {
		out = append(out, course.Sentence{En: x.En, Zh: x.Zh})
	}
	return out
}

func questionsByIDs(ctx context.Context, ids []int64) ([]course.Question, error) {
	var list []course.Question
	if len(ids) == 0 {
		return list, nil
	}
	if err := g.Model("question").Ctx(ctx).WhereIn("id", ids).Scan(&list); err != nil {
		return nil, err
	}
	pos := map[int64]int{}
	for i, id := range ids {
		pos[id] = i
	}
	out := make([]course.Question, len(ids))
	n := 0
	for _, x := range list {
		if x.Options == nil {
			x.Options = []string{}
		}
		if x.Answer == nil {
			x.Answer = []string{}
		}
		out[pos[x.Id]] = x
		n++
	}
	if n != len(ids) {
		return nil, nil // 有题被删了：重新出
	}
	return out, nil
}

// lessonQuestionSet 这一课当前的那套题：同一课的题目留着（错题本要按题目找回来），电子课本文字变了、老师重新备课了就重新出
//
//	talk 是讲一讲里老师出的作业题（排在前面），talkBuilt 是那份讲稿的备课时间
func lessonQuestionSet(ctx context.Context, key int64, s *course.Scope, text string, talk []course.Question, talkBuilt int64, regen bool) ([]course.Question, error) {
	sig := utf8.RuneCountInString(text) + int(talkBuilt%100000)*10000
	if !regen {
		row, err := g.Model("course_lesson_qset").Ctx(ctx).Where("lesson_key", key).One()
		if err != nil {
			return nil, err
		}
		if !row.IsEmpty() && row["sig"].Int() == sig {
			var ids []int64
			_ = json.Unmarshal([]byte(row["question_ids"].String()), &ids)
			if qs, err := questionsByIDs(ctx, ids); err != nil || qs != nil {
				return qs, err
			}
		}
	}
	made := append(append([]course.Question{}, talk...), course.LessonQuestions(course.LessonInput{Scope: s, EnSentences: enSentencesOf(ctx, s.Unit.Id), Text: text})...)
	qs, err := insertQuestions(ctx, nil, made, 0, key)
	if err != nil {
		return nil, err
	}
	ids := make([]int64, 0, len(qs))
	for _, x := range qs {
		ids = append(ids, x.Id)
	}
	_, err = g.Model("course_lesson_qset").Ctx(ctx).Data(g.Map{"lesson_key": key, "sig": sig, "question_ids": jsonStr(ids), "created_on": time.Now().Unix()}).Save()
	return qs, err
}

func lastPractice(ctx context.Context, childID, key int64) (g.Map, error) {
	row, err := g.Model("course_lesson_practice").Ctx(ctx).Fields("score, stars, correct, total, created_on").Where("child_id", childID).Where("lesson_key", key).OrderDesc("id").One()
	if err != nil || row.IsEmpty() {
		return nil, err
	}
	return row.Map(), nil
}

// CourseLessonPractice POST course/lesson/practice：text 是从电子课本读出的这一课文字（有的话用来出朗读、造句题）
func CourseLessonPractice(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, _, s, err := lessonTarget(r)
	if err != nil {
		return nil, err
	}
	key := lessonKeyOf(r)
	text := r.Get("text").String()
	if utf8.RuneCountInString(text) > 6000 {
		text = string([]rune(text)[:6000])
	}
	talk, built := talkQuestions(r)
	qs, err := lessonQuestionSet(ctx, key, s, text, talk, built, false)
	if err != nil {
		return nil, err
	}
	var last g.Map
	if c != nil {
		if last, err = lastPractice(ctx, c.Id, key); err != nil {
			return nil, err
		}
	}
	if qs == nil {
		qs = []course.Question{}
	}
	return g.Map{"questions": qs, "last": last, "talk": len(talk)}, nil
}

// talkQuestions 这一课讲一讲里老师出的作业题（还没备课、拿不到讲稿时为空）
//
//	要带 book_id、from、to（同讲一讲），才知道是哪一份讲稿
func talkQuestions(r *ghttp.Request) ([]course.Question, int64) {
	if r.Get("book_id").Int64() == 0 {
		return nil, 0
	}
	key, in, err := talkTarget(r)
	if err != nil {
		return nil, 0
	}
	row, err := course.LoadTalk(r.Context(), key)
	if err != nil || row == nil || row.Status != "done" || row.Talk == nil {
		return nil, 0
	}
	return row.Talk.Questions(in.Subject == "english"), row.Talk.BuiltOn
}

// addWrong 答错的题进错题本（已有的累计次数并重新标成待复习）
func addWrong(ctx context.Context, childID, questionID int64, answer string) error {
	now := time.Now().Unix()
	n, err := g.Model("wrong_book").Ctx(ctx).Where("child_id", childID).Where("question_id", questionID).
		Data(g.Map{"wrong_count": gdb.Raw("wrong_count + 1"), "status": 0, "last_answer": clipStr(answer, 1000), "last_wrong_on": now, "mastered_on": 0}).UpdateAndGetAffected()
	if err != nil || n > 0 {
		return err
	}
	_, err = g.Model("wrong_book").Ctx(ctx).Data(g.Map{"child_id": childID, "question_id": questionID, "last_answer": clipStr(answer, 1000), "wrong_count": 1, "status": 0, "last_wrong_on": now}).InsertIgnore()
	return err
}

// CourseLessonPracticeSubmit POST course/lesson/practice/submit：后端复核判分，答错的进错题本；保留分数和星级
func CourseLessonPracticeSubmit(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	// 管理员不选孩子试做：照样判分，不记成绩、不进错题本
	staff := staffView(r)
	var c *account.Child
	if !staff {
		var err error
		if c, err = account.ChildOr404(r, r.Get("child_id").Int64()); err != nil {
			return nil, err
		}
	}
	key := lessonKeyOf(r)
	row, err := g.Model("course_lesson_qset").Ctx(ctx).Where("lesson_key", key).One()
	if err != nil {
		return nil, err
	}
	var ids []int64
	if !row.IsEmpty() {
		_ = json.Unmarshal([]byte(row["question_ids"].String()), &ids)
	}
	qs, err := questionsByIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	if len(qs) == 0 {
		return nil, resp.Fail("题目已经过期，请重新打开练习")
	}
	var answers []course.Answer
	if err := r.Get("answers").Scan(&answers); err != nil {
		return nil, resp.Fail("答案格式不对")
	}
	score, correct, ok, got := course.Grade(qs, answers)
	now := time.Now().Unix()
	if staff {
		return g.Map{"score": score, "stars": course.StarsOf(score), "correct": correct, "total": len(qs), "created_on": now, "wrong_added": 0}, nil
	}
	wrongAdded := 0
	for _, x := range qs {
		if a, has := got[x.Id]; has && !ok[x.Id] {
			if err := addWrong(ctx, c.Id, x.Id, a.Answer); err != nil {
				return nil, err
			}
			wrongAdded++
		}
	}
	rec := g.Map{"child_id": c.Id, "lesson_key": key, "score": score, "stars": course.StarsOf(score), "correct": correct, "total": len(qs), "minutes": max(0, min(600, r.Get("minutes").Int())), "created_on": now}
	if _, err := g.Model("course_lesson_practice").Ctx(ctx).Data(rec).Insert(); err != nil {
		return nil, err
	}
	return g.Map{"score": score, "stars": course.StarsOf(score), "correct": correct, "total": len(qs), "created_on": now, "wrong_added": wrongAdded}, nil
}

// ---------------------------------------------------------------- 电子课本 AI 整理（每份文件每一页只整理一次）

// bookFileFor 当前账号能看的孩子 + 这本书的家庭电子课本 + 它的内容指纹
func bookFileFor(r *ghttp.Request) (*bookFileRow, string, error) {
	fam, err := familyForRead(r)
	if err != nil {
		return nil, "", err
	}
	f, err := bookFileOf(r.Context(), fam, r.Get("book_id").Int64())
	if err != nil {
		return nil, "", err
	}
	if f == nil {
		return nil, "", nil
	}
	sha, err := fileSha(r.Context(), f)
	return f, sha, err
}

func docState(ctx context.Context, sha string) (g.Map, error) {
	out := g.Map{"status": "none", "total": 0, "done": 0, "failed": 0, "pages": g.Map{}, "model_ready": modelReady(ctx)}
	if sha == "" {
		return out, nil
	}
	doc, err := g.Model("course_doc").Ctx(ctx).Where("sha256", sha).One()
	if err != nil {
		return nil, err
	}
	if doc.IsEmpty() {
		return out, nil
	}
	pages := g.Map{}
	if rows, err := g.Model("course_doc_page").Ctx(ctx).Fields("page, status").Where("sha256", sha).All(); err == nil {
		for _, x := range rows {
			pages[x["page"].String()] = x["status"].String()
		}
	}
	out["status"], out["total"], out["done"], out["failed"], out["pages"], out["finished_on"] = doc["status"].String(), doc["total"].Int(), doc["done"].Int(), doc["failed"].Int(), pages, doc["finished_on"].Int64()
	return out, nil
}

func modelReady(ctx context.Context) bool {
	_, err := llm.Pick(ctx, 0)
	return err == nil
}

// CourseBookDoc GET course/book/doc：这本书的电子课本整理到哪儿了（每一页的状态）
func CourseBookDoc(r *ghttp.Request) (any, error) {
	_, sha, err := bookFileFor(r)
	if err != nil {
		return nil, err
	}
	return docState(r.Context(), sha)
}

// CourseBookOrganize POST course/book/organize：整本交给 AI 整理（家长 / 管理员）。浏览器读出每一页的文字一起交上来；
// 整理过的页直接跳过，不会重复调用大模型
func CourseBookOrganize(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := parentOnly(r, "请爸爸妈妈来整理电子课本"); err != nil {
		return nil, err
	}
	f, sha, err := bookFileFor(r)
	if err != nil {
		return nil, err
	}
	if f == nil {
		return nil, resp.Fail("还没有上传电子课本")
	}
	if !modelReady(ctx) {
		return nil, resp.Fail("还没有配置大模型：请管理员在「AI 模型管理」里添加并填好 API Key，再来整理（没整理前课本只能看原页）")
	}
	var pages []course.PageInput
	if err := r.Get("pages").Scan(&pages); err != nil {
		return nil, resp.Fail("参数不对")
	}
	if len(pages) > 400 {
		return nil, resp.Fail("一次最多交 400 页")
	}
	n, err := course.Organize(ctx, sha, f.PageCount, account.Current(r).User.Id, pages)
	if errors.Is(err, course.ErrOrganized) {
		st, _ := docState(ctx, sha)
		if st != nil {
			st["queued"] = 0
			return st, nil
		}
		return nil, resp.Fail(err.Error())
	}
	if err != nil {
		return nil, err
	}
	st, err := docState(ctx, sha)
	if st != nil {
		st["queued"] = n
	}
	return st, err
}

// CourseLessonContent GET course/lesson/content?child_id&book_id&from&to：这一课（PDF 第 from~to 页）的学习页内容
//
//	done 全部页都整理好了（content 是拼好的）/ working 还在整理 / failed 有页整理失败 / none 还没整理
func CourseLessonContent(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	f, sha, err := bookFileFor(r)
	if err != nil {
		return nil, err
	}
	from, to := r.Get("from").Int(), r.Get("to").Int()
	out := g.Map{"status": "none", "content": nil}
	if f == nil || from <= 0 || to < from || to-from > 40 {
		return out, nil
	}
	pages, err := course.Pages(ctx, sha, from, to)
	if err != nil {
		return nil, err
	}
	done, working, failed := 0, 0, 0
	for _, p := range pages {
		switch p.Status {
		case "done":
			done++
		case "queued", "running":
			working++
		case "failed":
			failed++
		}
	}
	total := to - from + 1
	switch {
	case done == total:
		out["status"], out["content"] = "done", course.Merge(pages)
	case working > 0:
		out["status"] = "working"
	case failed > 0:
		out["status"] = "failed"
	}
	out["done"], out["total"] = done, total
	return out, nil
}
