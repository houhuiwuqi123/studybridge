// Package resp 统一响应格式 { code, msg, data }，与前端 src/utils/request.ts 约定一致：
// code=0 成功；code≠0 业务错误；70001 + HTTP 401 登录失效
package resp

import (
	"errors"
	"net/http"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"
)

const (
	CodeOK      = 0
	CodeFail    = 1
	CodeExpired = 70001
)

// Error 业务错误：直接把 Msg 给用户看
type Error struct {
	Code int
	Msg  string
}

func (e *Error) Error() string { return e.Msg }

// Fail 业务错误（提示给用户）
func Fail(msg string) error { return &Error{Code: CodeFail, Msg: msg} }

// Expired 登录失效
func Expired(msg string) error { return &Error{Code: CodeExpired, Msg: msg} }

// Handler 业务处理函数：返回 data 或 error
type Handler func(r *ghttp.Request) (any, error)

// H 把业务处理函数包成路由处理器
func H(h Handler) ghttp.HandlerFunc {
	return func(r *ghttp.Request) {
		data, err := h(r)
		if r.Response.BufferLength() > 0 || r.IsExited() {
			return // 已经自己写过响应（如 WebSocket）
		}
		Write(r, data, err)
	}
}

// Write 写出统一格式
func Write(r *ghttp.Request, data any, err error) {
	if err == nil {
		r.Response.WriteJson(g.Map{"code": CodeOK, "msg": "ok", "data": data})
		return
	}
	var be *Error
	if errors.As(err, &be) {
		if be.Code == CodeExpired {
			r.Response.WriteHeader(http.StatusUnauthorized)
		}
		r.Response.WriteJson(g.Map{"code": be.Code, "msg": be.Msg})
		return
	}
	// 未预期的错误：记日志，只给用户一句通用提示
	g.Log().Error(r.Context(), r.URL.Path, err)
	r.Response.WriteJson(g.Map{"code": CodeFail, "msg": "服务器开小差了，请稍后再试"})
}

// Page 分页结果 { list, pager }
func Page(list any, page, size, total int) g.Map {
	return g.Map{"list": list, "pager": g.Map{"page": page, "page_size": size, "total_rows": total}}
}
