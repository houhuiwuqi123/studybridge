package course

import (
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// ---------------------------------------------------------------- 工具

func isDigits(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

func joinNonEmpty(sep string, parts ...string) string {
	var out []string
	for _, p := range parts {
		if p != "" {
			out = append(out, p)
		}
	}
	return strings.Join(out, sep)
}

func nonBlank(items []string) []string {
	out := []string{}
	for _, x := range items {
		if strings.TrimSpace(x) != "" {
			out = append(out, x)
		}
	}
	return out
}

func q(typ, stem string) Question {
	return Question{Type: typ, Stem: stem, Options: []string{}, Answer: []string{}, Lang: "zh-CN"}
}

func at(arr []string, i int) string {
	if i < len(arr) {
		return arr[i]
	}
	return ""
}

func first[T any](arr []T, n int) []T {
	if len(arr) > n {
		return arr[:n]
	}
	return arr
}

// ---------------------------------------------------------------- 知识点 → 练习题（同前端 mock/course.ts pointQuestions）

// PointQuestions 按知识点的条目出题：
//
//	英语单词（单词|释义|emoji）：单词卡 + 听音选图（≥3 个带图的词）+ 连连看
//	英语句型：跟读 + 拼句子（第一句）
//	背诵：背诵检查
//	数学“算式=答案”：填空题
func PointQuestions(p Point, subject string) []Question {
	items := nonBlank(p.Items)
	out := []Question{}
	if len(items) == 0 {
		return out
	}
	switch {
	case subject == "english" && p.Kind == "words":
		type word struct{ word, meaning, emoji string }
		var words []word
		for _, x := range items {
			parts := strings.Split(x, "|")
			words = append(words, word{strings.TrimSpace(parts[0]), strings.TrimSpace(at(parts, 1)), strings.TrimSpace(at(parts, 2))})
		}
		for _, w := range first(words, 4) {
			x := q("word", w.word)
			x.Meaning, x.Emoji, x.Lang = w.meaning, w.emoji, "en-US"
			out = append(out, x)
		}
		var pics []word
		for _, w := range words {
			if w.emoji != "" {
				pics = append(pics, w)
			}
		}
		pics = first(pics, 4)
		if len(pics) >= 3 {
			target := pics[1]
			l := q("listen", target.word)
			l.Answer, l.Meaning, l.Lang = []string{"1"}, target.word+" "+target.meaning, "en-US"
			m := q("match", "把单词和图片连起来")
			m.Lang = "en-US"
			for _, w := range pics {
				l.Options = append(l.Options, w.emoji)
				m.Options = append(m.Options, w.word+"|"+w.emoji)
			}
			out = append(out, l, m)
		}
	case subject == "english" && p.Kind == "sentence":
		for _, s := range first(items, 3) {
			x := q("read", s)
			x.Lang = "en-US"
			out = append(out, x)
		}
		o := q("order", "把单词排成正确的句子")
		o.Answer, o.Lang = []string{items[0]}, "en-US"
		out = append(out, o)
	case p.Kind == "recite":
		x := q("recite", strings.Join(items, ""))
		x.Meaning = strings.TrimPrefix(p.Title, "背诵")
		if subject == "english" {
			x.Lang = "en-US"
		}
		out = append(out, x)
	case subject == "math":
		for _, it := range items {
			i := strings.LastIndex(it, "=")
			if i < 0 {
				continue
			}
			left, ans := strings.TrimSpace(it[:i]), strings.TrimSpace(it[i+1:])
			x := q("fill", left+" = ？")
			x.Answer = []string{ans}
			if strings.Contains(left, "（ ）") {
				x.Stem = left
				x.Explain = strings.Replace(left, "（ ）", "（"+ans+"）", 1)
			} else {
				x.Explain = left + " = " + ans
			}
			out = append(out, x)
		}
	}
	return out
}

// ---------------------------------------------------------------- 一课的练习（同前端 mock/lessonStudy.ts lessonQuestions）

var (
	hanRun    = regexp.MustCompile(`[\x{4e00}-\x{9fa5}]{2,}`)
	poemLine  = regexp.MustCompile(`^(.+?)，(.+?)[。！？]$`)
	poemPunct = regexp.MustCompile(`[，。！？]`)
	readable  = regexp.MustCompile(`[^。！？\n]{10,40}[。！？]`)
	wordStop  = set("我们", "他们", "你们", "自己", "什么", "这个", "那个", "一个", "没有", "不是", "就是", "可以", "因为", "所以", "但是", "还是", "起来", "一样", "时候", "这样", "那样", "已经", "还有", "只是")
)

func set(xs ...string) map[string]bool {
	m := make(map[string]bool, len(xs))
	for _, x := range xs {
		m[x] = true
	}
	return m
}

// bigrams 汉字串里相邻两个字组成的词
func bigrams(seg string) []string {
	r := []rune(seg)
	var out []string
	for i := 0; i+2 <= len(r); i++ {
		out = append(out, string(r[i:i+2]))
	}
	return out
}

// pickWords 课文里出现两次以上的常用两字词（用来造句）
func pickWords(text string, n int) []string {
	count := map[string]int{}
	var order []string
	for _, seg := range hanRun.FindAllString(text, -1) {
		for _, w := range bigrams(seg) {
			if wordStop[w] {
				continue
			}
			if count[w] == 0 {
				order = append(order, w)
			}
			count[w]++
		}
	}
	var hits []string
	for _, w := range order {
		if count[w] >= 2 {
			hits = append(hits, w)
		}
	}
	sort.SliceStable(hits, func(i, j int) bool { return count[hits[i]] > count[hits[j]] })
	return first(hits, n)
}

func makeQ(w string) Question {
	x := q("make", w)
	x.Answer = []string{w}
	x.Explain = "句子里要用上“" + w + "”，意思通顺、说完整就可以。"
	return x
}

// Sentence 英语课文里的一句
type Sentence struct {
	En string `json:"en"`
	Zh string `json:"zh"`
}

// LessonInput 出题用的材料
type LessonInput struct {
	Scope       *Scope
	EnSentences []Sentence // 英语：这个单元课文里的句子
	Text        string     // 从电子课本里读出的这一课文字（可能没有）
}

// LessonQuestions 一课的练习：
//
//	语文 —— 古诗补全诗句 + 背诵、生字词听写、用词语造句、朗读句子
//	数学 —— 计算题（知识点里的算式）
//	英语 —— 单词卡、听音选图、连连看、单词听写、句子跟读、拼句子
func LessonQuestions(in LessonInput) []Question {
	s := in.Scope
	subject := s.Subject
	zh := subject != "english"
	out := []Question{}
	for _, p := range s.Points {
		out = append(out, PointQuestions(p, subject)...)
	}
	// 古诗文：补全诗句
	if s.Lesson != nil && s.Lesson.Content != "" && zh {
		var lines []string
		for _, x := range strings.Split(s.Lesson.Content, "\n") {
			x = strings.TrimSpace(x)
			if poemPunct.MatchString(x) && utf8.RuneCountInString(x) <= 24 {
				lines = append(lines, x)
			}
		}
		for _, line := range first(lines, 3) {
			if m := poemLine.FindStringSubmatch(line); m != nil {
				x := q("fill", "补全诗句："+m[1]+"，（ ）。")
				x.Answer, x.Explain = []string{m[2]}, m[1]+"，"+m[2]+"。"
				out = append(out, x)
			}
		}
	}
	// 语文生字词：听写，前两个词造句
	if zh {
		for _, p := range s.Points {
			if p.Kind != "chars" && p.Kind != "words" {
				continue
			}
			var items []string
			for _, x := range p.Items {
				if w := strings.TrimSpace(strings.Split(x, "|")[0]); w != "" {
					items = append(items, w)
				}
			}
			for _, w := range first(items, 4) {
				x := q("dictation", w)
				x.Answer = []string{w}
				out = append(out, x)
			}
			n := 0
			for _, w := range items {
				if utf8.RuneCountInString(w) >= 2 && n < 2 {
					out = append(out, makeQ(w))
					n++
				}
			}
		}
	}
	// 电子课本里读出的课文：朗读 + 造句
	if in.Text != "" && zh {
		for _, sen := range first(readable.FindAllString(in.Text, -1), 2) {
			out = append(out, q("read", sen))
		}
		hasMake := false
		for _, x := range out {
			if x.Type == "make" {
				hasMake = true
			}
		}
		if !hasMake {
			for _, w := range pickWords(in.Text, 2) {
				out = append(out, makeQ(w))
			}
		}
	}
	// 英语：单词听写 + 课文句子跟读
	if subject == "english" {
		var words [][]string
		for _, p := range append(append([]Point{}, s.Points...), s.UnitPoints...) {
			if p.Kind == "words" {
				for _, x := range p.Items {
					words = append(words, strings.Split(x, "|"))
				}
			}
		}
		for _, w := range first(words, 3) {
			if word := strings.TrimSpace(w[0]); word != "" {
				x := q("dictation", word)
				x.Answer, x.Meaning, x.Lang = []string{word}, strings.TrimSpace(at(w, 1)), "en-US"
				out = append(out, x)
			}
		}
		n := 0
		for _, sen := range in.EnSentences {
			if len(strings.Split(sen.En, " ")) >= 3 && n < 2 {
				x := q("read", sen.En)
				x.Meaning, x.Lang = sen.Zh, "en-US"
				out = append(out, x)
				n++
			}
		}
	}
	// 这一课自己出的题不够：用单元知识点补
	if len(out) < 4 {
		for _, p := range s.UnitPoints {
			out = append(out, PointQuestions(p, subject)...)
		}
	}
	// 去重（同类型同题干只留一道），最多 12 道
	seen := map[string]bool{}
	var res []Question
	for _, x := range out {
		if k := x.Type + x.Stem; !seen[k] {
			seen[k] = true
			res = append(res, x)
		}
	}
	return first(res, 12)
}

// ---------------------------------------------------------------- 学习页（同前端 mock/lessonStudy.ts lessonGuide）

var tips = map[string]func(subject string) []string{
	"chars": func(string) []string {
		return []string{"写字先看笔顺，再看结构：左右结构的字左窄右宽，上下结构的字上紧下松。", "形近字放在一起比一比，找出不一样的那一笔。", "多音字要结合词语记读音。"}
	},
	"words": func(s string) []string {
		if s == "english" {
			return []string{"单词先听三遍再开口，注意重音在哪儿。", "记单词连着图和句子一起记，比单独背快。", "名词变复数、动词变第三人称时，词尾会变化。"}
		}
		return []string{"不懂的词先联系上下文猜一猜，再查字典核对。", "学会一个词，试着用它说一句完整的话。"}
	},
	"recite": func(string) []string {
		return []string{"先读懂意思再背，比死记快很多。", "按停顿分句背，背熟一句再加一句。", "背完不看书默写一遍，最容易错的字圈出来。"}
	},
	"read": func(s string) []string {
		if s == "english" {
			return []string{"跟读时模仿录音的语调，问句末尾一般往上扬。", "指着读，眼睛、嘴巴、手指一起动。"}
		}
		return []string{"读准字音，不加字、不漏字、不读破句子。", "读出停顿和语气：问句、感叹句的语气不一样。"}
	},
	"comprehend": func(string) []string {
		return []string{"先找每段的关键句，再连起来说说整篇讲了什么。", "回答问题要从文中找依据，别只凭感觉。"}
	},
	"write": func(string) []string {
		return []string{"动笔前先列提纲：先写什么、再写什么、最后写什么。", "写完大声读一遍，读不通的地方就是要改的地方。", "用上这一单元学到的好词好句。"}
	},
	"oral": func(string) []string {
		return []string{"说之前想清楚要说哪几点，按顺序说。", "别人说话时看着对方，听完再补充。"}
	},
	"concept": func(string) []string {
		return []string{"用自己的话把意思说一遍，说得出来才算懂。", "找一个生活中的例子，比背定义记得牢。"}
	},
	"calc": func(string) []string {
		return []string{"列竖式时相同数位要对齐。", "进位、退位的小 1 别忘了写。", "算完用另一种方法验算一遍。"}
	},
	"solve": func(string) []string {
		return []string{"先找出已知条件和要求的问题，用笔圈出来。", "看不明白就画图、画线段图。", "别忘了写单位和答句。"}
	},
	"measure": func(string) []string {
		return []string{"测量时从 0 刻度开始对齐。", "注意单位：先统一单位再计算。"}
	},
	"sentence": func(string) []string {
		return []string{"句子开头字母大写，句末加标点。", "问句的语序和陈述句不一样，注意 be 动词 / 助动词的位置。"}
	},
	"phonics": func(string) []string {
		return []string{"先听准音，再看字母组合怎么拼。", "同一个字母在不同单词里可能发不同的音。"}
	},
}

var (
	fracRe = regexp.MustCompile(`\d/\d`)
	zeroRe = regexp.MustCompile(`\d0\d|\d0\s*[×÷]|[×÷]\s*\d*0\b`)
)

func uniq(xs []string) []string {
	seen := map[string]bool{}
	out := []string{}
	for _, x := range xs {
		if !seen[x] {
			seen[x] = true
			out = append(out, x)
		}
	}
	return out
}

func pointNotes(p Point, subject string) []string {
	var out []string
	if f := tips[p.Kind]; f != nil {
		out = append(out, first(f(subject), 2)...)
	}
	text := strings.Join(p.Items, " ")
	if p.Kind == "calc" {
		if strings.Contains(text, "(") {
			out = append([]string{"有小括号的，先算括号里面的。"}, out...)
		}
		if strings.Contains(text, "÷") {
			out = append(out, "除法想着乘法口诀来试商，余数一定要比除数小。")
		}
		if fracRe.MatchString(text) {
			out = append([]string{"同分母分数相加减：分母不变，只把分子相加减。"}, out...)
		}
		if zeroRe.MatchString(text) {
			out = append(out, "数中间或末尾有 0 的，别把 0 漏掉。")
		}
	}
	if p.Kind == "recite" && len(p.Items) > 0 {
		out = append([]string{"背之前先把每一句的意思说一遍。"}, out...)
	}
	return first(uniq(out), 4)
}

var (
	linkStop   = set("生字", "字词", "朗读", "课文", "理解", "背诵", "练习", "解决", "问题", "认识", "单元", "句型", "单词", "口语", "交际", "习作", "词语", "学习", "看懂", "例题", "一练", "练一", "读本", "本课", "难懂", "精读", "说说", "讲讲")
	bookTitle  = regexp.MustCompile(`《[^》]*》`)
	enUnitHead = regexp.MustCompile(`^[A-Za-z][A-Za-z\s'’]*[：:]`)
	enWord3    = regexp.MustCompile(`[A-Za-z]{3,}`)
	linkKinds  = set("calc", "solve", "measure", "sentence", "phonics")
)

func titleKeys(t string) map[string]bool {
	out := map[string]bool{}
	core := enUnitHead.ReplaceAllString(bookTitle.ReplaceAllString(t, ""), "")
	for _, seg := range hanRun.FindAllString(core, -1) {
		for _, gram := range bigrams(seg) {
			if !linkStop[gram] && !strings.ContainsAny(gram, "的了和与及一是在中") {
				out[gram] = true
			}
		}
	}
	for _, w := range enWord3.FindAllString(core, -1) {
		out[strings.ToLower(w)] = true
	}
	return out
}

// PointLink 知识关联
type PointLink struct {
	PointId  int64  `json:"point_id"`
	UnitId   int64  `json:"unit_id"`
	LessonId int64  `json:"lesson_id"`
	Title    string `json:"title"`
	Where    string `json:"where"`
	Relation string `json:"relation"`
}

func (t *Tree) pointLinks(p Point) []PointLink {
	book := t.Points
	idx := -1
	for i, x := range book {
		if x.Id == p.Id {
			idx = i
		}
	}
	out := []PointLink{}
	if idx < 0 {
		return out
	}
	keys := titleKeys(p.Title)
	share := func(x Point) bool {
		for k := range titleKeys(x.Title) {
			if keys[k] {
				return true
			}
		}
		return false
	}
	var unitOrder []int64
	seen := map[int64]bool{}
	for _, x := range book {
		if !seen[x.UnitId] {
			seen[x.UnitId] = true
			unitOrder = append(unitOrder, x.UnitId)
		}
	}
	pos := func(id int64) int {
		for i, u := range unitOrder {
			if u == id {
				return i
			}
		}
		return -1
	}
	near := func(x Point) bool { d := pos(x.UnitId) - pos(p.UnitId); return d >= -1 && d <= 1 }
	elsewhere := func(x Point) bool { return !(x.UnitId == p.UnitId && x.LessonId == p.LessonId) }
	pick := func(list []Point) *Point {
		for i := range list {
			if share(list[i]) {
				return &list[i]
			}
		}
		if linkKinds[p.Kind] {
			for i := range list {
				if list[i].Kind == p.Kind && near(list[i]) {
					return &list[i]
				}
			}
		}
		return nil
	}
	var before, after []Point
	for i := idx - 1; i >= 0; i-- {
		if elsewhere(book[i]) {
			before = append(before, book[i])
		}
	}
	for i := idx + 1; i < len(book); i++ {
		if elsewhere(book[i]) {
			after = append(after, book[i])
		}
	}
	for _, c := range []struct {
		x   *Point
		rel string
	}{{pick(before), "before"}, {pick(after), "after"}} {
		if c.x != nil {
			out = append(out, PointLink{c.x.Id, c.x.UnitId, c.x.LessonId, c.x.Title, t.Where(*c.x), c.rel})
		}
	}
	return out
}

func itemShow(x, kind string) string {
	if kind == "calc" {
		return strings.TrimSpace(strings.Split(x, "=")[0])
	}
	return strings.TrimSpace(strings.Join(first(strings.Split(x, "|"), 2), " "))
}

// Guide 学习页：知识总结 + 整课提示 + 每个知识点的注意事项和知识关联
func (t *Tree) Guide(s *Scope) map[string]any {
	summary := []map[string]any{}
	points := []map[string]any{}
	for _, p := range s.Points {
		items := []string{}
		for _, x := range first(nonBlank(p.Items), 12) {
			items = append(items, itemShow(x, p.Kind))
		}
		summary = append(summary, map[string]any{"kind": p.Kind, "title": p.Title, "text": p.Detail, "items": items})
		points = append(points, map[string]any{"point_id": p.Id, "notes": pointNotes(p, s.Subject), "links": t.pointLinks(p)})
	}
	tipList := []string{}
	if s.Lesson != nil && s.Lesson.Optional {
		tipList = append(tipList, "这是略读课文：读懂大意、说出印象最深的地方就可以，不用逐字逐句学。")
	}
	if s.Lesson != nil && s.Lesson.Content != "" {
		tipList = append(tipList, "古诗文里的生僻字、多音字先看注释读准，再借助注释说说每句的意思。")
	}
	return map[string]any{"summary": summary, "tips": tipList, "points": points}
}

// ---------------------------------------------------------------- 判分（同前端 utils/practice.ts）

var (
	trailPunct = regexp.MustCompile(`[。.，,！!？?；;：:、"'“”‘’]+$`)
	numRe      = regexp.MustCompile(`^-?\d*\.?\d+$`)
	fracNumRe  = regexp.MustCompile(`^-?\d+/\d+$`)
)

// Normalize 全角转半角、去空白、统一大小写与常见符号
func Normalize(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r >= 0xFF01 && r <= 0xFF5E:
			r -= 0xFEE0
		case r == 0x3000:
			r = ' '
		}
		switch r {
		case 'x', 'X', '*':
			r = '×'
		case '÷':
			r = '/'
		}
		if unicode.IsSpace(r) {
			continue
		}
		b.WriteRune(r)
	}
	return strings.ToLower(trailPunct.ReplaceAllString(b.String(), ""))
}

func numOf(s string) (float64, bool) {
	if fracNumRe.MatchString(s) {
		a, b, _ := strings.Cut(s, "/")
		x, _ := strconv.ParseFloat(a, 64)
		y, _ := strconv.ParseFloat(b, 64)
		if y == 0 {
			return 0, false
		}
		return x / y, true
	}
	if numRe.MatchString(s) {
		v, err := strconv.ParseFloat(s, 64)
		return v, err == nil
	}
	return 0, false
}

func sameNumber(a, b string) bool {
	x, ok1 := numOf(a)
	y, ok2 := numOf(b)
	return ok1 && ok2 && math.Abs(x-y) < 1e-9
}

func isPaper(a string) bool { return strings.HasPrefix(a, "paper:") }

// IsObjective 是否由后端按答案复核（单词卡自评、听写本子自评、跟读背诵用前端结果）
func IsObjective(x Question, answer string) bool {
	switch x.Type {
	case "choice", "judge", "fill", "listen", "order", "make":
		return true
	case "dictation":
		return !isPaper(answer)
	}
	return false
}

func makeOk(x Question, answer string) bool {
	a := strings.TrimSpace(answer)
	w := strings.TrimSpace(at(x.Answer, 0))
	if w == "" {
		w = strings.TrimSpace(x.Stem)
	}
	if a == "" || w == "" {
		return false
	}
	if x.Lang == "en-US" {
		return strings.Contains(strings.ToLower(a), strings.ToLower(w)) && len(strings.Fields(a)) >= len(strings.Fields(w))+3
	}
	plain := strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || strings.ContainsRune("，。！？、,.!?", r) {
			return -1
		}
		return r
	}, a)
	return strings.Contains(a, w) && utf8.RuneCountInString(plain) >= utf8.RuneCountInString(w)+4
}

// Judge 选择 / 判断 / 听音选图 / 填空 / 听写 / 拼句子 / 造句是否答对
func Judge(x Question, answer string) bool {
	switch x.Type {
	case "choice", "judge", "listen":
		return answer == at(x.Answer, 0)
	case "order":
		return answer != "" && Normalize(answer) == Normalize(at(x.Answer, 0))
	case "fill":
		a := Normalize(answer)
		if a == "" {
			return false
		}
		for _, v := range x.Answer {
			if n := Normalize(v); n == a || sameNumber(n, a) {
				return true
			}
		}
		return false
	case "make":
		return makeOk(x, answer)
	case "dictation":
		if isPaper(answer) {
			return answer == "paper:1"
		}
		a := Normalize(answer)
		accept := x.Answer
		if len(accept) == 0 {
			accept = []string{x.Stem}
		}
		for _, v := range accept {
			if a != "" && Normalize(v) == a {
				return true
			}
		}
	}
	return false
}

// StarsOf 分数 → 星级
func StarsOf(score int) int {
	switch {
	case score >= 90:
		return 3
	case score >= 70:
		return 2
	case score >= 40:
		return 1
	}
	return 0
}

// Answer 单题作答记录
type Answer struct {
	QuestionId int64  `json:"question_id"`
	Answer     string `json:"answer"`
	Correct    bool   `json:"correct"`
	Score      int    `json:"score"`
	Attempts   int    `json:"attempts"`
	Hinted     bool   `json:"hinted"`
}

// Grade 复核一套题：客观题按答案判，主观题用前端的结果；第一次答对 100、第二次 60
func Grade(qs []Question, answers []Answer) (score, correct int, ok map[int64]bool, got map[int64]Answer) {
	ok, got = map[int64]bool{}, map[int64]Answer{}
	for _, a := range answers {
		got[a.QuestionId] = a
	}
	sum := 0
	for _, x := range qs {
		a, has := got[x.Id]
		if !has {
			continue
		}
		if IsObjective(x, a.Answer) {
			ok[x.Id] = Judge(x, a.Answer)
			if ok[x.Id] {
				if a.Attempts > 1 {
					sum += 60
				} else {
					sum += 100
				}
			}
		} else {
			ok[x.Id] = a.Correct
			sum += max(0, min(100, a.Score))
		}
		if ok[x.Id] {
			correct++
		}
	}
	if len(qs) > 0 {
		score = int(math.Round(float64(sum) / float64(len(qs))))
	}
	return
}
