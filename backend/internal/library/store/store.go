// Package store 两个库的分工：
//   - database.admin：后台 RBAC 表（sys_ 开头：部门、菜单、角色、账号）
//   - database.default：业务表（家庭、大模型、星辰学院……）
//
// 没配 database.admin 时，RBAC 表也放在业务库里。两个库之间不做联表查询。
package store

import (
	"context"
	"strings"
	"sync"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
)

var hasAdmin = sync.OnceValue(func() bool {
	return !g.Cfg().MustGet(context.Background(), "database.admin").IsNil()
})

// SysDB RBAC 库
func SysDB() gdb.DB {
	if hasAdmin() {
		return g.DB("admin")
	}
	return g.DB()
}

// Sys RBAC 表的模型，用法同 g.Model
func Sys(table string) *gdb.Model { return SysDB().Model(table) }

// IsSys 表是否属于 RBAC 库
func IsSys(table string) bool { return strings.HasPrefix(table, "sys_") }

// DBOf 表所在的库
func DBOf(table string) gdb.DB {
	if IsSys(table) {
		return SysDB()
	}
	return g.DB()
}
