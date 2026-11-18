// Package course 课本：教材数据的读取，以及从前端移植过来的规则——
// 知识点出题（mock/course.ts pointQuestions）、学习页（mock/lessonStudy.ts）、判分（utils/practice.ts）。
// 规则改了两边要一起改；rules_test.go 里的用例与前端行为对齐。
package course

import (
	"context"
	"sort"

	"github.com/gogf/gf/v2/frame/g"
)

type Book struct {
	Id        int64  `json:"id"`
	Edition   string `json:"edition"`
	Version   string `json:"version"`
	Subject   string `json:"subject"`
	Grade     int    `json:"grade"`
	Term      int    `json:"term"`
	Title     string `json:"title"`
	Cover     string `json:"cover"`
	EbookUrl  string `json:"ebook_url"`
	Status    int    `json:"status"`
	OwnerId   int64  `json:"owner_id"`
	Sort      int    `json:"sort"`
	CreatedOn int64  `json:"created_on"`
}

type Unit struct {
	Id     int64  `json:"id"`
	BookId int64  `json:"book_id"`
	No     string `json:"no"`
	Title  string `json:"title"`
	Goal   string `json:"goal"`
	Weeks  int    `json:"weeks"`
	Sort   int    `json:"sort"`
}

type Lesson struct {
	Id       int64  `json:"id"`
	UnitId   int64  `json:"unit_id"`
	Kind     string `json:"kind"`
	No       string `json:"no"`
	Title    string `json:"title"`
	Optional bool   `json:"optional"`
	Author   string `json:"author"`
	Content  string `json:"content"`
	Page     *int   `json:"page"`
	Sort     int    `json:"sort"`
}

type Point struct {
	Id       int64    `json:"id"`
	UnitId   int64    `json:"unit_id"`
	LessonId int64    `json:"lesson_id"`
	Kind     string   `json:"kind"`
	Title    string   `json:"title"`
	Detail   string   `json:"detail"`
	Items    []string `json:"items"`
	Minutes  int      `json:"minutes"`
	Level    int      `json:"level"`
	Sort     int      `json:"sort"`
}

// Question 练习题（与前端 api/practice.ts 的 Question 一致）
type Question struct {
	Id       int64    `json:"id"`
	TaskId   int64    `json:"task_id"`
	VideoId  int64    `json:"video_id,omitempty"`
	LessonId int64    `json:"lesson_id,omitempty"`
	Type     string   `json:"type"`
	Stem     string   `json:"stem"`
	Options  []string `json:"options"`
	Answer   []string `json:"answer"`
	Explain  string   `json:"explain"`
	Lang     string   `json:"lang"`
	Phonetic string   `json:"phonetic"`
	Meaning  string   `json:"meaning"`
	Example  string   `json:"example"`
	Emoji    string   `json:"emoji"`
	Sort     int      `json:"sort"`
}

// Tree 一本教材的全部内容
type Tree struct {
	Book    *Book
	Units   []Unit
	Lessons []Lesson
	Points  []Point
}

// Load 读一本教材的全部单元、课、知识点
func Load(ctx context.Context, bookID int64) (*Tree, error) {
	t := &Tree{}
	if err := g.Model("course_book").Ctx(ctx).Where("id", bookID).Scan(&t.Book); err != nil {
		return nil, err
	}
	if t.Book == nil {
		return nil, nil
	}
	if err := g.Model("course_unit").Ctx(ctx).Where("book_id", bookID).OrderAsc("sort").OrderAsc("id").Scan(&t.Units); err != nil {
		return nil, err
	}
	ids := t.UnitIDs()
	if len(ids) == 0 {
		return t, nil
	}
	if err := g.Model("course_lesson").Ctx(ctx).WhereIn("unit_id", ids).OrderAsc("sort").OrderAsc("id").Scan(&t.Lessons); err != nil {
		return nil, err
	}
	if err := g.Model("course_point").Ctx(ctx).WhereIn("unit_id", ids).Scan(&t.Points); err != nil {
		return nil, err
	}
	for i := range t.Points {
		if t.Points[i].Items == nil {
			t.Points[i].Items = []string{}
		}
	}
	t.Points = t.Ordered()
	return t, nil
}

func (t *Tree) UnitIDs() []int64 {
	out := make([]int64, 0, len(t.Units))
	for _, u := range t.Units {
		out = append(out, u.Id)
	}
	return out
}

func (t *Tree) Unit(id int64) *Unit {
	for i := range t.Units {
		if t.Units[i].Id == id {
			return &t.Units[i]
		}
	}
	return nil
}

func (t *Tree) Lesson(id int64) *Lesson {
	for i := range t.Lessons {
		if t.Lessons[i].Id == id {
			return &t.Lessons[i]
		}
	}
	return nil
}

// Ordered 知识点按 单元 → 课（单元级的在前）→ 知识点 排好（同前端 orderedPoints）
func (t *Tree) Ordered() []Point {
	unitIdx := map[int64]int{}
	for i, u := range t.Units {
		unitIdx[u.Id] = i
	}
	lessonSort := func(id int64) int {
		if id == 0 {
			return -1
		}
		if l := t.Lesson(id); l != nil {
			return l.Sort
		}
		return 0
	}
	out := append([]Point(nil), t.Points...)
	sort.SliceStable(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if unitIdx[a.UnitId] != unitIdx[b.UnitId] {
			return unitIdx[a.UnitId] < unitIdx[b.UnitId]
		}
		if la, lb := lessonSort(a.LessonId), lessonSort(b.LessonId); la != lb {
			return la < lb
		}
		if a.Sort != b.Sort {
			return a.Sort < b.Sort
		}
		return a.Id < b.Id
	})
	return out
}

// Scope 一课（或一个单元页）用到的知识点（同前端 lessonScope）
type Scope struct {
	Unit       *Unit
	Lesson     *Lesson
	Subject    string
	Points     []Point
	UnitPoints []Point // 同一单元里不属于某一课、也不在 Points 里的知识点
}

func (t *Tree) Scope(unitID, lessonID int64) *Scope {
	u := t.Unit(unitID)
	if u == nil {
		return nil
	}
	s := &Scope{Unit: u, Subject: t.Book.Subject}
	if lessonID > 0 {
		s.Lesson = t.Lesson(lessonID)
		if s.Lesson == nil || s.Lesson.UnitId != unitID {
			return nil
		}
	}
	var all []Point
	for _, p := range t.Points {
		if p.UnitId == unitID {
			all = append(all, p)
		}
	}
	sort.SliceStable(all, func(i, j int) bool { return all[i].Sort < all[j].Sort })
	hasLessons := false
	for _, l := range t.Lessons {
		if l.UnitId == unitID {
			hasLessons = true
		}
	}
	in := map[int64]bool{}
	for _, p := range all {
		if (s.Lesson != nil && p.LessonId == s.Lesson.Id) || (s.Lesson == nil && (!hasLessons || p.LessonId == 0)) {
			s.Points = append(s.Points, p)
			in[p.Id] = true
		}
	}
	for _, p := range all {
		if p.LessonId == 0 && !in[p.Id] {
			s.UnitPoints = append(s.UnitPoints, p)
		}
	}
	return s
}

// Where 知识点在哪一课 / 哪个单元（学习页的知识关联里显示）
func (t *Tree) Where(p Point) string {
	if p.LessonId > 0 {
		if l := t.Lesson(p.LessonId); l != nil {
			no := l.No
			if isDigits(no) {
				no = "第 " + no + " 课"
			}
			return joinNonEmpty(" ", no, l.Title)
		}
	}
	if u := t.Unit(p.UnitId); u != nil {
		return joinNonEmpty(" ", u.No, u.Title)
	}
	return ""
}
