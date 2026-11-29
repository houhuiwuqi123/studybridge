package academy

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gogf/gf/v2/frame/g"

	"studybridge/internal/service/llm"
)

// 情境挑战的导师：孩子交了方案，导师不打分，而是先具体肯定一处、再追问一句推他多想一步；
// 孩子回应了追问，导师收个尾，这颗星才点亮。伦理课换成“辩友”：站到另一边提一个反对理由，请孩子回应。
// 三个看点（checks）：
//   一般课：knowledge 用上刚学的知识了吗 / concrete 办法具体能做吗 / risk 想到哪里可能出问题了吗
//   伦理课：knowledge 说出自己的立场了吗 / concrete 给出理由了吗 / risk 想到反对的声音了吗

type MentorInput struct {
	Course   string
	Node     *Node
	Grade    int
	Scene    string
	Task     string
	Plan     string
	Followup string // 第二轮：导师上次的追问
	Reply    string // 第二轮：孩子的回应
	ChildID  int64
}

type MentorChecks struct {
	Knowledge bool `json:"knowledge"`
	Concrete  bool `json:"concrete"`
	Risk      bool `json:"risk"`
}

// MentorReply 第一轮给 praise + checks + followup；第二轮给 wrap。retry：写得太敷衍，请孩子再写一次
type MentorReply struct {
	Praise   string        `json:"praise,omitempty"`
	Checks   *MentorChecks `json:"checks,omitempty"`
	Followup string        `json:"followup,omitempty"`
	Wrap     string        `json:"wrap,omitempty"`
	Retry    bool          `json:"retry"`
	// AI：是大模型回的（false 是规则兜底）
	AI bool `json:"ai"`
}

var lazyWords = []string{"不知道", "随便", "不会", "没有", "没想法", "不懂", "无", "哈哈", "嗯", "啊"}

// lazy 明显是敷衍：太短，或者去掉标点后只剩“不知道”这类话
func lazy(s string, min int) bool {
	t := strings.TrimSpace(s)
	t = strings.Trim(t, "。.！!？?，, ~～…")
	if utf8.RuneCountInString(t) < min {
		return true
	}
	for _, w := range lazyWords {
		if t == w || strings.Trim(strings.ReplaceAll(t, w, ""), "。.！!？?，, ~～…") == "" {
			return true
		}
	}
	return false
}

func gradeName(grade int) string {
	names := []string{"", "一", "二", "三", "四", "五", "六"}
	if grade >= 1 && grade < len(names) {
		return names[grade] + "年级"
	}
	return "小学"
}

const mentorRound1 = `你是星辰学院的导师，正在看一个%s孩子交上来的情境挑战方案。你不打分、不判对错，而是像一位好教练：先具体地肯定一处做得好的地方，再用一个问题推孩子多想一步。
这次的知识点是「%s」：%s
按三点看方案：
- knowledge：%s
- concrete：%s
- risk：%s
只输出 JSON：{"praise":"肯定（1 句，具体说出孩子写的哪一点好）","checks":{"knowledge":true,"concrete":false,"risk":false},"followup":"一个追问（1 句，针对三点里最缺的那一点，用孩子能懂的话，不要替他说答案）","retry":false}
- %s
- 如果孩子写的和任务无关、只是敷衍（“不知道”“随便”、一串乱字），retry 为 true，praise 写一句温和的鼓励，followup 给一个小提示帮他开个头。
- 语气亲切，像当面说话；不用“同学”，不用 Markdown；全部简体中文，每句不超过 60 字。`

const mentorRound2 = `你是星辰学院的导师。一个%s孩子交了情境挑战的方案，你追问了一句，现在孩子回应了。
用 1~2 句话收个尾：具体说出他这次多想到了什么；如果还有明显没想到的，轻轻提一句留给他以后想，不要再提问。
只输出 JSON：{"wrap":"收尾的话","retry":false}
如果回应只是敷衍（“不知道”“随便”、一串乱字），retry 为 true，wrap 写一句鼓励他再想一想的话（可以给一点提示）。
语气亲切，不用 Markdown；全部简体中文，每句不超过 60 字。`

func mentorAspects(courseKey string) (knowledge, concrete, risk, persona string) {
	if courseKey == "ethics" {
		return "有没有说出自己的立场（怎么看、会怎么做）",
			"有没有给出理由（为什么这样想）",
			"有没有想到反对的人会怎么说、怎么回应",
			"这是伦理课，你是“辩友”：followup 要站到另一边，提出一个有分量的反对理由或一个新情况（“如果……你还这样想吗？”），请他回应；不要说教，不要告诉他哪个对"
	}
	return "有没有用上刚学的这个知识点",
		"办法是不是具体、能做（有步骤、用什么、怎么检验）",
		"有没有想到可能出问题的地方、怎么应对",
		"followup 优先问最缺的那一点；三点都有了，就问“如果条件变了（更难、更少的材料、更大的规模）怎么办”"
}

// Mentor 导师看方案（第一轮）或看回应（第二轮）
func Mentor(ctx context.Context, in MentorInput) (*MentorReply, error) {
	if in.Node == nil {
		return nil, errors.New("找不到这颗星")
	}
	round2 := strings.TrimSpace(in.Reply) != ""
	// 明显敷衍的不用麻烦大模型
	if !round2 && lazy(in.Plan, 6) {
		return &MentorReply{Praise: "先别急着交，你一定有自己的想法！", Followup: hintFor(in), Retry: true}, nil
	}
	if round2 && lazy(in.Reply, 4) {
		return &MentorReply{Wrap: "再想一想吧：就算只多想到一点点，也是进步。", Retry: true}, nil
	}
	var sys, user string
	if round2 {
		sys = fmt.Sprintf(mentorRound2, gradeName(in.Grade))
		user = fmt.Sprintf("情境：%s\n任务：%s\n孩子的方案：%s\n你的追问：%s\n孩子的回应：%s", in.Scene, in.Task, clipRunes(in.Plan, 800), in.Followup, clipRunes(in.Reply, 500))
	} else {
		k, c, r, persona := mentorAspects(in.Course)
		sys = fmt.Sprintf(mentorRound1, gradeName(in.Grade), in.Node.Name, in.Node.Desc, k, c, r, persona)
		user = fmt.Sprintf("情境：%s\n任务：%s\n孩子的方案：%s", in.Scene, in.Task, clipRunes(in.Plan, 800))
	}
	res, err := llm.Chat(ctx, llm.Request{Scene: "lab_mentor", ChildID: in.ChildID, System: sys, Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 800, JSON: true, Timeout: 2 * time.Minute})
	if err == nil {
		var out MentorReply
		if llm.DecodeJSON(res.Text, &out) == nil {
			out.AI = true
			out.Praise, out.Followup, out.Wrap = clipRunes(strings.TrimSpace(out.Praise), 120), clipRunes(strings.TrimSpace(out.Followup), 120), clipRunes(strings.TrimSpace(out.Wrap), 160)
			if round2 && out.Wrap != "" {
				out.Praise, out.Followup, out.Checks = "", "", nil
				return &out, nil
			}
			if !round2 && out.Praise != "" && out.Followup != "" {
				if out.Checks == nil {
					out.Checks = &MentorChecks{}
				}
				out.Wrap = ""
				return &out, nil
			}
		}
	} else if !errors.Is(err, llm.ErrNoProvider) {
		g.Log().Warning(ctx, "lab mentor:", err)
	}
	// 没有大模型、调用失败或格式不对：用规则兜底，孩子照样能往下走
	return fallback(in, round2), nil
}

// fallback 没有大模型（或调用失败）时：按关键词粗看三点，追问最缺的那一点
func fallback(in MentorInput, round2 bool) *MentorReply {
	if round2 {
		who := "工程师"
		if in.Course == "ethics" {
			who = "思想者"
		}
		return &MentorReply{Wrap: fmt.Sprintf("你又多想了一步，这就是%s的样子！", who)}
	}
	plan := in.Plan
	has := func(words ...string) bool {
		for _, w := range words {
			if strings.Contains(plan, w) {
				return true
			}
		}
		return false
	}
	c := &MentorChecks{
		Knowledge: strings.Contains(plan, in.Node.Name),
		Concrete:  utf8.RuneCountInString(plan) >= 30 || has("先", "然后", "第一", "步", "用"),
		Risk:      has("如果", "万一", "可能", "失败", "问题", "不行"),
	}
	r := &MentorReply{Praise: "你已经写出了自己的办法，很好！", Checks: c}
	if in.Course == "ethics" {
		c.Knowledge = has("我觉得", "我认为", "应该", "不应该", "会", "不会")
		c.Concrete = has("因为", "所以", "理由")
		c.Risk = has("但是", "有人", "反对", "不同意", "虽然")
		switch {
		case !c.Concrete:
			r.Followup = "你为什么这样想？说一个最重要的理由吧。"
		default:
			r.Followup = "如果有人不同意你，他最可能说什么？你会怎么回应他？"
		}
		return r
	}
	switch {
	case !c.Knowledge:
		r.Followup = fmt.Sprintf("你的办法里，哪一步用到了「%s」？", in.Node.Name)
	case !c.Concrete:
		r.Followup = "能再说具体一点吗？第一步做什么、要用到什么？"
	case !c.Risk:
		r.Followup = "如果你的办法没成功，最可能是哪里出了问题？你会怎么改？"
	default:
		r.Followup = "如果条件变得更难（材料更少、时间更紧），你的办法要怎么调整？"
	}
	return r
}

func hintFor(in MentorInput) string {
	if in.Course == "ethics" {
		return "试着用这句话开头：“我觉得……，因为……”"
	}
	return fmt.Sprintf("想一想刚学的「%s」：它能帮你解决这个难题的哪一步？试着写“我会先……”", in.Node.Name)
}
