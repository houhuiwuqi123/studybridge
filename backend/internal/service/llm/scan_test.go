package llm

import (
	"testing"

	"github.com/gogf/gf/v2/util/gconv"
)

// 数据库里的 api_key 要能读进 Provider.ApiKey（它的 json 标签是 "-"，只是不返回给前端）
func TestProviderScanKeepsKey(t *testing.T) {
	var p *Provider
	if err := gconv.Struct(map[string]any{"id": 1, "api_key": "sk-test", "base_url": "https://x"}, &p); err != nil {
		t.Fatal(err)
	}
	if p.ApiKey != "sk-test" {
		t.Fatalf("api_key 没读进来：%q", p.ApiKey)
	}
}
