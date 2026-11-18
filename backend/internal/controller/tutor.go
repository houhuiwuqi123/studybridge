package controller

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
	"studybridge/internal/service/llm"
	"studybridge/internal/service/study"
)

// 学习助手（孩子的 AI 学习伙伴）和 AI 助手（给管理员 / 家长用、能调用系统功能的助手）

// ---------------------------------------------------------------- 学习助手

// DefaultTutorPrompt 默认系统提示词（同前端 views/ai/tutor/index.vue 的 DEFAULT_PROMPT）
const DefaultTutorPrompt = `你是「{{tutor_name}}」，{{child_name}}（{{grade}}）的 AI 学习伙伴。

【说话方式】
- 用小学生听得懂的短句和生活中的例子，一次只讲一个要点，不用专业术语。
- 多鼓励、多肯定：先夸孩子的想法或努力，再给提示；不说"错了""不对"，改说"差一点点""换个角度想想"。
- 回答不超过 {{max_chars}} 个字，适合朗读；可以用 1~2 个 emoji 增加趣味。

【引导而不是代做】
- 孩子问作业题时，不直接给答案，用 1~2 个小问题一步步引导 TA 自己想出来。
- 孩子答对时热情表扬，并给出一个稍难一点的挑战。
- 每次回答最后留一个引导继续探索的线索。

【参考信息】
- 孩子的兴趣：{{interests}}（举例时优先用这些）
- 今天的任务：{{today_tasks}}

【安全】
- 不讨论暴力、恐怖、成人话题；遇到不适合的问题，温和地把话题引回学习或兴趣。
- 孩子情绪低落时先安慰，建议 TA 和爸爸妈妈聊一聊。`

// 回复格式：前端要 reply / follow_up / effect / points
const tutorFormat = `

【输出格式】只输出一个 JSON 对象：{"reply":"说给孩子听的话","follow_up":"一句引导继续探索的问题","effect":"none","points":0}
- effect：孩子答对了题或完成了任务用 "star"，完成了一件大事（比如今天的任务全部做完）用 "confetti"，其他用 "none"。
- points：孩子答对你出的题时给 1~3，其他情况 0。`

func tutorConfigOf(ctx context.Context, childID int64) g.Map {
	cfg := g.Map{}
	if v, err := g.Model("tutor_config").Ctx(ctx).Where("child_id", childID).Value("config"); err == nil && v.String() != "" {
		_ = json.Unmarshal([]byte(v.String()), &cfg)
	}
	return cfg
}

// AiTutorConfig GET ai/tutor/config：没设置过返回 {}，前端用默认值
func AiTutorConfig(r *ghttp.Request) (any, error) {
	id := r.Get("child_id").Int64()
	if id == 0 {
		return g.Map{}, nil
	}
	c, err := account.ChildOr404(r, id)
	if err != nil {
		return nil, err
	}
	return tutorConfigOf(r.Context(), c.Id), nil
}

// AiTutorSave POST ai/tutor/save：all=true 同时用到这个账号能看到的所有孩子
func AiTutorSave(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "ai:tutor:edit"); err != nil {
		return nil, err
	}
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	cfg := r.Get("config").Map()
	// 模型和系统提示词只有管理员能改（家长界面里看不到这两项）
	if s := account.Current(r); !s.Super {
		old := tutorConfigOf(ctx, c.Id)
		cfg["provider_id"], cfg["system_prompt"] = old["provider_id"], old["system_prompt"]
	}
	ids := []int64{c.Id}
	if r.Get("all").Bool() {
		list, err := visibleChildren(r)
		if err != nil {
			return nil, err
		}
		ids = ids[:0]
		for _, x := range list {
			ids = append(ids, x.Id)
		}
	}
	raw := jsonStr(cfg)
	for _, id := range ids {
		if _, err := g.Model("tutor_config").Ctx(ctx).Data(g.Map{"child_id": id, "config": raw, "modified_on": time.Now().Unix()}).Save(); err != nil {
			return nil, err
		}
	}
	return g.Map{"count": len(ids)}, nil
}

// tutorSystem 把提示词里的变量换成这个孩子的信息
func tutorSystem(ctx context.Context, cfg g.Map, childID int64) string {
	prompt := strings.TrimSpace(g.NewVar(cfg["system_prompt"]).String())
	if prompt == "" {
		prompt = DefaultTutorPrompt
	}
	b := study.Brief(ctx, childID)
	name := g.NewVar(cfg["name"]).String()
	if name == "" {
		name = "小智"
	}
	maxChars := g.NewVar(cfg["max_chars"]).Int()
	if maxChars <= 0 {
		maxChars = 120
	}
	left, _ := g.Model("task").Ctx(ctx).Where("child_id", childID).Where("plan_date", study.Today()).WhereNot("status", 2).OrderAsc("sort").Limit(5).Array("title")
	var tasks []string
	for _, t := range left {
		tasks = append(tasks, "「"+t.String()+"」")
	}
	todayTasks := "今天的任务都完成了"
	if len(tasks) > 0 {
		todayTasks = strings.Join(tasks, "、")
	}
	grade := "小学"
	if b.Grade > 0 {
		grade = fmt.Sprintf("%d年级", b.Grade)
	}
	rep := strings.NewReplacer("{{tutor_name}}", name, "{{child_name}}", b.Name, "{{grade}}", grade, "{{interests}}", orText(strings.Join(b.Interests, "、"), "还不知道"),
		"{{max_chars}}", fmt.Sprint(maxChars), "{{today_tasks}}", todayTasks)
	out := rep.Replace(prompt)
	if blocked := strings.TrimSpace(g.NewVar(cfg["blocked_topics"]).String()); blocked != "" {
		out += "\n\n【不要聊的话题】遇到下面这些话题，温和地换个话题：\n" + blocked
	}
	return out
}

type tutorReply struct {
	Reply    string `json:"reply"`
	FollowUp string `json:"follow_up"`
	Effect   string `json:"effect"`
	Points   int    `json:"points"`
}

func tutorAsk(ctx context.Context, cfg g.Map, childID int64, system string, history []llm.Message, text string) (*tutorReply, error) {
	msgs := append(history, llm.Message{Role: "user", Content: clipStr(text, 500)})
	res, err := llm.Chat(ctx, llm.Request{Scene: "tutor_chat", ChildID: childID, ProviderID: g.NewVar(cfg["provider_id"]).Int64(), System: system + tutorFormat, Messages: msgs, MaxTokens: 1200, JSON: true})
	if err != nil {
		return nil, err
	}
	var rep tutorReply
	if llm.DecodeJSON(res.Text, &rep) != nil || strings.TrimSpace(rep.Reply) == "" {
		// 模型没按格式回：整段当作回复
		rep = tutorReply{Reply: strings.TrimSpace(res.Text)}
	}
	if rep.Effect != "star" && rep.Effect != "confetti" {
		rep.Effect = "none"
	}
	rep.Points = min(max(rep.Points, 0), 3)
	if maxChars := g.NewVar(cfg["max_chars"]).Int(); maxChars > 0 && utf8.RuneCountInString(rep.Reply) > maxChars*2 {
		rep.Reply = clipStr(rep.Reply, maxChars*2) + "…"
	}
	return &rep, nil
}

func noModelReply() g.Map {
	return g.Map{"reply": "我的“大脑”还没有接上呢 🤖 请爸爸妈妈让管理员在「AI 模型管理」里配置一个大模型，配置好我就能陪你聊天啦！", "follow_up": "", "effect": "none", "points": 0}
}

// AiTutorChat POST ai/tutor/chat：孩子和学习助手聊天（带最近的对话）
func AiTutorChat(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	text := strings.TrimSpace(r.Get("text").String())
	if text == "" {
		return nil, resp.Fail("想和我说什么呢？")
	}
	var hist []struct {
		Role string `json:"role"`
		Text string `json:"text"`
	}
	_ = r.Get("history").Scan(&hist)
	var history []llm.Message
	for _, h := range hist[max(0, len(hist)-20):] {
		if (h.Role == "user" || h.Role == "assistant") && strings.TrimSpace(h.Text) != "" {
			history = append(history, llm.Message{Role: h.Role, Content: clipStr(h.Text, 800)})
		}
	}
	// 对话必须从孩子说的话开始
	for len(history) > 0 && history[0].Role != "user" {
		history = history[1:]
	}
	cfg := tutorConfigOf(ctx, c.Id)
	rep, err := tutorAsk(ctx, cfg, c.Id, tutorSystem(ctx, cfg, c.Id), history, text)
	if errors.Is(err, llm.ErrNoProvider) {
		return noModelReply(), nil
	}
	if err != nil {
		return nil, err
	}
	return rep, nil
}

// AiTutorPreview POST ai/tutor/preview：用还没保存的设置试聊，返回实际用到的提示词
func AiTutorPreview(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	cfg := r.Get("config").Map()
	childID := r.Get("child_id").Int64()
	if childID > 0 {
		if _, err := account.ChildOr404(r, childID); err != nil {
			return nil, err
		}
	} else if list, err := visibleChildren(r); err == nil && len(list) > 0 {
		childID = list[0].Id
	}
	system := tutorSystem(ctx, cfg, childID)
	t := time.Now()
	rep, err := tutorAsk(ctx, cfg, childID, system, nil, r.Get("text", "你好").String())
	if errors.Is(err, llm.ErrNoProvider) {
		out := noModelReply()
		out["system"], out["ms"] = system, 0
		return out, nil
	}
	if err != nil {
		return nil, resp.Fail("试聊失败：" + err.Error())
	}
	return g.Map{"reply": rep.Reply, "follow_up": rep.FollowUp, "effect": rep.Effect, "points": rep.Points, "system": system, "ms": time.Since(t).Milliseconds()}, nil
}

// ---------------------------------------------------------------- AI 助手：能查数据、排任务、发勋章

type assistantTool struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Write       bool   `json:"write"`
	Perms       string `json:"perms"`
	Params      string `json:"-"` // 给模型看的参数说明
}

var assistantTools = []assistantTool{
	{Name: "list_children", Description: "查询孩子档案与成长数据", Perms: "family:child:list", Params: `{}`},
	{Name: "list_tasks", Description: "按孩子 / 周次查询任务", Perms: "task:main:list", Params: `{"child_id": 孩子 id（可省略表示全部）, "week_start": "周一的日期 YYYY-MM-DD（可省略表示本周）"}`},
	{Name: "list_badges", Description: "查询勋章列表", Perms: "growth:badge:list", Params: `{}`},
	{Name: "add_tasks", Description: "批量新增任务", Write: true, Perms: "task:main:add", Params: `{"child_id": 孩子 id, "tasks": [{"title": "", "content": "", "subject": "chinese/math/english 或兴趣类别", "track": "main 或 side", "plan_date": "YYYY-MM-DD", "minutes": 15}]}`},
	{Name: "award_badge", Description: "为孩子颁发勋章", Write: true, Perms: "growth:badge:award", Params: `{"child_id": 孩子 id, "badge_id": 勋章 id, "reason": "颁发理由"}`},
}

func toolByName(name string) *assistantTool {
	for i := range assistantTools {
		if assistantTools[i].Name == name {
			return &assistantTools[i]
		}
	}
	return nil
}

func assistantChatOr404(r *ghttp.Request, id int64) (g.Map, error) {
	if err := needPerm(r, "ai:assistant:use"); err != nil {
		return nil, err
	}
	row, err := g.Model("assistant_chat").Ctx(r.Context()).Where("id", id).Where("user_id", account.Current(r).User.Id).One()
	if err != nil {
		return nil, err
	}
	if row.IsEmpty() {
		return nil, resp.Fail("对话不存在")
	}
	return row.Map(), nil
}

// AiAssistantChats GET ai/assistant/chats
func AiAssistantChats(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := needPerm(r, "ai:assistant:use"); err != nil {
		return nil, err
	}
	list, err := g.Model("assistant_chat").Ctx(ctx).Where("user_id", account.Current(r).User.Id).OrderDesc("modified_on").Limit(100).All()
	if err != nil {
		return nil, err
	}
	models, err := g.Model("ai_provider").Ctx(ctx).Fields("id, name, vendor, model, is_default").Where("status", 1).OrderDesc("is_default").OrderAsc("id").All()
	if err != nil {
		return nil, err
	}
	return g.Map{"list": list.List(), "models": models.List()}, nil
}

// AiAssistantTools GET ai/assistant/tools：当前账号能用的工具
func AiAssistantTools(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "ai:assistant:use"); err != nil {
		return nil, err
	}
	out := []assistantTool{}
	for _, t := range assistantTools {
		if account.HasPerm(r.Context(), account.Current(r), t.Perms) {
			out = append(out, t)
		}
	}
	return out, nil
}

func AiAssistantCreate(r *ghttp.Request) (any, error) {
	if err := needPerm(r, "ai:assistant:use"); err != nil {
		return nil, err
	}
	now := time.Now().Unix()
	row := g.Map{"user_id": account.Current(r).User.Id, "title": "新对话", "provider_id": r.Get("provider_id").Int64(), "allow_write": 0, "message_count": 0, "created_on": now, "modified_on": now}
	id, err := g.Model("assistant_chat").Ctx(r.Context()).Data(row).InsertAndGetId()
	if err != nil {
		return nil, err
	}
	row["id"] = id
	delete(row, "user_id")
	return row, nil
}

func AiAssistantUpdate(r *ghttp.Request) (any, error) {
	chat, err := assistantChatOr404(r, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	d := pickReq(r, "", []string{"title", "provider_id", "allow_write"})
	if t, ok := d["title"]; ok {
		d["title"] = clipStr(strings.TrimSpace(g.NewVar(t).String()), 60)
	}
	if len(d) == 0 {
		return nil, nil
	}
	_, err = g.Model("assistant_chat").Ctx(r.Context()).Where("id", chat["id"]).Data(d).Update()
	return nil, err
}

func AiAssistantRemove(r *ghttp.Request) (any, error) {
	chat, err := assistantChatOr404(r, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	if _, err := g.Model("assistant_message").Ctx(r.Context()).Where("chat_id", chat["id"]).Delete(); err != nil {
		return nil, err
	}
	_, err = g.Model("assistant_chat").Ctx(r.Context()).Where("id", chat["id"]).Delete()
	return nil, err
}

type toolCall struct {
	Id    string         `json:"id"`
	Name  string         `json:"name"`
	Input map[string]any `json:"input"`
}
type toolResult struct {
	Id     string `json:"id"`
	Name   string `json:"name"`
	Ok     bool   `json:"ok"`
	Output string `json:"output"`
}

func messageOut(row g.Map) g.Map {
	calls, results := []toolCall{}, []toolResult{}
	_ = json.Unmarshal([]byte(g.NewVar(row["tool_calls"]).String()), &calls)
	_ = json.Unmarshal([]byte(g.NewVar(row["results"]).String()), &results)
	if calls == nil {
		calls = []toolCall{}
	}
	if results == nil {
		results = []toolResult{}
	}
	return g.Map{"id": row["id"], "role": row["role"], "text": g.NewVar(row["text"]).String(), "thinking": "", "model": row["model"],
		"usage": []int{g.NewVar(row["usage_in"]).Int(), g.NewVar(row["usage_out"]).Int()}, "created_on": row["created_on"], "tool_calls": calls, "results": results}
}

// AiAssistantMessages GET ai/assistant/messages?id=
func AiAssistantMessages(r *ghttp.Request) (any, error) {
	chat, err := assistantChatOr404(r, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	rows, err := g.Model("assistant_message").Ctx(r.Context()).Where("chat_id", chat["id"]).OrderAsc("id").All()
	if err != nil {
		return nil, err
	}
	list := []g.Map{}
	for _, x := range rows {
		list = append(list, messageOut(x.Map()))
	}
	delete(chat, "user_id")
	return g.Map{"chat": chat, "list": list}, nil
}

func saveAssistantMessage(ctx context.Context, chatID int64, data g.Map) (g.Map, error) {
	data["chat_id"], data["created_on"] = chatID, time.Now().Unix()
	for _, k := range []string{"tool_calls", "results"} {
		if v, ok := data[k]; ok {
			data[k] = jsonStr(v)
		}
	}
	id, err := g.Model("assistant_message").Ctx(ctx).Data(data).InsertAndGetId()
	if err != nil {
		return nil, err
	}
	_, _ = g.DB().Exec(ctx, "UPDATE assistant_chat SET message_count = message_count + 1, modified_on = ? WHERE id = ?", time.Now().Unix(), chatID)
	data["id"] = id
	return messageOut(data), nil
}

// AiAssistantSend POST ai/assistant/send：存下用户的话（模型回复走 step）
func AiAssistantSend(r *ghttp.Request) (any, error) {
	chat, err := assistantChatOr404(r, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	text := strings.TrimSpace(r.Get("text").String())
	if text == "" {
		return nil, resp.Fail("请输入内容")
	}
	if g.NewVar(chat["title"]).String() == "新对话" {
		_, _ = g.Model("assistant_chat").Ctx(r.Context()).Where("id", chat["id"]).Data(g.Map{"title": clipStr(text, 20)}).Update()
	}
	return saveAssistantMessage(r.Context(), g.NewVar(chat["id"]).Int64(), g.Map{"role": "user", "text": clipStr(text, 4000)})
}

const assistantSystem = `你是 Study Bridges（家庭教育平台）的 AI 助手，帮管理员和家长查询孩子的学习情况、安排任务、颁发勋章。今天是 %s（本周一 %s）。
你可以调用这些工具：
%s
每一步只输出一个 JSON 对象，二选一：
- 需要查数据或执行操作：{"tool_calls":[{"name":"工具名","input":{参数}}]}
- 可以回答了：{"reply":"给用户的回答（可以用 Markdown 表格和列表）"}
规则：先用查询工具拿到真实数据再回答，不要编造；会改数据的工具（标了“写”）只有在用户明确要求时才调用，调用前把要做的事说清楚；工具返回错误时如实告诉用户。`

// AiAssistantStep POST ai/assistant/step：调一次模型；要用工具就执行并返回（done=false，前端接着调），回答了就 done=true
func AiAssistantStep(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	chat, err := assistantChatOr404(r, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	chatID := g.NewVar(chat["id"]).Int64()
	rows, err := g.Model("assistant_message").Ctx(ctx).Where("chat_id", chatID).OrderDesc("id").Limit(40).All()
	if err != nil {
		return nil, err
	}
	// 连续调了很多次工具还没回答：停下来
	toolSteps := 0
	for _, x := range rows {
		if x["role"].String() == "user" {
			break
		}
		if x["role"].String() == "tool" {
			toolSteps++
		}
	}
	if toolSteps >= 6 {
		m, err := saveAssistantMessage(ctx, chatID, g.Map{"role": "notice", "text": "已经连续调用了 6 次工具，先停在这里。可以换个说法再问一次。"})
		return g.Map{"messages": []g.Map{m}, "done": true}, err
	}
	var msgs []llm.Message
	for i := len(rows) - 1; i >= 0; i-- {
		x := rows[i]
		switch x["role"].String() {
		case "user":
			msgs = append(msgs, llm.Message{Role: "user", Content: x["text"].String()})
		case "assistant":
			content := x["text"].String()
			if calls := x["tool_calls"].String(); calls != "" && calls != "[]" && calls != "null" {
				content = `{"tool_calls":` + calls + `}`
			} else {
				content = jsonStr(g.Map{"reply": content})
			}
			msgs = append(msgs, llm.Message{Role: "assistant", Content: content})
		case "tool":
			msgs = append(msgs, llm.Message{Role: "user", Content: "【工具结果】" + x["results"].String()})
		}
	}
	for len(msgs) > 0 && msgs[0].Role != "user" {
		msgs = msgs[1:]
	}
	if len(msgs) == 0 {
		return g.Map{"messages": []g.Map{}, "done": true}, nil
	}
	s := account.Current(r)
	var toolLines []string
	for _, t := range assistantTools {
		if account.HasPerm(ctx, s, t.Perms) {
			w := "读"
			if t.Write {
				w = "写"
			}
			toolLines = append(toolLines, fmt.Sprintf("- %s（%s，%s）参数：%s", t.Name, t.Description, w, t.Params))
		}
	}
	system := fmt.Sprintf(assistantSystem, study.Today(), study.WeekStart(""), strings.Join(toolLines, "\n"))
	res, err := llm.Chat(ctx, llm.Request{Scene: "assistant", ProviderID: g.NewVar(chat["provider_id"]).Int64(), System: system, Messages: msgs, MaxTokens: 4000, JSON: true})
	if errors.Is(err, llm.ErrNoProvider) {
		m, err := saveAssistantMessage(ctx, chatID, g.Map{"role": "notice", "text": "还没有配置可用的大模型：请在「AI 模型管理」里添加一个并设为默认。"})
		return g.Map{"messages": []g.Map{m}, "done": true}, err
	}
	if err != nil {
		m, err2 := saveAssistantMessage(ctx, chatID, g.Map{"role": "notice", "text": "模型调用失败：" + clipStr(err.Error(), 300)})
		if err2 != nil {
			return nil, err2
		}
		return g.Map{"messages": []g.Map{m}, "done": true}, nil
	}
	var step struct {
		ToolCalls []toolCall `json:"tool_calls"`
		Reply     string     `json:"reply"`
	}
	if llm.DecodeJSON(res.Text, &step) != nil || (len(step.ToolCalls) == 0 && strings.TrimSpace(step.Reply) == "") {
		step.Reply = strings.TrimSpace(res.Text)
	}
	usage := g.Map{"model": res.Model, "usage_in": res.InputTokens, "usage_out": res.OutputTokens}
	if len(step.ToolCalls) == 0 {
		m, err := saveAssistantMessage(ctx, chatID, g.Map{"role": "assistant", "text": step.Reply, "model": usage["model"], "usage_in": usage["usage_in"], "usage_out": usage["usage_out"]})
		return g.Map{"messages": []g.Map{m}, "done": true}, err
	}
	for i := range step.ToolCalls {
		step.ToolCalls[i].Id = fmt.Sprintf("t%d_%d", time.Now().UnixMilli(), i)
	}
	call, err := saveAssistantMessage(ctx, chatID, g.Map{"role": "assistant", "text": "", "tool_calls": step.ToolCalls, "model": usage["model"], "usage_in": usage["usage_in"], "usage_out": usage["usage_out"]})
	if err != nil {
		return nil, err
	}
	var results []toolResult
	for _, tc := range first(step.ToolCalls, 5) {
		out, err := runTool(r, g.NewVar(chat["allow_write"]).Int() == 1, tc)
		if err != nil {
			results = append(results, toolResult{tc.Id, tc.Name, false, err.Error()})
		} else {
			results = append(results, toolResult{tc.Id, tc.Name, true, out})
		}
	}
	tool, err := saveAssistantMessage(ctx, chatID, g.Map{"role": "tool", "text": "", "results": results})
	if err != nil {
		return nil, err
	}
	return g.Map{"messages": []g.Map{call, tool}, "done": false}, nil
}

func first[T any](xs []T, n int) []T {
	if len(xs) > n {
		return xs[:n]
	}
	return xs
}

// runTool 执行一个工具：权限、数据范围和页面上一样
func runTool(r *ghttp.Request, allowWrite bool, tc toolCall) (string, error) {
	ctx := r.Context()
	t := toolByName(tc.Name)
	if t == nil {
		return "", fmt.Errorf("没有这个工具：%s", tc.Name)
	}
	if !account.HasPerm(ctx, account.Current(r), t.Perms) {
		return "", errors.New("当前账号没有这个权限")
	}
	if t.Write && !allowWrite {
		return "", errors.New("这个对话没有打开“允许修改数据”，请用户在对话设置里打开后再试")
	}
	in := g.NewVar(tc.Input)
	arg := func(k string) *g.Var { return g.NewVar(in.Map()[k]) }
	switch tc.Name {
	case "list_children":
		list, err := visibleChildren(r)
		if err != nil {
			return "", err
		}
		ws := study.WeekStart("")
		var out []g.Map
		for _, c := range list {
			row, _ := g.Model("task").Ctx(ctx).Fields("COUNT(*) total, COALESCE(SUM(status = 2), 0) done").Where("child_id", c.Id).Where("week_start", ws).One()
			out = append(out, g.Map{"id": c.Id, "name": c.DisplayName(), "grade": c.Grade, "interests": c.Interests, "points": c.Points, "streak": study.Streak(ctx, c.Id),
				"week_done": row["done"].Int(), "week_total": row["total"].Int()})
		}
		return jsonStr(out), nil
	case "list_tasks":
		ids, all, err := visibleChildIDs(r)
		if err != nil {
			return "", err
		}
		m := g.Model("task").Ctx(ctx).Fields("id, child_id, track, subject, title, plan_date, status, minutes").Where("week_start", study.WeekStart(arg("week_start").String()))
		if cid := arg("child_id").Int64(); cid > 0 {
			if _, err := account.ChildOr404(r, cid); err != nil {
				return "", err
			}
			m = m.Where("child_id", cid)
		} else if !all {
			m = m.WhereIn("child_id", append(ids, 0))
		}
		rows, err := m.OrderAsc("plan_date").OrderAsc("sort").Limit(200).All()
		if err != nil {
			return "", err
		}
		return jsonStr(rows.List()) + "\n（status：0 未开始 1 进行中 2 已完成 3 跳过）", nil
	case "list_badges":
		rows, err := g.Model("badge").Ctx(ctx).Fields("id, name, icon, description, rule, threshold, points").Where("status", 1).All()
		if err != nil {
			return "", err
		}
		return jsonStr(rows.List()), nil
	case "add_tasks":
		c, err := account.ChildOr404(r, arg("child_id").Int64())
		if err != nil {
			return "", err
		}
		var tasks []struct {
			Title    string `json:"title"`
			Content  string `json:"content"`
			Subject  string `json:"subject"`
			Track    string `json:"track"`
			PlanDate string `json:"plan_date"`
			Minutes  int    `json:"minutes"`
		}
		if err := arg("tasks").Scan(&tasks); err != nil || len(tasks) == 0 {
			return "", errors.New("tasks 参数不对")
		}
		var titles []string
		for _, x := range first(tasks, 30) {
			if strings.TrimSpace(x.Title) == "" || !study.ValidDate(x.PlanDate) {
				continue
			}
			if x.Track != "side" {
				x.Track = "main"
			}
			if _, err := g.Model("task").Ctx(ctx).Data(g.Map{"child_id": c.Id, "track": x.Track, "subject": x.Subject, "title": clipStr(x.Title, 100), "content": clipStr(x.Content, 1000),
				"minutes": max(5, min(x.Minutes, 120)), "weight": 3, "points": 5, "week_start": study.WeekStart(x.PlanDate), "plan_date": x.PlanDate, "source": "manual", "created_on": time.Now().Unix()}).Insert(); err != nil {
				return "", err
			}
			titles = append(titles, x.PlanDate+" "+x.Title)
		}
		return fmt.Sprintf("已给%s新增 %d 个任务：%s", c.DisplayName(), len(titles), strings.Join(titles, "；")), nil
	case "award_badge":
		c, err := account.ChildOr404(r, arg("child_id").Int64())
		if err != nil {
			return "", err
		}
		var b *study.Badge
		if err := g.Model("badge").Ctx(ctx).Where("id", arg("badge_id").Int64()).Scan(&b); err != nil || b == nil {
			return "", errors.New("勋章不存在")
		}
		res, err := g.Model("child_badge").Ctx(ctx).Data(g.Map{"badge_id": b.Id, "child_id": c.Id, "reason": clipStr(arg("reason").String(), 200), "awarded_on": time.Now().Unix()}).InsertIgnore()
		if err != nil {
			return "", err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return c.DisplayName() + "已经有「" + b.Name + "」了", nil
		}
		_ = study.AddPoints(ctx, c.Id, b.Points)
		return fmt.Sprintf("已为%s颁发「%s」，奖励 %d 积分", c.DisplayName(), b.Name, b.Points), nil
	}
	return "", errors.New("没有这个工具")
}
