package cmd

import (
	"io/fs"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/store"
	"studybridge/manifest"
)

var startedAt = time.Now()

// health GET /admin/health（不用登录）：部署脚本 ./deploy.sh check 和负载均衡用
//
//	数据库连得上没有、表建全了没有、初始数据（bootstrap 列表）有没有；不返回任何业务数据
func health(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	ok := true
	db := g.Map{}
	for name, d := range map[string]interface{ PingMaster() error }{"business": g.DB(), "admin": store.SysDB()} {
		if err := d.PingMaster(); err != nil {
			db[name], ok = "down", false
		} else {
			db[name] = "ok"
		}
	}
	// 应该有的表：embed 进来的建表语句
	expected := 0
	files, _ := fs.Glob(manifest.SQL, "sql/*.sql")
	for _, f := range files {
		raw, _ := manifest.SQL.ReadFile(f)
		expected += len(splitSQL(string(raw)))
	}
	actual := 0
	for _, d := range []string{"business", "admin"} {
		if db[d] != "ok" {
			continue
		}
		dbx := g.DB()
		if d == "admin" {
			if store.SysDB() == g.DB() {
				continue
			}
			dbx = store.SysDB()
		}
		n, _ := dbx.GetCount(ctx, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()")
		actual += n
	}
	if actual < expected {
		ok = false
	}
	// bootstrap 列表：启动时写进去的初始数据
	type item struct {
		Name  string `json:"name"`
		Table string `json:"table"`
		Count int    `json:"count"`
		Ok    bool   `json:"ok"`
	}
	boot := []item{}
	add := func(name, table string, sys bool) {
		it := item{Name: name, Table: table}
		m := g.Model(table)
		if sys {
			m = store.Sys(table)
		}
		if n, err := m.Ctx(ctx).Count(); err == nil {
			it.Count, it.Ok = n, n > 0
		}
		if !it.Ok {
			ok = false
		}
		boot = append(boot, it)
	}
	if db["business"] == "ok" && db["admin"] == "ok" {
		add("菜单", "sys_menu", true)
		add("角色", "sys_role", true)
		add("登录账号", "sys_user", true)
		add("平台教材", "course_book", false)
		add("勋章", "badge", false)
		add("兴趣盲盒", "side_box", false)
		add("英语读物", "en_text", false)
		add("英语词典", "en_dict", false)
		add("故事", "story", false)
		add("历史大事", "history_event", false)
		add("工坊挑战", "lab_challenge", false)
	}
	status := "ok"
	if !ok {
		status = "degraded"
	}
	return g.Map{"status": status, "uptime": int64(time.Since(startedAt).Seconds()), "db": db, "tables": g.Map{"expected": expected, "actual": actual}, "bootstrap": boot}, nil
}
