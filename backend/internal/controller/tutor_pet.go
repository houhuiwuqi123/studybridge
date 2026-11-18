package controller

import (
	"encoding/json"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
)

// 学习助手的养成状态：前端以浏览器本地为主，这里只存一份同步副本
//   规则很简单——两边比 updated（最后一次改动的毫秒时间），谁新用谁

// AiTutorPet GET ai/tutor/pet?child_id → {state, updated}；没存过 state 为 null
func AiTutorPet(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	row, err := g.Model("tutor_pet").Ctx(ctx).Where("child_id", c.Id).One()
	if err != nil {
		return nil, err
	}
	if row.IsEmpty() {
		return g.Map{"state": nil, "updated": 0}, nil
	}
	var state any
	_ = json.Unmarshal([]byte(row["data"].String()), &state)
	return g.Map{"state": state, "updated": row["updated"].Int64()}, nil
}

// AiTutorPetSave POST ai/tutor/pet/save {child_id, state, updated}
// 传来的比库里的新才保存；库里的更新（别的设备刚改过）就不覆盖，把库里的返回去让前端用
func AiTutorPetSave(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	state := r.Get("state")
	if state.IsNil() || !state.IsMap() {
		return nil, resp.Fail("状态格式不对")
	}
	b, _ := json.Marshal(state.Map())
	if len(b) > 16<<10 {
		return nil, resp.Fail("状态太大了")
	}
	updated := r.Get("updated").Int64()
	// 前端时钟偏得离谱（比服务器快一天以上）就按服务器时间算，免得这份永远“最新”
	if now := time.Now().UnixMilli(); updated <= 0 || updated > now+86400000 {
		updated = now
	}
	row, err := g.Model("tutor_pet").Ctx(ctx).Where("child_id", c.Id).One()
	if err != nil {
		return nil, err
	}
	if !row.IsEmpty() && row["updated"].Int64() > updated {
		var cur any
		_ = json.Unmarshal([]byte(row["data"].String()), &cur)
		return g.Map{"applied": false, "state": cur, "updated": row["updated"].Int64()}, nil
	}
	_, err = g.Model("tutor_pet").Ctx(ctx).Data(g.Map{"child_id": c.Id, "data": string(b), "updated": updated, "modified_on": time.Now().Unix()}).Save()
	if err != nil {
		return nil, err
	}
	return g.Map{"applied": true, "updated": updated}, nil
}
