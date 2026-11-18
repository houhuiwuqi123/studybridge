package resp

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"sync"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"
)

// ---------------------------------------------------------------- 后台任务
// 调大模型、第三方接口这类可能要几十秒到几分钟的活，不能占着一个请求一直等：
//   Async(h) 包起来的接口，2 秒内做完就照常返回；做不完先回 {async: true, job_id}，活在后台接着干，
//   前端请求层（src/utils/request.ts）看到 job_id 会自己去轮询 job/status 拿结果，调用的地方不用改。
//   后台干活用的是脱离请求的 context：用户关掉页面、切到别的页面，活照样干完、结果照样存下来。

// asyncWait 先等这么久，做完了就直接返回（短任务不用多走一趟轮询）
const asyncWait = 2 * time.Second

// jobKeep 做完的任务结果留多久（前端来取）
const jobKeep = 30 * time.Minute

type job struct {
	id, owner   string
	done, total int
	finished    bool
	data        any
	err         error
	at          time.Time
}

var (
	jobsMu sync.Mutex
	jobs   = map[string]*job{}
)

// OwnerOf 返回当前登录者的标识（account 包启动时设置）；任务只给发起它的人看
var OwnerOf = func(r *ghttp.Request) string { return "" }

type jobKey struct{}

// Progress 在后台任务里报告进度（不在后台任务里调用也没关系）
func Progress(ctx context.Context, done, total int) {
	j, _ := ctx.Value(jobKey{}).(*job)
	if j == nil {
		return
	}
	jobsMu.Lock()
	j.done, j.total = done, total
	jobsMu.Unlock()
}

// Async 把一个可能很慢的处理函数变成后台任务
func Async(h Handler) Handler {
	return func(r *ghttp.Request) (any, error) {
		// 先把参数都读出来，并换成不会随请求结束而取消的 context（登录信息等 ctx 值还在）
		r.GetRequestMap()
		b := make([]byte, 12)
		_, _ = rand.Read(b)
		j := &job{id: hex.EncodeToString(b), owner: OwnerOf(r), at: time.Now()}
		r.Request = r.Request.WithContext(context.WithValue(context.WithoutCancel(r.Context()), jobKey{}, j))
		finished := make(chan struct{})
		jobsMu.Lock()
		gcJobs()
		jobs[j.id] = j
		jobsMu.Unlock()
		go func() {
			defer close(finished)
			var data any
			var err error
			func() {
				defer func() {
					if p := recover(); p != nil {
						g.Log().Errorf(r.Context(), "后台任务 %s 出错：%v", r.URL.Path, p)
						err = errors.New("后台任务出错")
					}
				}()
				data, err = h(r)
			}()
			jobsMu.Lock()
			j.data, j.err, j.finished, j.at = data, err, true, time.Now()
			jobsMu.Unlock()
		}()
		select {
		case <-finished:
			jobsMu.Lock()
			delete(jobs, j.id)
			jobsMu.Unlock()
			return j.data, j.err
		case <-time.After(asyncWait):
			return g.Map{"async": true, "job_id": j.id}, nil
		}
	}
}

// gcJobs 清掉早就做完、没人来取的结果（调用方持有锁）
func gcJobs() {
	for id, j := range jobs {
		if j.finished && time.Since(j.at) > jobKeep {
			delete(jobs, id)
		}
	}
}

// JobStatus GET job/status?id → {status: running|done|failed, done, total, data?, msg?}
func JobStatus(r *ghttp.Request) (any, error) {
	id := r.Get("id").String()
	jobsMu.Lock()
	defer jobsMu.Unlock()
	j := jobs[id]
	if j == nil || j.owner != OwnerOf(r) {
		return nil, Fail("这个任务找不到了（可能已经过期），请刷新页面看看结果")
	}
	if !j.finished {
		return g.Map{"status": "running", "done": j.done, "total": j.total}, nil
	}
	if j.err != nil {
		msg := "服务器开小差了，请稍后再试"
		code := CodeFail
		var be *Error
		if errors.As(j.err, &be) {
			msg, code = be.Msg, be.Code
		} else {
			g.Log().Error(r.Context(), "后台任务失败：", j.err)
		}
		return g.Map{"status": "failed", "code": code, "msg": msg}, nil
	}
	return g.Map{"status": "done", "data": j.data}, nil
}

// Running 现在有几个后台任务在跑（服务监控用）
func Running() int {
	jobsMu.Lock()
	defer jobsMu.Unlock()
	n := 0
	for _, j := range jobs {
		if !j.finished {
			n++
		}
	}
	return n
}
