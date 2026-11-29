package academy

import (
	"context"
	"strings"
	"testing"
	"time"
)

func TestNextReview(t *testing.T) {
	now := time.Date(2026, 11, 1, 10, 0, 0, 0, time.Local)
	day := func(n int) int64 { return now.AddDate(0, 0, n).Unix() }
	if FirstReview(now) != day(2) {
		t.Fatal("第一次复习应该在 2 天后")
	}
	for _, c := range []struct {
		step  int
		right bool
		want  int
		at    int64
	}{
		{0, true, 1, day(7)},
		{1, true, 2, day(21)},
		{2, true, 3, day(60)},
		{3, true, 4, day(60)}, // 到头了一直 60 天
		{3, false, 0, day(1)}, // 答错：1 天后从头再来
	} {
		step, at := NextReview(c.step, c.right, now)
		if step != c.want || at != c.at {
			t.Fatalf("NextReview(%d, %v) = %d %d，想要 %d %d", c.step, c.right, step, at, c.want, c.at)
		}
	}
}

func TestReviewDue(t *testing.T) {
	now := time.Now()
	if ReviewDue(0, 0, now) {
		t.Fatal("没学完不复习")
	}
	if !ReviewDue(now.AddDate(0, 0, -3).Unix(), 0, now) || ReviewDue(now.AddDate(0, 0, -1).Unix(), 0, now) {
		t.Fatal("老记录：学完满 2 天才复习")
	}
	if !ReviewDue(1, now.Add(-time.Minute).Unix(), now) || ReviewDue(1, now.Add(time.Hour).Unix(), now) {
		t.Fatal("排过的按时间")
	}
}

func TestReviewCheckFallback(t *testing.T) {
	// 没有备好的讲稿：用图文版微课里的题
	c := lessonCheck("ai", "data")
	if c == nil || c.Type != "choice" || len(c.Answer) != 1 || c.Stem == "" {
		t.Fatalf("兜底题：%+v", c)
	}
}

func TestProjectTemplate(t *testing.T) {
	p := ProjectTemplate("science", []string{"observe", "hypothesis", "variable", "filter"})
	if p == nil || strings.Join(p.Uses, ",") != "observe,hypothesis,variable" || len(p.Steps) < 3 {
		t.Fatalf("模板只留点亮过的星：%+v", p)
	}
	// 不能改到模板本身
	if len(projectTemplates["science"].Uses) != 6 {
		t.Fatal("模板被改了")
	}
	for k, tp := range projectTemplates {
		for _, id := range tp.Uses {
			if NodeOf(k, id) == nil {
				t.Fatalf("%s 的模板用到了不存在的星 %s", k, id)
			}
		}
	}
	if _, err := BuildProject(context.Background(), "ai", []string{"data", "feature"}, 3, 0); err == nil || !strings.Contains(err.Error(), "再点亮 2 颗") {
		t.Fatalf("没解锁：%v", err)
	}
	n := ProjectNode("science", p)
	if n.Id != "project" || !strings.Contains(n.Name, "观察") || !strings.Contains(n.Desc, "控制变量") {
		t.Fatalf("ProjectNode：%+v", n)
	}
}

func TestRuleSummary(t *testing.T) {
	s, ai := BuildSummary(context.Background(), SummaryInput{})
	if ai || len(s.Care) != 1 {
		t.Fatalf("什么都没学：%+v", s)
	}
	r := ruleSummary(SummaryInput{Learned: []string{"a", "b"}, Weak: []string{"特征"}, Overdue: 2, Records: []string{"x"}, Tryits: []string{"y"}, Recent: []*Node{NodeOf("ai", "data")}})
	if len(r.Highlights) != 3 || len(r.Care) != 2 || len(r.Talk) != 1 || !strings.Contains(r.Care[0], "特征") || r.Next == "" {
		t.Fatalf("规则点评：%+v", r)
	}
}
