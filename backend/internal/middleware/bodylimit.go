package middleware

import (
	"net/http"
	"strings"

	"github.com/gogf/gf/v2/net/ghttp"
)

// jsonBodyMax 普通请求（不是文件上传）的请求体上限。clientMaxBodySize 600MB 是给视频 / 课本 PDF 上传的，
// 全局生效时连 /auth/login 这种不用登录的接口也能塞 600MB JSON，被 GetBody 整个读进内存（架构师 12-23 基线 5）
const jsonBodyMax = 4 << 20

// bigBodyPaths 后台导入整本书 / 故事课的 JSON（图和声音都在里面），不受 4MB 限制，照旧按 clientMaxBodySize
var bigBodyPaths = []string{"/admin/course/story/import", "/admin/course/book/import"}

// BodyLimit 放在最外层：不是 multipart 的请求，Content-Length 超过 4MB 直接回 413；没写长度的包一层 MaxBytesReader
func BodyLimit(r *ghttp.Request) {
	if r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions {
		r.Middleware.Next()
		return
	}
	if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/") {
		r.Middleware.Next()
		return
	}
	for _, p := range bigBodyPaths {
		if r.URL.Path == p {
			r.Middleware.Next()
			return
		}
	}
	if r.ContentLength > jsonBodyMax {
		r.Response.WriteHeader(http.StatusRequestEntityTooLarge)
		r.Response.Write("请求内容太大")
		return
	}
	if r.ContentLength < 0 {
		r.Request.Body = http.MaxBytesReader(r.Response.Writer, r.Request.Body, jsonBodyMax)
	}
	r.Middleware.Next()
}
