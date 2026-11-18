package course

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"

	"studybridge/manifest"
)

// testdata/rules.json 由 frontadmin/scripts/export_seed.mjs 用前端的规则跑出来；这里用同一份教材数据跑后端的规则，结果必须一样

type fixture struct {
	Text   string `json:"text"`
	Points []struct {
		Id        int64      `json:"id"`
		Questions []stripped `json:"questions"`
	} `json:"points"`
	Lessons []struct {
		UnitId   int64      `json:"unit_id"`
		LessonId int64      `json:"lesson_id"`
		Plain    []stripped `json:"plain"`
		WithText []stripped `json:"with_text"`
	} `json:"lessons"`
	Guides []struct {
		UnitId   int64           `json:"unit_id"`
		LessonId int64           `json:"lesson_id"`
		Guide    json.RawMessage `json:"guide"`
	} `json:"guides"`
	Judge []struct {
		Q  Question `json:"q"`
		A  string   `json:"a"`
		Ok bool     `json:"ok"`
	} `json:"judge"`
}

type stripped struct {
	Type    string   `json:"type"`
	Stem    string   `json:"stem"`
	Options []string `json:"options"`
	Answer  []string `json:"answer"`
	Explain string   `json:"explain"`
	Lang    string   `json:"lang"`
	Meaning string   `json:"meaning"`
	Emoji   string   `json:"emoji"`
}

func strip(qs []Question) []stripped {
	out := []stripped{}
	for _, x := range qs {
		out = append(out, stripped{x.Type, x.Stem, x.Options, x.Answer, x.Explain, x.Lang, x.Meaning, x.Emoji})
	}
	return out
}

func loadTrees(t *testing.T) map[int64]*Tree {
	raw, err := manifest.Data.ReadFile("data/seed.json")
	if err != nil {
		t.Fatal(err)
	}
	var seed struct {
		Course struct {
			Books   []Book   `json:"books"`
			Units   []Unit   `json:"units"`
			Lessons []Lesson `json:"lessons"`
			Points  []Point  `json:"points"`
		} `json:"course"`
	}
	if err := json.Unmarshal(raw, &seed); err != nil {
		t.Fatal(err)
	}
	trees := map[int64]*Tree{}
	unitBook := map[int64]int64{}
	for i := range seed.Course.Books {
		b := seed.Course.Books[i]
		trees[b.Id] = &Tree{Book: &b}
	}
	for _, u := range seed.Course.Units {
		trees[u.BookId].Units = append(trees[u.BookId].Units, u)
		unitBook[u.Id] = u.BookId
	}
	for _, l := range seed.Course.Lessons {
		tr := trees[unitBook[l.UnitId]]
		tr.Lessons = append(tr.Lessons, l)
	}
	for _, p := range seed.Course.Points {
		tr := trees[unitBook[p.UnitId]]
		tr.Points = append(tr.Points, p)
	}
	for _, tr := range trees {
		tr.Points = tr.Ordered()
	}
	return trees
}

func readFixture(t *testing.T) *fixture {
	raw, err := os.ReadFile("testdata/rules.json")
	if err != nil {
		t.Fatal(err)
	}
	var f fixture
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	return &f
}

func treeOfUnit(trees map[int64]*Tree, unitID int64) *Tree {
	for _, tr := range trees {
		if tr.Unit(unitID) != nil {
			return tr
		}
	}
	return nil
}

func TestPointQuestionsMatchFrontend(t *testing.T) {
	trees, f := loadTrees(t), readFixture(t)
	n := 0
	for _, want := range f.Points {
		for _, tr := range trees {
			for _, p := range tr.Points {
				if p.Id == want.Id {
					n++
					if got := strip(PointQuestions(p, tr.Book.Subject)); !reflect.DeepEqual(got, want.Questions) {
						t.Errorf("point %d %s:\n got %+v\nwant %+v", p.Id, p.Title, got, want.Questions)
					}
				}
			}
		}
	}
	if n != len(f.Points) || n == 0 {
		t.Fatalf("matched %d of %d points", n, len(f.Points))
	}
}

func TestLessonQuestionsMatchFrontend(t *testing.T) {
	trees, f := loadTrees(t), readFixture(t)
	for _, want := range f.Lessons {
		tr := treeOfUnit(trees, want.UnitId)
		s := tr.Scope(want.UnitId, want.LessonId)
		if s == nil {
			t.Fatalf("no scope %d/%d", want.UnitId, want.LessonId)
		}
		if got := strip(LessonQuestions(LessonInput{Scope: s})); !reflect.DeepEqual(got, want.Plain) {
			t.Errorf("lesson %d/%d plain:\n got %+v\nwant %+v", want.UnitId, want.LessonId, got, want.Plain)
		}
		if got := strip(LessonQuestions(LessonInput{Scope: s, Text: f.Text})); !reflect.DeepEqual(got, want.WithText) {
			t.Errorf("lesson %d/%d with text:\n got %+v\nwant %+v", want.UnitId, want.LessonId, got, want.WithText)
		}
	}
}

func TestGuideMatchesFrontend(t *testing.T) {
	trees, f := loadTrees(t), readFixture(t)
	for _, want := range f.Guides {
		tr := treeOfUnit(trees, want.UnitId)
		got, _ := json.Marshal(tr.Guide(tr.Scope(want.UnitId, want.LessonId)))
		var a, b any
		_ = json.Unmarshal(got, &a)
		_ = json.Unmarshal(want.Guide, &b)
		if !reflect.DeepEqual(a, b) {
			t.Errorf("guide %d/%d:\n got %s\nwant %s", want.UnitId, want.LessonId, got, want.Guide)
		}
	}
}

func TestJudgeMatchesFrontend(t *testing.T) {
	for _, c := range readFixture(t).Judge {
		if c.Q.Options == nil {
			c.Q.Options = []string{}
		}
		if got := Judge(c.Q, c.A); got != c.Ok {
			t.Errorf("Judge(%s %v, %q) = %v, want %v", c.Q.Type, c.Q.Answer, c.A, got, c.Ok)
		}
	}
}

func TestGrade(t *testing.T) {
	qs := []Question{{Id: 1, Type: "fill", Answer: []string{"6"}}, {Id: 2, Type: "fill", Answer: []string{"8"}}, {Id: 3, Type: "read"}, {Id: 4, Type: "fill", Answer: []string{"1"}}}
	score, correct, ok, _ := Grade(qs, []Answer{{QuestionId: 1, Answer: "6", Attempts: 1}, {QuestionId: 2, Answer: "8", Attempts: 2}, {QuestionId: 3, Correct: true, Score: 80}, {QuestionId: 4, Answer: "2"}})
	// (100 + 60 + 80 + 0) / 4 = 60
	if score != 60 || correct != 3 || ok[4] {
		t.Fatalf("score=%d correct=%d ok=%v", score, correct, ok)
	}
}
