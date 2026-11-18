package controller

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
	"studybridge/internal/service/llm"
	"studybridge/internal/service/story"
	"studybridge/internal/service/study"
)

// 故事馆：孩子端（大厅、阅读、开放讨论、图鉴）、管理端（故事、历史大事、阅读记录）、内容自动化

type storyRec struct {
	Id        int64            `json:"id"`
	Category  string           `json:"category"`
	Region    string           `json:"region"`
	Era       string           `json:"era"`
	Year      *int             `json:"year"`
	YearLabel string           `json:"year_label"`
	Place     string           `json:"place"`
	Lon       *float64         `json:"lon"`
	Lat       *float64         `json:"lat"`
	Route     [][2]float64     `json:"route"`
	Title     string           `json:"title"`
	Cover     string           `json:"cover"`
	Summary   string           `json:"summary"`
	Source    string           `json:"source"`
	GradeMin  int              `json:"grade_min"`
	GradeMax  int              `json:"grade_max"`
	Minutes   int              `json:"minutes"`
	Points    int              `json:"points"`
	Tags      []string         `json:"tags"`
	Segments  []map[string]any `json:"segments"`
	Creature  map[string]any   `json:"creature"`
	Status    int              `json:"status"`
	ReadCount int              `json:"read_count"`
	CreatedOn int64            `json:"created_on"`
}

func (s *storyRec) TimeKey() (string, *int, int64) { return s.Era, s.Year, s.Id }

func scanStories(ctx context.Context, m *gdb.Model) ([]*storyRec, error) {
	var list []*storyRec
	if err := m.Ctx(ctx).Scan(&list); err != nil {
		return nil, err
	}
	for _, s := range list {
		if s.Route == nil {
			s.Route = [][2]float64{}
		}
		if s.Tags == nil {
			s.Tags = []string{}
		}
		if s.Segments == nil {
			s.Segments = []map[string]any{}
		}
		if len(s.Creature) == 0 {
			s.Creature = nil
		}
	}
	story.SortTimeline(list)
	return list, nil
}

// storyItem 列表项（不含正文）
func storyItem(s *storyRec) g.Map {
	raw, _ := json.Marshal(s)
	m := g.Map{}
	_ = json.Unmarshal(raw, &m)
	delete(m, "segments")
	q := 0
	for _, seg := range s.Segments {
		if seg["question"] != nil {
			q++
		}
	}
	m["segment_count"], m["question_count"] = len(s.Segments), q
	return m
}

type eventRec struct {
	Id        int64        `json:"id"`
	Region    string       `json:"region"`
	Era       string       `json:"era"`
	Year      *int         `json:"year"`
	YearLabel string       `json:"year_label"`
	Emoji     string       `json:"emoji"`
	Title     string       `json:"title"`
	Desc      string       `json:"desc"`
	Place     string       `json:"place"`
	Lon       *float64     `json:"lon"`
	Lat       *float64     `json:"lat"`
	Route     [][2]float64 `json:"route"`
	Status    int          `json:"status"`
	CreatedOn int64        `json:"created_on"`
}

func (e *eventRec) TimeKey() (string, *int, int64) { return e.Era, e.Year, e.Id }

func scanEvents(ctx context.Context, m *gdb.Model) ([]*eventRec, error) {
	var list []*eventRec
	if err := m.Ctx(ctx).Scan(&list); err != nil {
		return nil, err
	}
	for _, e := range list {
		if e.Route == nil {
			e.Route = [][2]float64{}
		}
	}
	story.SortTimeline(list)
	return list, nil
}

func storyOr404(ctx context.Context, id int64) (*storyRec, error) {
	list, err := scanStories(ctx, g.Model("story").Where("id", id))
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, resp.Fail("故事不存在")
	}
	return list[0], nil
}

// ---------------------------------------------------------------- 孩子端

// StoryHall GET story/hall：上架的故事（按时间轴）、今日推荐、历史大事、统计
func StoryHall(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	list, err := scanStories(ctx, g.Model("story").Where("status", 1))
	if err != nil {
		return nil, err
	}
	reads := map[int64]int64{}
	if rows, err := g.Model("story_read").Ctx(ctx).Fields("story_id, MAX(created_on) last").Where("child_id", c.Id).Group("story_id").All(); err == nil {
		for _, x := range rows {
			reads[x["story_id"].Int64()] = x["last"].Int64()
		}
	}
	items := []g.Map{}
	var fit []g.Map
	var firstUnread g.Map
	read, creatures, creatureTotal := 0, 0, 0
	for _, s := range list {
		m := storyItem(s)
		m["read"], m["read_on"] = reads[s.Id] > 0, reads[s.Id]
		items = append(items, m)
		if reads[s.Id] > 0 {
			read++
		} else {
			if firstUnread == nil {
				firstUnread = m
			}
			if c.Grade >= s.GradeMin && c.Grade <= s.GradeMax {
				fit = append(fit, m)
			}
		}
		if s.Creature != nil {
			creatureTotal++
			if reads[s.Id] > 0 {
				creatures++
			}
		}
	}
	var today any
	if len(fit) > 0 {
		today = fit[time.Now().Day()%len(fit)]
	} else if firstUnread != nil {
		today = firstUnread
	}
	events, err := scanEvents(ctx, g.Model("history_event").Where("status", 1))
	if err != nil {
		return nil, err
	}
	return g.Map{"list": items, "today": today, "events": events, "stats": g.Map{"read": read, "total": len(items), "creatures": creatures, "creature_total": creatureTotal}}, nil
}

// StoryDetail GET story/detail：孩子只能看上架的；管理端能看全部
func StoryDetail(r *ghttp.Request) (any, error) {
	s, err := storyOr404(r.Context(), r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	if s.Status != 1 && !account.HasPerm(r.Context(), account.Current(r), "story:manage:list") {
		return nil, resp.Fail("故事不存在")
	}
	return s, nil
}

// StoryCreatures GET story/creatures：异兽图鉴（读完解锁）
func StoryCreatures(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	list, err := scanStories(ctx, g.Model("story").Where("status", 1).Where("has_creature", 1))
	if err != nil {
		return nil, err
	}
	first := map[int64]int64{}
	if rows, err := g.Model("story_read").Ctx(ctx).Fields("story_id, MIN(created_on) first").Where("child_id", c.Id).Group("story_id").All(); err == nil {
		for _, x := range rows {
			first[x["story_id"].Int64()] = x["first"].Int64()
		}
	}
	out := []g.Map{}
	for _, s := range list {
		m := g.Map{}
		for k, v := range s.Creature {
			m[k] = v
		}
		m["story_id"], m["story_title"], m["unlocked"], m["unlocked_on"] = s.Id, s.Title, first[s.Id] > 0, first[s.Id]
		out = append(out, m)
	}
	return out, nil
}

// StoryDiscuss POST story/discuss：开放讨论，学习助手回应孩子的想法
func StoryDiscuss(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	s, err := storyOr404(ctx, r.Get("story_id").Int64())
	if err != nil {
		return nil, err
	}
	prompt, answer := r.Get("prompt").String(), strings.TrimSpace(r.Get("answer").String())
	if answer == "" {
		return nil, resp.Fail("说说你的想法吧")
	}
	hint := ""
	for _, seg := range s.Segments {
		if q, ok := seg["question"].(map[string]any); ok && g.NewVar(q["prompt"]).String() == prompt {
			hint = g.NewVar(q["ai_hint"]).String()
		}
	}
	return g.Map{"reply": story.Discuss(ctx, c.Id, s.Title, prompt, answer, hint)}, nil
}

// StoryFinish POST story/finish：后端按答案复核（因果 / 推理算正确率，预测记猜中数），第一次读完加积分、解锁图鉴、检查勋章
func StoryFinish(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	s, err := storyOr404(ctx, r.Get("story_id").Int64())
	if err != nil {
		return nil, err
	}
	var answers []struct {
		Segment int `json:"segment"`
		Choice  int `json:"choice"`
	}
	_ = r.Get("answers").Scan(&answers)
	correct, total, predicted := 0, 0, 0
	for _, a := range answers {
		if a.Segment < 0 || a.Segment >= len(s.Segments) {
			continue
		}
		q, ok := s.Segments[a.Segment]["question"].(map[string]any)
		if !ok {
			continue
		}
		kind, ans := g.NewVar(q["kind"]).String(), g.NewVar(q["answer"]).Int()
		switch kind {
		case "predict":
			if a.Choice == ans {
				predicted++
			}
		case "why", "logic":
			total++
			if a.Choice == ans {
				correct++
			}
		}
	}
	var thoughts []map[string]string
	_ = r.Get("thoughts").Scan(&thoughts)
	for _, t := range thoughts {
		for k, v := range t {
			t[k] = clipStr(v, 500)
		}
	}
	if thoughts == nil {
		thoughts = []map[string]string{}
	}
	n, err := g.Model("story_read").Ctx(ctx).Where("child_id", c.Id).Where("story_id", s.Id).Count()
	if err != nil {
		return nil, err
	}
	first := n == 0
	points := 0
	if first {
		points = s.Points
	}
	if _, err := g.Model("story_read").Ctx(ctx).Data(g.Map{"child_id": c.Id, "story_id": s.Id, "correct": correct, "total": total, "predicted": predicted, "thoughts": jsonStr(thoughts),
		"minutes": max(0, min(r.Get("minutes").Int(), 120)), "points": points, "created_on": time.Now().Unix()}).Insert(); err != nil {
		return nil, err
	}
	_, _ = g.Model("story").Ctx(ctx).Where("id", s.Id).Data(g.Map{"read_count": gdb.Raw("read_count + 1")}).Update()
	if err := study.AddPoints(ctx, c.Id, points); err != nil {
		return nil, err
	}
	var creature any
	if first && s.Creature != nil {
		creature = s.Creature
	}
	return g.Map{"points": points, "first_time": first, "correct": correct, "total": total, "creature": creature, "new_badges": study.AutoAward(ctx, c.Id)}, nil
}

// ---------------------------------------------------------------- 管理

// StoryList GET story/list
func StoryList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "story:manage:list"); err != nil {
		return nil, err
	}
	m := g.Model("story").Safe()
	if v := r.Get("keyword").String(); v != "" {
		m = m.Where(m.Builder().WhereLike("title", "%"+v+"%").WhereOrLike("summary", "%"+v+"%"))
	}
	for _, k := range []string{"category", "region", "era"} {
		if v := r.Get(k).String(); v != "" {
			m = m.Where(k, v)
		}
	}
	if v := r.Get("status"); v.String() != "" {
		m = m.Where("status", v.Int())
	}
	list, err := scanStories(ctx, m)
	if err != nil {
		return nil, err
	}
	items := make([]g.Map, 0, len(list))
	for _, s := range list {
		items = append(items, storyItem(s))
	}
	page, size := pageArgs(r)
	from, to := min((page-1)*size, len(items)), min(page*size, len(items))
	return resp.Page(append([]g.Map{}, items[from:to]...), page, size, len(items)), nil
}

func storyFromReq(r *ghttp.Request) (g.Map, error) {
	s := r.GetMap()
	cat, region, era := g.NewVar(s["category"]).String(), g.NewVar(s["region"]).String(), g.NewVar(s["era"]).String()
	if _, ok := story.Categories[cat]; !ok {
		return nil, resp.Fail("请选择故事类型")
	}
	if strings.TrimSpace(g.NewVar(s["title"]).String()) == "" {
		return nil, resp.Fail("请填写标题")
	}
	row := story.StoryRow(s)
	row["region"], row["era"] = region, era
	if region != "world" {
		row["region"] = "cn"
	}
	if era == "" {
		row["era"] = "axial"
	}
	return row, nil
}

func StoryAdd(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "story:manage:add"); err != nil {
		return nil, err
	}
	row, err := storyFromReq(r)
	if err != nil {
		return nil, err
	}
	row["created_on"] = time.Now().Unix()
	id, err := g.Model("story").Ctx(r.Context()).Data(row).InsertAndGetId()
	return g.Map{"id": id}, err
}

func StoryEdit(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "story:manage:edit"); err != nil {
		return nil, err
	}
	s, err := storyOr404(r.Context(), r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	// 只改了状态（上架 / 下架）
	if keys := r.GetMap(); len(keys) <= 2 && !r.Get("status").IsNil() && r.Get("title").IsNil() {
		_, err := g.Model("story").Ctx(r.Context()).Where("id", s.Id).Data(g.Map{"status": r.Get("status").Int()}).Update()
		return nil, err
	}
	row, err := storyFromReq(r)
	if err != nil {
		return nil, err
	}
	_, err = g.Model("story").Ctx(r.Context()).Where("id", s.Id).Data(row).Update()
	return nil, err
}

func StoryRemove(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "story:manage:remove"); err != nil {
		return nil, err
	}
	_, err := g.Model("story").Ctx(r.Context()).Where("id", r.Get("id").Int64()).Delete()
	return nil, err
}

// StoryGenerate POST story/generate：大模型按主题写一篇草稿（只返回，保存走 story/add）
func StoryGenerate(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "story:manage:add"); err != nil {
		return nil, err
	}
	topic := strings.TrimSpace(r.Get("topic").String())
	if topic == "" {
		return nil, resp.Fail("请输入主题")
	}
	cat := r.Get("category", "history").String()
	if _, ok := story.Categories[cat]; !ok {
		cat = "history"
	}
	s, err := story.Generate(r.Context(), clipStr(topic, 60), cat, r.Get("grade", 3).Int(), r.Get("region").String(), r.Get("era").String())
	if errors.Is(err, llm.ErrNoProvider) {
		return nil, resp.Fail("还没有配置大模型：请管理员在「AI 模型管理」里添加，或者手动写故事")
	}
	if err != nil {
		return nil, resp.Fail("写故事失败：" + err.Error())
	}
	return s, nil
}

// StoryEventList GET story/event/list
func StoryEventList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "story:manage:list"); err != nil {
		return nil, err
	}
	m := g.Model("history_event").Safe()
	if v := r.Get("keyword").String(); v != "" {
		m = m.Where(m.Builder().WhereLike("title", "%"+v+"%").WhereOrLike("desc", "%"+v+"%"))
	}
	for _, k := range []string{"region", "era"} {
		if v := r.Get(k).String(); v != "" {
			m = m.Where(k, v)
		}
	}
	list, err := scanEvents(ctx, m)
	if err != nil {
		return nil, err
	}
	page, size := pageArgs(r)
	from, to := min((page-1)*size, len(list)), min(page*size, len(list))
	return resp.Page(append([]*eventRec{}, list[from:to]...), page, size, len(list)), nil
}

func eventFromReq(r *ghttp.Request) (g.Map, error) {
	s := r.GetMap()
	if strings.TrimSpace(g.NewVar(s["title"]).String()) == "" {
		return nil, resp.Fail("请填写事件名称")
	}
	row := g.Map{}
	for _, k := range []string{"region", "era", "year", "year_label", "emoji", "title", "desc", "place", "lon", "lat", "status"} {
		if v, ok := s[k]; ok {
			row[k] = v
		}
	}
	route := s["route"]
	if route == nil {
		route = []any{}
	}
	row["route"] = jsonStr(route)
	return row, nil
}

func StoryEventAdd(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "story:manage:add"); err != nil {
		return nil, err
	}
	row, err := eventFromReq(r)
	if err != nil {
		return nil, err
	}
	row["created_on"] = time.Now().Unix()
	id, err := g.Model("history_event").Ctx(r.Context()).Data(row).InsertAndGetId()
	return g.Map{"id": id}, err
}

func StoryEventEdit(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "story:manage:edit"); err != nil {
		return nil, err
	}
	row, err := eventFromReq(r)
	if err != nil {
		return nil, err
	}
	_, err = g.Model("history_event").Ctx(r.Context()).Where("id", r.Get("id").Int64()).Data(row).Update()
	return nil, err
}

func StoryEventRemove(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "story:manage:remove"); err != nil {
		return nil, err
	}
	_, err := g.Model("history_event").Ctx(r.Context()).Where("id", r.Get("id").Int64()).Delete()
	return nil, err
}

// StoryReads GET story/reads：阅读记录（学习足迹）
func StoryReads(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	ids, all, err := visibleChildIDs(r)
	if err != nil {
		return nil, err
	}
	m := g.Model("story_read sr").Ctx(ctx).Safe().LeftJoin("story s", "s.id = sr.story_id").LeftJoin("family_child c", "c.id = sr.child_id")
	if !all {
		m = m.WhereIn("sr.child_id", append(ids, 0))
	}
	if v := r.Get("child_id").Int64(); v > 0 {
		m = m.Where("sr.child_id", v)
	}
	page, size := pageArgs(r)
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	rows, err := m.Fields("sr.*, COALESCE(s.title, '(已删除)') story_title, COALESCE(s.category, 'history') category, IF(c.nickname <> '', c.nickname, c.name) child_name").
		OrderDesc("sr.created_on").OrderDesc("sr.id").Page(page, size).All()
	if err != nil {
		return nil, err
	}
	list := []g.Map{}
	for _, x := range rows {
		item := x.Map()
		var th []map[string]string
		_ = json.Unmarshal([]byte(x["thoughts"].String()), &th)
		if th == nil {
			th = []map[string]string{}
		}
		item["thoughts"] = th
		list = append(list, item)
	}
	return resp.Page(list, page, size, total), nil
}

// ---------------------------------------------------------------- 内容自动化：故事

// StoryAuto GET story/auto
func StoryAuto(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "story:manage:list"); err != nil {
		return nil, err
	}
	runs, err := g.Model("auto_run").Ctx(ctx).Fields("id, at, by, added, note").Where("kind", "story").OrderDesc("id").Limit(20).All()
	if err != nil {
		return nil, err
	}
	pending, err := g.Model("story").Ctx(ctx).Where("status", 0).Count()
	if err != nil {
		return nil, err
	}
	busy, done, all := story.AutoProgress()
	return g.Map{"setting": story.LoadSetting(ctx), "runs": runs.List(), "pending": pending, "next_at": story.NextMorning(),
		"running": g.Map{"busy": busy, "done": done, "total": all}}, nil
}

// StoryAutoSave POST story/auto/save
func StoryAutoSave(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "story:manage:edit"); err != nil {
		return nil, err
	}
	st := story.LoadSetting(ctx)
	raw, _ := json.Marshal(r.GetMap())
	_ = json.Unmarshal(raw, &st)
	st.PerWeek = min(max(st.PerWeek, 1), 14)
	if st.Publish != "auto" {
		st.Publish = "review"
	}
	_, err := g.Model("auto_setting").Ctx(ctx).Data(g.Map{"kind": "story", "setting": jsonStr(st), "modified_on": time.Now().Unix()}).Save()
	return nil, err
}

// StoryAutoRun POST story/auto/run：立即补几篇
func StoryAutoRun(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "story:manage:add"); err != nil {
		return nil, err
	}
	ids, run, err := story.AutoRun(ctx, "manual", r.Get("count").Int())
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	list, err := scanStories(ctx, g.Model("story").WhereIn("id", ids))
	if err != nil {
		return nil, err
	}
	added := []g.Map{}
	for _, s := range list {
		added = append(added, storyItem(s))
	}
	return g.Map{"added": added, "run": run}, nil
}

// StoryPublish POST story/publish：待审核的上架
func StoryPublish(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "story:manage:edit"); err != nil {
		return nil, err
	}
	ids := r.Get("ids").Int64s()
	if len(ids) == 0 {
		return g.Map{"count": 0}, nil
	}
	n, err := g.Model("story").Ctx(r.Context()).WhereIn("id", ids).Where("status", 0).Data(g.Map{"status": 1}).UpdateAndGetAffected()
	return g.Map{"count": n}, err
}
