package controller

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/academy"
	"studybridge/internal/service/account"
	"studybridge/internal/service/llm"
)

// 探索工坊：每个挑战可以反复尝试，没有分数；尝试记录就是作品集

type labChallenge struct {
	Id    int64
	Kind  string
	Title string
	Def   map[string]any
	Row   gdb.Record
}

func labChallengeOr404(ctx context.Context, id int64) (*labChallenge, error) {
	row, err := g.Model("lab_challenge").Ctx(ctx).Where("id", id).Where("status", 1).One()
	if err != nil {
		return nil, err
	}
	if row.IsEmpty() {
		return nil, resp.Fail("挑战不存在")
	}
	c := &labChallenge{Id: row["id"].Int64(), Kind: row["kind"].String(), Title: row["title"].String(), Row: row}
	_ = json.Unmarshal([]byte(row["def"].String()), &c.Def)
	return c, nil
}

func (c *labChallenge) out() g.Map {
	return g.Map{"id": c.Id, "kind": c.Kind, "emoji": c.Row["emoji"].String(), "title": c.Title, "tag": c.Row["tag"].String(), "intro": c.Row["intro"].String(),
		"status": c.Row["status"].Int(), "sort": c.Row["sort"].Int(), c.Kind: c.Def}
}

// labLockedReason 星辰学院：挑战所在的知识星还暗着（和它相连的还没点亮），就不能开始
func labLockedReason(ctx context.Context, childID int64, title string) string {
	at := academy.LabNodes(title)
	if len(at) == 0 {
		return ""
	}
	rows, err := starsOf(ctx, childID)
	if err != nil {
		return ""
	}
	for _, x := range at {
		if academy.State(x.Node, litSet(rows, x.Course)) != "locked" {
			return ""
		}
	}
	return "先点亮「" + strings.Join(academy.NeedNames(at[0].Course, at[0].Node, litSet(rows, at[0].Course)), "、") + "」，这颗星才会亮起来"
}

func attemptOut(a gdb.Record) g.Map {
	var log any
	_ = json.Unmarshal([]byte(a["log"].String()), &log)
	out := g.Map{"id": a["id"].Int64(), "child_id": a["child_id"].Int64(), "challenge_id": a["challenge_id"].Int64(), "kind": a["kind"].String(), "no": a["no"].Int(),
		"status": a["status"].String(), "created_on": a["created_on"].Int64(), "modified_on": a["modified_on"].Int64()}
	if log != nil {
		out[a["kind"].String()] = log
	}
	return out
}

// labStatsOf 足迹（不是分数）：试过几个挑战、一共尝试几次、其中重来的几次、留下几件作品
func labStatsOf(ctx context.Context, childID int64) g.Map {
	atts, _ := g.Model("lab_attempt").Ctx(ctx).Fields("challenge_id, no, status").Where("child_id", childID).All()
	tried := map[int64]bool{}
	retries, works := 0, 0
	for _, a := range atts {
		tried[a["challenge_id"].Int64()] = true
		if a["no"].Int() > 1 {
			retries++
		}
		if a["status"].String() == "done" {
			works++
		}
	}
	return g.Map{"challenges": len(tried), "attempts": len(atts), "retries": retries, "works": works}
}

// LabHistory GET lab/history：这个挑战的每一次尝试（新的在前）
func LabHistory(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	rows, err := g.Model("lab_attempt").Ctx(ctx).Where("child_id", c.Id).Where("challenge_id", r.Get("challenge_id").Int64()).OrderDesc("no").OrderDesc("id").All()
	if err != nil {
		return nil, err
	}
	out := []g.Map{}
	for _, a := range rows {
		out = append(out, attemptOut(a))
	}
	return out, nil
}

// LabAttemptStart POST lab/attempt/start：接着做到一半的那次；restart=true 放下它重新开始
func LabAttemptStart(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	ch, err := labChallengeOr404(ctx, r.Get("challenge_id").Int64())
	if err != nil {
		return nil, err
	}
	if why := labLockedReason(ctx, c.Id, ch.Title); why != "" {
		return nil, resp.Fail(why)
	}
	doing, err := g.Model("lab_attempt").Ctx(ctx).Where("child_id", c.Id).Where("challenge_id", ch.Id).Where("status", "doing").One()
	if err != nil {
		return nil, err
	}
	if !doing.IsEmpty() {
		if !r.Get("restart").Bool() {
			return attemptOut(doing), nil
		}
		if _, err := g.Model("lab_attempt").Ctx(ctx).Where("id", doing["id"]).Delete(); err != nil {
			return nil, err
		}
	}
	done, err := g.Model("lab_attempt").Ctx(ctx).Where("child_id", c.Id).Where("challenge_id", ch.Id).Where("status", "done").Count()
	if err != nil {
		return nil, err
	}
	now := time.Now().Unix()
	id, err := g.Model("lab_attempt").Ctx(ctx).Data(g.Map{"child_id": c.Id, "challenge_id": ch.Id, "kind": ch.Kind, "no": done + 1, "status": "doing", "created_on": now, "modified_on": now}).InsertAndGetId()
	if err != nil {
		return nil, err
	}
	row, err := g.Model("lab_attempt").Ctx(ctx).Where("id", id).One()
	if err != nil {
		return nil, err
	}
	return attemptOut(row), nil
}

// LabAttemptSave POST lab/attempt/save：存这次的过程；status=done 表示这一次结束（成没成都算）
func LabAttemptSave(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	a, err := g.Model("lab_attempt").Ctx(ctx).Where("id", r.Get("id").Int64()).One()
	if err != nil {
		return nil, err
	}
	if a.IsEmpty() {
		return nil, resp.Fail("记录不存在")
	}
	if _, err := account.ChildOr404(r, a["child_id"].Int64()); err != nil {
		return nil, err
	}
	if a["status"].String() == "done" {
		return nil, resp.Fail("这一次已经记下来了，想再试就开始新的一次")
	}
	data := g.Map{"modified_on": time.Now().Unix(), "status": "doing"}
	if r.Get("status").String() == "done" {
		data["status"] = "done"
	}
	if v := r.Get(a["kind"].String()); !v.IsNil() {
		raw := jsonStr(v.Val())
		if len(raw) > 200000 {
			return nil, resp.Fail("记录太长了")
		}
		data["log"] = raw
	}
	if _, err := g.Model("lab_attempt").Ctx(ctx).Where("id", a["id"]).Data(data).Update(); err != nil {
		return nil, err
	}
	row, err := g.Model("lab_attempt").Ctx(ctx).Where("id", a["id"]).One()
	if err != nil {
		return nil, err
	}
	return attemptOut(row), nil
}

func quoteShort(s string) string {
	if r := []rune(s); len(r) > 24 {
		return string(r[:24]) + "…"
	}
	return s
}

// askReplyRules 大问题：助手站到对面反问（同前端 mock/lab.ts labAskReplyText，没有大模型时用）
func askReplyRules(def map[string]any, side string, step int, text string) string {
	sides := g.NewVar(def["sides"]).Strings()
	var counters [][]string
	_ = g.NewVar(def["counters"]).Scan(&counters)
	idx := -1
	for i, s := range sides {
		if s == side {
			idx = i
		}
	}
	ack := ""
	if text != "" {
		ack = "你说“" + quoteShort(text) + "”。"
	}
	if step >= 2 {
		return ack + "再给你一个新情况：" + g.NewVar(def["twist"]).String()
	}
	q := ""
	if idx >= 0 && idx < len(counters) && step < len(counters[idx]) {
		q = counters[idx][step]
	} else if len(sides) > 0 && step%len(sides) < len(counters) && len(counters[step%len(sides)]) > 0 {
		q = counters[step%len(sides)][0]
	}
	lead := "再换一个角度："
	if step == 0 {
		lead = "那我两边各问你一个："
		if idx >= 0 {
			lead = "我来站到你对面："
		}
	}
	return ack + lead + q
}

// LabAskReply POST lab/ask/reply：大问题，助手站在对面反问（不评对错，不给答案）
func LabAskReply(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	ch, err := labChallengeOr404(ctx, r.Get("challenge_id").Int64())
	if err != nil {
		return nil, err
	}
	if ch.Kind != "ask" {
		return nil, resp.Fail("这个挑战不是大问题")
	}
	side, step, text := r.Get("side").String(), r.Get("step").Int(), clipStr(r.Get("text").String(), 500)
	ref := fmt.Sprintf("大问题：%s\n可以站的几边：%s\n参考反问：%s\n新情况：%s", g.NewVar(ch.Def["question"]).String(), strings.Join(g.NewVar(ch.Def["sides"]).Strings(), " / "), jsonStr(ch.Def["counters"]), g.NewVar(ch.Def["twist"]).String())
	stage := "孩子刚表态，你站到对面，用一个具体的问题反问他"
	if side == "" {
		stage = "孩子还没想好站哪边，两边各问一个让他想清楚的问题"
	}
	if step >= 2 {
		stage = "用“新情况”考验他：如果……你还这样想吗？"
	} else if step == 1 {
		stage = "换一个角度再问一个问题"
	}
	user := fmt.Sprintf("%s\n\n孩子站的一边：%s\n第 %d 轮\n孩子刚说：%s\n这一轮要做的：%s", ref, orText(side, "还没想好"), step+1, orText(text, "（没说）"), stage)
	res, err := llm.Chat(ctx, llm.Request{Scene: "lab_ask", ChildID: c.Id, System: "你在和一个小学生讨论一个没有标准答案的大问题。你的任务是站在他的对面提问，帮他把理由想清楚：不评对错、不给答案、不说教，先复述他的话，再问一个具体的问题。不超过 80 字，只输出你要说的话。", Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 400})
	if err != nil || strings.TrimSpace(res.Text) == "" {
		return g.Map{"reply": askReplyRules(ch.Def, side, step, text)}, nil
	}
	return g.Map{"reply": clipStr(strings.TrimSpace(res.Text), 300)}, nil
}

// LabPhoto POST lab/photo：造物挑战拍的作品照片（存到 storage/media/lab，随机文件名）
func LabPhoto(r *ghttp.Request) (any, error) {
	if _, err := account.ChildOr404(r, r.Get("child_id").Int64()); err != nil {
		return nil, err
	}
	up := r.GetUploadFile("file")
	if up == nil {
		return nil, resp.Fail("请选一张照片")
	}
	ext := strings.ToLower(filepath.Ext(up.Filename))
	if !strings.HasPrefix(up.Header.Get("Content-Type"), "image/") || (ext != ".jpg" && ext != ".jpeg" && ext != ".png" && ext != ".webp" && ext != ".gif") {
		return nil, resp.Fail("请选一张照片（jpg / png / webp）")
	}
	if up.Size > 15<<20 {
		return nil, resp.Fail("照片不能超过 15 MB")
	}
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	up.Filename = hex.EncodeToString(b) + ext
	dir := filepath.Join(storageDir(), "media", "lab")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	if _, err := up.Save(dir); err != nil {
		return nil, err
	}
	scheme := "http"
	if r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https" {
		scheme = "https"
	}
	return g.Map{"url": fmt.Sprintf("%s://%s/media/lab/%s", scheme, r.Host, up.Filename)}, nil
}

// LabAttempts GET lab/attempts：作品集（所有尝试）
func LabAttempts(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	m := g.Model("lab_attempt").Ctx(ctx).Safe().Where("child_id", c.Id)
	if k := r.Get("kind").String(); k != "" {
		m = m.Where("kind", k)
	}
	page, size := pageArgs(r)
	total, err := m.Count()
	if err != nil {
		return nil, err
	}
	rows, err := m.OrderDesc("modified_on").OrderDesc("no").Page(page, size).All()
	if err != nil {
		return nil, err
	}
	chs := map[int64]g.Map{}
	list := []g.Map{}
	for _, a := range rows {
		item := attemptOut(a)
		cid := a["challenge_id"].Int64()
		if _, ok := chs[cid]; !ok {
			if ch, err := labChallengeOr404(ctx, cid); err == nil {
				chs[cid] = ch.out()
			} else {
				chs[cid] = nil
			}
		}
		item["challenge"] = chs[cid]
		list = append(list, item)
	}
	out := resp.Page(list, page, size, total)
	out["stats"] = labStatsOf(ctx, c.Id)
	return out, nil
}
