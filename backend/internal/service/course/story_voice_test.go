package course

import (
	"strings"
	"testing"
)

func TestStoryLines(t *testing.T) {
	script := `{"spreads":[{"steps":[
		{"say":"  小明来到操场。 ","mood":"兴奋的"},
		{"say":"嘘，小声点。","mood":"悄悄话"},
		{"say":"点一点小兔。","task":{"type":"tap","id":"r1","hint":"这是一个特别特别特别特别特别特别特别特别特别长的提示啊"}},
		{"say":"帮小红找一找！","task":{"type":"find","things":[{"id":"a1","word":"苹果"},{"id":"t1","word":"树"}],"asks":["t1","x9"]}},
		{"say":"一共几个？","ask":{"options":[{"text":"3"},{"text":"4"}],"answer":1,"wrong":[{"say":"再数一数。"},null]}},
		{"say":""}
	]}]}`
	got := map[string]string{}
	for _, l := range StoryLines(script) {
		if _, dup := got[l.Text]; dup {
			t.Errorf("重复：%s", l.Text)
		}
		got[l.Text] = l.Mood
	}
	want := map[string]string{
		"小明来到操场。": "", // 不认识的语气当没写
		"嘘，小声点。":  "悄悄话",
		"这是一个特别特别特别特别特别特别特别特别特别长的": "", // 和孩子端一样截到 24 个字
		"苹果": "", "树": "", "树在哪里？点一点它。": "", "树在哪儿呢？": "", "看，树在这儿！": "",
		"答对了！": "", "再数一数。": "", "答案是第 1 个。": "", "答案是第 2 个。": "",
		"答对啦！": "", "真棒！": "", "全都找到啦！": "", "不是这个哦。": "",
	}
	for text, mood := range want {
		m, ok := got[text]
		if !ok {
			t.Errorf("少了：%s", text)
		} else if m != mood {
			t.Errorf("%s 的语气是 %q，应该是 %q", text, m, mood)
		}
	}
	for text := range got {
		if strings.Contains(text, "苹果在哪") {
			t.Errorf("没要找苹果，不该有：%s", text)
		}
	}
	if StoryLines("不是 JSON") != nil {
		t.Error("坏脚本应该没有句子")
	}
}
