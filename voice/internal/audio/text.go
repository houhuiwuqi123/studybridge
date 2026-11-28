package audio

import "strings"

// 模型词典里没有的符号（书名号、引号……）先去掉，免得日志里一直报“跳过”
var strip = strings.NewReplacer(
	"《", "", "》", "", "〈", "", "〉", "", "「", "", "」", "", "『", "", "』", "",
	"“", "", "”", "", "‘", "", "’", "", "【", "", "】", "", "〔", "", "〕", "",
)

// MaxRunes 一次最多合成多少个字（后端已经按句切好，这里只是兜底）
const MaxRunes = 400

// Clean 去掉模型读不了的符号、首尾空白，太长的截断
func Clean(text string) string {
	r := []rune(strings.TrimSpace(strip.Replace(text)))
	if len(r) > MaxRunes {
		r = r[:MaxRunes]
	}
	return strings.TrimSpace(string(r))
}

// Speed 语速限制在 0.5~2 倍，没传就是 1
func Speed(v float64) float32 {
	if v <= 0 {
		return 1
	}
	return float32(max(0.5, min(2.0, v)))
}
