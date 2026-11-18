// Package academy 星辰学院的内容框架：四门课、知识星图（前置关系、挑战卡）、学一学微课
// 数据来自 manifest/data/academy.json（前端 scripts/export_seed.mjs 从 src/utils/academy*.ts 导出），两边只有一份定义
package academy

import (
	"encoding/json"
	"sync"

	"studybridge/manifest"
)

type Course struct {
	Key     string `json:"key"`
	Code    string `json:"code"`
	Name    string `json:"name"`
	En      string `json:"en"`
	Icon    string `json:"icon"`
	Color   string `json:"color"`
	Tagline string `json:"tagline"`
}

type Challenge struct {
	Type  string `json:"type"` // game / lab / ai
	Game  string `json:"game,omitempty"`
	Level int    `json:"level,omitempty"`
	Title string `json:"title"`
}

type Node struct {
	Id         string      `json:"id"`
	Name       string      `json:"name"`
	En         string      `json:"en"`
	Desc       string      `json:"desc"`
	Question   string      `json:"question"`
	Needs      []string    `json:"needs"`
	Challenges []Challenge `json:"challenges"`
}

type Quiz struct {
	Q       string   `json:"q"`
	Options []string `json:"options"`
	Answer  int      `json:"answer"`
	Why     string   `json:"why"`
}

// Mission 真实任务：一件真实发生过的航天 / 工程事件，先让孩子猜，再揭晓
type Mission struct {
	Title   string   `json:"title"`
	Tag     string   `json:"tag"`
	Setup   string   `json:"setup"`
	Ask     string   `json:"ask"`
	Options []string `json:"options"`
	Answer  int      `json:"answer"`
	Reveal  string   `json:"reveal"`
}

type Word struct {
	Term string `json:"term"`
	En   string `json:"en"`
	Def  string `json:"def"`
}

type Role struct {
	Name string `json:"name"`
	Does string `json:"does"`
}

type Lesson struct {
	Hook   string   `json:"hook"`
	Points []string `json:"points"`
	Tryit  string   `json:"tryit"`
	Quiz   Quiz     `json:"quiz"`
	// 以下可选：真实任务、关键词卡、再深一点、真实岗位、更多小检查
	Mission *Mission `json:"mission,omitempty"`
	Words   []Word   `json:"words,omitempty"`
	Deeper  string   `json:"deeper,omitempty"`
	Role    *Role    `json:"role,omitempty"`
	Quizzes []Quiz   `json:"quizzes,omitempty"`
}

// Clean 去掉格式不对的可选部分（大模型生成的内容用）
func (l *Lesson) Clean() {
	if m := l.Mission; m != nil && (m.Setup == "" || m.Ask == "" || m.Reveal == "" || len(m.Options) != 3 || m.Answer < 0 || m.Answer > 2) {
		l.Mission = nil
	}
	if r := l.Role; r != nil && (r.Name == "" || r.Does == "") {
		l.Role = nil
	}
	words := l.Words[:0]
	for _, w := range l.Words {
		if w.Term != "" && w.Def != "" {
			words = append(words, w)
		}
	}
	l.Words = words
	qs := l.Quizzes[:0]
	for _, q := range l.Quizzes {
		if q.Q != "" && len(q.Options) == 3 && q.Answer >= 0 && q.Answer <= 2 {
			qs = append(qs, q)
		}
	}
	l.Quizzes = qs
}

type Data struct {
	Courses   []Course           `json:"courses"`
	Graphs    map[string][]Node  `json:"graphs"`
	TrainPass int                `json:"train_pass"`
	Lessons   map[string]*Lesson `json:"lessons"`
}

var (
	once sync.Once
	data *Data
)

// Get 读一次 academy.json，之后一直用内存里的
func Get() *Data {
	once.Do(func() {
		raw, err := manifest.Data.ReadFile("data/academy.json")
		if err != nil {
			panic("缺少 manifest/data/academy.json：先在 frontadmin 里运行 node scripts/export_seed.mjs")
		}
		data = &Data{}
		if err := json.Unmarshal(raw, data); err != nil {
			panic("academy.json 格式不对：" + err.Error())
		}
	})
	return data
}

// NodeOf 某门课的某颗星
func NodeOf(course, id string) *Node {
	for i := range Get().Graphs[course] {
		if n := &Get().Graphs[course][i]; n.Id == id {
			return n
		}
	}
	return nil
}

// State 点亮了的 lit、可以探索的 open（前置都点亮了）、还暗着的 locked
func State(n *Node, lit map[string]bool) string {
	if lit[n.Id] {
		return "lit"
	}
	for _, x := range n.Needs {
		if !lit[x] {
			return "locked"
		}
	}
	return "open"
}

// NeedNames 还没点亮的前置星的名字
func NeedNames(course string, n *Node, lit map[string]bool) []string {
	var out []string
	for _, id := range n.Needs {
		if !lit[id] {
			if x := NodeOf(course, id); x != nil {
				out = append(out, x.Name)
			}
		}
	}
	return out
}

// LabNodes 工坊挑战属于哪些知识星（按标题开头对应）
func LabNodes(title string) (out []struct {
	Course string
	Node   *Node
}) {
	for course, nodes := range Get().Graphs {
		for i := range nodes {
			for _, c := range nodes[i].Challenges {
				if c.Type == "lab" && len(title) >= len(c.Title) && title[:len(c.Title)] == c.Title {
					out = append(out, struct {
						Course string
						Node   *Node
					}{course, &nodes[i]})
				}
			}
		}
	}
	return
}
