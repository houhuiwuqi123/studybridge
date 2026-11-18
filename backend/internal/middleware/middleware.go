// Package middleware 跨域、鉴权
package middleware

import (
	"strings"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/library/token"
	"studybridge/internal/service/account"
)

// CORS 只允许配置里的前端地址跨域
func CORS(r *ghttp.Request) {
	opt := r.Response.DefaultCORSOptions()
	origin := r.Header.Get("Origin")
	allowed := false
	// 自己按完整地址（协议 + 主机 + 端口）比对；不要交给 GoFrame 的 AllowDomain（它只认域名，给完整地址时会悄悄不返回 Allow-Origin）
	for _, o := range g.Cfg().MustGet(r.Context(), "app.corsOrigins").Strings() {
		if o == origin || o == "*" {
			allowed = true
		}
	}
	if allowed {
		opt.AllowOrigin = origin
		opt.AllowHeaders = "Content-Type, Authorization"
		r.Response.CORS(opt)
	}
	r.Middleware.Next()
}

// Auth 校验登录令牌：Authorization: Bearer <token>；WebSocket 不能带请求头，用 ?token=
func Auth(r *ghttp.Request) {
	raw := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if raw == "" {
		raw = r.Get("token").String()
	}
	if raw == "" {
		resp.Write(r, nil, resp.Expired("请先登录"))
		return
	}
	uid, err := token.Parse(r.Context(), raw)
	if err != nil {
		resp.Write(r, nil, resp.Expired("登录已过期，请重新登录"))
		return
	}
	s, err := account.Load(r.Context(), uid)
	if err != nil {
		resp.Write(r, nil, err)
		return
	}
	account.Set(r, s)
	r.Middleware.Next()
}
