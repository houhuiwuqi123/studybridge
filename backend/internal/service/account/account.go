// Package account 登录账号、角色、权限和数据范围：
// 管理员看全部；家长只能看自己的孩子；孩子只能看自己（与前端 src/mock/index.ts 的 visibleChildren 一致）
package account

import (
	"context"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/library/store"
)

type User struct {
	Id       int64  `json:"id"`
	DeptId   int64  `json:"dept_id"`
	Username string `json:"username"`
	Password string `json:"-"`
	Nickname string `json:"nickname"`
	Email    string `json:"email"`
	Phone    string `json:"phone"`
	Avatar   string `json:"avatar"`
	Status   int    `json:"status"`
	LoginIp  string `json:"login_ip"`
	LoginOn  int64  `json:"login_on"`
}

type Role struct {
	Id      int64  `json:"id"`
	Name    string `json:"name"`
	RoleKey string `json:"role_key"`
}

// Member 账号对应的家庭成员（孩子 / 家长）；管理员为 nil
type Member struct {
	Id   int64  `json:"id"`
	Role string `json:"role"`
}

type Session struct {
	User   *User
	Roles  []Role
	Super  bool
	Member *Member
}

type Child struct {
	Id        int64    `json:"id"`
	Name      string   `json:"name"`
	Nickname  string   `json:"nickname"`
	Avatar    string   `json:"avatar"`
	Gender    int      `json:"gender"`
	Grade     int      `json:"grade"`
	School    string   `json:"school"`
	Birthday  string   `json:"birthday"`
	Interests []string `json:"interests"`
	SysUserId int64    `json:"sys_user_id"`
	// 孩子端的体验账号（没有家长，长期不用会被清理）
	Guest int `json:"guest"`
	Status    int      `json:"status"`
	Points    int      `json:"points"`
	Streak    int      `json:"streak"`
	MaxStreak int      `json:"max_streak"`
	CreatedOn int64    `json:"created_on"`
}

// DisplayName 昵称优先
func (c *Child) DisplayName() string {
	if c.Nickname != "" {
		return c.Nickname
	}
	return c.Name
}

const ctxKey = "sb.session"

// Load 按账号 id 读出会话（账号、角色、家庭成员）
func Load(ctx context.Context, userID int64) (*Session, error) {
	var u *User
	if err := store.Sys("sys_user").Ctx(ctx).Where("id", userID).Scan(&u); err != nil {
		return nil, err
	}
	if u == nil || u.Status != 1 {
		return nil, resp.Expired("账号不存在或已停用，请重新登录")
	}
	s := &Session{User: u}
	if err := store.Sys("sys_role r").Ctx(ctx).
		InnerJoin("sys_user_role ur", "ur.role_id = r.id").
		Where("ur.user_id", userID).Where("r.status", 1).
		Fields("r.id, r.name, r.role_key").Scan(&s.Roles); err != nil {
		return nil, err
	}
	for _, r := range s.Roles {
		if r.RoleKey == "admin" {
			s.Super = true
		}
	}
	if id, _ := g.Model("family_child").Ctx(ctx).Where("sys_user_id", userID).Value("id"); id != nil && id.Int64() > 0 {
		s.Member = &Member{Id: id.Int64(), Role: "child"}
	} else if id, _ := g.Model("family_parent").Ctx(ctx).Where("sys_user_id", userID).Value("id"); id != nil && id.Int64() > 0 {
		s.Member = &Member{Id: id.Int64(), Role: "parent"}
	}
	return s, nil
}

// Set / Current 把会话放进请求上下文（鉴权中间件写入）
func Set(r *ghttp.Request, s *Session) { r.SetCtxVar(ctxKey, s) }

func Current(r *ghttp.Request) *Session {
	if v := r.GetCtxVar(ctxKey); !v.IsNil() {
		if s, ok := v.Val().(*Session); ok {
			return s
		}
	}
	return nil
}

// Perms 权限标识（超级管理员 *:*:*）
func Perms(ctx context.Context, s *Session) ([]string, error) {
	if s.Super {
		return []string{"*:*:*"}, nil
	}
	ids := roleIDs(s)
	if len(ids) == 0 {
		return []string{}, nil
	}
	arr, err := store.Sys("sys_menu m").Ctx(ctx).
		InnerJoin("sys_role_menu rm", "rm.menu_id = m.id").
		WhereIn("rm.role_id", ids).Where("m.status", 1).WhereNot("m.perms", "").
		Distinct().Array("m.perms")
	out := make([]string, 0, len(arr))
	for _, v := range arr {
		out = append(out, v.String())
	}
	return out, err
}

func roleIDs(s *Session) []int64 {
	ids := make([]int64, 0, len(s.Roles))
	for _, r := range s.Roles {
		ids = append(ids, r.Id)
	}
	return ids
}

// MenuIDs 能看到的菜单（超级管理员全部）
func MenuIDs(ctx context.Context, s *Session) ([]int64, error) {
	m := store.Sys("sys_menu").Ctx(ctx).Where("status", 1)
	if !s.Super {
		ids := roleIDs(s)
		if len(ids) == 0 {
			return []int64{}, nil
		}
		sub := store.Sys("sys_role_menu").Ctx(ctx).WhereIn("role_id", ids).Fields("menu_id")
		m = m.WhereIn("id", sub)
	}
	arr, err := m.Array("id")
	out := make([]int64, 0, len(arr))
	for _, v := range arr {
		out = append(out, v.Int64())
	}
	return out, err
}

// VisibleChildIDs 数据范围：all=true 表示全部孩子
func VisibleChildIDs(ctx context.Context, s *Session) (ids []int64, all bool, err error) {
	if s.Super || s.Member == nil {
		return nil, true, nil
	}
	if s.Member.Role == "child" {
		return []int64{s.Member.Id}, false, nil
	}
	arr, err := g.Model("family_parent_child").Ctx(ctx).Where("parent_id", s.Member.Id).Array("child_id")
	for _, v := range arr {
		ids = append(ids, v.Int64())
	}
	return ids, false, err
}

// ChildOr404 取一个当前账号有权查看的孩子
func ChildOr404(r *ghttp.Request, id int64) (*Child, error) {
	ctx := r.Context()
	s := Current(r)
	if s == nil {
		return nil, resp.Expired("请先登录")
	}
	ids, all, err := VisibleChildIDs(ctx, s)
	if err != nil {
		return nil, err
	}
	ok := all
	for _, x := range ids {
		if x == id {
			ok = true
		}
	}
	var c *Child
	if ok {
		if err := g.Model("family_child").Ctx(ctx).Where("id", id).Scan(&c); err != nil {
			return nil, err
		}
	}
	if c == nil {
		return nil, resp.Fail("孩子不存在或无权查看")
	}
	return c, nil
}

// ---------------------------------------------------------------- 家庭

// ChildParentUserIDs 孩子的家长们绑定的登录账号（没绑定的不算）
func ChildParentUserIDs(ctx context.Context, childID int64) ([]int64, error) {
	pids, err := g.Model("family_parent_child").Ctx(ctx).Where("child_id", childID).Array("parent_id")
	if err != nil || len(pids) == 0 {
		return []int64{}, err
	}
	arr, err := g.Model("family_parent").Ctx(ctx).WhereIn("id", pids).WhereGT("sys_user_id", 0).Array("sys_user_id")
	out := make([]int64, 0, len(arr))
	for _, v := range arr {
		out = append(out, v.Int64())
	}
	return out, err
}

// FamilyUserIDs 一个家庭里所有家长的账号 id（家长账号：自己和孩子们的其他家长；孩子账号：自己的家长；管理员：自己）
func FamilyUserIDs(ctx context.Context, s *Session) ([]int64, error) {
	if s.Member == nil {
		return []int64{s.User.Id}, nil
	}
	var kids []int64
	if s.Member.Role == "child" {
		kids = []int64{s.Member.Id}
	} else {
		arr, err := g.Model("family_parent_child").Ctx(ctx).Where("parent_id", s.Member.Id).Array("child_id")
		if err != nil {
			return nil, err
		}
		for _, v := range arr {
			kids = append(kids, v.Int64())
		}
	}
	seen := map[int64]bool{}
	out := []int64{}
	add := func(id int64) {
		if id > 0 && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	for _, k := range kids {
		ids, err := ChildParentUserIDs(ctx, k)
		if err != nil {
			return nil, err
		}
		for _, id := range ids {
			add(id)
		}
	}
	if s.Member.Role != "child" {
		add(s.User.Id)
	}
	return out, nil
}

func minID(ids []int64) int64 {
	var m int64
	for _, id := range ids {
		if id > 0 && (m == 0 || id < m) {
			m = id
		}
	}
	return m
}

// FamilyKey 家庭的编号：家长账号里最小的 id（同前端 familyKey）；没有家庭时用自己的账号 id
func FamilyKey(ctx context.Context, s *Session) (int64, error) {
	ids, err := FamilyUserIDs(ctx, s)
	if err != nil {
		return 0, err
	}
	if k := minID(ids); k > 0 {
		return k, nil
	}
	return s.User.Id, nil
}

// ChildFamilyKey 孩子所在家庭的编号（同前端 childFamilyKey）
func ChildFamilyKey(ctx context.Context, childID int64) (int64, error) {
	ids, err := ChildParentUserIDs(ctx, childID)
	return minID(ids), err
}

// HasPerm 有没有某个权限（超级管理员全部有）
func HasPerm(ctx context.Context, s *Session, perm string) bool {
	if s.Super {
		return true
	}
	perms, err := Perms(ctx, s)
	if err != nil {
		return false
	}
	for _, p := range perms {
		if p == perm || p == "*:*:*" {
			return true
		}
	}
	return false
}

// IsChild 当前账号是不是孩子
func (s *Session) IsChild() bool { return s.Member != nil && s.Member.Role == "child" }
