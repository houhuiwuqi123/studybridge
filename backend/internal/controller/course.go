package controller

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
	"studybridge/internal/service/course"
)

// 课本（课程库）：教材内容、导入、家庭电子课本、进度与排课。规则同前端 src/mock/index.ts 的“课程库”一节

// ---------------------------------------------------------------- 可见 / 可改

type bookAccess struct {
	s      *account.Session
	fam    map[int64]bool // 家庭里家长的账号
	manage bool           // 有编辑平台教材的权限
}

func accessOf(r *ghttp.Request) (*bookAccess, error) {
	s := account.Current(r)
	if s == nil {
		return nil, resp.Expired("请先登录")
	}
	ids, err := account.FamilyUserIDs(r.Context(), s)
	if err != nil {
		return nil, err
	}
	a := &bookAccess{s: s, fam: map[int64]bool{}, manage: account.HasPerm(r.Context(), s, "course:manage:edit")}
	for _, id := range ids {
		a.fam[id] = true
	}
	return a, nil
}

// 平台教材所有人可见；家长导入的只有自己家（和管理员）可见
func (a *bookAccess) visible(b *course.Book) bool {
	return b.OwnerId == 0 || a.s.Super || a.fam[b.OwnerId]
}

// 有编辑权限的可以改所有教材；家长只能改自己家导入的
func (a *bookAccess) editable(b *course.Book) bool {
	return a.manage || (b.OwnerId > 0 && !a.s.IsChild() && a.fam[b.OwnerId])
}

func bookByID(ctx context.Context, id int64) (*course.Book, error) {
	var b *course.Book
	err := g.Model("course_book").Ctx(ctx).Where("id", id).Scan(&b)
	return b, err
}

func (a *bookAccess) visibleBook(ctx context.Context, id int64) (*course.Book, error) {
	b, err := bookByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if b == nil || !a.visible(b) {
		return nil, resp.Fail("教材不存在")
	}
	return b, nil
}

func (a *bookAccess) mustEdit(b *course.Book) error {
	if b == nil {
		return resp.Fail("教材不存在")
	}
	if !a.editable(b) {
		return resp.Fail("平台教材由管理员维护；自己家导入的教材才能修改")
	}
	return nil
}

// bookOfUnit 单元所属的教材
func bookOfUnit(ctx context.Context, unitID int64) (*course.Book, error) {
	bid, err := g.Model("course_unit").Ctx(ctx).Where("id", unitID).Value("book_id")
	if err != nil || bid.Int64() == 0 {
		return nil, err
	}
	return bookByID(ctx, bid.Int64())
}

// editableByRow 改单元 / 课 / 知识点前找到它所属的教材并检查（新增时用提交的父级 id）
func (a *bookAccess) editableByRow(ctx context.Context, table string, id, parentID int64) (*course.Book, error) {
	var b *course.Book
	var err error
	switch table {
	case "course_unit":
		if id > 0 {
			b, err = bookOfUnit(ctx, id)
		} else {
			b, err = bookByID(ctx, parentID)
		}
	default:
		unitID := parentID
		if id > 0 {
			v, e := g.Model(table).Ctx(ctx).Where("id", id).Value("unit_id")
			if e != nil {
				return nil, e
			}
			unitID = v.Int64()
		}
		b, err = bookOfUnit(ctx, unitID)
	}
	if err != nil {
		return nil, err
	}
	return b, a.mustEdit(b)
}

func hiddenSet(ctx context.Context, family int64) (map[int64]bool, error) {
	arr, err := g.Model("course_book_hidden").Ctx(ctx).Where("family_id", family).Array("book_id")
	m := map[int64]bool{}
	for _, v := range arr {
		m[v.Int64()] = true
	}
	return m, err
}

// bookItems 列表里的一项：教材 + 单元数、知识点数、能不能改
func bookItems(ctx context.Context, books []*course.Book, a *bookAccess) ([]g.Map, error) {
	out := []g.Map{}
	if len(books) == 0 {
		return out, nil
	}
	ids := make([]int64, 0, len(books))
	for _, b := range books {
		ids = append(ids, b.Id)
	}
	units, err := g.Model("course_unit").Ctx(ctx).WhereIn("book_id", ids).Fields("book_id, COUNT(*) n").Group("book_id").All()
	if err != nil {
		return nil, err
	}
	points, err := g.Model("course_point p").Ctx(ctx).InnerJoin("course_unit u", "u.id = p.unit_id").WhereIn("u.book_id", ids).Fields("u.book_id, COUNT(*) n").Group("u.book_id").All()
	if err != nil {
		return nil, err
	}
	count := func(res gdb.Result) map[int64]int {
		m := map[int64]int{}
		for _, row := range res {
			m[row["book_id"].Int64()] = row["n"].Int()
		}
		return m
	}
	uc, pc := count(units), count(points)
	for _, b := range books {
		m := g.Map{}
		raw, _ := json.Marshal(b)
		_ = json.Unmarshal(raw, &m)
		m["unit_count"], m["point_count"], m["editable"] = uc[b.Id], pc[b.Id], a != nil && a.editable(b)
		out = append(out, m)
	}
	return out, nil
}

func sortBooks(books []*course.Book) {
	sort.SliceStable(books, func(i, j int) bool {
		a, b := books[i], books[j]
		if a.Grade != b.Grade {
			return a.Grade < b.Grade
		}
		if a.Term != b.Term {
			return a.Term < b.Term
		}
		return a.Sort < b.Sort
	})
}

// ---------------------------------------------------------------- 教材内容

// CourseBookList GET course/book/list：hidden=1 只返回自己家移除的平台教材（用来恢复）
func CourseBookList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	m := g.Model("course_book").Ctx(ctx)
	if v := r.Get("subject").String(); v != "" {
		m = m.Where("subject", v)
	}
	if v := r.Get("grade").Int(); v > 0 {
		m = m.Where("grade", v)
	}
	if v := r.Get("term").Int(); v > 0 {
		m = m.Where("term", v)
	}
	var all []*course.Book
	if err := m.Scan(&all); err != nil {
		return nil, err
	}
	key, err := account.FamilyKey(ctx, a.s)
	if err != nil {
		return nil, err
	}
	hidden, err := hiddenSet(ctx, key)
	if err != nil {
		return nil, err
	}
	wantHidden := r.Get("hidden").Int() == 1
	var books []*course.Book
	for _, b := range all {
		if a.visible(b) && hidden[b.Id] == wantHidden {
			books = append(books, b)
		}
	}
	sortBooks(books)
	return bookItems(ctx, books, a)
}

// CourseBookDetail GET course/book/detail：教材 + 单元（含课和知识点）
func CourseBookDetail(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	b, err := a.visibleBook(ctx, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	t, err := course.Load(ctx, b.Id)
	if err != nil {
		return nil, err
	}
	units := []g.Map{}
	for _, u := range t.Units {
		lessons, points := []course.Lesson{}, []course.Point{}
		for _, l := range t.Lessons {
			if l.UnitId == u.Id {
				lessons = append(lessons, l)
			}
		}
		for _, p := range t.Points {
			if p.UnitId == u.Id {
				points = append(points, p)
			}
		}
		units = append(units, g.Map{"id": u.Id, "book_id": u.BookId, "no": u.No, "title": u.Title, "goal": u.Goal, "weeks": u.Weeks, "sort": u.Sort, "lessons": lessons, "points": points})
	}
	out := g.Map{}
	raw, _ := json.Marshal(b)
	_ = json.Unmarshal(raw, &out)
	out["units"], out["editable"] = units, a.editable(b)
	return out, nil
}

type importPoint struct {
	Kind    string   `json:"kind"`
	Title   string   `json:"title"`
	Detail  string   `json:"detail"`
	Items   []string `json:"items"`
	Minutes int      `json:"minutes"`
	Level   int      `json:"level"`
}
type importLesson struct {
	Kind     string        `json:"kind"`
	No       string        `json:"no"`
	Title    string        `json:"title"`
	Optional bool          `json:"optional"`
	Author   string        `json:"author"`
	Content  string        `json:"content"`
	Page     *int          `json:"page"`
	PdfPage  int           `json:"pdf_page"`
	Points   []importPoint `json:"points"`
}
type importUnit struct {
	No      string         `json:"no"`
	Title   string         `json:"title"`
	Goal    string         `json:"goal"`
	Weeks   int            `json:"weeks"`
	PdfPage int            `json:"pdf_page"`
	Lessons []importLesson `json:"lessons"`
	Points  []importPoint  `json:"points"`
}

var bookFields = []string{"edition", "version", "subject", "grade", "term", "title", "cover"}

// pickReq 取请求里的这些字段；obj 不为空时从这个对象参数里取（如 book: {...}）
func pickReq(r *ghttp.Request, obj string, fields []string) g.Map {
	src := r.GetMap()
	if obj != "" {
		src = r.Get(obj).Map()
	}
	m := g.Map{}
	for _, f := range fields {
		if v, ok := src[f]; ok && v != nil {
			m[f] = v
		}
	}
	return m
}

func jsonStr(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

// clearBook 清空一本教材的内容；已经排好的任务保留，但不再关联知识点
func clearBook(ctx context.Context, tx gdb.TX, bookID int64) error {
	unitIDs, err := tx.Model("course_unit").Ctx(ctx).Where("book_id", bookID).Array("id")
	if err != nil || len(unitIDs) == 0 {
		return err
	}
	pointIDs, err := tx.Model("course_point").Ctx(ctx).WhereIn("unit_id", unitIDs).Array("id")
	if err != nil {
		return err
	}
	if len(pointIDs) > 0 {
		if _, err := tx.Model("task").Ctx(ctx).WhereIn("point_id", pointIDs).Data(g.Map{"point_id": 0}).Update(); err != nil {
			return err
		}
	}
	for _, t := range []string{"course_point", "course_lesson"} {
		if _, err := tx.Model(t).Ctx(ctx).WhereIn("unit_id", unitIDs).Delete(); err != nil {
			return err
		}
	}
	_, err = tx.Model("course_unit").Ctx(ctx).Where("book_id", bookID).Delete()
	return err
}

// CourseBookImport POST course/book/import：前端已把 PDF 目录 / 表格解析成 单元 → 课 → 知识点；带 id 表示替换那本教材的内容
func CourseBookImport(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	// 教材只由平台导入（2026-12-08 定）：家长不能导入、不能替换，导入的都是平台教材（所有家庭共用，故事课也按平台教材对上）
	if !a.manage {
		return nil, resp.Fail("教材由平台统一导入，家长不能导入")
	}
	var units []importUnit
	var book g.Map
	id := r.Get("id").Int64()
	// 带电子课本一起导入（multipart：file + payload）：文件和教材内容一起成功或一起失败，
	// 不会出现“文件没传上去，教材内容却已经存了”的情况
	pdf := r.GetUploadFile("file")
	if pdf != nil {
		var in struct {
			Id    int64          `json:"id"`
			Book  map[string]any `json:"book"`
			Units []importUnit   `json:"units"`
		}
		if err := json.Unmarshal([]byte(r.Get("payload").String()), &in); err != nil {
			return nil, resp.Fail("导入的内容格式不对")
		}
		units, id, book = in.Units, in.Id, g.Map{}
		for _, f := range bookFields {
			if v, ok := in.Book[f]; ok && v != nil {
				book[f] = v
			}
		}
	} else {
		if err := r.Get("units").Scan(&units); err != nil {
			return nil, resp.Fail("导入的内容格式不对")
		}
		book = pickReq(r, "book", bookFields)
	}
	if g.NewVar(book["title"]).String() == "" || g.NewVar(book["subject"]).String() == "" {
		return nil, resp.Fail("请填写教材名称和学科")
	}
	var owner int64
	if id > 0 {
		b, err := bookByID(ctx, id)
		if err != nil {
			return nil, err
		}
		if err := a.mustEdit(b); err != nil {
			return nil, err
		}
		owner = b.OwnerId
	}
	// 电子课本先存到临时文件；教材内容写进数据库的同一个事务里再挪到正式位置，任何一步失败都整个撤回
	var tmp, fileName string
	var fam int64
	if pdf != nil {
		if owner == 0 {
			fam = platformFamily
		} else if _, fam, err = familyOfChild(r); err != nil {
			return nil, err
		}
		if err := checkPDF(pdf); err != nil {
			return nil, err
		}
		dir := filepath.Join(storageDir(), "bookfile", "tmp")
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, err
		}
		fileName = clipStr(pdf.Filename, 200)
		pdf.Filename = fmt.Sprintf("%d-%d.pdf", a.s.User.Id, time.Now().UnixNano())
		if _, err := pdf.Save(dir); err != nil {
			return nil, err
		}
		tmp = filepath.Join(dir, pdf.Filename)
		defer os.Remove(tmp) // 已经挪走时什么也不做
	}
	now := time.Now().Unix()
	marks := map[string]int{}
	lessons, points := 0, 0
	err = g.DB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		if id > 0 {
			book["modified_on"] = now
			if _, err := tx.Model("course_book").Ctx(ctx).Where("id", id).Data(book).Update(); err != nil {
				return err
			}
			if err := clearBook(ctx, tx, id); err != nil {
				return err
			}
		} else {
			n, err := tx.Model("course_book").Ctx(ctx).Count()
			if err != nil {
				return err
			}
			book["owner_id"], book["status"], book["sort"], book["created_on"] = owner, 1, n, now
			if id, err = tx.Model("course_book").Ctx(ctx).Data(book).InsertAndGetId(); err != nil {
				return err
			}
		}
		for ui, u := range units {
			weeks := u.Weeks
			if weeks <= 0 {
				weeks = 2
			}
			uid, err := tx.Model("course_unit").Ctx(ctx).Data(g.Map{"book_id": id, "no": u.No, "title": clipStr(u.Title, 64), "goal": clipStr(u.Goal, 500), "weeks": weeks, "sort": ui, "created_on": now}).InsertAndGetId()
			if err != nil {
				return err
			}
			if u.PdfPage > 0 {
				marks[fmt.Sprintf("u%d", uid)] = u.PdfPage
			}
			ps := 0
			addPoint := func(p importPoint, lessonID int64) error {
				if p.Minutes <= 0 {
					p.Minutes = 10
				}
				if p.Level <= 0 {
					p.Level = 1
				}
				if p.Items == nil {
					p.Items = []string{}
				}
				_, err := tx.Model("course_point").Ctx(ctx).Data(g.Map{"unit_id": uid, "lesson_id": lessonID, "kind": p.Kind, "title": clipStr(p.Title, 64), "detail": clipStr(p.Detail, 500), "items": jsonStr(p.Items), "minutes": p.Minutes, "level": p.Level, "sort": ps, "created_on": now}).Insert()
				ps++
				points++
				return err
			}
			for _, p := range u.Points {
				if err := addPoint(p, 0); err != nil {
					return err
				}
			}
			for li, l := range u.Lessons {
				kind := l.Kind
				if kind == "" {
					kind = "text"
				}
				lid, err := tx.Model("course_lesson").Ctx(ctx).Data(g.Map{"unit_id": uid, "kind": kind, "no": l.No, "title": clipStr(l.Title, 64), "optional": l.Optional, "author": clipStr(l.Author, 64), "content": l.Content, "page": l.Page, "sort": li, "created_on": now}).InsertAndGetId()
				if err != nil {
					return err
				}
				if l.PdfPage > 0 {
					marks[fmt.Sprintf("l%d", lid)] = l.PdfPage
				}
				lessons++
				for _, p := range l.Points {
					if err := addPoint(p, lid); err != nil {
						return err
					}
				}
			}
		}
		if tmp == "" {
			return nil
		}
		// 电子课本：记下来，再把临时文件挪到正式位置（挪失败就整个撤回）
		rel := filepath.ToSlash(filepath.Join("bookfile", fmt.Sprint(fam)))
		if err := os.MkdirAll(filepath.Join(storageDir(), rel), 0o755); err != nil {
			return err
		}
		name := fmt.Sprintf("%d.pdf", id)
		sha, err := sha256File(tmp)
		if err != nil {
			return err
		}
		st, err := os.Stat(tmp)
		if err != nil {
			return err
		}
		if _, err := tx.Model("course_book_file").Ctx(ctx).Data(g.Map{
			"family_id": fam, "book_id": id, "name": fileName, "size": st.Size(), "page_count": r.Get("page_count").Int(), "offset": 0,
			"marks": jsonStr(marks), "path": rel + "/" + name, "sha256": sha, "created_by": a.s.User.Id, "created_on": now, "modified_on": now,
		}).Save(); err != nil {
			return err
		}
		return os.Rename(tmp, filepath.Join(storageDir(), filepath.FromSlash(rel), name))
	})
	if err != nil {
		return nil, err
	}
	return g.Map{"id": id, "units": len(units), "lessons": lessons, "points": points, "marks": marks, "file": tmp != ""}, nil
}

// checkPDF 只收 PDF：看扩展名 / 类型，再看文件头
func checkPDF(up *ghttp.UploadFile) error {
	if !strings.EqualFold(filepath.Ext(up.Filename), ".pdf") && up.Header.Get("Content-Type") != "application/pdf" {
		return resp.Fail("只能上传 PDF 文件")
	}
	src, err := up.Open()
	if err != nil {
		return err
	}
	head := make([]byte, 5)
	_, _ = src.Read(head)
	_ = src.Close()
	if string(head) != "%PDF-" {
		return resp.Fail("这不是一个 PDF 文件")
	}
	return nil
}

// CourseBookSave POST course/book/save：改教材信息；新增只给有编辑权限的（家长用“导入教材”）
func CourseBookSave(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	data := pickReq(r, "", append(append([]string{}, bookFields...), "ebook_url", "status", "sort"))
	now := time.Now().Unix()
	if id := r.Get("id").Int64(); id > 0 {
		b, err := bookByID(ctx, id)
		if err != nil {
			return nil, err
		}
		if err := a.mustEdit(b); err != nil {
			return nil, err
		}
		data["modified_on"] = now
		_, err = g.Model("course_book").Ctx(ctx).Where("id", id).Data(data).Update()
		return g.Map{"id": id}, err
	}
	if !a.manage {
		return nil, resp.Fail("请用“导入教材”添加")
	}
	n, err := g.Model("course_book").Ctx(ctx).Count()
	if err != nil {
		return nil, err
	}
	data["sort"], data["created_on"] = n, now
	id, err := g.Model("course_book").Ctx(ctx).Data(data).InsertAndGetId()
	return g.Map{"id": id}, err
}

// CourseBookHide POST course/book/hide：从自己家移除 / 恢复平台教材，别的家庭不受影响
func CourseBookHide(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	if a.s.IsChild() {
		return nil, resp.Fail("请爸爸妈妈来操作")
	}
	b, err := a.visibleBook(ctx, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	key, err := account.FamilyKey(ctx, a.s)
	if err != nil {
		return nil, err
	}
	if r.Get("hidden").Bool() {
		_, err = g.Model("course_book_hidden").Ctx(ctx).Data(g.Map{"family_id": key, "book_id": b.Id, "created_on": time.Now().Unix()}).InsertIgnore()
	} else {
		_, err = g.Model("course_book_hidden").Ctx(ctx).Where("family_id", key).Where("book_id", b.Id).Delete()
	}
	return nil, err
}

// CourseBookRemove POST course/book/remove：整本删除（单元、课、知识点一起删，已排的任务保留）
func CourseBookRemove(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	id := r.Get("id").Int64()
	b, err := bookByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if err := a.mustEdit(b); err != nil {
		return nil, err
	}
	return nil, g.DB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		if err := clearBook(ctx, tx, id); err != nil {
			return err
		}
		if _, err := tx.Model("course_book_hidden").Ctx(ctx).Where("book_id", id).Delete(); err != nil {
			return err
		}
		_, err := tx.Model("course_book").Ctx(ctx).Where("id", id).Delete()
		return err
	})
}

// saveRow 新增或修改单元 / 课 / 知识点
func saveRow(r *ghttp.Request, table, parentKey string, fields []string, sortBase int, sortScope func(m *gdb.Model) *gdb.Model) (any, error) {
	ctx := r.Context()
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	id := r.Get("id").Int64()
	if _, err := a.editableByRow(ctx, table, id, r.Get(parentKey).Int64()); err != nil {
		return nil, err
	}
	data := pickReq(r, "", fields)
	if v, ok := data["items"]; ok {
		data["items"] = jsonStr(g.NewVar(v).Strings())
	}
	now := time.Now().Unix()
	if id > 0 {
		delete(data, parentKey) // 不允许挪到别的教材 / 单元
		data["modified_on"] = now
		_, err := g.Model(table).Ctx(ctx).Where("id", id).Data(data).Update()
		return g.Map{"id": id}, err
	}
	n, err := sortScope(g.Model(table).Ctx(ctx)).Count()
	if err != nil {
		return nil, err
	}
	data["sort"], data["created_on"] = n+sortBase, now
	id, err = g.Model(table).Ctx(ctx).Data(data).InsertAndGetId()
	return g.Map{"id": id}, err
}

func CourseUnitSave(r *ghttp.Request) (any, error) {
	return saveRow(r, "course_unit", "book_id", []string{"book_id", "no", "title", "goal", "weeks"}, 0, func(m *gdb.Model) *gdb.Model {
		return m.Where("book_id", r.Get("book_id").Int64())
	})
}

func CourseLessonSave(r *ghttp.Request) (any, error) {
	return saveRow(r, "course_lesson", "unit_id", []string{"unit_id", "kind", "no", "title", "optional", "author", "content", "page"}, 0, func(m *gdb.Model) *gdb.Model {
		return m.Where("unit_id", r.Get("unit_id").Int64())
	})
}

func CoursePointSave(r *ghttp.Request) (any, error) {
	return saveRow(r, "course_point", "unit_id", []string{"unit_id", "lesson_id", "kind", "title", "detail", "items", "minutes", "level"}, 100, func(m *gdb.Model) *gdb.Model {
		// 新加的知识点排在后面（同前端：+100）
		return m.Where("unit_id", r.Get("unit_id").Int64()).Where("lesson_id", r.Get("lesson_id").Int64())
	})
}

// removeRow 删除单元 / 课 / 知识点：有下级时要先删下级
func removeRow(r *ghttp.Request, table string, check func(ctx context.Context, id int64) error) (any, error) {
	ctx := r.Context()
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	id := r.Get("id").Int64()
	if _, err := a.editableByRow(ctx, table, id, 0); err != nil {
		return nil, err
	}
	if err := check(ctx, id); err != nil {
		return nil, err
	}
	_, err = g.Model(table).Ctx(ctx).Where("id", id).Delete()
	return nil, err
}

func CourseUnitRemove(r *ghttp.Request) (any, error) {
	return removeRow(r, "course_unit", func(ctx context.Context, id int64) error {
		l, err := g.Model("course_lesson").Ctx(ctx).Where("unit_id", id).Count()
		if err != nil {
			return err
		}
		p, err := g.Model("course_point").Ctx(ctx).Where("unit_id", id).Count()
		if err != nil {
			return err
		}
		if l+p > 0 {
			return resp.Fail("请先删除单元里的课和知识点")
		}
		return nil
	})
}

func CourseLessonRemove(r *ghttp.Request) (any, error) {
	return removeRow(r, "course_lesson", func(ctx context.Context, id int64) error {
		if n, err := g.Model("course_point").Ctx(ctx).Where("lesson_id", id).Count(); err != nil || n > 0 {
			if err != nil {
				return err
			}
			return resp.Fail("请先删除这一课的知识点")
		}
		return nil
	})
}

func CoursePointRemove(r *ghttp.Request) (any, error) {
	return removeRow(r, "course_point", func(ctx context.Context, id int64) error {
		// 已排课的任务保留，只是不再关联知识点
		_, err := g.Model("task").Ctx(ctx).Where("point_id", id).Data(g.Map{"point_id": 0}).Update()
		return err
	})
}

// CourseSort POST course/sort：同一父级下按 ids 顺序重排
func CourseSort(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	table := map[string]string{"unit": "course_unit", "lesson": "course_lesson", "point": "course_point"}[r.Get("type").String()]
	ids := r.Get("ids").Int64s()
	if table == "" || len(ids) == 0 {
		return nil, resp.Fail("参数不对")
	}
	for _, id := range ids {
		if _, err := a.editableByRow(ctx, table, id, 0); err != nil {
			return nil, err
		}
	}
	return nil, g.DB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		for i, id := range ids {
			if _, err := tx.Model(table).Ctx(ctx).Where("id", id).Data(g.Map{"sort": i}).Update(); err != nil {
				return err
			}
		}
		return nil
	})
}

// ---------------------------------------------------------------- 家庭电子课本（PDF）

type bookFileRow struct {
	Id        int64  `json:"id"`
	FamilyId  int64  `json:"-"`
	BookId    int64  `json:"book_id"`
	Name      string `json:"name"`
	Size      int64  `json:"size"`
	PageCount int    `json:"page_count"`
	Offset    int    `json:"offset"`
	Marks     string `json:"-"`
	Path      string `json:"-"`
	Sha256    string `json:"-"`
	CreatedBy int64  `json:"created_by"`
	CreatedOn int64  `json:"created_on"`
}

func (f *bookFileRow) out() g.Map {
	marks := map[string]int{}
	_ = json.Unmarshal([]byte(f.Marks), &marks)
	// api: 开头的地址由前端 utils/filestore.ts 带上登录令牌去取
	return g.Map{"id": f.Id, "book_id": f.BookId, "name": f.Name, "size": f.Size, "page_count": f.PageCount, "offset": f.Offset, "marks": marks,
		"url": fmt.Sprintf("api:course/book/file/raw?id=%d&v=%d", f.Id, f.CreatedOn), "created_by": f.CreatedBy, "created_on": f.CreatedOn,
		// 平台提供的电子课本（所有家庭共用）：家长不能删，只能上传自己的一份替换
		"platform": f.FamilyId == platformFamily}
}

// familyOfChild 当前账号能看的孩子 + 他所在的家庭
func familyOfChild(r *ghttp.Request) (*account.Child, int64, error) {
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, 0, err
	}
	fam, err := account.ChildFamilyKey(r.Context(), c.Id)
	if err != nil {
		return nil, 0, err
	}
	if fam == 0 {
		return nil, 0, resp.Fail("这个孩子还没有绑定家长账号")
	}
	return c, fam, nil
}

// familyForRead 只读电子课本用：孩子端的体验账号没有家长、没有家庭，看平台提供的电子课本（上传、设置、删除仍走 familyOfChild，只给家长）
func familyForRead(r *ghttp.Request) (int64, error) {
	if staffView(r) {
		return platformFamily, nil
	}
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return 0, err
	}
	if c.Guest == 1 {
		return platformFamily, nil
	}
	_, fam, err := familyOfChild(r)
	return fam, err
}

// staffView 管理员（不是家庭成员）不选孩子看「我的课本」：child_id 为 0 时按平台看（平台电子课本、讲一讲、作业题，没有学习记录）
func staffView(r *ghttp.Request) bool {
	s := account.Current(r)
	return s != nil && (s.Super || s.Member == nil) && r.Get("child_id").Int64() == 0
}

// platformFamily 平台电子课本的 family_id：管理员给平台教材上传的 PDF（以及部署时导入的课程库）放这里，所有家庭共用
const platformFamily = 0

// bookFileOf 这个家庭这一册的电子课本：自己家上传的优先，没有就用平台提供的
func bookFileOf(ctx context.Context, fam, bookID int64) (*bookFileRow, error) {
	var f *bookFileRow
	if err := g.Model("course_book_file").Ctx(ctx).Where("family_id", fam).Where("book_id", bookID).Scan(&f); err != nil || f != nil {
		return f, err
	}
	err := g.Model("course_book_file").Ctx(ctx).Where("family_id", platformFamily).Where("book_id", bookID).Scan(&f)
	return f, err
}

// removeBookFileRows 删掉这些记录；文件没有别的记录再用（家庭改过页码会复制一条指向同一个平台文件的记录）才删文件
func removeBookFileRows(ctx context.Context, m *gdb.Model, path string) error {
	if _, err := m.Delete(); err != nil {
		return err
	}
	if n, err := g.Model("course_book_file").Ctx(ctx).Where("path", path).Count(); err == nil && n == 0 {
		_ = os.Remove(filepath.Join(storageDir(), filepath.FromSlash(path)))
	}
	return nil
}

func storageDir() string {
	return g.Cfg().MustGet(context.Background(), "app.storagePath", "storage").String()
}

func parentOnly(r *ghttp.Request, msg string) error {
	if s := account.Current(r); s != nil && s.IsChild() {
		return resp.Fail(msg)
	}
	return nil
}

// sha256File 文件内容的指纹：同一份电子课本（哪怕不同家庭上传）只整理一次
func sha256File(path string) (string, error) {
	fh, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer fh.Close()
	h := sha256.New()
	if _, err := io.Copy(h, fh); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// fileSha 电子课本的指纹（以前上传的没有算过，第一次用到时补上）
func fileSha(ctx context.Context, f *bookFileRow) (string, error) {
	if f.Sha256 != "" {
		return f.Sha256, nil
	}
	sha, err := sha256File(filepath.Join(storageDir(), filepath.FromSlash(f.Path)))
	if err != nil {
		return "", resp.Fail("电子课本文件不在服务器上了，请重新上传")
	}
	_, _ = g.Model("course_book_file").Ctx(ctx).Where("id", f.Id).Data(g.Map{"sha256": sha}).Update()
	f.Sha256 = sha
	return sha, nil
}

// CourseBookFile GET course/book/file
func CourseBookFile(r *ghttp.Request) (any, error) {
	fam, err := familyForRead(r)
	if err != nil {
		return nil, err
	}
	f, err := bookFileOf(r.Context(), fam, r.Get("book_id").Int64())
	if err != nil || f == nil {
		return nil, err
	}
	return f.out(), nil
}

// CourseBookFileUpload POST course/book/file/upload（multipart）：同一家庭同一册只留一份，重新上传会覆盖
func CourseBookFileUpload(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := parentOnly(r, "电子课本请爸爸妈妈上传"); err != nil {
		return nil, err
	}
	_, fam, err := familyOfChild(r)
	if err != nil {
		return nil, err
	}
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	b, err := a.visibleBook(ctx, r.Get("book_id").Int64())
	if err != nil {
		return nil, err
	}
	// 管理员给平台教材上传：作为平台电子课本，所有家庭都能用
	if a.s.Super && b.OwnerId == 0 {
		fam = platformFamily
	}
	up := r.GetUploadFile("file")
	if up == nil {
		return nil, resp.Fail("请选择 PDF 文件")
	}
	if err := checkPDF(up); err != nil {
		return nil, err
	}
	rel := filepath.ToSlash(filepath.Join("bookfile", fmt.Sprint(fam)))
	dir := filepath.Join(storageDir(), rel)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	origName := up.Filename
	up.Filename = fmt.Sprintf("%d.pdf", b.Id)
	if _, err := up.Save(dir); err != nil {
		return nil, err
	}
	sha, err := sha256File(filepath.Join(dir, up.Filename))
	if err != nil {
		return nil, err
	}
	now := time.Now().Unix()
	_, err = g.Model("course_book_file").Ctx(ctx).Data(g.Map{
		"family_id": fam, "book_id": b.Id, "name": clipStr(origName, 200), "size": up.Size,
		"page_count": r.Get("page_count").Int(), "offset": 0, "marks": "{}", "path": rel + "/" + up.Filename, "sha256": sha,
		"created_by": a.s.User.Id, "created_on": now, "modified_on": now,
	}).Save()
	if err != nil {
		return nil, err
	}
	f, err := bookFileOf(ctx, fam, b.Id)
	if err != nil || f == nil {
		return nil, err
	}
	return f.out(), nil
}

// CourseBookFileRaw GET course/book/file/raw?id=：下载电子课本（只给这个家庭和管理员）
func CourseBookFileRaw(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	s := account.Current(r)
	var f *bookFileRow
	if err := g.Model("course_book_file").Ctx(ctx).Where("id", r.Get("id").Int64()).Scan(&f); err != nil {
		return nil, err
	}
	if f == nil {
		return nil, resp.Fail("文件不存在")
	}
	if !s.Super && f.FamilyId != platformFamily {
		key, err := account.FamilyKey(ctx, s)
		if err != nil {
			return nil, err
		}
		if key != f.FamilyId {
			return nil, resp.Fail("文件不存在")
		}
	}
	path := filepath.Join(storageDir(), filepath.FromSlash(f.Path))
	if _, err := os.Stat(path); err != nil {
		return nil, resp.Fail("文件不在服务器上了，请重新上传")
	}
	r.Response.Header().Set("Content-Type", "application/pdf")
	r.Response.Header().Set("Cache-Control", "private, max-age=86400")
	r.Response.ServeFile(path)
	return nil, nil
}

// CourseBookFileSetting POST course/book/file/setting：页码对齐、标记起始页
func CourseBookFileSetting(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := parentOnly(r, "请爸爸妈妈来设置"); err != nil {
		return nil, err
	}
	_, fam, err := familyOfChild(r)
	if err != nil {
		return nil, err
	}
	f, err := bookFileOf(ctx, fam, r.Get("book_id").Int64())
	if err != nil {
		return nil, err
	}
	if f == nil {
		return nil, resp.Fail("还没有上传电子课本")
	}
	marks := map[string]int{}
	_ = json.Unmarshal([]byte(f.Marks), &marks)
	if v := r.Get("offset"); !v.IsNil() {
		f.Offset = v.Int()
	}
	for k, v := range r.Get("marks").Map() {
		marks[k] = g.NewVar(v).Int()
	}
	if k := r.Get("key").String(); k != "" {
		if p := r.Get("page").Int(); p > 0 {
			marks[k] = p
		} else {
			delete(marks, k)
		}
	}
	f.Marks = jsonStr(marks)
	now := time.Now().Unix()
	// 家长改平台电子课本的页码：给自己家复制一条（指向同一个文件），不影响别的家庭
	if f.FamilyId == platformFamily && fam != platformFamily && !account.Current(r).Super {
		if _, err := g.Model("course_book_file").Ctx(ctx).Data(g.Map{
			"family_id": fam, "book_id": f.BookId, "name": f.Name, "size": f.Size, "page_count": f.PageCount, "offset": f.Offset, "marks": f.Marks,
			"path": f.Path, "sha256": f.Sha256, "created_by": account.Current(r).User.Id, "created_on": now, "modified_on": now,
		}).Insert(); err != nil {
			return nil, err
		}
		nf, err := bookFileOf(ctx, fam, f.BookId)
		if err != nil || nf == nil {
			return nil, err
		}
		return nf.out(), nil
	}
	if _, err := g.Model("course_book_file").Ctx(ctx).Where("id", f.Id).Data(g.Map{"offset": f.Offset, "marks": f.Marks, "modified_on": now}).Update(); err != nil {
		return nil, err
	}
	return f.out(), nil
}

// CourseBookFileRemove POST course/book/file/remove
func CourseBookFileRemove(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := parentOnly(r, "请爸爸妈妈来操作"); err != nil {
		return nil, err
	}
	_, fam, err := familyOfChild(r)
	if err != nil {
		return nil, err
	}
	f, err := bookFileOf(ctx, fam, r.Get("book_id").Int64())
	if err != nil || f == nil {
		return nil, err
	}
	if f.FamilyId == platformFamily {
		if !account.Current(r).Super {
			return nil, resp.Fail("这是平台提供的电子课本，不能删除；可以上传自己的一份替换它")
		}
		// 管理员删平台电子课本：连同各家庭改页码时复制的记录一起删
		return nil, removeBookFileRows(ctx, g.Model("course_book_file").Ctx(ctx).Where("path", f.Path), f.Path)
	}
	return nil, removeBookFileRows(ctx, g.Model("course_book_file").Ctx(ctx).Where("id", f.Id), f.Path)
}

// ---------------------------------------------------------------- 进度

type pointProg struct {
	PointId  int64  `json:"point_id"`
	Status   int    `json:"status"`
	TaskId   int64  `json:"task_id"`
	PlanDate string `json:"plan_date"`
	Score    *int   `json:"score"`
}

// progressOfPoints 知识点进度由关联任务推出：最近一个没被跳过的任务，已完成 = 已学，未完成 = 已排课
func progressOfPoints(ctx context.Context, childID int64, ids []int64) (map[int64]*pointProg, error) {
	out := map[int64]*pointProg{}
	for _, id := range ids {
		out[id] = &pointProg{PointId: id}
	}
	if len(ids) == 0 {
		return out, nil
	}
	var tasks []struct {
		Id       int64
		PointId  int64
		Status   int
		PlanDate string
	}
	if err := g.Model("task").Ctx(ctx).Fields("id, point_id, status, plan_date").Where("child_id", childID).WhereIn("point_id", ids).WhereNot("status", 3).Scan(&tasks); err != nil {
		return nil, err
	}
	best := map[int64]int{}
	for i, t := range tasks {
		j, ok := best[t.PointId]
		if !ok || t.Status > tasks[j].Status || (t.Status == tasks[j].Status && t.PlanDate > tasks[j].PlanDate) {
			best[t.PointId] = i
		}
	}
	var taskIDs []int64
	for pid, i := range best {
		t := tasks[i]
		p := out[pid]
		p.TaskId, p.PlanDate, p.Status = t.Id, t.PlanDate, 1
		if t.Status == 2 {
			p.Status = 2
		}
		taskIDs = append(taskIDs, t.Id)
	}
	if len(taskIDs) > 0 {
		rows, err := g.Model("checkin").Ctx(ctx).Fields("task_id, score").WhereIn("task_id", taskIDs).WhereNotNull("score").OrderAsc("id").All()
		if err != nil {
			return nil, err
		}
		score := map[int64]int{}
		for _, row := range rows {
			score[row["task_id"].Int64()] = row["score"].Int()
		}
		for _, p := range out {
			if v, ok := score[p.TaskId]; ok && p.TaskId > 0 {
				p.Score = &v
			}
		}
	}
	return out, nil
}

func pointIDs(ps []course.Point) []int64 {
	out := make([]int64, 0, len(ps))
	for _, p := range ps {
		out = append(out, p.Id)
	}
	return out
}

// CourseProgress GET course/progress：孩子在某本教材上每个知识点的进度（按课本顺序）
func CourseProgress(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	t, err := course.Load(ctx, r.Get("book_id").Int64())
	if err != nil {
		return nil, err
	}
	out := []*pointProg{}
	if t == nil {
		return out, nil
	}
	prog, err := progressOfPoints(ctx, c.Id, pointIDs(t.Points))
	if err != nil {
		return nil, err
	}
	for _, p := range t.Points {
		out = append(out, prog[p.Id])
	}
	return out, nil
}

// childBookList 孩子能看到的课本：同年级的平台教材 + 自己家导入的（不限年级），上架、没被家里移除
func childBookList(ctx context.Context, c *account.Child) ([]*course.Book, error) {
	parents, err := account.ChildParentUserIDs(ctx, c.Id)
	if err != nil {
		return nil, err
	}
	fam, err := account.ChildFamilyKey(ctx, c.Id)
	if err != nil {
		return nil, err
	}
	hidden, err := hiddenSet(ctx, fam)
	if err != nil {
		return nil, err
	}
	m := g.Model("course_book").Ctx(ctx).Where("status", 1)
	if len(parents) > 0 {
		m = m.Where(m.Builder().Where("owner_id", 0).Where("grade", c.Grade).WhereOrIn("owner_id", parents))
	} else {
		m = m.Where("owner_id", 0).Where("grade", c.Grade)
	}
	var all []*course.Book
	if err := m.Scan(&all); err != nil {
		return nil, err
	}
	var out []*course.Book
	for _, b := range all {
		if !hidden[b.Id] {
			out = append(out, b)
		}
	}
	sortBooks(out)
	return out, nil
}

// CourseChildBooks GET course/child/books：孩子的课本与每本的完成数
func CourseChildBooks(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	books, err := childBookList(ctx, c)
	if err != nil {
		return nil, err
	}
	items, err := bookItems(ctx, books, nil)
	if err != nil {
		return nil, err
	}
	for i, b := range books {
		t, err := course.Load(ctx, b.Id)
		if err != nil {
			return nil, err
		}
		prog, err := progressOfPoints(ctx, c.Id, pointIDs(t.Points))
		if err != nil {
			return nil, err
		}
		done, planned := 0, 0
		for _, p := range prog {
			switch p.Status {
			case 2:
				done++
			case 1:
				planned++
			}
		}
		items[i]["done"], items[i]["planned"] = done, planned
	}
	return items, nil
}

// ---------------------------------------------------------------- 自动排课

const dateFmt = "2006-01-02"

func today() string { return time.Now().Format(dateFmt) }

func addDays(day string, n int) string {
	t, err := time.ParseInLocation(dateFmt, day, time.Local)
	if err != nil {
		return day
	}
	return t.AddDate(0, 0, n).Format(dateFmt)
}

// weekStartOf 所在周的周一
func weekStartOf(day string) string {
	t, err := time.ParseInLocation(dateFmt, day, time.Local)
	if err != nil {
		return day
	}
	wd := int(t.Weekday())
	if wd == 0 {
		wd = 7
	}
	return t.AddDate(0, 0, 1-wd).Format(dateFmt)
}

type planItem struct {
	PointId       int64  `json:"point_id"`
	BookId        int64  `json:"book_id"`
	Subject       string `json:"subject"`
	PlanDate      string `json:"plan_date"`
	Title         string `json:"title"`
	Content       string `json:"content"`
	Minutes       int    `json:"minutes"`
	Weight        int    `json:"weight"`
	UnitTitle     string `json:"unit_title"`
	LessonTitle   string `json:"lesson_title"`
	QuestionCount int    `json:"question_count"`
}

func weightOf(level int) int {
	switch level {
	case 2:
		return 4
	case 3:
		return 2
	}
	return 3
}

// CoursePlanPreview POST course/plan/preview：按顺序取每科还没学 / 没排的知识点，分到选中的日子里（只排今天及以后）
func CoursePlanPreview(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	daySet := map[int]bool{}
	var days []int
	for _, d := range r.Get("weekdays").Ints() {
		if d >= 1 && d <= 7 && !daySet[d] {
			daySet[d] = true
			days = append(days, d)
		}
	}
	sort.Ints(days)
	if len(days) == 0 {
		return nil, resp.Fail("请至少选择一天")
	}
	weeks := min(max(1, r.Get("weeks").Int()), 8)
	start := weekStartOf(r.Get("week_start").String())
	var future []string
	for w := 0; w < weeks; w++ {
		for _, d := range days {
			if day := addDays(start, w*7+d-1); day >= today() {
				future = append(future, day)
			}
		}
	}
	var subjects []struct {
		BookId int64 `json:"book_id"`
		PerDay int   `json:"per_day"`
	}
	if err := r.Get("subjects").Scan(&subjects); err != nil {
		return nil, resp.Fail("参数不对")
	}
	startUnits := r.Get("start_unit_ids").Map()
	visible := map[int64]bool{}
	books, err := childBookList(ctx, c)
	if err != nil {
		return nil, err
	}
	for _, b := range books {
		visible[b.Id] = true
	}
	items := []planItem{}
	left := map[int64]int{}
	for _, s := range subjects {
		if s.PerDay <= 0 || !visible[s.BookId] {
			continue
		}
		t, err := course.Load(ctx, s.BookId)
		if err != nil {
			return nil, err
		}
		prog, err := progressOfPoints(ctx, c.Id, pointIDs(t.Points))
		if err != nil {
			return nil, err
		}
		from := -1
		if su := g.NewVar(startUnits[fmt.Sprint(s.BookId)]).Int64(); su > 0 {
			for i, u := range t.Units {
				if u.Id == su {
					from = i
				}
			}
		}
		unitIdx := map[int64]int{}
		for i, u := range t.Units {
			unitIdx[u.Id] = i
		}
		var queue []course.Point
		for _, p := range t.Points {
			if prog[p.Id].Status == 0 && (from < 0 || unitIdx[p.UnitId] >= from) {
				queue = append(queue, p)
			}
		}
		for _, day := range future {
			for k := 0; k < s.PerDay && len(queue) > 0; k++ {
				p := queue[0]
				queue = queue[1:]
				u := t.Unit(p.UnitId)
				it := planItem{PointId: p.Id, BookId: t.Book.Id, Subject: t.Book.Subject, PlanDate: day, Title: p.Title, Content: p.Detail, Minutes: p.Minutes,
					Weight: weightOf(p.Level), QuestionCount: len(course.PointQuestions(p, t.Book.Subject))}
				if u != nil {
					it.UnitTitle = joinWords(u.No, u.Title)
				}
				if l := t.Lesson(p.LessonId); l != nil {
					it.Content += "（" + l.Title + "）"
					it.LessonTitle = joinWords(l.No, l.Title)
				}
				items = append(items, it)
			}
		}
		left[t.Book.Id] = len(queue)
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].PlanDate < items[j].PlanDate })
	return g.Map{"items": items, "left": left}, nil
}

func joinWords(parts ...string) string {
	var out []string
	for _, p := range parts {
		if p != "" {
			out = append(out, p)
		}
	}
	return strings.Join(out, " ")
}

// insertQuestions 存一组题，返回带 id 的题
func insertQuestions(ctx context.Context, tx gdb.TX, qs []course.Question, taskID, lessonKey int64) ([]course.Question, error) {
	now := time.Now().Unix()
	m := func() *gdb.Model {
		if tx != nil {
			return tx.Model("question").Ctx(ctx)
		}
		return g.Model("question").Ctx(ctx)
	}
	for i := range qs {
		x := &qs[i]
		x.TaskId, x.LessonId, x.Sort = taskID, lessonKey, i
		id, err := m().Data(g.Map{"task_id": taskID, "lesson_id": lessonKey, "type": x.Type, "stem": x.Stem, "options": jsonStr(x.Options), "answer": jsonStr(x.Answer),
			"explain": x.Explain, "lang": x.Lang, "phonetic": x.Phonetic, "meaning": x.Meaning, "example": x.Example, "emoji": x.Emoji, "sort": i, "created_on": now}).InsertAndGetId()
		if err != nil {
			return nil, err
		}
		x.Id = id
	}
	return qs, nil
}

// CoursePlanApply POST course/plan/apply：生成主线任务（source=course，带 point_id）和练习题；已排过的知识点跳过
func CoursePlanApply(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	var items []planItem
	if err := r.Get("items").Scan(&items); err != nil {
		return nil, resp.Fail("参数不对")
	}
	trees := map[int64]*course.Tree{}
	added, questions := 0, 0
	err = g.DB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		for _, it := range items {
			if _, err := time.Parse(dateFmt, it.PlanDate); err != nil {
				continue
			}
			t := trees[it.BookId]
			if t == nil {
				var err error
				if t, err = course.Load(ctx, it.BookId); err != nil {
					return err
				}
				if t == nil {
					continue
				}
				trees[it.BookId] = t
			}
			var pt *course.Point
			for i := range t.Points {
				if t.Points[i].Id == it.PointId {
					pt = &t.Points[i]
				}
			}
			if pt == nil {
				continue
			}
			if n, err := tx.Model("task").Ctx(ctx).Where("child_id", c.Id).Where("point_id", pt.Id).WhereNot("status", 3).Count(); err != nil {
				return err
			} else if n > 0 {
				continue
			}
			sortN, err := tx.Model("task").Ctx(ctx).Where("child_id", c.Id).Where("plan_date", it.PlanDate).Count()
			if err != nil {
				return err
			}
			now := time.Now().Unix()
			taskID, err := tx.Model("task").Ctx(ctx).Data(g.Map{
				"child_id": c.Id, "track": "main", "subject": t.Book.Subject, "title": clipStr(it.Title, 100), "content": clipStr(it.Content, 1000),
				"minutes": max(1, it.Minutes), "weight": max(1, min(5, it.Weight)), "points": 5, "week_start": weekStartOf(it.PlanDate), "plan_date": it.PlanDate,
				"source": "course", "point_id": pt.Id, "status": 0, "sort": sortN, "created_on": now,
			}).InsertAndGetId()
			if err != nil {
				return err
			}
			qs, err := insertQuestions(ctx, tx, course.PointQuestions(*pt, t.Book.Subject), taskID, 0)
			if err != nil {
				return err
			}
			questions += len(qs)
			added++
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return g.Map{"added": added, "questions": questions}, nil
}
