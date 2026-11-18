// Package monitor 服务监控：服务器（CPU、内存、磁盘）、本服务进程，以及各依赖服务的状态
package monitor

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/disk"
	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/mem"
	"github.com/shirou/gopsutil/v4/process"

	"studybridge/internal/library/store"
	"studybridge/internal/service/course"
	"studybridge/internal/service/room"
)

// StartedAt 服务启动时间
var StartedAt = time.Now()

// Service 一项服务的状态：ok 正常 / warn 有问题但能用 / down 不可用 / off 没配置
type Service struct {
	Key       string `json:"key"`
	Name      string `json:"name"`
	Status    string `json:"status"`
	LatencyMs int64  `json:"latency_ms"`
	Detail    string `json:"detail"`
	Info      []KV   `json:"info"`
}

type KV struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

func kv(label string, value any) KV { return KV{label, fmt.Sprint(value)} }

// Snapshot 一次检查的结果
func Snapshot(ctx context.Context) g.Map {
	return g.Map{"server": serverInfo(ctx), "services": services(ctx), "checked_on": time.Now().Unix()}
}

func serverInfo(ctx context.Context) g.Map {
	out := g.Map{"go_version": runtime.Version(), "pid": os.Getpid(), "started_on": StartedAt.Unix(), "app_uptime": int64(time.Since(StartedAt).Seconds()), "cpus": runtime.NumCPU()}
	if h, err := host.InfoWithContext(ctx); err == nil {
		out["hostname"], out["os"], out["platform"], out["uptime"] = h.Hostname, h.OS, strings.TrimSpace(h.Platform+" "+h.PlatformVersion), h.Uptime
	}
	out["arch"] = runtime.GOARCH
	if infos, err := cpu.InfoWithContext(ctx); err == nil && len(infos) > 0 {
		out["cpu_model"] = strings.TrimSpace(infos[0].ModelName)
	}
	if p, err := cpu.PercentWithContext(ctx, 300*time.Millisecond, false); err == nil && len(p) > 0 {
		out["cpu_percent"] = round1(p[0])
	}
	if v, err := mem.VirtualMemoryWithContext(ctx); err == nil {
		out["mem"] = g.Map{"total": v.Total, "used": v.Used, "percent": round1(v.UsedPercent)}
	}
	wd, _ := os.Getwd()
	root := filepath.VolumeName(wd) + string(filepath.Separator)
	if filepath.VolumeName(wd) == "" {
		root = "/"
	}
	if d, err := disk.UsageWithContext(ctx, root); err == nil {
		out["disk"] = g.Map{"path": root, "total": d.Total, "used": d.Used, "percent": round1(d.UsedPercent)}
	}
	if p, err := process.NewProcessWithContext(ctx, int32(os.Getpid())); err == nil {
		pm := g.Map{"goroutines": runtime.NumGoroutine()}
		if m, err := p.MemoryInfoWithContext(ctx); err == nil {
			pm["rss"] = m.RSS
		}
		if c, err := p.CPUPercentWithContext(ctx); err == nil {
			pm["cpu_percent"] = round1(c)
		}
		out["process"] = pm
	}
	return out
}

func round1(f float64) float64 { return float64(int64(f*10+0.5)) / 10 }

func services(ctx context.Context) []Service {
	list := []Service{{Key: "api", Name: "后端接口", Status: "ok", Detail: "Go + GoFrame，监听 " + g.Cfg().MustGet(ctx, "server.address", ":8000").String(),
		Info: []KV{kv("已运行", (time.Since(StartedAt) / time.Second * time.Second).String()), kv("Go", runtime.Version())}}}
	list = append(list, mysql(ctx, "mysql", "业务库（MySQL）", g.DB()))
	if store.SysDB() != g.DB() {
		list = append(list, mysql(ctx, "mysql_admin", "后台库（MySQL）", store.SysDB()))
	}
	list = append(list, redis(ctx), llmStatus(ctx), rooms(), contentQueue(), storage(ctx))
	for i := range list {
		if list[i].Info == nil {
			list[i].Info = []KV{}
		}
	}
	return list
}

func mysql(ctx context.Context, key, name string, db gdb.DB) Service {
	s := Service{Key: key, Name: name}
	cfg := db.GetConfig()
	s.Info = append(s.Info, kv("地址", cfg.Host+":"+cfg.Port), kv("库名", cfg.Name))
	t := time.Now()
	if err := db.PingMaster(); err != nil {
		s.Status, s.Detail = "down", "连不上："+err.Error()
		return s
	}
	s.LatencyMs = time.Since(t).Milliseconds()
	s.Status = "ok"
	if v, err := db.GetValue(ctx, "SELECT VERSION()"); err == nil {
		s.Info = append(s.Info, kv("版本", v.String()))
	}
	if r, err := db.GetOne(ctx, "SHOW GLOBAL STATUS LIKE 'Threads_connected'"); err == nil && !r.IsEmpty() {
		s.Info = append(s.Info, kv("当前连接", r["Value"].String()))
	}
	if r, err := db.GetOne(ctx, "SELECT COUNT(*) n, ROUND(SUM(data_length + index_length) / 1048576, 1) mb FROM information_schema.tables WHERE table_schema = ?", cfg.Name); err == nil && !r.IsEmpty() {
		s.Info = append(s.Info, kv("表", r["n"].String()+" 张"), kv("占用", r["mb"].String()+" MB"))
	}
	s.Detail = fmt.Sprintf("响应 %d ms", s.LatencyMs)
	if s.LatencyMs > 200 {
		s.Status, s.Detail = "warn", fmt.Sprintf("响应偏慢（%d ms）", s.LatencyMs)
	}
	return s
}

// redis 用 RESP 协议直接问一声 PING（目前系统没有用到 Redis，配置了才检查）
func redis(ctx context.Context) Service {
	s := Service{Key: "redis", Name: "Redis"}
	addr := g.Cfg().MustGet(ctx, "redis.default.address").String()
	if addr == "" {
		s.Status, s.Detail = "off", "没有配置"
		return s
	}
	s.Info = append(s.Info, kv("地址", addr), kv("用途", "预留：多实例部署时给组队房间做广播"))
	t := time.Now()
	conn, err := net.DialTimeout("tcp", addr, 2*time.Second)
	if err != nil {
		s.Status, s.Detail = "down", "连不上："+err.Error()
		return s
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(3 * time.Second))
	rd := bufio.NewReader(conn)
	cmd := func(args ...string) (string, error) {
		var b strings.Builder
		fmt.Fprintf(&b, "*%d\r\n", len(args))
		for _, a := range args {
			fmt.Fprintf(&b, "$%d\r\n%s\r\n", len(a), a)
		}
		if _, err := conn.Write([]byte(b.String())); err != nil {
			return "", err
		}
		line, err := rd.ReadString('\n')
		if err != nil {
			return "", err
		}
		line = strings.TrimRight(line, "\r\n")
		if strings.HasPrefix(line, "-") {
			return "", fmt.Errorf("%s", strings.TrimPrefix(line, "-"))
		}
		if strings.HasPrefix(line, "$") {
			var n int
			fmt.Sscanf(line[1:], "%d", &n)
			if n < 0 {
				return "", nil
			}
			buf := make([]byte, n+2)
			if _, err := io.ReadFull(rd, buf); err != nil {
				return "", err
			}
			return string(buf[:n]), nil
		}
		return line, nil
	}
	if pass := g.Cfg().MustGet(ctx, "redis.default.pass").String(); pass != "" {
		if _, err := cmd("AUTH", pass); err != nil {
			s.Status, s.Detail = "down", "密码不对："+err.Error()
			return s
		}
	}
	pong, err := cmd("PING")
	if err != nil || pong != "+PONG" {
		s.Status, s.Detail = "down", fmt.Sprint("PING 没有回应：", err)
		return s
	}
	s.LatencyMs = time.Since(t).Milliseconds()
	s.Status, s.Detail = "ok", fmt.Sprintf("响应 %d ms", s.LatencyMs)
	if info, err := cmd("INFO", "server"); err == nil {
		for _, l := range strings.Split(info, "\n") {
			if v, ok := strings.CutPrefix(strings.TrimSpace(l), "redis_version:"); ok {
				s.Info = append(s.Info, kv("版本", v))
			}
		}
	}
	return s
}

// llmStatus 大模型：配置了几个、默认哪个、最近 24 小时的调用和失败
func llmStatus(ctx context.Context) Service {
	s := Service{Key: "llm", Name: "大模型"}
	rows, err := g.Model("ai_provider").Ctx(ctx).Fields("name, vendor, model, is_default").Where("status", 1).OrderDesc("is_default").All()
	if err != nil {
		s.Status, s.Detail = "down", err.Error()
		return s
	}
	if len(rows) == 0 {
		s.Status, s.Detail = "off", "还没有配置可用的大模型（在「AI 模型管理」里添加），用到 AI 的地方会退回模板 / 规则"
		return s
	}
	var names []string
	for _, r := range rows {
		n := r["name"].String() + "（" + r["model"].String() + "）"
		if r["is_default"].Int() == 1 {
			n += " 默认"
		}
		names = append(names, n)
	}
	s.Info = append(s.Info, kv("已启用", strings.Join(names, "、")))
	since := time.Now().Add(-24 * time.Hour).Unix()
	r, err := g.Model("ai_log").Ctx(ctx).Fields("COUNT(*) total, COALESCE(SUM(ok = 0), 0) failed, COALESCE(ROUND(AVG(ms)), 0) ms").WhereGTE("created_on", since).One()
	if err == nil && !r.IsEmpty() {
		total, failed := r["total"].Int(), r["failed"].Int()
		s.Info = append(s.Info, kv("24 小时调用", total), kv("失败", failed), kv("平均用时", r["ms"].String()+" ms"))
		s.Status, s.Detail = "ok", fmt.Sprintf("最近 24 小时调用 %d 次", total)
		if total == 0 {
			s.Detail = "最近 24 小时没有调用"
		}
		if total > 0 && failed*2 > total {
			s.Status = "warn"
		}
		if failed > 0 {
			if e, _ := g.Model("ai_log").Ctx(ctx).Where("ok", 0).OrderDesc("id").Value("error"); e.String() != "" {
				s.Info = append(s.Info, kv("最近一次错误", e.String()))
			}
		}
	}
	return s
}

func rooms() Service {
	n, people := room.Default.Stats()
	return Service{Key: "rooms", Name: "组队房间（WebSocket）", Status: "ok", Detail: fmt.Sprintf("%d 个房间在线，%d 人", n, people), Info: []KV{kv("房间", n), kv("在线", people)}}
}

func contentQueue() Service {
	n := course.QueueLen()
	s := Service{Key: "content_queue", Name: "学习页整理队列", Status: "ok", Detail: "空闲", Info: []KV{kv("排队中", n)}}
	if n > 0 {
		s.Detail = fmt.Sprintf("%d 课在排队", n)
	}
	if n > 50 {
		s.Status = "warn"
	}
	return s
}

func storage(ctx context.Context) Service {
	dir := g.Cfg().MustGet(ctx, "app.storagePath", "storage").String()
	abs, _ := filepath.Abs(dir)
	s := Service{Key: "storage", Name: "文件存储", Info: []KV{kv("目录", abs)}}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		s.Status, s.Detail = "down", "目录不能创建："+err.Error()
		return s
	}
	probe := filepath.Join(dir, ".probe")
	if err := os.WriteFile(probe, []byte("ok"), 0o644); err != nil {
		s.Status, s.Detail = "down", "目录不能写入："+err.Error()
		return s
	}
	_ = os.Remove(probe)
	var size int64
	files := 0
	_ = filepath.Walk(dir, func(_ string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			size += info.Size()
			files++
		}
		return nil
	})
	s.Status, s.Detail = "ok", fmt.Sprintf("%d 个文件，%.1f MB", files, float64(size)/1048576)
	s.Info = append(s.Info, kv("文件", files), kv("占用", fmt.Sprintf("%.1f MB", float64(size)/1048576)))
	return s
}
