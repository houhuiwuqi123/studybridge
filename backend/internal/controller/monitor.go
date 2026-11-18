package controller

import (
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
	"studybridge/internal/service/monitor"
)

// SystemMonitor GET system/monitor/server：服务器和各服务的状态（管理员）
func SystemMonitor(r *ghttp.Request) (any, error) {
	s := account.Current(r)
	if s == nil || !account.HasPerm(r.Context(), s, "system:monitor:view") {
		return nil, resp.Fail("没有权限查看服务监控")
	}
	return monitor.Snapshot(r.Context()), nil
}
