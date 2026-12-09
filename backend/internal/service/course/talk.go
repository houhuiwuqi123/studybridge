package course

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/os/gctx"

	"studybridge/internal/service/llm"
)

// 讲一讲：大模型把一课备成一节“白板课”
//
//	本课要点（这一课的知识库）+ 讲稿（小节 → 步骤：讲解词 + 板书元素 + 停下来的提问）
//	讲稿按 talk_key 存（course_talk），同一份电子课本的同一段页码 / 同一课只备一次；
//	讲稿里的情境图（image）备好课以后在后台一张张画，画好写回讲稿（没有能画图的模型就一直是占位）

// TalkVersion 讲稿格式 / 提示词改了就加一，老讲稿自动作废重备
const TalkVersion = 3

type TalkPoint struct {
	Title  string `json:"title"`
	Detail string `json:"detail"`
}

type TalkLine struct {
	Speaker string `json:"speaker,omitempty"`
	En      string `json:"en"`
	Zh      string `json:"zh,omitempty"`
}

type TalkBar struct {
	Label string `json:"label"`
	Parts int    `json:"parts"`
}

type TalkBrace struct {
	Bar  int    `json:"bar"`
	From int    `json:"from"`
	To   int    `json:"to"`
	Text string `json:"text"`
}

type TalkAxis struct {
	From float64 `json:"from"`
	To   float64 `json:"to"`
	Step float64 `json:"step"`
}

type TalkMark struct {
	At   float64 `json:"at"`
	Text string  `json:"text"`
}

type TalkJump struct {
	From float64 `json:"from"`
	To   float64 `json:"to"`
	Text string  `json:"text"`
}

type TalkGroup struct {
	Emoji string `json:"emoji"`
	Count int    `json:"count"`
}

// TalkFrac 分数图：平均分成 parts 份，涂 fill 份
type TalkFrac struct {
	Parts int `json:"parts"`
	Fill  int `json:"fill"`
}

// TalkGrid 方格图：cols × rows 个格子；涂左上角 fill_cols × fill_rows 的一块，或按行涂前 count 个
type TalkGrid struct {
	Cols     int `json:"cols"`
	Rows     int `json:"rows"`
	FillCols int `json:"fill_cols"`
	FillRows int `json:"fill_rows"`
	Count    int `json:"count"`
}

// TalkChart 统计图：条形 / 折线
type TalkChart struct {
	Kind   string    `json:"kind"`
	Title  string    `json:"title"`
	Labels []string  `json:"labels"`
	Values []float64 `json:"values"`
	Unit   string    `json:"unit"`
}

type TalkMoney struct {
	Value string `json:"value"`
	Count int    `json:"count"`
}

type TalkWord struct {
	En    string `json:"en"`
	Zh    string `json:"zh,omitempty"`
	Emoji string `json:"emoji,omitempty"`
	Ipa   string `json:"ipa,omitempty"`
}

// TalkChar 生字：字 + 课文里的一个词（拼音由前端按词注音，避免多音字注错）
type TalkChar struct {
	Char string `json:"char"`
	Word string `json:"word,omitempty"`
}

// TalkHW 作业题：和讲一讲配套，交卷时和其他作业题一起判分（answer 同练习题：选择题是选项序号，判断题 1 / 0）
type TalkHW struct {
	Type    string   `json:"type"`
	Stem    string   `json:"stem"`
	Options []string `json:"options,omitempty"`
	Answer  []string `json:"answer"`
	Explain string   `json:"explain,omitempty"`
}

// TalkEl 板书上的一个元素（t 决定用哪些字段）
type TalkEl struct {
	T       string            `json:"t"`
	Text    string            `json:"text,omitempty"`
	Size    string            `json:"size,omitempty"`
	Mark    []string          `json:"mark,omitempty"`
	Circle  []string          `json:"circle,omitempty"`
	Lines   []string          `json:"lines,omitempty"`
	Title   string            `json:"title,omitempty"`
	Author  string            `json:"author,omitempty"`
	Dialog  []TalkLine        `json:"dialog,omitempty"`
	Op      string            `json:"op,omitempty"`
	A       string            `json:"a,omitempty"`
	B       string            `json:"b,omitempty"`
	Bars    []TalkBar         `json:"bars,omitempty"`
	Braces  []TalkBrace       `json:"braces,omitempty"`
	Unit    string            `json:"unit,omitempty"`
	Axis    *TalkAxis         `json:"axis,omitempty"`
	Marks   []TalkMark        `json:"marks,omitempty"`
	Jumps   []TalkJump        `json:"jumps,omitempty"`
	Shape   string            `json:"shape,omitempty"`
	Labels  map[string]string `json:"labels,omitempty"`
	Groups  []TalkGroup       `json:"groups,omitempty"`
	Head    []string          `json:"head,omitempty"`
	Rows    [][]string        `json:"rows,omitempty"`
	Items   []string          `json:"items,omitempty"`
	Fracs   []TalkFrac        `json:"fracs,omitempty"`
	Grid    *TalkGrid         `json:"grid,omitempty"`
	Chart   *TalkChart        `json:"chart,omitempty"`
	Time    string            `json:"time,omitempty"`
	Money   []TalkMoney       `json:"money,omitempty"`
	Words   []TalkWord        `json:"words,omitempty"`
	Letters string            `json:"letters,omitempty"`
	Sound   string            `json:"sound,omitempty"`
	Chars   []TalkChar        `json:"chars,omitempty"`
	Prompt  string            `json:"prompt,omitempty"`
	Alt     string            `json:"alt,omitempty"`
	URL     string            `json:"url,omitempty"`
	// 图：pending 等着画 / done 画好了 / none 没有能画图的模型 / failed 画失败了
	Status string `json:"status,omitempty"`
}

// TalkAsk 讲完这一步停下来问孩子
type TalkAsk struct {
	Type    string   `json:"type"` // choice / fill / say
	Q       string   `json:"q"`
	Options []string `json:"options,omitempty"`
	// choice：正确选项的原文（一项）；fill：可以接受的答案
	Answer  []string `json:"answer,omitempty"`
	Explain string   `json:"explain,omitempty"`
	Sample  string   `json:"sample,omitempty"`
	Lang    string   `json:"lang,omitempty"`
}

type TalkStep struct {
	Say  string   `json:"say"`
	Show []TalkEl `json:"show"`
	Ask  *TalkAsk `json:"ask,omitempty"`
	Page int      `json:"page,omitempty"`
}

type TalkSection struct {
	Title string     `json:"title"`
	Steps []TalkStep `json:"steps"`
}

// Talk 一节课
type Talk struct {
	Subject  string        `json:"subject"`
	Title    string        `json:"title"`
	Goal     string        `json:"goal"`
	Points   []TalkPoint   `json:"points"`
	Mistakes []string      `json:"mistakes"`
	Sections []TalkSection `json:"sections"`
	// Homework 和这节课配套的作业题（口语交际没有）
	Homework []TalkHW `json:"homework"`
	// 以下星辰学院用：Checks 小检查题库（每个要点两三道，答错换一道同类的），Tryit 课后在家动手做
	Checks  []TalkCheck `json:"checks,omitempty"`
	Tryit   string      `json:"tryit,omitempty"`
	BuiltOn int64       `json:"built_on"`
}

// TalkCheck 小检查的一道题
//
//	choice：options + answer（正确选项的原文）；judge：right；order：items 是正确顺序（前端打乱）；fill：answer 是可以接受的答案
//	point 是考哪个要点（points 的下标），答错时换同一个要点的另一道
type TalkCheck struct {
	Type    string   `json:"type"`
	Point   int      `json:"point"`
	Stem    string   `json:"stem"`
	Options []string `json:"options,omitempty"`
	Answer  []string `json:"answer,omitempty"`
	Right   bool     `json:"right,omitempty"`
	Items   []string `json:"items,omitempty"`
	Explain string   `json:"explain,omitempty"`
}

// TalkInput 备课用的材料
type TalkInput struct {
	Subject     string
	Edition     string
	Grade       int
	Term        int
	BookTitle   string
	UnitNo      string
	UnitTitle   string
	UnitGoal    string
	LessonNo    string
	LessonTitle string
	LessonKind  string
	Author      string
	// Material 课本内容（按页写好“【第 N 页】”）；没有电子课本时为空，只按知识点讲
	Material string
	PageFrom int
	PageTo   int
	Points   []Point
}

// ---------------------------------------------------------------- 材料

// PagesMaterial 电子课本几页整理好的内容 → 备课材料（每页前面标上 PDF 页码）
func PagesMaterial(pages []PageState) string {
	var b strings.Builder
	for _, p := range pages {
		if p.Content == nil || p.Content.PageType != "content" {
			continue
		}
		text := ContentPlain(p.Content)
		if strings.TrimSpace(text) == "" {
			continue
		}
		fmt.Fprintf(&b, "【第 %d 页】\n%s\n", p.Page, text)
	}
	return b.String()
}

// ContentPlain 整理好的一页 → 纯文字
func ContentPlain(c *Content) string {
	var b strings.Builder
	str := func(m map[string]any, k string) string { s, _ := m[k].(string); return strings.TrimSpace(s) }
	for _, x := range c.Blocks {
		switch str(x, "t") {
		case "heading":
			b.WriteString("【" + str(x, "text") + "】\n")
		case "poem":
			if t := str(x, "title"); t != "" {
				b.WriteString(t + "\n")
			}
			if a := str(x, "author"); a != "" {
				b.WriteString(a + "\n")
			}
			if ls, ok := x["lines"].([]any); ok {
				for _, l := range ls {
					if s, ok := l.(string); ok {
						b.WriteString(s + "\n")
					}
				}
			}
		case "sentence":
			if sp := str(x, "speaker"); sp != "" {
				b.WriteString(sp + ": ")
			}
			b.WriteString(str(x, "text") + "\n")
		case "math":
			if no := str(x, "no"); no != "" {
				b.WriteString(no + " ")
			}
			b.WriteString(str(x, "text") + "\n")
		default:
			b.WriteString(str(x, "text") + "\n")
		}
	}
	for k, v := range c.Notes {
		b.WriteString("注释" + k + "：" + v + "\n")
	}
	for _, t := range c.Tips {
		b.WriteString("课本提示：" + t + "\n")
	}
	return b.String()
}

// ---------------------------------------------------------------- 存取

// TalkRow course_talk 的一行
type TalkRow struct {
	Status     string
	Talk       *Talk
	Error      string
	ModifiedOn int64
}

// staleAfter 备课中的记录多久没动静就当作失败（服务重启过）
const staleAfter = 6 * time.Minute

// LoadTalk 读讲稿；没有返回 nil
func LoadTalk(ctx context.Context, key string) (*TalkRow, error) {
	row, err := g.Model("course_talk").Ctx(ctx).Where("talk_key", key).One()
	if err != nil || row.IsEmpty() {
		return nil, err
	}
	out := &TalkRow{Status: row["status"].String(), Error: row["error"].String(), ModifiedOn: row["modified_on"].Int64()}
	if out.Status == "working" && time.Since(time.Unix(out.ModifiedOn, 0)) > staleAfter && !inFlight(key) {
		out.Status, out.Error = "failed", "上次备课被打断了"
	}
	if s := row["talk"].String(); s != "" {
		var t Talk
		if json.Unmarshal([]byte(s), &t) == nil {
			out.Talk = &t
		}
	}
	return out, nil
}

var (
	makingMu sync.Mutex
	making   = map[string]chan struct{}{}
)

func inFlight(key string) bool {
	makingMu.Lock()
	defer makingMu.Unlock()
	_, ok := making[key]
	return ok
}

// MakeTalk 备课：已经在备的（别人刚点的）就等它备完；备好存进 course_talk 并在后台开始画图
func MakeTalk(ctx context.Context, key string, in TalkInput, userID, childID int64) (*Talk, error) {
	return MakeTalkWith(ctx, key, userID, childID, func(ctx context.Context) (*Talk, string, error) { return buildTalk(ctx, in, childID) })
}

// MakeTalkWith 同 MakeTalk，备课的方法由 build 给（星辰学院的讲一讲用自己的提示词）；讲稿一样存在 course_talk，按 key 区分
func MakeTalkWith(ctx context.Context, key string, userID, childID int64, build func(context.Context) (*Talk, string, error)) (*Talk, error) {
	makingMu.Lock()
	if ch, ok := making[key]; ok {
		makingMu.Unlock()
		select {
		case <-ch:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
		row, err := LoadTalk(ctx, key)
		if err != nil {
			return nil, err
		}
		if row == nil || row.Status != "done" || row.Talk == nil {
			msg := "备课没有成功，请再试一次"
			if row != nil && row.Error != "" {
				msg = row.Error
			}
			return nil, errors.New(msg)
		}
		return row.Talk, nil
	}
	ch := make(chan struct{})
	making[key] = ch
	makingMu.Unlock()
	defer func() {
		makingMu.Lock()
		delete(making, key)
		makingMu.Unlock()
		close(ch)
	}()

	now := time.Now().Unix()
	if _, err := g.Model("course_talk").Ctx(ctx).Data(g.Map{"talk_key": key, "status": "working", "error": "", "created_by": userID, "created_on": now, "modified_on": now}).Save(); err != nil {
		return nil, err
	}
	t, model, err := build(ctx)
	if err != nil {
		_, _ = g.Model("course_talk").Ctx(ctx).Where("talk_key", key).Data(g.Map{"status": "failed", "error": clip(err.Error(), 250), "modified_on": time.Now().Unix()}).Update()
		return nil, err
	}
	if _, err := g.Model("course_talk").Ctx(ctx).Where("talk_key", key).Data(g.Map{"status": "done", "talk": mustJSON(t), "model": clip(model, 64), "error": "", "modified_on": time.Now().Unix()}).Update(); err != nil {
		return nil, err
	}
	if hasPendingImage(t) {
		go drawTalkImages(key, childID)
	}
	return t, nil
}

func mustJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

// ---------------------------------------------------------------- 备课（调大模型）

// talkHead 课本讲一讲：角色和 JSON 结构
var talkHead = `你是一位特别会讲课的小学老师，要把课本里的一课备成一节“白板课”：你一边讲（讲解词会用语音读出来），一边在白板上写板书、画图；讲到关键处停下来问孩子，孩子也可以随时举手提问。课后还要留几道配套的作业题。

只输出一个 JSON 对象：
{"title":"这节课的标题","goal":"一句话：学完能做到什么","points":[{"title":"要点（短语）","detail":"一两句解释"}],"mistakes":["容易错的地方"],"sections":[{"title":"小节标题","steps":[{"say":"讲解词","show":[板书元素],"ask":提问（可省略）,"page":PDF页码（可省略）}]}],"homework":[作业题]}

板书元素（每一步 0~3 个）只能是这几种：
`

// TalkElemsCommon 板书元素：通用的几种（星辰学院的讲一讲也用）
var TalkElemsCommon = `通用
{"t":"text","text":"板书文字","size":"title|big|normal|small","mark":["要用荧光笔划出的词"],"circle":["要圈出来的词"]}
{"t":"table","head":["列名"],"rows":[["格子"]]}
{"t":"flow","items":["起因","经过","结果"],"text":"说明"}  —— 方框加箭头：结构、顺序、关系
{"t":"image","prompt":"画面描述","alt":"图注"}    —— 情境插图：整节课最多 2 张，只描述画面（人物、场景、物品、动作），不能要求画里出现文字、数字、算式
`

// TalkElemsMath 板书元素：数学（程序画图；星辰学院讲数量、数据时也用）
var TalkElemsMath = `数学
{"t":"calc","lines":["算式，一步一行"]}            —— 分数写成 3/4，乘除号用 × ÷
{"t":"vertical","op":"+","a":"356","b":"127"}      —— 竖式：op 是 + - × ÷，两个整数（÷ 时 a 是被除数、b 是一两位数的除数），结果和每一步由程序算
{"t":"bars","bars":[{"label":"小明","parts":3},{"label":"小红","parts":5}],"unit":"1份表示4个","braces":[{"bar":1,"from":3,"to":5,"text":"多8个"}]}
                                                   —— 线段图：每条线段分几份（同样长的一份代表同样多）；braces 在第 bar 条（从 0 数）线段的第 from 份到第 to 份下面画大括号
{"t":"numberline","from":0,"to":10,"step":1,"marks":[{"at":3,"text":"3"}],"jumps":[{"from":0,"to":3,"text":"+3"}]}
                                                   —— 数轴：刻度不超过 20 格；jumps 画成从 from 跳到 to 的弧线
{"t":"shape","shape":"rect|square|triangle|circle|parallelogram|trapezoid|cuboid|cube","labels":{"w":"6厘米","h":"4厘米"},"text":"图下的说明"}
                                                   —— 几何图形：labels 标在边上（w 底边或长，h 高或宽，r 半径，top 梯形上底，d 长方体的高）
{"t":"objects","groups":[{"emoji":"🍎","count":4},{"emoji":"🍎","count":4}],"text":"2 盘，每盘 4 个"}  —— 摆实物，一共不超过 30 个
{"t":"fraction","shape":"circle|bar","items":[{"parts":4,"fill":3}],"text":"3/4"}   —— 分数图：平均分成 parts 份、涂 fill 份，最多并排 3 个
{"t":"grid","cols":6,"rows":4,"fill":{"cols":3,"rows":2},"text":"说明"}             —— 方格图（每边不超过 12 格）：涂左上角 3 列 2 行；也可以用 "count":7 按行涂前 7 格。面积、周长、乘法的意义用它
{"t":"chart","kind":"bar|line","title":"图名","labels":["一月","二月"],"values":[12,18],"unit":"人"}  —— 条形 / 折线统计图，最多 8 项
{"t":"clock","time":"8:30","text":"8 时 30 分"}      —— 钟面
{"t":"money","items":[{"value":"1元","count":2},{"value":"5角","count":1}],"text":"一共 2 元 5 角"}  —— 人民币：value 只能是 1分 2分 5分 1角 2角 5角 1元 2元 5元 10元 20元 50元 100元
`

// talkElemsChinese 板书元素：语文
var talkElemsChinese = `语文
{"t":"poem","title":"诗题","author":"作者","lines":["一句一行"]}
{"t":"chars","items":[{"char":"晴","word":"晴天"}]}  —— 生字：田字格里写字、标拼音、能演示笔顺（拼音由程序注，不用写）；word 是课文里用到这个字的词；一次最多 6 个
`

// talkElemsEnglish 板书元素：英语
var talkElemsEnglish = `英语
{"t":"en","dialog":[{"speaker":"说话人","en":"英文原句","zh":"中文意思"}]}
{"t":"words","items":[{"en":"apple","zh":"苹果","emoji":"🍎","ipa":"/ˈæpl/"}]}  —— 单词卡，点一下能听；最多 8 个
{"t":"phonics","letters":"a","sound":"/æ/","words":["cat","bag","hat"]}  —— 字母组合和发音：words 里都要含有 letters，程序会把它标出来
`

// TalkAskSpec 讲到一半停下来提问的格式（星辰学院的讲一讲也用）
var TalkAskSpec = `
提问（ask）：讲完这一步停下来问孩子，三种：
{"type":"choice","q":"问题","options":["选项","选项","选项"],"answer":"正确选项的原文","explain":"为什么"}
{"type":"fill","q":"问题","answer":["可以接受的答案"],"explain":"为什么"}   —— 只用于答案是一个数或一两个词、能判断对错的；意思相同的说法都列进 answer（如“惊喜”“兴奋”）；开放性的问题（为什么、你觉得）一律用 say
{"type":"say","q":"请孩子说一说的要求","sample":"参考说法","lang":"zh 或 en"}
`

// talkTail 课本讲一讲：作业题和上课要求（%s 是年级）
var talkTail = `
作业题（homework，4~6 道；口语交际给空数组）：
{"type":"choice","stem":"题目","options":["选项","选项","选项"],"answer":"正确选项的原文","explain":"讲解"}
{"type":"judge","stem":"判断这句话对不对","answer":true,"explain":"讲解"}
{"type":"fill","stem":"题目，要填的地方写成（ ）","answer":["可以接受的答案"],"explain":"讲解"}
—— 和这节课讲的内容配套，先基础后提高，至少 1 道是讲过的例题换了数字或情境的变式；答案唯一、简短（fill 把意思相同的说法都列上）；不考大段默写；
   题目只能是纯文字：不要出“加点字”“看图”“连线”“下面的表格”这类要特殊排版或图片的题，拼音、字音题直接把字和拼音写在选项里。

怎么上这节课：
- 讲给 %s 的孩子听：讲解词像老师当面说话，亲切、口语、短句，每步 1~3 句、不超过 80 字；讲解词不要念板书，板书只写关键词、算式和图。
- 孩子是一个人在家里跟着白板学（爸妈可能在旁边）：用“你”称呼，不要说“同学们”“同桌”“分组讨论”“举手回答”这类课堂用语；要读、要演的就让孩子自己读、自己演。
- 讲解词里不要说“打开课本第几页”“看第几页”（课本页码对不上，讲哪一页用 page 字段标）；也不要布置“课后完成练习几第几题”（作业由 homework 出）。
- 先抛问题再讲道理：从生活里的情境或一个小疑问开始，让孩子先想、先猜，再一步步讲清楚“为什么”，不要直接给结论。全课提问 3~5 次，要能引人思考，不要只问记忆题。
- 依据给你的课本内容和知识点来讲，例题、数据用课本里的，可以补 1 道同类的变式题；不要编造课本里没有的事实；不要提页码、版权、出版信息。
- 3~5 个小节、一共 8~16 步；最后一个小节做总结：回顾要点、提醒易错点。
- 讲到课本某一页的内容时，用 page 标出那一页的 PDF 页码（材料里“【第 N 页】”的 N）。
- points 是这一课的知识库：3~6 条，覆盖这一课全部重要知识，学完能拿它复习；mistakes 0~4 条。
- 所有算式、答案必须正确：写之前自己验算一遍。`

// talkSystem 课本讲一讲的系统提示词（拼起来和拆开前一字不差）
var talkSystem = talkHead + TalkElemsCommon + TalkElemsMath + talkElemsChinese + talkElemsEnglish + TalkAskSpec + talkTail

var talkSubjectRules = map[string]string{
	"math": `数学：每个新知识都要配图讲道理——数量关系用线段图（bars），数的大小和加减用数轴（numberline），低年级多用实物（objects），图形用 shape，分数用 fraction，面积、周长和乘法的意义用方格图（grid），统计用 chart，认识钟表用 clock，认识人民币用 money，计算过程用 calc 或竖式（vertical，除法也能列竖式）。
讲例题按“读题 → 找出知道什么、要求什么 → 画图分析 → 列式计算 → 检验”的顺序，画图要和题里的数量一致。`,
	"english": `英语：用一个贴近生活的情境把这一课的对话、句型串起来；课文对话用 en 写上板书（en 必须是课本原句）。讲解词用中文，带出的英文单词和句子原样写英文。
新单词用 words（配 emoji 和中文），字母和发音规律用 phonics；重点句型用 text 写出来并 mark；至少 2 次 say 提问让孩子开口说英语（lang 用 en），sample 给出可以照着说的英文短句。`,
	"chinese": `语文：古诗、儿歌把原文用 poem 写上板书；现代文不要整篇抄，只摘关键句。讲清楚写了什么、怎么写的、为什么这样写（结构用 flow），挑重点字词讲（text + circle）。
这一课要会写的字用 chars 写在田字格里（3~6 个），讲清字形结构、容易写错的笔画；最后给朗读或背诵的方法。`,
	"oral":    `口语交际：这节课是练“说”的。先用情境讲清楚要说什么、怎样说清楚、怎样听别人说（要点用 flow 或 text），再给一段示范说法；然后至少 3 次 say 提问让孩子自己说（lang 用 zh），要求一次比一次高。homework 给空数组。`,
	"writing": `习作：讲清楚写什么、按什么顺序写（flow）、怎样写具体（举一两个好句子），最后用 say 让孩子先口头说一说打算怎么写。`,
	"garden":  `语文园地：按课本里有的板块分小节讲（识字加油站、字词句运用、日积月累、书写提示、我的发现等，有哪些讲哪些），每个板块一两步、配一次小提问；生字用 chars，日积月累用 poem 或 text 写上板书，最后用 say 让孩子背一背或说一说。`,
	"reading": `阅读课（快乐读书吧、略读课文等）：介绍这本书或这篇作品（作者、写了什么、有什么特点，用 flow 或 table 梳理），教一个读书方法（预测、做批注、边读边想象画面、提问等）并示范一次；用 say 让孩子说说读后的想法或想读哪一篇、为什么；不要把整本书的结局剧透出来。`,
}

var kindLabel = map[string]string{"text": "课文", "poem": "古诗文", "oral": "口语交际", "writing": "习作", "garden": "语文园地", "reading": "阅读", "part": "部分", "practice": "练习"}
var subjectLabel = map[string]string{"chinese": "语文", "math": "数学", "english": "英语"}

func gradeText(grade int) string {
	names := []string{"", "一", "二", "三", "四", "五", "六", "七", "八", "九"}
	if grade >= 1 && grade < len(names) {
		return names[grade] + "年级"
	}
	return "小学"
}

func talkRules(in TalkInput) string {
	if in.Subject == "chinese" {
		if r, ok := talkSubjectRules[in.LessonKind]; ok {
			return r
		}
	}
	return talkSubjectRules[in.Subject]
}

func buildTalk(ctx context.Context, in TalkInput, childID int64) (*Talk, string, error) {
	sys := fmt.Sprintf(talkSystem, gradeText(in.Grade)) + "\n\n" + talkRules(in)
	var b strings.Builder
	term := map[int]string{1: "上册", 2: "下册"}[in.Term]
	fmt.Fprintf(&b, "学科：%s；%s%s《%s》", subjectLabel[in.Subject], gradeText(in.Grade), term, in.BookTitle)
	if in.Edition != "" {
		b.WriteString("（" + in.Edition + "）")
	}
	b.WriteString("\n")
	fmt.Fprintf(&b, "单元：%s %s", in.UnitNo, in.UnitTitle)
	if in.UnitGoal != "" {
		fmt.Fprintf(&b, "（单元要点：%s）", strings.TrimSuffix(in.UnitGoal, "（参考）"))
	}
	b.WriteString("\n")
	if in.LessonTitle != "" {
		fmt.Fprintf(&b, "这节课：%s %s", in.LessonNo, in.LessonTitle)
		if l := kindLabel[in.LessonKind]; l != "" {
			b.WriteString("（" + l + "）")
		}
		if in.Author != "" {
			b.WriteString(" 作者：" + in.Author)
		}
		b.WriteString("\n")
	} else {
		b.WriteString("这节课：整个单元的导学\n")
	}
	if len(in.Points) > 0 {
		b.WriteString("知识点：\n")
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
		b.WriteString("\n课本内容：\n" + clip(in.Material, 9000))
	} else {
		// 没有电子课本：按这个版本、这个年级这一课通常教的内容来讲，不然只有课题和知识点会讲得很空
		ed := in.Edition
		if ed == "" {
			ed = map[string]string{"chinese": "统编版", "math": "人教版", "english": "人教版 PEP"}[in.Subject]
		}
		fmt.Fprintf(&b, "\n课本内容：（没有电子课本的内容。请按%s%s%s这一课通常教的内容来讲：例题、情境、对话可以自己编，但要符合这个年级的水平、紧扣课题和上面的知识点；古诗只用你确定无误的原文，不确定就不写原文；不要写 page）", ed, gradeText(in.Grade), term)
	}
	var lastErr error
	for try := 0; try < 2; try++ {
		res, err := llm.Chat(ctx, llm.Request{Scene: "course_talk", ChildID: childID, System: sys, Messages: []llm.Message{{Role: "user", Content: b.String()}}, MaxTokens: 8000, JSON: true, Timeout: 8 * time.Minute})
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
		t := NormalizeTalk(raw, in, llm.ImageProvider(ctx) != nil)
		if t == nil {
			lastErr = errors.New("老师没有备出内容")
			continue
		}
		t.Subject = in.Subject
		t.BuiltOn = time.Now().Unix()
		return t, res.Model, nil
	}
	return nil, "", lastErr
}

// ---------------------------------------------------------------- 讲稿清理：只留格式对的，数量、长度都限制住

func jstr(m map[string]any, k string) string {
	switch v := m[k].(type) {
	case string:
		return strings.TrimSpace(v)
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	}
	return ""
}

func jnum(m map[string]any, k string) (float64, bool) {
	switch v := m[k].(type) {
	case float64:
		return v, true
	case int:
		return float64(v), true
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
		return f, err == nil
	}
	return 0, false
}

func jarr(m map[string]any, k string) []any {
	a, _ := m[k].([]any)
	return a
}

func jobj(v any) map[string]any {
	m, _ := v.(map[string]any)
	return m
}

func jstrs(v any, max, n int) []string {
	var out []string
	switch x := v.(type) {
	case string:
		if s := strings.TrimSpace(x); s != "" {
			out = append(out, clip(s, n))
		}
	case float64:
		out = append(out, strconv.FormatFloat(x, 'f', -1, 64))
	case []any:
		for _, it := range x {
			if len(out) >= max {
				break
			}
			switch s := it.(type) {
			case string:
				if s = strings.TrimSpace(s); s != "" {
					out = append(out, clip(s, n))
				}
			case float64:
				out = append(out, strconv.FormatFloat(s, 'f', -1, 64))
			}
		}
	}
	return out
}

var (
	digitsRe    = regexp.MustCompile(`^\d{1,7}$`)
	enWordRe    = regexp.MustCompile(`^[A-Za-z][A-Za-z '’.-]*$`)
	moneyValues = map[string]bool{"1分": true, "2分": true, "5分": true, "1角": true, "2角": true, "5角": true, "1元": true, "2元": true, "5元": true, "10元": true, "20元": true, "50元": true, "100元": true}
)

// NormalizeTalk 大模型给的 JSON → 讲稿；一步都没有返回 nil
func NormalizeTalk(raw map[string]any, in TalkInput, canDraw bool) *Talk {
	t := &Talk{Title: clip(jstr(raw, "title"), 40), Goal: clip(jstr(raw, "goal"), 80), Points: []TalkPoint{}, Mistakes: []string{}}
	if t.Title == "" {
		t.Title = in.LessonTitle
	}
	for _, x := range jarr(raw, "points") {
		if len(t.Points) >= 8 {
			break
		}
		// 有的模型把要点写成一句话（“标题：解释”）
		if s, ok := x.(string); ok {
			s = strings.TrimSpace(s)
			ti, de, _ := strings.Cut(strings.Replace(s, ":", "：", 1), "：")
			if ti = clip(strings.TrimSpace(ti), 60); ti != "" {
				t.Points = append(t.Points, TalkPoint{Title: ti, Detail: clip(strings.TrimSpace(de), 160)})
			}
			continue
		}
		if m := jobj(x); m != nil {
			ti := clip(firstNonEmpty(jstr(m, "title"), jstr(m, "name"), jstr(m, "point")), 40)
			if ti != "" {
				t.Points = append(t.Points, TalkPoint{Title: ti, Detail: clip(firstNonEmpty(jstr(m, "detail"), jstr(m, "desc"), jstr(m, "content")), 160)})
			}
		}
	}
	t.Mistakes = jstrs(raw["mistakes"], 6, 120)
	if t.Mistakes == nil {
		t.Mistakes = []string{}
	}
	images, steps := 0, 0
	for _, sx := range jarr(raw, "sections") {
		sm := jobj(sx)
		if sm == nil || len(t.Sections) >= 8 {
			continue
		}
		sec := TalkSection{Title: clip(jstr(sm, "title"), 30)}
		for _, stx := range jarr(sm, "steps") {
			st := jobj(stx)
			if st == nil || steps >= 24 {
				continue
			}
			step := TalkStep{Say: clip(jstr(st, "say"), 220), Show: []TalkEl{}}
			for _, ex := range jarr(st, "show") {
				if len(step.Show) >= 4 {
					break
				}
				el := normEl(jobj(ex))
				if el == nil {
					continue
				}
				if el.T == "image" {
					if images >= 2 {
						continue
					}
					images++
					el.Status = "none"
					if canDraw {
						el.Status = "pending"
					}
				}
				step.Show = append(step.Show, *el)
			}
			step.Ask = normAsk(jobj(st["ask"]))
			if p, ok := jnum(st, "page"); ok && in.PageFrom > 0 && int(p) >= in.PageFrom && int(p) <= in.PageTo {
				step.Page = int(p)
			}
			if step.Say == "" && len(step.Show) == 0 && step.Ask == nil {
				continue
			}
			sec.Steps = append(sec.Steps, step)
			steps++
		}
		if len(sec.Steps) > 0 {
			t.Sections = append(t.Sections, sec)
		}
	}
	if steps == 0 {
		return nil
	}
	t.Homework = []TalkHW{}
	if in.LessonKind != "oral" {
		for _, x := range jarr(raw, "homework") {
			if len(t.Homework) >= 8 {
				break
			}
			if h := normHW(jobj(x)); h != nil {
				t.Homework = append(t.Homework, *h)
			}
		}
	}
	return t
}

// NormalizeChecks 小检查题库：只留格式对的，最多 12 道；points 是要点个数（point 超出范围的算 0）
func NormalizeChecks(raw any, points int) []TalkCheck {
	out := []TalkCheck{}
	list, _ := raw.([]any)
	for _, x := range list {
		m := jobj(x)
		if m == nil || len(out) >= 12 {
			continue
		}
		c := TalkCheck{Type: jstr(m, "type"), Stem: clip(firstNonEmpty(jstr(m, "stem"), jstr(m, "q")), 200), Explain: clip(jstr(m, "explain"), 200)}
		if p, ok := jnum(m, "point"); ok && int(p) >= 0 && int(p) < points {
			c.Point = int(p)
		}
		if c.Stem == "" {
			continue
		}
		switch c.Type {
		case "choice":
			c.Options = jstrs(m["options"], 4, 60)
			ans := jstr(m, "answer")
			ok := false
			for _, o := range c.Options {
				ok = ok || o == ans
			}
			if !ok && ans != "" && len(c.Options) > 0 {
				if i, isLetter := letterIdx[strings.ToUpper(ans[:1])]; isLetter && i < len(c.Options) && (len(ans) == 1 || strings.ContainsAny(ans[1:2], ".、．:： ")) {
					ans, ok = c.Options[i], true
				}
			}
			if len(c.Options) < 2 || !ok {
				continue
			}
			c.Answer = []string{ans}
		case "judge":
			h := normHW(map[string]any{"type": "judge", "stem": c.Stem, "answer": m["answer"]})
			if h == nil {
				continue
			}
			c.Right = h.Answer[0] == "1"
		case "order":
			c.Items = jstrs(firstOf(m, "items", "answer"), 6, 40)
			if len(c.Items) < 3 {
				continue
			}
		case "fill":
			c.Answer = jstrs(m["answer"], 6, 40)
			if len(c.Answer) == 0 {
				continue
			}
		default:
			continue
		}
		out = append(out, c)
	}
	return out
}

func firstOf(m map[string]any, keys ...string) any {
	for _, k := range keys {
		if v, ok := m[k]; ok && v != nil {
			return v
		}
	}
	return nil
}

// normHW 作业题：答案换成练习题的格式（选择题是选项序号，判断题 1 / 0）
func normHW(m map[string]any) *TalkHW {
	if m == nil {
		return nil
	}
	h := &TalkHW{Type: jstr(m, "type"), Stem: clip(jstr(m, "stem"), 200), Explain: clip(jstr(m, "explain"), 200)}
	if h.Stem == "" {
		return nil
	}
	switch h.Type {
	case "choice":
		h.Options = jstrs(m["options"], 4, 60)
		ans := jstr(m, "answer")
		if len(h.Options) < 2 || ans == "" {
			return nil
		}
		idx := -1
		for i, o := range h.Options {
			if o == ans {
				idx = i
			}
		}
		if idx < 0 {
			if i, ok := letterIdx[strings.ToUpper(ans[:1])]; ok && i < len(h.Options) && (len(ans) == 1 || strings.ContainsAny(ans[1:2], ".、．:： ")) {
				idx = i
			}
		}
		if idx < 0 {
			return nil
		}
		h.Answer = []string{strconv.Itoa(idx)}
	case "judge":
		v := ""
		switch a := m["answer"].(type) {
		case bool:
			v = map[bool]string{true: "1", false: "0"}[a]
		case string:
			switch strings.TrimSpace(a) {
			case "true", "对", "正确", "√", "✔", "1":
				v = "1"
			case "false", "错", "错误", "×", "✘", "0":
				v = "0"
			}
		case float64:
			if a == 1 || a == 0 {
				v = strconv.Itoa(int(a))
			}
		}
		if v == "" {
			return nil
		}
		h.Answer = []string{v}
	case "fill":
		h.Answer = jstrs(m["answer"], 6, 40)
		if len(h.Answer) == 0 {
			return nil
		}
	default:
		return nil
	}
	return h
}

// Questions 作业题 → 练习题（交给作业页出题、判分）
func (t *Talk) Questions(english bool) []Question {
	out := []Question{}
	for _, h := range t.Homework {
		x := q(h.Type, h.Stem)
		if h.Options != nil {
			x.Options = h.Options
		}
		x.Answer, x.Explain = h.Answer, h.Explain
		if english {
			x.Lang = "en-US"
		}
		out = append(out, x)
	}
	return out
}

// keepIn 只留在 text 里出现过的词（荧光笔、圈词要能在板书上找到）
func keepIn(text string, words []string) []string {
	var out []string
	for _, w := range words {
		if w != "" && strings.Contains(text, w) {
			out = append(out, w)
		}
	}
	return out
}

func normEl(m map[string]any) *TalkEl {
	if m == nil {
		return nil
	}
	el := &TalkEl{T: jstr(m, "t")}
	switch el.T {
	case "text":
		el.Text = clip(jstr(m, "text"), 140)
		if el.Text == "" {
			return nil
		}
		el.Size = jstr(m, "size")
		if el.Size != "title" && el.Size != "big" && el.Size != "small" {
			el.Size = "normal"
		}
		el.Mark = keepIn(el.Text, jstrs(m["mark"], 4, 30))
		el.Circle = keepIn(el.Text, jstrs(m["circle"], 4, 20))
	case "calc":
		el.Lines = jstrs(m["lines"], 8, 60)
		if len(el.Lines) == 0 {
			return nil
		}
	case "vertical":
		el.Op = strings.NewReplacer("x", "×", "X", "×", "*", "×", "－", "-", "＋", "+", "/", "÷").Replace(jstr(m, "op"))
		el.A, el.B = jstr(m, "a"), jstr(m, "b")
		if (el.Op != "+" && el.Op != "-" && el.Op != "×" && el.Op != "÷") || !digitsRe.MatchString(el.A) || !digitsRe.MatchString(el.B) {
			return nil
		}
		a, _ := strconv.Atoi(el.A)
		b, _ := strconv.Atoi(el.B)
		if el.Op == "-" && a < b {
			return nil
		}
		// 除法竖式：除数一两位、被除数最多 6 位
		if el.Op == "÷" && (b == 0 || len(el.B) > 2 || len(el.A) > 6) {
			return nil
		}
		if el.Op == "×" && len(el.B) > 3 {
			return nil
		}
	case "fraction":
		el.Shape = jstr(m, "shape")
		if el.Shape != "bar" {
			el.Shape = "circle"
		}
		for _, x := range jarr(m, "items") {
			fm := jobj(x)
			if fm == nil || len(el.Fracs) >= 3 {
				continue
			}
			p, _ := jnum(fm, "parts")
			f, _ := jnum(fm, "fill")
			if p >= 1 && p <= 12 && f >= 0 && f <= p {
				el.Fracs = append(el.Fracs, TalkFrac{Parts: int(p), Fill: int(f)})
			}
		}
		if len(el.Fracs) == 0 {
			return nil
		}
		el.Text = clip(jstr(m, "text"), 40)
	case "grid":
		cols, _ := jnum(m, "cols")
		rows, _ := jnum(m, "rows")
		if cols < 1 || cols > 12 || rows < 1 || rows > 12 {
			return nil
		}
		gd := &TalkGrid{Cols: int(cols), Rows: int(rows)}
		if fm := jobj(m["fill"]); fm != nil {
			fc, _ := jnum(fm, "cols")
			fr, _ := jnum(fm, "rows")
			gd.FillCols, gd.FillRows = min(int(fc), gd.Cols), min(int(fr), gd.Rows)
		}
		if n, ok := jnum(m, "count"); ok && gd.FillCols == 0 {
			gd.Count = max(0, min(int(n), gd.Cols*gd.Rows))
		}
		el.Grid = gd
		el.Text = clip(jstr(m, "text"), 40)
	case "chart":
		labels := jstrs(m["labels"], 8, 10)
		var values []float64
		for _, v := range jarr(m, "values") {
			if f, ok := jnum(map[string]any{"v": v}, "v"); ok && f >= 0 && len(values) < len(labels) {
				values = append(values, f)
			}
		}
		if len(labels) < 2 || len(values) != len(labels) {
			return nil
		}
		kind := jstr(m, "kind")
		if kind != "line" {
			kind = "bar"
		}
		el.Chart = &TalkChart{Kind: kind, Title: clip(jstr(m, "title"), 24), Labels: labels, Values: values, Unit: clip(jstr(m, "unit"), 6)}
	case "clock":
		el.Time = jstr(m, "time")
		hm := strings.Split(strings.ReplaceAll(el.Time, "：", ":"), ":")
		if len(hm) != 2 {
			return nil
		}
		h, e1 := strconv.Atoi(strings.TrimSpace(hm[0]))
		mi, e2 := strconv.Atoi(strings.TrimSpace(hm[1]))
		if e1 != nil || e2 != nil || h < 0 || h > 23 || mi < 0 || mi > 59 {
			return nil
		}
		el.Time = fmt.Sprintf("%d:%02d", h, mi)
		el.Text = clip(jstr(m, "text"), 30)
	case "money":
		for _, x := range jarr(m, "items") {
			mm := jobj(x)
			if mm == nil || len(el.Money) >= 6 {
				continue
			}
			v := jstr(mm, "value")
			n, _ := jnum(mm, "count")
			if moneyValues[v] && n >= 1 && n <= 10 {
				el.Money = append(el.Money, TalkMoney{Value: v, Count: int(n)})
			}
		}
		if len(el.Money) == 0 {
			return nil
		}
		el.Text = clip(jstr(m, "text"), 40)
	case "chars":
		for _, x := range jarr(m, "items") {
			cm := jobj(x)
			if cm == nil || len(el.Chars) >= 6 {
				continue
			}
			c := []rune(jstr(cm, "char"))
			if len(c) != 1 || c[0] < 0x4e00 || c[0] > 0x9fff {
				continue
			}
			w := clip(jstr(cm, "word"), 8)
			if !strings.ContainsRune(w, c[0]) {
				w = ""
			}
			el.Chars = append(el.Chars, TalkChar{Char: string(c), Word: w})
		}
		if len(el.Chars) == 0 {
			return nil
		}
	case "words":
		for _, x := range jarr(m, "items") {
			wm := jobj(x)
			if wm == nil || len(el.Words) >= 8 {
				continue
			}
			en := clip(jstr(wm, "en"), 40)
			if en == "" || !enWordRe.MatchString(en) {
				continue
			}
			e := jstr(wm, "emoji")
			if utf8.RuneCountInString(e) > 4 {
				e = ""
			}
			el.Words = append(el.Words, TalkWord{En: en, Zh: clip(jstr(wm, "zh"), 16), Emoji: e, Ipa: clip(jstr(wm, "ipa"), 30)})
		}
		if len(el.Words) == 0 {
			return nil
		}
	case "phonics":
		el.Letters = strings.ToLower(clip(jstr(m, "letters"), 6))
		el.Sound = clip(jstr(m, "sound"), 12)
		if el.Letters == "" {
			return nil
		}
		for _, w := range jstrs(m["words"], 6, 20) {
			if strings.Contains(strings.ToLower(w), el.Letters) {
				el.Items = append(el.Items, w)
			}
		}
		if len(el.Items) == 0 {
			return nil
		}
	case "bars":
		for _, x := range jarr(m, "bars") {
			bm := jobj(x)
			if bm == nil || len(el.Bars) >= 4 {
				continue
			}
			n, _ := jnum(bm, "parts")
			if n < 1 || n > 12 {
				continue
			}
			el.Bars = append(el.Bars, TalkBar{Label: clip(jstr(bm, "label"), 8), Parts: int(n)})
		}
		if len(el.Bars) == 0 {
			return nil
		}
		el.Unit = clip(jstr(m, "unit"), 24)
		for _, x := range jarr(m, "braces") {
			bm := jobj(x)
			if bm == nil || len(el.Braces) >= 3 {
				continue
			}
			bi, _ := jnum(bm, "bar")
			from, _ := jnum(bm, "from")
			to, _ := jnum(bm, "to")
			i := int(bi)
			if i < 0 || i >= len(el.Bars) || from < 0 || to <= from || int(to) > el.Bars[i].Parts {
				continue
			}
			el.Braces = append(el.Braces, TalkBrace{Bar: i, From: int(from), To: int(to), Text: clip(jstr(bm, "text"), 16)})
		}
	case "numberline":
		src := m
		if ax := jobj(m["axis"]); ax != nil {
			src = ax
		}
		from, ok1 := jnum(src, "from")
		to, ok2 := jnum(src, "to")
		step, ok3 := jnum(src, "step")
		if !ok3 || step <= 0 {
			step = 1
		}
		if !ok1 || !ok2 || to <= from || (to-from)/step > 20 || (to-from)/step < 2 || math.IsNaN(step) {
			return nil
		}
		el.Axis = &TalkAxis{From: from, To: to, Step: step}
		for _, x := range jarr(m, "marks") {
			mm := jobj(x)
			if at, ok := jnum(mm, "at"); mm != nil && ok && at >= from && at <= to && len(el.Marks) < 10 {
				el.Marks = append(el.Marks, TalkMark{At: at, Text: clip(jstr(mm, "text"), 10)})
			}
		}
		for _, x := range jarr(m, "jumps") {
			jm := jobj(x)
			if jm == nil || len(el.Jumps) >= 8 {
				continue
			}
			a, ok1 := jnum(jm, "from")
			b, ok2 := jnum(jm, "to")
			if ok1 && ok2 && a != b && a >= from && a <= to && b >= from && b <= to {
				el.Jumps = append(el.Jumps, TalkJump{From: a, To: b, Text: clip(jstr(jm, "text"), 10)})
			}
		}
	case "shape":
		el.Shape = jstr(m, "shape")
		switch el.Shape {
		case "rect", "square", "triangle", "circle", "parallelogram", "trapezoid", "cuboid", "cube":
		default:
			return nil
		}
		if lm := jobj(m["labels"]); lm != nil {
			el.Labels = map[string]string{}
			for _, k := range []string{"w", "h", "r", "top", "d"} {
				if v := clip(jstr(lm, k), 12); v != "" {
					el.Labels[k] = v
				}
			}
		}
		el.Text = clip(jstr(m, "text"), 50)
	case "objects":
		total := 0
		for _, x := range jarr(m, "groups") {
			gm := jobj(x)
			if gm == nil || len(el.Groups) >= 6 {
				continue
			}
			n, _ := jnum(gm, "count")
			e := jstr(gm, "emoji")
			if n < 1 || e == "" || total+int(n) > 40 {
				continue
			}
			if utf8.RuneCountInString(e) > 4 {
				e = string([]rune(e)[:4])
			}
			el.Groups = append(el.Groups, TalkGroup{Emoji: e, Count: int(n)})
			total += int(n)
		}
		if len(el.Groups) == 0 {
			return nil
		}
		el.Text = clip(jstr(m, "text"), 40)
	case "table":
		el.Head = jstrs(m["head"], 6, 20)
		for _, r := range jarr(m, "rows") {
			if len(el.Rows) >= 8 {
				break
			}
			if cells := jstrs(r, 6, 24); len(cells) > 0 {
				el.Rows = append(el.Rows, cells)
			}
		}
		if len(el.Rows) == 0 {
			return nil
		}
	case "flow":
		el.Items = jstrs(m["items"], 6, 18)
		if len(el.Items) < 2 {
			return nil
		}
		el.Text = clip(jstr(m, "text"), 40)
	case "poem":
		el.Lines = jstrs(m["lines"], 16, 40)
		if len(el.Lines) == 0 {
			return nil
		}
		el.Title, el.Author = clip(jstr(m, "title"), 20), clip(jstr(m, "author"), 20)
	case "en":
		for _, x := range jarr(m, "dialog") {
			lm := jobj(x)
			if lm == nil || len(el.Dialog) >= 8 {
				continue
			}
			if en := clip(jstr(lm, "en"), 160); en != "" {
				el.Dialog = append(el.Dialog, TalkLine{Speaker: clip(jstr(lm, "speaker"), 16), En: en, Zh: clip(jstr(lm, "zh"), 80)})
			}
		}
		if len(el.Dialog) == 0 {
			return nil
		}
	case "image":
		el.Prompt, el.Alt = clip(jstr(m, "prompt"), 300), clip(jstr(m, "alt"), 30)
		if el.Prompt == "" {
			return nil
		}
	default:
		return nil
	}
	return el
}

var letterIdx = map[string]int{"A": 0, "B": 1, "C": 2, "D": 3}

func normAsk(m map[string]any) *TalkAsk {
	if m == nil {
		return nil
	}
	a := &TalkAsk{Type: jstr(m, "type"), Q: clip(jstr(m, "q"), 120), Explain: clip(jstr(m, "explain"), 160)}
	if a.Q == "" {
		return nil
	}
	switch a.Type {
	case "choice":
		a.Options = jstrs(m["options"], 4, 40)
		ans := jstr(m, "answer")
		if len(a.Options) < 2 || ans == "" {
			return nil
		}
		hit := ""
		for _, o := range a.Options {
			if o == ans {
				hit = o
			}
		}
		// 有的模型答案写成 “B” 或 “B. xxx”
		if hit == "" {
			if i, ok := letterIdx[strings.ToUpper(ans[:1])]; ok && i < len(a.Options) && (len(ans) == 1 || strings.ContainsAny(ans[1:2], ".、．:： ")) {
				hit = a.Options[i]
			}
		}
		if hit == "" {
			return nil
		}
		a.Answer = []string{hit}
	case "fill":
		a.Answer = jstrs(m["answer"], 6, 30)
		if len(a.Answer) == 0 {
			return nil
		}
	case "say":
		a.Sample = clip(jstr(m, "sample"), 200)
		a.Lang = jstr(m, "lang")
		if a.Lang != "en" {
			a.Lang = "zh"
		}
	default:
		return nil
	}
	return a
}

// ---------------------------------------------------------------- 情境图：备好课以后在后台一张张画

var imgMu sync.Mutex

func hasPendingImage(t *Talk) bool {
	for _, s := range t.Sections {
		for _, st := range s.Steps {
			for _, el := range st.Show {
				if el.T == "image" && el.Status == "pending" {
					return true
				}
			}
		}
	}
	return false
}

const imageStyle = "儿童绘本风格的水彩插画，柔和明亮的色彩，线条干净，留白多，适合小学生看。画面里不要出现任何文字、字母、数字、算式或符号。画面："

func drawTalkImages(key string, childID int64) {
	ctx := gctx.New()
	dir := filepath.Join(g.Cfg().MustGet(ctx, "app.storagePath", "storage").String(), "media", "talk")
	for n := 0; n < 3; n++ { // 一节课最多 2 张图，多一轮防止漏掉
		row, err := LoadTalk(ctx, key)
		if err != nil || row == nil || row.Talk == nil {
			return
		}
		prompt := ""
		for _, s := range row.Talk.Sections {
			for _, st := range s.Steps {
				for _, el := range st.Show {
					if prompt == "" && el.T == "image" && el.Status == "pending" {
						prompt = el.Prompt
					}
				}
			}
		}
		if prompt == "" {
			return
		}
		status, url := "done", ""
		img, ext, err := llm.Image(ctx, "talk_image", childID, imageStyle+prompt)
		if err == nil {
			sum := sha1.Sum([]byte(key + "|" + prompt))
			name := hex.EncodeToString(sum[:10]) + "." + ext
			if err = os.MkdirAll(dir, 0o755); err == nil {
				err = os.WriteFile(filepath.Join(dir, name), img, 0o644)
			}
			url = "/media/talk/" + name
		}
		if err != nil {
			g.Log().Warning(ctx, "讲一讲画图失败：", err)
			status = "failed"
			if errors.Is(err, llm.ErrNoImageProvider) {
				status = "none"
			}
		}
		setImage(ctx, key, prompt, status, url)
	}
}

// setImage 把画好的图写回讲稿（重新读一遍，讲稿可能已经重备过了）
func setImage(ctx context.Context, key, prompt, status, url string) {
	imgMu.Lock()
	defer imgMu.Unlock()
	row, err := LoadTalk(ctx, key)
	if err != nil || row == nil || row.Talk == nil {
		return
	}
	hit := false
	for i := range row.Talk.Sections {
		for j := range row.Talk.Sections[i].Steps {
			for k := range row.Talk.Sections[i].Steps[j].Show {
				el := &row.Talk.Sections[i].Steps[j].Show[k]
				if el.T == "image" && el.Prompt == prompt && el.Status == "pending" {
					el.Status, el.URL, hit = status, url, true
				}
			}
		}
	}
	if hit {
		_, _ = g.Model("course_talk").Ctx(ctx).Where("talk_key", key).Data(g.Map{"talk": mustJSON(row.Talk), "modified_on": time.Now().Unix()}).Update()
	}
}

// ResumeTalkImages 服务启动时：把上次没画完的图接着画
func ResumeTalkImages() {
	ctx := gctx.New()
	rows, err := g.Model("course_talk").Ctx(ctx).Fields("talk_key").Where("status", "done").WhereLike("talk", `%"status":"pending"%`).All()
	if err != nil {
		return
	}
	go func() {
		for _, r := range rows {
			drawTalkImages(r["talk_key"].String(), 0)
		}
	}()
}

// ---------------------------------------------------------------- 举手提问

// AnswerHand 孩子上课时举手提问：老师用几句话回答
func AnswerHand(ctx context.Context, in TalkInput, t *Talk, context_, question string, childID int64) (string, error) {
	sys := fmt.Sprintf(`你正在给%s的孩子上《%s》这节课（%s），孩子举手提了一个问题。
用 1~4 句口语回答，不超过 120 字，不要用 Markdown、不要列表。先肯定孩子会提问；能引导孩子自己想的，先给一点提示再说答案；
和这节课无关的问题简短回答后把话题拉回课堂；不确定的事情直说不确定，不要编。`, gradeText(in.Grade), firstNonEmpty(in.LessonTitle, in.UnitTitle), firstNonEmpty(subjectLabel[in.Subject], in.BookTitle))
	var b strings.Builder
	if t != nil {
		b.WriteString("这节课的要点：\n")
		for _, p := range t.Points {
			b.WriteString("- " + p.Title + "：" + p.Detail + "\n")
		}
	}
	if context_ != "" {
		b.WriteString("刚才讲到：" + clip(context_, 400) + "\n")
	}
	b.WriteString("孩子的问题：" + clip(question, 200))
	res, err := llm.Chat(ctx, llm.Request{Scene: "course_talk_hand", ChildID: childID, System: sys, Messages: []llm.Message{{Role: "user", Content: b.String()}}, MaxTokens: 600, Timeout: 3 * time.Minute})
	if err != nil {
		if errors.Is(err, llm.ErrNoProvider) {
			return "", errors.New("还没有配置大模型，老师暂时没法回答")
		}
		return "", err
	}
	return clip(strings.TrimSpace(strings.ReplaceAll(res.Text, "*", "")), 300), nil
}

func firstNonEmpty(xs ...string) string {
	for _, x := range xs {
		if x != "" {
			return x
		}
	}
	return ""
}
