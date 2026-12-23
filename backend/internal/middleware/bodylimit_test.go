package middleware

import (
	"bytes"
	"fmt"
	"net/http"
	"testing"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"
)

func TestBodyLimit(t *testing.T) {
	s := g.Server("bodylimit-test")
	s.SetDumpRouterMap(false)
	s.SetAddr("127.0.0.1:0")
	s.SetClientMaxBodySize(64 << 20)
	s.Group("/admin", func(group *ghttp.RouterGroup) {
		group.Middleware(BodyLimit)
		echo := func(r *ghttp.Request) { r.Response.Write(len(r.GetBody())) }
		group.POST("/auth/login", echo)
		group.POST("/course/story/import", echo)
	})
	if err := s.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Shutdown() }()
	base := fmt.Sprintf("http://127.0.0.1:%d/admin", s.GetListenedPort())
	post := func(path string, n int) int {
		res, err := http.Post(base+path, "application/json", bytes.NewReader(bytes.Repeat([]byte("a"), n)))
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		return res.StatusCode
	}
	if c := post("/auth/login", 1024); c != 200 {
		t.Fatalf("small body: %d", c)
	}
	if c := post("/auth/login", 5<<20); c != http.StatusRequestEntityTooLarge {
		t.Fatalf("5MB login: %d, want 413", c)
	}
	if c := post("/course/story/import", 5<<20); c != 200 {
		t.Fatalf("5MB import: %d, want 200", c)
	}
}
