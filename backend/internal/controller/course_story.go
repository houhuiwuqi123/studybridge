package controller

import (
	"encoding/json"
	"strings"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/course"
	"studybridge/internal/service/tts"
)

// 课本的图画书故事课（2026-12-07）：大模型把一课写成一个连着的故事，孩子端图画书演出来
//
//	看：登录了就能看（孩子端课本里翻开、管理员预览还没确认的稿子）
//	写、改、确认、导出、导入：要「编辑教材内容」权限（course:manage:edit），只管平台的故事课
//	本地生成 → 预览、确认 → 导出文件 → 生产导入；两边按 教材（版本|学科|年级|学期）+ 单元名 + 课名 对上同一课

// storyBook 按 book_id 取教材并检查能不能看 / 能不能改
func storyBook(r *ghttp.Request, edit bool) (*bookAccess, *course.Book, error) {
	a, err := accessOf(r)
	if err != nil {
		return nil, nil, err
	}
	b, err := bookByID(r.Context(), r.Get("book_id").Int64())
	if err != nil {
		return nil, nil, err
	}
	if b == nil || !a.visible(b) {
		return nil, nil, resp.Fail("教材不存在")
	}
	if edit && !a.manage {
		return nil, nil, resp.Fail("没有编辑故事课的权限")
	}
	return a, b, nil
}

// CourseStoryList GET course/story/list?book_id=：这本教材有故事课的课。能编辑的看到全部（含没写好、没确认的），孩子只看到确认过的
func CourseStoryList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	a, b, err := storyBook(r, false)
	if err != nil {
		return nil, err
	}
	list, err := course.LoadStories(ctx, course.BookKey(b), !a.manage)
	if err != nil {
		return nil, err
	}
	if list == nil {
		list = []course.StoryRow{}
	}
	if !a.manage {
		for i := range list {
			list[i].Scenes, list[i].Notes, list[i].Error, list[i].Model, list[i].HasOutline = "", "", "", "", false
		}
		return g.Map{"list": list, "editable": false}, nil
	}
	key := course.BookKey(b)
	course.FillVoiceStat(ctx, list)
	course.BatchOverlay(ctx, key, list)
	return g.Map{"list": list, "editable": true, "model_ready": modelReady(ctx), "cosy_ready": tts.CosyReady(ctx),
		"batch": g.Map{"story": course.BatchStatus(ctx, key, "story"), "voice": course.BatchStatus(ctx, key, "voice")}}, nil
}

// CourseStoryGet GET course/story/get?id=：一个故事课的脚本（script 是 JSON 字符串）
func CourseStoryGet(r *ghttp.Request) (any, error) {
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	row, err := course.LoadStory(r.Context(), r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	if row == nil || row.Status != "done" || strings.TrimSpace(row.Script) == "" {
		return nil, resp.Fail("这个故事还没写好")
	}
	// 没确认的稿子：能编辑的人直接看；孩子端预览页（登录的是孩子 / 体验账号）要带后台签的限时令牌
	if row.Confirmed != 1 && !a.manage && !course.PreviewOK(r.Context(), row.Id, r.Get("token").String()) {
		return nil, resp.Fail("这个故事还没确认（预览链接过期了的话，回后台再点一次“预览”）")
	}
	if !a.manage {
		row.Outline, row.Notes, row.Scenes, row.Error, row.Model = "", "", "", "", ""
	}
	row.Voice = course.StoryVoiceMap(r.Context(), row.Script)
	return row, nil
}

// CourseStoryVoice POST course/story/voice {id}：把这一课排进声音合成队列（本地语音服务装了 CosyVoice 才行；确认时会自动排）
func CourseStoryVoice(r *ghttp.Request) (any, error) {
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	if !a.manage {
		return nil, resp.Fail("没有编辑故事课的权限")
	}
	var in struct {
		Id int64 `json:"id"`
	}
	if err := json.Unmarshal(r.GetBody(), &in); err != nil || in.Id <= 0 {
		return nil, resp.Fail("参数不对")
	}
	row, err := course.LoadStory(r.Context(), in.Id)
	if err != nil {
		return nil, err
	}
	if row == nil || row.Status != "done" {
		return nil, resp.Fail("这个故事还没写好")
	}
	if err := course.QueueStoryVoice(r.Context(), in.Id); err != nil {
		return nil, resp.Fail(err.Error())
	}
	return course.StoryVoiceStatus(r.Context(), in.Id, row.Script), nil
}

// CourseStoryOutline GET course/story/outline?id=：拆解单（故事没写成也可能有：拆好了、写故事时失败）
func CourseStoryOutline(r *ghttp.Request) (any, error) {
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	if !a.manage {
		return nil, resp.Fail("没有编辑故事课的权限")
	}
	row, err := course.LoadStory(r.Context(), r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	if row == nil || !row.HasOutline {
		return nil, resp.Fail("这一课还没有拆解单")
	}
	return g.Map{"id": row.Id, "outline": row.Outline}, nil
}

// CourseStoryOutlineSave POST course/story/outline/save {id, outline}：改拆解单（JSON 字符串）；下次重新生成故事照它写
func CourseStoryOutlineSave(r *ghttp.Request) (any, error) {
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	if !a.manage {
		return nil, resp.Fail("没有编辑故事课的权限")
	}
	var in struct {
		Id      int64  `json:"id"`
		Outline string `json:"outline"`
	}
	if err := json.Unmarshal(r.GetBody(), &in); err != nil || in.Id <= 0 {
		return nil, resp.Fail("参数不对")
	}
	o, err := course.SaveOutline(r.Context(), in.Id, in.Outline)
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	return g.Map{"id": in.Id, "outline": o}, nil
}

// CourseStoryPreview GET course/story/preview?id=：给还没确认的稿子签一个预览令牌（24 小时内有效），后台“预览”打开孩子端时带上
func CourseStoryPreview(r *ghttp.Request) (any, error) {
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	if !a.manage {
		return nil, resp.Fail("没有编辑故事课的权限")
	}
	id := r.Get("id").Int64()
	row, err := course.LoadStory(r.Context(), id)
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, resp.Fail("故事不存在")
	}
	return g.Map{"id": id, "token": course.PreviewToken(r.Context(), id), "hours": course.PreviewHours}, nil
}

// CourseStoryMake POST course/story/make {book_id, unit_id, lesson_id, redo_outline?, force?}：生成 / 重新生成这一课的故事（后台写几分钟，前端轮询 list）。
// 先拆课本（拆解单）再写故事；已有拆解单的沿用，redo_outline 才重新拆；拆解单说适合白板课的不写（状态 board），force 照样写
func CourseStoryMake(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	a, b, err := storyBook(r, true)
	if err != nil {
		return nil, err
	}
	if !modelReady(ctx) {
		return nil, resp.Fail("还没有配置大模型：请在「AI 模型管理」里添加并填好 API Key")
	}
	t, err := course.Load(ctx, b.Id)
	if err != nil {
		return nil, err
	}
	s := t.Scope(r.Get("unit_id").Int64(), r.Get("lesson_id").Int64())
	if s == nil {
		return nil, resp.Fail("课不存在")
	}
	if course.BatchBusy(ctx, course.BookKey(b)) {
		return nil, resp.Fail("这本书正在一键生成故事，等它做完（或点“停止”）再单独生成")
	}
	in := course.StoryInputOf(b, s)
	id, err := course.MakeStory(ctx, course.BookKey(b), in, course.StoryScenes(ctx), course.StoryAssets(ctx), a.s.User.Id, course.MakeOptions{RedoOutline: r.Get("redo_outline").Bool(), Force: r.Get("force").Bool()})
	if err != nil {
		return nil, err
	}
	return g.Map{"id": id}, nil
}

// CourseStorySave POST course/story/save {id, script?, confirmed?}：手改脚本、上线 / 下线（写好默认就上线）
func CourseStorySave(r *ghttp.Request) (any, error) {
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	if !a.manage {
		return nil, resp.Fail("没有编辑故事课的权限")
	}
	var in struct {
		Id        int64   `json:"id"`
		Script    *string `json:"script"`
		Confirmed *bool   `json:"confirmed"`
	}
	if err := json.Unmarshal(r.GetBody(), &in); err != nil || in.Id <= 0 {
		return nil, resp.Fail("参数不对")
	}
	if err := course.SaveStory(r.Context(), in.Id, in.Script, in.Confirmed); err != nil {
		return nil, resp.Fail(err.Error())
	}
	return course.LoadStory(r.Context(), in.Id)
}

// CourseStoryLearned GET course/story/learned?id=：这一课的“今天我学会了”和每句最多几个字（后台「核对」里的编辑框）
func CourseStoryLearned(r *ghttp.Request) (any, error) {
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	if !a.manage {
		return nil, resp.Fail("没有编辑故事课的权限")
	}
	lines, max, err := course.LearnedOf(r.Context(), r.Get("id").Int64())
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	if lines == nil {
		lines = []string{}
	}
	return g.Map{"lines": lines, "max": max}, nil
}

// CourseStoryLearnedSave POST course/story/learned/save {id, lines}：只换“今天我学会了”（2～3 句），故事别的地方不动；上线的课排进声音队列
func CourseStoryLearnedSave(r *ghttp.Request) (any, error) {
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	if !a.manage {
		return nil, resp.Fail("没有编辑故事课的权限")
	}
	var in struct {
		Id    int64    `json:"id"`
		Lines []string `json:"lines"`
	}
	if err := json.Unmarshal(r.GetBody(), &in); err != nil || in.Id <= 0 {
		return nil, resp.Fail("参数不对")
	}
	if !tts.CosyReady(r.Context()) {
		return nil, resp.Fail("这台服务器没有合成声音的服务，改了孩子会听不到：请在本机改好、合成声音后导出，再到这里导入")
	}
	if _, err := course.SaveLearned(r.Context(), in.Id, in.Lines, true); err != nil {
		return nil, resp.Fail(err.Error())
	}
	return course.LoadStory(r.Context(), in.Id)
}

// CourseStoryLearnedDraft POST course/story/learned/draft {id}：让大模型写“今天我学会了”（不存，编辑框里看过再存）
func CourseStoryLearnedDraft(r *ghttp.Request) (any, error) {
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	if !a.manage {
		return nil, resp.Fail("没有编辑故事课的权限")
	}
	var in struct {
		Id int64 `json:"id"`
	}
	if err := json.Unmarshal(r.GetBody(), &in); err != nil || in.Id <= 0 {
		return nil, resp.Fail("参数不对")
	}
	if !tts.CosyReady(r.Context()) {
		return nil, resp.Fail("这台服务器没有合成声音的服务，改了孩子会听不到：请在本机改好、合成声音后导出，再到这里导入")
	}
	lines, err := course.DraftLearned(r.Context(), in.Id)
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	return g.Map{"lines": lines}, nil
}

// CourseStoryExport GET course/story/export?book_id=：导出这本教材确认过的故事课（前端存成文件）
func CourseStoryExport(r *ghttp.Request) (any, error) {
	_, b, err := storyBook(r, true)
	if err != nil {
		return nil, err
	}
	return course.ExportStories(r.Context(), b)
}

// CourseStoryImport POST course/story/import {book_id, file}：把导出的文件导进这本教材（学科、年级、学期要对得上）
func CourseStoryImport(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	var in struct {
		BookId int64            `json:"book_id"`
		File   course.StoryFile `json:"file"`
	}
	if err := json.Unmarshal(r.GetBody(), &in); err != nil {
		return nil, resp.Fail("导入的文件格式不对")
	}
	r.SetParam("book_id", in.BookId)
	a, b, err := storyBook(r, true)
	if err != nil {
		return nil, err
	}
	fb := in.File.Book
	if fb.Subject != b.Subject || fb.Grade != b.Grade || fb.Term != b.Term {
		return nil, resp.Fail("文件里是「" + fb.Title + "」，和现在选的教材对不上（学科、年级、学期要一样）")
	}
	t, err := course.Load(ctx, b.Id)
	if err != nil {
		return nil, err
	}
	res, err := course.ImportStories(ctx, b, t, &in.File, a.s.User.Id)
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	return res, nil
}

// CourseStoryBatch POST course/story/batch {book_id, what: story|voice}：一键生成故事 / 一键合成声音。
// 后端另起一个命令行进程（studybridge story-batch）一课一课做，网页照常用；进度在 list 的 batch 里
func CourseStoryBatch(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	_, b, err := storyBook(r, true)
	if err != nil {
		return nil, err
	}
	what := r.Get("what").String()
	if what == "story" && !modelReady(ctx) {
		return nil, resp.Fail("还没有配置大模型：请在「AI 模型管理」里添加并填好 API Key")
	}
	st, err := course.StartBatch(ctx, b, what)
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	return st, nil
}

// CourseStoryBatchStop POST course/story/batch/stop {book_id, what}：停下一键任务（写完 / 合成完手上这一点就停，下次点接着做）
func CourseStoryBatchStop(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	_, b, err := storyBook(r, true)
	if err != nil {
		return nil, err
	}
	if err := course.StopBatch(ctx, course.BookKey(b), r.Get("what").String()); err != nil {
		return nil, resp.Fail(err.Error())
	}
	return g.Map{"ok": true}, nil
}
