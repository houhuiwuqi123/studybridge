package cmd

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"sort"
	"strings"
	"time"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
	"golang.org/x/crypto/bcrypt"

	"studybridge/internal/library/store"
	"studybridge/internal/service/english"
	"studybridge/internal/service/story"
	"studybridge/manifest"
)

// migrate 按文件名顺序执行 manifest/sql/*.sql（全是 CREATE TABLE IF NOT EXISTS，可重复执行）；
// sys_ 开头的表建在后台库（database.admin），其余建在业务库（database.default）
func migrate(ctx context.Context) error {
	if err := g.DB().PingMaster(); err != nil {
		return fmt.Errorf("连不上业务库，请检查配置里的 database.default.link（账号、密码、库名，库要先建好）：%w", err)
	}
	if err := store.SysDB().PingMaster(); err != nil {
		return fmt.Errorf("连不上后台库，请检查配置里的 database.admin.link（账号、密码、库名，库要先建好）：%w", err)
	}
	files, err := fs.Glob(manifest.SQL, "sql/*.sql")
	if err != nil {
		return err
	}
	sort.Strings(files)
	for _, f := range files {
		raw, err := manifest.SQL.ReadFile(f)
		if err != nil {
			return err
		}
		for _, stmt := range splitSQL(string(raw)) {
			if _, err := store.DBOf(tableOf(stmt)).Exec(ctx, stmt); err != nil {
				head, _, _ := strings.Cut(stmt, "(")
				return fmt.Errorf("建表失败 %s %s: %w", f, strings.TrimSpace(head), err)
			}
		}
	}
	// 老库补字段（建表语句只在新库生效）：已经有了就跳过
	for _, c := range []struct{ table, column, ddl string }{
		{"course_book_file", "sha256", "ADD COLUMN `sha256` CHAR(64) NOT NULL DEFAULT '' COMMENT '文件内容的 SHA-256：同一份电子课本只整理一次' AFTER `path`"},
		{"lab_star", "mastery", "ADD COLUMN `mastery` TINYINT NOT NULL DEFAULT -1 COMMENT '小检查第一次就答对的比例（0~100），-1 没做过' AFTER `learned_on`"},
		{"lab_star", "tryit", "ADD COLUMN `tryit` TEXT NULL COMMENT '课后动手做：孩子说的结果'"},
		{"lab_star", "tryit_photo", "ADD COLUMN `tryit_photo` VARCHAR(255) NOT NULL DEFAULT '' COMMENT '课后动手做的照片'"},
		{"lab_star", "tryit_on", "ADD COLUMN `tryit_on` INT UNSIGNED NOT NULL DEFAULT 0"},
		{"lab_star", "review_on", "ADD COLUMN `review_on` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '下次复习的时间（0 还没排）'"},
		{"family_child", "guest", "ADD COLUMN `guest` TINYINT NOT NULL DEFAULT 0 COMMENT '孩子端的体验账号（没有家长）' AFTER `status`"},
		{"course_story", "outline", "ADD COLUMN `outline` TEXT NULL COMMENT '拆解单 JSON：这一课教什么、教到多深、孩子容易错在哪（先拆课本再写故事）' AFTER `scenes`"},
		{"course_story", "notes", "ADD COLUMN `notes` TEXT NULL COMMENT '程序核对的结果（数学、每页有没有让孩子动手）JSON [{level: fixed 已改正 / check 要核对, text}]' AFTER `outline`"},
		{"lab_star", "review_step", "ADD COLUMN `review_step` TINYINT NOT NULL DEFAULT 0 COMMENT '复习到第几轮（间隔 2 / 7 / 21 / 60 天）'"},
	} {
		n, err := g.DB().GetCount(ctx, "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?", c.table, c.column)
		if err != nil {
			return err
		}
		if n == 0 {
			if _, err := g.DB().Exec(ctx, "ALTER TABLE `"+c.table+"` "+c.ddl); err != nil {
				return fmt.Errorf("给 %s 加字段 %s 失败: %w", c.table, c.column, err)
			}
		}
	}
	return nil
}

// tableOf 取 CREATE TABLE IF NOT EXISTS `xxx` 里的表名
func tableOf(stmt string) string {
	_, rest, _ := strings.Cut(stmt, "`")
	name, _, _ := strings.Cut(rest, "`")
	return name
}

// splitSQL 按行尾的分号切开，去掉 -- 注释行
func splitSQL(s string) []string {
	var out []string
	var cur strings.Builder
	for _, line := range strings.Split(s, "\n") {
		t := strings.TrimSpace(line)
		if t == "" || strings.HasPrefix(t, "--") {
			continue
		}
		cur.WriteString(line + "\n")
		if strings.HasSuffix(t, ";") {
			out = append(out, strings.TrimSpace(cur.String()))
			cur.Reset()
		}
	}
	return out
}

type seedData struct {
	Depts         []g.Map `json:"depts"`
	Menus         []g.Map `json:"menus"`
	Roles         []g.Map `json:"roles"`
	Users         []g.Map `json:"users"`
	Children      []g.Map `json:"children"`
	Parents       []g.Map `json:"parents"`
	LabChallenges []g.Map `json:"lab_challenges"`
	Badges        []g.Map `json:"badges"`
	Boxes         []g.Map `json:"boxes"`
	Course        struct {
		Books   []g.Map `json:"books"`
		Units   []g.Map `json:"units"`
		Lessons []g.Map `json:"lessons"`
		Points  []g.Map `json:"points"`
	} `json:"course"`
}

// seed 写入初始数据：
//   - 后台库：菜单每次启动都按前端定义同步；账号表为空时写部门、角色、账号（seedDemo=false 时只建 admin）
//   - 业务库：孩子表为空且 seedDemo 时写演示家庭；工坊挑战表为空时写挑战
func seed(ctx context.Context) error {
	raw, err := manifest.Data.ReadFile("data/seed.json")
	if err != nil {
		return err
	}
	var d seedData
	if err := json.Unmarshal(raw, &d); err != nil {
		return err
	}
	demo := g.Cfg().MustGet(ctx, "app.seedDemo", true).Bool()
	now := time.Now().Unix()

	err = store.SysDB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		// 前端新加的菜单自动补上；已有的不覆盖（管理员可能在「菜单管理」里改过）。新菜单也给超级管理员角色挂上
		for _, m := range d.Menus {
			row := pick(m, "id", "parent_id", "type", "name", "path", "component", "perms", "icon", "sort", "visible", "status")
			row["created_on"] = now
			res, err := tx.Model("sys_menu").Ctx(ctx).Data(row).InsertIgnore()
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				if rid, _ := tx.Model("sys_role").Ctx(ctx).Where("role_key", "admin").Value("id"); rid.Int64() > 0 {
					_, _ = tx.Model("sys_role_menu").Ctx(ctx).Data(g.Map{"role_id": rid.Int64(), "menu_id": row["id"]}).InsertIgnore()
				}
			}
		}
		if err := upgradeOnce(ctx, tx, now); err != nil {
			return err
		}
		if n, err := tx.Model("sys_user").Ctx(ctx).Count(); err != nil || n > 0 {
			return err
		}
		g.Log().Info(ctx, "后台库为空：写入部门、角色", map[bool]string{true: "和演示账号", false: "和管理员"}[demo])
		for _, x := range d.Depts {
			row := pick(x, "id", "parent_id", "name", "sort", "leader", "phone", "email", "status")
			row["created_on"] = now
			if _, err := tx.Model("sys_dept").Ctx(ctx).Data(row).Insert(); err != nil {
				return err
			}
		}
		for _, x := range d.Roles {
			row := pick(x, "id", "name", "role_key", "sort", "data_scope", "status", "remark")
			row["created_on"] = now
			if _, err := tx.Model("sys_role").Ctx(ctx).Data(row).Insert(); err != nil {
				return err
			}
			for _, mid := range g.NewVar(x["menu_ids"]).Int64s() {
				if _, err := tx.Model("sys_role_menu").Ctx(ctx).Data(g.Map{"role_id": x["id"], "menu_id": mid}).InsertIgnore(); err != nil {
					return err
				}
			}
		}
		users := d.Users
		if !demo {
			users = []g.Map{{"id": 1, "dept_id": 1, "username": "admin", "password": "admin123", "nickname": "管理员", "status": 1, "role_ids": []int{1}}}
		}
		for _, x := range users {
			hash, err := bcrypt.GenerateFromPassword([]byte(g.NewVar(x["password"]).String()), bcrypt.DefaultCost)
			if err != nil {
				return err
			}
			row := pick(x, "id", "dept_id", "username", "nickname", "email", "phone", "avatar", "status", "remark")
			row["password"], row["created_on"] = string(hash), now
			if _, err := tx.Model("sys_user").Ctx(ctx).Data(row).Insert(); err != nil {
				return err
			}
			for _, rid := range g.NewVar(x["role_ids"]).Int64s() {
				if _, err := tx.Model("sys_user_role").Ctx(ctx).Data(g.Map{"user_id": x["id"], "role_id": rid}).InsertIgnore(); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return fmt.Errorf("初始化后台库: %w", err)
	}

	err = g.DB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		if n, err := tx.Model("family_child").Ctx(ctx).Count(); err != nil {
			return err
		} else if demo && n == 0 {
			g.Log().Info(ctx, "业务库为空：写入演示家庭")
			for _, x := range d.Parents {
				row := pick(x, "id", "name", "relation", "phone", "sys_user_id", "remind_at", "status")
				row["created_on"] = now
				if _, err := tx.Model("family_parent").Ctx(ctx).Data(row).Insert(); err != nil {
					return err
				}
			}
			for _, x := range d.Children {
				row := pick(x, "id", "name", "nickname", "avatar", "gender", "grade", "school", "birthday", "sys_user_id", "status")
				ib, _ := json.Marshal(x["interests"])
				row["interests"], row["created_on"] = string(ib), now
				if _, err := tx.Model("family_child").Ctx(ctx).Data(row).Insert(); err != nil {
					return err
				}
				for _, pid := range g.NewVar(x["parent_ids"]).Int64s() {
					if _, err := tx.Model("family_parent_child").Ctx(ctx).Data(g.Map{"parent_id": pid, "child_id": x["id"]}).InsertIgnore(); err != nil {
						return err
					}
				}
			}
		}
		// 勋章、兴趣盲盒：表为空时写入（平台内容，与 seedDemo 无关）
		for _, t := range []struct {
			name string
			rows []g.Map
			keys []string
		}{
			{"badge", d.Badges, []string{"id", "name", "icon", "description", "rule", "subject", "threshold", "points", "level", "status"}},
			{"side_box", d.Boxes, []string{"id", "category", "title", "content", "minutes", "difficulty", "points", "grade_min", "grade_max", "status"}},
		} {
			if n, err := tx.Model(t.name).Ctx(ctx).Count(); err != nil {
				return err
			} else if n > 0 {
				continue
			}
			for _, x := range t.rows {
				row := pick(x, t.keys...)
				row["created_on"] = now
				if _, err := tx.Model(t.name).Ctx(ctx).Data(row).Insert(); err != nil {
					return err
				}
			}
		}
		// 平台教材：课本表为空时写入（与 seedDemo 无关）
		if n, err := tx.Model("course_book").Ctx(ctx).Count(); err != nil {
			return err
		} else if n == 0 && len(d.Course.Books) > 0 {
			g.Log().Info(ctx, "写入平台教材：", len(d.Course.Books), " 册")
			tables := []struct {
				name string
				rows []g.Map
				keys []string
			}{
				{"course_book", d.Course.Books, []string{"id", "edition", "version", "subject", "grade", "term", "title", "cover", "ebook_url", "status", "owner_id", "sort"}},
				{"course_unit", d.Course.Units, []string{"id", "book_id", "no", "title", "goal", "weeks", "sort"}},
				{"course_lesson", d.Course.Lessons, []string{"id", "unit_id", "kind", "no", "title", "optional", "author", "content", "page", "sort"}},
				{"course_point", d.Course.Points, []string{"id", "unit_id", "lesson_id", "kind", "title", "detail", "items", "minutes", "level", "sort"}},
			}
			for _, t := range tables {
				for _, x := range t.rows {
					row := pick(x, t.keys...)
					if v, ok := row["items"]; ok {
						ib, _ := json.Marshal(v)
						row["items"] = string(ib)
					}
					row["created_on"] = now
					if _, err := tx.Model(t.name).Ctx(ctx).Data(row).Insert(); err != nil {
						return err
					}
				}
			}
		}
		if n, err := tx.Model("lab_challenge").Ctx(ctx).Count(); err != nil || n > 0 {
			return err
		}
		for _, x := range d.LabChallenges {
			row := pick(x, "id", "kind", "emoji", "title", "tag", "intro", "status", "sort")
			db, _ := json.Marshal(x["def"])
			row["def"], row["created_on"] = string(db), now
			if _, err := tx.Model("lab_challenge").Ctx(ctx).Data(row).Insert(); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return fmt.Errorf("初始化业务库: %w", err)
	}
	if err := english.Seed(ctx); err != nil {
		return fmt.Errorf("初始化英语读物和词典: %w", err)
	}
	if err := story.Seed(ctx); err != nil {
		return fmt.Errorf("初始化故事馆: %w", err)
	}
	return nil
}

// kidMovedMenus 孩子用的页面搬到孩子端（web/）以后，后台侧边栏不再显示的菜单：
// 学习空间、星辰学院、英语精读、我的单词、课外拓展（故事馆、视频库）。和 frontadmin/src/mock/data.ts 的 KID_MOVED_MENUS 一致
var kidMovedMenus = []int{1, 9, 5, 6, 8, 2, 3}

// upgradeOnce 老库的一次性升级：每项只做一次（记在 sys_upgrade），以后管理员在「菜单管理」里改回来不会被覆盖
func upgradeOnce(ctx context.Context, tx gdb.TX, now int64) error {
	for _, u := range []struct {
		name string
		run  func() error
	}{
		{"2026-12-kid-menus", func() error {
			// 只藏，路由和权限照旧（直接打开地址还能用）
			_, err := tx.Model("sys_menu").Ctx(ctx).WhereIn("id", kidMovedMenus).Data(g.Map{"visible": 0}).Update()
			return err
		}},
	} {
		res, err := tx.Model("sys_upgrade").Ctx(ctx).Data(g.Map{"name": u.name, "done_on": now}).InsertIgnore()
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			continue // 做过了
		}
		if err := u.run(); err != nil {
			return fmt.Errorf("一次性升级 %s 失败: %w", u.name, err)
		}
	}
	return nil
}

func pick(m g.Map, keys ...string) g.Map {
	out := g.Map{}
	for _, k := range keys {
		if v, ok := m[k]; ok {
			out[k] = v
		}
	}
	return out
}
