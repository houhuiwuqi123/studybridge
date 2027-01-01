package course

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"studybridge/internal/service/llm"
)

func TestFindEquations(t *testing.T) {
	cases := []struct {
		text string
		n    int
		ok   bool
		want string
	}{
		{"小明算出 3+4=7。", 1, true, ""},
		{"3 + 4 = 8 个", 1, false, "7"},
		{"（3＋4＝7）", 1, true, ""},
		{"(2+3)×4=20", 1, true, ""},
		{"7÷2=3……1", 1, true, ""},
		{"7÷2=3……2", 1, false, "3……1"},
		{"1/4+2/4=3/4", 1, true, ""},
		{"0.5×4=2", 1, true, ""},
		{"1.2+0.3=1.5元", 1, true, ""},
		{"10-3=6", 1, false, "7"},
		{"1元=10角，1时=60分", 0, false, ""},
		{"2026-12-08 是星期二", 0, false, ""},
		{"第 3 页 4+5=9", 1, true, ""},
		{"3+( )=7", 0, false, ""},
		{"8÷0=1", 0, false, ""},
		{"15÷4=3条船", 1, false, "3……3"},
		{"13÷4=3盘余1个", 1, true, ""},
		{"13÷4=3（盘）……1（个）", 1, true, ""},
		{"13÷4=3盘余2个", 1, false, "3……1"},
	}
	for _, c := range cases {
		got := findEquations(c.text)
		if len(got) != c.n {
			t.Errorf("%q: 找到 %d 个算式 %v，应该 %d 个", c.text, len(got), got, c.n)
			continue
		}
		if c.n == 1 && (got[0].ok != c.ok || !c.ok && got[0].want != c.want) {
			t.Errorf("%q: ok=%v want=%q", c.text, got[0].ok, got[0].want)
		}
	}
}

func TestOptionValue(t *testing.T) {
	cases := map[string]string{"3 个": "3", "7": "7", "0.5 元": "1/2", "3/4": "3/4", "十二": "12", "二十五个": "25", "两个": "2", "十": "10", "三十": "30", "−3": "-3"}
	for in, want := range cases {
		v, ok := optionValue(in)
		if !ok || v.RatString() != want {
			t.Errorf("optionValue(%q) = %v %v，应该 %s", in, v, ok, want)
		}
	}
	for _, in := range []string{"3 时 30 分", "小兔", "🍎", "一百零一"} {
		if _, ok := optionValue(in); ok {
			t.Errorf("optionValue(%q) 不该当成一个数", in)
		}
	}
}

func TestDistinctNumbers(t *testing.T) {
	// 带数字的字（都读成同一个数）不要求写 calc；真的数、比大小（“一样大”读成 1）要
	for _, opts := range [][]string{{"不一定", "一定一样"}, {"三班", "三号", "三年级"}} {
		if distinctNumbers(opts) {
			t.Errorf("%v 不该要求写 calc", opts)
		}
	}
	for _, opts := range [][]string{{"5/8", "3/8", "5/3"}, {"6.5", "5.9", "一样大"}, {"0.3 元", "1.3 元", "0.7 元"}} {
		if !distinctNumbers(opts) {
			t.Errorf("%v 应该要求写 calc", opts)
		}
	}
}

func TestAskedExpr(t *testing.T) {
	cases := map[string]string{"9+5=？": "9+5", "第一题：5 - 2 = ( )": "5 - 2", "3×4=□": "3*4", "（2+3）×4 = ?": "(2+3)*4", "7+6=13。": "", "有几个？": "", "3+(4)=?": "3+(4)", "5+3=(8)": ""}
	for in, want := range cases {
		if got := askedExpr(in); got != want {
			t.Errorf("askedExpr(%q) = %q，应该 %q", in, got, want)
		}
	}
}

func TestEvalCalc(t *testing.T) {
	v, err := evalCalc("(3+4)*2", nil)
	if err != nil || v.RatString() != "14" {
		t.Fatalf("(3+4)*2 = %v %v", v, err)
	}
	v, err = evalCalc("count(apple) - 2", func(p string) int { return map[string]int{"apple": 5}[p] })
	if err != nil || v.RatString() != "3" {
		t.Fatalf("count = %v %v", v, err)
	}
	if _, err := evalCalc("count(pear)", func(string) int { return 0 }); err == nil {
		t.Fatal("数不到纸片应该报出来")
	}
	if _, err := evalCalc("count(apple)", nil); err == nil {
		t.Fatal("作业里不能用 count")
	}
	for in, want := range map[string]string{"13//4": "3", "26%4": "2", "13 // 4 + 1": "4", "7÷2": "7/2"} {
		if v, err := evalCalc(in, nil); err != nil || v.RatString() != want {
			t.Errorf("evalCalc(%q) = %v %v，应该 %s", in, v, err, want)
		}
	}
	if _, err := evalCalc("7.5//2", nil); err == nil {
		t.Fatal("// 只能用在整数上")
	}
	if _, err := evalCalc("三加四", nil); err == nil {
		t.Fatal("看不懂的 calc 应该报出来")
	}
}

func TestCheckStory(t *testing.T) {
	script := `{"title":"分苹果","spreads":[{"title":"一","items":[
		{"kind":"stand","id":"apple1","asset":"emoji:🍎"},{"kind":"stand","id":"apple2","asset":"emoji:🍎"},
		{"kind":"stand","id":"apple3","asset":"emoji:🍎","hidden":true},{"kind":"stand","id":"rabbit","asset":"emoji:🐰"}],
	"steps":[
		{"say":"小兔有两个苹果，2+1=4。"},
		{"say":"点一点小兔。","task":{"type":"tap","id":"rabbit"}},
		{"say":"又来了一个。","acts":[{"op":"show","id":"apple3"}],
		 "ask":{"q":"现在有几个苹果？","options":[{"text":"2 个"},{"text":"3 个"},{"text":"4 个"}],"answer":0,"calc":"count(apple)","explain":"对！","wrong":[null,{"say":"再数数"},{"say":"多了"}]}},
		{"say":"吃掉一个。","acts":[{"op":"hide","id":"apple1"}],
		 "ask":{"q":"还剩几个？","options":[{"text":"5"},{"text":"6"}],"answer":0,"calc":"count(apple)"}},
		{"say":"数一数。","ask":{"q":"有几只？","options":[{"text":"1"},{"text":"2"}],"answer":0}}
	]}],
	"homework":[
		{"type":"choice","stem":"5-2=?","options":["2","3","4"],"answer":2,"calc":"5-2"},
		{"type":"judge","stem":"6+2=9","answer":1},
		{"type":"judge","stem":"小明说 6+2=9，他算错了","answer":1}
	]}`
	out, notes := checkCore(script, "math")
	var raw map[string]any
	if err := json.Unmarshal([]byte(out), &raw); err != nil {
		t.Fatal(err)
	}
	steps := jarr(jobj(jarr(raw, "spreads")[0]), "steps")
	ask := jobj(jobj(steps[2])["ask"])
	if ask["answer"] != float64(1) {
		t.Fatalf("数苹果的答案应该改成 1，是 %v", ask["answer"])
	}
	w := jarr(ask, "wrong")
	if w[1] != nil || jobj(w[0]) == nil {
		t.Fatalf("选错的解释要跟着换：%v", w)
	}
	hw := jarr(raw, "homework")
	if a := jobj(hw[0])["answer"]; a != float64(1) {
		t.Fatalf("5-2 的答案应该改成 1，是 %v", a)
	}
	if a := jobj(hw[1])["answer"]; a != float64(0) {
		t.Fatalf("6+2=9 应该判错，是 %v", a)
	}
	if a := jobj(hw[2])["answer"]; a != float64(1) {
		t.Fatalf("题目里还有别的话的判断题不改，是 %v", a)
	}
	text := ""
	fixed, check := 0, 0
	for _, n := range notes {
		text += n.Level + " " + n.Text + "\n"
		if n.Level == "fixed" {
			fixed++
		} else {
			check++
		}
	}
	// 改正：数苹果、5-2、6+2=9；要核对：2+1=4、还剩几个（选项里没有 2）、没写 calc 的、两道题选错没写为什么、选择题 3 道
	if fixed != 3 || check != 6 {
		t.Fatalf("fixed %d check %d：\n%s", fixed, check, text)
	}
	for _, s := range []string{"第 1 页第 1 步", "2+1=4", "应该是 3", "选项里没有这个数", "没写 calc", "作业第 1 题", "选错「6」", "选错「2」", "有 3 道选择题"} {
		if !strings.Contains(text, s) {
			t.Errorf("核对结果里应该有 %q：\n%s", s, text)
		}
	}

	// 没有问题的脚本原样返回；语文课选项是数也不要求 calc
	clean := `{"spreads":[{"steps":[{"say":"一共 3+2=5 个。","ask":{"q":"几画？","options":[{"text":"3"},{"text":"4"}],"answer":0,"wrong":[null,{"say":"再数数"}]}},{"say":"掀开看看。","task":{"type":"open","id":"f1"}}]}]}`
	if out, notes := checkCore(clean, "chinese"); out != clean || len(notes) != 0 {
		t.Fatalf("没问题的脚本：%s %v", out, notes)
	}
}

func TestNormalizeOutline(t *testing.T) {
	raw := map[string]any{}
	_ = json.Unmarshal([]byte(`{
		"summary": "认识 1～5",
		"points": [{"name": "数数", "level": "掌握", "teach": "一个一个数"}, {"name": ""}, "坏的"],
		"words": ["几个", ""],
		"exercises": [{"tests": "数一数"}, "连一连", {"tests": ""}],
		"issues": "第 3 页识别乱码"
	}`), &raw)
	o, err := NormalizeOutline(raw)
	if err != nil {
		t.Fatal(err)
	}
	if len(o.Points) != 1 || len(o.Words) != 1 || len(o.Exercises) != 2 || len(o.Issues) != 1 || o.Figures == nil {
		t.Fatalf("outline = %+v", o)
	}
	txt := outlineText(o)
	for _, s := range []string{"认识 1～5", "1. 数数（要求：掌握）：一个一个数", "新词、术语：几个", "数一数；连一连", "第 3 页识别乱码"} {
		if !strings.Contains(txt, s) {
			t.Errorf("拆解单文字里应该有 %q：\n%s", s, txt)
		}
	}
	if parseOutline(mustJSON(o)) == nil || parseOutline("") != nil || parseOutline("{}") != nil {
		t.Fatal("parseOutline")
	}
	if _, err := NormalizeOutline(map[string]any{"points": []any{}}); err == nil {
		t.Fatal("一个知识点都没有应该报错")
	}
}

func TestOutlineSystemPrompt(t *testing.T) {
	p := strings.ReplaceAll(outlineSystem, "%[1]s", "数学")
	if strings.Contains(p, "%") {
		t.Fatal("拆解提示词里有没填的占位符或要转义的 %")
	}
	in := TalkInput{Subject: "math", Grade: 1, Term: 1, BookTitle: "数学一年级上册", UnitNo: "1", UnitTitle: "准备课", Material: "课本原文"}
	if s := storyPrompt(in, &StoryOutline{Points: []OutlinePoint{{Name: "数数"}}}); strings.Contains(s, "课本原文") || !strings.Contains(s, "【拆解单】") {
		t.Fatalf("数学写故事不给课本原文：%s", s)
	}
	in.Subject = "chinese"
	if s := storyPrompt(in, &StoryOutline{Points: []OutlinePoint{{Name: "识字"}}}); !strings.Contains(s, "课本原文") {
		t.Fatalf("语文写故事附课本内容：%s", s)
	}
}

// 两步走：先拆课本（拆解单），再照拆解单写故事；核对出问题让大模型改一轮
func TestBuildStoryFlow(t *testing.T) {
	old := storyChat
	defer func() { storyChat = old }()
	var calls []llm.Request
	story := func(opts string) string {
		return `{"title":"分苹果","goal":"会算 5 以内的减法","spreads":[{"title":"一","items":[{"kind":"stand","id":"apple1","asset":"emoji:🍎"}],
			"steps":[{"say":"点一点苹果。","task":{"type":"tap","id":"apple1"}},{"say":"小兔有 5 个苹果，吃了 2 个。","ask":{"q":"还剩几个？","options":[` + opts + `],"answer":0,"calc":"5-2","wrong":[null,{"say":"再算算"}]}},{"say":"送你一枚徽章！","acts":[{"op":"gain","emoji":"🏅","name":"减法小能手"}]}]}],"learned":["5 个苹果吃了 2 个，还剩 3 个。","去掉一些，用减法算。"],"homework":[]}`
	}
	storyChat = func(_ context.Context, req llm.Request) (*llm.Result, error) {
		calls = append(calls, req)
		switch {
		case req.Scene == "course_story_outline":
			return &llm.Result{Text: `{"summary":"5 以内的减法","points":[{"name":"减法的含义","level":"理解","teach":"从总数里去掉一部分","mistakes":"把减法算成加法"}],"words":["减号"],"exercises":[{"tests":"看图列减法算式"}],"issues":[]}`, Model: "fake"}, nil
		case len(req.Messages) == 1:
			return &llm.Result{Text: story(`{"text":"2 个"},{"text":"4 个"}`), Model: "fake"}, nil // 选项里没有 3
		default:
			return &llm.Result{Text: story(`{"text":"4 个"},{"text":"3 个"}`), Model: "fake"}, nil // 改好了，但答案序号标错
		}
	}
	in := TalkInput{Subject: "math", Grade: 1, Term: 1, BookTitle: "数学一年级上册", UnitNo: "1", UnitTitle: "5 以内数的认识和加、减法", Material: "课本原题：树上有 5 只鸟"}
	o, err := makeOutline(context.Background(), in)
	if err != nil || len(o.Points) != 1 {
		t.Fatalf("拆解单：%v %v", o, err)
	}
	if !strings.Contains(calls[0].Messages[0].Content, "课本原题") {
		t.Fatal("拆课本要给课本内容")
	}
	script, _, title, _, notes, err := buildStory(context.Background(), in, o, nil, nil)
	if err != nil || title != "分苹果" {
		t.Fatalf("写故事：%v %q", err, title)
	}
	if len(calls) != 3 {
		t.Fatalf("应该调 3 次（拆、写、改），调了 %d 次", len(calls))
	}
	write := calls[1].Messages[0].Content
	if strings.Contains(write, "课本原题") || !strings.Contains(write, "减法的含义") || !strings.Contains(write, "把减法算成加法") {
		t.Fatalf("写数学故事照拆解单写、不给课本原文：%s", write)
	}
	fix := calls[2].Messages
	if len(fix) != 3 || fix[1].Role != "assistant" || !strings.Contains(fix[2].Content, "选项里没有这个数") {
		t.Fatalf("改一轮要带上原稿和问题：%+v", fix)
	}
	if !strings.Contains(script, `"answer":1`) || !strings.Contains(notes, "fixed") || strings.Contains(notes, `"check"`) {
		t.Fatalf("改过的稿子再核对一遍、改正答案序号：%s\n%s", script, notes)
	}
}

func TestCheckOops(t *testing.T) {
	s := `{"spreads":[{"steps":[{"say":"15÷4=3，3 条船就够了。","oops":true},{"say":"不对，15÷4=3……3，要 4 条船。","task":{"type":"open","id":"f1"}},{"say":"算一算。","ask":{"q":"要几条船？","options":["3","4"],"answer":1,"calc":"15//4+1","wrong":[{"say":"还剩 3 人"},null]}}]}]}`
	if _, notes := checkCore(s, "math"); len(notes) != 0 {
		t.Fatalf("故意说错的步骤不核对：%v", notes)
	}
}

func TestCheckHands(t *testing.T) {
	s := `{"spreads":[{"steps":[{"say":"只问不做。","ask":{"q":"对吗？","options":["对","不对"],"answer":0,"wrong":[null,{"say":"再想想"}]}}]},{"steps":[{"say":"点一点。","task":{"type":"tap","id":"a"}}]}]}`
	_, notes := checkCore(s, "chinese")
	if len(notes) != 1 || notes[0].Level != "check" || !strings.Contains(notes[0].Text, "第 1 页") || !strings.Contains(notes[0].Text, "动手") {
		t.Fatalf("没有在书页上动手的页要记下来（只有选择题也算）：%v", notes)
	}
}

func TestCheckFind(t *testing.T) {
	page := func(task string) string {
		return `{"spreads":[{"items":[{"kind":"stand","id":"tree1"},{"kind":"stand","id":"bird1"},{"kind":"flap","id":"f1"}],"steps":[{"say":"找一找！","task":` + task + `}]}]}`
	}
	ok := `{"type":"find","things":[{"id":"tree1","word":"树"},{"id":"bird1","word":"鸟"}],"asks":["bird1","tree1"]}`
	if _, notes := checkCore(page(ok), "chinese"); len(notes) != 0 {
		t.Fatalf("好的找一找：%v", notes)
	}
	bad := `{"type":"find","things":[{"id":"tree1","word":"树"},{"id":"f1","word":"盖子"}],"asks":["bird1"]}`
	_, notes := checkCore(page(bad), "chinese")
	text := fmt.Sprint(notes)
	for _, s := range []string{"f1 不是这一页立着的纸片", "要找的 bird1 不在 things 里", "太少"} {
		if !strings.Contains(text, s) {
			t.Errorf("核对结果里应该有 %q：%s", s, text)
		}
	}
	// 去掉点不到的还够玩：照孩子端那样去掉（天安门换成字卡以后）
	fix := `{"type":"find","things":[{"id":"tree1","word":"树"},{"id":"bird1","word":"鸟"},{"id":"f1","word":"盖子"}],"asks":["f1","bird1"]}`
	out, notes := checkCore(page(fix), "chinese")
	if len(notes) != 1 || notes[0].Level != "fixed" || !strings.Contains(notes[0].Text, "f1 不是") || strings.Count(notes[0].Text, "f1") != 1 {
		t.Fatalf("点不到的应该去掉：%v", notes)
	}
	if !strings.Contains(out, `"asks":["bird1"]`) || strings.Contains(out, `"id":"f1","word"`) {
		t.Fatalf("去掉以后：%s", out)
	}
	// 去掉了，话里还提到它：照样要人核对
	said := `{"spreads":[{"items":[{"id":"tree1","kind":"stand","asset":"tree"},{"id":"bird1","kind":"stand","asset":"bird"},{"id":"f1","kind":"flap"}],"steps":[{"say":"找一找盖子和小鸟。","task":` + fix + `},{"say":"盖子找到啦。"}]}]}`
	_, notes = checkCore(said, "chinese")
	if !strings.Contains(fmt.Sprint(notes), "去掉了「盖子」") {
		t.Fatalf("话里提到去掉的东西要核对：%v", notes)
	}
}

func TestCheckOptionWords(t *testing.T) {
	page := func(opts string) string {
		return `{"spreads":[{"items":[{"kind":"stand","id":"a1"}],"steps":[{"say":"点一点苹果。","task":{"type":"tap","target":"a1"}},{"say":"哪个是苹果？","ask":{"q":"哪个是苹果？","options":` + opts + `,"answer":0,"wrong":[{"say":"那是香蕉。"}]}}]}]}`
	}
	_, notes := checkCore(page(`[{"text":"🍎 苹果"},{"text":"🍌 香蕉"}]`), "chinese")
	if strings.Contains(fmt.Sprint(notes), "没有字") {
		t.Fatalf("带字的选项不该报：%v", notes)
	}
	_, notes = checkCore(page(`[{"text":"🍎"},{"text":""}]`), "chinese")
	text := fmt.Sprint(notes)
	for _, s := range []string{"第 1 个选项「🍎」只有图标没有字", "第 2 个选项没有字"} {
		if !strings.Contains(text, s) {
			t.Errorf("核对结果里应该有 %q：%s", s, text)
		}
	}
	if !hasWords("3") || !hasWords("A") || hasWords("🍎🍌 ！") {
		t.Fatal("hasWords 判错")
	}
}

func TestCheckMathAsks(t *testing.T) {
	s := `{"spreads":[{"steps":[{"say":"掀开看答案。","task":{"type":"open","id":"f1"}}]}]}`
	if _, notes := checkCore(s, "math"); len(notes) != 1 || !strings.Contains(notes[0].Text, "自己算一算") {
		t.Fatalf("数学课整课没有选择题要记下来：%v", notes)
	}
	if _, notes := checkCore(s, "chinese"); len(notes) != 0 {
		t.Fatalf("语文课不要求：%v", notes)
	}
}

func TestSpreadAnswers(t *testing.T) {
	s := `{"spreads":[{"steps":[{"say":"点。","task":{"type":"tap","id":"a"}}]}],"homework":[
		{"type":"choice","stem":"50×6=？","options":["300","30","560"],"answer":0,"calc":"50*6"},
		{"type":"choice","stem":"46×2=？","options":["92","82","812"],"answer":0},
		{"type":"judge","stem":"对吗","answer":1}]}`
	out, notes := checkCore(s, "chinese")
	var raw map[string]any
	_ = json.Unmarshal([]byte(out), &raw)
	hw := jarr(raw, "homework")
	a0, a1 := jobj(hw[0]), jobj(hw[1])
	if a0["answer"] != float64(1) || jarr(a0, "options")[1] != "300" || a1["answer"] != float64(2) || jarr(a1, "options")[2] != "92" {
		t.Fatalf("答案要换到不同位置：%v %v", a0, a1)
	}
	if len(notes) != 1 || notes[0].Level != "fixed" {
		t.Fatalf("notes = %v", notes)
	}
	// 再核对一遍不再动
	if out2, notes2 := checkCore(out, "chinese"); out2 != out || len(notes2) != 0 {
		t.Fatalf("已经分开的不再动：%v", notes2)
	}
}

func TestOutlineFit(t *testing.T) {
	o, _ := NormalizeOutline(map[string]any{"points": []any{map[string]any{"name": "竖式"}}, "fit": "board", "fit_why": "主要是一步一步的笔算"})
	if o.Fit != FitBoard || o.FitWhy == "" {
		t.Fatalf("fit = %q %q", o.Fit, o.FitWhy)
	}
	o, _ = NormalizeOutline(map[string]any{"points": []any{map[string]any{"name": "数数"}}, "fit": "别的"})
	if o.Fit != FitStory {
		t.Fatalf("不认识的讲法按故事：%q", o.Fit)
	}
}

// checkCore 只看别的核对：今天我学会了、最后一页的徽章另有 TestCheckLearned 测（这里的小脚本都没写）
func checkCore(script, subject string) (string, []StoryNote) {
	out, notes := checkStory(script, subject)
	var keep []StoryNote
	for _, n := range notes {
		if strings.Contains(n.Text, "今天我学会了") || strings.Contains(n.Text, "徽章（gain）") || strings.Contains(n.Text, "没让孩子点着数") {
			continue
		}
		keep = append(keep, n)
	}
	return out, keep
}

// 今天我学会了（打磨第 9 条）：没写、太多、老师的话、算错、太长；最后一页要发徽章
func TestCheckLearned(t *testing.T) {
	page := func(learned, acts string) string {
		return `{"spreads":[{"steps":[{"say":"点一点。","task":{"type":"tap","id":"a"}}]},{"steps":[{"say":"点一点。","task":{"type":"tap","id":"b"}},{"say":"送你徽章。","acts":[` + acts + `]}]}],"learned":[` + learned + `]}`
	}
	gain := `{"op":"gain","emoji":"🏅","name":"小能手"}`
	has := func(notes []StoryNote, s string) bool {
		for _, n := range notes {
			if strings.Contains(n.Text, s) {
				return true
			}
		}
		return false
	}
	if _, notes := checkStory(page(`"一个一个地数，最后数到几就是几个。","5 比 3 大，写成 5>3。"`, gain), "chinese"); len(notes) != 0 {
		t.Fatalf("好的 learned：%v", notes)
	}
	if _, notes := checkStory(page(``, gain), "chinese"); !has(notes, "没写今天我学会了") {
		t.Fatalf("没写 learned 要记下来：%v", notes)
	}
	if _, notes := checkStory(page(`"只有一句。"`, gain), "chinese"); !has(notes, "没写今天我学会了") {
		t.Fatalf("少于 2 句要记下来：%v", notes)
	}
	out, notes := checkStory(page(`"第一句话。","第二句话。","第三句话。","第四句话。"`, gain), "chinese")
	if !has(notes, "只留前 3 句") || strings.Contains(out, "第四句话") {
		t.Fatalf("多于 3 句只留 3 句：%v %s", notes, out)
	}
	if _, notes := checkStory(page(`"我了解了加法。","加起来就是一共有几个。"`, gain), "chinese"); !has(notes, "孩子的话") {
		t.Fatalf("老师的话要记下来：%v", notes)
	}
	if _, notes := checkStory(page(`"2+3=6，合起来用加法。","加起来就是一共有几个。"`, gain), "math"); !has(notes, "算得不对") {
		t.Fatalf("learned 里算错要记下来：%v", notes)
	}
	long := `"` + strings.Repeat("长", 46) + `","第二句话。"`
	if _, notes := checkStory(page(long, gain), "chinese"); !has(notes, "太长了") {
		t.Fatalf("太长要记下来：%v", notes)
	}
	if _, notes := checkStory(page(`"第一句话。","第二句话。"`, `{"op":"hop","id":"a"}`), "chinese"); !has(notes, "最后一页没有发徽章") {
		t.Fatalf("最后一页没有 gain 要记下来：%v", notes)
	}
}

func TestCheckCount(t *testing.T) {
	has := func(notes []StoryNote, s string) bool {
		for _, n := range notes {
			if strings.Contains(n.Text, s) {
				return true
			}
		}
		return false
	}
	items := `{"id":"tulip1","kind":"stand","asset":"a","x":10,"y":0},{"id":"tulip2","kind":"stand","asset":"a","x":20,"y":0},{"id":"tulip3","kind":"stand","asset":"a","x":30,"y":0,"hidden":true},{"id":"tulip2","kind":"stand","asset":"a","x":40,"y":0}`
	page := func(steps string) string {
		return `{"spreads":[{"items":[` + items + `],"steps":[` + steps + `]}]}`
	}
	// 藏着的 tulip3 在这一步 acts 里出场才算；重复的 tulip2 只数一次 → 3 个；n 写 5 改成 3；量词太长改“个”
	out, notes := checkStory(page(`{"say":"数一数。","acts":[{"op":"show","id":"tulip3"}],"task":{"type":"count","prefix":"tulip","n":5,"unit":"朵朵花"}}`), "math")
	if !has(notes, "n 已改成书页上的个数 3") || !strings.Contains(out, `"n":3`) {
		t.Fatalf("n 要按 acts 演完后的个数改：%v %s", notes, out)
	}
	if !has(notes, "量词") || !strings.Contains(out, `"unit":"个"`) {
		t.Fatalf("量词太长改“个”：%v", notes)
	}
	// 没演出场：只有 2 个
	if _, notes := checkStory(page(`{"say":"数一数。","task":{"type":"count","prefix":"tulip","n":2,"unit":"朵"}}`), "math"); has(notes, "n 已改") || has(notes, "2～20") {
		t.Fatalf("2 个正好：%v", notes)
	}
	// 前缀太宽
	if _, notes := checkStory(`{"spreads":[{"items":[{"id":"tulip1","kind":"stand","x":0,"y":0},{"id":"tree1","kind":"stand","x":1,"y":0}],"steps":[{"say":"数。","task":{"type":"count","prefix":"t","n":2}}]}]}`, "math"); !has(notes, "prefix") {
		t.Fatalf("前缀 t 太短要记：%v", notes)
	}
	if _, notes := checkStory(`{"spreads":[{"items":[{"id":"tulip1","kind":"stand","x":0,"y":0},{"id":"tulipred","kind":"stand","x":1,"y":0}],"steps":[{"say":"数。","task":{"type":"count","prefix":"tulip","n":2}}]}]}`, "math"); !has(notes, "也会数到 tulipred") {
		t.Fatalf("数到不是“前缀 + 数字”的要记：%v", notes)
	}
	// 数完又问同一个数
	ask := `{"say":"有几朵？","ask":{"q":"有几朵？","options":["1","2","3"],"answer":1,"calc":"count(tulip)","explain":"2 朵。"}}`
	if _, notes := checkStory(page(`{"say":"数一数。","task":{"type":"count","prefix":"tulip","n":2}},`+ask), "math"); !has(notes, "刚数完又问同一个数") {
		t.Fatalf("数完又问同一个数要记：%v", notes)
	}
	// 点最后一个再问有几个
	if _, notes := checkStory(page(`{"say":"点最后一朵。","task":{"type":"tap","id":"tulip2"}},`+ask), "math"); !has(notes, "改成数一数") {
		t.Fatalf("点最后一个再问要记：%v", notes)
	}
	// 题目是算式（点新来的那个再问 2+1）：不是“点最后一个再问有几个”
	addAsk := `{"say":"算一算。","ask":{"q":"1+1 等于几？","options":["1","2","3"],"answer":1,"calc":"count(tulip)","explain":"2。"}}`
	if _, notes := checkStory(page(`{"say":"又来一朵。","task":{"type":"tap","id":"tulip2"}},`+addAsk), "math"); has(notes, "改成数一数") {
		t.Fatalf("算式题不该报点最后一个：%v", notes)
	}
	// 有 count( 的题但没有数一数
	if _, notes := checkStory(page(ask), "math"); !has(notes, "没让孩子点着数") {
		t.Fatalf("有数的题没数一数要记：%v", notes)
	}
	// 有数一数、没选择题：不报“没有一道要孩子自己算一算”
	if _, notes := checkStory(page(`{"say":"数一数。","task":{"type":"count","prefix":"tulip","n":2}}`), "math"); has(notes, "自己算一算") {
		t.Fatalf("有数一数就不报没选择题：%v", notes)
	}
}

func TestCheckCountRoom(t *testing.T) {
	has := func(notes []StoryNote, s string) bool {
		for _, n := range notes {
			if strings.Contains(n.Text, s) {
				return true
			}
		}
		return false
	}
	spread := func(items string) string {
		return `{"spreads":[{"items":[` + items + `],"steps":[{"say":"数。","task":{"type":"count","prefix":"ap","n":2,"unit":"个"}}]}]}`
	}
	// 同一排中心距 50 → 太近；宽 40 → 不好点
	if _, notes := checkStory(spread(`{"id":"ap1","kind":"stand","x":100,"y":500,"w":40},{"id":"ap2","kind":"stand","x":150,"y":500,"w":40}`), "math"); !has(notes, "挨得太近") || !has(notes, "宽不到 48") {
		t.Fatalf("挤的没报：%v", notes)
	}
	// 中心距 60、宽 48：不报
	if _, notes := checkStory(spread(`{"id":"ap1","kind":"stand","x":100,"y":500,"w":48},{"id":"ap2","kind":"stand","x":160,"y":500,"w":48}`), "math"); has(notes, "挨得太近") || has(notes, "宽不到") || has(notes, "两排") {
		t.Fatalf("不挤的报了：%v", notes)
	}
	// 两排上下差 60 且左右对齐 → 两排太近；差 100 → 不报
	if _, notes := checkStory(spread(`{"id":"ap1","kind":"stand","x":100,"y":440,"w":48},{"id":"ap2","kind":"stand","x":100,"y":500,"w":48}`), "math"); !has(notes, "两排靠得太近") {
		t.Fatalf("两排太近没报：%v", notes)
	}
	if _, notes := checkStory(spread(`{"id":"ap1","kind":"stand","x":100,"y":400,"w":48},{"id":"ap2","kind":"stand","x":100,"y":500,"w":48}`), "math"); has(notes, "两排") {
		t.Fatalf("两排够远的报了：%v", notes)
	}
}

// focus 要写成列表、指这一页有的纸片（产品 12-30：写成字符串孩子端读不到）
func TestCheckFocus(t *testing.T) {
	page := func(focus string) string {
		return `{"spreads":[{"items":[{"kind":"stand","id":"eye","asset":"emoji:👁️","x":300,"y":560,"w":44}],"steps":[{"say":"看这一张。","focus":` + focus + `}]}]}`
	}
	has := func(notes []StoryNote, s string) bool {
		for _, n := range notes {
			if strings.Contains(n.Text, s) {
				return true
			}
		}
		return false
	}
	if _, notes := checkCore(page(`["eye"]`), "english"); has(notes, "focus") {
		t.Fatalf("列表、id 在页上不该报：%v", notes)
	}
	if _, notes := checkCore(page(`"eye"`), "english"); !has(notes, "focus 要写成列表") {
		t.Fatalf("字符串 focus 要报：%v", notes)
	}
	if _, notes := checkCore(page(`["ear"]`), "english"); !has(notes, "不在这一页") {
		t.Fatalf("页上没有的 id 要报：%v", notes)
	}
}

// 英文数一数（产品方案第 9 节 C）：unit 是英文复数名词，合成 one…twenty 和“Seven apples!”（慢读）
func TestEnglishCount(t *testing.T) {
	if EnCountUnit("apples") != "apples" || EnCountUnit("个") != "things" || EnCountUnit("") != "things" || EnCountUnit("red apples") != "red apples" {
		t.Fatal("EnCountUnit")
	}
	if countTotalEn(7, "apples") != "Seven apples!" {
		t.Fatalf("countTotalEn: %q", countTotalEn(7, "apples"))
	}
	script := `{"spreads":[{"items":[{"kind":"stand","id":"ap1","asset":"emoji:🍎","x":300,"y":560,"w":48},{"kind":"stand","id":"ap2","asset":"emoji:🍎","x":360,"y":560,"w":48}],"steps":[{"say":"数一数。","task":{"type":"count","prefix":"ap","n":2,"unit":"apples","hint":"点着数苹果","lang":"en"}}]}]}`
	var en, cn int
	got := map[string]string{}
	for _, l := range StoryLines(script) {
		got[l.Text] = l.Mood
		if l.Text == "two" && l.Mood == "慢读" {
			en++
		}
		if l.Text == "二" {
			cn++
		}
	}
	if en != 1 || cn != 0 || got["Two apples!"] != "慢读" {
		t.Fatalf("英文数一数的句子：%v", got)
	}
	if _, notes := checkCore(script, "english"); len(notes) != 0 {
		t.Fatalf("合格的英文数一数不该报：%v", notes)
	}
}

// 面板超过 3 行、选项 / 作业选项超过 40 字要报（产品 12-31 三上英语整册评审）
func TestCheckLengths(t *testing.T) {
	long := "Nice to meet you too! Nice to meet you too!!" // 44 字
	script := `{"spreads":[{"items":[{"kind":"panel","id":"tree","lines":["a","b","c","baby sister"],"x":300,"y":300,"w":120,"h":80}],"steps":[{"say":"看看。","task":{"type":"tap","target":"tree","hint":"点一点"}},{"say":"选。","ask":{"q":"选哪个？","options":["` + long + `","Hi."],"answer":1,"explain":"对。"}}]}],"homework":[{"stem":"选哪个？","options":["Hi.","` + long + `"],"answer":0,"explain":"对。"}]}`
	_, notes := checkCore(script, "english")
	var panel, opt, hw bool
	for _, n := range notes {
		s := fmt.Sprint(n)
		panel = panel || strings.Contains(s, "只显示前 3 行")
		opt = opt || (strings.Contains(s, "超过 40 字") && !strings.Contains(s, "作业"))
		hw = hw || (strings.Contains(s, "超过 40 字") && strings.Contains(s, "作业"))
	}
	if !panel || !opt || !hw {
		t.Fatalf("panel=%v opt=%v hw=%v：%v", panel, opt, hw, notes)
	}
}

// 猜一猜（ask.guess）不判对错，没写 wrong 不该报
func TestGuessNoWrongs(t *testing.T) {
	script := `{"spreads":[{"items":[{"kind":"flap","id":"f1","cover":"书包","under":{"t":"text","text":"pencil"},"x":300,"y":500,"w":120,"h":140}],"steps":[{"say":"掀开。","task":{"type":"open","id":"f1","hint":"掀开"}},{"say":"猜。","ask":{"q":"在哪？","options":["in the bag","under the books"],"answer":1,"explain":"看看！","guess":true}}]}]}`
	_, notes := checkCore(script, "english")
	for _, n := range notes {
		if strings.Contains(fmt.Sprint(n), "为什么不对") {
			t.Fatalf("猜一猜不该要 wrong：%v", notes)
		}
	}
}

// 拼读单词卡是面板：点一点、找一找都能点面板；点一点的目标不在这一页要报（产品 12-31 三下第一批）
func TestTapPanelTargets(t *testing.T) {
	ok := `{"spreads":[{"items":[{"kind":"panel","id":"cap","lines":["cap"],"x":300,"y":400,"w":84,"h":52},{"kind":"panel","id":"cape","lines":["cape"],"x":400,"y":400,"w":84,"h":52}],"steps":[{"say":"点。","task":{"type":"tap","id":"cape","hint":"点一点"}},{"say":"找。","task":{"type":"find","who":"","hint":"找一找","things":[{"id":"cap","word":"cap"},{"id":"cape","word":"cape"}],"asks":["cape","cap"]}}]}]}`
	if _, notes := checkCore(ok, "english"); len(notes) != 0 {
		t.Fatalf("面板能点、能找，不该报：%v", notes)
	}
	bad := `{"spreads":[{"items":[{"kind":"panel","id":"cap","lines":["cap"],"x":300,"y":400,"w":84,"h":52}],"steps":[{"say":"点。","task":{"type":"tap","id":"nope","hint":"点一点"}}]}]}`
	_, notes := checkCore(bad, "english")
	if !strings.Contains(fmt.Sprint(notes), "点不到") {
		t.Fatalf("点一点的目标不在这一页要报：%v", notes)
	}
}
