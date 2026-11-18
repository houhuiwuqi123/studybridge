// Package story 故事馆：时间轴排序、初始数据、大模型写故事和回应开放讨论、内容自动化（按时代缺口自动补故事，每天定时检查一次）
package story

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/os/gctx"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/llm"
	"studybridge/manifest"
)

// EraOrder 时期顺序（同前端 utils/story.ts 的 STORY_ERAS）
var EraOrder = []string{"legend", "early", "axial", "empire", "division", "tang", "song", "ming", "modern"}

var Categories = map[string]string{"shanhai": "山海经", "myth": "神话传说", "history": "历史故事", "idiom": "成语故事", "fable": "寓言故事"}

func eraIndex(e string) int {
	for i, x := range EraOrder {
		if x == e {
			return i
		}
	}
	return len(EraOrder)
}

// Timed 能排进时间轴的东西
type Timed interface {
	TimeKey() (era string, year *int, id int64)
}

// SortTimeline 时期 → 年份（神话没有年份排最前）→ id
func SortTimeline[T Timed](list []T) {
	sort.SliceStable(list, func(i, j int) bool {
		ea, ya, ia := list[i].TimeKey()
		eb, yb, ib := list[j].TimeKey()
		if a, b := eraIndex(ea), eraIndex(eb); a != b {
			return a < b
		}
		y := func(p *int) int {
			if p == nil {
				return -99999
			}
			return *p
		}
		if y(ya) != y(yb) {
			return y(ya) < y(yb)
		}
		return ia < ib
	})
}

// ---------------------------------------------------------------- 初始数据

type seedFile struct {
	Stories []g.Map `json:"stories"`
	Events  []g.Map `json:"events"`
	Topics  []Topic `json:"topics"`
	Auto    g.Map   `json:"auto"`
	Eras    []struct {
		Key   string `json:"key"`
		Cn    string `json:"cn"`
		World string `json:"world"`
	} `json:"eras"`
}

type Topic struct {
	Topic    string   `json:"topic"`
	Category string   `json:"category"`
	Region   string   `json:"region"`
	Era      string   `json:"era"`
	Year     *int     `json:"year"`
	Tags     []string `json:"tags"`
}

var (
	seedOnce sync.Once
	seedData seedFile
)

func data() *seedFile {
	seedOnce.Do(func() {
		if raw, err := manifest.Data.ReadFile("data/story.json"); err == nil {
			_ = json.Unmarshal(raw, &seedData)
		}
	})
	return &seedData
}

// EraName 某个时期在中国 / 世界那边的名字（运行记录里用）
func EraName(era, region string) string {
	for _, e := range data().Eras {
		if e.Key == era {
			if region == "world" {
				return e.World
			}
			return e.Cn
		}
	}
	return era
}

func jsonOf(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

// StoryRow 把故事整理成要存进表的一行
func StoryRow(s g.Map) g.Map {
	row := g.Map{}
	for _, k := range []string{"category", "region", "era", "year", "year_label", "place", "lon", "lat", "title", "cover", "summary", "source", "grade_min", "grade_max", "minutes", "points", "status"} {
		if v, ok := s[k]; ok {
			row[k] = v
		}
	}
	for _, k := range []string{"route", "tags", "segments"} {
		v := s[k]
		if v == nil {
			v = []any{}
		}
		row[k] = jsonOf(v)
	}
	if c, ok := s["creature"]; ok && c != nil {
		row["creature"], row["has_creature"] = jsonOf(c), 1
	} else {
		row["creature"], row["has_creature"] = nil, 0
	}
	return row
}

// Seed 表为空时写入平台故事、历史大事、自动化默认设置
func Seed(ctx context.Context) error {
	d := data()
	now := time.Now().Unix()
	return g.DB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		if n, err := tx.Model("story").Ctx(ctx).Count(); err != nil {
			return err
		} else if n == 0 {
			for _, s := range d.Stories {
				row := StoryRow(s)
				row["id"], row["created_on"] = s["id"], now
				if _, err := tx.Model("story").Ctx(ctx).Data(row).Insert(); err != nil {
					return err
				}
			}
		}
		if n, err := tx.Model("history_event").Ctx(ctx).Count(); err != nil {
			return err
		} else if n == 0 {
			for _, e := range d.Events {
				row := g.Map{"created_on": now}
				for _, k := range []string{"id", "region", "era", "year", "year_label", "emoji", "title", "desc", "place", "lon", "lat", "status"} {
					row[k] = e[k]
				}
				route := e["route"]
				if route == nil {
					route = []any{}
				}
				row["route"] = jsonOf(route)
				if _, err := tx.Model("history_event").Ctx(ctx).Data(row).Insert(); err != nil {
					return err
				}
			}
		}
		if n, err := tx.Model("auto_setting").Ctx(ctx).Where("kind", "story").Count(); err != nil {
			return err
		} else if n == 0 && d.Auto != nil {
			if _, err := tx.Model("auto_setting").Ctx(ctx).Data(g.Map{"kind": "story", "setting": jsonOf(d.Auto), "modified_on": now}).Insert(); err != nil {
				return err
			}
		}
		return nil
	})
}

// ---------------------------------------------------------------- 大模型

const storyFormat = `只输出一个 JSON 对象，字段：
{"title":"","cover":"一个 emoji","summary":"一句话简介","source":"出处（书名或“民间传说”）","year":年份数字（公元前为负，神话为 null）,"year_label":"如“东汉 · 公元 132 年”","place":"地点","lon":经度或 null,"lat":纬度或 null,
 "grade_min":1~6,"grade_max":1~6,"minutes":3~8,"tags":["关键词"],
 "creature":山海经异兽时为 {"name":"","emoji":"","trait":"一句话特征","desc":"两三句介绍"}，否则 null,
 "segments":[{"emoji":"场景 emoji","text":"这一段的故事（60~150 字）","question":null 或 {"kind":"predict/why/logic/open","prompt":"问题","options":["选项"],"answer":正确选项下标,"explain":"讲解","ai_hint":"开放题时给学习助手的回应要点"}}]}
要求：4~6 段；至少一道 predict（读到一半猜后面，下一段揭晓）、一道 why 或 logic、最后一道 open（options 为空数组，answer 为 -1）；
史实、年代、地点要准确，拿不准的不要编；语言适合小学生，有画面感；不出现暴力血腥细节。`

// Generate 让大模型按主题写一篇故事（返回草稿，不入库）
func Generate(ctx context.Context, topic, category string, grade int, region, era string) (g.Map, error) {
	if grade <= 0 {
		grade = 3
	}
	if region != "world" {
		region = "cn"
	}
	if era == "" {
		era = "axial"
		if category == "shanhai" {
			era = "legend"
		}
	}
	user := fmt.Sprintf("主题：%s\n类型：%s\n中国 / 世界：%s\n时期：%s（%s）\n读者：%d 年级", topic, Categories[category], map[string]string{"cn": "中国", "world": "世界"}[region], era, EraName(era, region), grade)
	res, err := llm.Chat(ctx, llm.Request{Scene: "story_generate", System: "你是儿童历史故事作家，给小学生写故事馆里的故事。\n" + storyFormat, Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 6000, JSON: true})
	if err != nil {
		return nil, err
	}
	var s g.Map
	if err := llm.DecodeJSON(res.Text, &s); err != nil {
		return nil, errors.New("模型返回的格式不对，请再试一次")
	}
	return Normalize(s, category, region, era, grade)
}

// Normalize 检查并补齐模型写的故事
func Normalize(s g.Map, category, region, era string, grade int) (g.Map, error) {
	v := func(k string) *g.Var { return g.NewVar(s[k]) }
	title := strings.TrimSpace(v("title").String())
	var segs []g.Map
	for _, x := range v("segments").Maps() {
		text := strings.TrimSpace(g.NewVar(x["text"]).String())
		if text == "" {
			continue
		}
		seg := g.Map{"emoji": clip(g.NewVar(x["emoji"]).String(), 8), "text": clip(text, 800), "question": nil}
		if qm := g.NewVar(x["question"]).Map(); len(qm) > 0 {
			kind := g.NewVar(qm["kind"]).String()
			opts := g.NewVar(qm["options"]).Strings()
			ans := g.NewVar(qm["answer"]).Int()
			prompt := strings.TrimSpace(g.NewVar(qm["prompt"]).String())
			ok := prompt != ""
			switch kind {
			case "predict", "why", "logic":
				ok = ok && len(opts) >= 2 && ans >= 0 && ans < len(opts)
			case "open":
				opts, ans = []string{}, -1
			default:
				ok = false
			}
			if ok {
				seg["question"] = g.Map{"kind": kind, "prompt": prompt, "options": opts, "answer": ans, "explain": g.NewVar(qm["explain"]).String(), "ai_hint": g.NewVar(qm["ai_hint"]).String()}
			}
		}
		segs = append(segs, seg)
	}
	if title == "" || len(segs) < 2 {
		return nil, errors.New("模型写的故事不完整，请再试一次")
	}
	out := g.Map{"category": category, "region": region, "era": era, "title": clip(title, 60), "cover": clip(v("cover").String(), 8), "summary": clip(v("summary").String(), 300),
		"source": clip(v("source").String(), 100), "year_label": clip(v("year_label").String(), 60), "place": clip(v("place").String(), 60),
		"grade_min": min(max(v("grade_min").Int(), 1), 6), "grade_max": min(max(v("grade_max").Int(), 1), 6), "minutes": min(max(v("minutes").Int(), 2), 15), "points": 5,
		"tags": v("tags").Strings(), "segments": segs, "route": []any{}, "year": nil, "lon": nil, "lat": nil, "creature": nil}
	if out["grade_min"] == 1 && out["grade_max"] == 1 {
		out["grade_min"], out["grade_max"] = max(1, grade-1), min(6, grade+2)
	}
	if !v("year").IsNil() && era != "legend" {
		out["year"] = v("year").Int()
	}
	if !v("lon").IsNil() && !v("lat").IsNil() {
		out["lon"], out["lat"] = v("lon").Float64(), v("lat").Float64()
	}
	if c := v("creature").Map(); category == "shanhai" && g.NewVar(c["name"]).String() != "" {
		out["creature"] = g.Map{"name": clip(g.NewVar(c["name"]).String(), 20), "emoji": clip(g.NewVar(c["emoji"]).String(), 8), "trait": clip(g.NewVar(c["trait"]).String(), 60), "desc": clip(g.NewVar(c["desc"]).String(), 300)}
	}
	if out["tags"] == nil {
		out["tags"] = []string{}
	}
	return out, nil
}

func clip(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}

// DiscussRules 开放讨论的规则回应（没有模型时）：先肯定，再按 ai_hint 补充要点，最后追问
func DiscussRules(answer, hint string) string {
	short := answer
	if utf8.RuneCountInString(answer) > 24 {
		short = clip(answer, 24) + "…"
	}
	praise := []string{"你的想法真有意思！", "说得很有道理！", "哇，你想得好认真！", "这个角度很特别！"}[utf8.RuneCountInString(answer)%4]
	if containsAny(hint, "安全", "下水", "110", "120") {
		return praise + "你说“" + short + "”，说明你很想帮助别人 👍 不过要记住：小朋友千万不要自己下水救人！最安全的办法是大声呼救、马上找大人帮忙，请大人打 110 或 120，还可以递长竿、绳子或救生圈。你能说说身边哪里有救生圈吗？"
	}
	if containsAny(hint, "情绪", "坏心情", "说出来") {
		return praise + "你说“" + short + "”。把心情说出来、画出来、去跑一跑，或者深呼吸三次，都是很好的“疏导”办法 🌈 下次心情不好时，你最想先试哪一个？"
	}
	return praise + "你说“" + short + "”，我很喜欢 🌟 能再多说一点吗：你为什么会这样想呢？"
}

func containsAny(s string, subs ...string) bool {
	for _, x := range subs {
		if strings.Contains(s, x) {
			return true
		}
	}
	return false
}

// Discuss 开放讨论：模型按 ai_hint 回应孩子的想法（不评对错，追问理由）；没有模型或出错时用规则
func Discuss(ctx context.Context, childID int64, title, prompt, answer, hint string) string {
	user := fmt.Sprintf("故事：《%s》\n问题：%s\n孩子的想法：%s\n回应要点（孩子看不到）：%s", title, prompt, clip(answer, 500), orDefault(hint, "肯定孩子的想法，追问理由"))
	res, err := llm.Chat(ctx, llm.Request{Scene: "story_discuss", ChildID: childID, System: "你是小学生的学习助手，在和孩子讨论刚读完的故事。开放问题没有标准答案：先具体地肯定孩子的想法，再按回应要点补充（涉及安全的一定要讲清楚），最后追问一个“为什么”。不超过 100 字，可以用一个 emoji。只输出回应本身。", Messages: []llm.Message{{Role: "user", Content: user}}, MaxTokens: 500})
	if err != nil || strings.TrimSpace(res.Text) == "" {
		return DiscussRules(answer, hint)
	}
	return clip(strings.TrimSpace(res.Text), 300)
}

func orDefault(s, d string) string {
	if strings.TrimSpace(s) == "" {
		return d
	}
	return s
}

// ---------------------------------------------------------------- 内容自动化

type AutoSetting struct {
	Enabled    bool     `json:"enabled"`
	PerWeek    int      `json:"per_week"`
	FillGaps   bool     `json:"fill_gaps"`
	ByInterest bool     `json:"by_interest"`
	Categories []string `json:"categories"`
	Publish    string   `json:"publish"`
}

func LoadSetting(ctx context.Context) AutoSetting {
	s := AutoSetting{Enabled: true, PerWeek: 3, FillGaps: true, ByInterest: true, Categories: []string{}, Publish: "review"}
	if v, err := g.Model("auto_setting").Ctx(ctx).Where("kind", "story").Value("setting"); err == nil && v.String() != "" {
		_ = json.Unmarshal([]byte(v.String()), &s)
	}
	if s.Categories == nil {
		s.Categories = []string{}
	}
	return s
}

// AddRun 记一次运行（只保留最近 20 条）
func AddRun(ctx context.Context, kind, by string, added int, note string) g.Map {
	now := time.Now().Unix()
	id, _ := g.Model("auto_run").Ctx(ctx).Data(g.Map{"kind": kind, "at": now, "by": by, "added": added, "note": clip(note, 500)}).InsertAndGetId()
	if ids, err := g.Model("auto_run").Ctx(ctx).Where("kind", kind).OrderDesc("id").Limit(1000).Offset(20).Array("id"); err == nil && len(ids) > 0 {
		_, _ = g.Model("auto_run").Ctx(ctx).WhereIn("id", ids).Delete()
	}
	return g.Map{"id": id, "at": now, "by": by, "added": added, "note": note}
}

var running sync.Mutex

// 正在补的这一批写到第几篇（管理页面显示进度用）
var (
	progMu            sync.Mutex
	progDone, progAll int
	progBusy          bool
)

func setProgress(done, all int) {
	progMu.Lock()
	progDone, progAll, progBusy = done, all, done < all
	progMu.Unlock()
}

// AutoProgress 现在是不是正在写故事、写到第几篇
func AutoProgress() (busy bool, done, all int) {
	progMu.Lock()
	defer progMu.Unlock()
	return progBusy, progDone, progAll
}

// AutoRun 按“哪个时代、哪边故事少”挑题，让大模型写成故事（count 篇）
func AutoRun(ctx context.Context, by string, count int) ([]int64, g.Map, error) {
	if !running.TryLock() {
		return nil, nil, errors.New("正在写故事，请稍后再试")
	}
	defer running.Unlock()
	defer setProgress(0, 0)
	st := LoadSetting(ctx)
	if count <= 0 {
		count = st.PerWeek
	}
	count = min(max(count, 1), 10)
	titles := map[string]bool{}
	gap := map[string]int{}
	rows, err := g.Model("story").Ctx(ctx).Fields("title, era, region").All()
	if err != nil {
		return nil, nil, err
	}
	for _, r := range rows {
		titles[r["title"].String()] = true
		gap[r["era"].String()+"|"+r["region"].String()]++
	}
	var interests []string
	if arr, err := g.Model("family_child").Ctx(ctx).Where("status", 1).Array("interests"); err == nil {
		for _, v := range arr {
			interests = append(interests, g.NewVar(v.String()).Strings()...)
		}
	}
	type cand struct {
		t Topic
		w float64
	}
	var pool []cand
	for _, t := range data().Topics {
		if titles[t.Topic] || (len(st.Categories) > 0 && !contains(st.Categories, t.Category)) {
			continue
		}
		w := rand.Float64()
		if st.FillGaps {
			w -= float64(gap[t.Era+"|"+t.Region]) * 10
		}
		if st.ByInterest {
			for _, tag := range t.Tags {
				for _, i := range interests {
					if i != "" && (strings.Contains(tag, i) || strings.Contains(i, tag)) {
						w += 5
					}
				}
			}
		}
		pool = append(pool, cand{t, w})
	}
	if len(pool) == 0 {
		return nil, nil, errors.New("题目池里的故事都写过了，可以在设置里放宽故事类型")
	}
	sort.SliceStable(pool, func(i, j int) bool { return pool[i].w > pool[j].w })
	pool = pool[:min(count, len(pool))]
	var ids []int64
	byEra := map[string]int{}
	var order []string
	var lastErr error
	for i, c := range pool {
		setProgress(i, len(pool))
		resp.Progress(ctx, i, len(pool))
		s, err := Generate(ctx, c.t.Topic, c.t.Category, 3, c.t.Region, c.t.Era)
		if err != nil {
			lastErr = err
			if errors.Is(err, llm.ErrNoProvider) {
				break
			}
			continue
		}
		if c.t.Year != nil {
			s["year"] = *c.t.Year
		}
		if len(c.t.Tags) > 0 {
			s["tags"] = c.t.Tags
		}
		s["title"], s["status"] = c.t.Topic, 0
		if st.Publish == "auto" {
			s["status"] = 1
		}
		row := StoryRow(s)
		row["created_on"] = time.Now().Unix()
		id, err := g.Model("story").Ctx(ctx).Data(row).InsertAndGetId()
		if err != nil {
			return ids, nil, err
		}
		ids = append(ids, id)
		k := EraName(c.t.Era, c.t.Region) + " · " + map[string]string{"cn": "中国", "world": "世界"}[c.t.Region]
		if byEra[k] == 0 {
			order = append(order, k)
		}
		byEra[k]++
	}
	if len(ids) == 0 {
		if errors.Is(lastErr, llm.ErrNoProvider) {
			return nil, nil, errors.New("还没有配置大模型：请在「AI 模型管理」里添加一个，自动写故事要用到它")
		}
		return nil, nil, fmt.Errorf("没有写成故事：%v", lastErr)
	}
	var parts []string
	for _, k := range order {
		parts = append(parts, fmt.Sprintf("%s %d", k, byEra[k]))
	}
	note := fmt.Sprintf("补了 %d 篇：%s", len(ids), strings.Join(parts, "、"))
	if st.Publish == "review" {
		note += "（在待审核里）"
	}
	return ids, AddRun(ctx, "story", by, len(ids), note), nil
}

func contains(xs []string, x string) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}

// NextMorning 下次定时检查的时间（明天早上 6 点）
func NextMorning() int64 {
	t := time.Now().AddDate(0, 0, 1)
	return time.Date(t.Year(), t.Month(), t.Day(), 6, 0, 0, 0, time.Local).Unix()
}

// StartScheduler 每天早上 6 点后检查一次：打开了自动化、这一周定时补的还不够 per_week 篇，就补一篇
func StartScheduler() {
	go func() {
		ctx := gctx.New()
		last := ""
		for {
			now := time.Now()
			day := now.Format("2006-01-02")
			if now.Hour() >= 6 && day != last {
				last = day
				st := LoadSetting(ctx)
				if st.Enabled {
					week, _ := g.Model("auto_run").Ctx(ctx).Where("kind", "story").Where("by", "schedule").WhereGTE("at", now.AddDate(0, 0, -7).Unix()).Sum("added")
					if int(week) < st.PerWeek {
						if _, _, err := AutoRun(ctx, "schedule", 1); err != nil {
							g.Log().Info(ctx, "故事自动化：", err)
						}
					}
				}
			}
			time.Sleep(10 * time.Minute)
		}
	}()
}
