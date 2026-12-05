package asset

import (
	"encoding/json"
	"strings"
	"testing"

	"studybridge/manifest"
)

func TestSanitize(t *testing.T) {
	in := `<?xml version="1.0"?><svg viewBox="0 0 200 100" onload="alert(1)"><script>alert(1)</script><a href="javascript:alert(1)"><rect width="10" height="10" onclick="x()"/></a><use href="#a"/><foreignObject><div>x</div></foreignObject></svg>`
	out, err := Sanitize(in)
	if err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"<script", "onload", "onclick", "javascript:", "foreignObject", "<?xml"} {
		if strings.Contains(out, bad) {
			t.Errorf("还留着 %s：%s", bad, out)
		}
	}
	if !strings.Contains(out, `href="#a"`) || !strings.Contains(out, "xmlns=") {
		t.Errorf("清理过头了：%s", out)
	}
	if r := Ratio(out); r != 2 {
		t.Errorf("ratio = %v", r)
	}
	if _, err := Sanitize("<div>no</div>"); err == nil {
		t.Error("不是 SVG 也通过了")
	}
	if r := Ratio(`<svg width="30px" height="60">`); r != 0.5 {
		t.Errorf("ratio = %v", r)
	}
}

// 内置素材：index.json 里的每一个都有 SVG、名字合法、分类认识，SVG 清理后不变（自己写的不该有要清理的东西）
func TestBuiltins(t *testing.T) {
	raw, _ := manifest.Assets.ReadFile("assets/index.json")
	if !strings.Contains(string(raw), "room.desk") {
		t.Fatal("index.json 读不到")
	}
	entries, _ := manifest.Assets.ReadDir("assets")
	svgs := 0
	for _, e := range entries {
		if !strings.HasSuffix(e.Name(), ".svg") {
			continue
		}
		svgs++
		key := strings.TrimSuffix(e.Name(), ".svg")
		if !ValidKey(key) {
			t.Errorf("素材名不合法：%s", key)
		}
		if !strings.Contains(string(raw), `"`+key+`"`) {
			t.Errorf("%s 没写进 index.json", key)
		}
		b, _ := manifest.Assets.ReadFile("assets/" + e.Name())
		out, err := Sanitize(string(b))
		if err != nil || out != strings.TrimSpace(string(b)) {
			t.Errorf("%s 清理后变了：%v", key, err)
		}
	}
	var list []builtin
	if err := json.Unmarshal(raw, &list); err != nil {
		t.Fatalf("index.json 解析不了：%v", err)
	}
	for _, b := range list {
		if !ValidCategory(b.Category) {
			t.Errorf("%s 的分类 %q 不认识", b.Key, b.Category)
		}
	}
	if svgs < 20 {
		t.Errorf("内置素材只有 %d 个", svgs)
	}
}
