package academy

import (
	"context"
	"errors"
	"fmt"
	"math/rand"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"

	"studybridge/internal/service/course"
	"studybridge/internal/service/llm"
)

// 学习闭环：学完以后隔几天复习、点亮几颗星后做一个综合工程任务、家长看 AI 学习点评

// ---------------------------------------------------------------- 复习卡（间隔重复）

// ReviewDays 复习间隔：学完 2 天后第一次复习，答对一次往后推一档（7、21、60 天）；答错 1 天后从头再来
var ReviewDays = []int{2, 7, 21, 60}

// ReviewDailyMax 一天最多推几张复习卡（不让复习变成负担）
const ReviewDailyMax = 5

// FirstReview 学完时排第一次复习
func FirstReview(now time.Time) int64 { return now.AddDate(0, 0, ReviewDays[0]).Unix() }

// NextReview 复习答完以后：返回新的轮次和下次复习的时间
func NextReview(step int, right bool, now time.Time) (int, int64) {
	if !right {
		return 0, now.AddDate(0, 0, 1).Unix()
	}
	step++
	return step, now.AddDate(0, 0, ReviewDays[min(step, len(ReviewDays)-1)]).Unix()
}

// ReviewDue 这颗星现在该不该复习：排过的看时间；老记录（这个功能上线前学完的）没排过，学完满 2 天就算该复习
func ReviewDue(learnedOn, reviewOn int64, now time.Time) bool {
	if learnedOn == 0 {
		return false
	}
	if reviewOn == 0 {
		return time.Unix(learnedOn, 0).AddDate(0, 0, ReviewDays[0]).Before(now)
	}
	return reviewOn <= now.Unix()
}

// ReviewCheck 复习出哪道题：老师备课出的小检查题库里随机一道；没有就用图文版微课里的题
func ReviewCheck(ctx context.Context, courseKey string, n *Node, band string) *course.TalkCheck {
	if row, _ := course.LoadTalk(ctx, TalkKey(courseKey, n.Id, band)); row != nil && row.Talk != nil && len(row.Talk.Checks) > 0 {
		c := row.Talk.Checks[rand.Intn(len(row.Talk.Checks))]
		return &c
	}
	return lessonCheck(courseKey, n.Id)
}

// lessonCheck 图文版微课里随机一道题，换成小检查的格式
func lessonCheck(courseKey, nodeID string) *course.TalkCheck {
	l := Get().Lessons[courseKey+":"+nodeID]
	if l == nil {
		return nil
	}
	qs := append([]Quiz{l.Quiz}, l.Quizzes...)
	q := qs[rand.Intn(len(qs))]
	if len(q.Options) == 0 || q.Answer < 0 || q.Answer >= len(q.Options) {
		return nil
	}
	return &course.TalkCheck{Type: "choice", Stem: q.Q, Options: q.Options, Answer: []string{q.Options[q.Answer]}, Explain: q.Why}
}

// ---------------------------------------------------------------- 综合工程任务

// ProjectUnlock 一门课点亮几颗星后解锁综合任务
const ProjectUnlock = 4

// ProjectBrief 综合任务的任务书
type ProjectBrief struct {
	Title string `json:"title"`
	Scene string `json:"scene"`
	Goal  string `json:"goal"`
	// Uses 要用到的知识星（id）
	Uses []string `json:"uses"`
	// Steps 分几步做（提示，不是答案）
	Steps []string `json:"steps"`
	// Deliver 最后交什么
	Deliver string `json:"deliver"`
	AI      bool   `json:"ai"`
}

// 没有大模型时的任务书：每门课一个，uses 只留孩子点亮过的星
var projectTemplates = map[string]ProjectBrief{
	"ai": {Title: "给班级图书角做一个“推荐小助手”", Scene: "班级图书角有 100 本书，可大家总是不知道该借哪一本。老师请你设计一个会推荐书的小助手——先在纸上把它“跑”起来。",
		Goal: "设计一个推荐书的小助手：说清楚它要收集哪些数据、看哪些特点、按什么步骤推荐，以及它可能推荐错的地方。",
		Uses: []string{"data", "feature", "train", "bias", "command", "loop", "algorithm"}, Steps: []string{"想一想：要记下同学的哪些借书数据？", "挑出 2~3 个能区分“喜欢哪类书”的特点", "把推荐的步骤一条一条写成指令（可以用“重复”）", "找 3 个同学试一试，看它推荐得准不准，哪里会推荐错"},
		Deliver: "一张推荐步骤图 + 试用记录（推荐对了几次、错在哪）"},
	"science": {Title: "设计一个“阳台小菜园”实验", Scene: "家里阳台想种小青菜，可大家意见不一：有人说要多晒太阳，有人说要多浇水。你来当这个菜园的科学家。",
		Goal: "设计并开始一个实验，找出让小青菜长得更好的一个条件，并说明怎么保证结果可信。",
		Uses: []string{"observe", "hypothesis", "variable", "structure", "system", "iterate"}, Steps: []string{"观察：现在的菜（或豆芽）长得怎样？记下具体细节", "提出一个能检验的猜想（如果……就会……）", "设计实验：只改哪一个条件？其他怎么保持一样？", "每天记录，一周后比较；如果结果不明显，打算怎么改进"},
		Deliver: "实验计划 + 一周的观察记录（可以拍照）"},
	"robot": {Title: "设计一个“送水小车”", Scene: "爷爷腿脚不方便，想要一个能从厨房把一杯水送到客厅沙发的小车。你是这个小车的总设计师。",
		Goal: "设计送水小车：它要感知什么、怎么决定往哪走、靠什么动起来，路线怎么走才不撞到东西也不洒水。",
		Uses: []string{"sense", "control", "actuate", "path", "design", "together", "robo-ethics"}, Steps: []string{"列出小车要用的传感器：它要“看见”什么？", "画出从厨房到沙发的路线，标出障碍和转弯", "说清楚它怎么保持水不洒（看到什么就怎么调整）", "画一张草图，标出每个部件是解决什么问题的；想想第一次测试可能出什么问题"},
		Deliver: "一张带标注的小车草图 + 路线图"},
	"ethics": {Title: "开一场“班级 AI 公约”讨论会", Scene: "学校想让同学们用 AI 帮忙学习，但有人担心大家会用它抄作业，也有人觉得 AI 说的不一定对。校长请你起草一份《班级 AI 使用公约》。",
		Goal: "写一份 3~5 条的公约：每条说清楚可以怎样、不可以怎样，以及理由；还要回应一个反对的声音。",
		Uses: []string{"honest", "duty", "limit", "mind", "stance", "life", "nature"}, Steps: []string{"想一想：用 AI 学习，最好的用法和最担心的事各是什么？", "写下 3~5 条公约，每条都给一个理由", "找一个最可能反对的人，写下他会怎么说，你怎么回应", "读给家人听，问问他们同不同意、为什么"},
		Deliver: "一份公约（每条有理由）+ 一段对反对意见的回应"},
}

// ProjectTemplate 没有大模型时用的任务书
func ProjectTemplate(courseKey string, lit []string) *ProjectBrief {
	t, ok := projectTemplates[courseKey]
	if !ok {
		return nil
	}
	b := t
	uses := []string{}
	for _, id := range t.Uses {
		for _, l := range lit {
			if l == id {
				uses = append(uses, id)
			}
		}
	}
	b.Uses = uses
	b.Steps = append([]string{}, t.Steps...)
	return &b
}

const projectSystem = `你是星辰学院的项目导师，要给一个%s的孩子设计一个“综合工程任务”：一个贴近生活或真实世界的完整小项目，必须同时用到孩子已经学过的好几个知识点（至少 3 个），在家 1~3 天内能完成，安全（不用火、不用刀、不碰电）。
只输出 JSON：{"title":"项目名（15 字以内）","scene":"情境（2~3 句，有画面感）","goal":"要完成什么（1~2 句，具体）","uses":["用到的知识点 id"],"steps":["第一步做什么（提示，不给答案）","…"],"deliver":"最后交什么（比如一张图、一份记录、一段说明，可以拍照）"}
- uses 只能从给你的知识点 id 里选，3~5 个；steps 3~5 步，每步一句话，每一步最好对应一个知识点。
- 用“你”称呼孩子，语气亲切；全部简体中文。%s`

// BuildProject 让大模型按孩子点亮的星设计综合任务；没有模型或失败时用模板
func BuildProject(ctx context.Context, courseKey string, lit []string, grade int, childID int64) (*ProjectBrief, error) {
	if len(lit) < ProjectUnlock {
		return nil, fmt.Errorf("再点亮 %d 颗星，就能解锁综合任务", ProjectUnlock-len(lit))
	}
	var b strings.Builder
	name := courseKey
	for _, c := range Get().Courses {
		if c.Key == courseKey {
			name = c.Name
		}
	}
	fmt.Fprintf(&b, "课程：%s\n孩子学过的知识点：\n", name)
	valid := map[string]bool{}
	for _, id := range lit {
		if n := NodeOf(courseKey, id); n != nil {
			valid[id] = true
			fmt.Fprintf(&b, "- %s：%s（%s）\n", id, n.Name, n.Desc)
		}
	}
	extra := ""
	if courseKey == "ethics" {
		extra = "\n- 这是伦理课：项目是讨论、写倡议、做调查这类“想清楚并说清楚”的任务，没有标准答案，要让孩子给出理由并回应反对意见。"
	}
	res, err := llm.Chat(ctx, llm.Request{Scene: "lab_project", ChildID: childID, System: fmt.Sprintf(projectSystem, gradeName(grade), extra), Messages: []llm.Message{{Role: "user", Content: b.String()}}, MaxTokens: 1500, JSON: true, Timeout: 3 * time.Minute})
	if err == nil {
		var out ProjectBrief
		if llm.DecodeJSON(res.Text, &out) == nil && out.Title != "" && out.Scene != "" && out.Goal != "" && len(out.Steps) >= 2 {
			uses := []string{}
			for _, id := range out.Uses {
				if valid[id] && len(uses) < 6 {
					uses = append(uses, id)
				}
			}
			steps := []string{}
			for _, s := range out.Steps {
				if s = strings.TrimSpace(s); s != "" && len(steps) < 6 {
					steps = append(steps, clipRunes(s, 80))
				}
			}
			if len(uses) >= 2 {
				return &ProjectBrief{Title: clipRunes(out.Title, 30), Scene: clipRunes(out.Scene, 300), Goal: clipRunes(out.Goal, 200), Uses: uses, Steps: steps, Deliver: clipRunes(out.Deliver, 120), AI: true}, nil
			}
		}
		g.Log().Warning(ctx, "lab project: bad model output, using template")
	} else if !errors.Is(err, llm.ErrNoProvider) {
		g.Log().Warning(ctx, "lab project:", err)
	}
	if t := ProjectTemplate(courseKey, lit); t != nil {
		return t, nil
	}
	return nil, errors.New("这门课还没有综合任务")
}

// ProjectNode 综合任务交给导师看时当作“知识点”：把用到的几颗星合在一起
func ProjectNode(courseKey string, p *ProjectBrief) *Node {
	names, descs := []string{}, []string{}
	for _, id := range p.Uses {
		if n := NodeOf(courseKey, id); n != nil {
			names = append(names, n.Name)
			descs = append(descs, n.Name+"："+n.Desc)
		}
	}
	if len(names) == 0 {
		names = []string{p.Title}
	}
	return &Node{Id: "project", Name: strings.Join(names, "、"), Desc: "这是综合任务，要同时用上这几个知识点——" + strings.Join(descs, "；")}
}

// ---------------------------------------------------------------- 家长端 AI 学习点评

// SummaryInput 最近的学习情况（controller 从库里整理好）
type SummaryInput struct {
	Grade    int
	Name     string
	Learned  []string // “科学·观察（掌握度 67%）”
	Weak     []string // 掌握度低于 60% 的星
	Overdue  int      // 该复习还没复习的
	Records  []string // 最近的点亮记录：方案、和导师的问答（已截短）
	Tryits   []string // 课后动手做
	Projects []string // 综合任务
	Recent   []*Node  // 最近学的星（兜底时出“在家可以聊”的话题）
	ChildID  int64
}

// Summary 点评：亮点、需要陪伴的地方、在家可以聊的话题、下一步
type Summary struct {
	Highlights []string `json:"highlights"`
	Care       []string `json:"care"`
	Talk       []string `json:"talk"`
	Next       string   `json:"next"`
}

const summarySystem = `你是星辰学院的学习顾问，要给家长写一份孩子（%s）最近在星辰学院的学习点评。星辰学院学的是人工智能与编程、应用科学与工程、机器人与设计、伦理与哲学，重在思考方法，不考分数。
根据给你的记录，只输出 JSON：{"highlights":["亮点（具体到孩子做了什么、想到了什么）"],"care":["需要家长陪伴或留意的地方（具体、温和）"],"talk":["今晚饭桌上可以和孩子聊的一个问题"],"next":"下一步建议（1 句）"}
- highlights 2~3 条，care 1~2 条，talk 2 条；每条不超过 60 字。
- 只根据记录说话，引用孩子的原话或具体做法；记录少就少写，不要编造；不要打分、不要和别的孩子比较。
- 用家长能直接看懂的话，不用术语；全部简体中文，不用 Markdown。`

// BuildSummary 写点评：有大模型让它写，没有按规则写；ai 表示是不是大模型写的
func BuildSummary(ctx context.Context, in SummaryInput) (*Summary, bool) {
	if len(in.Learned) == 0 && len(in.Records) == 0 {
		return &Summary{Highlights: []string{}, Care: []string{"还没有在星辰学院学过知识星，可以陪孩子一起点亮第一颗。"}, Talk: []string{}, Next: "从“观察”或“数据”这样的入门星开始。"}, false
	}
	var b strings.Builder
	fmt.Fprintf(&b, "孩子：%s，%s\n", in.Name, gradeName(in.Grade))
	if len(in.Learned) > 0 {
		b.WriteString("学过的知识星（掌握度 = 小检查第一次就答对的比例）：" + strings.Join(in.Learned, "；") + "\n")
	}
	if in.Overdue > 0 {
		fmt.Fprintf(&b, "该复习还没复习的：%d 颗\n", in.Overdue)
	}
	for _, r := range in.Records {
		b.WriteString("点亮记录：" + r + "\n")
	}
	for _, t := range in.Tryits {
		b.WriteString("课后动手做：" + t + "\n")
	}
	for _, p := range in.Projects {
		b.WriteString("综合任务：" + p + "\n")
	}
	res, err := llm.Chat(ctx, llm.Request{Scene: "lab_summary", ChildID: in.ChildID, System: fmt.Sprintf(summarySystem, gradeName(in.Grade)), Messages: []llm.Message{{Role: "user", Content: clipRunes(b.String(), 6000)}}, MaxTokens: 1200, JSON: true, Timeout: 3 * time.Minute})
	if err == nil {
		var out Summary
		if llm.DecodeJSON(res.Text, &out) == nil && len(out.Highlights)+len(out.Care) > 0 {
			out.Highlights, out.Care, out.Talk = clipList(out.Highlights, 3), clipList(out.Care, 2), clipList(out.Talk, 2)
			out.Next = clipRunes(strings.TrimSpace(out.Next), 100)
			return &out, true
		}
		g.Log().Warning(ctx, "lab summary: bad model output, using rules")
	} else if !errors.Is(err, llm.ErrNoProvider) {
		g.Log().Warning(ctx, "lab summary:", err)
	}
	return ruleSummary(in), false
}

func clipList(xs []string, n int) []string {
	out := []string{}
	for _, x := range xs {
		if x = strings.TrimSpace(x); x != "" && len(out) < n {
			out = append(out, clipRunes(x, 80))
		}
	}
	return out
}

// ruleSummary 没有大模型时：按数字和掌握度写
func ruleSummary(in SummaryInput) *Summary {
	s := &Summary{Highlights: []string{}, Care: []string{}, Talk: []string{}}
	if len(in.Learned) > 0 {
		s.Highlights = append(s.Highlights, fmt.Sprintf("已经学完 %d 颗知识星。", len(in.Learned)))
	}
	if len(in.Records) > 0 {
		s.Highlights = append(s.Highlights, fmt.Sprintf("完成了 %d 次情境挑战，每次都写下了自己的办法并回答了导师的追问。", len(in.Records)))
	}
	if len(in.Tryits) > 0 {
		s.Highlights = append(s.Highlights, fmt.Sprintf("课后动手做了 %d 次。", len(in.Tryits)))
	}
	if len(in.Weak) > 0 {
		s.Care = append(s.Care, "这几颗星小检查第一次答错的比较多，可以陪孩子回顾一下："+strings.Join(in.Weak, "、")+"。")
	}
	if in.Overdue > 0 {
		s.Care = append(s.Care, fmt.Sprintf("有 %d 颗星到了该复习的时候，提醒孩子做一下复习卡（几分钟就好）。", in.Overdue))
	}
	for _, n := range in.Recent {
		if len(s.Talk) < 2 && n.Question != "" {
			s.Talk = append(s.Talk, n.Question)
		}
	}
	s.Next = "每周点亮一两颗星，学完记得做课后动手做。"
	return s
}
