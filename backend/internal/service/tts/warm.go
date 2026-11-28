package tts

import (
	"sync"

	"github.com/gogf/gf/v2/os/gctx"
)

// ---------------------------------------------------------------- 提前合成
// 本地语音服务在 CPU 上合成：普通朗读大约和声音一样长，克隆家人的声音要两三倍。
// 讲一讲一打开就把整节课的讲解交到这里，后台一段一段合成好存起来，孩子听的时候直接播。
// 只有一个后台协程，一次一段；排队最多 600 段，同一段不重复排。

const warmMax = 600

var (
	warmMu    sync.Mutex
	warmQueue []Req
	warmSeen  = map[string]bool{}
	warmWake  = make(chan struct{}, 1)
	warmOnce  sync.Once
)

func warmKey(r Req) string { return r.Voice + "|" + r.RefWav + "|" + r.Text }

// Warm 把这些话排进后台合成（已经合成过的会很快跳过），返回排进去几段
func Warm(items []Req) int {
	warmOnce.Do(func() { go warmLoop() })
	warmMu.Lock()
	n := 0
	for _, r := range items {
		k := warmKey(r)
		if r.Text == "" || warmSeen[k] || len(warmQueue) >= warmMax {
			continue
		}
		warmSeen[k] = true
		warmQueue = append(warmQueue, r)
		n++
	}
	warmMu.Unlock()
	select {
	case warmWake <- struct{}{}:
	default:
	}
	return n
}

func warmLoop() {
	ctx := gctx.New()
	for range warmWake {
		for {
			warmMu.Lock()
			if len(warmQueue) == 0 {
				warmMu.Unlock()
				break
			}
			r := warmQueue[0]
			warmQueue = warmQueue[1:]
			warmMu.Unlock()
			_, _ = URL(ctx, r)
			warmMu.Lock()
			delete(warmSeen, warmKey(r))
			warmMu.Unlock()
		}
	}
}
