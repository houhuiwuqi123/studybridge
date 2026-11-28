package course

import (
	"encoding/json"
	"testing"
)

func TestNormalizeTalk(t *testing.T) {
	src := `{"title":"两位数加两位数","goal":"会用竖式算进位加法","points":[{"title":"相同数位对齐","detail":"个位加个位"}],"mistakes":"忘了进位",
	"sections":[{"title":"引入","steps":[
	  {"say":"小明有 36 张卡片，小红有 27 张。","show":[
	     {"t":"text","text":"36 + 27 = ?","size":"big","mark":["36","99"],"circle":["27"]},
	     {"t":"bars","bars":[{"label":"小明","parts":"3"},{"label":"小红","parts":2}],"braces":[{"bar":0,"from":2,"to":3,"text":"多"},{"bar":5,"from":0,"to":1}]},
	     {"t":"image","prompt":"两个孩子在交换卡片"},
	     {"t":"image","prompt":"多余的一张"}
	  ],"ask":{"type":"choice","q":"一共大约多少张？","options":["50 多张","60 多张","70 多张"],"answer":"B","explain":"36 接近 40"},"page":12},
	  {"say":"列竖式。","show":[{"t":"vertical","op":"x","a":"36","b":"27"},{"t":"vertical","op":"-","a":"3","b":"27"},{"t":"numberline","from":0,"to":100,"step":1},{"t":"unknown"}],
	   "ask":{"type":"fill","q":"36+27=?","answer":63}},
	  {"say":"","show":[]}
	]},{"title":"总结","steps":[{"say":"你来说一说。","ask":{"type":"say","q":"说说怎么算","sample":"先算个位","lang":"zh"},"page":99},{"say":"再画一张","show":[{"t":"image","prompt":"第三张图"}]}]}]}`
	var raw map[string]any
	if err := json.Unmarshal([]byte(src), &raw); err != nil {
		t.Fatal(err)
	}
	tk := NormalizeTalk(raw, TalkInput{LessonTitle: "加法", PageFrom: 10, PageTo: 14}, true)
	if tk == nil {
		t.Fatal("nil talk")
	}
	if len(tk.Sections) != 2 || len(tk.Sections[0].Steps) != 2 || len(tk.Sections[1].Steps) != 2 {
		t.Fatalf("sections/steps: %+v", tk.Sections)
	}
	s0 := tk.Sections[0].Steps[0]
	if s0.Page != 12 || len(s0.Show) != 4 {
		t.Fatalf("step0: page %d show %d", s0.Page, len(s0.Show))
	}
	if txt := s0.Show[0]; len(txt.Mark) != 1 || txt.Mark[0] != "36" || len(txt.Circle) != 1 {
		t.Fatalf("mark/circle: %+v", txt)
	}
	if b := s0.Show[1]; b.Bars[0].Parts != 3 || len(b.Braces) != 1 {
		t.Fatalf("bars: %+v", b)
	}
	if s0.Show[2].Status != "pending" || s0.Show[3].Status != "pending" {
		t.Fatalf("image status: %+v", s0.Show[2:])
	}
	if s0.Ask == nil || s0.Ask.Answer[0] != "60 多张" {
		t.Fatalf("choice answer letter: %+v", s0.Ask)
	}
	s1 := tk.Sections[0].Steps[1]
	if len(s1.Show) != 1 || s1.Show[0].Op != "×" {
		t.Fatalf("vertical filter: %+v", s1.Show)
	}
	if s1.Ask == nil || s1.Ask.Answer[0] != "63" {
		t.Fatalf("fill answer: %+v", s1.Ask)
	}
	if p := tk.Sections[1].Steps[0].Page; p != 0 {
		t.Fatalf("page out of range kept: %d", p)
	}
	// 第三张图超过 2 张的上限，被去掉；这一步只剩讲解词
	if n := len(tk.Sections[1].Steps[1].Show); n != 0 {
		t.Fatalf("third image kept")
	}
	if len(tk.Mistakes) != 1 {
		t.Fatalf("mistakes: %v", tk.Mistakes)
	}
}

func TestNormalizeTalkElementsAndHomework(t *testing.T) {
	src := `{"title":"t","sections":[{"title":"s","steps":[{"say":"x","show":[
	  {"t":"vertical","op":"÷","a":"156","b":"4"},
	  {"t":"vertical","op":"/","a":"156","b":"123"},
	  {"t":"fraction","shape":"pie","items":[{"parts":4,"fill":3},{"parts":3,"fill":5}],"text":"3/4"},
	  {"t":"grid","cols":6,"rows":4,"fill":{"cols":9,"rows":2}}
	]},{"say":"y","show":[
	  {"t":"chart","kind":"bar","labels":["一","二","三"],"values":[3,"5",2],"unit":"人"},
	  {"t":"chart","labels":["一","二"],"values":[3]},
	  {"t":"clock","time":"8：5"},
	  {"t":"money","items":[{"value":"1元","count":2},{"value":"3元","count":1}]}
	]},{"say":"z","show":[
	  {"t":"chars","items":[{"char":"晴","word":"晴天"},{"char":"天空","word":"x"},{"char":"朗","word":"明亮"}]},
	  {"t":"words","items":[{"en":"apple","zh":"苹果","emoji":"🍎"},{"en":"苹果"}]},
	  {"t":"phonics","letters":"A","sound":"/æ/","words":["cat","bed","bag"]}
	]}]}],
	"homework":[
	  {"type":"choice","stem":"选一选","options":["1","2","3"],"answer":"2"},
	  {"type":"choice","stem":"字母","options":["甲","乙"],"answer":"B"},
	  {"type":"judge","stem":"对吗","answer":false},
	  {"type":"judge","stem":"对吗","answer":"对"},
	  {"type":"fill","stem":"36+27=（ ）","answer":63},
	  {"type":"essay","stem":"写作文"}
	]}`
	var raw map[string]any
	if err := json.Unmarshal([]byte(src), &raw); err != nil {
		t.Fatal(err)
	}
	tk := NormalizeTalk(raw, TalkInput{}, false)
	if tk == nil {
		t.Fatal("nil")
	}
	s := tk.Sections[0].Steps
	if len(s[0].Show) != 3 || s[0].Show[0].Op != "÷" {
		t.Fatalf("vertical ÷ filter: %+v", s[0].Show)
	}
	if f := s[0].Show[1]; f.Shape != "circle" || len(f.Fracs) != 1 {
		t.Fatalf("fraction: %+v", f)
	}
	if g := s[0].Show[2].Grid; g == nil || g.FillCols != 6 || g.FillRows != 2 {
		t.Fatalf("grid: %+v", g)
	}
	if len(s[1].Show) != 3 || s[1].Show[0].Chart.Values[1] != 5 || s[1].Show[1].Time != "8:05" || len(s[1].Show[2].Money) != 1 {
		t.Fatalf("chart/clock/money: %+v", s[1].Show)
	}
	c := s[2].Show[0].Chars
	if len(c) != 2 || c[0].Word != "晴天" || c[1].Word != "" {
		t.Fatalf("chars: %+v", c)
	}
	if len(s[2].Show[1].Words) != 1 || s[2].Show[2].Letters != "a" || len(s[2].Show[2].Items) != 2 {
		t.Fatalf("words/phonics: %+v", s[2].Show[1:])
	}
	hw := tk.Homework
	if len(hw) != 5 || hw[0].Answer[0] != "1" || hw[1].Answer[0] != "1" || hw[2].Answer[0] != "0" || hw[3].Answer[0] != "1" || hw[4].Answer[0] != "63" {
		t.Fatalf("homework: %+v", hw)
	}
	qs := tk.Questions(false)
	if len(qs) != 5 || qs[0].Type != "choice" || len(qs[0].Options) != 3 || qs[2].Options == nil {
		t.Fatalf("questions: %+v", qs)
	}
	// 口语交际没有作业
	if NormalizeTalk(raw, TalkInput{LessonKind: "oral"}, false).Homework == nil || len(NormalizeTalk(raw, TalkInput{LessonKind: "oral"}, false).Homework) != 0 {
		t.Fatal("oral homework")
	}
}
