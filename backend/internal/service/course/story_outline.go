package course

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"studybridge/internal/service/llm"
)

// 故事课的“拆解单”（2026-12-09，参考 Papermorph 的 Extract 一步）：先把课本的一课拆成要教的知识点，再照拆解单写故事。
//
//	拆解单只记课本教什么、教到多深、孩子容易错在哪，不抄课本原文和原题（故事里的情境、例题、数字由编剧自己编）。
//	存在 course_story.outline，后台能看、能改；重新生成故事默认沿用它（改过的拆解单不会被冲掉），要重新拆才重新拆。

// storyChat 拆课本、写故事调的大模型（测试里换成假的）
var storyChat = llm.Chat

// StoryOutline 一课的拆解单
type StoryOutline struct {
	Summary   string            `json:"summary"`
	Points    []OutlinePoint    `json:"points"`
	Words     []string          `json:"words"`
	Figures   []string          `json:"figures"`
	Exercises []OutlineExercise `json:"exercises"`
	Issues    []string          `json:"issues"`
	// Fit 这一课用哪种讲法（2026-12-09，参考 Papermorph 按内容选讲法）：story 图画书故事 / board 白板课（一步一步写算式、画图讲）
	Fit    string `json:"fit"`
	FitWhy string `json:"fit_why"`
}

// 讲法
const (
	FitStory = "story"
	FitBoard = "board"
)

// OutlinePoint 要教的一个知识点（按课本的顺序）
type OutlinePoint struct {
	Name     string `json:"name"`
	Level    string `json:"level"`    // 了解 / 理解 / 掌握
	Teach    string `json:"teach"`    // 要讲清楚什么、课本讲到多深
	Examples string `json:"examples"` // 课本用什么情境、什么样的例子讲（只记思路，不抄原题）
	Mistakes string `json:"mistakes"` // 孩子容易错在哪
}

// OutlineExercise 课后练习考的一类本领
type OutlineExercise struct {
	Tests string `json:"tests"`
	Level string `json:"level"` // 基础 / 提高
}

const outlineSystem = `你是小学%[1]s教研员。立体图画书故事课的编剧要把课本的一课编成故事，请先替他把这一课拆成一张“拆解单”：这一课到底教什么、教到多深、孩子容易错在哪。
- 只记课本教什么，不抄课本原文、原题和原来的数字（编剧会自己编新的情境和例题）。
- 知识点按课本的顺序写，一般 2～5 个；每个都写清楚要讲到什么程度，不要超出课本，也不要漏掉课本重点讲的。
- 课本内容里如果有看起来不对、前后矛盾或识别乱码的地方，写进 issues（只指出来，不要替它改）。没有就写空数组。
- 没有课本内容时，按这个年级这一课通常教的内容来拆，并在 issues 里写一句“没有电子课本内容，按常规教学内容拆解”。
- 判断这一课用哪种讲法（fit）：大多数课写 "story"（编成图画书故事，孩子在画面上点一点、掀翻盖、找一找：数数、认识图形和钱、比较、识字、课文、对话、生活里的应用题都适合）；只有这一课主要是一步一步的计算方法（竖式、递等式、简便算法）、公式推导或规则辨析，编成故事反而讲不清时，才写 "board"（白板课：一步一步写算式、画图讲）。fit_why 用一句话说理由。

只输出一个 JSON 对象，不要别的字：
{"summary":"这一课教什么（一两句话）","points":[{"name":"知识点","level":"了解 / 理解 / 掌握","teach":"要讲清楚什么（讲到多深）","examples":"课本用什么情境、什么样的例子讲（只记思路和题型）","mistakes":"孩子容易错在哪"}],"words":["这一课的新词、术语"],"figures":["课本插图 / 示意图想说明什么"],"exercises":[{"tests":"课后练习考什么本领","level":"基础 / 提高"}],"issues":[],"fit":"story 或 board","fit_why":"为什么用这种讲法（一句话）"}`

// storyHead 一课的出处：学科、教材、单元、课
func storyHead(in TalkInput) string {
	var b strings.Builder
	term := map[int]string{1: "上册", 2: "下册"}[in.Term]
	fmt.Fprintf(&b, "学科：%s；%s%s《%s》", subjectLabel[in.Subject], gradeText(in.Grade), term, in.BookTitle)
	if in.Edition != "" {
		b.WriteString("（" + in.Edition + "）")
	}
	fmt.Fprintf(&b, "\n单元：%s %s", in.UnitNo, in.UnitTitle)
	if in.UnitGoal != "" {
		fmt.Fprintf(&b, "（单元要点：%s）", strings.TrimSuffix(in.UnitGoal, "（参考）"))
	}
	b.WriteString("\n")
	if in.LessonTitle != "" {
		fmt.Fprintf(&b, "这一课：%s %s\n", in.LessonNo, in.LessonTitle)
	} else {
		b.WriteString("这一课：整个单元（下面没有分课）\n")
	}
	return b.String()
}

// outlinePrompt 拆解要用的材料：出处 + 课程库的知识点 + 课本内容
func outlinePrompt(in TalkInput) string {
	var b strings.Builder
	b.WriteString(storyHead(in))
	if len(in.Points) > 0 {
		b.WriteString("课程库里记的知识点（参考）：\n")
		for _, p := range in.Points {
			fmt.Fprintf(&b, "- %s", p.Title)
			if p.Detail != "" {
				b.WriteString("：" + p.Detail)
			}
			if len(p.Items) > 0 {
				b.WriteString("（" + strings.Join(p.Items, "、") + "）")
			}
			b.WriteString("\n")
		}
	}
	if strings.TrimSpace(in.Material) != "" {
		b.WriteString("\n课本内容：\n" + clip(in.Material, 12000))
	} else {
		b.WriteString("\n课本内容：（没有电子课本的内容）")
	}
	return b.String()
}

// makeOutline 调大模型拆一课（最多试两次）
func makeOutline(ctx context.Context, in TalkInput) (*StoryOutline, error) {
	sys := fmt.Sprintf(outlineSystem, subjectLabel[in.Subject])
	user := outlinePrompt(in)
	var lastErr error
	for try := 0; try < 2; try++ {
		res, err := storyChat(ctx, llm.Request{Scene: "course_story_outline", System: sys, Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 4000, JSON: true, Timeout: 4 * time.Minute})
		if err != nil {
			if errors.Is(err, llm.ErrNoProvider) {
				return nil, errors.New("还没有配置大模型：请管理员在「AI 模型管理」里添加并填好 API Key")
			}
			lastErr = err
			continue
		}
		var raw map[string]any
		if err := llm.DecodeJSON(res.Text, &raw); err != nil {
			lastErr = errors.New("拆解单的格式不对")
			continue
		}
		o, err := NormalizeOutline(raw)
		if err != nil {
			lastErr = err
			continue
		}
		return o, nil
	}
	return nil, fmt.Errorf("拆课本没拆成：%w", lastErr)
}

// NormalizeOutline 大模型给的 / 后台手改的拆解单 → 只留格式对的，数量、长度限住；一个知识点都没有算错
func NormalizeOutline(raw map[string]any) (*StoryOutline, error) {
	o := &StoryOutline{Summary: clip(jstr(raw, "summary"), 200), Points: []OutlinePoint{}, Exercises: []OutlineExercise{}, Fit: FitStory, FitWhy: clip(jstr(raw, "fit_why"), 120)}
	if jstr(raw, "fit") == FitBoard {
		o.Fit = FitBoard
	}
	for _, v := range jarr(raw, "points") {
		m := jobj(v)
		if m == nil || jstr(m, "name") == "" {
			continue
		}
		o.Points = append(o.Points, OutlinePoint{clip(jstr(m, "name"), 40), clip(jstr(m, "level"), 10), clip(jstr(m, "teach"), 300), clip(jstr(m, "examples"), 300), clip(jstr(m, "mistakes"), 200)})
		if len(o.Points) == 8 {
			break
		}
	}
	if len(o.Points) == 0 {
		return nil, errors.New("拆解单里一个知识点都没有")
	}
	o.Words = nonNil(jstrs(raw["words"], 16, 20))
	o.Figures = nonNil(jstrs(raw["figures"], 8, 120))
	o.Issues = nonNil(jstrs(raw["issues"], 6, 200))
	for _, v := range jarr(raw, "exercises") {
		if m := jobj(v); m != nil && jstr(m, "tests") != "" {
			o.Exercises = append(o.Exercises, OutlineExercise{clip(jstr(m, "tests"), 120), clip(jstr(m, "level"), 10)})
		} else if s, ok := v.(string); ok && strings.TrimSpace(s) != "" {
			o.Exercises = append(o.Exercises, OutlineExercise{Tests: clip(strings.TrimSpace(s), 120)})
		}
		if len(o.Exercises) == 10 {
			break
		}
	}
	return o, nil
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

// parseOutline 库里存的拆解单（JSON）；没有或坏了返回 nil
func parseOutline(s string) *StoryOutline {
	var raw map[string]any
	if strings.TrimSpace(s) == "" || json.Unmarshal([]byte(s), &raw) != nil {
		return nil
	}
	o, err := NormalizeOutline(raw)
	if err != nil {
		return nil
	}
	return o
}

// outlineText 拆解单 → 写故事时给编剧看的文字
func outlineText(o *StoryOutline) string {
	var b strings.Builder
	if o.Summary != "" {
		b.WriteString("这一课教什么：" + o.Summary + "\n")
	}
	b.WriteString("要教的知识点（按课本的顺序，故事要一个一个讲到）：\n")
	for i, p := range o.Points {
		fmt.Fprintf(&b, "%d. %s", i+1, p.Name)
		if p.Level != "" {
			b.WriteString("（要求：" + p.Level + "）")
		}
		if p.Teach != "" {
			b.WriteString("：" + p.Teach)
		}
		if p.Examples != "" {
			b.WriteString("。课本的讲法：" + p.Examples)
		}
		if p.Mistakes != "" {
			b.WriteString("。孩子容易错：" + p.Mistakes)
		}
		b.WriteString("\n")
	}
	if len(o.Words) > 0 {
		b.WriteString("新词、术语：" + strings.Join(o.Words, "、") + "\n")
	}
	if len(o.Figures) > 0 {
		b.WriteString("课本插图想说明：" + strings.Join(o.Figures, "；") + "\n")
	}
	if len(o.Exercises) > 0 {
		parts := make([]string, 0, len(o.Exercises))
		for _, e := range o.Exercises {
			s := e.Tests
			if e.Level != "" {
				s += "（" + e.Level + "）"
			}
			parts = append(parts, s)
		}
		b.WriteString("课后练习考的本领（作业照这些出新题）：" + strings.Join(parts, "；") + "\n")
	}
	if len(o.Issues) > 0 {
		b.WriteString("要注意（课本内容里可能有问题的地方，故事里按正确的讲）：" + strings.Join(o.Issues, "；") + "\n")
	}
	return b.String()
}
