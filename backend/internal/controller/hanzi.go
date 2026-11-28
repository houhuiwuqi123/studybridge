package controller

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"encoding/json"
	"strings"
	"sync"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/manifest"
)

// 汉字笔顺：讲一讲的生字卡在田字格里演示笔顺（前端 hanzi-writer 画）
//
//	数据是打进程序里的常用字（manifest/hanzi），要的时候解压扫一遍，找到的字记在内存里（最多 2000 个），不常驻整份数据

var (
	strokeMu    sync.Mutex
	strokeCache = map[rune]json.RawMessage{}
	strokeMiss  = map[rune]bool{}
)

const strokeCacheMax = 2000

// lookupStrokes 找这些字的笔顺数据；没有的字（生僻字）不返回
func lookupStrokes(want []rune) (map[string]json.RawMessage, error) {
	strokeMu.Lock()
	defer strokeMu.Unlock()
	out := map[string]json.RawMessage{}
	need := map[rune]bool{}
	for _, r := range want {
		if d, ok := strokeCache[r]; ok {
			out[string(r)] = d
		} else if !strokeMiss[r] {
			need[r] = true
		}
	}
	if len(need) == 0 {
		return out, nil
	}
	zr, err := gzip.NewReader(bytes.NewReader(manifest.Strokes))
	if err != nil {
		return nil, err
	}
	defer zr.Close()
	sc := bufio.NewScanner(zr)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	left := len(need)
	for left > 0 && sc.Scan() {
		line := sc.Text()
		tab := strings.IndexByte(line, '\t')
		if tab <= 0 {
			continue
		}
		r := []rune(line[:tab])
		if len(r) != 1 || !need[r[0]] {
			continue
		}
		d := json.RawMessage(line[tab+1:])
		if len(strokeCache) >= strokeCacheMax {
			strokeCache = map[rune]json.RawMessage{}
		}
		strokeCache[r[0]] = d
		out[string(r[0])] = d
		delete(need, r[0])
		left--
	}
	for r := range need {
		strokeMiss[r] = true
	}
	return out, sc.Err()
}

// Hanzi GET hanzi?c=晴天：这些字的笔顺数据 {chars: {字: {strokes, medians}}}，一次最多 30 个字
func Hanzi(r *ghttp.Request) (any, error) {
	var want []rune
	seen := map[rune]bool{}
	for _, c := range r.Get("c").String() {
		if c >= 0x4e00 && c <= 0x9fff && !seen[c] && len(want) < 30 {
			seen[c] = true
			want = append(want, c)
		}
	}
	chars, err := lookupStrokes(want)
	if err != nil {
		return nil, err
	}
	return g.Map{"chars": chars}, nil
}
