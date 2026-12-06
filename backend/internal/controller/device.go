package controller

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"strings"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/library/store"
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

// autoChildAccount 给孩子自动建账号（账号名 kid<孩子id>-<随机>，体验孩子是 guest<id>-<随机>；随机密码），写回 family_child.sys_user_id
func autoChildAccount(ctx context.Context, c *account.Child) (int64, error) {
	b := make([]byte, 18)
	_, _ = rand.Read(b)
	nick := c.Nickname
	if nick == "" {
		nick = c.Name
	}
	prefix := "kid"
	if c.Guest == 1 {
		prefix = guestUserPrefix
	}
	username := fmt.Sprintf("%s%d-%s", prefix, c.Id, hex.EncodeToString(b[:3]))
	id, err := createAccount(ctx, username, hex.EncodeToString(b[3:]), nick, "child")
	if err != nil {
		return 0, err
	}
	// 只在还没有账号时写回（两台设备同时设置，以先写的为准，另一个多建的账号删掉）
	res, err := g.Model("family_child").Ctx(ctx).Where("id", c.Id).Where("sys_user_id", 0).Data(g.Map{"sys_user_id": id}).Update()
	if err != nil {
		return 0, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		_, _ = store.Sys("sys_user_role").Ctx(ctx).Where("user_id", id).Delete()
		_, _ = store.Sys("sys_user").Ctx(ctx).Where("id", id).Delete()
		v, err := g.Model("family_child").Ctx(ctx).Where("id", c.Id).Value("sys_user_id")
		if err != nil {
			return 0, err
		}
		return v.Int64(), nil
	}
	return id, nil
}
// DeviceBind POST auth/device/bind：child_id、name（设备名）；返回孩子账号的长期凭证。
// 凭证签给孩子自己的账号（家长账号的凭证不放在孩子的设备上），孩子还没有账号就自动建一个；
// 这台设备之前是体验账号时可以带上 guest_token、merge_guest，把体验期间的记录并过来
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
		// 孩子不用密码登录（也不能登录后台）：第一次设置设备时自动建一个“孩子”角色的账号，密码随机，谁也用不到
		id, err := autoChildAccount(ctx, c)
		if err != nil {
			return nil, err
		}
		c.SysUserId = id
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
	var by int64
	if s := account.Current(r); s != nil && s.User != nil {
		by = s.User.Id
	}
	// 这台设备之前用的是体验账号：家长选了“并过来”就把体验期间的记录并到这个孩子名下
	if gid := guestOfToken(ctx, r.Get("guest_token").String()); gid > 0 && r.Get("merge_guest").Bool() {
		if err := mergeGuest(ctx, gid, c.Id, c.SysUserId); err != nil {
			return nil, err
		}
	}
	tk, exp, err := issueDeviceToken(ctx, c, name, by)
	if err != nil {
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
