package room

import (
	"reflect"
	"testing"
)

// 与前端 src/utils/chatSafe.ts 的行为保持一致
func TestSafeChat(t *testing.T) {
	cases := []struct {
		in    string
		out   string
		flags []string
	}{
		{"好主意 👍", "好主意 👍", []string{}},
		{"我电话13812345678，我住在幸福小区5栋", "我电话***，我住在***", []string{"contact", "address"}},
		{"加我微信abc_12345", "加我微信***", []string{"contact"}},
		{"你真是个白痴哈哈", "你真是个**哈哈", []string{"rude"}},
		{"  我们   一起  ", "我们 一起", []string{}},
	}
	for _, c := range cases {
		out, flags := SafeChat(c.in)
		if out != c.out || !reflect.DeepEqual(flags, c.flags) {
			t.Errorf("SafeChat(%q) = %q %v, want %q %v", c.in, out, flags, c.out, c.flags)
		}
	}
}
