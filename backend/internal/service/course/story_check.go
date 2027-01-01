package course

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/big"
	"regexp"
	"slices"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

// 故事课的核对（2026-12-09，参考 Papermorph 的“答案用代码算”）：大模型写的数字不全信，程序再算一遍。
//
//	⓪ 每页至少要有一个在书页上动手的地方（task）、选择题不超过 2 道、选错的选项都写了为什么不对、找一找要的东西在 things 里：
//	   不合格的记下来（大模型有时整课只讲不问，或者全出成选择题；参考 Papermorph：能在画面上做的就别选文字）
//	① 选择题 / 作业写了 calc（算式，或 count(纸片 id 前缀) 数这一步书页上看得见的纸片）：程序算出得数，
//	   找到值等于它的选项；答案序号标错了直接改正，选项里没有正确答案就记下来要核对
//	② 讲的话、答对后的解释、选错的解释里写出的算式（3+4=7、7÷2=3……1、1/4+2/4=3/4）：算得不对记下来；
//	   标了 oops 的步骤（角色故意说错、先错一次再弄明白）讲的话不核对
//	③ 只有一个算式的判断题（“6+2=9”）：按算式对不对改正答案
//	④ 数学课里选项全是数、却没写 calc 的选择题：记下来（程序没法核对）
//	⑤ 选项里要有字（汉字、字母或数字）：只有图标（🍎）或空着的，学习助手读选项时合成声音会失败（2026-12-26 用户定）
//
// 改正的记成 fixed，要人核对的记成 check；生成时有 check 的会让大模型照着改一轮

// StoryNote 核对的结果：level fixed 程序已改正 / check 要核对
type StoryNote struct {
	Level string `json:"level"`
	Text  string `json:"text"`
}

func (n StoryNote) String() string { return n.Text }

// checkStory 核对脚本（NormalizeStory 的输出）：改正能改的，返回改过的脚本和核对结果
func checkStory(script, subject string) (string, []StoryNote) {
	var raw map[string]any
	if err := json.Unmarshal([]byte(script), &raw); err != nil {
		return script, nil
	}
	if subject == "" {
		subject = jstr(raw, "subject")
	}
	c := &checker{math: subject == "math"}
	for i, sp := range jarr(raw, "spreads") {
		if m := jobj(sp); m != nil {
			c.spread(i+1, m)
		}
	}
	for i, h := range jarr(raw, "homework") {
		if m := jobj(h); m != nil {
			c.homework(i+1, m)
		}
	}
	c.spreadAnswers(jarr(raw, "homework"))
	c.learned(raw)
	c.finalBadge(jarr(raw, "spreads"))
	// 数学课光掀翻盖看答案不行：孩子要自己算一算（或一次数一数）
	if c.math && c.asks == 0 && c.counts == 0 && len(jarr(raw, "spreads")) > 0 {
		c.add("check", "整课", "没有一道要孩子自己算一算的选择题（ask），数学课每页最好有 1 道（或一次数一数），翻盖用来看提示或验证")
	}
	if c.math && c.countAsks > 0 && c.counts == 0 {
		c.add("check", "整课", "有数书页上东西的题，但没让孩子点着数（用数一数 count）")
	}
	if !c.changed {
		return script, c.notes
	}
	return mustJSON(raw), c.notes
}

type checker struct {
	math      bool
	asks      int // 故事里的选择题（不算作业）
	counts    int // 数一数（count）
	countAsks int // calc 里用了 count( 的选择题
	notes     []StoryNote
	changed   bool
}

func (c *checker) add(level, where, format string, a ...any) {
	if len(c.notes) >= 30 {
		return
	}
	c.notes = append(c.notes, StoryNote{level, where + "：" + fmt.Sprintf(format, a...)})
}

func (c *checker) spread(n int, m map[string]any) {
	// 每一步书页上看得见哪些纸片（count 按它数）：一开始不是 hidden 的，show 出场、hide 退场；要点的纸片孩子端会先让它出场
	visible := map[string]bool{}
	var stands, taps []string // taps：能点一点、找一找的（立牌、面板、字牌，和 story.ts tappable 一样）
	flapIDs := map[string]bool{}
	hasItems := len(jarr(m, "items")) > 0 // 只有 steps 的残缺脚本（测试用）不查点不点得到
	seen := map[string]bool{}
	pos := map[string][3]float64{} // 纸片 x、y、w（数一数查挤不挤）
	for _, it := range jarr(m, "items") {
		im := jobj(it)
		if im == nil || jstr(im, "id") == "" {
			continue
		}
		id := jstr(im, "id")
		// id 重复的孩子端只留第一个（story.ts 的 item），这里一样只数一次（架构师 12-23：前后端数法对齐）
		if seen[id] {
			continue
		}
		seen[id] = true
		visible[id] = im["hidden"] != true
		if jstr(im, "kind") == "panel" {
			// 孩子端面板只留前 3 行、每行 16 字（story.ts item），多的孩子看不见（产品 12-31：U2 家庭树第 4 行被丢）
			if ls := jarr(im, "lines"); len(ls) > 3 {
				c.add("check", fmt.Sprintf("第 %d 页", n), "面板 %s 写了 %d 行，孩子端只显示前 3 行：拆成两块面板或删行", id, len(ls))
			}
			for _, l := range jarr(im, "lines") {
				if ls, ok := l.(string); ok && utf8.RuneCountInString(ls) > 16 {
					c.add("check", fmt.Sprintf("第 %d 页", n), "面板 %s 的「%s」超过 16 字，孩子端会截掉", id, ls)
				}
			}
			// 孩子端面板最窄 80（story.ts num(m.w, 160, 80, 300)），写窄了会被撑宽、和挨着的叠上（测试员 01-01：三下 U6 八张 56 宽的单词卡叠成一摞）
			if w, ok := jnum(im, "w"); ok && w < 80 {
				c.add("check", fmt.Sprintf("第 %d 页", n), "面板 %s 宽 %.0f，孩子端会撑到 80，挨着的面板会叠上：宽度写到 80 以上、间距跟着放大", id, w)
			}
		}
		if k := jstr(im, "kind"); k == "stand" || k == "panel" || k == "sign" {
			taps = append(taps, id)
		} else if k == "flap" {
			flapIDs[id] = true
		}
		if jstr(im, "kind") == "stand" {
			stands = append(stands, id)
			x, okx := jnum(im, "x")
			y, oky := jnum(im, "y")
			w, _ := jnum(im, "w")
			if okx && oky {
				pos[id] = [3]float64{x, y, w}
			}
		}
	}
	count := func(prefix string) int {
		k := 0
		for _, id := range stands {
			if strings.HasPrefix(id, prefix) && visible[id] {
				k++
			}
		}
		return k
	}
	tasks, asks := 0, 0          // 这一页在书页上动手的、选择题
	prevTap, prevCount := "", "" // 上一步是“点 X数字”/ 数一数 prefix（接着问同一个数时提醒）
	for j, st := range jarr(m, "steps") {
		sm := jobj(st)
		if sm == nil {
			continue
		}
		where := fmt.Sprintf("第 %d 页第 %d 步", n, j+1)
		// focus 孩子端按列表读（story.ts arr(o.focus)），写成字符串就当没有，那张图不会闪（产品 12-30）
		if f, ok := sm["focus"]; ok {
			if fs, isArr := f.([]any); !isArr {
				c.add("check", where, "focus 要写成列表（[\"id\"]），现在孩子端读不到")
			} else {
				for _, x := range fs {
					if id, _ := x.(string); !seen[id] {
						c.add("check", where, "focus 指的 %v 不在这一页的纸片里", x)
					}
				}
			}
		}
		if t := jobj(sm["task"]); t != nil && jobj(sm["ask"]) == nil {
			tasks++
			if jstr(t, "type") == "find" {
				// 这一步和下一步讲的话：去掉点不到的东西以后，话里还提到它要人改
				talk := jstr(sm, "say") + jstr(t, "hint")
				if ss := jarr(m, "steps"); j+1 < len(ss) {
					talk += jstr(jobj(ss[j+1]), "say")
				}
				c.find(where, t, taps, talk)
			}
		}
		if jobj(sm["ask"]) != nil {
			asks++
			c.asks++
		}
		for _, a := range jarr(sm, "acts") {
			if am := jobj(a); am != nil && (jstr(am, "op") == "show" || jstr(am, "op") == "hide") {
				visible[jstr(am, "id")] = jstr(am, "op") == "show"
			}
		}
		thisTap, thisCount := "", ""
		if t := jobj(sm["task"]); t != nil && jobj(sm["ask"]) == nil {
			switch jstr(t, "type") {
			case "tap":
				visible[jstr(t, "id")] = true
				thisTap = jstr(t, "id")
				// 孩子端 tap 只认这一页的立牌和面板，别的整步任务被丢掉、孩子不用点就往下走（产品 12-31 三下第一批）
				if hasItems && !slices.Contains(taps, thisTap) {
					how := "不是这一页的立牌、面板或字牌"
					if flapIDs[thisTap] {
						how = "是翻盖（翻盖要用 open）"
					}
					c.add("check", where, "点一点的 %s %s，孩子端点不到，这一步的任务会被丢掉", thisTap, how)
				}
			case "open":
				if hasItems && !flapIDs[jstr(t, "id")] {
					c.add("check", where, "掀翻盖的 %s 不是这一页的翻盖，孩子端会把这一步的任务丢掉", jstr(t, "id"))
				}
			case "find":
				// 孩子端找一找让能点的都出场（架构师 12-23：前后端数法对齐）
				for _, x := range jarr(t, "things") {
					if xm := jobj(x); xm != nil {
						visible[jstr(xm, "id")] = true
					}
				}
			case "count":
				// 数一数要在这一步 acts 演完以后数（和 ask 的 calc 一样）
				c.counts++
				thisCount = c.count(where, t, stands, count)
				c.countRoom(where, thisCount, stands, visible, pos)
			}
		}
		if q := jobj(sm["ask"]); q != nil {
			calc := strings.ReplaceAll(jstr(q, "calc"), " ", "")
			if strings.Contains(calc, "count(") {
				c.countAsks++
			}
			// 题目里有算式（“2+1 等于几？”）是在讲加减，不是“点最后一个再问有几个”
			if c.math && prevTap != "" && !strings.ContainsAny(normMath(jstr(q, "q")), "+-×÷") {
				if x := strings.TrimRight(prevTap, "0123456789"); x != prevTap && calc == "count("+x+")" {
					c.add("check", where, "点最后一个再问有几个，改成数一数（count）")
				}
			}
			if prevCount != "" && calc == "count("+prevCount+")" {
				c.add("check", where, "刚数完又问同一个数，删掉这道题，或者改问用到这个数的新问题")
			}
		}
		prevTap, prevCount = thisTap, thisCount
		if sm["oops"] != true { // 这一步是角色故意说错（先错一次再弄明白），讲的话不核对
			c.text(where, "讲的话", jstr(sm, "say"))
		}
		q := jobj(sm["ask"])
		if q == nil {
			continue
		}
		c.text(where, "答对后的话", jstr(q, "explain"))
		for _, w := range jarr(q, "wrong") {
			if wm := jobj(w); wm != nil {
				c.text(where, "选错时的话", jstr(wm, "say"))
			}
		}
		opts := make([]string, 0, 4)
		for _, o := range jarr(q, "options") {
			if om := jobj(o); om != nil {
				opts = append(opts, jstr(om, "text"))
			} else if s, ok := o.(string); ok {
				opts = append(opts, s)
			}
		}
		c.optLen(where, opts)
		c.choice(where, q, jstr(q, "q"), opts, count)
		c.wrongs(where, q, opts)
	}
	if tasks == 0 {
		c.add("check", fmt.Sprintf("第 %d 页", n), "没有在书页上动手的地方（每页至少要有一个 task：点一点、掀翻盖、找一找）")
	}
	if asks > 2 {
		c.add("check", fmt.Sprintf("第 %d 页", n), "有 %d 道选择题（每页最多 2 道，能在画面上做的改成 task）", asks)
	}
}

// spreadAnswers 作业的选择题答案都在同一个位置（大模型常常都放第一个）：转一转选项，让答案落在不同位置
func (c *checker) spreadAnswers(hw []any) {
	var qs []map[string]any
	pos := map[int]bool{}
	for _, h := range hw {
		m := jobj(h)
		if m == nil || jstr(m, "type") == "judge" {
			continue
		}
		opts := jarr(m, "options")
		a, ok := jnum(m, "answer")
		if !ok || len(opts) < 2 || int(a) < 0 || int(a) >= len(opts) {
			return
		}
		qs = append(qs, m)
		pos[int(a)] = true
	}
	if len(qs) < 2 || len(pos) > 1 {
		return
	}
	for i, m := range qs {
		opts := jarr(m, "options")
		n := len(opts)
		a, _ := jnum(m, "answer")
		want := (i + 1) % n // 第 1 题放第 2 个、第 2 题放第 3 个……
		r := ((int(a)-want)%n + n) % n
		m["options"] = append(append([]any{}, opts[r:]...), opts[:r]...)
		m["answer"] = float64(want)
	}
	c.changed = true
	c.add("fixed", "作业", "选择题的答案都在同一个位置，已换了选项顺序")
}

// wrongs 选择题每个错误选项都要写为什么不对
func (c *checker) wrongs(where string, q map[string]any, opts []string) {
	if q["guess"] == true { // 猜一猜不判对错，选什么都接住（runner GUESSED），不用写为什么不对
		return
	}
	ans, _ := jnum(q, "answer")
	w := jarr(q, "wrong")
	var miss []string
	for i, o := range opts {
		if i == int(ans) {
			continue
		}
		if i >= len(w) || jobj(w[i]) == nil || jstr(jobj(w[i]), "say") == "" {
			miss = append(miss, "「"+o+"」")
		}
	}
	if len(miss) > 0 {
		c.add("check", where, "选错%s时没写为什么不对（wrong）", strings.Join(miss, "、"))
	}
}

// find 找一找：要找的东西在 things 里，things 都是这一页立着的纸片或面板、都有名字。talk 是这一步和下一步讲的话
func (c *checker) find(where string, t map[string]any, stands []string, talk string) {
	isStand := map[string]bool{}
	for _, id := range stands {
		isStand[id] = true
	}
	things := map[string]bool{}
	var bad, badWords []string
	var keep []any
	for _, x := range jarr(t, "things") {
		xm := jobj(x)
		if xm == nil {
			continue
		}
		id := jstr(xm, "id")
		if !isStand[id] || jstr(xm, "word") == "" {
			bad = append(bad, id)
			if w := jstr(xm, "word"); w != "" {
				badWords = append(badWords, w)
			}
			continue
		}
		things[id] = true
		keep = append(keep, x)
	}
	var lost []string
	var asks []any
	for _, a := range jarr(t, "asks") {
		if s, _ := a.(string); !things[s] {
			lost = append(lost, fmt.Sprint(a))
		} else {
			asks = append(asks, a)
		}
	}
	// 点不到的（换成字卡的、翻盖、没名字的）孩子端本来就不让点：剩下的够玩（能点的 ≥ 2、要找的 ≥ 1）就照孩子端那样去掉
	if (len(bad) > 0 || len(lost) > 0) && len(keep) >= 2 && len(asks) > 0 {
		t["things"], t["asks"] = keep, asks
		c.changed = true
		gone := []string{}
		for _, id := range append(bad, lost...) {
			if !slices.Contains(gone, id) {
				gone = append(gone, id)
			}
		}
		c.add("fixed", where, "找一找里 %s 不是这一页立着的纸片、面板，或没写名字，孩子点不到，已去掉", strings.Join(gone, "、"))
		var said []string
		for _, w := range badWords {
			if strings.Contains(talk, w) && !slices.Contains(said, w) {
				said = append(said, w)
			}
		}
		if len(said) > 0 {
			c.add("check", where, "找一找去掉了「%s」，讲的话、提示里还提到它：改话，或者换成这一页立着的纸片、面板", strings.Join(said, "、"))
		}
		return
	}
	if len(bad) > 0 {
		c.add("check", where, "找一找的 things 里 %s 不是这一页立着的纸片、面板，或没写名字", strings.Join(bad, "、"))
	}
	if len(lost) > 0 || len(jarr(t, "asks")) == 0 {
		c.add("check", where, "找一找要找的 %s 不在 things 里", strings.Join(lost, "、"))
	}
	if len(things) < 2 {
		c.add("check", where, "找一找能点的东西太少（things 至少 2 个）")
	}
}

// countPrefix 数一数的 prefix：字母开头 2～20 位（和孩子端 story.ts 的 COUNT_PREFIX 一样）
var countPrefix = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_-]{1,19}$`)

// count 数一数：书页上这一步看得见的 prefix 纸片 2～20 个；n 不对按数出来的改；unit 最多 2 个字。返回 prefix（不合格返回空）
func (c *checker) count(where string, t map[string]any, stands []string, count func(string) int) string {
	prefix := jstr(t, "prefix")
	if !countPrefix.MatchString(prefix) {
		c.add("check", where, "数一数的 prefix「%s」要是字母开头、2～20 位的纸片 id 前缀", prefix)
		return ""
	}
	// 太宽的前缀会把别的东西一起数进去（t 把 tulip1 和 tree1 都算上）：数到的 id 都要是“前缀 + 数字”
	var odd []string
	for _, id := range stands {
		if strings.HasPrefix(id, prefix) && strings.Trim(id[len(prefix):], "0123456789") != "" {
			odd = append(odd, id)
		}
	}
	if len(odd) > 0 {
		c.add("check", where, "数一数的 prefix「%s」也会数到 %s，要数的纸片 id 写成“前缀 + 数字”，别的东西换个前缀", prefix, strings.Join(odd, "、"))
	}
	k := count(prefix)
	switch {
	case k == 0:
		c.add("check", where, "数一数要数的 %s 这一步书页上一个也没有", prefix)
		return prefix
	case k < 2 || k > 20:
		c.add("check", where, "数一数要数 2～20 个，现在是 %d 个", k)
	}
	if n, ok := jnum(t, "n"); !ok || int(n) != k {
		t["n"] = float64(k)
		c.changed = true
		c.add("fixed", where, "数一数的 n 已改成书页上的个数 %d", k)
		if ok {
			c.add("check", where, "书页上的 %s 有 %d 个，n 写的是 %d，讲的话和后面的题里的数也要对上", prefix, k, int(n))
		}
	}
	if jstr(t, "lang") == "en" {
		// 英语课用英文数（产品方案第 9 节 C）：unit 写英文复数名词（apples），数完说“Seven apples!”
		if u := jstr(t, "unit"); EnCountUnit(u) != u {
			t["unit"] = EnCountUnit(u)
			c.changed = true
			c.add("fixed", where, "英文数一数的 unit「%s」要写英文复数名词，已改成「%s」", u, EnCountUnit(u))
		}
	} else if u := jstr(t, "unit"); utf8.RuneCountInString(u) > 2 {
		t["unit"] = "个"
		c.changed = true
		c.add("fixed", where, "数一数的量词「%s」太长，已改成“个”", u)
	}
	return prefix
}

// countRoom 数一数的纸片挤不挤（设计总监 数一数第 1 轮：头上的数字签两位数约 45 宽、点的地方 44，同一排中心距 ≥ 56、宽 ≥ 48）。
// 同一排 = 底边上下差 < 40；只提醒不改位置
func (c *checker) countRoom(where, prefix string, stands []string, visible map[string]bool, pos map[string][3]float64) {
	if prefix == "" {
		return
	}
	var ps [][3]float64
	small := 0
	for _, id := range stands {
		if p, ok := pos[id]; ok && visible[id] && strings.HasPrefix(id, prefix) {
			ps = append(ps, p)
			if p[2] > 0 && p[2] < 48 {
				small++
			}
		}
	}
	if small > 0 {
		c.add("check", where, "数一数的 %s 有 %d 个宽不到 48，孩子不好点，w 写到 48 以上", prefix, small)
	}
	sort.Slice(ps, func(i, j int) bool { return ps[i][0] < ps[j][0] })
	for i := range ps {
		for j := i + 1; j < len(ps); j++ {
			if math.Abs(ps[i][1]-ps[j][1]) < 40 && ps[j][0]-ps[i][0] < 56 {
				c.add("check", where, "数一数的 %s 同一排挨得太近（中心距 %.0f），头上的数字会叠在一起：中心距 ≥ 56，放不下就排两排（两排底边差 ≥ 90）", prefix, ps[j][0]-ps[i][0])
				return
			}
			if math.Abs(ps[i][1]-ps[j][1]) >= 40 && math.Abs(ps[i][1]-ps[j][1]) < 90 && math.Abs(ps[j][0]-ps[i][0]) < 56 {
				c.add("check", where, "数一数的 %s 两排靠得太近（底边差 %.0f），后排会被前排和数字挡住：两排底边差 ≥ 90", prefix, math.Abs(ps[i][1]-ps[j][1]))
				return
			}
		}
	}
}

func (c *checker) homework(n int, h map[string]any) {
	where := fmt.Sprintf("作业第 %d 题", n)
	c.text(where, "解释", jstr(h, "explain"))
	if jstr(h, "type") == "judge" {
		c.judge(where, h)
		return
	}
	opts := jstrs(h["options"], 4, 200)
	c.optLen(where, opts)
	c.choice(where, h, jstr(h, "stem"), opts, nil)
}

// optLen 选项孩子端最多 40 字（story.ts ask / homework），多的末尾被截掉，问句会丢掉问号（产品 12-31）
func (c *checker) optLen(where string, opts []string) {
	for i, o := range opts {
		if utf8.RuneCountInString(o) > 40 {
			c.add("check", where, "第 %d 个选项「%s」超过 40 字，孩子端会截掉末尾", i+1, o)
		}
	}
}

// choice 选择题：按 calc 算出得数核对答案序号；没写 calc、题目本身是“9+5=？”的，按题目里的算式算
func (c *checker) choice(where string, q map[string]any, question string, opts []string, count func(string) int) {
	for i, o := range opts {
		if !hasWords(o) {
			if strings.TrimSpace(o) == "" {
				c.add("check", where, "第 %d 个选项没有字：学习助手要读选项，没字合成声音会失败", i+1)
			} else {
				c.add("check", where, "第 %d 个选项「%s」只有图标没有字，合成声音会失败：加上字（比如「🍎 苹果」）", i+1, o)
			}
		}
	}
	if len(opts) < 2 {
		return
	}
	calc := jstr(q, "calc")
	if calc == "" {
		calc = askedExpr(question)
	}
	if calc == "" {
		if c.math && allNumbers(opts) && distinctNumbers(opts) {
			c.add("check", where, "选项都是数，但没写 calc，程序没法核对答案")
		}
		return
	}
	v, err := evalCalc(calc, count)
	if err != nil {
		c.add("check", where, "calc「%s」%s", calc, err.Error())
		return
	}
	var hit []int
	for i, o := range opts {
		if x, ok := optionValue(o); ok && x.Cmp(v) == 0 {
			hit = append(hit, i)
		}
	}
	ans, _ := jnum(q, "answer")
	switch {
	case len(hit) == 0:
		c.add("check", where, "按「%s」算是 %s，选项里没有这个数", calc, ratText(v))
	case len(hit) > 1:
		c.add("check", where, "按「%s」算是 %s，有好几个选项都是这个数", calc, ratText(v))
	case int(ans) != hit[0]:
		old := int(ans)
		q["answer"] = float64(hit[0])
		// 选错时的解释跟着换：正确的那个位置不能有，原来标成答案的那个补一句
		if w := jarr(q, "wrong"); len(w) == len(opts) {
			w[hit[0]] = nil
			if old >= 0 && old < len(w) && w[old] == nil {
				w[old] = map[string]any{"say": "再仔细想一想，算一算（数一数）。"}
			}
		}
		c.changed = true
		c.add("fixed", where, "答案标成了「%s」，按「%s」算应该是「%s」，已改正", optAt(opts, old), calc, opts[hit[0]])
	}
}

func optAt(opts []string, i int) string {
	if i >= 0 && i < len(opts) {
		return opts[i]
	}
	return fmt.Sprint("第 ", i+1, " 个")
}

// judge 判断题：题目就是一个算式时，按算式对不对改正答案
func (c *checker) judge(where string, h map[string]any) {
	stem := jstr(h, "stem")
	eqs := findEquations(stem)
	if len(eqs) != 1 {
		return
	}
	rest := strings.Replace(normMath(stem), eqs[0].raw, "", 1)
	for _, r := range rest {
		if unicode.Is(unicode.Han, r) && !strings.ContainsRune("对吗不判断", r) || unicode.IsLetter(r) && !unicode.Is(unicode.Han, r) {
			return // 题目里还有别的话（“小明说……他算错了”），不知道它判断的是什么
		}
	}
	want := 0
	if eqs[0].ok {
		want = 1
	}
	if a, _ := jnum(h, "answer"); int(a) != want {
		h["answer"] = float64(want)
		c.changed = true
		verdict := map[int]string{0: "错", 1: "对"}
		c.add("fixed", where, "「%s」应该判%s，已改正", eqs[0].raw, verdict[want])
	}
}

// learned 今天我学会了（打磨第 9 条）：2～3 句、孩子的话、算式对、不太长（不知道年级先按 45 字）
func (c *checker) learned(raw map[string]any) {
	list := jarr(raw, "learned")
	if len(list) > 3 {
		raw["learned"] = list[:3]
		list = list[:3]
		c.changed = true
		c.add("fixed", "今天我学会了", "超过 3 句，只留前 3 句")
	}
	var lines []string
	for _, v := range list {
		if s, _ := v.(string); strings.TrimSpace(s) != "" {
			lines = append(lines, strings.TrimSpace(s))
		}
	}
	if len(lines) < 2 {
		c.add("check", "整课", "没写今天我学会了（learned 2～3 句）")
	}
	for i, s := range lines {
		where := fmt.Sprintf("今天我学会了第 %d 句", i+1)
		for _, w := range []string{"了解", "掌握", "能够", "知识点", "本课", "学生"} {
			if strings.Contains(s, w) {
				c.add("check", where, "learned 要用孩子的话（不写“%s”这类老师的话）", w)
				break
			}
		}
		if n := utf8.RuneCountInString(s); n > 45 {
			c.add("check", where, "太长了（%d 个字，最多 45）", n)
		}
		c.text(where, "今天我学会了", s)
	}
}

// finalBadge 最后一页要发一枚徽章（gain）：它会挂到孩子书屋的荣誉墙上
func (c *checker) finalBadge(spreads []any) {
	if len(spreads) == 0 {
		return
	}
	last := jobj(spreads[len(spreads)-1])
	for _, s := range jarr(last, "steps") {
		for _, a := range jarr(jobj(s), "acts") {
			if jstr(jobj(a), "op") == "gain" {
				return
			}
		}
	}
	c.add("check", fmt.Sprintf("第 %d 页", len(spreads)), "最后一页没有发徽章（gain）")
}

// text 讲的话里写出来的算式：算得不对记下来（可能是故事里故意写错让孩子找错，所以不自动改）
func (c *checker) text(where, what, s string) {
	for _, e := range findEquations(s) {
		if !e.ok {
			c.add("check", where, "%s里的「%s」算得不对（应该是 %s）", what, e.raw, e.want)
		}
	}
}

// ---------------------------------------------------------------- 算式

type equation struct {
	raw  string
	ok   bool
	want string
}

var mathRepl = strings.NewReplacer(
	"０", "0", "１", "1", "２", "2", "３", "3", "４", "4", "５", "5", "６", "6", "７", "7", "８", "8", "９", "9",
	"＋", "+", "－", "-", "−", "-", "—", "-", "×", "*", "✕", "*", "＊", "*", "÷", "/", "／", "/", "＝", "=",
	"（", "(", "）", ")", "．", ".", "……", "…", "...", "…", "％", "%",
)

func normMath(s string) string { return mathRepl.Replace(s) }

func isExprRune(r rune) bool {
	return r >= '0' && r <= '9' || strings.ContainsRune(".+-*/() ", r)
}

// findEquations 找出“算式 = 得数”（左边至少有一个运算符），算一算对不对；看不懂的跳过
func findEquations(s string) []equation {
	s = normMath(s)
	rs := []rune(s)
	var out []equation
	for i, r := range rs {
		if r != '=' {
			continue
		}
		// 左边：往前取算式里能有的字符
		a := i
		for a > 0 && isExprRune(rs[a-1]) {
			a--
		}
		// “（3+4=7）”里左括号不是算式的：多出来的左括号去掉
		for a < i && (rs[a] == ' ' || rs[a] == '(' && strings.Count(string(rs[a:i]), "(") > strings.Count(string(rs[a:i]), ")")) {
			a++
		}
		left := strings.TrimSpace(string(rs[a:i]))
		// 右边：数（小数、分数），后面可能跟 …余数
		b := i + 1
		for b < len(rs) && rs[b] == ' ' {
			b++
		}
		st := b
		for b < len(rs) && (rs[b] >= '0' && rs[b] <= '9' || rs[b] == '.' || rs[b] == '/') {
			b++
		}
		right := strings.TrimRight(string(rs[st:b]), "./")
		b = st + len([]rune(right))
		remainder := ""
		// 商后面可以先跟单位：“3(盘)……1”“3盘余1个”
		u := b
		if u < len(rs) && rs[u] == '(' {
			k := u + 1
			for k < len(rs) && k-u <= 6 && rs[k] != ')' {
				k++
			}
			if k < len(rs) && rs[k] == ')' {
				u = k + 1
			}
		} else {
			for k := 0; k < 3 && u < len(rs) && unicode.Is(unicode.Han, rs[u]) && rs[u] != '余'; k++ {
				u++
			}
		}
		if u < len(rs) && (rs[u] == '…' || rs[u] == '余') {
			e := u + 1
			for e < len(rs) && (rs[e] == '…' || rs[e] == ' ') {
				e++
			}
			f := e
			for f < len(rs) && rs[f] >= '0' && rs[f] <= '9' {
				f++
			}
			if f > e {
				remainder, b = string(rs[e:f]), f
			}
		}
		if left == "" || right == "" || !strings.ContainsAny(strings.TrimLeft(left, "(-"), "+-*/") {
			continue
		}
		raw := strings.TrimSpace(string(rs[a:b]))
		if remainder != "" {
			if e, ok := checkRemainder(left, right, remainder); ok {
				e.raw = raw
				out = append(out, e)
			}
			continue
		}
		lv, err := evalExpr(left)
		if err != nil {
			continue
		}
		rv, ok := new(big.Rat).SetString(right)
		if !ok {
			continue
		}
		want := ratText(lv)
		if m := divRe.FindStringSubmatch(left); m != nil && !lv.IsInt() && rv.IsInt() { // 15÷4=3：按有余数的除法说
			if e, ok := checkRemainder(left, "0", "0"); ok {
				want = e.want
			}
		}
		out = append(out, equation{raw: raw, ok: lv.Cmp(rv) == 0, want: want})
	}
	return out
}

// askedExpr 题目里问得数的算式：“9+5=？”“5 - 2 = ( )”“3×4=□”→ 9+5；没有返回空
func askedExpr(s string) string {
	rs := []rune(normMath(s))
	for i, r := range rs {
		if r != '=' {
			continue
		}
		j := i + 1
		for j < len(rs) && rs[j] == ' ' {
			j++
		}
		if j >= len(rs) || !strings.ContainsRune("?？(□_", rs[j]) {
			continue
		}
		if rs[j] == '(' { // “=( )”：括号里只能是空的
			k := j + 1
			for k < len(rs) && rs[k] == ' ' {
				k++
			}
			if k >= len(rs) || rs[k] != ')' {
				continue
			}
		}
		a := i
		for a > 0 && isExprRune(rs[a-1]) {
			a--
		}
		for a < i && (rs[a] == ' ' || rs[a] == '(' && strings.Count(string(rs[a:i]), "(") > strings.Count(string(rs[a:i]), ")")) {
			a++
		}
		left := strings.TrimSpace(string(rs[a:i]))
		if left == "" || !strings.ContainsAny(strings.TrimLeft(left, "(-"), "+-*/") {
			continue
		}
		if _, err := evalExpr(left); err == nil {
			return left
		}
	}
	return ""
}

var divRe = regexp.MustCompile(`^\s*(\d+)\s*/\s*(\d+)\s*$`)

// checkRemainder 有余数的除法：a÷b=q……r
func checkRemainder(left, q, r string) (equation, bool) {
	m := divRe.FindStringSubmatch(left)
	if m == nil {
		return equation{}, false
	}
	a, _ := new(big.Int).SetString(m[1], 10)
	d, _ := new(big.Int).SetString(m[2], 10)
	qi, ok1 := new(big.Int).SetString(q, 10)
	ri, ok2 := new(big.Int).SetString(r, 10)
	if !ok1 || !ok2 || d.Sign() == 0 {
		return equation{}, false
	}
	wq, wr := new(big.Int).QuoRem(a, d, new(big.Int))
	return equation{ok: wq.Cmp(qi) == 0 && wr.Cmp(ri) == 0, want: wq.String() + "……" + wr.String()}, true
}

var countRe = regexp.MustCompile(`count\(\s*([A-Za-z0-9_\-]+)\s*\)`)

// evalCalc calc 字段：算式，可以有 count(纸片 id 前缀)（数这一步书页上看得见的这种纸片）
func evalCalc(calc string, count func(string) int) (*big.Rat, error) {
	var err error
	expr := countRe.ReplaceAllStringFunc(calc, func(s string) string {
		prefix := countRe.FindStringSubmatch(s)[1]
		if count == nil {
			err = errors.New("作业里不能用 count")
			return "0"
		}
		n := count(prefix)
		if n == 0 && err == nil {
			err = fmt.Errorf("这一步书页上数不到 id 以 %s 开头的纸片", prefix)
		}
		return fmt.Sprint(n)
	})
	if err != nil {
		return nil, err
	}
	expr = strings.TrimSpace(normMath(expr))
	if i := strings.IndexByte(expr, '='); i >= 0 { // “3+4=7” 只算左边
		expr = expr[:i]
	}
	v, e := evalExpr(expr)
	if e != nil {
		return nil, errors.New("看不懂（只能写数、+ - × ÷、// 商、% 余数、括号和 count(…)）")
	}
	return v, nil
}

// evalExpr 四则运算（分数精确算）：+ - * / ( )，可以有负号、小数
func evalExpr(s string) (*big.Rat, error) {
	p := &exprParser{s: []rune(s)}
	v, err := p.sum()
	if err != nil {
		return nil, err
	}
	p.space()
	if p.i != len(p.s) {
		return nil, errors.New("多出来的字")
	}
	return v, nil
}

type exprParser struct {
	s []rune
	i int
}

func (p *exprParser) space() {
	for p.i < len(p.s) && p.s[p.i] == ' ' {
		p.i++
	}
}

func (p *exprParser) peek() rune {
	p.space()
	if p.i < len(p.s) {
		return p.s[p.i]
	}
	return 0
}

func (p *exprParser) sum() (*big.Rat, error) {
	v, err := p.product()
	if err != nil {
		return nil, err
	}
	for {
		op := p.peek()
		if op != '+' && op != '-' {
			return v, nil
		}
		p.i++
		w, err := p.product()
		if err != nil {
			return nil, err
		}
		if op == '+' {
			v = new(big.Rat).Add(v, w)
		} else {
			v = new(big.Rat).Sub(v, w)
		}
	}
}

func (p *exprParser) product() (*big.Rat, error) {
	v, err := p.unary()
	if err != nil {
		return nil, err
	}
	for {
		op := p.peek()
		if op != '*' && op != '/' && op != '%' {
			return v, nil
		}
		p.i++
		floor := op == '/' && p.i < len(p.s) && p.s[p.i] == '/' // a//b 有余数除法的商
		if floor {
			p.i++
		}
		w, err := p.unary()
		if err != nil {
			return nil, err
		}
		switch {
		case op == '*':
			v = new(big.Rat).Mul(v, w)
		case w.Sign() == 0:
			return nil, errors.New("除以 0")
		case floor || op == '%': // 商、余数只对整数
			if !v.IsInt() || !w.IsInt() {
				return nil, errors.New("// 和 % 只能用在整数上")
			}
			q, r := new(big.Int).QuoRem(v.Num(), w.Num(), new(big.Int))
			if floor {
				v = new(big.Rat).SetInt(q)
			} else {
				v = new(big.Rat).SetInt(r)
			}
		default:
			v = new(big.Rat).Quo(v, w)
		}
	}
}

func (p *exprParser) unary() (*big.Rat, error) {
	switch p.peek() {
	case '-':
		p.i++
		v, err := p.unary()
		if err != nil {
			return nil, err
		}
		return new(big.Rat).Neg(v), nil
	case '(':
		p.i++
		v, err := p.sum()
		if err != nil {
			return nil, err
		}
		if p.peek() != ')' {
			return nil, errors.New("括号不配对")
		}
		p.i++
		return v, nil
	}
	st := p.i
	for p.i < len(p.s) && (p.s[p.i] >= '0' && p.s[p.i] <= '9' || p.s[p.i] == '.') {
		p.i++
	}
	if st == p.i {
		return nil, errors.New("缺数")
	}
	v, ok := new(big.Rat).SetString(string(p.s[st:p.i]))
	if !ok {
		return nil, errors.New("数不对")
	}
	return v, nil
}

// ratText 得数写成孩子看得懂的样子：整数、有限小数，其余写分数
func ratText(v *big.Rat) string {
	if v.IsInt() {
		return v.Num().String()
	}
	for d := 1; d <= 6; d++ {
		s := v.FloatString(d)
		if x, ok := new(big.Rat).SetString(s); ok && x.Cmp(v) == 0 {
			return s
		}
	}
	return v.RatString()
}

// hasWords 有没有能读出来的字（汉字、字母、数字）：表情、符号、空格都不算
func hasWords(s string) bool {
	for _, r := range s {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return true
		}
	}
	return false
}

// ---------------------------------------------------------------- 选项里的数

var optNumRe = regexp.MustCompile(`\d+(?:\.\d+)?(?:/\d+)?`)

var cnDigit = map[rune]int64{'零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9}

// optionValue 选项里的数：只有一个阿拉伯数字（可以是小数、分数，后面带单位“个”“元”都行），或一个一百以内的中文数
func optionValue(s string) (*big.Rat, bool) {
	s = normMath(s)
	if ms := optNumRe.FindAllString(s, -1); len(ms) > 0 {
		if len(ms) != 1 {
			return nil, false
		}
		v, ok := new(big.Rat).SetString(ms[0])
		if ok && strings.HasPrefix(strings.TrimSpace(s), "-") {
			v.Neg(v)
		}
		return v, ok
	}
	// 中文数：三、十二、二十、二十五、两（前后可以有单位）；有百、千、万的不认
	if strings.ContainsAny(s, "百千万亿") {
		return nil, false
	}
	var run []rune
	for _, r := range s {
		if _, ok := cnDigit[r]; ok || r == '十' {
			run = append(run, r)
		} else if len(run) > 0 {
			break
		}
	}
	if n, ok := cnNumber(run); ok {
		return new(big.Rat).SetInt64(n), true
	}
	return nil, false
}

func cnNumber(r []rune) (int64, bool) {
	switch len(r) {
	case 0:
		return 0, false
	case 1:
		if r[0] == '十' {
			return 10, true
		}
		d, ok := cnDigit[r[0]]
		return d, ok
	}
	idx := -1
	for i, x := range r {
		if x == '十' {
			if idx >= 0 {
				return 0, false
			}
			idx = i
		}
	}
	if idx < 0 || idx > 1 || len(r)-idx > 2 {
		return 0, false
	}
	tens, ones := int64(1), int64(0)
	if idx == 1 {
		d, ok := cnDigit[r[0]]
		if !ok || d == 0 {
			return 0, false
		}
		tens = d
	}
	if idx+1 < len(r) {
		d, ok := cnDigit[r[idx+1]]
		if !ok {
			return 0, false
		}
		ones = d
	}
	return tens*10 + ones, true
}

func allNumbers(opts []string) bool {
	for _, o := range opts {
		if _, ok := optionValue(o); !ok {
			return false
		}
	}
	return true
}

// distinctNumbers 选项读成的数各不相同：“不一定 / 一定一样”都读成 1、“三班 / 三号 / 三年级”都读成 3，
// 这种是带数字的字，不是算得出的数，calc 也分不出哪个对，就不要求写 calc
func distinctNumbers(opts []string) bool {
	var seen []*big.Rat
	for _, o := range opts {
		v, ok := optionValue(o)
		if !ok {
			return false
		}
		for _, x := range seen {
			if x.Cmp(v) == 0 {
				return false
			}
		}
		seen = append(seen, v)
	}
	return true
}

// checkCount 要大模型照着改的核对结果数
func checkCount(notes []StoryNote) int {
	n := 0
	for _, x := range notes {
		if x.Level == "check" {
			n++
		}
	}
	return n
}
