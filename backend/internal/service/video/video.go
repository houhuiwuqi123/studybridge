// Package video 视频库：按重点单词和句子出题、B 站订阅源（合集 / 系列 / 收藏夹）自动收录、每天定时检查一次
package video

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/os/gctx"

	"studybridge/internal/service/course"
	"studybridge/internal/service/llm"
	"studybridge/internal/service/study"
)

type Word struct {
	Word    string `json:"word"`
	Meaning string `json:"meaning"`
	Emoji   string `json:"emoji"`
}

type Sentence struct {
	Text    string `json:"text"`
	Meaning string `json:"meaning"`
	At      *int   `json:"at"`
}

type Video struct {
	Id        int64      `json:"id"`
	Title     string     `json:"title"`
	Cover     string     `json:"cover"`
	CoverUrl  string     `json:"cover_url"`
	Summary   string     `json:"summary"`
	Subject   string     `json:"subject"`
	Source    string     `json:"source"`
	Bvid      string     `json:"bvid"`
	Page      int        `json:"page"`
	FileUrl   string     `json:"file_url"`
	FileName  string     `json:"file_name"`
	FileSize  int64      `json:"file_size"`
	Duration  int        `json:"duration"`
	Series    string     `json:"series"`
	Episode   int        `json:"episode"`
	GradeMin  int        `json:"grade_min"`
	GradeMax  int        `json:"grade_max"`
	Points    int        `json:"points"`
	Words     []Word     `json:"words"`
	Sentences []Sentence `json:"sentences"`
	Status    int        `json:"status"`
	ViewCount int        `json:"view_count"`
	CreatedOn int64      `json:"created_on"`
}

// ---------------------------------------------------------------- 按单词和句子出题（同前端 mock/videos.ts makeVideoQuestions，没有大模型时用）

var enRe = regexp.MustCompile(`^[\x20-\x7e’]+$`)

func shuffle[T any](arr []T, seed int) []T {
	type kv struct {
		x T
		k int
	}
	tmp := make([]kv, len(arr))
	for i, x := range arr {
		tmp[i] = kv{x, (i*7919 + seed*104729) % 997}
	}
	for i := 1; i < len(tmp); i++ { // 稳定的插入排序（和前端 Array.sort 一样稳定）
		for j := i; j > 0 && tmp[j].k < tmp[j-1].k; j-- {
			tmp[j], tmp[j-1] = tmp[j-1], tmp[j]
		}
	}
	out := make([]T, len(tmp))
	for i, x := range tmp {
		out[i] = x.x
	}
	return out
}

func blank(typ string, extra func(q *course.Question)) course.Question {
	q := course.Question{Type: typ, Options: []string{}, Answer: []string{}, Lang: "en-US"}
	extra(&q)
	return q
}

// RuleQuestions 按视频的重点单词和句子出题
func RuleQuestions(v *Video, types []string, count, seed int) []course.Question {
	if len(types) == 0 {
		types = []string{"word", "listen", "match", "order"}
	}
	if count <= 0 {
		count = 4
	}
	words := v.Words
	var en, zh []Sentence
	for _, s := range v.Sentences {
		if enRe.MatchString(s.Text) {
			en = append(en, s)
		} else {
			zh = append(zh, s)
		}
	}
	mod := func(i, n int) int {
		if n == 0 {
			return 0
		}
		return i % n
	}
	makers := map[string]func(i int) *course.Question{
		"word": func(i int) *course.Question {
			if len(words) == 0 {
				return nil
			}
			w := words[i%len(words)]
			ex := ""
			for _, s := range en {
				if strings.Contains(strings.ToLower(s.Text), strings.ToLower(w.Word)) {
					ex = s.Text
					break
				}
			}
			q := blank("word", func(q *course.Question) { q.Stem, q.Meaning, q.Emoji, q.Example = w.Word, w.Meaning, w.Emoji, ex })
			return &q
		},
		"listen": func(i int) *course.Question {
			if len(words) < 3 {
				return nil
			}
			w := words[(i+1)%len(words)]
			var withEmoji []Word
			for _, x := range words {
				if x.Emoji != "" {
					withEmoji = append(withEmoji, x)
				}
			}
			if len(withEmoji) > 4 {
				withEmoji = withEmoji[:4]
			}
			opts := shuffle(withEmoji, seed+i)
			k := -1
			for j, x := range opts {
				if x.Word == w.Word {
					k = j
				}
			}
			if k < 0 {
				return nil
			}
			q := blank("listen", func(q *course.Question) {
				q.Stem, q.Answer, q.Meaning = w.Word, []string{fmt.Sprint(k)}, w.Word+" "+w.Meaning
				for _, x := range opts {
					q.Options = append(q.Options, x.Emoji)
				}
			})
			return &q
		},
		"match": func(int) *course.Question {
			if len(words) < 3 {
				return nil
			}
			q := blank("match", func(q *course.Question) {
				q.Stem = "把单词和图片连起来"
				for _, w := range words[:min(4, len(words))] {
					right := w.Emoji
					if right == "" {
						right = w.Meaning
					}
					q.Options = append(q.Options, w.Word+"|"+right)
				}
			})
			return &q
		},
		"order": func(i int) *course.Question {
			if len(en) == 0 {
				return nil
			}
			s := en[mod(i, len(en))]
			q := blank("order", func(q *course.Question) {
				q.Stem, q.Answer, q.Meaning = "把单词排成视频里的句子", []string{s.Text}, s.Meaning
			})
			return &q
		},
		"dictation": func(i int) *course.Question {
			if len(words) == 0 {
				return nil
			}
			w := words[(i+2)%len(words)]
			q := blank("dictation", func(q *course.Question) { q.Stem, q.Meaning = w.Word, strings.TrimSpace(w.Meaning+" "+w.Emoji) })
			return &q
		},
		"read": func(i int) *course.Question {
			list := en
			if len(list) == 0 {
				list = zh
			}
			if len(list) == 0 {
				return nil
			}
			s := list[mod(i, len(list))]
			q := blank("read", func(q *course.Question) {
				q.Stem, q.Meaning = s.Text, s.Meaning
				if !enRe.MatchString(s.Text) {
					q.Lang = "zh-CN"
				}
			})
			return &q
		},
		"choice": func(i int) *course.Question {
			if len(words) >= 3 {
				w := words[i%len(words)]
				var ms []string
				for _, x := range words[:min(4, len(words))] {
					ms = append(ms, x.Meaning)
				}
				opts := shuffle(ms, seed+i)
				idx := -1
				for j, m := range opts {
					if m == w.Meaning && idx < 0 {
						idx = j
					}
				}
				q := blank("choice", func(q *course.Question) {
					q.Stem, q.Options, q.Answer, q.Lang, q.Explain = "“"+w.Word+"” 的意思是？", opts, []string{fmt.Sprint(idx)}, "zh-CN", strings.TrimSpace(w.Word+"："+w.Meaning+" "+w.Emoji)
				})
				return &q
			}
			if len(zh) == 0 {
				return nil
			}
			s := zh[mod(i, len(zh))]
			q := blank("judge", func(q *course.Question) {
				q.Stem, q.Answer, q.Lang, q.Explain = "视频里说："+s.Text, []string{"1"}, "zh-CN", s.Meaning
				if q.Explain == "" {
					q.Explain = "这是视频里讲到的内容。"
				}
			})
			return &q
		},
	}
	var out []course.Question
	for i := 0; len(out) < count && i < count*3; i++ {
		typ := types[i%len(types)]
		mk := makers[typ]
		if mk == nil {
			mk = makers["choice"]
		}
		q := mk(i / len(types))
		if q == nil {
			continue
		}
		dup := false
		for _, x := range out {
			if x.Type == q.Type && x.Stem == q.Stem && first(x.Answer) == first(q.Answer) {
				dup = true
			}
		}
		if !dup {
			out = append(out, *q)
		}
	}
	return out
}

func first(xs []string) string {
	if len(xs) > 0 {
		return xs[0]
	}
	return ""
}

// GenQuestions 出题：有大模型时按视频内容出，没有就按重点单词和句子用规则出
func GenQuestions(ctx context.Context, v *Video, types []string, count int) ([]course.Question, string, error) {
	if len(v.Words) == 0 && len(v.Sentences) == 0 && strings.TrimSpace(v.Summary) == "" {
		return nil, "", errors.New("先给视频填写重点单词或句子（或简介），才能按视频内容出题")
	}
	var b strings.Builder
	for _, w := range v.Words {
		fmt.Fprintf(&b, "单词：%s %s %s\n", w.Word, w.Meaning, w.Emoji)
	}
	for _, s := range v.Sentences {
		fmt.Fprintf(&b, "句子：%s %s\n", s.Text, s.Meaning)
	}
	content := fmt.Sprintf("视频《%s》：%s\n%s", v.Title, v.Summary, b.String())
	qs, err := study.GenQuestions(ctx, 0, (v.GradeMin+v.GradeMax)/2, v.Subject, "看完视频后的练习", content, count, types)
	if err == nil {
		return qs, "ai", nil
	}
	if !errors.Is(err, llm.ErrNoProvider) {
		g.Log().Info(ctx, "视频出题改用规则：", err)
	}
	qs = RuleQuestions(v, types, count, int(v.Id))
	if len(qs) == 0 {
		return nil, "", errors.New("这个视频的重点单词和句子太少，出不了题：再补几个单词或句子")
	}
	return qs, "rules", nil
}

// ---------------------------------------------------------------- B 站订阅源

var (
	midRe    = regexp.MustCompile(`space\.bilibili\.com/(\d+)`)
	favRe    = regexp.MustCompile(`[?&](?:fid|media_id|ml)=?(\d+)|/medialist/detail/ml(\d+)`)
	seasonRe = regexp.MustCompile(`collectiondetail\?sid=(\d+)|lists/(\d+)\?type=season|[?&]sid=(\d+).*type=season`)
	seriesRe = regexp.MustCompile(`seriesdetail\?sid=(\d+)|lists/(\d+)\?type=series`)
)

type SourceKind struct {
	Kind string // fav / season / series
	Mid  string
	Id   string
}

func firstGroup(m []string) string {
	for _, x := range m[1:] {
		if x != "" {
			return x
		}
	}
	return ""
}

// ParseSource 认出订阅链接是合集、系列还是收藏夹
func ParseSource(url string) (*SourceKind, error) {
	mid := ""
	if m := midRe.FindStringSubmatch(url); m != nil {
		mid = m[1]
	}
	if m := seasonRe.FindStringSubmatch(url); m != nil && mid != "" {
		return &SourceKind{"season", mid, firstGroup(m)}, nil
	}
	if m := seriesRe.FindStringSubmatch(url); m != nil && mid != "" {
		return &SourceKind{"series", mid, firstGroup(m)}, nil
	}
	if strings.Contains(url, "fav") || strings.Contains(url, "medialist") || strings.Contains(url, "media_id") {
		if m := favRe.FindStringSubmatch(url); m != nil {
			return &SourceKind{"fav", mid, firstGroup(m)}, nil
		}
	}
	return nil, errors.New("请粘贴 B 站「合集」「系列」或「收藏夹」的链接（UP 主主页需要登录才能读取，请改用他的合集链接）")
}

type Arc struct {
	Bvid     string
	Title    string
	Cover    string
	Intro    string
	Duration int
}

var client = &http.Client{Timeout: 15 * time.Second}

func biliGet(ctx context.Context, url string, v any) error {
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36")
	req.Header.Set("Referer", "https://www.bilibili.com/")
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("连不上 B 站：%w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	var env struct {
		Code    int             `json:"code"`
		Message string          `json:"message"`
		Data    json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(body, &env); err != nil {
		return fmt.Errorf("B 站返回的不是数据（HTTP %d），可能被限流了，过一会儿再试", resp.StatusCode)
	}
	if env.Code != 0 {
		return fmt.Errorf("B 站：%s", env.Message)
	}
	return json.Unmarshal(env.Data, v)
}

// FetchArcs 读订阅源最新的视频
func FetchArcs(ctx context.Context, src *SourceKind, n int) ([]Arc, string, error) {
	var out []Arc
	switch src.Kind {
	case "fav":
		var d struct {
			Info   struct{ Title string } `json:"info"`
			Medias []struct {
				Bvid     string `json:"bvid"`
				Title    string `json:"title"`
				Cover    string `json:"cover"`
				Intro    string `json:"intro"`
				Duration int    `json:"duration"`
			} `json:"medias"`
		}
		if err := biliGet(ctx, fmt.Sprintf("https://api.bilibili.com/x/v3/fav/resource/list?media_id=%s&pn=1&ps=%d&platform=web", src.Id, min(n, 20)), &d); err != nil {
			return nil, "", err
		}
		for _, m := range d.Medias {
			out = append(out, Arc{m.Bvid, m.Title, m.Cover, m.Intro, m.Duration})
		}
		return out, d.Info.Title, nil
	case "season":
		var d struct {
			Meta     struct{ Name string } `json:"meta"`
			Archives []struct {
				Bvid     string `json:"bvid"`
				Title    string `json:"title"`
				Pic      string `json:"pic"`
				Duration int    `json:"duration"`
			} `json:"archives"`
		}
		if err := biliGet(ctx, fmt.Sprintf("https://api.bilibili.com/x/polymer/web-space/seasons_archives_list?mid=%s&season_id=%s&page_num=1&page_size=%d&sort_reverse=false", src.Mid, src.Id, min(n, 30)), &d); err != nil {
			return nil, "", err
		}
		for _, a := range d.Archives {
			out = append(out, Arc{a.Bvid, a.Title, a.Pic, "", a.Duration})
		}
		return out, d.Meta.Name, nil
	case "series":
		var d struct {
			Archives []struct {
				Bvid     string `json:"bvid"`
				Title    string `json:"title"`
				Pic      string `json:"pic"`
				Duration int    `json:"duration"`
			} `json:"archives"`
		}
		if err := biliGet(ctx, fmt.Sprintf("https://api.bilibili.com/x/series/archives?mid=%s&series_id=%s&pn=1&ps=%d", src.Mid, src.Id, min(n, 30)), &d); err != nil {
			return nil, "", err
		}
		for _, a := range d.Archives {
			out = append(out, Arc{a.Bvid, a.Title, a.Pic, "", a.Duration})
		}
		return out, "", nil
	}
	return nil, "", errors.New("不支持的订阅源")
}

// Extract 让大模型从标题和简介里挑出重点单词和句子（B 站字幕要登录才能读，暂时不读）
func Extract(ctx context.Context, subject, title, intro string) ([]Word, []Sentence, error) {
	res, err := llm.Chat(ctx, llm.Request{Scene: "video_extract", System: `你在给小学生的学习视频整理重点。根据视频标题和简介，挑出孩子看这个视频最该掌握的内容。
英语视频：3~6 个重点单词（word 英文、meaning 中文、emoji 一个配图）和 1~3 个重点句子（text 英文、meaning 中文）；其他学科：不要单词，给 1~3 个重点句子（text 中文）。
只根据标题和简介里能确定的内容挑，不要编。只输出一个 JSON 对象：{"words":[...],"sentences":[...]}`,
		Messages: []llm.Message{{Role: "user", Content: fmt.Sprintf("学科：%s\n标题：%s\n简介：%s", study.Label(subject), title, intro)}}, MaxTokens: 1500, JSON: true})
	if err != nil {
		return nil, nil, err
	}
	var d struct {
		Words     []Word     `json:"words"`
		Sentences []Sentence `json:"sentences"`
	}
	if err := llm.DecodeJSON(res.Text, &d); err != nil {
		return nil, nil, errors.New("模型返回的格式不对")
	}
	var ws []Word
	for _, w := range d.Words {
		if w.Word = strings.TrimSpace(w.Word); w.Word != "" && len(ws) < 8 {
			ws = append(ws, w)
		}
	}
	var ss []Sentence
	for _, s := range d.Sentences {
		if s.Text = strings.TrimSpace(s.Text); s.Text != "" && len(ss) < 4 {
			s.At = nil
			ss = append(ss, s)
		}
	}
	return ws, ss, nil
}

// ---------------------------------------------------------------- 自动化

type AutoSetting struct {
	Enabled   bool   `json:"enabled"`
	Extract   bool   `json:"extract"`
	Questions bool   `json:"questions"`
	Publish   string `json:"publish"`
}

func LoadSetting(ctx context.Context) AutoSetting {
	s := AutoSetting{Enabled: true, Extract: true, Questions: true, Publish: "review"}
	if v, err := g.Model("auto_setting").Ctx(ctx).Where("kind", "video").Value("setting"); err == nil && v.String() != "" {
		_ = json.Unmarshal([]byte(v.String()), &s)
	}
	return s
}

var running sync.Mutex

// SaveQuestions 存一个视频的题（替换原来的；在错题本里的旧题保留但不再挂在视频上）
type SaveFunc func(ctx context.Context, videoID int64, qs []course.Question) (int, error)

// AutoRun 检查订阅源，每个源收 1 集新视频；按设置提取重点、出题
func AutoRun(ctx context.Context, by string, sourceID int64, save SaveFunc) ([]int64, g.Map, error) {
	if !running.TryLock() {
		return nil, nil, errors.New("正在收录视频，请稍后再试")
	}
	defer running.Unlock()
	st := LoadSetting(ctx)
	m := g.Model("video_source").Ctx(ctx).Where("enabled", 1)
	if sourceID > 0 {
		m = m.Where("id", sourceID)
	}
	sources, err := m.All()
	if err != nil {
		return nil, nil, err
	}
	if len(sources) == 0 {
		return nil, nil, errors.New("还没有打开的订阅源")
	}
	var ids []int64
	var notes []string
	for _, src := range sources {
		name := src["name"].String()
		kind, err := ParseSource(src["url"].String())
		if err != nil {
			notes = append(notes, name+"：链接认不出来")
			continue
		}
		arcs, _, err := FetchArcs(ctx, kind, 20)
		_, _ = g.Model("video_source").Ctx(ctx).Where("id", src["id"]).Data(g.Map{"last_at": time.Now().Unix()}).Update()
		if err != nil {
			notes = append(notes, name+"："+err.Error())
			continue
		}
		var pick *Arc
		for i := range arcs {
			if n, _ := g.Model("video").Ctx(ctx).Where("bvid", arcs[i].Bvid).Count(); n == 0 && arcs[i].Bvid != "" {
				pick = &arcs[i]
				break
			}
		}
		if pick == nil {
			notes = append(notes, name+"：没有新视频")
			continue
		}
		subject := src["subject"].String()
		v := &Video{Title: clip(pick.Title, 100), Cover: "🎬", CoverUrl: strings.Replace(pick.Cover, "http://", "https://", 1), Summary: clip(pick.Intro, 500), Subject: subject, Source: "bilibili",
			Bvid: pick.Bvid, Page: 1, Duration: pick.Duration, Series: name, Episode: src["count"].Int() + 1, GradeMin: src["grade_min"].Int(), GradeMax: src["grade_max"].Int(), Points: 5,
			Words: []Word{}, Sentences: []Sentence{}}
		note := name + "：新增 1 集"
		if st.Extract {
			if ws, ss, err := Extract(ctx, subject, pick.Title, pick.Intro); err == nil {
				v.Words, v.Sentences = ws, ss
				note += fmt.Sprintf("，从标题和简介提取了 %d 个单词、%d 个句子", len(ws), len(ss))
			} else if errors.Is(err, llm.ErrNoProvider) {
				note += "（没配置大模型，没有提取重点）"
			}
		}
		status := 0
		if st.Publish == "auto" {
			status = 1
		}
		wb, _ := json.Marshal(v.Words)
		sb, _ := json.Marshal(v.Sentences)
		id, err := g.Model("video").Ctx(ctx).Data(g.Map{"title": v.Title, "cover": v.Cover, "cover_url": v.CoverUrl, "summary": v.Summary, "subject": v.Subject, "source": v.Source, "bvid": v.Bvid, "page": 1,
			"duration": v.Duration, "series": v.Series, "episode": v.Episode, "grade_min": v.GradeMin, "grade_max": v.GradeMax, "points": v.Points, "words": string(wb), "sentences": string(sb),
			"status": status, "source_id": src["id"], "created_on": time.Now().Unix()}).InsertAndGetId()
		if err != nil {
			return ids, nil, err
		}
		v.Id = id
		_, _ = g.Model("video_source").Ctx(ctx).Where("id", src["id"]).Data(g.Map{"count": v.Episode}).Update()
		if st.Questions && (len(v.Words) > 0 || len(v.Sentences) > 0) {
			types := []string{"choice", "read"}
			if len(v.Words) > 0 {
				types = []string{"listen", "match", "order"}
			}
			if qs, _, err := GenQuestions(ctx, v, types, 3); err == nil {
				if n, err := save(ctx, id, qs); err == nil && n > 0 {
					note += fmt.Sprintf("，出了 %d 道题", n)
				}
			}
		}
		ids = append(ids, id)
		notes = append(notes, note)
	}
	note := strings.Join(notes, "；")
	if len(ids) > 0 && st.Publish == "review" {
		note += "（在待审核里）"
	}
	return ids, addRun(ctx, by, len(ids), note), nil
}

func addRun(ctx context.Context, by string, added int, note string) g.Map {
	now := time.Now().Unix()
	id, _ := g.Model("auto_run").Ctx(ctx).Data(g.Map{"kind": "video", "at": now, "by": by, "added": added, "note": clip(note, 500)}).InsertAndGetId()
	if old, err := g.Model("auto_run").Ctx(ctx).Where("kind", "video").OrderDesc("id").Limit(1000).Offset(20).Array("id"); err == nil && len(old) > 0 {
		_, _ = g.Model("auto_run").Ctx(ctx).WhereIn("id", old).Delete()
	}
	return g.Map{"id": id, "at": now, "by": by, "added": added, "note": note}
}

func clip(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}

// StartScheduler 每天早上 6 点后检查一次所有打开的订阅源
func StartScheduler(save SaveFunc) {
	go func() {
		ctx := gctx.New()
		last := ""
		for {
			now := time.Now()
			if day := now.Format("2006-01-02"); now.Hour() >= 6 && day != last {
				last = day
				if LoadSetting(ctx).Enabled {
					if n, _ := g.Model("video_source").Ctx(ctx).Where("enabled", 1).Count(); n > 0 {
						if _, _, err := AutoRun(ctx, "schedule", 0, save); err != nil {
							g.Log().Info(ctx, "视频自动化：", err)
						}
					}
				}
			}
			time.Sleep(10 * time.Minute)
		}
	}()
}
