package cmd

import (
	"fmt"
	"io/fs"
	"strings"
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
	// problems：哪里不对，用一句话说清楚（./deploy.sh check 会逐条打印）
	problems := []string{}
	db := g.Map{}
	for name, d := range map[string]interface{ PingMaster() error }{"business": g.DB(), "admin": store.SysDB()} {
		if err := d.PingMaster(); err != nil {
			db[name], ok = "down", false
			problems = append(problems, fmt.Sprintf("数据库（%s）连不上：%v", map[string]string{"business": "业务库", "admin": "后台库"}[name], err))
		} else {
			db[name] = "ok"
		}
	}
	// 应该有的表：embed 进来的建表语句；按表名逐个对，缺哪张就说哪张
	want := []string{}
	files, _ := fs.Glob(manifest.SQL, "sql/*.sql")
	for _, f := range files {
		raw, _ := manifest.SQL.ReadFile(f)
		for _, stmt := range splitSQL(string(raw)) {
			if strings.HasPrefix(strings.ToUpper(strings.TrimSpace(stmt)), "CREATE TABLE") {
				want = append(want, tableOf(stmt))
			}
		}
	}
	missing := []string{}
	for _, t := range want {
		if db[map[bool]string{true: "admin", false: "business"}[store.IsSys(t)]] != "ok" {
			continue
		}
		n, err := store.DBOf(t).GetCount(ctx, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?", t)
		if err != nil || n == 0 {
			missing = append(missing, t)
		}
	}
	expected, actual := len(want), len(want)-len(missing)
	if len(missing) > 0 {
		ok = false
		problems = append(problems, "缺少数据表："+strings.Join(missing, "、")+"（启动时会自动建表：看看 app.autoMigrate 是不是 true、数据库账号有没有建表权限）")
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
			problems = append(problems, fmt.Sprintf("初始数据「%s」是空的（表 %s）", name, table))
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
		add("素材库", "asset", false)
	}
	status := "ok"
	if !ok {
		status = "degraded"
	}
	return g.Map{"status": status, "uptime": int64(time.Since(startedAt).Seconds()), "db": db, "tables": g.Map{"expected": expected, "actual": actual, "missing": missing}, "bootstrap": boot, "problems": problems}, nil
}
