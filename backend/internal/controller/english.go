package controller

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/library/store"
	"studybridge/internal/service/account"
	"studybridge/internal/service/english"
	"studybridge/internal/service/llm"
	"studybridge/internal/service/study"
)

// 英语精读与我的单词。规则同前端 src/mock/index.ts 的 english/*

type enText struct {
	Id        int64              `json:"id"`
	BookId    int64              `json:"book_id"`
	UnitId    int64              `json:"unit_id"`
	Title     string             `json:"title"`
	Intro     string             `json:"intro"`
	Sentences []english.Sentence `json:"sentences"`
	Glossary  map[string]string  `json:"glossary"`
	Source    string             `json:"source"`
	Series    string             `json:"series"`
	Level     int                `json:"level"`
	Origin    string             `json:"origin"`
	CreatedBy int64              `json:"created_by"`
	CreatedOn int64              `json:"created_on"`
}

func scanTexts(ctx context.Context, m *gdb.Model) ([]*enText, error) {
	var list []*enText
	if err := m.Ctx(ctx).OrderAsc("id").Scan(&list); err != nil {
		return nil, err
	}
	for _, t := range list {
		if t.Sentences == nil {
			t.Sentences = []english.Sentence{}
		}
		if t.Glossary == nil {
			t.Glossary = map[string]string{}
		}
	}
	return list, nil
}

// adminUserIDs 超级管理员的账号（管理员导入的读物所有家庭可见）
func adminUserIDs(ctx context.Context) []int64 {
	arr, err := store.Sys("sys_user_role ur").Ctx(ctx).InnerJoin("sys_role r", "r.id = ur.role_id").Where("r.role_key", "admin").Array("ur.user_id")
	out := []int64{}
	if err == nil {
		for _, v := range arr {
			out = append(out, v.Int64())
		}
	}
	return out
}

// textVisibleTo 演示 / 读物库所有家庭可见；家长导入的只有这个孩子的家长（和管理员导入的）可见
func textCreatorsFor(ctx context.Context, childID int64) []int64 {
	ids, _ := account.ChildParentUserIDs(ctx, childID)
	return append(append(ids, adminUserIDs(ctx)...), -1)
}

func visibleTextModel(ctx context.Context, childID int64) *gdb.Model {
	m := g.Model("en_text").Ctx(ctx)
	return m.Where(m.Builder().WhereNot("source", "family").WhereOrIn("created_by", textCreatorsFor(ctx, childID)))
}

type unitTitles map[int64]string

func loadUnitTitles(ctx context.Context, texts []*enText) unitTitles {
	ids := []int64{0}
	for _, t := range texts {
		if t.UnitId > 0 {
			ids = append(ids, t.UnitId)
		}
	}
	out := unitTitles{}
	if rows, err := g.Model("course_unit").Ctx(ctx).Fields("id, no, title").WhereIn("id", ids).All(); err == nil {
		for _, r := range rows {
			out[r["id"].Int64()] = joinWords(r["no"].String(), r["title"].String())
		}
	}
	return out
}

func seriesTitles(ctx context.Context) map[string]string {
	out := map[string]string{}
	if rows, err := g.Model("en_series").Ctx(ctx).All(); err == nil {
		for _, r := range rows {
			out[r["key"].String()] = r["title"].String()
		}
	}
	return out
}

// textItem 列表里的一项（不带句子）
func textItem(t *enText, units unitTitles, series map[string]string) g.Map {
	ut := units[t.UnitId]
	if ut == "" {
		ut = series[t.Series]
		if ut == "" && t.Source == "family" {
			ut = "我家的读物"
		}
	}
	return g.Map{"id": t.Id, "book_id": t.BookId, "unit_id": t.UnitId, "title": t.Title, "intro": t.Intro, "source": t.Source, "series": t.Series, "level": t.Level,
		"origin": t.Origin, "created_by": t.CreatedBy, "created_on": t.CreatedOn, "sentence_count": len(t.Sentences), "unit_title": ut}
}

type readStat struct {
	count int
	last  int64
}

func readStats(ctx context.Context, childID int64) map[int64]readStat {
	out := map[int64]readStat{}
	if rows, err := g.Model("en_read_log").Ctx(ctx).Fields("text_id, COUNT(*) n, MAX(created_on) last").Where("child_id", childID).Group("text_id").All(); err == nil {
		for _, r := range rows {
			out[r["text_id"].Int64()] = readStat{r["n"].Int(), r["last"].Int64()}
		}
	}
	return out
}

func seriesList(ctx context.Context) ([]g.Map, error) {
	rows, err := g.Model("en_series").Ctx(ctx).OrderAsc("sort").All()
	if err != nil {
		return nil, err
	}
	out := []g.Map{}
	for _, r := range rows {
		out = append(out, g.Map{"key": r["key"].String(), "title": r["title"].String(), "en": r["en"].String(), "desc": r["desc"].String(), "license": r["license"].String()})
	}
	return out, nil
}

// EnglishTexts GET english/texts：年级英语教材下按单元分组、自己家导入没挂单元的、读物库按系列
func EnglishTexts(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	texts, err := scanTexts(ctx, visibleTextModel(ctx, c.Id))
	if err != nil {
		return nil, err
	}
	units, series := loadUnitTitles(ctx, texts), seriesTitles(ctx)
	stats := readStats(ctx, c.Id)
	item := func(t *enText) g.Map {
		m := textItem(t, units, series)
		m["read_count"], m["read_on"] = stats[t.Id].count, stats[t.Id].last
		return m
	}
	family := []g.Map{}
	bySeries := map[string][]g.Map{}
	byUnit := map[int64][]g.Map{}
	for _, t := range texts {
		switch {
		case t.Source == "library":
			bySeries[t.Series] = append(bySeries[t.Series], item(t))
		case t.Source == "family" && t.UnitId == 0:
			family = append(family, item(t))
		case t.UnitId > 0:
			byUnit[t.UnitId] = append(byUnit[t.UnitId], item(t))
		}
	}
	sl, err := seriesList(ctx)
	if err != nil {
		return nil, err
	}
	for _, s := range sl {
		s["texts"] = append([]g.Map{}, bySeries[g.NewVar(s["key"]).String()]...)
	}
	out := g.Map{"book_id": 0, "book_title": "", "units": []g.Map{}, "family": family, "series": sl}
	// 这学期的英语书：8 月 ~ 1 月是上册
	term := 2
	if mo := time.Now().Month(); mo >= 8 || mo == 1 {
		term = 1
	}
	books, err := childBookList(ctx, c)
	if err != nil {
		return nil, err
	}
	var book *struct {
		id    int64
		title string
	}
	for _, b := range books {
		if b.Subject == "english" && b.Grade == c.Grade && (book == nil || b.Term == term) {
			book = &struct {
				id    int64
				title string
			}{b.Id, b.Title}
		}
	}
	if book == nil {
		return out, nil
	}
	rows, err := g.Model("course_unit").Ctx(ctx).Where("book_id", book.id).OrderAsc("sort").OrderAsc("id").All()
	if err != nil {
		return nil, err
	}
	ul := []g.Map{}
	for _, u := range rows {
		ul = append(ul, g.Map{"id": u["id"].Int64(), "no": u["no"].String(), "title": u["title"].String(), "texts": append([]g.Map{}, byUnit[u["id"].Int64()]...)})
	}
	out["book_id"], out["book_title"], out["units"] = book.id, book.title, ul
	return out, nil
}

// EnglishReadLogs GET english/read/logs：精读记录（学习足迹）
func EnglishReadLogs(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	rows, err := g.Model("en_read_log").Ctx(ctx).Where("child_id", c.Id).OrderAsc("created_on").OrderAsc("id").All()
	if err != nil {
		return nil, err
	}
	var ids []int64
	for _, x := range rows {
		ids = append(ids, x["text_id"].Int64())
	}
	texts := map[int64]*enText{}
	if len(ids) > 0 {
		list, err := scanTexts(ctx, g.Model("en_text").WhereIn("id", ids))
		if err != nil {
			return nil, err
		}
		for _, t := range list {
			texts[t.Id] = t
		}
	}
	var all []*enText
	for _, t := range texts {
		all = append(all, t)
	}
	units, series := loadUnitTitles(ctx, all), seriesTitles(ctx)
	seen := map[int64]int{}
	seconds := 0
	list := make([]g.Map, 0, len(rows))
	for _, x := range rows {
		tid := x["text_id"].Int64()
		seen[tid]++
		seconds += x["seconds"].Int()
		m := x.Map()
		m["nth"] = seen[tid]
		if t := texts[tid]; t != nil {
			m["text_title"], m["unit_title"] = t.Title, textItem(t, units, series)["unit_title"]
		} else {
			m["text_title"], m["unit_title"] = "(已删除的课文)", ""
		}
		list = append(list, m)
	}
	for i, j := 0, len(list)-1; i < j; i, j = i+1, j-1 {
		list[i], list[j] = list[j], list[i]
	}
	page, size := pageArgs(r)
	from, to := min((page-1)*size, len(list)), min(page*size, len(list))
	out := resp.Page(append([]g.Map{}, list[from:to]...), page, size, len(list))
	out["stats"] = g.Map{"texts": len(seen), "times": len(rows), "seconds": seconds}
	return out, nil
}

func textForChild(r *ghttp.Request, id int64, childID int64) (*enText, error) {
	list, err := scanTexts(r.Context(), visibleTextModel(r.Context(), childID).Where("id", id))
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, resp.Fail("课文不存在")
	}
	return list[0], nil
}

// unitWords 单元重点词：课本里这个单元的英语单词条目
func unitWords(ctx context.Context, unitID int64) []string {
	out := []string{}
	if unitID == 0 {
		return out
	}
	arr, err := g.Model("course_point").Ctx(ctx).Where("unit_id", unitID).Where("kind", "words").Array("items")
	if err != nil {
		return out
	}
	for _, v := range arr {
		for _, it := range g.NewVar(v.String()).Strings() {
			if w := strings.ToLower(strings.TrimSpace(strings.Split(it, "|")[0])); w != "" {
				out = append(out, w)
			}
		}
	}
	return out
}

// EnglishTextDetail GET english/text/detail：课文 + 本课用到的词条 + 重点词 + 孩子标过的词
func EnglishTextDetail(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	t, err := textForChild(r, r.Get("id").Int64(), c.Id)
	if err != nil {
		return nil, err
	}
	dict := map[string]english.Entry{}
	for _, s := range t.Sentences {
		for _, tk := range english.Tokenize(s.En) {
			if !tk.Word {
				continue
			}
			if _, done := dict[tk.Key]; done {
				continue
			}
			_, hit := english.Lookup(ctx, tk.Key)
			if own := t.Glossary[tk.Key]; own != "" {
				e := english.Entry{Zh: own}
				if hit != nil {
					e.Phonetic = hit.Phonetic
				}
				dict[tk.Key] = e
			} else if hit != nil {
				dict[tk.Key] = *hit
			}
		}
	}
	marks := map[string]string{}
	if rows, err := g.Model("en_word_book").Ctx(ctx).Fields("word, mark").Where("child_id", c.Id).All(); err == nil {
		for _, x := range rows {
			marks[x["word"].String()] = x["mark"].String()
		}
	}
	return g.Map{"text": t, "dict": dict, "keys": unitWords(ctx, t.UnitId), "marks": marks}, nil
}

// EnglishReadFinish POST english/read/finish：读完一遍；第一次 +5 分；同单元的“课文精读”任务自动打卡
func EnglishReadFinish(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	t, err := textForChild(r, r.Get("text_id").Int64(), c.Id)
	if err != nil {
		return nil, err
	}
	n, err := g.Model("en_read_log").Ctx(ctx).Where("child_id", c.Id).Where("text_id", t.Id).Count()
	if err != nil {
		return nil, err
	}
	points := 0
	if n == 0 {
		points = 5
	}
	seconds := max(0, min(3600, r.Get("seconds").Int()))
	if _, err := g.Model("en_read_log").Ctx(ctx).Data(g.Map{"child_id": c.Id, "text_id": t.Id, "seconds": seconds, "points": points, "created_on": time.Now().Unix()}).Insert(); err != nil {
		return nil, err
	}
	if err := study.AddPoints(ctx, c.Id, points); err != nil {
		return nil, err
	}
	taskPoints, taskDone := 0, false
	if t.UnitId > 0 {
		var task *study.Task
		err := g.Model("task tk").Ctx(ctx).InnerJoin("course_point p", "p.id = tk.point_id").Fields("tk.*").
			Where("tk.child_id", c.Id).WhereNotIn("tk.status", g.Slice{2, 3}).WhereLTE("tk.plan_date", study.Today()).Where("p.kind", "read").Where("p.unit_id", t.UnitId).
			OrderAsc("tk.plan_date").Limit(1).Scan(&task)
		if err != nil {
			return nil, err
		}
		if task != nil {
			if out, err := finishTask(ctx, task, max(1, (seconds+30)/60), 4, "", task.Points, nil, 0, 0); err == nil {
				taskPoints, taskDone = g.NewVar(out["points"]).Int(), true
			}
		}
	}
	return g.Map{"points": points + taskPoints, "first_time": n == 0, "task_done": taskDone}, nil
}

type wordItem struct {
	Id         int64  `json:"id"`
	ChildId    int64  `json:"child_id"`
	Word       string `json:"word"`
	Zh         string `json:"zh"`
	Phonetic   string `json:"phonetic"`
	Sentence   string `json:"sentence"`
	TextId     int64  `json:"text_id"`
	Mark       string `json:"mark"`
	Note       string `json:"note"`
	Stage      int    `json:"stage"`
	NextReview string `json:"next_review"`
	LastReview int64  `json:"last_review"`
	CreatedOn  int64  `json:"created_on"`
}

func (w *wordItem) due() bool {
	return w.Stage < english.ReviewRounds && w.NextReview != "" && w.NextReview <= study.Today()
}

// EnglishWords GET english/words：filter = due / meaning / sound / both / mastered
func EnglishWords(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	var all []*wordItem
	if err := g.Model("en_word_book").Ctx(ctx).Where("child_id", c.Id).Scan(&all); err != nil {
		return nil, err
	}
	f, kw := r.Get("filter").String(), r.Get("keyword").String()
	list := []*wordItem{}
	due, mastered := 0, 0
	for _, w := range all {
		if w.due() {
			due++
		}
		if w.Stage >= english.ReviewRounds {
			mastered++
		}
		ok := true
		switch f {
		case "due":
			ok = w.due()
		case "meaning", "sound", "both":
			ok = w.Mark == f && w.Stage < english.ReviewRounds
		case "mastered":
			ok = w.Stage >= english.ReviewRounds
		}
		if ok && kw != "" {
			ok = strings.Contains(w.Word, strings.ToLower(kw)) || strings.Contains(w.Zh, kw) || strings.Contains(w.Note, kw)
		}
		if ok {
			list = append(list, w)
		}
	}
	sort.SliceStable(list, func(i, j int) bool {
		if a, b := list[i].due(), list[j].due(); a != b {
			return a
		}
		return list[i].CreatedOn > list[j].CreatedOn
	})
	return g.Map{"list": list, "stats": g.Map{"total": len(all), "due": due, "mastered": mastered}}, nil
}

// EnglishWordMark POST english/word/mark：同一个词再点同一个标记 = 取消；换标记 = 重新开始五轮
func EnglishWordMark(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	word := strings.ToLower(strings.TrimSpace(r.Get("word").String()))
	mark := r.Get("mark").String()
	if word == "" || len(word) > 64 || (mark != "meaning" && mark != "sound" && mark != "both") {
		return nil, resp.Fail("参数不对")
	}
	var exist *wordItem
	if err := g.Model("en_word_book").Ctx(ctx).Where("child_id", c.Id).Where("word", word).Scan(&exist); err != nil {
		return nil, err
	}
	tomorrow := study.AddDays(study.Today(), 1)
	sentence := clipStr(r.Get("sentence").String(), 500)
	if exist != nil && exist.Mark == mark {
		_, err := g.Model("en_word_book").Ctx(ctx).Where("id", exist.Id).Delete()
		return g.Map{"item": nil, "removed": true}, err
	}
	if exist != nil {
		if sentence == "" {
			sentence = exist.Sentence
		}
		if _, err := g.Model("en_word_book").Ctx(ctx).Where("id", exist.Id).Data(g.Map{"mark": mark, "stage": 0, "next_review": tomorrow, "sentence": sentence}).Update(); err != nil {
			return nil, err
		}
		exist.Mark, exist.Stage, exist.NextReview, exist.Sentence = mark, 0, tomorrow, sentence
		return g.Map{"item": exist, "removed": false}, nil
	}
	w := &wordItem{ChildId: c.Id, Word: word, Zh: clipStr(r.Get("zh").String(), 255), Phonetic: clipStr(r.Get("phonetic").String(), 64), Sentence: sentence, TextId: r.Get("text_id").Int64(),
		Mark: mark, NextReview: tomorrow, CreatedOn: time.Now().Unix()}
	id, err := g.Model("en_word_book").Ctx(ctx).Data(g.Map{"child_id": w.ChildId, "word": w.Word, "zh": w.Zh, "phonetic": w.Phonetic, "sentence": w.Sentence, "text_id": w.TextId,
		"mark": w.Mark, "stage": 0, "next_review": w.NextReview, "created_on": w.CreatedOn}).InsertAndGetId()
	if err != nil {
		return nil, err
	}
	w.Id = id
	return g.Map{"item": w, "removed": false}, nil
}

// wordOr404 取一个单词，并检查是不是当前账号能看的孩子的
func wordOr404(r *ghttp.Request, id int64) (*wordItem, error) {
	var w *wordItem
	if err := g.Model("en_word_book").Ctx(r.Context()).Where("id", id).Scan(&w); err != nil {
		return nil, err
	}
	if w == nil {
		return nil, resp.Fail("单词不存在")
	}
	if _, err := account.ChildOr404(r, w.ChildId); err != nil {
		return nil, err
	}
	return w, nil
}

func EnglishWordNote(r *ghttp.Request) (any, error) {
	w, err := wordOr404(r, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	_, err = g.Model("en_word_book").Ctx(r.Context()).Where("id", w.Id).Data(g.Map{"note": clipStr(r.Get("note").String(), 100)}).Update()
	return nil, err
}

func EnglishWordRemove(r *ghttp.Request) (any, error) {
	w, err := wordOr404(r, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	_, err = g.Model("en_word_book").Ctx(r.Context()).Where("id", w.Id).Delete()
	return nil, err
}

// EnglishWordReview POST english/word/review：答对进入下一轮（+1 分），巩固再 +3 分；答错回到第一轮
func EnglishWordReview(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	var results []struct {
		Id int64 `json:"id"`
		Ok bool  `json:"ok"`
	}
	if err := r.Get("results").Scan(&results); err != nil {
		return nil, resp.Fail("参数不对")
	}
	advanced, mastered := 0, 0
	for _, x := range results {
		var w *wordItem
		if err := g.Model("en_word_book").Ctx(ctx).Where("id", x.Id).Where("child_id", c.Id).Scan(&w); err != nil {
			return nil, err
		}
		if w == nil {
			continue
		}
		stage, next := english.NextReview(w.Stage, x.Ok)
		if _, err := g.Model("en_word_book").Ctx(ctx).Where("id", w.Id).Data(g.Map{"stage": stage, "next_review": next, "last_review": time.Now().Unix()}).Update(); err != nil {
			return nil, err
		}
		if x.Ok {
			advanced++
		}
		if stage >= english.ReviewRounds {
			mastered++
		}
	}
	points := advanced + mastered*3
	return g.Map{"advanced": advanced, "mastered": mastered, "points": points}, study.AddPoints(ctx, c.Id, points)
}

type wordlist struct {
	Key   string
	Title string
	Words []string
}

func wordlists(ctx context.Context) ([]wordlist, error) {
	rows, err := g.Model("en_wordlist").Ctx(ctx).OrderAsc("sort").All()
	if err != nil {
		return nil, err
	}
	var out []wordlist
	for _, x := range rows {
		var ws []string
		_ = json.Unmarshal([]byte(x["words"].String()), &ws)
		out = append(out, wordlist{x["key"].String(), x["title"].String(), ws})
	}
	return out, nil
}

func myWords(ctx context.Context, childID int64) map[string]bool {
	out := map[string]bool{}
	if arr, err := g.Model("en_word_book").Ctx(ctx).Where("child_id", childID).Array("word"); err == nil {
		for _, v := range arr {
			out[v.String()] = true
		}
	}
	return out
}

// EnglishWordlists GET english/wordlists
func EnglishWordlists(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	lists, err := wordlists(ctx)
	if err != nil {
		return nil, err
	}
	mine := myWords(ctx, c.Id)
	out := []g.Map{}
	for _, l := range lists {
		words, added := []g.Map{}, 0
		for _, w := range l.Words {
			key := strings.ToLower(w)
			e := english.Entry{}
			if _, hit := english.Lookup(ctx, key); hit != nil {
				e = *hit
			}
			if mine[key] {
				added++
			}
			words = append(words, g.Map{"word": w, "zh": e.Zh, "phonetic": e.Phonetic, "added": mine[key]})
		}
		out = append(out, g.Map{"key": l.Key, "title": l.Title, "total": len(words), "added": added, "words": words})
	}
	return out, nil
}

// EnglishWordlistAdd POST english/wordlist/add：按顺序加 count 个还没加过的词（标成“都不会”，今天开始复习）
func EnglishWordlistAdd(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	c, err := account.ChildOr404(r, r.Get("child_id").Int64())
	if err != nil {
		return nil, err
	}
	lists, err := wordlists(ctx)
	if err != nil {
		return nil, err
	}
	var l *wordlist
	for i := range lists {
		if lists[i].Key == r.Get("key").String() {
			l = &lists[i]
		}
	}
	if l == nil {
		return nil, resp.Fail("词表不存在")
	}
	mine := myWords(ctx, c.Id)
	want := min(20, max(1, r.Get("count", 10).Int()))
	added := 0
	for _, w := range l.Words {
		key := strings.ToLower(w)
		if added >= want || mine[key] {
			continue
		}
		e := english.Entry{}
		if _, hit := english.Lookup(ctx, key); hit != nil {
			e = *hit
		}
		if _, err := g.Model("en_word_book").Ctx(ctx).Data(g.Map{"child_id": c.Id, "word": key, "zh": clipStr(e.Zh, 255), "phonetic": clipStr(e.Phonetic, 64), "mark": "both", "stage": 0,
			"next_review": study.Today(), "created_on": time.Now().Unix()}).InsertIgnore(); err != nil {
			return nil, err
		}
		added++
	}
	return g.Map{"added": added}, nil
}

// ---------------------------------------------------------------- 管理：读物库与导入

// EnglishLibrary GET english/library：读物库概览 + 自己家导入的
func EnglishLibrary(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	texts, err := scanTexts(ctx, g.Model("en_text").WhereIn("source", g.Slice{"library", "family"}))
	if err != nil {
		return nil, err
	}
	units, series := loadUnitTitles(ctx, texts), seriesTitles(ctx)
	item := func(t *enText) g.Map {
		m := textItem(t, units, series)
		hasZh := true
		for _, s := range t.Sentences {
			if s.Zh == "" {
				hasZh = false
			}
		}
		m["has_zh"] = hasZh
		return m
	}
	bySeries, mine := map[string][]g.Map{}, []g.Map{}
	for _, t := range texts {
		if t.Source == "library" {
			bySeries[t.Series] = append(bySeries[t.Series], item(t))
		} else if a.s.Super || a.fam[t.CreatedBy] {
			mine = append(mine, item(t))
		}
	}
	sl, err := seriesList(ctx)
	if err != nil {
		return nil, err
	}
	for _, s := range sl {
		s["texts"] = append([]g.Map{}, bySeries[g.NewVar(s["key"]).String()]...)
	}
	return g.Map{"series": sl, "dict_words": english.DictSize(ctx), "mine": mine}, nil
}

// editableText 管理端看 / 改一篇：平台的所有人能看；家庭导入的只有这个家庭和管理员
func editableText(r *ghttp.Request, id int64) (*enText, *bookAccess, error) {
	a, err := accessOf(r)
	if err != nil {
		return nil, nil, err
	}
	list, err := scanTexts(r.Context(), g.Model("en_text").Where("id", id))
	if err != nil {
		return nil, nil, err
	}
	if len(list) == 0 || (list[0].Source == "family" && !a.s.Super && !a.fam[list[0].CreatedBy]) {
		return nil, nil, resp.Fail("课文不存在")
	}
	return list[0], a, nil
}

func EnglishTextPreview(r *ghttp.Request) (any, error) {
	t, _, err := editableText(r, r.Get("id").Int64())
	return t, err
}

// EnglishTextList GET english/text/list?unit_id=：这个单元的平台短文和自己家导入的
func EnglishTextList(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	a, err := accessOf(r)
	if err != nil {
		return nil, err
	}
	fam := []int64{-1}
	for id := range a.fam {
		fam = append(fam, id)
	}
	m := g.Model("en_text").Where("unit_id", r.Get("unit_id").Int64())
	list, err := scanTexts(ctx, m.Where(m.Builder().Where("source", "demo").WhereOrIn("created_by", fam)))
	if list == nil {
		list = []*enText{}
	}
	return list, err
}

// EnglishTextSave POST english/text/save：家长导入的读物（可以挂到课本单元，也可以不挂）
func EnglishTextSave(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	var sentences []english.Sentence
	_ = r.Get("sentences").Scan(&sentences)
	var clean []english.Sentence
	for _, s := range sentences {
		if s.En = strings.TrimSpace(s.En); s.En != "" {
			clean = append(clean, english.Sentence{Speaker: clipStr(strings.TrimSpace(s.Speaker), 30), En: clipStr(s.En, 500), Zh: clipStr(strings.TrimSpace(s.Zh), 500)})
		}
	}
	if len(clean) == 0 {
		return nil, resp.Fail("课文至少要有一句")
	}
	if len(clean) > 300 {
		return nil, resp.Fail("一篇最多 300 句")
	}
	title := clipStr(strings.TrimSpace(r.Get("title").String()), 128)
	if title == "" {
		return nil, resp.Fail("请填写标题")
	}
	glossary := map[string]string{}
	for k, v := range r.Get("glossary").MapStrStr() {
		glossary[strings.ToLower(clipStr(k, 64))] = clipStr(v, 100)
	}
	data := g.Map{"title": title, "intro": clipStr(r.Get("intro").String(), 200), "sentences": jsonStr(clean), "glossary": jsonStr(glossary), "modified_on": time.Now().Unix()}
	if id := r.Get("id").Int64(); id > 0 {
		t, a, err := editableText(r, id)
		if err != nil {
			return nil, err
		}
		if t.Source != "family" && !a.s.Super {
			return nil, resp.Fail("平台的课文只有管理员能修改")
		}
		if a.s.IsChild() {
			return nil, resp.Fail("请爸爸妈妈来修改")
		}
		_, err = g.Model("en_text").Ctx(ctx).Where("id", id).Data(data).Update()
		return g.Map{"id": id}, err
	}
	if err := parentOnly(r, "读物请爸爸妈妈来导入"); err != nil {
		return nil, err
	}
	var bookID, unitID int64
	if u := r.Get("unit_id").Int64(); u > 0 {
		v, err := g.Model("course_unit").Ctx(ctx).Where("id", u).Value("book_id")
		if err != nil {
			return nil, err
		}
		if v.Int64() == 0 {
			return nil, resp.Fail("单元不存在")
		}
		bookID, unitID = v.Int64(), u
	}
	data["book_id"], data["unit_id"], data["source"], data["origin"] = bookID, unitID, "family", clipStr(r.Get("origin").String(), 200)
	data["created_by"], data["created_on"] = account.Current(r).User.Id, time.Now().Unix()
	id, err := g.Model("en_text").Ctx(ctx).Data(data).InsertAndGetId()
	return g.Map{"id": id}, err
}

// EnglishTextRemove POST english/text/remove：只能删自己家导入的
func EnglishTextRemove(r *ghttp.Request) (any, error) {
	t, a, err := editableText(r, r.Get("id").Int64())
	if err != nil {
		return nil, err
	}
	if t.Source != "family" {
		return nil, resp.Fail("平台读物不能删除")
	}
	if a.s.IsChild() {
		return nil, resp.Fail("请爸爸妈妈来删除")
	}
	_, err = g.Model("en_text").Ctx(r.Context()).Where("id", t.Id).Delete()
	return nil, err
}

var (
	speakerRe  = regexp.MustCompile(`^\s*([A-Z][A-Za-z ]{0,15}):\s*(.+)$`)
	enSentRe   = regexp.MustCompile(`[^.!?]+[.!?]*`)
	zhParenRe  = regexp.MustCompile(`（.*?）`)
	newlinesRe = regexp.MustCompile(`\n+`)
)

// splitEnglish 整段课文拆句，认出说话人（Tom: Hello!）
func splitEnglish(raw string) []english.Sentence {
	var out []english.Sentence
	for _, line := range newlinesRe.Split(strings.ReplaceAll(raw, "\r", ""), -1) {
		speaker, body := "", line
		if m := speakerRe.FindStringSubmatch(line); m != nil {
			speaker, body = strings.TrimSpace(m[1]), m[2]
		}
		for _, s := range enSentRe.FindAllString(strings.TrimSpace(body), -1) {
			if s = strings.TrimSpace(s); s != "" {
				out = append(out, english.Sentence{Speaker: speaker, En: s})
			}
		}
	}
	return out
}

// draftZh 没有大模型时：按词典逐词拼一个中文草稿
func draftZh(ctx context.Context, en string) string {
	var parts []string
	for _, tk := range english.Tokenize(en) {
		if !tk.Word {
			continue
		}
		if _, e := english.Lookup(ctx, tk.Key); e != nil {
			parts = append(parts, zhParenRe.ReplaceAllString(strings.Split(e.Zh, "；")[0], ""))
		} else {
			parts = append(parts, tk.Text)
		}
	}
	return strings.Join(parts, " ")
}

// EnglishTextAnnotate POST english/text/annotate：粘贴整段课文，拆句并翻译（大模型；没有时用词典拼草稿）
func EnglishTextAnnotate(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	raw := strings.TrimSpace(r.Get("raw").String())
	if raw == "" {
		return nil, resp.Fail("请先粘贴课文")
	}
	sents := splitEnglish(clipStr(raw, 20000))
	if len(sents) == 0 {
		return nil, resp.Fail("没有认出英文句子")
	}
	if len(sents) > 300 {
		sents = sents[:300]
	}
	var lines []string
	for i, s := range sents {
		lines = append(lines, fmt.Sprintf("%d. %s", i+1, s.En))
	}
	res, err := llm.Chat(ctx, llm.Request{Scene: "english_annotate", System: "把下面每一句英文翻译成适合小学生读的中文：自然、简短、不加解释。只输出一个 JSON 对象：{\"zh\":[\"第 1 句的翻译\",\"第 2 句的翻译\",…]}，条数和句子一样多。",
		Messages: []llm.Message{{Role: "user", Content: strings.Join(lines, "\n")}}, MaxTokens: 6000, JSON: true})
	var tr struct {
		Zh []string `json:"zh"`
	}
	if err == nil && llm.DecodeJSON(res.Text, &tr) == nil && len(tr.Zh) == len(sents) {
		for i := range sents {
			sents[i].Zh = clipStr(strings.TrimSpace(tr.Zh[i]), 500)
		}
		return g.Map{"sentences": sents, "source": "ai"}, nil
	}
	if err != nil && !errors.Is(err, llm.ErrNoProvider) {
		g.Log().Info(ctx, "课文翻译改用词典草稿：", err)
	}
	for i := range sents {
		sents[i].Zh = draftZh(ctx, sents[i].En)
	}
	return g.Map{"sentences": sents, "source": "dict"}, nil
}

// enSentencesForUnit 英语单元课文里的句子（课本练习页出跟读题用）
func enSentencesForUnit(ctx context.Context, unitID int64) []english.Sentence {
	list, err := scanTexts(ctx, g.Model("en_text").Where("unit_id", unitID).WhereNot("source", "family"))
	var out []english.Sentence
	if err == nil {
		for _, t := range list {
			out = append(out, t.Sentences...)
		}
	}
	return out
}
