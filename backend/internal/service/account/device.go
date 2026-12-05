package account

import (
	"context"
	"sync"
	"time"

	"github.com/gogf/gf/v2/frame/g"
)

// 孩子端设备凭证是否还有效：查 kid_device（没吊销、没过期），结果在内存里记 60 秒，最近使用时间顺便更新（每台设备最多 10 分钟写一次）

type deviceState struct {
	ok      bool
	checked time.Time
	seen    time.Time
}

var (
	deviceMu    sync.Mutex
	deviceCache = map[string]*deviceState{}
)

// DeviceActive 设备凭证 jti 是否有效。查库出错时返回 err、不记缓存：
// 不能把数据库抖一下当成“已吊销”，否则前端会删掉凭证，设备要家长重新设置
func DeviceActive(ctx context.Context, jti string) (bool, error) {
	deviceMu.Lock()
	st := deviceCache[jti]
	if st != nil && time.Since(st.checked) < time.Minute {
		ok := st.ok
		touch := ok && time.Since(st.seen) > 10*time.Minute
		if touch {
			st.seen = time.Now()
		}
		deviceMu.Unlock()
		if touch {
			_, _ = g.Model("kid_device").Ctx(ctx).Where("jti", jti).Data(g.Map{"seen_on": time.Now().Unix()}).Update()
		}
		return ok, nil
	}
	deviceMu.Unlock()
	n, err := g.Model("kid_device").Ctx(ctx).Where("jti", jti).Where("revoked", 0).WhereGT("expire_on", time.Now().Unix()).Count()
	if err != nil {
		return false, err
	}
	ok := n > 0
	deviceMu.Lock()
	if st == nil {
		st = &deviceState{}
		deviceCache[jti] = st
	}
	st.ok, st.checked = ok, time.Now()
	touch := ok && time.Since(st.seen) > 10*time.Minute
	if touch {
		st.seen = time.Now()
	}
	deviceMu.Unlock()
	if touch {
		_, _ = g.Model("kid_device").Ctx(ctx).Where("jti", jti).Data(g.Map{"seen_on": time.Now().Unix()}).Update()
	}
	return ok, nil
}

// ForgetDevice 吊销后马上生效（不用等缓存过期）
func ForgetDevice(jti string) {
	deviceMu.Lock()
	delete(deviceCache, jti)
	deviceMu.Unlock()
}
