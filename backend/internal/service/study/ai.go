package study

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/gogf/gf/v2/frame/g"

	"studybridge/internal/service/course"
	"studybridge/internal/service/llm"
)

// 学习主流程里用到大模型的地方：出题、拆大纲、答题提示、周报。
// 没配置模型时：出题直接报错（不再给演示题）；拆大纲、提示、周报退回规则。

// SubjectLabel 学科 / 兴趣类别的中文名和 emoji（同前端 utils/study.ts）
var SubjectLabel = map[string][2]string{
	"chinese": {"语文", "📖"}, "math": {"数学", "🔢"}, "english": {"英语", "🔤"},
	"ai": {"人工智能", "🤖"}, "history": {"历史", "🏺"}, "art": {"美术", "🎨"}, "science": {"科学", "🔬"},
	"music": {"音乐", "🎵"}, "sport": {"运动", "⚽"}, "reading": {"课外阅读", "📚"}, "other": {"其他", "✨"},
}

func Label(subject string) string {
	if l, ok := SubjectLabel[subject]; ok {
		return l[0]
	}
	return subject
}

func Emoji(subject string) string {
	if l, ok := SubjectLabel[subject]; ok {
		return l[1]
	}
	return "📌"
}

// ---------------------------------------------------------------- 出题

var questionFormat = `题型和字段（answer 一律是字符串数组）：
- choice 选择题：stem 题干，options 2~4 个选项，answer ["正确选项的下标，从 0 开始"]，explain 讲解
- judge 判断题：stem 一句话，answer ["1"] 表示对 / ["0"] 表示错，explain
- fill 填空题：stem 里用（ ）表示空，answer [正确答案, 其他可接受的写法…]，explain
- dictation 听写：stem 要写的字词或单词，meaning 意思，phonetic 拼音或音标
- word 单词卡（英语）：stem 单词，meaning 中文，phonetic 音标，example 例句，emoji 一个配图 emoji
- read 跟读：stem 要读的句子，meaning 中文意思
- recite 背诵：stem 要背的原文，meaning 题目
- listen 听音选图：stem 要听的词或句子，options 2~4 个 emoji，answer ["对应 emoji 的下标"]，meaning
- match 连连看：stem 标题，options ["左|右", …] 3~5 对
- order 拼句子：stem "拼句子"，answer [正确句子]，options [打乱前按顺序切好的词块]，meaning`

var validTypes = map[string]bool{"choice": true, "judge": true, "fill": true, "dictation": true, "word": true, "read": true, "recite": true, "listen": true, "match": true, "order": true}

var asciiRe = regexp.MustCompile(`^[\x00-\x7F’‘“”]+$`)

// ValidQuestions 只留下格式正确的题，字段补齐
func ValidQuestions(in []course.Question, subject string) []course.Question {
	out := []course.Question{}
	for _, q := range in {
		q.Type, q.Stem = strings.TrimSpace(q.Type), strings.TrimSpace(q.Stem)
		if !validTypes[q.Type] || q.Stem == "" {
			continue
		}
		if q.Options == nil {
			q.Options = []string{}
		}
		if q.Answer == nil {
			q.Answer = []string{}
		}
		idx := func() bool {
			if len(q.Answer) == 0 {
				return false
			}
			var n int
			_, err := fmt.Sscanf(q.Answer[0], "%d", &n)
			return err == nil && n >= 0 && n < len(q.Options)
		}
		ok := true
		switch q.Type {
		case "choice", "listen":
			ok = len(q.Options) >= 2 && idx()
		case "judge":
			ok = len(q.Answer) > 0 && (q.Answer[0] == "0" || q.Answer[0] == "1")
		case "fill", "order":
			ok = len(q.Answer) > 0 && strings.TrimSpace(q.Answer[0]) != ""
		case "match":
			n := 0
			for _, o := range q.Options {
				if strings.Count(o, "|") == 1 {
					n++
				}
			}
			ok = n >= 2 && n == len(q.Options)
		}
		if !ok {
			continue
		}
		if q.Lang != "en-US" && q.Lang != "zh-CN" {
			q.Lang = "zh-CN"
			if subject == "english" && (asciiRe.MatchString(q.Stem) || q.Type == "word" || q.Type == "listen" || q.Type == "order") {
				q.Lang = "en-US"
			}
		}
		q.Id, q.TaskId, q.Sort = 0, 0, len(out)
		out = append(out, q)
	}
	return out
}

// GenQuestions 让大模型按任务出题
func GenQuestions(ctx context.Context, childID int64, grade int, subject, title, content string, count int, types []string) ([]course.Question, error) {
	if count <= 0 || count > 15 {
		count = 5
	}
	want := "按任务内容选合适的题型"
	if len(types) > 0 {
		want = "只用这些题型：" + strings.Join(types, "、")
	}
	user := fmt.Sprintf("孩子：%d 年级\n学科：%s\n任务：%s\n要求：%s\n\n出 %d 道题，%s。", grade, Label(subject), title, content, count, want)
	res, err := llm.Chat(ctx, llm.Request{Scene: "question_generate", ChildID: childID, System: "你是小学老师，给孩子的学习任务出练习题。题目要紧扣任务内容、难度合适、表述清楚，讲解用孩子能懂的话。只输出一个 JSON 对象：{\"questions\":[...]}。\n" + questionFormat, Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 4000, JSON: true})
	if err != nil {
		return nil, err
	}
	var out struct {
		Questions []course.Question `json:"questions"`
	}
	if err := llm.DecodeJSON(res.Text, &out); err != nil {
		return nil, errors.New("模型返回的格式不对，请再试一次")
	}
	qs := ValidQuestions(out.Questions, subject)
	if len(qs) == 0 {
		return nil, errors.New("模型没有出好题目，请再试一次")
	}
	return qs, nil
}

// ---------------------------------------------------------------- 拆大纲

type SplitItem struct {
	Title     string            `json:"title"`
	Content   string            `json:"content"`
	Minutes   int               `json:"minutes"`
	Weight    int               `json:"weight"`
	PlanDate  string            `json:"plan_date"`
	Questions []course.Question `json:"questions,omitempty"`
}

var (
	bulletRe  = regexp.MustCompile(`^\s*(\d+[.、)]|[-*•])\s*`)
	chapterRe = regexp.MustCompile(`^第.+[单元章]`)
)

// SplitRules 规则拆大纲（同前端演示）：每行一个知识点，长的拆成“理解 + 练习”，平均排到周一到周五
func SplitRules(outline, weekStart string, minMin, minMax int) []SplitItem {
	var lines []string
	for _, l := range regexp.MustCompile(`\n+`).Split(outline, -1) {
		l = strings.TrimSpace(bulletRe.ReplaceAllString(l, ""))
		if l != "" && !chapterRe.MatchString(l) {
			lines = append(lines, l)
		}
	}
	var items []SplitItem
	for i, l := range lines {
		parts := []string{l}
		if utf8.RuneCountInString(l) > 14 {
			parts = []string{l + "（理解）", l + "（练习）"}
		}
		for j, t := range parts {
			it := SplitItem{Title: t, Minutes: minMin, Weight: 3 + (i+j)%2}
			if j == 0 {
				it.Content = "用生活中的例子理解「" + l + "」，说给家长听"
			} else {
				it.Content, it.Minutes = "完成 5 道「"+l+"」相关练习，错题订正", minMax
			}
			items = append(items, it)
		}
	}
	for i := range items {
		items[i].PlanDate = AddDays(weekStart, min(4, i*5/max(1, len(items))))
	}
	return items
}

// SplitAI 让大模型把大纲拆成 10~15 分钟的小任务，排到这一周
func SplitAI(ctx context.Context, subject, outline, weekStart string, minMin, minMax int, withQuestions bool) ([]SplitItem, error) {
	qs := ""
	if withQuestions {
		qs = "每个任务再带 3~4 道练习题，放在 questions 里。\n" + questionFormat
	}
	user := fmt.Sprintf("学科：%s\n这一周从 %s（周一）开始\n每个任务 %d~%d 分钟\n\n大纲：\n%s", Label(subject), weekStart, minMin, minMax, clip(outline, 4000))
	res, err := llm.Chat(ctx, llm.Request{Scene: "outline_split", System: `你是小学老师，把家长给的学习大纲拆成适合孩子每天完成的小任务。
每个任务只练一个知识点；title 简短（不超过 16 个字），content 写清楚怎么学、做到什么程度；minutes 在给定范围内；weight 1~5 表示重要程度；plan_date 是周一到周五里的日期（YYYY-MM-DD），先易后难、平均分布。
只输出一个 JSON 对象：{"items":[{"title","content","minutes","weight","plan_date","questions"}]}。` + qs, Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 8000, JSON: true})
	if err != nil {
		return nil, err
	}
	var out struct {
		Items []SplitItem `json:"items"`
	}
	if err := llm.DecodeJSON(res.Text, &out); err != nil {
		return nil, errors.New("模型返回的格式不对")
	}
	var items []SplitItem
	friday := AddDays(weekStart, 4)
	for _, it := range out.Items {
		it.Title = clip(strings.TrimSpace(it.Title), 100)
		if it.Title == "" {
			continue
		}
		it.Minutes = min(max(it.Minutes, minMin), max(minMax, minMin))
		it.Weight = min(max(it.Weight, 1), 5)
		if !ValidDate(it.PlanDate) || it.PlanDate < weekStart || it.PlanDate > friday {
			it.PlanDate = AddDays(weekStart, min(4, len(items)*5/max(1, len(out.Items))))
		}
		if withQuestions {
			it.Questions = ValidQuestions(it.Questions, subject)
		} else {
			it.Questions = nil
		}
		items = append(items, it)
	}
	if len(items) == 0 {
		return nil, errors.New("模型没有拆出任务")
	}
	return items, nil
}

func clip(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}

// ---------------------------------------------------------------- 答题提示

// HintRules 按题型给的提示（同前端 mock/questions.ts hintFor）
func HintRules(q course.Question) string {
	switch q.Type {
	case "choice":
		return "先把每个选项都读一遍，把明显不对的划掉，再在剩下的里面比一比 🤔"
	case "judge":
		return "想一想题目里有没有藏着“一定”“平均”这样的关键词？换个例子试试看是不是总成立。"
	case "listen":
		return "再点 🔊 听一遍，注意听最重要的那个词，它是什么东西？👂"
	case "order":
		if q.Lang == "en-US" {
			return "英语句子一般是“谁 + 做什么 + 什么东西”，句号前面是最后一个词哦 🧩"
		}
		return "先找出“谁”，再找“怎么样”，带句号的词块放最后 🧩"
	case "fill":
		if strings.ContainsAny(q.Stem, "+-−×÷=") {
			return "别着急，把算式一步一步拆开：先看分母（或整十数），再算剩下的部分，最后检查一遍 ✏️"
		}
		return "再读一读题目前后的句子，想想书上是怎么写的？"
	case "dictation":
		w := strings.ReplaceAll(q.Stem, " ", "")
		if len(q.Answer) > 0 && q.Answer[0] != "" {
			w = strings.ReplaceAll(q.Answer[0], " ", "")
		}
		if q.Lang == "en-US" && w != "" {
			return fmt.Sprintf("这个单词有 %d 个字母，第一个字母是“%s”。点“慢一点”再听一遍，一个音一个音地拼 🐢", len(w), w[:1])
		}
		s := fmt.Sprintf("一共 %d 个字", utf8.RuneCountInString(w))
		if q.Phonetic != "" {
			s += "，拼音是 " + q.Phonetic
		}
		return s + "。想一想课文里这个词是怎么写的，注意偏旁哦 ✏️"
	}
	return "先听一遍示范，跟着节奏慢慢读 🎧"
}

// Hint 答题提示：有模型时按这道题给一个不泄露答案的提示，没有就用规则
func Hint(ctx context.Context, childID int64, q course.Question, answer string) string {
	user := fmt.Sprintf("题型：%s\n题目：%s\n选项：%s\n正确答案（不要说出来）：%s\n孩子刚才的答案：%s", q.Type, q.Stem, strings.Join(q.Options, " / "), strings.Join(q.Answer, " / "), answer)
	res, err := llm.Chat(ctx, llm.Request{Scene: "practice_hint", ChildID: childID, System: "你是小学生的学习助手。孩子做题卡住了，给一句提示（不超过 50 个字）：引导他自己想到答案，绝对不能直接说出答案或正确选项。语气温和，可以用一个 emoji。只输出提示本身。", Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 300})
	if err != nil || strings.TrimSpace(res.Text) == "" {
		return HintRules(q)
	}
	h := strings.TrimSpace(res.Text)
	// 模型偶尔会把答案说出来：答案出现在提示里就不用它
	for _, a := range q.Answer {
		if a = strings.TrimSpace(a); utf8.RuneCountInString(a) >= 2 && strings.Contains(h, a) {
			return HintRules(q)
		}
	}
	return clip(h, 120)
}

// ---------------------------------------------------------------- 周报

// WeeklyText 周报里写给家长的部分
type WeeklyText struct {
	Summary     string   `json:"summary"`
	Highlights  []string `json:"highlights"`
	Suggestions []string `json:"suggestions"`
}

// WeeklyAI 让大模型按这一周的数据写周报；数据里没有的事不要编
func WeeklyAI(ctx context.Context, childID int64, facts string) (*WeeklyText, error) {
	res, err := llm.Chat(ctx, llm.Request{Scene: "weekly_report", ChildID: childID, System: `你在给家长写孩子这一周的学习周报。只根据给你的数据写，不要编造数据里没有的事。
summary：两段话，先说整体表现和亮点，再说需要调整的地方和可能的原因，可以用 **加粗** 标出关键数字；语气温和、具体，不说教。
highlights：3 条值得表扬的具体表现；suggestions：3 条家长这周可以做的具体建议（结合孩子的兴趣）。
只输出一个 JSON 对象：{"summary":"","highlights":[],"suggestions":[]}`, Messages: []llm.Message{{Role: "user", Content: facts}}, MaxTokens: 2000, JSON: true})
	if err != nil {
		return nil, err
	}
	var w WeeklyText
	if err := llm.DecodeJSON(res.Text, &w); err != nil || w.Summary == "" {
		return nil, errors.New("模型返回的周报不完整")
	}
	w.Highlights, w.Suggestions = first(w.Highlights, 4), first(w.Suggestions, 4)
	return &w, nil
}

func first(xs []string, n int) []string {
	if len(xs) > n {
		return xs[:n]
	}
	if xs == nil {
		return []string{}
	}
	return xs
}

// ChildBrief 孩子的名字、年级、兴趣（提示词用）
type ChildBrief struct {
	Id        int64
	Name      string
	Grade     int
	Interests []string
}

func Brief(ctx context.Context, childID int64) *ChildBrief {
	r, err := g.Model("family_child").Ctx(ctx).Where("id", childID).One()
	if err != nil || r.IsEmpty() {
		return &ChildBrief{Id: childID, Name: "小朋友"}
	}
	name := r["nickname"].String()
	if name == "" {
		name = r["name"].String()
	}
	return &ChildBrief{Id: childID, Name: name, Grade: r["grade"].Int(), Interests: g.NewVar(r["interests"].String()).Strings()}
}
