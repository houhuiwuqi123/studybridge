package controller

import (
	"context"
	"encoding/json"
	"fmt"
	"math/rand"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"
	"github.com/gorilla/websocket"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/academy"
	"studybridge/internal/service/account"
	"studybridge/internal/service/llm"
	"studybridge/internal/service/room"
)

// ---------------------------------------------------------------- 进度

type starRow struct {
	Course    string `json:"course"`
	Node      string `json:"node"`
	LearnedOn int64  `json:"learned_on"`
	LitOn     int64  `json:"lit_on"`
	Challenge string `json:"challenge"`
	Thought   string `json:"thought"`
	// Mastery 小检查第一次就答对的比例（0~100）；-1 没做过新的小检查
	Mastery int `json:"mastery"`
	// 课后动手做：说的结果、照片
	Tryit      string `json:"tryit"`
	TryitPhoto string `json:"tryit_photo"`
	TryitOn    int64  `json:"tryit_on"`
	ReviewOn   int64  `json:"review_on"`
}

func starsOf(ctx context.Context, childID int64) ([]starRow, error) {
	var rows []starRow
	err := g.Model("lab_star").Ctx(ctx).Where("child_id", childID).Scan(&rows)
	return rows, err
}

func litSet(rows []starRow, course string) map[string]bool {
	m := map[string]bool{}
	for _, r := range rows {
		if r.Course == course && r.LitOn > 0 {
			m[r.Node] = true
		}
	}
	return m
}

func gameData(ctx context.Context, childID int64) (g.Map, error) {
	v, err := g.Model("lab_game").Ctx(ctx).Where("child_id", childID).Value("data")
	if err != nil {
		return nil, err
	}
	d := g.Map{}
	if s := v.String(); s != "" {
		_ = json.Unmarshal([]byte(s), &d)
	}
	if d["rover"] == nil {
		d["rover"] = g.Map{"levels": []int{}, "designs": []any{}}
	}
	if d["trainbot"] == nil {
		d["trainbot"] = g.Map{"best": 0, "examples": 0}
	}
	return d, nil
}

// progressOf 与前端 GameProgress 一致：rover、trainbot、stars、learned、cleared、thoughts、mastery、tryit
func progressOf(ctx context.Context, childID int64) (g.Map, error) {
	d, err := gameData(ctx, childID)
	if err != nil {
		return nil, err
	}
	rows, err := starsOf(ctx, childID)
	if err != nil {
		return nil, err
	}
	stars, learned := map[string][]string{}, map[string][]string{}
	cleared, thoughts, mastery, tryit := map[string]string{}, map[string]string{}, map[string]int{}, map[string]g.Map{}
	for _, c := range academy.Get().Courses {
		stars[c.Key], learned[c.Key] = []string{}, []string{}
	}
	for _, r := range rows {
		k := r.Course + ":" + r.Node
		if r.LitOn > 0 {
			stars[r.Course] = append(stars[r.Course], r.Node)
		}
		if r.LearnedOn > 0 {
			learned[r.Course] = append(learned[r.Course], r.Node)
		}
		if r.Challenge != "" {
			cleared[k] = r.Challenge
		}
		if r.Thought != "" {
			thoughts[k] = r.Thought
		}
		if r.Mastery >= 0 && r.LearnedOn > 0 {
			mastery[k] = r.Mastery
		}
		if r.TryitOn > 0 {
			tryit[k] = g.Map{"text": r.Tryit, "photo": r.TryitPhoto, "at": r.TryitOn}
		}
	}
	d["stars"], d["learned"], d["cleared"], d["thoughts"], d["mastery"], d["tryit"] = stars, learned, cleared, thoughts, mastery, tryit
	return d, nil
}

// LabGameProgress GET lab/game/progress?child_id
func LabGameProgress(r *ghttp.Request) (any, error) {
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	return progressOf(r.Context(), c.Id)
}

// LabGameSave POST lab/game/save {child_id, rover?, trainbot?, library?}
func LabGameSave(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	d, err := gameData(ctx, c.Id)
	if err != nil {
		return nil, err
	}
	if v := r.Get("rover"); !v.IsNil() {
		d["rover"] = v.Map()
	}
	if v := r.Get("trainbot"); !v.IsNil() {
		d["trainbot"] = v.Map()
	}
	// 知识库的读书记录：课程 → 读懂了的条目 id
	if v := r.Get("library"); !v.IsNil() {
		d["library"] = v.Map()
	}
	b, _ := json.Marshal(d)
	if len(b) > 512<<10 {
		return nil, resp.Fail("存的内容太多了")
	}
	_, err = g.Model("lab_game").Ctx(ctx).Data(g.Map{"child_id": c.Id, "data": string(b), "modified_on": time.Now().Unix()}).Save()
	return nil, err
}

// ---------------------------------------------------------------- 学一学

func nodeOr404(course, node string) (*academy.Node, error) {
	n := academy.NodeOf(course, node)
	if n == nil {
		return nil, resp.Fail("没有这颗星")
	}
	return n, nil
}

// LabStarLesson GET lab/star/lesson?child_id&course&node
// 顺序：大模型生成并缓存过的（lab_lesson）→ academy.json 里的示例 → 现场让大模型生成
func LabStarLesson(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	course, node := r.Get("course").String(), r.Get("node").String()
	n, err := nodeOr404(course, node)
	if err != nil {
		return nil, err
	}
	if v, _ := g.Model("lab_lesson").Ctx(ctx).Where("course", course).Where("node", node).Value("content"); v.String() != "" {
		var l academy.Lesson
		if json.Unmarshal([]byte(v.String()), &l) == nil {
			return l, nil
		}
	}
	if l := academy.Get().Lessons[course+":"+node]; l != nil {
		return l, nil
	}
	l, err := generateLesson(ctx, course, n, c)
	if err != nil {
		return nil, resp.Fail("这颗星的微课还没准备好：" + err.Error())
	}
	return l, nil
}

// LabStarLessonGenerate POST lab/star/lesson/generate {child_id, course, node}：让大模型（重新）生成这颗星的微课并缓存（管理员 / 家长）
func LabStarLessonGenerate(r *ghttp.Request) (any, error) {
	s := account.Current(r)
	if !s.Super && (s.Member == nil || s.Member.Role != "parent") {
		return nil, resp.Fail("只有家长和管理员可以重新生成微课")
	}
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	course := r.Get("course").String()
	n, err := nodeOr404(course, r.Get("node").String())
	if err != nil {
		return nil, err
	}
	l, err := generateLesson(r.Context(), course, n, c)
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	return l, nil
}

const lessonSystem = `你是给 6~12 岁孩子写“微课”的老师，风格亲切、具体、有画面感，不说教。
按这个 JSON 结构输出一节微课：
{"hook":"情境：1~2 句小故事把问题抛出来（结尾是一个问题）",
 "mission":{"title":"真实任务的小标题","tag":"谁 · 什么时候，如 SpaceX · 2015 年","setup":"一件真实发生过的航天或工程事件的背景（2~3 句）","ask":"让孩子先猜的问题","options":["A","B","C"],"answer":0,"reveal":"揭晓：真实发生了什么，和这个知识点有什么关系（3~4 句）"},
 "points":["核心要点 1（一句话讲清楚）","要点 2","要点 3（可选）"],
 "words":[{"term":"关键词","en":"英文","def":"一句话解释"}],
 "deeper":"再深一点：给高年级多讲一层（2~3 句）",
 "role":{"name":"真实工作里做这件事的岗位","does":"这个岗位做什么（一句话）"},
 "tryit":"在家就能做、10 分钟以内、安全的小实验或小游戏",
 "quiz":{"q":"一道检查是否理解的单选题","options":["选项A","选项B","选项C"],"answer":0,"why":"一句话说明为什么"},
 "quizzes":[{"q":"第二道单选题","options":["A","B","C"],"answer":2,"why":"…"}]}
要求：points 2~3 条；words 2 个；quizzes 1 道；options 都正好 3 个；answer 是正确选项的下标（0~2），正确答案的位置要随机；全部用简体中文。
mission 只能写你确定真实发生过的事（优先 SpaceX、NASA、国际空间站等公开的航天任务），日期和数字拿不准就不要写具体数字；实在没有把握的真实事件，就省略 mission 这个字段。`

func generateLesson(ctx context.Context, course string, n *academy.Node, c *account.Child) (*academy.Lesson, error) {
	user := fmt.Sprintf("课程：%s\n知识点：%s（%s）\n一句话介绍：%s\n启发问题：%s\n孩子：%d 年级，兴趣：%s",
		courseName(course), n.Name, n.En, n.Desc, n.Question, c.Grade, strings.Join(c.Interests, "、"))
	res, err := llm.Chat(ctx, llm.Request{Scene: "lab_lesson", ChildID: c.Id, System: lessonSystem, Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 3000, JSON: true})
	if err != nil {
		return nil, err
	}
	var l academy.Lesson
	if err := llm.DecodeJSON(res.Text, &l); err != nil {
		return nil, fmt.Errorf("模型返回的格式不对")
	}
	if l.Hook == "" || len(l.Points) < 2 || len(l.Quiz.Options) != 3 || l.Quiz.Answer < 0 || l.Quiz.Answer > 2 {
		return nil, fmt.Errorf("模型返回的微课不完整")
	}
	l.Clean()
	b, _ := json.Marshal(l)
	_, err = g.Model("lab_lesson").Ctx(ctx).Data(g.Map{"course": course, "node": n.Id, "content": string(b), "source": "ai", "created_on": time.Now().Unix()}).Save()
	return &l, err
}

func courseName(key string) string {
	for _, c := range academy.Get().Courses {
		if c.Key == key {
			return c.Name
		}
	}
	return key
}

// LabStarLearn POST lab/star/learn {child_id, course, node, thought?, mastery?}：学完了（小检查都答对了）
//
//	mastery：小检查第一次就答对的比例（0~100），每次学完都记最新的一次
func LabStarLearn(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	course, node := r.Get("course").String(), r.Get("node").String()
	n, err := nodeOr404(course, node)
	if err != nil {
		return nil, err
	}
	rows, err := starsOf(ctx, c.Id)
	if err != nil {
		return nil, err
	}
	if academy.State(n, litSet(rows, course)) == "locked" {
		return nil, resp.Fail("先点亮和它相连的星")
	}
	now := time.Now().Unix()
	data := g.Map{"child_id": c.Id, "course": course, "node": node, "learned_on": now, "review_on": academy.FirstReview(time.Now())}
	if t := strings.TrimSpace(r.Get("thought").String()); t != "" {
		data["thought"] = clipStr(t, 800)
	}
	if v := r.Get("mastery"); v != nil && v.String() != "" {
		data["mastery"] = max(0, min(100, v.Int()))
	}
	// 已有记录：只补上 learned_on（不覆盖第一次学完的时间）和想法
	exist, err := g.Model("lab_star").Ctx(ctx).Where("child_id", c.Id).Where("course", course).Where("node", node).One()
	if err != nil {
		return nil, err
	}
	if exist.IsEmpty() {
		_, err = g.Model("lab_star").Ctx(ctx).Data(data).Insert()
	} else {
		upd := g.Map{}
		if exist["learned_on"].Int64() == 0 {
			upd["learned_on"] = now
		}
		// 第一次学完才排复习；重新学一遍不打乱已经排好的复习
		if exist["review_on"].Int64() == 0 {
			upd["review_on"] = data["review_on"]
		}
		if v, ok := data["thought"]; ok {
			upd["thought"] = v
		}
		if v, ok := data["mastery"]; ok {
			upd["mastery"] = v
		}
		if len(upd) > 0 {
			_, err = g.Model("lab_star").Ctx(ctx).Where("id", exist["id"].Int64()).Data(upd).Update()
		}
	}
	if err != nil {
		return nil, err
	}
	return progressOf(ctx, c.Id)
}

// LabStarLight POST lab/star/light {child_id, course, node, challenge, thought?, team?, room?}
// 规则：前置星都点亮了、已经学完、带着完成的挑战
func LabStarLight(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	course, node := r.Get("course").String(), r.Get("node").String()
	n, err := nodeOr404(course, node)
	if err != nil {
		return nil, err
	}
	rows, err := starsOf(ctx, c.Id)
	if err != nil {
		return nil, err
	}
	lit := litSet(rows, course)
	if academy.State(n, lit) == "locked" {
		return nil, resp.Fail("先点亮和它相连的星")
	}
	var mine *starRow
	for i := range rows {
		if rows[i].Course == course && rows[i].Node == node {
			mine = &rows[i]
		}
	}
	if mine == nil || mine.LearnedOn == 0 {
		return nil, resp.Fail("先完成“学一学”")
	}
	challenge := clipStr(strings.TrimSpace(r.Get("challenge").String()), 60)
	if challenge == "" {
		return nil, resp.Fail("先完成一个情境挑战")
	}
	now := time.Now().Unix()
	thought := clipStr(strings.TrimSpace(r.Get("thought").String()), 800)
	upd := g.Map{"challenge": challenge}
	if mine.LitOn == 0 {
		upd["lit_on"] = now
	}
	if thought != "" {
		upd["thought"] = thought
	}
	if _, err := g.Model("lab_star").Ctx(ctx).Where("child_id", c.Id).Where("course", course).Where("node", node).Data(upd).Update(); err != nil {
		return nil, err
	}
	if mine.LitOn == 0 || thought != "" {
		team := []string{}
		for _, t := range r.Get("team").Strings() {
			if len(team) < 6 {
				team = append(team, clipStr(t, 30))
			}
		}
		tb, _ := json.Marshal(team)
		if _, err := g.Model("lab_star_event").Ctx(ctx).Data(g.Map{
			"child_id": c.Id, "course": course, "node": node, "challenge": challenge, "thought": thought,
			"team": string(tb), "room": clipStr(strings.ToUpper(r.Get("room").String()), 8), "created_on": now,
		}).Insert(); err != nil {
			return nil, err
		}
	}
	return progressOf(ctx, c.Id)
}

// ---------------------------------------------------------------- AI 情境挑战

const scenarioSystem = `你是星辰学院的情境设计师，给 6~12 岁的孩子设计“情境挑战”：一个具体、有画面感、能激发动手和思考的场景（太空站、深海、荒岛、未来城市、古代工坊……任选），
让孩子用刚学的知识点去解决一个真实问题。不说教、不出选择题、没有标准答案。用简体中文，按 JSON 输出：
{"title":"挑战名（10 字以内）","scene":"情境（2~3 句）","task":"要孩子完成什么（1~2 句，具体可做）","question":"一个开放的追问"}
如果要求是团队任务，再加 "roles":[{"key":"eng","icon":"🔧","name":"工程师","job":"负责什么"},…] 正好 4 个角色，分工互补、每个人都有事做。`

// LabAiScenario POST lab/ai/scenario {child_id, course, node, title, team?}
// 有可用的大模型就现场生成；没有配置或调用失败，退回模板（保证孩子总能拿到一个挑战）
func LabAiScenario(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	course := r.Get("course").String()
	n, err := nodeOr404(course, r.Get("node").String())
	if err != nil {
		return nil, err
	}
	team := r.Get("team").Bool()
	title := clipStr(r.Get("title").String(), 40)
	user := fmt.Sprintf("课程：%s\n知识点：%s —— %s\n启发问题：%s\n孩子：%d 年级，兴趣：%s\n挑战名参考：%s\n%s",
		courseName(course), n.Name, n.Desc, n.Question, c.Grade, strings.Join(c.Interests, "、"), title, map[bool]string{true: "这是团队任务（2~4 人一起完成）。", false: "这是单人挑战。"}[team])
	res, err := llm.Chat(ctx, llm.Request{Scene: "lab_scenario", ChildID: c.Id, System: scenarioSystem, Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 1500, JSON: true})
	if err == nil {
		var out struct {
			Title    string  `json:"title"`
			Scene    string  `json:"scene"`
			Task     string  `json:"task"`
			Question string  `json:"question"`
			Roles    []g.Map `json:"roles,omitempty"`
		}
		if llm.DecodeJSON(res.Text, &out) == nil && out.Scene != "" && out.Task != "" && (!team || len(out.Roles) >= 2) {
			if out.Title == "" {
				out.Title = title
			}
			if out.Question == "" {
				out.Question = n.Question
			}
			return out, nil
		}
		g.Log().Warning(ctx, "lab scenario: bad model output, using template")
	} else if err != llm.ErrNoProvider {
		g.Log().Warning(ctx, "lab scenario:", err)
	}
	return scenarioTemplate(n, title, team), nil
}

func scenarioTemplate(n *academy.Node, title string, team bool) g.Map {
	places := []string{"2049 年的火星基地", "深海研究站“蓝鲸号”", "正在穿越小行星带的飞船", "南极科考站"}
	place := places[rand.Intn(len(places))]
	if title == "" {
		title = n.Name + "情境挑战"
	}
	out := g.Map{
		"title":    title,
		"scene":    fmt.Sprintf("你在%s。今天遇到了一个和“%s”有关的难题：%s大家都在等一个办法。", place, n.Name, n.Desc),
		"task":     "用你现在知道的，设计一个解决办法。可以画下来、做出来，或者讲给学习助手听。",
		"question": n.Question,
	}
	if team {
		out["task"] = "每人认领一个角色，把自己那部分想清楚写下来，最后一起交出团队方案。"
		out["roles"] = []g.Map{
			{"key": "eng", "icon": "🔧", "name": "工程师", "job": "提出具体怎么做"},
			{"key": "sci", "icon": "🔬", "name": "科学家", "job": "说明为什么这样能行"},
			{"key": "skeptic", "icon": "🤔", "name": "质疑者", "job": "找出方案可能出错的地方"},
			{"key": "cap", "icon": "🧭", "name": "队长", "job": "把大家的想法整理成最终方案"},
		}
	}
	return out
}

// ---------------------------------------------------------------- 家长端报告

// LabStarReport GET lab/star/report?child_id：点亮了哪些星、写了什么、和谁组过队、聊了什么
func LabStarReport(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	p, err := progressOf(ctx, c.Id)
	if err != nil {
		return nil, err
	}
	stars, learned, mastery := p["stars"].(map[string][]string), p["learned"].(map[string][]string), p["mastery"].(map[string]int)
	courses := []g.Map{}
	for _, co := range academy.Get().Courses {
		// 每颗学过的星的掌握度（小检查第一次就答对的比例），家长看哪颗还没吃透
		m := g.Map{}
		for _, n := range academy.Get().Graphs[co.Key] {
			if v, ok := mastery[co.Key+":"+n.Id]; ok {
				m[n.Id] = v
			}
		}
		courses = append(courses, g.Map{"key": co.Key, "name": co.Name, "icon": co.Icon, "color": co.Color, "lit": stars[co.Key], "learned": learned[co.Key], "total": len(academy.Get().Graphs[co.Key]), "mastery": m})
	}
	evRows, err := g.Model("lab_star_event").Ctx(ctx).Where("child_id", c.Id).OrderDesc("id").Limit(200).All()
	if err != nil {
		return nil, err
	}
	events := []g.Map{}
	for _, e := range evRows {
		name := e["node"].String()
		if n := academy.NodeOf(e["course"].String(), name); n != nil {
			name = n.Name
		} else if name == "project" {
			name = "🏗️ 综合任务"
		}
		team := []string{}
		_ = json.Unmarshal([]byte(e["team"].String()), &team)
		events = append(events, g.Map{"course": e["course"].String(), "node": e["node"].String(), "name": name, "challenge": e["challenge"].String(), "thought": e["thought"].String(), "team": team, "at": e["created_on"].Int64()})
	}
	roomRows, err := g.Model("lab_room r").Ctx(ctx).InnerJoin("lab_room_member m", "m.room_id = r.id").Where("m.child_id", c.Id).
		Fields("r.id, r.code, r.created_on, r.last_on").OrderDesc("r.last_on").Limit(50).All()
	if err != nil {
		return nil, err
	}
	rooms := []g.Map{}
	for _, rr := range roomRows {
		rid := rr["id"].Int64()
		mates, _ := g.Model("lab_room_member").Ctx(ctx).Where("room_id", rid).WhereNot("child_id", c.Id).Fields("name, avatar").All()
		names := []string{}
		for _, m := range mates {
			names = append(names, strings.TrimSpace(m["avatar"].String()+" "+m["name"].String()))
		}
		msgs, _ := g.Model("lab_room_message").Ctx(ctx).Where("room_id", rid).OrderAsc("id").Limit(500).All()
		list := []g.Map{}
		for _, m := range msgs {
			flags := []string{}
			_ = json.Unmarshal([]byte(m["flags"].String()), &flags)
			list = append(list, g.Map{"name": m["name"].String(), "avatar": m["avatar"].String(), "text": m["text"].String(), "flags": flags, "at": m["created_on"].Int64()})
		}
		rooms = append(rooms, g.Map{"code": rr["code"].String(), "at": rr["created_on"].Int64(), "last_at": rr["last_on"].Int64(), "mates": names, "messages": list})
	}
	// 课后动手做、综合任务、复习、最近一次学习点评
	tryits := []g.Map{}
	tRows, err := g.Model("lab_star").Ctx(ctx).Where("child_id", c.Id).WhereGT("tryit_on", 0).OrderDesc("tryit_on").Limit(50).All()
	if err != nil {
		return nil, err
	}
	for _, t := range tRows {
		name := t["node"].String()
		if n := academy.NodeOf(t["course"].String(), name); n != nil {
			name = n.Name
		}
		tryits = append(tryits, g.Map{"course": t["course"].String(), "node": t["node"].String(), "name": name, "text": t["tryit"].String(), "photo": t["tryit_photo"].String(), "at": t["tryit_on"].Int64()})
	}
	projects := []g.Map{}
	pRows, err := g.Model("lab_project").Ctx(ctx).Where("child_id", c.Id).OrderDesc("id").Limit(20).All()
	if err != nil {
		return nil, err
	}
	for _, pr := range pRows {
		projects = append(projects, g.Map{"course": pr["course"].String(), "title": pr["title"].String(), "status": pr["status"].Int(), "plan": pr["plan"].String(), "photo": pr["photo"].String(), "at": pr["created_on"].Int64(), "done_on": pr["done_on"].Int64()})
	}
	srows, err := starsOf(ctx, c.Id)
	if err != nil {
		return nil, err
	}
	overdue, learnedN := 0, 0
	now := time.Now()
	for _, s := range srows {
		if s.LearnedOn > 0 {
			learnedN++
			if academy.ReviewDue(s.LearnedOn, s.ReviewOn, now) {
				overdue++
			}
		}
	}
	summary, err := summaryOf(ctx, c.Id)
	if err != nil {
		return nil, err
	}
	return g.Map{"courses": courses, "events": events, "rooms": rooms, "tryits": tryits, "projects": projects, "review": g.Map{"due": overdue, "learned": learnedN}, "summary": summary}, nil
}

// LabRoomLog POST lab/room/log：演示模式专用（前端自己记聊天）；接了后端由 WebSocket 服务端记录，这里什么都不做
func LabRoomLog(r *ghttp.Request) (any, error) { return nil, nil }

// ---------------------------------------------------------------- 组队房间 WebSocket

var roomCode = regexp.MustCompile(`^[A-Z0-9]{4}(-S)?$`)

// LabRoomWS GET lab/room/ws?code=ABCD&token=…（Auth 中间件已经校验过登录）
func LabRoomWS(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	code := strings.ToUpper(r.Get("code").String())
	if !roomCode.MatchString(code) {
		return nil, resp.Fail("队伍号不对")
	}
	s := account.Current(r)
	who := room.Member{Name: s.User.Nickname, Avatar: "🙂"}
	if s.Member != nil && s.Member.Role == "child" {
		var c *account.Child
		if err := g.Model("family_child").Ctx(ctx).Where("id", s.Member.Id).Scan(&c); err == nil && c != nil {
			who = room.Member{ChildID: c.Id, Name: c.DisplayName(), Avatar: c.Avatar, WatchOnly: c.Guest == 1}
		}
	} else if s.Member != nil {
		name, _ := g.Model("family_parent").Ctx(ctx).Where("id", s.Member.Id).Value("name")
		who = room.Member{Name: name.String() + "（家长）", Avatar: "👪"}
	}
	origins := g.Cfg().MustGet(ctx, "app.corsOrigins").Strings()
	up := websocket.Upgrader{
		ReadBufferSize: 4096, WriteBufferSize: 4096,
		CheckOrigin: func(req *http.Request) bool {
			o := req.Header.Get("Origin")
			if o == "" {
				return true
			}
			for _, x := range origins {
				if x == o || x == "*" {
					return true
				}
			}
			// 同站页面（经开发代理 / nginx 转发，Host 不变）：用局域网 IP、域名打开都能进
			if u, err := url.Parse(o); err == nil {
				for _, h := range []string{req.Host, req.Header.Get("X-Forwarded-Host")} {
					if h != "" && strings.EqualFold(u.Host, h) {
						return true
					}
				}
			}
			g.Log().Warningf(req.Context(), "组队连接被拒：来源 %s 不在 app.corsOrigins 里（Host %s）", o, req.Host)
			return false
		},
	}
	conn, err := up.Upgrade(r.Response.Writer, r.Request, nil)
	if err != nil {
		r.Exit()
		return nil, nil
	}
	if who.Avatar == "" {
		who.Avatar = "🙂"
	}
	// 体验账号只能看：不能开公开到广场的队伍
	meta := room.Meta{Course: r.Get("course").String(), Node: r.Get("node").String(), Public: r.Get("public").Bool() && !who.WatchOnly}
	room.Default.Serve(ctx, conn, code, who, meta)
	r.Exit()
	return nil, nil
}

// LabPlaza GET lab/plaza?child_id → {rooms}：组队广场，正在找伙伴的公开队伍
//
//	mine：我（这个孩子）就在这支队伍里；不返回孩子 id
func LabPlaza(r *ghttp.Request) (any, error) {
	var me int64
	if cid := r.Get("child_id").Int64(); cid > 0 {
		if c, err := account.ChildOr404(r, cid); err == nil {
			me = c.Id
		}
	}
	list := []g.Map{}
	for _, x := range room.Default.Plaza() {
		mine := false
		members := make([]g.Map, 0, len(x.Members))
		for _, m := range x.Members {
			if me > 0 && m.ChildID == me {
				mine = true
			}
			members = append(members, g.Map{"name": m.Name, "avatar": m.Avatar})
		}
		list = append(list, g.Map{
			"code": x.Code, "course": x.Course, "node": x.Node, "since": x.Since, "full": x.Full, "mine": mine,
			"host": g.Map{"name": x.Host.Name, "avatar": x.Host.Avatar}, "members": members,
		})
	}
	return g.Map{"rooms": list, "max": room.MaxMembers}, nil
}

// ---------------------------------------------------------------- 探索工坊：挑战列表（星辰学院的情境挑战卡引用这些挑战）

// LabHall GET lab/hall?child_id → {list, stats}
func LabHall(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	chs, err := g.Model("lab_challenge").Ctx(ctx).Where("status", 1).OrderAsc("sort").OrderAsc("id").All()
	if err != nil {
		return nil, err
	}
	atts, err := g.Model("lab_attempt").Ctx(ctx).Where("child_id", c.Id).All()
	if err != nil {
		return nil, err
	}
	list := []g.Map{}
	for _, ch := range chs {
		id := ch["id"].Int64()
		kind := ch["kind"].String()
		item := g.Map{"id": id, "kind": kind, "emoji": ch["emoji"].String(), "title": ch["title"].String(), "tag": ch["tag"].String(), "intro": ch["intro"].String(), "status": ch["status"].Int(), "sort": ch["sort"].Int()}
		var def any
		_ = json.Unmarshal([]byte(ch["def"].String()), &def)
		item[kind] = def
		n, doing, last, completed := 0, false, int64(0), false
		for _, a := range atts {
			if a["challenge_id"].Int64() != id {
				continue
			}
			n++
			if a["status"].String() == "doing" {
				doing = true
			}
			if t := a["modified_on"].Int64(); t > last {
				last = t
			}
			if a["status"].String() == "done" && attemptCompleted(kind, a["log"].String()) {
				completed = true
			}
		}
		item["attempts"], item["doing"], item["last_on"], item["completed"] = n, doing, last, completed
		list = append(list, item)
	}
	return g.Map{"list": list, "stats": labStatsOf(ctx, c.Id)}, nil
}

// attemptCompleted 这次尝试有没有达成目标：造物做成了、模拟撑到最后、大问题聊完
func attemptCompleted(kind, log string) bool {
	var m map[string]any
	if json.Unmarshal([]byte(log), &m) != nil {
		return false
	}
	switch kind {
	case "make":
		return m["result"] == "ok"
	case "sim":
		return m["outcome"] == "made"
	case "ask":
		v, ok := m["final"]
		return ok && v != nil && v != ""
	}
	return false
}

func clipStr(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}
