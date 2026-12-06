package controller

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net"
	"sync"
	"time"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/library/store"
	"studybridge/internal/library/token"
	"studybridge/internal/service/account"
)

// 孩子端的体验账号：没登录的设备第一次打开，自动领一个“体验孩子”（没有家长、family_child.guest = 1）、
// 它的孩子账号和这台设备的长期凭证，所有功能都能用，记录存在服务器上。
// 以后家长在这台设备上登录、把设备设置给自己的孩子时，可以把体验期间的记录并到那个孩子名下（DeviceBind 的 merge_guest）。
// 长期不用的体验账号（guestIdleDays 天）每天清理一次。

const (
	guestUserPrefix  = "guest" // 体验孩子的账号名前缀：guest<孩子id>-<6位十六进制>（后台用户列表按 guestUserPattern 不显示）
	guestUserPattern = "^guest[0-9]+-[0-9a-f]{6}$"
	guestPerIPPerDay = 10
	guestPerDay      = 1000 // 全站一天最多建多少个（防止换着 IP 刷）
	guestIdleDays    = 180
)

var guestLimit = struct {
	sync.Mutex
	at  map[string][]time.Time
	all []time.Time
}{at: map[string][]time.Time{}}

// guestKey 限流按什么算：IPv4 按地址，IPv6 按 /64（一户人家通常分到一整段，换地址绕不过去）
func guestKey(ip string) string {
	if p := net.ParseIP(ip); p != nil && p.To4() == nil && len(p) == net.IPv6len {
		return net.IP(append(p[:8:8], make([]byte, 8)...)).String() + "/64"
	}
	return ip
}

// guestAllowed 同一个 IP 一天最多建 guestPerIPPerDay 个体验账号（一家人几台平板够用，防止被刷），全站一天最多 guestPerDay 个。
// 计数只在内存里（重启清零），够挡住随手刷
func guestAllowed(ip string) bool {
	ip = guestKey(ip)
	guestLimit.Lock()
	defer guestLimit.Unlock()
	cut := time.Now().Add(-24 * time.Hour)
	all := guestLimit.all[:0]
	for _, t := range guestLimit.all {
		if t.After(cut) {
			all = append(all, t)
		}
	}
	guestLimit.all = all
	if len(all) >= guestPerDay {
		return false
	}
	keep := guestLimit.at[ip][:0]
	for _, t := range guestLimit.at[ip] {
		if t.After(cut) {
			keep = append(keep, t)
		}
	}
	if len(keep) >= guestPerIPPerDay {
		guestLimit.at[ip] = keep
		return false
	}
	guestLimit.at[ip] = append(keep, time.Now())
	guestLimit.all = append(guestLimit.all, time.Now())
	if len(guestLimit.at) > 10000 { // 别无限长：太多了就清掉旧的
		for k, v := range guestLimit.at {
			if len(v) == 0 || v[len(v)-1].Before(cut) {
				delete(guestLimit.at, k)
			}
		}
	}
	return true
}

// KidGuest POST auth/guest：没登录的孩子端设备领一个体验账号，返回设备凭证（和 DeviceBind 一样的格式）
func KidGuest(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if !guestAllowed(peerIP(r)) {
		return nil, resp.Fail("今天建的体验账号太多了，请爸爸妈妈在右上角“登录”后再用")
	}
	now := time.Now().Unix()
	id, err := g.Model("family_child").Ctx(ctx).Data(g.Map{
		"name": "小读者", "nickname": "小读者", "avatar": "🐣", "grade": 0, "interests": "[]", "status": 1, "guest": 1, "created_on": now,
	}).InsertAndGetId()
	if err != nil {
		return nil, err
	}
	var c *account.Child
	if err := g.Model("family_child").Ctx(ctx).Where("id", id).Scan(&c); err != nil || c == nil {
		return nil, fmt.Errorf("体验账号建好后读不到: %v", err)
	}
	if c.SysUserId, err = autoChildAccount(ctx, c); err != nil {
		return nil, err
	}
	tk, exp, err := issueDeviceToken(ctx, c, "体验设备", 0)
	if err != nil {
		return nil, err
	}
	return g.Map{"token": tk, "expire": exp, "child": g.Map{"id": c.Id, "name": c.Name, "nickname": c.Nickname, "avatar": c.Avatar, "grade": c.Grade, "guest": true}}, nil
}

// KidGuestGrade POST kid/guest/grade {grade}：体验孩子自己选年级（课本按年级从课程库里取）
func KidGuestGrade(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	s := account.Current(r)
	if s == nil || !s.IsChild() {
		return nil, resp.Fail("只有体验账号能在这里选年级，请爸爸妈妈在后台的孩子档案里改")
	}
	grade := r.Get("grade").Int()
	if grade < 1 || grade > 9 {
		return nil, resp.Fail("年级是 1~9")
	}
	res, err := g.Model("family_child").Ctx(ctx).Where("id", s.Member.Id).Where("guest", 1).Data(g.Map{"grade": grade}).Update()
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		// 年级没变也算成功；不是体验孩子才报错
		if cnt, _ := g.Model("family_child").Ctx(ctx).Where("id", s.Member.Id).Where("guest", 1).Count(); cnt == 0 {
			return nil, resp.Fail("只有体验账号能在这里选年级，请爸爸妈妈在后台的孩子档案里改")
		}
	}
	return nil, nil
}

// GuestAiGuard 体验账号每天调大模型（聊天、出题、讲一讲、画图……）最多 app.guestAiPerDay 次（默认 50），按 ai_log 里记在它名下的数；
// 不是体验账号（家长、登录了的孩子、后台任务）不限。启动时设给 llm.Guard
func GuestAiGuard(ctx context.Context) (int64, error) {
	r := ghttp.RequestFromCtx(ctx)
	if r == nil {
		return 0, nil
	}
	s := account.Current(r)
	if s == nil || !s.IsChild() {
		return 0, nil
	}
	if n, err := g.Model("family_child").Ctx(ctx).Where("id", s.Member.Id).Where("guest", 1).Count(); err != nil || n == 0 {
		return 0, nil
	}
	limit := g.Cfg().MustGet(ctx, "app.guestAiPerDay", 50).Int()
	y, m, d := time.Now().Date()
	today := time.Date(y, m, d, 0, 0, 0, 0, time.Local).Unix()
	used, err := g.Model("ai_log").Ctx(ctx).Where("child_id", s.Member.Id).WhereGTE("created_on", today).Count()
	if err != nil {
		return 0, err
	}
	if used >= limit {
		return 0, resp.Fail("体验账号今天的 AI 次数用完啦，明天再来；请爸爸妈妈登录后就不限次数")
	}
	return s.Member.Id, nil
}

// issueDeviceToken 给孩子账号签一张设备长期凭证并记到 kid_device（by：谁设置的，体验账号是 0）
func issueDeviceToken(ctx context.Context, c *account.Child, name string, by int64) (string, int64, error) {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	jti := hex.EncodeToString(b)
	tk, exp, err := token.IssueDevice(ctx, c.SysUserId, jti, deviceDays)
	if err != nil {
		return "", 0, err
	}
	now := time.Now().Unix()
	if _, err := g.Model("kid_device").Ctx(ctx).Data(g.Map{"jti": jti, "child_id": c.Id, "user_id": c.SysUserId, "name": name, "created_by": by, "created_on": now, "expire_on": exp, "seen_on": now}).Insert(); err != nil {
		return "", 0, err
	}
	return tk, exp, nil
}

// guestOfToken 体验设备的凭证 → 体验孩子 id（不是体验账号返回 0）
func guestOfToken(ctx context.Context, tk string) int64 {
	if tk == "" {
		return 0
	}
	uid, _, err := token.ParseFull(ctx, tk)
	if err != nil || uid <= 0 {
		return 0
	}
	v, _ := g.Model("family_child").Ctx(ctx).Where("sys_user_id", uid).Where("guest", 1).Value("id")
	if v == nil {
		return 0
	}
	return v.Int64()
}

// childTables 业务库里带 child_id 字段的表（合并、清理体验账号时逐个处理；孩子设备、家长关系单独处理）
func childTables(ctx context.Context) ([]string, error) {
	arr, err := g.DB().GetArray(ctx, "SELECT table_name FROM information_schema.columns WHERE table_schema = DATABASE() AND column_name = 'child_id'")
	if err != nil {
		return nil, err
	}
	var out []string
	for _, v := range arr {
		t := v.String()
		if t == "kid_device" || t == "family_parent_child" {
			continue
		}
		out = append(out, t)
	}
	return out, nil
}

// mergeGuest 把体验孩子的记录并到真正的孩子名下（childUser：真孩子的账号 id，助手聊天记录按账号存）：
// 冲突（同一颗星、同一天……）以真正孩子已有的为准；积分加过去、最长连续天数取大的；然后删掉体验孩子
func mergeGuest(ctx context.Context, guestID, childID, childUser int64) error {
	if guestID <= 0 || guestID == childID {
		return nil
	}
	tables, err := childTables(ctx)
	if err != nil {
		return err
	}
	var uid int64
	err = g.DB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		row, err := tx.Model("family_child").Ctx(ctx).Where("id", guestID).Where("guest", 1).One()
		if err != nil || row.IsEmpty() {
			return err
		}
		uid = row["sys_user_id"].Int64()
		for _, t := range tables {
			if _, err := tx.Exec(fmt.Sprintf("UPDATE IGNORE `%s` SET child_id = ? WHERE child_id = ?", t), childID, guestID); err != nil {
				return fmt.Errorf("合并 %s: %w", t, err)
			}
			if _, err := tx.Exec(fmt.Sprintf("DELETE FROM `%s` WHERE child_id = ?", t), guestID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec("UPDATE family_child SET points = points + ?, max_streak = GREATEST(max_streak, ?) WHERE id = ?", row["points"].Int(), row["max_streak"].Int(), childID); err != nil {
			return err
		}
		// 和学习助手的聊天按账号存
		if uid > 0 && childUser > 0 {
			if _, err := tx.Model("assistant_chat").Ctx(ctx).Where("user_id", uid).Data(g.Map{"user_id": childUser}).Update(); err != nil {
				return err
			}
		}
		if _, err := tx.Model("kid_device").Ctx(ctx).Where("child_id", guestID).Delete(); err != nil {
			return err
		}
		_, err = tx.Model("family_child").Ctx(ctx).Where("id", guestID).Delete()
		return err
	})
	if err != nil {
		return err
	}
	dropChildUser(ctx, uid)
	return nil
}

// removeGuest 删掉一个体验孩子和它的全部记录
func removeGuest(ctx context.Context, guestID int64, tables []string) error {
	var uid int64
	err := g.DB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		v, err := tx.Model("family_child").Ctx(ctx).Where("id", guestID).Where("guest", 1).Value("sys_user_id")
		if err != nil || v == nil {
			return err
		}
		uid = v.Int64()
		for _, t := range tables {
			if _, err := tx.Exec(fmt.Sprintf("DELETE FROM `%s` WHERE child_id = ?", t), guestID); err != nil {
				return err
			}
		}
		if uid > 0 {
			if _, err := tx.Exec("DELETE m FROM assistant_message m JOIN assistant_chat c ON c.id = m.chat_id WHERE c.user_id = ?", uid); err != nil {
				return err
			}
			if _, err := tx.Model("assistant_chat").Ctx(ctx).Where("user_id", uid).Delete(); err != nil {
				return err
			}
		}
		if _, err := tx.Model("kid_device").Ctx(ctx).Where("child_id", guestID).Delete(); err != nil {
			return err
		}
		_, err = tx.Model("family_child").Ctx(ctx).Where("id", guestID).Delete()
		return err
	})
	if err != nil {
		return err
	}
	dropChildUser(ctx, uid)
	return nil
}

func dropChildUser(ctx context.Context, uid int64) {
	if uid <= 0 {
		return
	}
	_, _ = store.Sys("sys_user_role").Ctx(ctx).Where("user_id", uid).Delete()
	_, _ = store.Sys("sys_user").Ctx(ctx).Where("id", uid).Delete()
}

// CleanupGuests 清理 guestIdleDays 天没用过的体验账号（建得早、设备也很久没打开）；返回清掉几个
func CleanupGuests(ctx context.Context) (int, error) {
	cut := time.Now().AddDate(0, 0, -guestIdleDays).Unix()
	ids, err := g.DB().GetArray(ctx, `SELECT c.id FROM family_child c WHERE c.guest = 1 AND c.created_on < ?
		AND NOT EXISTS (SELECT 1 FROM kid_device d WHERE d.child_id = c.id AND d.seen_on >= ?) LIMIT 500`, cut, cut)
	if err != nil || len(ids) == 0 {
		return 0, err
	}
	tables, err := childTables(ctx)
	if err != nil {
		return 0, err
	}
	// 一个删不掉记下来接着删别的，不让一个坏数据卡住整批
	n := 0
	for _, v := range ids {
		if err := removeGuest(ctx, v.Int64(), tables); err != nil {
			g.Log().Warning(ctx, "清理体验账号", v.Int64(), "失败:", err)
			continue
		}
		n++
	}
	return n, nil
}
