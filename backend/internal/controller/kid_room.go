package controller

import (
	"encoding/json"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
)

// 孩子端“我的小书屋”的布局：前端定义家具目录和格式，后端只按孩子存一份 JSON（多台设备按 updated 毫秒谁新用谁）

// KidRoom GET kid/room?child_id=：没装扮过返回 layout=null（前端用默认布局）
func KidRoom(r *ghttp.Request) (any, error) {
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	row, err := g.Model("kid_room").Ctx(r.Context()).Where("child_id", c.Id).One()
	if err != nil {
		return nil, err
	}
	if row.IsEmpty() {
		return g.Map{"layout": nil, "updated": 0}, nil
	}
	return g.Map{"layout": json.RawMessage(row["layout"].String()), "updated": row["updated_on"].Int64()}, nil
}

// KidRoomSave POST kid/room/save：child_id、layout（对象）、updated（毫秒）；服务器上的更新就不覆盖，返回服务器上的
func KidRoomSave(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	raw, err := json.Marshal(r.Get("layout").Map())
	if err != nil || len(raw) < 10 {
		return nil, resp.Fail("布局不对")
	}
	if len(raw) > 64*1024 {
		return nil, resp.Fail("东西太多啦，书屋放不下了")
	}
	updated := r.Get("updated").Int64()
	if updated <= 0 {
		updated = time.Now().UnixMilli()
	}
	old, err := g.Model("kid_room").Ctx(ctx).Where("child_id", c.Id).One()
	if err != nil {
		return nil, err
	}
	if !old.IsEmpty() && old["updated_on"].Int64() > updated {
		return g.Map{"applied": false, "layout": json.RawMessage(old["layout"].String()), "updated": old["updated_on"].Int64()}, nil
	}
	if _, err := g.Model("kid_room").Ctx(ctx).Data(g.Map{"child_id": c.Id, "layout": string(raw), "updated_on": updated}).Save(); err != nil {
		return nil, err
	}
	return g.Map{"applied": true, "updated": updated}, nil
}

// KidRoomReset POST kid/room/reset：child_id；删掉存的那份（管理用：孩子端的“恢复默认”是保存一份带当前时间的默认布局，
// 这样别的设备也会跟着恢复；删行的话别的设备会把旧布局推回来）
func KidRoomReset(r *ghttp.Request) (any, error) {
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	_, err = g.Model("kid_room").Ctx(r.Context()).Where("child_id", c.Id).Delete()
	return nil, err
}
