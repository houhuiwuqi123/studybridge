// Package controller /admin/* 接口（与前端 src/api/*.ts 一一对应，演示实现见 src/mock/index.ts）
package controller

import (
	"sort"
	"strings"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"
	"golang.org/x/crypto/bcrypt"

	"studybridge/internal/library/resp"
	"studybridge/internal/library/store"
	"studybridge/internal/library/token"
	"studybridge/internal/service/account"
)

// Login POST auth/login {username, password} → {token, expire}
func Login(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	username := strings.TrimSpace(r.Get("username").String())
	password := r.Get("password").String()
	ip := peerIP(r)
	if wait := loginLocked(ip, username); wait > 0 {
		return nil, resp.Fail(lockedMsg(wait))
	}
	var u *account.User
	if err := store.Sys("sys_user").Ctx(ctx).Where("username", username).Scan(&u); err != nil {
		return nil, err
	}
	if u == nil || bcrypt.CompareHashAndPassword([]byte(u.Password), []byte(password)) != nil {
		loginFailed(ip, username)
		if wait := loginLocked(ip, username); wait > 0 {
			return nil, resp.Fail(lockedMsg(wait))
		}
		return nil, resp.Fail("账号或密码错误")
	}
	loginSucceeded(ip, username)
	if u.Status != 1 {
		return nil, resp.Fail("账号已停用")
	}
	// 后台只做账号权限和内容配置，孩子不登录：孩子在孩子端学习，用家长设置好的设备凭证（kid_device），不用密码
	if id, _ := g.Model("family_child").Ctx(ctx).Where("sys_user_id", u.Id).Value("id"); id != nil && id.Int64() > 0 {
		return nil, resp.Fail("孩子账号不用登录：孩子在孩子端（小书屋）学习，请爸爸妈妈在小书屋右上角“登录”，把设备设置给孩子")
	}
	t, exp, err := token.Issue(ctx, u.Id)
	if err != nil {
		return nil, err
	}
	_, _ = store.Sys("sys_user").Ctx(ctx).Where("id", u.Id).Data(g.Map{"login_ip": ip, "login_on": time.Now().Unix()}).Update()
	return g.Map{"token": t, "expire": exp}, nil
}

// Info GET auth/info：账号、角色、权限、对应的家庭成员
func Info(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	s := account.Current(r)
	perms, err := account.Perms(ctx, s)
	if err != nil {
		return nil, err
	}
	deptName, _ := store.Sys("sys_dept").Ctx(ctx).Where("id", s.User.DeptId).Value("name")
	user := g.Map{
		"id": s.User.Id, "dept_id": s.User.DeptId, "dept_name": deptName.String(), "username": s.User.Username,
		"nickname": s.User.Nickname, "email": s.User.Email, "phone": s.User.Phone, "avatar": s.User.Avatar,
		"status": s.User.Status, "login_ip": s.User.LoginIp, "login_on": s.User.LoginOn,
	}
	roles, names := []string{}, []string{}
	for _, x := range s.Roles {
		roles = append(roles, x.RoleKey)
		names = append(names, x.Name)
	}
	var member any
	if s.Member != nil {
		table := "family_parent"
		if s.Member.Role == "child" {
			table = "family_child"
		}
		rec, err := g.Model(table).Ctx(ctx).Where("id", s.Member.Id).One()
		if err != nil {
			return nil, err
		}
		if !rec.IsEmpty() {
			avatar := ""
			if v, ok := rec["avatar"]; ok {
				avatar = v.String()
			}
			member = g.Map{"id": s.Member.Id, "role": s.Member.Role, "name": rec["name"].String(), "avatar": avatar}
		}
	}
	return g.Map{"user": user, "roles": roles, "role_names": names, "perms": perms, "super": s.Super, "member": member}, nil
}

type menuNode struct {
	Id        int64       `json:"id"`
	ParentId  int64       `json:"parent_id"`
	Name      string      `json:"name"`
	Type      string      `json:"type"`
	Path      string      `json:"path"`
	Component string      `json:"component"`
	Perms     string      `json:"perms"`
	Icon      string      `json:"icon"`
	Sort      int         `json:"sort"`
	Visible   int         `json:"visible"`
	Status    int         `json:"status"`
	Children  []*menuNode `json:"children,omitempty"`
}

// Routers GET auth/routers：当前账号能看到的菜单树（不含按钮）
func Routers(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	s := account.Current(r)
	ids, err := account.MenuIDs(ctx, s)
	if err != nil {
		return nil, err
	}
	var list []*menuNode
	if len(ids) > 0 {
		if err := store.Sys("sys_menu").Ctx(ctx).WhereIn("id", ids).WhereNot("type", "F").Where("status", 1).OrderAsc("sort").OrderAsc("id").Scan(&list); err != nil {
			return nil, err
		}
	}
	return buildTree(list, 0), nil
}

func buildTree(list []*menuNode, parent int64) []*menuNode {
	out := []*menuNode{}
	for _, m := range list {
		if m.ParentId == parent {
			m.Children = buildTree(list, m.Id)
			if len(m.Children) == 0 {
				m.Children = nil
			}
			out = append(out, m)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Sort < out[j].Sort })
	return out
}

// Profile POST auth/profile {nickname, email, phone}
func Profile(r *ghttp.Request) (any, error) {
	s := account.Current(r)
	_, err := store.Sys("sys_user").Ctx(r.Context()).Where("id", s.User.Id).Data(g.Map{
		"nickname": r.Get("nickname").String(), "email": r.Get("email").String(), "phone": r.Get("phone").String(),
	}).Update()
	return nil, err
}

// Password POST auth/password {old_password, password}
func Password(r *ghttp.Request) (any, error) {
	s := account.Current(r)
	if bcrypt.CompareHashAndPassword([]byte(s.User.Password), []byte(r.Get("old_password").String())) != nil {
		return nil, resp.Fail("旧密码不正确")
	}
	pw := r.Get("password").String()
	if len(pw) < 6 {
		return nil, resp.Fail("新密码至少 6 位")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(pw), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}
	_, err = store.Sys("sys_user").Ctx(r.Context()).Where("id", s.User.Id).Data(g.Map{"password": string(hash)}).Update()
	return nil, err
}
