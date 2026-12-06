package controller

import (
	"context"
	"strings"
	"time"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"
	"golang.org/x/crypto/bcrypt"

	"studybridge/internal/library/resp"
	"studybridge/internal/library/store"
	"studybridge/internal/service/account"
)

// 系统管理：用户、角色、菜单、部门（后台库）；家庭：孩子、家长的增删改（业务库 + 登录账号在后台库）

// ---------------------------------------------------------------- 树

func treeOf(rows []g.Map, parent int64) []g.Map {
	out := []g.Map{}
	for _, x := range rows {
		if g.NewVar(x["parent_id"]).Int64() == parent {
			if kids := treeOf(rows, g.NewVar(x["id"]).Int64()); len(kids) > 0 {
				x["children"] = kids
			}
			out = append(out, x)
		}
	}
	return out
}

// treeWithMatches 有关键字时：保留命中的节点和它们的上级
func treeWithMatches(rows []g.Map, keyword string) []g.Map {
	if keyword == "" {
		return treeOf(rows, 0)
	}
	byID := map[int64]g.Map{}
	for _, x := range rows {
		byID[g.NewVar(x["id"]).Int64()] = x
	}
	keep := map[int64]bool{}
	for _, x := range rows {
		if strings.Contains(g.NewVar(x["name"]).String(), keyword) {
			for id := g.NewVar(x["id"]).Int64(); id > 0 && !keep[id]; {
				keep[id] = true
				if p, ok := byID[id]; ok {
					id = g.NewVar(p["parent_id"]).Int64()
				} else {
					break
				}
			}
		}
	}
	var picked []g.Map
	for _, x := range rows {
		if keep[g.NewVar(x["id"]).Int64()] {
			picked = append(picked, x)
		}
	}
	return treeOf(picked, 0)
}

// ---------------------------------------------------------------- 用户

func hashPassword(pw string) (string, error) {
	if len(pw) < 6 || len(pw) > 32 {
		return "", resp.Fail("密码要 6~32 位")
	}
	b, err := bcrypt.GenerateFromPassword([]byte(pw), bcrypt.DefaultCost)
	return string(b), err
}

func userRoles(ctx context.Context, userIDs []int64) map[int64][]g.Map {
	out := map[int64][]g.Map{}
	if len(userIDs) == 0 {
		return out
	}
	rows, err := store.Sys("sys_user_role ur").Ctx(ctx).InnerJoin("sys_role r", "r.id = ur.role_id").Fields("ur.user_id, r.id, r.name").WhereIn("ur.user_id", userIDs).All()
	if err == nil {
		for _, x := range rows {
			out[x["user_id"].Int64()] = append(out[x["user_id"].Int64()], g.Map{"id": x["id"].Int64(), "name": x["name"].String()})
		}
	}
	return out
}

// SystemUserList GET system/user/list
func SystemUserList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "system:user:list"); err != nil {
		return nil, err
	}
	m := store.Sys("sys_user u").Ctx(ctx).Safe().LeftJoin("sys_dept d", "d.id = u.dept_id")
	// 孩子端的体验账号不列（没有家长，长期不用会自动清理）
	m = m.Where("u.username NOT REGEXP ?", guestUserPattern)
	if v := r.Get("keyword").String(); v != "" {
		m = m.Where(m.Builder().WhereLike("u.username", "%"+v+"%").WhereOrLike("u.nickname", "%"+v+"%").WhereOrLike("u.phone", "%"+v+"%"))
	}
	if v := r.Get("status"); v.String() != "" {
		m = m.Where("u.status", v.Int())
	}
	if v := r.Get("dept_id").Int64(); v > 0 {
		m = m.Where("u.dept_id", v)
	}
	page, size := pageArgs(r)
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	rows, err := m.Fields("u.id, u.dept_id, u.username, u.nickname, u.email, u.phone, u.avatar, u.status, u.remark, u.login_ip, u.login_on, u.created_on, d.name dept_name").OrderAsc("u.id").Page(page, size).All()
	if err != nil {
		return nil, err
	}
	var ids []int64
	for _, x := range rows {
		ids = append(ids, x["id"].Int64())
	}
	roles := userRoles(ctx, ids)
	list := rows.List()
	for _, x := range list {
		rs := roles[g.NewVar(x["id"]).Int64()]
		if rs == nil {
			rs = []g.Map{}
		}
		ids := []int64{}
		for _, r := range rs {
			ids = append(ids, g.NewVar(r["id"]).Int64())
		}
		x["roles"], x["role_ids"] = rs, ids
	}
	return resp.Page(list, page, size, total), nil
}

func SystemUserDetail(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "system:user:list"); err != nil {
		return nil, err
	}
	row, err := store.Sys("sys_user").Ctx(ctx).Fields("id, dept_id, username, nickname, email, phone, avatar, status, remark, login_ip, login_on, created_on").Where("id", r.Get("id").Int64()).One()
	if err != nil {
		return nil, err
	}
	if row.IsEmpty() {
		return nil, resp.Fail("用户不存在")
	}
	out := row.Map()
	ids, _ := store.Sys("sys_user_role").Ctx(ctx).Where("user_id", row["id"]).Array("role_id")
	rids := []int64{}
	for _, v := range ids {
		rids = append(rids, v.Int64())
	}
	out["role_ids"] = rids
	return out, nil
}

func setUserRoles(ctx context.Context, tx gdb.TX, userID int64, roleIDs []int64) error {
	if _, err := tx.Model("sys_user_role").Ctx(ctx).Where("user_id", userID).Delete(); err != nil {
		return err
	}
	for _, rid := range roleIDs {
		if _, err := tx.Model("sys_user_role").Ctx(ctx).Data(g.Map{"user_id": userID, "role_id": rid}).InsertIgnore(); err != nil {
			return err
		}
	}
	return nil
}

var userFields = []string{"dept_id", "nickname", "email", "phone", "status", "remark"}

func SystemUserAdd(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "system:user:add"); err != nil {
		return nil, err
	}
	username := strings.TrimSpace(r.Get("username").String())
	if username == "" || len(username) > 32 {
		return nil, resp.Fail("请填写账号（最多 32 个字符）")
	}
	if n, err := store.Sys("sys_user").Ctx(ctx).Where("username", username).Count(); err != nil || n > 0 {
		if err != nil {
			return nil, err
		}
		return nil, resp.Fail("账号已存在")
	}
	hash, err := hashPassword(r.Get("password").String())
	if err != nil {
		return nil, err
	}
	d := pickReq(r, "", userFields)
	d["username"], d["password"], d["created_on"] = username, hash, time.Now().Unix()
	var id int64
	err = store.SysDB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		var err error
		if id, err = tx.Model("sys_user").Ctx(ctx).Data(d).InsertAndGetId(); err != nil {
			return err
		}
		return setUserRoles(ctx, tx, id, r.Get("role_ids").Int64s())
	})
	return g.Map{"id": id}, err
}

func SystemUserEdit(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "system:user:edit"); err != nil {
		return nil, err
	}
	id := r.Get("id").Int64()
	if id == 1 && r.Get("status").Int() == 0 && !r.Get("status").IsNil() {
		return nil, resp.Fail("超级管理员不能停用")
	}
	d := pickReq(r, "", userFields)
	return nil, store.SysDB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		if len(d) > 0 {
			if _, err := tx.Model("sys_user").Ctx(ctx).Where("id", id).Data(d).Update(); err != nil {
				return err
			}
		}
		if v := r.Get("role_ids"); !v.IsNil() && id != 1 {
			return setUserRoles(ctx, tx, id, v.Int64s())
		}
		return nil
	})
}

func SystemUserRemove(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "system:user:remove"); err != nil {
		return nil, err
	}
	me := account.Current(r).User.Id
	for _, id := range idsOf(r) {
		if id == 1 || id == me {
			return nil, resp.Fail("不能删除超级管理员或自己")
		}
	}
	ids := idsOf(r)
	if len(ids) == 0 {
		return nil, nil
	}
	err := store.SysDB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		if _, err := tx.Model("sys_user_role").Ctx(ctx).WhereIn("user_id", ids).Delete(); err != nil {
			return err
		}
		_, err := tx.Model("sys_user").Ctx(ctx).WhereIn("id", ids).Delete()
		return err
	})
	if err != nil {
		return nil, err
	}
	// 家庭成员不再绑定这些账号
	for _, t := range []string{"family_child", "family_parent"} {
		_, _ = g.Model(t).Ctx(ctx).WhereIn("sys_user_id", ids).Data(g.Map{"sys_user_id": 0}).Update()
	}
	return nil, nil
}

func SystemUserResetPwd(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "system:user:resetPwd"); err != nil {
		return nil, err
	}
	hash, err := hashPassword(r.Get("password").String())
	if err != nil {
		return nil, err
	}
	_, err = store.Sys("sys_user").Ctx(r.Context()).Where("id", r.Get("id").Int64()).Data(g.Map{"password": hash}).Update()
	return nil, err
}

// ---------------------------------------------------------------- 角色

var roleFields = []string{"name", "role_key", "sort", "data_scope", "status", "remark"}

func SystemRoleList(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "system:role:list"); err != nil {
		return nil, err
	}
	m := store.Sys("sys_role").Ctx(r.Context()).Safe()
	if v := r.Get("keyword").String(); v != "" {
		m = m.Where(m.Builder().WhereLike("name", "%"+v+"%").WhereOrLike("role_key", "%"+v+"%"))
	}
	page, size := pageArgs(r)
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	rows, err := m.OrderAsc("sort").OrderAsc("id").Page(page, size).All()
	if err != nil {
		return nil, err
	}
	return resp.Page(rows.List(), page, size, total), nil
}

func SystemRoleOptions(r *ghttp.Request) (any, error) {
	rows, err := store.Sys("sys_role").Ctx(r.Context()).Fields("id, name, role_key").Where("status", 1).OrderAsc("sort").All()
	return rows.List(), err
}

func SystemRoleDetail(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "system:role:list"); err != nil {
		return nil, err
	}
	row, err := store.Sys("sys_role").Ctx(ctx).Where("id", r.Get("id").Int64()).One()
	if err != nil {
		return nil, err
	}
	if row.IsEmpty() {
		return nil, resp.Fail("角色不存在")
	}
	out := row.Map()
	arr, _ := store.Sys("sys_role_menu").Ctx(ctx).Where("role_id", row["id"]).Array("menu_id")
	ids := []int64{}
	for _, v := range arr {
		ids = append(ids, v.Int64())
	}
	out["menu_ids"] = ids
	return out, nil
}

func setRoleMenus(ctx context.Context, tx gdb.TX, roleID int64, menuIDs []int64) error {
	if _, err := tx.Model("sys_role_menu").Ctx(ctx).Where("role_id", roleID).Delete(); err != nil {
		return err
	}
	for _, mid := range menuIDs {
		if _, err := tx.Model("sys_role_menu").Ctx(ctx).Data(g.Map{"role_id": roleID, "menu_id": mid}).InsertIgnore(); err != nil {
			return err
		}
	}
	return nil
}

func SystemRoleAdd(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "system:role:add"); err != nil {
		return nil, err
	}
	d := pickReq(r, "", roleFields)
	key := strings.TrimSpace(g.NewVar(d["role_key"]).String())
	if strings.TrimSpace(g.NewVar(d["name"]).String()) == "" || key == "" {
		return nil, resp.Fail("请填写角色名称和权限字符")
	}
	if n, _ := store.Sys("sys_role").Ctx(ctx).Where("role_key", key).Count(); n > 0 {
		return nil, resp.Fail("权限字符已存在")
	}
	d["created_on"] = time.Now().Unix()
	var id int64
	err := store.SysDB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		var err error
		if id, err = tx.Model("sys_role").Ctx(ctx).Data(d).InsertAndGetId(); err != nil {
			return err
		}
		return setRoleMenus(ctx, tx, id, r.Get("menu_ids").Int64s())
	})
	return g.Map{"id": id}, err
}

func SystemRoleEdit(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "system:role:edit"); err != nil {
		return nil, err
	}
	id := r.Get("id").Int64()
	key, err := store.Sys("sys_role").Ctx(ctx).Where("id", id).Value("role_key")
	if err != nil {
		return nil, err
	}
	if key.String() == "admin" {
		return nil, resp.Fail("超级管理员角色不可修改")
	}
	d := pickReq(r, "", roleFields)
	delete(d, "role_key")
	return nil, store.SysDB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		if len(d) > 0 {
			if _, err := tx.Model("sys_role").Ctx(ctx).Where("id", id).Data(d).Update(); err != nil {
				return err
			}
		}
		if v := r.Get("menu_ids"); !v.IsNil() {
			return setRoleMenus(ctx, tx, id, v.Int64s())
		}
		return nil
	})
}

func SystemRoleRemove(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "system:role:remove"); err != nil {
		return nil, err
	}
	var ids []int64
	for _, id := range idsOf(r) {
		if key, _ := store.Sys("sys_role").Ctx(ctx).Where("id", id).Value("role_key"); key.String() != "admin" {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return nil, nil
	}
	if n, _ := store.Sys("sys_user_role").Ctx(ctx).WhereIn("role_id", ids).Count(); n > 0 {
		return nil, resp.Fail("还有账号在用这个角色，先给他们换角色再删")
	}
	return nil, store.SysDB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		if _, err := tx.Model("sys_role_menu").Ctx(ctx).WhereIn("role_id", ids).Delete(); err != nil {
			return err
		}
		_, err := tx.Model("sys_role").Ctx(ctx).WhereIn("id", ids).Delete()
		return err
	})
}

// ---------------------------------------------------------------- 菜单

var menuFields = []string{"parent_id", "type", "name", "path", "component", "perms", "icon", "sort", "visible", "status"}

func menuRows(ctx context.Context) ([]g.Map, error) {
	rows, err := store.Sys("sys_menu").Ctx(ctx).OrderAsc("sort").OrderAsc("id").All()
	return rows.List(), err
}

func SystemMenuList(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "system:menu:list"); err != nil {
		return nil, err
	}
	rows, err := menuRows(r.Context())
	if err != nil {
		return nil, err
	}
	return treeWithMatches(rows, r.Get("name").String()), nil
}

func SystemMenuTreeselect(r *ghttp.Request) (any, error) {
	rows, err := menuRows(r.Context())
	if err != nil {
		return nil, err
	}
	return treeOf(rows, 0), nil
}

func SystemMenuAdd(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "system:menu:add"); err != nil {
		return nil, err
	}
	d := pickReq(r, "", menuFields)
	if strings.TrimSpace(g.NewVar(d["name"]).String()) == "" {
		return nil, resp.Fail("请填写菜单名称")
	}
	d["created_on"] = time.Now().Unix()
	id, err := store.Sys("sys_menu").Ctx(r.Context()).Data(d).InsertAndGetId()
	return g.Map{"id": id}, err
}

func SystemMenuEdit(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "system:menu:edit"); err != nil {
		return nil, err
	}
	id := r.Get("id").Int64()
	d := pickReq(r, "", menuFields)
	if g.NewVar(d["parent_id"]).Int64() == id {
		return nil, resp.Fail("上级菜单不能是自己")
	}
	_, err := store.Sys("sys_menu").Ctx(r.Context()).Where("id", id).Data(d).Update()
	return nil, err
}

func SystemMenuRemove(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "system:menu:remove"); err != nil {
		return nil, err
	}
	id := r.Get("id").Int64()
	if n, _ := store.Sys("sys_menu").Ctx(ctx).Where("parent_id", id).Count(); n > 0 {
		return nil, resp.Fail("存在下级菜单，不能删除")
	}
	return nil, store.SysDB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		if _, err := tx.Model("sys_role_menu").Ctx(ctx).Where("menu_id", id).Delete(); err != nil {
			return err
		}
		_, err := tx.Model("sys_menu").Ctx(ctx).Where("id", id).Delete()
		return err
	})
}

// ---------------------------------------------------------------- 部门

var deptFields = []string{"parent_id", "name", "sort", "leader", "phone", "email", "status"}

func deptRows(ctx context.Context) ([]g.Map, error) {
	rows, err := store.Sys("sys_dept").Ctx(ctx).OrderAsc("sort").OrderAsc("id").All()
	return rows.List(), err
}

func SystemDeptList(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "system:dept:list"); err != nil {
		return nil, err
	}
	rows, err := deptRows(r.Context())
	if err != nil {
		return nil, err
	}
	if st := r.Get("status"); st.String() != "" {
		var keep []g.Map
		for _, x := range rows {
			if g.NewVar(x["status"]).String() == st.String() {
				keep = append(keep, x)
			}
		}
		rows = keep
	}
	return treeWithMatches(rows, r.Get("name").String()), nil
}

func SystemDeptTreeselect(r *ghttp.Request) (any, error) {
	rows, err := deptRows(r.Context())
	if err != nil {
		return nil, err
	}
	return treeOf(rows, 0), nil
}

func SystemDeptAdd(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "system:dept:add"); err != nil {
		return nil, err
	}
	d := pickReq(r, "", deptFields)
	if strings.TrimSpace(g.NewVar(d["name"]).String()) == "" {
		return nil, resp.Fail("请填写部门名称")
	}
	d["created_on"] = time.Now().Unix()
	id, err := store.Sys("sys_dept").Ctx(r.Context()).Data(d).InsertAndGetId()
	return g.Map{"id": id}, err
}

func SystemDeptEdit(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "system:dept:edit"); err != nil {
		return nil, err
	}
	id := r.Get("id").Int64()
	d := pickReq(r, "", deptFields)
	if g.NewVar(d["parent_id"]).Int64() == id && id > 0 {
		return nil, resp.Fail("上级部门不能是自己")
	}
	_, err := store.Sys("sys_dept").Ctx(r.Context()).Where("id", id).Data(d).Update()
	return nil, err
}

func SystemDeptRemove(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "system:dept:remove"); err != nil {
		return nil, err
	}
	id := r.Get("id").Int64()
	n1, _ := store.Sys("sys_dept").Ctx(ctx).Where("parent_id", id).Count()
	n2, _ := store.Sys("sys_user").Ctx(ctx).Where("dept_id", id).Count()
	if n1+n2 > 0 {
		return nil, resp.Fail("存在下级部门或用户，不能删除")
	}
	_, err := store.Sys("sys_dept").Ctx(ctx).Where("id", id).Delete()
	return nil, err
}

// ---------------------------------------------------------------- 家庭：孩子、家长

// createAccount 开通登录账号（孩子 / 家长角色），返回 sys_user.id
func createAccount(ctx context.Context, username, password, nickname, roleKey string) (int64, error) {
	username = strings.TrimSpace(username)
	if len(username) > 32 {
		return 0, resp.Fail("账号最多 32 个字符")
	}
	if n, err := store.Sys("sys_user").Ctx(ctx).Where("username", username).Count(); err != nil || n > 0 {
		if err != nil {
			return 0, err
		}
		return 0, resp.Fail("登录账号已被占用，换一个吧")
	}
	hash, err := hashPassword(password)
	if err != nil {
		return 0, err
	}
	rid, err := store.Sys("sys_role").Ctx(ctx).Where("role_key", roleKey).Value("id")
	if err != nil {
		return 0, err
	}
	var id int64
	err = store.SysDB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		var err error
		if id, err = tx.Model("sys_user").Ctx(ctx).Data(g.Map{"dept_id": 2, "username": username, "password": hash, "nickname": nickname, "status": 1, "created_on": time.Now().Unix()}).InsertAndGetId(); err != nil {
			return err
		}
		if rid.Int64() > 0 {
			_, err = tx.Model("sys_user_role").Ctx(ctx).Data(g.Map{"user_id": id, "role_id": rid.Int64()}).Insert()
		}
		return err
	})
	return id, err
}

// accountUpdate 改已有账号的密码（填了才改）
func accountUpdate(ctx context.Context, userID int64, password string) error {
	if userID == 0 || password == "" {
		return nil
	}
	hash, err := hashPassword(password)
	if err != nil {
		return err
	}
	_, err = store.Sys("sys_user").Ctx(ctx).Where("id", userID).Data(g.Map{"password": hash}).Update()
	return err
}

// myParentID 当前账号对应的家长 id（不是家长为 0）
func myParentID(r *ghttp.Request) int64 {
	if s := account.Current(r); s != nil && s.Member != nil && s.Member.Role == "parent" {
		return s.Member.Id
	}
	return 0
}

// visibleParentIDs 能管理的家长：管理员全部（all=true）；家长只能管自己家（孩子们的所有家长）
func visibleParentIDs(r *ghttp.Request) ([]int64, bool, error) {
	s := account.Current(r)
	if s.Super {
		return nil, true, nil
	}
	kids, all, err := visibleChildIDs(r)
	if err != nil || all {
		return nil, all, err
	}
	set := map[int64]bool{}
	if me := myParentID(r); me > 0 {
		set[me] = true
	}
	if len(kids) > 0 {
		arr, err := g.Model("family_parent_child").Ctx(r.Context()).WhereIn("child_id", kids).Array("parent_id")
		if err != nil {
			return nil, false, err
		}
		for _, v := range arr {
			set[v.Int64()] = true
		}
	}
	ids := []int64{0}
	for id := range set {
		ids = append(ids, id)
	}
	return ids, false, nil
}

func setChildParents(ctx context.Context, childID int64, parentIDs []int64) error {
	if _, err := g.Model("family_parent_child").Ctx(ctx).Where("child_id", childID).Delete(); err != nil {
		return err
	}
	for _, pid := range parentIDs {
		if _, err := g.Model("family_parent_child").Ctx(ctx).Data(g.Map{"parent_id": pid, "child_id": childID}).InsertIgnore(); err != nil {
			return err
		}
	}
	return nil
}

var childFields = []string{"name", "nickname", "avatar", "gender", "grade", "school", "birthday", "status"}

// checkParents 只能挂自己能管的家长；家长自己加的孩子一定挂上自己
func checkParents(r *ghttp.Request, ids []int64) ([]int64, error) {
	allowed, all, err := visibleParentIDs(r)
	if err != nil {
		return nil, err
	}
	ok := map[int64]bool{}
	for _, id := range allowed {
		ok[id] = true
	}
	var out []int64
	seen := map[int64]bool{}
	for _, id := range ids {
		if !all && !ok[id] {
			return nil, resp.Fail("只能选自己家的家长")
		}
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	if me := myParentID(r); me > 0 && !seen[me] {
		out = append(out, me)
	}
	return out, nil
}

func FamilyChildAdd(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "family:child:add"); err != nil {
		return nil, err
	}
	d := pickReq(r, "", childFields)
	name := strings.TrimSpace(g.NewVar(d["name"]).String())
	if name == "" {
		return nil, resp.Fail("请填写孩子的名字")
	}
	parents, err := checkParents(r, r.Get("parent_ids").Int64s())
	if err != nil {
		return nil, err
	}
	var userID int64
	if u := strings.TrimSpace(r.Get("username").String()); u != "" {
		nick := g.NewVar(d["nickname"]).String()
		if nick == "" {
			nick = name
		}
		if userID, err = createAccount(ctx, u, r.Get("password").String(), nick, "child"); err != nil {
			return nil, err
		}
	}
	d["interests"], d["sys_user_id"], d["created_on"] = jsonStr(nonNil(r.Get("interests").Strings())), userID, time.Now().Unix()
	if g.NewVar(d["status"]).String() == "" {
		d["status"] = 1
	}
	id, err := g.Model("family_child").Ctx(ctx).Data(d).InsertAndGetId()
	if err != nil {
		return nil, err
	}
	return g.Map{"id": id}, setChildParents(ctx, id, parents)
}

func nonNil(xs []string) []string {
	if xs == nil {
		return []string{}
	}
	return xs
}

func FamilyChildEdit(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "family:child:edit"); err != nil {
		return nil, err
	}
	c, err := account.ChildOr404(r, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	d := pickReq(r, "", childFields)
	if v := r.Get("interests"); !v.IsNil() {
		d["interests"] = jsonStr(nonNil(v.Strings()))
	}
	userID := c.SysUserId
	if u := strings.TrimSpace(r.Get("username").String()); u != "" && userID == 0 {
		nick := g.NewVar(d["nickname"]).String()
		if nick == "" {
			nick = c.Name
		}
		if userID, err = createAccount(ctx, u, r.Get("password").String(), nick, "child"); err != nil {
			return nil, err
		}
		d["sys_user_id"] = userID
	} else if err := accountUpdate(ctx, userID, r.Get("password").String()); err != nil {
		return nil, err
	}
	if len(d) > 0 {
		if _, err := g.Model("family_child").Ctx(ctx).Where("id", c.Id).Data(d).Update(); err != nil {
			return nil, err
		}
	}
	if v := r.Get("parent_ids"); !v.IsNil() {
		parents, err := checkParents(r, v.Int64s())
		if err != nil {
			return nil, err
		}
		return nil, setChildParents(ctx, c.Id, parents)
	}
	return nil, nil
}

func FamilyChildRemove(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "family:child:remove"); err != nil {
		return nil, err
	}
	for _, id := range idsOf(r) {
		c, err := account.ChildOr404(r, id)
		if err != nil {
			return nil, err
		}
		if _, err := g.Model("family_parent_child").Ctx(ctx).Where("child_id", c.Id).Delete(); err != nil {
			return nil, err
		}
		if _, err := g.Model("family_child").Ctx(ctx).Where("id", c.Id).Delete(); err != nil {
			return nil, err
		}
		// 孩子的登录账号停用（学习记录留着）
		if c.SysUserId > 0 {
			_, _ = store.Sys("sys_user").Ctx(ctx).Where("id", c.SysUserId).Data(g.Map{"status": 0}).Update()
		}
	}
	return nil, nil
}

// FamilyParentList GET family/parent/list
func FamilyParentList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "family:parent:list"); err != nil {
		return nil, err
	}
	ids, all, err := visibleParentIDs(r)
	if err != nil {
		return nil, err
	}
	m := g.Model("family_parent").Ctx(ctx).Safe()
	if !all {
		m = m.WhereIn("id", ids)
	}
	if v := r.Get("keyword").String(); v != "" {
		m = m.Where(m.Builder().WhereLike("name", "%"+v+"%").WhereOrLike("phone", "%"+v+"%"))
	}
	page, size := pageArgs(r)
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	rows, err := m.OrderAsc("id").Page(page, size).All()
	if err != nil {
		return nil, err
	}
	list := rows.List()
	for _, x := range list {
		kids, _ := g.Model("family_child c").Ctx(ctx).InnerJoin("family_parent_child pc", "pc.child_id = c.id").Fields("c.id, c.name").Where("pc.parent_id", x["id"]).All()
		x["children"] = kids.List()
		if x["children"] == nil {
			x["children"] = []g.Map{}
		}
		username := ""
		if uid := g.NewVar(x["sys_user_id"]).Int64(); uid > 0 {
			v, _ := store.Sys("sys_user").Ctx(ctx).Where("id", uid).Value("username")
			username = v.String()
		}
		x["username"] = username
	}
	return resp.Page(list, page, size, total), nil
}

var parentFields = []string{"name", "relation", "phone", "remind_at", "status"}

// setParentChildren 改一个家长关联的孩子（只动当前账号能看到的孩子）
func setParentChildren(r *ghttp.Request, parentID int64, childIDs []int64) error {
	ctx := r.Context()
	kids, all, err := visibleChildIDs(r)
	if err != nil {
		return err
	}
	m := g.Model("family_parent_child").Ctx(ctx).Where("parent_id", parentID)
	if !all {
		m = m.WhereIn("child_id", append(kids, 0))
	}
	if _, err := m.Delete(); err != nil {
		return err
	}
	for _, cid := range childIDs {
		if _, err := account.ChildOr404(r, cid); err != nil {
			return err
		}
		if _, err := g.Model("family_parent_child").Ctx(ctx).Data(g.Map{"parent_id": parentID, "child_id": cid}).InsertIgnore(); err != nil {
			return err
		}
	}
	return nil
}

func FamilyParentAdd(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "family:parent:edit"); err != nil {
		return nil, err
	}
	d := pickReq(r, "", parentFields)
	name := strings.TrimSpace(g.NewVar(d["name"]).String())
	if name == "" {
		return nil, resp.Fail("请填写家长姓名")
	}
	var userID int64
	var err error
	if u := strings.TrimSpace(r.Get("username").String()); u != "" {
		if userID, err = createAccount(ctx, u, r.Get("password").String(), name, "parent"); err != nil {
			return nil, err
		}
	}
	d["sys_user_id"], d["created_on"] = userID, time.Now().Unix()
	if g.NewVar(d["status"]).String() == "" {
		d["status"] = 1
	}
	id, err := g.Model("family_parent").Ctx(ctx).Data(d).InsertAndGetId()
	if err != nil {
		return nil, err
	}
	return g.Map{"id": id}, setParentChildren(r, id, r.Get("child_ids").Int64s())
}

func parentOr404(r *ghttp.Request, id int64) (gdb.Record, error) {
	ids, all, err := visibleParentIDs(r)
	if err != nil {
		return nil, err
	}
	ok := all
	for _, x := range ids {
		if x == id {
			ok = true
		}
	}
	row, err := g.Model("family_parent").Ctx(r.Context()).Where("id", id).One()
	if err != nil {
		return nil, err
	}
	if !ok || row.IsEmpty() {
		return nil, resp.Fail("家长不存在")
	}
	return row, nil
}

func FamilyParentEdit(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "family:parent:edit"); err != nil {
		return nil, err
	}
	row, err := parentOr404(r, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	d := pickReq(r, "", parentFields)
	userID := row["sys_user_id"].Int64()
	if u := strings.TrimSpace(r.Get("username").String()); u != "" && userID == 0 {
		if userID, err = createAccount(ctx, u, r.Get("password").String(), row["name"].String(), "parent"); err != nil {
			return nil, err
		}
		d["sys_user_id"] = userID
	} else if err := accountUpdate(ctx, userID, r.Get("password").String()); err != nil {
		return nil, err
	}
	if len(d) > 0 {
		if _, err := g.Model("family_parent").Ctx(ctx).Where("id", row["id"]).Data(d).Update(); err != nil {
			return nil, err
		}
	}
	if v := r.Get("child_ids"); !v.IsNil() {
		return nil, setParentChildren(r, row["id"].Int64(), v.Int64s())
	}
	return nil, nil
}

func FamilyParentRemove(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "family:parent:edit"); err != nil {
		return nil, err
	}
	for _, id := range idsOf(r) {
		if id == myParentID(r) {
			return nil, resp.Fail("不能删除自己")
		}
		row, err := parentOr404(r, id)
		if err != nil {
			return nil, err
		}
		if _, err := g.Model("family_parent_child").Ctx(ctx).Where("parent_id", id).Delete(); err != nil {
			return nil, err
		}
		if _, err := g.Model("family_parent").Ctx(ctx).Where("id", id).Delete(); err != nil {
			return nil, err
		}
		if uid := row["sys_user_id"].Int64(); uid > 0 {
			_, _ = store.Sys("sys_user").Ctx(ctx).Where("id", uid).Data(g.Map{"status": 0}).Update()
		}
	}
	return nil, nil
}
