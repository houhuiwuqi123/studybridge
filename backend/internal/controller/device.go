package controller

import (
	"crypto/rand"
	"encoding/hex"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/library/token"
	"studybridge/internal/service/account"
)

// 孩子端设备（记住孩子）：家长在平板上登录一次、选好孩子，这台设备换到一张代表孩子账号的长期凭证，以后打开直接进书屋

const deviceDays = 365

type deviceRow struct {
	Id        int64  `json:"id"`
	ChildId   int64  `json:"child_id"`
	Name      string `json:"name"`
	CreatedOn int64  `json:"created_on"`
	ExpireOn  int64  `json:"expire_on"`
	SeenOn    int64  `json:"seen_on"`
	Revoked   int    `json:"revoked"`
}

// DeviceBind POST auth/device/bind：child_id、name（设备名）；返回孩子账号的长期凭证。
// 孩子要有自己的登录账号（家长账号的凭证不放在孩子的设备上）
func DeviceBind(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	// 只有家长能给设备发孩子的凭证（孩子自己的凭证不能再签一张）
	if err := parentOnly(r, "请爸爸妈妈来设置这台设备"); err != nil {
		return nil, err
	}
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	if c.SysUserId <= 0 {
		return nil, resp.Fail("这个孩子还没有自己的登录账号：请先在管理后台「家庭设置」里给孩子开一个账号")
	}
	if n, err := g.DB().Model("family_child").Ctx(ctx).Where("id", c.Id).Where("status", 1).Count(); err != nil {
		return nil, err
	} else if n == 0 {
		return nil, resp.Fail("这个孩子的账号已停用")
	}
	name := strings.TrimSpace(r.Get("name").String())
	if name == "" {
		name = "孩子的设备"
	}
	if len([]rune(name)) > 40 {
		name = string([]rune(name)[:40])
	}
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	jti := hex.EncodeToString(b)
	tk, exp, err := token.IssueDevice(ctx, c.SysUserId, jti, deviceDays)
	if err != nil {
		return nil, err
	}
	var by int64
	if s := account.Current(r); s != nil && s.User != nil {
		by = s.User.Id
	}
	now := time.Now().Unix()
	if _, err := g.Model("kid_device").Ctx(ctx).Data(g.Map{"jti": jti, "child_id": c.Id, "user_id": c.SysUserId, "name": name, "created_by": by, "created_on": now, "expire_on": exp, "seen_on": now}).Insert(); err != nil {
		return nil, err
	}
	return g.Map{"token": tk, "expire": exp, "child": g.Map{"id": c.Id, "name": c.Name, "nickname": c.Nickname, "avatar": c.Avatar, "grade": c.Grade}}, nil
}

// DeviceList GET auth/device/list?child_id=：这个孩子绑定过的设备
func DeviceList(r *ghttp.Request) (any, error) {
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	var rows []deviceRow
	if err := g.Model("kid_device").Ctx(r.Context()).Where("child_id", c.Id).OrderDesc("id").Limit(50).Scan(&rows); err != nil {
		return nil, err
	}
	if rows == nil {
		rows = []deviceRow{}
	}
	return rows, nil
}

// DeviceRevoke POST auth/device/revoke：id（家长吊销某台设备）；不传 id = 这台设备自己解除绑定
func DeviceRevoke(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	m := g.Model("kid_device").Ctx(ctx)
	if id := r.Get("id").Int64(); id > 0 {
		if err := parentOnly(r, "请爸爸妈妈来解除绑定"); err != nil {
			return nil, err
		}
		var d *deviceRow
		if err := g.Model("kid_device").Ctx(ctx).Where("id", id).Scan(&d); err != nil {
			return nil, err
		}
		if d == nil {
			return nil, resp.Fail("这台设备不存在")
		}
		if _, err := account.ChildOr404(r, d.ChildId); err != nil {
			return nil, err
		}
		m = m.Where("id", id)
	} else {
		raw := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		_, jti, err := token.ParseFull(ctx, raw)
		if err != nil || jti == "" {
			return nil, resp.Fail("这不是绑定过的设备")
		}
		m = m.Where("jti", jti)
	}
	var jtis []string
	if vals, err := m.Clone().Fields("jti").Array(); err == nil {
		for _, v := range vals {
			jtis = append(jtis, v.String())
		}
	}
	if _, err := m.Data(g.Map{"revoked": 1}).Update(); err != nil {
		return nil, err
	}
	for _, j := range jtis {
		account.ForgetDevice(j)
	}
	return nil, nil
}
