package main

// 这个包链接了 sherpa-onnx 的动态库，跑测试要能找到它们：
//   Windows：PATH="$PWD/bin:$PATH" go test -ldflags=-linkmode=internal .
//   Linux / macOS：先 ./setup.sh 编译一次，再 go test .

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestExtract(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "sample.tar.bz2")
	b, err := os.ReadFile("testdata/sample.tar.bz2")
	if err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(src, b, 0o644)
	out := filepath.Join(dir, "models")
	_ = os.MkdirAll(filepath.Join(out, "model-x"), 0o755)
	_ = os.WriteFile(filepath.Join(out, "model-x", "old.txt"), []byte("上次没解压完的"), 0o644)
	if err := extract(src, out); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(filepath.Join(out, "model-x", "model.onnx")); string(got) != "fake model" {
		t.Fatalf("model.onnx = %q", got)
	}
	if !exists(filepath.Join(out, "model-x", "sub", "tokens.txt")) {
		t.Fatal("子目录里的文件没解压出来")
	}
	if exists(filepath.Join(out, "model-x", "old.txt")) {
		t.Fatal("旧的半截目录应该整个换掉")
	}
	// 跳出目录的路径、绝对路径、链接都不放
	for _, p := range []string{filepath.Join(dir, "evil.txt"), filepath.Join(out, "abs.txt"), filepath.Join(out, "model-x", "link")} {
		if _, err := os.Lstat(p); err == nil {
			t.Fatalf("不该出现：%s", p)
		}
	}
	if exists(src + ".x") {
		t.Fatal("临时目录没删")
	}
}

func TestFetch(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/ok.txt":
			_, _ = w.Write([]byte("hello lexicon"))
		case "/short.txt": // 说好 100 字节只给 5 个：连接断了
			w.Header().Set("Content-Length", "100")
			_, _ = w.Write([]byte("short"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	dir := t.TempDir()
	dest := filepath.Join(dir, "ok.txt")
	if err := fetch(srv.URL+"/ok.txt", dest); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(dest); string(got) != "hello lexicon" {
		t.Fatalf("内容 %q", got)
	}
	if err := fetch(srv.URL+"/short.txt", filepath.Join(dir, "short.txt")); err == nil {
		t.Fatal("没下完应该报错")
	}
	if err := fetch(srv.URL+"/missing.txt", filepath.Join(dir, "missing.txt")); err == nil || !strings.Contains(err.Error(), "404") {
		t.Fatalf("404 应该报错：%v", err)
	}
	ents, _ := os.ReadDir(dir)
	if len(ents) != 1 {
		t.Fatalf("失败的下载不能留文件：%v", ents)
	}
}

func TestHandlerRejects(t *testing.T) {
	h := handler()
	for _, c := range []struct{ path, body string }{
		{"/tts", "not json"},
		{"/tts", `{"text":"  《》“”  "}`},
		{"/clone", `{"text":"你好"}`},
	} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("POST", c.path, strings.NewReader(c.body)))
		if rec.Code < 400 {
			t.Fatalf("%s %s 应该报错，得到 %d", c.path, c.body, rec.Code)
		}
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/health", nil))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "zf_xiaoxiao") {
		t.Fatalf("health：%d %s", rec.Code, rec.Body.String())
	}
}
