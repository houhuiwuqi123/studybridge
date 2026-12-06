package controller

import (
	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/library/store"
	"studybridge/internal/service/account"
	"studybridge/internal/service/study"
)

// visibleChildren 当前账号能看到的孩子（数据范围）
func visibleChildren(r *ghttp.Request) ([]*account.Child, error) {
	ctx := r.Context()
	ids, all, err := account.VisibleChildIDs(ctx, account.Current(r))
	if err != nil {
		return nil, err
	}
	var list []*account.Child
	if !all && len(ids) == 0 {
		return list, nil
	}
	m := g.Model("family_child").Ctx(ctx).OrderAsc("id")
	if !all {
		m = m.WhereIn("id", ids)
	} else {
		m = m.Where("guest", 0) // 后台不列孩子端的体验账号
	}
	err = m.Scan(&list)
	return list, err
}

// ChildOptions GET family/child/options：顶部切换孩子用
func ChildOptions(r *ghttp.Request) (any, error) {
	list, err := visibleChildren(r)
	if err != nil {
		return nil, err
	}
	out := []g.Map{}
	for _, c := range list {
		if c.Status != 1 {
			continue
		}
		interests := c.Interests
		if interests == nil {
			interests = []string{}
		}
		out = append(out, g.Map{"id": c.Id, "name": c.Name, "nickname": c.Nickname, "avatar": c.Avatar, "grade": c.Grade, "interests": interests, "guest": c.Guest == 1})
	}
	return out, nil
}

// ChildList GET family/child/list?page&page_size&name：孩子列表（带家长）
func ChildList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	list, err := visibleChildren(r)
	if err != nil {
		return nil, err
	}
	name := r.Get("keyword", r.Get("name").String()).String()
	grade := r.Get("grade").Int()
	page, size := r.Get("page", 1).Int(), r.Get("page_size", 10).Int()
	if page < 1 {
		page = 1
	}
	if size < 1 || size > 100 {
		size = 10
	}
	filtered := []*account.Child{}
	for _, c := range list {
		if (name == "" || containsFold(c.Name, name) || containsFold(c.Nickname, name)) && (grade == 0 || c.Grade == grade) {
			filtered = append(filtered, c)
		}
	}
	total := len(filtered)
	from, to := (page-1)*size, page*size
	if from > total {
		from = total
	}
	if to > total {
		to = total
	}
	rows := []g.Map{}
	for _, c := range filtered[from:to] {
		parents, err := g.Model("family_parent p").Ctx(ctx).InnerJoin("family_parent_child pc", "pc.parent_id = p.id").
			Where("pc.child_id", c.Id).Fields("p.id, p.name, p.relation").All()
		if err != nil {
			return nil, err
		}
		username := ""
		if c.SysUserId > 0 {
			v, _ := store.Sys("sys_user").Ctx(ctx).Where("id", c.SysUserId).Value("username")
			username = v.String()
		}
		streak := study.Streak(ctx, c.Id)
		badges, _ := g.Model("child_badge").Ctx(ctx).Where("child_id", c.Id).Count()
		interests := c.Interests
		if interests == nil {
			interests = []string{}
		}
		rows = append(rows, g.Map{
			"id": c.Id, "name": c.Name, "nickname": c.Nickname, "avatar": c.Avatar, "gender": c.Gender, "grade": c.Grade,
			"school": c.School, "birthday": c.Birthday, "interests": interests, "parents": parents.List(),
			"sys_user_id": c.SysUserId, "username": username, "status": c.Status, "points": c.Points,
			"streak": streak, "max_streak": max(c.MaxStreak, streak), "badge_count": badges, "created_on": c.CreatedOn,
		})
	}
	return resp.Page(rows, page, size, total), nil
}

func containsFold(s, sub string) bool {
	return len(sub) == 0 || (len(s) >= len(sub) && indexFold(s, sub) >= 0)
}

func indexFold(s, sub string) int {
	rs, rsub := []rune(s), []rune(sub)
	for i := 0; i+len(rsub) <= len(rs); i++ {
		if string(rs[i:i+len(rsub)]) == string(rsub) {
			return i
		}
	}
	return -1
}
