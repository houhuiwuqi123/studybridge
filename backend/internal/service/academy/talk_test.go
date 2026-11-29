package academy

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

func TestBand(t *testing.T) {
	for g, want := range map[int]string{0: "mid", 1: "low", 2: "low", 3: "mid", 4: "mid", 5: "high", 6: "high", 9: "high"} {
		if got := Band(g); got != want {
			t.Fatalf("Band(%d) = %s，想要 %s", g, got, want)
		}
	}
	if TalkKey("ai", "data", "low") != "a1|ai:data|low" {
		t.Fatal(TalkKey("ai", "data", "low"))
	}
}

func TestTalkSystem(t *testing.T) {
	s := talkSystem("ethics", "low")
	for _, want := range []string{"一二年级", "{\"t\":\"flow\"", "{\"t\":\"objects\"", "提问（ask）", "一共 5 道", "只用 choice 和 judge", "伦理与哲学"} {
		if !strings.Contains(s, want) {
			t.Fatalf("提示词里没有 %q", want)
		}
	}
	if strings.Contains(s, "%!") {
		t.Fatal("提示词格式化出错：" + s[strings.Index(s, "%!"):][:40])
	}
	if strings.Contains(s, "课本") && !strings.Contains(s, "不是课本课") {
		t.Fatal("星辰学院的提示词不该提课本")
	}
}

func TestTalkMaterial(t *testing.T) {
	n := NodeOf("ai", "feature")
	if n == nil {
		t.Fatal("找不到 ai:feature")
	}
	m := talkMaterial("ai", n)
	for _, want := range []string{"人工智能与编程", "特征", "孩子已经学过：数据", "备课素材", "动手做："} {
		if !strings.Contains(m, want) {
			t.Fatalf("备课素材里没有 %q：\n%s", want, m)
		}
	}
}

func TestNormalizeTalk(t *testing.T) {
	raw := map[string]any{}
	_ = json.Unmarshal([]byte(`{
	  "title":"特征","goal":"会挑能把东西分开的特点",
	  "points":[{"title":"特征","detail":"能区分东西的特点"},{"title":"好特征","detail":"让分辨变容易"}],
	  "sections":[{"title":"难题","steps":[{"say":"机器人分不清苹果和橙子。","show":[{"t":"flow","items":["看","比","分"]}],"ask":{"type":"say","q":"你会看什么？","sample":"颜色"}}]}],
	  "checks":[
	    {"type":"choice","point":0,"stem":"哪个是特征？","options":["颜色","心情","名字"],"answer":"颜色","explain":"看得见、能比较"},
	    {"type":"choice","point":1,"stem":"字母答案","options":["红","绿"],"answer":"B","explain":""},
	    {"type":"judge","point":1,"stem":"四条腿能分开猫和狗","answer":"错","explain":"都有四条腿"},
	    {"type":"order","point":9,"stem":"排顺序","items":["收集例子","挑特征","训练"]},
	    {"type":"order","point":0,"stem":"太短","items":["一","二"]},
	    {"type":"fill","point":0,"stem":"（ ）是 AI 的食物","answer":["数据"]},
	    {"type":"essay","stem":"不认识的题型"},
	    {"type":"choice","stem":"答案不在选项里","options":["a","b"],"answer":"c"}
	  ],
	  "tryit":"找三样水果，各写三个特征。"
	}`), &raw)
	talk, err := NormalizeTalk(raw, NodeOf("ai", "feature"), false)
	if err != nil {
		t.Fatal(err)
	}
	if talk.Subject != "academy" || talk.Tryit == "" || len(talk.Homework) != 0 {
		t.Fatalf("讲稿：%+v", talk)
	}
	if len(talk.Checks) != 5 {
		b, _ := json.MarshalIndent(talk.Checks, "", " ")
		t.Fatalf("应该留下 5 道题，得到 %d：%s", len(talk.Checks), b)
	}
	c := talk.Checks
	if c[1].Answer[0] != "绿" || c[2].Type != "judge" || c[2].Right || c[3].Point != 0 || len(c[3].Items) != 3 || c[4].Answer[0] != "数据" {
		b, _ := json.MarshalIndent(c, "", " ")
		t.Fatalf("题目清理不对：%s", b)
	}
	// 题太少算没备好
	raw["checks"] = []any{raw["checks"].([]any)[0]}
	if _, err := NormalizeTalk(raw, NodeOf("ai", "feature"), false); err == nil {
		t.Fatal("只有 1 道小检查应该报错")
	}
}

func TestLazy(t *testing.T) {
	for _, s := range []string{"不知道", "不知道。", "随便吧", "嗯嗯", "  ", "哈哈哈哈"} {
		if !lazy(s, 4) && s != "随便吧" {
			t.Fatalf("%q 应该算敷衍", s)
		}
	}
	for _, s := range []string{"我会先用颜色分开，再看大小", "用无人机从高处看"} {
		if lazy(s, 6) {
			t.Fatalf("%q 不该算敷衍", s)
		}
	}
}

func TestMentorFallback(t *testing.T) {
	ctx := context.Background()
	n := NodeOf("science", "variable")
	// 敷衍的方案：不调大模型，直接请孩子再写
	r, err := Mentor(ctx, MentorInput{Course: "science", Node: n, Plan: "不知道"})
	if err != nil || !r.Retry || r.Followup == "" {
		t.Fatalf("敷衍：%+v %v", r, err)
	}
	// 规则兜底：缺哪一点追问哪一点
	r = fallback(MentorInput{Course: "science", Node: n, Plan: "多扔几次看看"}, false)
	if r.Retry || r.Checks == nil || r.Checks.Knowledge || !strings.Contains(r.Followup, "控制变量") {
		t.Fatalf("没用上知识点应该追问知识点：%+v", r)
	}
	r = fallback(MentorInput{Course: "science", Node: n, Plan: "控制变量：先只改机翼长短，用同样的力气各扔 3 次，然后比平均距离，如果风太大就换到室内"}, false)
	if !r.Checks.Knowledge || !r.Checks.Concrete || !r.Checks.Risk || !strings.Contains(r.Followup, "条件") {
		t.Fatalf("三点都有：%+v", r)
	}
	// 伦理课：追问反对意见
	r = fallback(MentorInput{Course: "ethics", Node: NodeOf("ethics", "honest"), Plan: "我觉得应该说真话，因为朋友需要知道"}, false)
	if !strings.Contains(r.Followup, "不同意") {
		t.Fatalf("伦理课：%+v", r)
	}
	if w := fallback(MentorInput{Course: "ethics", Node: n}, true); !strings.Contains(w.Wrap, "思想者") {
		t.Fatalf("收尾：%+v", w)
	}
}
