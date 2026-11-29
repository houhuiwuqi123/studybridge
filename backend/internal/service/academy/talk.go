package academy

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"studybridge/internal/service/course"
	"studybridge/internal/service/llm"
)

// 星辰学院的「讲一讲」：每颗知识星按年级段备一节白板课（和课本的讲一讲同一个播放器、同一张 course_talk 表），
// 讲完做小检查（Checks 题库：答错换一道同一要点的题），课后在家动手做（Tryit）。
// 手写的微课（academy.json 的 lessons）当作备课素材：情境、真实任务、要点都从那里来。

// TalkVersion 提示词或讲稿格式改了就加一：老讲稿不再用，孩子打开时重新备课
const TalkVersion = 1

// Band 年级段：low 一二年级 / mid 三四年级 / high 五六年级（没填年级按中段）
func Band(grade int) string {
	switch {
	case grade >= 1 && grade <= 2:
		return "low"
	case grade >= 5:
		return "high"
	default:
		return "mid"
	}
}

// BandGrade 年级段里有代表性的年级（举手提问时告诉模型孩子多大）
func BandGrade(band string) int {
	return map[string]int{"low": 2, "mid": 4, "high": 6}[band]
}

// TalkKey 讲稿在 course_talk 里的 key
func TalkKey(course, node, band string) string {
	return fmt.Sprintf("a%d|%s:%s|%s", TalkVersion, course, node, band)
}

type bandRule struct {
	grade, style, asks, sections, steps, checkTypes string
	checks                                          int
}

var bandRules = map[string]bandRule{
	"low": {
		grade:      "一二年级",
		style:      "每步 1~2 句、不超过 50 字；多用比喻和身边的东西；板书字要少，多用 objects、flow 和 image；提问用 choice 和 say（不用 fill），选项要短",
		asks:       "2~3",
		sections:   "3",
		steps:      "6~10",
		checks:     5,
		checkTypes: "只用 choice 和 judge；choice 正好 3 个选项、每个不超过 12 个字",
	},
	"mid": {
		grade:      "三四年级",
		style:      "每步 1~3 句、不超过 70 字",
		asks:       "3~4",
		sections:   "3~4",
		steps:      "8~12",
		checks:     6,
		checkTypes: "四种题型都可以用，至少 3 种",
	},
	"high": {
		grade:      "五六年级",
		style:      "每步 1~3 句、不超过 80 字；可以多讲一层原理（为什么会这样、有什么限制、真实世界里怎么用）",
		asks:       "3~5",
		sections:   "4~5",
		steps:      "10~16",
		checks:     6,
		checkTypes: "四种题型都可以用，至少 3 种；至少 1 道把知识用到一个新情境里",
	},
}

var courseRules = map[string]string{
	"ai":      `人工智能与编程：多用孩子熟悉的东西打比方（视频推荐、语音助手、扫地机器人、手机相册认人）；讲指令、循环、算法时把步骤用 flow 画出来，或者用 text 一行一条写成中文“伪代码”（如“重复 4 次：前进 1 步、左转”）；讲数据、训练、偏差时用 table 摆出具体的例子。`,
	"science": `应用科学与工程：按“观察 → 提出猜想 → 设计实验（一次只改一个条件）→ 看结果 → 得出结论”的思路讲；先让孩子预测结果再揭晓；实验步骤用 flow，对比用 table，测量结果用 chart。`,
	"robot":   `机器人与设计：用“感知 → 决策 → 执行”的框架讲（flow）；举真实的机器人怎么做（扫地机器人、火星车、机械臂、无人机）；讲设计按“要解决什么问题 → 画草图 → 测试 → 改进”。`,
	"ethics":  `伦理与哲学：这门课没有标准答案。用一个两难的情境开场；把不同的看法和各自的理由并排摆出来（table 两列），不替孩子下结论；教孩子“说出立场 → 给出理由 → 想想反对的人会怎么说”；提问多用 say，让孩子说自己的想法和理由。checks 考的是会不会讲道理（哪个说法有理由、哪个只是情绪，哪个回应了反对意见），不要考观点本身的对错。`,
}

const talkHead = `你是“星辰学院”的老师，要把一个知识点备成一节“白板课”：你一边讲（讲解词会用语音读出来），一边在白板上写板书、画图；讲到关键处停下来问孩子，孩子也可以随时举手提问。
星辰学院不是课本课：要让孩子像科学家、工程师、思想者那样想问题——先遇到一个真实的难题，自己猜、自己想，再弄懂背后的道理，最后知道真实世界里谁在用它。

只输出一个 JSON 对象：
{"title":"这节课的标题","goal":"一句话：学完能做到什么","points":[{"title":"要点（短语）","detail":"一两句解释"}],"mistakes":["容易想错的地方"],"sections":[{"title":"小节标题","steps":[{"say":"讲解词","show":[板书元素],"ask":提问（可省略）}]}],"checks":[小检查题],"tryit":"课后在家动手做"}

板书元素（每一步 0~3 个）只能是这几种：
`

const talkChecks = `
小检查（checks）：讲完以后检查孩子懂了没有，一共 %d 道，每个要点 2 道左右（孩子答错时，会换同一个要点的另一道再试）：
{"type":"choice","point":0,"stem":"题目","options":["选项","选项","选项"],"answer":"正确选项的原文","explain":"讲解"}
{"type":"judge","point":0,"stem":"判断这句话对不对","answer":true,"explain":"讲解"}
{"type":"order","point":1,"stem":"把下面的步骤排好顺序","items":["第一步","第二步","第三步"],"explain":"讲解"}   —— items 按正确顺序写（程序会打乱），3~5 项，只用于确实有先后顺序的内容
{"type":"fill","point":1,"stem":"题目，要填的地方写成（ ）","answer":["可以接受的答案"],"explain":"讲解"}   —— 只用于答案是一两个词的，意思相同的说法都列上
—— 题型：%s。point 是考 points 里的第几条（从 0 数）。考的是懂没懂道理、会不会用到新情况里，不考原话背诵；不要和讲课时的提问一模一样；答案唯一，错的选项要是孩子真的可能想错的；题目只能是纯文字。`

const talkRules = `
怎么上这节课：
- 讲给 %s 的孩子听：讲解词像老师当面说话，亲切、口语、短句，%s；讲解词不要念板书，板书只写关键词和图。
- 孩子是一个人在家里跟着白板学（爸妈可能在旁边）：用“你”称呼，不要说“同学们”“分组讨论”“举手回答”这类课堂用语。
- 第一小节从一个真实的难题或情境开始（可以用备课素材里的情境和真实任务——真实发生过的航天、工程、科学故事），让孩子先猜、先想，再一步步讲清楚“为什么”，不要直接给结论。
- 全课提问 %s 次，要能引人思考：猜一猜结果、找一找原因、换个情况还对不对、你会怎么做；不要只问记忆题，开放的问题用 say。
- 讲道理要配图：流程和因果用 flow，比较用 table，数据用 chart，数量用 objects，关键的情境用 image。
- %s 个小节、一共 %s 步；最后一个小节做总结：回顾要点、提醒容易想错的地方，再说说真实世界里谁在用这个知识（什么岗位、什么工程）。
- points 3~5 条，是这个知识点的知识库，学完能拿它复习；mistakes 0~3 条。
- tryit：一个在家就能做、10 分钟以内、安全（不用火、不用刀、不碰电）的小实验或小游戏，1~3 句说清楚怎么做、看什么。
- 只讲你确定正确的科学事实；真实事件拿不准日期和数字，就不写具体数字。`

// talkSystem 星辰学院讲一讲的系统提示词
func talkSystem(courseKey, band string) string {
	b := bandRules[band]
	var s strings.Builder
	s.WriteString(talkHead)
	s.WriteString(course.TalkElemsCommon)
	s.WriteString("需要讲数量、数据、图形时也可以用：\n")
	s.WriteString(strings.TrimPrefix(course.TalkElemsMath, "数学\n"))
	s.WriteString(course.TalkAskSpec)
	fmt.Fprintf(&s, talkChecks, b.checks, b.checkTypes)
	fmt.Fprintf(&s, talkRules, b.grade, b.style, b.asks, b.sections, b.steps)
	s.WriteString("\n\n" + courseRules[courseKey])
	return s.String()
}

// talkMaterial 备课素材：知识点 + 手写微课
func talkMaterial(courseKey string, n *Node) string {
	var b strings.Builder
	name := courseKey
	for _, c := range Get().Courses {
		if c.Key == courseKey {
			name = c.Name
		}
	}
	fmt.Fprintf(&b, "课程：%s\n知识点：%s（%s）\n一句话介绍：%s\n启发问题：%s\n", name, n.Name, n.En, n.Desc, n.Question)
	if len(n.Needs) > 0 {
		names := []string{}
		for _, id := range n.Needs {
			if x := NodeOf(courseKey, id); x != nil {
				names = append(names, x.Name)
			}
		}
		b.WriteString("孩子已经学过：" + strings.Join(names, "、") + "\n")
	}
	l := Get().Lessons[courseKey+":"+n.Id]
	if l == nil {
		return b.String()
	}
	b.WriteString("\n备课素材（以前写的图文微课，可以用，也可以讲得更好）：\n")
	fmt.Fprintf(&b, "情境：%s\n", l.Hook)
	if m := l.Mission; m != nil {
		fmt.Fprintf(&b, "真实任务（%s）：%s 先让孩子猜：%s 揭晓：%s\n", m.Tag, m.Setup, m.Ask, m.Reveal)
	}
	b.WriteString("要点：" + strings.Join(l.Points, " ") + "\n")
	for _, w := range l.Words {
		fmt.Fprintf(&b, "关键词：%s（%s）：%s\n", w.Term, w.En, w.Def)
	}
	if l.Deeper != "" {
		b.WriteString("再深一点：" + l.Deeper + "\n")
	}
	if l.Role != nil {
		fmt.Fprintf(&b, "真实岗位：%s，%s\n", l.Role.Name, l.Role.Does)
	}
	if l.Tryit != "" {
		b.WriteString("动手做：" + l.Tryit + "\n")
	}
	return b.String()
}

// BuildTalk 让大模型备这颗星的课（试两次）
func BuildTalk(ctx context.Context, courseKey string, n *Node, band string, childID int64) (*course.Talk, string, error) {
	sys := talkSystem(courseKey, band)
	user := talkMaterial(courseKey, n)
	var lastErr error
	for try := 0; try < 2; try++ {
		res, err := llm.Chat(ctx, llm.Request{Scene: "lab_talk", ChildID: childID, System: sys, Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 8000, JSON: true, Timeout: 8 * time.Minute})
		if err != nil {
			if errors.Is(err, llm.ErrNoProvider) {
				return nil, "", errors.New("还没有配置大模型：请管理员在「AI 模型管理」里添加并填好 API Key")
			}
			lastErr = err
			continue
		}
		var raw map[string]any
		if err := llm.DecodeJSON(res.Text, &raw); err != nil {
			lastErr = errors.New("老师备的课格式不对")
			continue
		}
		t, err := NormalizeTalk(raw, n, llm.ImageProvider(ctx) != nil)
		if err != nil {
			lastErr = err
			continue
		}
		return t, res.Model, nil
	}
	return nil, "", lastErr
}

// NormalizeTalk 大模型给的 JSON → 讲稿（板书、提问的清理和课本一样）；小检查少于 3 道算没备好
func NormalizeTalk(raw map[string]any, n *Node, canDraw bool) (*course.Talk, error) {
	t := course.NormalizeTalk(raw, course.TalkInput{Subject: "academy", LessonTitle: n.Name, LessonKind: "academy"}, canDraw)
	if t == nil {
		return nil, errors.New("老师没有备出内容")
	}
	t.Homework = []course.TalkHW{}
	t.Checks = course.NormalizeChecks(raw["checks"], len(t.Points))
	if len(t.Checks) < 3 {
		return nil, errors.New("老师出的小检查不够")
	}
	if s, ok := raw["tryit"].(string); ok {
		t.Tryit = clipRunes(strings.TrimSpace(s), 200)
	}
	t.Subject = "academy"
	t.BuiltOn = time.Now().Unix()
	return t, nil
}

func clipRunes(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}
