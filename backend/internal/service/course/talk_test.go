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
