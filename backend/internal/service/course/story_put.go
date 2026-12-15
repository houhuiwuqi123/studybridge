package course

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"
)

// PutStory 存一课在本地写好的故事（2026-12-13：故事由 Claude Code 在本地写，不调大模型接口），存好直接上线（和后台生成的一样，不用确认）。
//
//	script 是故事课脚本 JSON（格式见 web/src/book/types.ts 的 PopLesson）；art 可以只写素材库的 key 列表（["kid-panda", ...]），这里换成 art 表
//	和大模型写的一样过一遍程序核对（数学、每页动手），结果记在 notes；outline 有就一起存（拆解单）
func PutStory(ctx context.Context, bookID int64, unitTitle, lessonTitle string, script, outline []byte, model string) (*StoryRow, []StoryNote, error) {
	t, err := Load(ctx, bookID)
	if err != nil {
		return nil, nil, err
	}
	if t == nil || t.Book == nil {
		return nil, nil, errors.New("教材不存在")
	}
	var scope *Scope
	for _, s := range StoryTargets(t) {
		lt := ""
		if s.Lesson != nil {
			lt = s.Lesson.Title
		}
		if s.Unit.Title == unitTitle && lt == lessonTitle {
			scope = s
		}
	}
	if scope == nil {
		return nil, nil, fmt.Errorf("这本书里没有「%s · %s」（单元名、课名要和课程库里一样；单元没有课时课名写空）", unitTitle, lessonTitle)
	}
	var m map[string]any
	if err := json.Unmarshal(script, &m); err != nil {
		return nil, nil, fmt.Errorf("脚本不是正确的 JSON：%w", err)
	}
	if sp, _ := m["spreads"].([]any); len(sp) == 0 {
		return nil, nil, errors.New("脚本里没有 spreads（故事的页）")
	}
	// art 写成 key 列表：从素材库换成 art 表
	if keys, ok := m["art"].([]any); ok {
		var ks []string
		for _, k := range keys {
			if s, ok := k.(string); ok {
				ks = append(ks, s)
			}
		}
		tbl, err := ArtTable(ctx, ks)
		if err != nil {
			return nil, nil, err
		}
		m["art"] = tbl
	}
	b, _ := json.Marshal(m)
	out, notes := checkStory(string(b), t.Book.Subject)
	title, _ := m["title"].(string)
	key := BookKey(t.Book)
	if BatchBusy(ctx, key) {
		return nil, nil, errors.New("这本书正在一键生成故事，先停下再存")
	}
	now := time.Now().Unix()
	data := g.Map{"status": "done", "error": "", "script": out, "notes": notesJSON(notes), "title": clip(strings.TrimSpace(title), 190), "model": clip(model, 80), "confirmed": 1, "modified_on": now}
	if len(outline) > 0 {
		if !json.Valid(outline) {
			return nil, nil, errors.New("拆解单不是正确的 JSON")
		}
		data["outline"] = string(outline)
	}
	row, err := storyRowOf(ctx, key, unitTitle, lessonTitle)
	if err != nil {
		return nil, nil, err
	}
	if row != nil {
		_, err = g.Model("course_story").Ctx(ctx).Where("id", row.Id).Data(data).Update()
	} else {
		data["book_key"], data["unit_title"], data["lesson_title"], data["created_on"] = key, unitTitle, lessonTitle, now
		_, err = g.Model("course_story").Ctx(ctx).Data(data).Insert()
	}
	if err != nil {
		return nil, nil, err
	}
	row, err = storyRowOf(ctx, key, unitTitle, lessonTitle)
	return row, notes, err
}
