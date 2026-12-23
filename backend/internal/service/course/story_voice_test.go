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

// 今天我学会了（打磨第 9 条）：每句都要合成，纸条上的固定句每课都有
func TestStoryLinesLearned(t *testing.T) {
	lines := StoryLines(`{"spreads":[{"steps":[{"say":"开始。"}]}],"learned":["一个一个地数，最后数到几就是几个。"]}`)
	has := map[string]bool{}
	for _, l := range lines {
		has[l.Text] = true
	}
	for _, s := range []string{"一个一个地数，最后数到几就是几个。", "今天我学会了！", "故事讲完啦！", "点一下徽章，把它挂到书屋的荣誉墙上！", "挂好啦！回到书屋就能看到它。", "我们去做一做作业吧！"} {
		if !has[s] {
			t.Fatalf("StoryLines 少了「%s」", s)
		}
	}
}

func TestStoryLinesCount(t *testing.T) {
	lines := func(script string) map[string]bool {
		has := map[string]bool{}
		for _, l := range StoryLines(script) {
			has[l.Text] = true
		}
		return has
	}
	// 没有数一数：不加数一数的句子（600 多课的合成进度不变）
	plain := lines(`{"spreads":[{"steps":[{"say":"开始。"}]}]}`)
	for _, s := range []string{"这个数过啦。", "还有没数到的，找一找。", "一", "二十"} {
		if plain[s] {
			t.Fatalf("没有数一数的课不该有「%s」", s)
		}
	}
	has := lines(`{"spreads":[{"steps":[{"say":"数一数。","task":{"type":"count","prefix":"tulip","n":5,"unit":"朵","hint":"一朵一朵点着数郁金香"}},{"say":"再数。","task":{"type":"count","prefix":"toy","n":3}}]}]}`)
	for _, s := range []string{"一朵一朵点着数郁金香", runnerCountHint, "数到 5，一共 5 朵！", "数到 3，一共 3 个！", "这个数过啦。", "还有没数到的，找一找。", "不是这个哦。", "一", "十一", "二十"} {
		if !has[s] {
			t.Fatalf("有数一数的课少了「%s」", s)
		}
	}
}
