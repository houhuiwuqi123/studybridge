// Package english 英语精读：分词、按原形查词典、五轮间隔复习、初始数据（读物库、词典、词表）。
// 规则同前端 src/utils/english.ts
package english

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/gogf/gf/v2/database/gdb"
	"github.com/gogf/gf/v2/frame/g"

	"studybridge/internal/service/study"
	"studybridge/manifest"
)

type Entry struct {
	Zh       string `json:"zh"`
	Phonetic string `json:"phonetic"`
}

type Sentence struct {
	Speaker string `json:"speaker"`
	En      string `json:"en"`
	Zh      string `json:"zh"`
}

// ---------------------------------------------------------------- 词典（不大，第一次用时整个读进内存）

var (
	dictOnce sync.Once
	dict     map[string]Entry
	baseOf   map[string]string
)

func loadDict(ctx context.Context) {
	dictOnce.Do(func() {
		dict, baseOf = map[string]Entry{}, map[string]string{}
		if rows, err := g.Model("en_dict").Ctx(ctx).All(); err == nil {
			for _, r := range rows {
				dict[r["word"].String()] = Entry{r["zh"].String(), r["phonetic"].String()}
			}
		}
		if rows, err := g.Model("en_dict_base").Ctx(ctx).All(); err == nil {
			for _, r := range rows {
				baseOf[r["form"].String()] = r["base"].String()
			}
		}
	})
}

// DictSize 词典里有多少词
func DictSize(ctx context.Context) int {
	loadDict(ctx)
	return len(dict)
}

// Token 单词 / 空格 / 标点
type Token struct {
	Text string
	Word bool
	Key  string
}

var tokenRe = regexp.MustCompile(`[A-Za-z]+(?:['’][A-Za-z]+)*|\d+|\s+|[^\sA-Za-z\d]`)

func Tokenize(s string) []Token {
	var out []Token
	for _, t := range tokenRe.FindAllString(s, -1) {
		word := t[0] >= 'A' && t[0] <= 'Z' || t[0] >= 'a' && t[0] <= 'z'
		key := ""
		if word {
			key = strings.ReplaceAll(strings.ToLower(t), "’", "'")
		}
		out = append(out, Token{t, word, key})
	}
	return out
}

// Lemmas 词尾变化的候选原形：pandas → panda、cities → city、liked → like、running → run
func Lemmas(key string) []string {
	out := []string{key}
	if strings.HasSuffix(key, "'s") {
		out = append(out, key[:len(key)-2])
	}
	if strings.HasSuffix(key, "ies") {
		out = append(out, key[:len(key)-3]+"y")
	}
	if strings.HasSuffix(key, "es") {
		out = append(out, key[:len(key)-2])
	}
	if strings.HasSuffix(key, "s") {
		out = append(out, key[:len(key)-1])
	}
	if strings.HasSuffix(key, "ed") {
		out = append(out, key[:len(key)-2], key[:len(key)-1])
	}
	if strings.HasSuffix(key, "ing") {
		out = append(out, key[:len(key)-3], key[:len(key)-3]+"e")
	}
	return out
}

// Lookup 查词：先按词尾变化找原形，再查不规则变化（went → go）
func Lookup(ctx context.Context, key string) (string, *Entry) {
	loadDict(ctx)
	for _, k := range Lemmas(key) {
		if e, ok := dict[k]; ok {
			return k, &e
		}
	}
	if b, ok := baseOf[key]; ok {
		if e, ok := dict[b]; ok {
			return b, &e
		}
	}
	return "", nil
}

// ---------------------------------------------------------------- 五轮间隔复习

var ReviewGaps = []int{1, 2, 4, 7, 15}

const ReviewRounds = 5

// NextReview 答对进入下一轮；答错回到第一轮明天再来
func NextReview(stage int, ok bool) (int, string) {
	if !ok {
		return 0, study.AddDays(study.Today(), 1)
	}
	s := min(stage+1, ReviewRounds)
	if s >= ReviewRounds {
		return s, ""
	}
	return s, study.AddDays(study.Today(), ReviewGaps[s])
}

// ---------------------------------------------------------------- 初始数据

type seedFile struct {
	Series    []g.Map              `json:"series"`
	Texts     []g.Map              `json:"texts"`
	Dict      map[string][2]string `json:"dict"`
	Base      map[string]string    `json:"base"`
	Wordlists []struct {
		Key   string   `json:"key"`
		Title string   `json:"title"`
		Words []string `json:"words"`
	} `json:"wordlists"`
}

// Seed 表为空时写入读物库、平台短文、词典、词表（平台内容，与 seedDemo 无关）
func Seed(ctx context.Context) error {
	raw, err := manifest.Data.ReadFile("data/english.json")
	if err != nil {
		return err
	}
	var d seedFile
	if err := json.Unmarshal(raw, &d); err != nil {
		return err
	}
	now := time.Now().Unix()
	empty := func(tx gdb.TX, t string) (bool, error) {
		n, err := tx.Model(t).Ctx(ctx).Count()
		return n == 0, err
	}
	return g.DB().Transaction(ctx, func(ctx context.Context, tx gdb.TX) error {
		if ok, err := empty(tx, "en_series"); err != nil {
			return err
		} else if ok {
			for i, s := range d.Series {
				s["sort"] = i
				if _, err := tx.Model("en_series").Ctx(ctx).Data(s).Insert(); err != nil {
					return err
				}
			}
		}
		if ok, err := empty(tx, "en_text"); err != nil {
			return err
		} else if ok {
			for _, t := range d.Texts {
				row := g.Map{}
				for _, k := range []string{"id", "book_id", "unit_id", "title", "intro", "source", "series", "level", "origin"} {
					row[k] = t[k]
				}
				sb, _ := json.Marshal(t["sentences"])
				gb, _ := json.Marshal(t["glossary"])
				row["sentences"], row["glossary"], row["created_on"] = string(sb), string(gb), now
				if _, err := tx.Model("en_text").Ctx(ctx).Data(row).Insert(); err != nil {
					return err
				}
			}
		}
		if ok, err := empty(tx, "en_dict"); err != nil {
			return err
		} else if ok {
			rows := make([]g.Map, 0, len(d.Dict))
			for w, e := range d.Dict {
				rows = append(rows, g.Map{"word": clip(w, 64), "zh": clip(e[0], 255), "phonetic": clip(e[1], 64)})
			}
			if len(rows) > 0 {
				if _, err := tx.Model("en_dict").Ctx(ctx).Data(rows).Batch(500).InsertIgnore(); err != nil {
					return err
				}
			}
			bases := make([]g.Map, 0, len(d.Base))
			for f, b := range d.Base {
				bases = append(bases, g.Map{"form": clip(f, 64), "base": clip(b, 64)})
			}
			if len(bases) > 0 {
				if _, err := tx.Model("en_dict_base").Ctx(ctx).Data(bases).Batch(500).InsertIgnore(); err != nil {
					return err
				}
			}
		}
		if ok, err := empty(tx, "en_wordlist"); err != nil {
			return err
		} else if ok {
			for i, l := range d.Wordlists {
				wb, _ := json.Marshal(l.Words)
				if _, err := tx.Model("en_wordlist").Ctx(ctx).Data(g.Map{"key": l.Key, "title": l.Title, "words": string(wb), "sort": i}).Insert(); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

func clip(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}
