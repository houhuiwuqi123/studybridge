package cmd

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"

	"studybridge/internal/library/store"
)

// 课程库快照：把本机现在的平台课程库原样搬到服务器
//
//	studybridge course export <目录>   本机：导出平台教材（单元 / 课 / 知识点）、电子课本 PDF、已经整理好的学习页
//	studybridge course import <目录>   服务器：导入，替换服务器上的平台课程库（家庭自己导入的教材不动）
//
// 目录里：course.json（数据）、files/<教材 id>.pdf（电子课本）、VERSION（内容指纹）
// 导入后在 storage 目录写 .course-version，deploy.sh 用它判断这个版本导入过没有
// 电子课本导入后是“平台电子课本”（family_id = 0），所有家庭共用；家庭自己上传的会优先用自己的

const (
	courseSnapshotFormat = 1
	courseVersionFile    = ".course-version"
	platformFamilyID     = 0
)

type courseSnapshot struct {
	Format   int     `json:"format"`
	Exported int64   `json:"exported"`
	Books    []g.Map `json:"books"`
	Units    []g.Map `json:"units"`
	Lessons  []g.Map `json:"lessons"`
	Points   []g.Map `json:"points"`
	// 电子课本：course_book_file 的字段（不含 family_id / path），对应 files/<book_id>.pdf
	Files []g.Map `json:"files"`
	Docs  []g.Map `json:"docs"`
	Pages []g.Map `json:"pages"`
}

// CourseCLI studybridge course export|import <目录>
func CourseCLI(ctx context.Context, args []string) error {
	if len(args) != 2 || (args[0] != "export" && args[0] != "import") {
		return errors.New("用法：studybridge course export <目录> | studybridge course import <目录>")
	}
	if err := migrate(ctx); err != nil {
		return err
	}
	if args[0] == "export" {
		return exportCourse(ctx, args[1])
	}
	return importCourse(ctx, args[1])
}

func storagePath(ctx context.Context) string {
	return g.Cfg().MustGet(ctx, "app.storagePath", "storage").String()
}

func ids(rows []g.Map) []any {
	out := make([]any, 0, len(rows))
	for _, r := range rows {
		out = append(out, r["id"])
	}
	return out
}

func listOf(ctx context.Context, m *gdb.Model) ([]g.Map, error) {
	res, err := m.Ctx(ctx).OrderAsc("id").All()
	if err != nil {
		return nil, err
	}
	return res.List(), nil
}

// copyFile 复制并顺便算 SHA-256
func copyFile(src, dst string) (string, int64, error) {
	in, err := os.Open(src)
	if err != nil {
		return "", 0, err
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		return "", 0, err
	}
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(out, h), in)
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		_ = os.Remove(dst)
		return "", 0, err
	}
	return hex.EncodeToString(h.Sum(nil)), n, nil
}

// ---------------------------------------------------------------- 导出

func exportCourse(ctx context.Context, dir string) error {
	books, err := listOf(ctx, g.Model("course_book").Where("owner_id", 0))
	if err != nil {
		return err
	}
	if len(books) == 0 {
		return errors.New("本机没有平台教材，没什么可导出的")
	}
	snap := courseSnapshot{Format: courseSnapshotFormat, Exported: time.Now().Unix(), Books: books, Units: []g.Map{}, Lessons: []g.Map{}, Points: []g.Map{}, Files: []g.Map{}, Docs: []g.Map{}, Pages: []g.Map{}}
	if snap.Units, err = listOf(ctx, g.Model("course_unit").WhereIn("book_id", ids(books))); err != nil {
		return err
	}
	if len(snap.Units) > 0 {
		if snap.Lessons, err = listOf(ctx, g.Model("course_lesson").WhereIn("unit_id", ids(snap.Units))); err != nil {
			return err
		}
		if snap.Points, err = listOf(ctx, g.Model("course_point").WhereIn("unit_id", ids(snap.Units))); err != nil {
			return err
		}
	}
	// 只清掉自己生成的东西，不动目录里别的文件
	files := filepath.Join(dir, "files")
	_ = os.RemoveAll(files)
	if err := os.MkdirAll(files, 0o755); err != nil {
		return err
	}
	// 电子课本：每册一份。平台的优先；没有就用最近改过的那个家庭的（本机通常是自己家上传的）
	shas := []any{}
	var total int64
	for _, b := range books {
		var f g.Map
		for _, fam := range []bool{true, false} {
			m := g.Model("course_book_file").Ctx(ctx).Where("book_id", b["id"])
			if fam {
				m = m.Where("family_id", platformFamilyID)
			} else {
				m = m.OrderDesc("modified_on")
			}
			rec, err := m.One()
			if err != nil {
				return err
			}
			if !rec.IsEmpty() {
				f = rec.Map()
				break
			}
		}
		if f == nil {
			continue
		}
		src := filepath.Join(storagePath(ctx), filepath.FromSlash(g.NewVar(f["path"]).String()))
		sha, n, err := copyFile(src, filepath.Join(files, fmt.Sprintf("%v.pdf", b["id"])))
		if err != nil {
			g.Log().Warningf(ctx, "《%v》的电子课本读不到，跳过：%v", b["title"], err)
			continue
		}
		total += n
		snap.Files = append(snap.Files, g.Map{"book_id": b["id"], "name": f["name"], "size": n, "page_count": f["page_count"], "offset": f["offset"], "marks": f["marks"], "sha256": sha})
		shas = append(shas, sha)
	}
	// 已经整理好的学习页（按文件内容记，换台服务器不用再整理一遍）
	if len(shas) > 0 {
		docs, err := g.Model("course_doc").Ctx(ctx).WhereIn("sha256", shas).All()
		if err != nil {
			return err
		}
		snap.Docs = docs.List()
		pages, err := g.Model("course_doc_page").Ctx(ctx).WhereIn("sha256", shas).OrderAsc("sha256").OrderAsc("page").All()
		if err != nil {
			return err
		}
		snap.Pages = pages.List()
	}
	raw, err := json.Marshal(snap)
	if err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "course.json"), raw, 0o644); err != nil {
		return err
	}
	// 版本：只看内容（数据 + 每个 PDF 的指纹），不含导出时间——内容没变，重新导出版本也不变
	exported := snap.Exported
	snap.Exported = 0
	same, err := json.Marshal(snap)
	snap.Exported = exported
	if err != nil {
		return err
	}
	h := sha256.New()
	h.Write(same)
	ver := hex.EncodeToString(h.Sum(nil))[:16]
	if err := os.WriteFile(filepath.Join(dir, "VERSION"), []byte(ver+"\n"), 0o644); err != nil {
		return err
	}
	fmt.Printf("已导出课程库到 %s：教材 %d 册、单元 %d、课 %d、知识点 %d、电子课本 %d 本（%.0f MB）、整理好的页 %d，版本 %s\n",
		dir, len(books), len(snap.Units), len(snap.Lessons), len(snap.Points), len(snap.Files), float64(total)/1048576, len(snap.Pages), ver)
	return nil
}

// ---------------------------------------------------------------- 导入

func importCourse(ctx context.Context, dir string) error {
	raw, err := os.ReadFile(filepath.Join(dir, "course.json"))
	if err != nil {
		return fmt.Errorf("读不到课程库数据 %s：%w", filepath.Join(dir, "course.json"), err)
	}
	var snap courseSnapshot
	dec := json.NewDecoder(strings.NewReader(string(raw)))
	dec.UseNumber() // 编号、时间按原样的整数写回去，不变成浮点数
	if err := dec.Decode(&snap); err != nil {
		return fmt.Errorf("课程库数据格式不对：%w", err)
	}
	if snap.Format != courseSnapshotFormat || len(snap.Books) == 0 {
		return errors.New("课程库数据是空的或版本不认识，请在本机重新导出")
	}
	verRaw, _ := os.ReadFile(filepath.Join(dir, "VERSION"))
	ver := strings.TrimSpace(string(verRaw))
	for _, f := range snap.Files {
		if _, err := os.Stat(filepath.Join(dir, "files", fmt.Sprintf("%v.pdf", f["book_id"]))); err != nil {
			return fmt.Errorf("缺少电子课本文件 files/%v.pdf（导出后要把整个目录一起上传）", f["book_id"])
		}
	}

	// 服务器上现有的平台课程库
	oldBooks, err := listOf(ctx, g.Model("course_book").Where("owner_id", 0))
	if err != nil {
		return err
	}
	oldUnits := []g.Map{}
	if len(oldBooks) > 0 {
		if oldUnits, err = listOf(ctx, g.Model("course_unit").WhereIn("book_id", ids(oldBooks))); err != nil {
			return err
		}
	}
	// 编号要原样保留（电子课本的跳页标记、学习页都按编号对应）：和家庭自己导入的教材撞号就不导，免得覆盖别人的数据
	// own / keep：属于服务器现有平台课程库的（马上要被替换掉的）不算冲突
	clash := func(table string, rows []g.Map, own string, keep []g.Map) error {
		if len(rows) == 0 {
			return nil
		}
		m := g.Model(table).Ctx(ctx).WhereIn("id", ids(rows))
		if table == "course_book" {
			m = m.Where("owner_id >", 0)
		} else if len(keep) > 0 {
			m = m.WhereNotIn(own, ids(keep))
		}
		n, err := m.Count()
		if err != nil {
			return err
		}
		if n > 0 {
			return fmt.Errorf("服务器上家庭自己导入的教材和课程库编号冲突（%s 有 %d 条），没有导入；请联系开发处理", table, n)
		}
		return nil
	}
	if err := clash("course_book", snap.Books, "", nil); err != nil {
		return err
	}
	if err := clash("course_unit", snap.Units, "book_id", oldBooks); err != nil {
		return err
	}
	if err := clash("course_lesson", snap.Lessons, "unit_id", oldUnits); err != nil {
		return err
	}
	if err := clash("course_point", snap.Points, "unit_id", oldUnits); err != nil {
		return err
	}

	storage := storagePath(ctx)
	pdfDir := filepath.Join(storage, "bookfile", fmt.Sprint(platformFamilyID))
	if err := os.MkdirAll(pdfDir, 0o755); err != nil {
		return err
	}
	// 平台电子课本旧的路径（导入后没再用到的删掉）
	oldPaths, err := g.Model("course_book_file").Ctx(ctx).Where("family_id", platformFamilyID).Array("path")
	if err != nil {
		return err
	}
	now := time.Now().Unix()
	adminID, _ := store.Sys("sys_user").Ctx(ctx).Where("username", "admin").Value("id")
	staged := []string{}
	err = g.DB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		// 1. 删掉服务器上现有的平台课程库（连同各家庭改页码时复制的平台电子课本记录）
		if len(oldUnits) > 0 {
			for _, t := range []string{"course_point", "course_lesson"} {
				if _, err := tx.Model(t).Ctx(ctx).WhereIn("unit_id", ids(oldUnits)).Delete(); err != nil {
					return err
				}
			}
			if _, err := tx.Model("course_unit").Ctx(ctx).WhereIn("book_id", ids(oldBooks)).Delete(); err != nil {
				return err
			}
		}
		if len(oldBooks) > 0 {
			if _, err := tx.Model("course_book").Ctx(ctx).WhereIn("id", ids(oldBooks)).Delete(); err != nil {
				return err
			}
		}
		if len(oldPaths) > 0 {
			paths := make([]any, 0, len(oldPaths))
			for _, p := range oldPaths {
				paths = append(paths, p.String())
			}
			if _, err := tx.Model("course_book_file").Ctx(ctx).WhereIn("path", paths).Delete(); err != nil {
				return err
			}
		}
		// 2. 写入（编号原样）
		for _, t := range []struct {
			name string
			rows []g.Map
		}{{"course_book", snap.Books}, {"course_unit", snap.Units}, {"course_lesson", snap.Lessons}, {"course_point", snap.Points}} {
			if len(t.rows) == 0 {
				continue
			}
			if _, err := tx.Model(t.name).Ctx(ctx).Data(t.rows).Batch(200).Insert(); err != nil {
				return fmt.Errorf("写入 %s：%w", t.name, err)
			}
		}
		// 3. 已经整理好的学习页：按文件指纹覆盖（没整理完的页，服务器会接着整理）
		for i := range snap.Pages {
			if snap.Pages[i]["status"] == "running" {
				snap.Pages[i]["status"] = "queued"
			}
		}
		for _, t := range []struct {
			name string
			rows []g.Map
		}{{"course_doc", snap.Docs}, {"course_doc_page", snap.Pages}} {
			if len(t.rows) == 0 {
				continue
			}
			if _, err := tx.Model(t.name).Ctx(ctx).Data(t.rows).Batch(100).Save(); err != nil {
				return fmt.Errorf("写入 %s：%w", t.name, err)
			}
		}
		// 4. 电子课本：先复制成临时文件，记录写好以后再改名到正式位置
		for _, f := range snap.Files {
			name := fmt.Sprintf("%v.pdf", f["book_id"])
			tmp := filepath.Join(pdfDir, name+".importing")
			if _, _, err := copyFile(filepath.Join(dir, "files", name), tmp); err != nil {
				return fmt.Errorf("复制电子课本 %s：%w", name, err)
			}
			staged = append(staged, tmp)
			row := g.Map{"family_id": platformFamilyID, "path": fmt.Sprintf("bookfile/%d/%s", platformFamilyID, name), "created_by": adminID.Int64(), "created_on": now, "modified_on": now}
			for _, k := range []string{"book_id", "name", "size", "page_count", "offset", "marks", "sha256"} {
				row[k] = f[k]
			}
			if _, err := tx.Model("course_book_file").Ctx(ctx).Data(row).Save(); err != nil {
				return err
			}
		}
		for _, tmp := range staged {
			if err := os.Rename(tmp, strings.TrimSuffix(tmp, ".importing")); err != nil {
				return err
			}
		}
		staged = nil
		return nil
	})
	for _, tmp := range staged {
		_ = os.Remove(tmp)
	}
	if err != nil {
		return fmt.Errorf("导入课程库失败（服务器上的课程库没有改动）：%w", err)
	}
	// 旧的平台电子课本里，导入后没再用到的文件删掉
	for _, p := range oldPaths {
		if n, err := g.Model("course_book_file").Ctx(ctx).Where("path", p.String()).Count(); err == nil && n == 0 {
			_ = os.Remove(filepath.Join(storage, filepath.FromSlash(p.String())))
		}
	}
	if ver != "" {
		_ = os.WriteFile(filepath.Join(storage, courseVersionFile), []byte(ver+"\n"), 0o644)
	}
	fmt.Printf("已导入课程库（版本 %s）：教材 %d 册、单元 %d、课 %d、知识点 %d、电子课本 %d 本、整理好的页 %d；替换了原来的平台教材 %d 册\n",
		ver, len(snap.Books), len(snap.Units), len(snap.Lessons), len(snap.Points), len(snap.Files), len(snap.Pages), len(oldBooks))
	return nil
}
