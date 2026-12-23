package course

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

func TestBookKey(t *testing.T) {
	if k := BookKey(&Book{Edition: " 人教版 ", Subject: "math", Grade: 1, Term: 1}); k != "人教版|math|1|1" {
		t.Fatalf("BookKey = %q", k)
	}
}

func TestNormalizeStory(t *testing.T) {
	raw := map[string]any{}
	_ = json.Unmarshal([]byte(`{
		"title": "小兔分萝卜",
		"goal": "会数 1～5",
		"scenes": [{"name": "菜园", "desc": "a vegetable garden"}, {"name": ""}],
		"spreads": [
			{"title": "", "steps": [{"say": "  "}, {"say": "小兔来到菜园。"}]},
			{"title": "空的一页", "steps": []},
			"不是对象"
		],
		"homework": [{"type": "judge", "stem": "3 比 2 多", "answer": 1}]
	}`), &raw)
	script, scenes, title, err := NormalizeStory(raw)
	if err != nil {
		t.Fatal(err)
	}
	if title != "小兔分萝卜" {
		t.Fatalf("title = %q", title)
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(script), &out); err != nil {
		t.Fatal(err)
	}
	sp := out["spreads"].([]any)
	if len(sp) != 1 || out["layout"] != "picture" {
		t.Fatalf("spreads = %d, layout = %v", len(sp), out["layout"])
	}
	first := sp[0].(map[string]any)
	if first["title"] != "第 1 页" || len(first["steps"].([]any)) != 1 || first["left"] == nil || first["right"] == nil {
		t.Fatalf("first spread = %v", first)
	}
	if !strings.Contains(scenes, "菜园") || strings.Contains(scenes, `"name":""`) {
		t.Fatalf("scenes = %s", scenes)
	}

	if _, _, _, err := NormalizeStory(map[string]any{"spreads": []any{}}); err == nil {
		t.Fatal("没有内容的故事应该报错")
	}
}

func TestStorySystemPrompt(t *testing.T) {
	// 系统提示词里的 %[n]s 都要被填上（漏写参数会出现 %!s）
	s := optionText(codeScenes, true)
	if !strings.Contains(s, `"art:草地"`) {
		t.Fatalf("scenes = %s", s)
	}
	if optionText(nil, true) == "" {
		t.Fatal("没有素材时要提示全部用 emoji")
	}
	p := strings.ReplaceAll(storySystem, "%[1]s", "一年级")
	p = strings.ReplaceAll(p, "%[2]s", "x")
	p = strings.ReplaceAll(p, "%[3]s", "y")
	p = strings.ReplaceAll(p, "%[4]d", "25")
	p = strings.ReplaceAll(p, "%%", "")
	if strings.Contains(p, "%") {
		t.Fatal("系统提示词里有没填的占位符或要转义的 %")
	}
}

func TestPreviewToken(t *testing.T) {
	ctx := context.Background()
	tok := PreviewToken(ctx, 12)
	if !PreviewOK(ctx, 12, tok) {
		t.Fatal("自己签的令牌应该能用")
	}
	if PreviewOK(ctx, 13, tok) {
		t.Fatal("换一个故事不能用")
	}
	if PreviewOK(ctx, 12, "") || PreviewOK(ctx, 12, "abc") || PreviewOK(ctx, 12, "1.deadbeef") {
		t.Fatal("坏令牌 / 过期令牌不能用")
	}
	exp, sig, _ := strings.Cut(tok, ".")
	if PreviewOK(ctx, 12, exp+"1."+sig) {
		t.Fatal("改了过期时间不能用")
	}
}

func TestStoryClaim(t *testing.T) {
	k := storyKey("人教版|math|1|1", "第一单元", "数一数")
	if !storyClaim(k) || storyClaim(k) || !storyBusy(k) {
		t.Fatal("同一课只能占一次")
	}
	storyRelease(k)
	if storyBusy(k) || !storyClaim(k) {
		t.Fatal("放开以后能再占")
	}
	storyRelease(k)
}
