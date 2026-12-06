package controller

import (
	"context"
	"fmt"
	"net"
	"strings"
	"sync"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"
	"golang.org/x/crypto/bcrypt"

	"studybridge/internal/library/store"
)

// 登录防猜密码：同一个来源猜同一个账号连错 5 次，或同一个来源一共连错 20 次，锁 15 分钟；登录成功就清掉这个账号的计数
// 计数放在内存里（单进程部署够用；重启清零）
const (
	loginWindow      = 15 * time.Minute
	loginMaxPerUser  = 5
	loginMaxPerIP    = 20
	loginSweepEvery  = 10 * time.Minute
	defaultAdminPass = "admin123"
)

type loginFails struct {
	n     int
	first time.Time
}

var (
	loginMu    sync.Mutex
	loginTable = map[string]*loginFails{}
	loginSwept time.Time
)

// peerIP 计数用的来源地址：不信请求自己带的 X-Forwarded-For（可以随便伪造，换一个就绕过了限制）
// 只有从本机来的请求（本机 Nginx 转发）才用 X-Real-IP——Nginx 反代必须配 proxy_set_header X-Real-IP $remote_addr; 覆盖它，
// 否则访客自己带的 X-Real-IP 会原样到这里（能绕过登录锁定和体验账号限流）；不配时所有人都算 127.0.0.1（共用一个计数）
func peerIP(r *ghttp.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		if real := strings.TrimSpace(r.Header.Get("X-Real-IP")); real != "" {
			return real
		}
	}
	return host
}

func loginKeys(ip, username string) (user, all string) {
	return ip + "|" + strings.ToLower(username), ip + "|*"
}

// loginLocked 还被锁着就返回要等多久
func loginLocked(ip, username string) time.Duration {
	loginMu.Lock()
	defer loginMu.Unlock()
	now := time.Now()
	if now.Sub(loginSwept) > loginSweepEvery {
		for k, f := range loginTable {
			if now.Sub(f.first) > loginWindow {
				delete(loginTable, k)
			}
		}
		loginSwept = now
	}
	ku, ka := loginKeys(ip, username)
	var wait time.Duration
	for k, max := range map[string]int{ku: loginMaxPerUser, ka: loginMaxPerIP} {
		f := loginTable[k]
		if f == nil || now.Sub(f.first) > loginWindow {
			continue
		}
		if f.n >= max {
			wait = maxDur(wait, loginWindow-now.Sub(f.first))
		}
	}
	return wait
}

func loginFailed(ip, username string) {
	loginMu.Lock()
	defer loginMu.Unlock()
	now := time.Now()
	ku, ka := loginKeys(ip, username)
	for _, k := range []string{ku, ka} {
		f := loginTable[k]
		if f == nil || now.Sub(f.first) > loginWindow {
			f = &loginFails{first: now}
			loginTable[k] = f
		}
		f.n++
	}
}

func loginSucceeded(ip, username string) {
	loginMu.Lock()
	defer loginMu.Unlock()
	ku, _ := loginKeys(ip, username)
	delete(loginTable, ku)
}

func lockedMsg(d time.Duration) string {
	return fmt.Sprintf("密码错误次数太多，请 %d 分钟后再试", int(d.Minutes())+1)
}

func maxDur(a, b time.Duration) time.Duration {
	if a > b {
		return a
	}
	return b
}

// WarnDefaultAdmin 启动时检查：admin 还在用初始密码 admin123 就在日志里提醒（公网部署前一定要改）
func WarnDefaultAdmin(ctx context.Context) {
	v, err := store.Sys("sys_user").Ctx(ctx).Where("username", "admin").Value("password")
	if err != nil || v.IsEmpty() {
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(v.String()), []byte(defaultAdminPass)) == nil {
		g.Log().Warning(ctx, "⚠ 管理员 admin 还在用初始密码 admin123：上线前请登录后台在“个人中心”改掉")
	}
}
