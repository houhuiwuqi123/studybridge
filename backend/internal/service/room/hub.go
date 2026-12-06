// Package room 星辰学院的组队房间：WebSocket 实时转发（与前端 src/utils/collab.ts 的消息格式一致：hello / presence / bye / state / chat）
//   - 门槛是队伍号：知道号码、已登录的人就能进
//   - 服务端不理解挑战的状态，只把消息转给同房间的其他人；但会用登录账号的真实昵称 / 头像覆盖 from，防止冒充
//   - 聊天在服务端再过滤一遍（SafeChat）并存进 lab_room_message，家长在学习足迹里能看到
//   - 单机内存里维护房间；以后多实例部署时，把广播换成 Redis Pub/Sub 即可（接口不变）
//   - 组队广场：开队的人选了“公开到广场”，这支队伍（在哪颗星、谁开的、几个人）会出现在 Plaza() 里，别的孩子能看到并加入
package room

import (
	"context"
	"encoding/json"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gorilla/websocket"
)

const (
	writeWait    = 10 * time.Second
	pongWait     = 60 * time.Second
	pingPeriod   = 25 * time.Second
	maxMsgBytes  = 64 << 10
	roomIdleSecs = 6 * 3600 // 6 小时没人用：同一个号码算一支新队伍
)

// Member 进房间的人（来自登录会话，不信任客户端自报的名字）
type Member struct {
	ChildID int64  `json:"child_id"`
	Name    string `json:"name"`
	Avatar  string `json:"avatar"`
	// 只能看：孩子端的体验账号（没有家长）不能发言、不能改队伍在做的星
	WatchOnly bool `json:"-"`
}

type client struct {
	hub      *Hub
	room     *room
	conn     *websocket.Conn
	send     chan []byte
	who      Member
	lastChat time.Time
	// 客户端自己生成的随机 id（前端用它区分谁是谁）；掉线时用它替他说 bye
	peerID string
}

type room struct {
	code    string
	dbID    int64
	clients map[*client]bool
	// 组队广场用：在哪门课哪颗星（跟着队伍的 state 更新）、谁开的、开了多久、公不公开
	course, node string
	host         Member
	since        int64
	public       bool
}

// Meta 开队时带上的信息（只有第一个进房间的人说了算）
type Meta struct {
	Course, Node string
	Public       bool
}

// MaxMembers 广场上一支队伍满员的人数
const MaxMembers = 4

// PlazaRoom 广场上的一支队伍
type PlazaRoom struct {
	Code    string   `json:"code"`
	Course  string   `json:"course"`
	Node    string   `json:"node"`
	Host    Member   `json:"host"`
	Members []Member `json:"members"`
	Since   int64    `json:"since"`
	Full    bool     `json:"full"`
}

type Hub struct {
	mu    sync.Mutex
	rooms map[string]*room
}

var Default = &Hub{rooms: map[string]*room{}}

// Serve 接管一条已经升级好的 WebSocket 连接，直到断开
func (h *Hub) Serve(ctx context.Context, conn *websocket.Conn, code string, who Member, meta Meta) {
	code = strings.ToUpper(strings.TrimSpace(code))
	r, err := h.join(ctx, code, who, meta)
	if err != nil {
		g.Log().Error(ctx, "room join:", err)
		_ = conn.Close()
		return
	}
	c := &client{hub: h, room: r, conn: conn, send: make(chan []byte, 64), who: who}
	h.mu.Lock()
	r.clients[c] = true
	h.mu.Unlock()
	go c.writeLoop()
	c.readLoop(context.WithoutCancel(ctx))
}

func (h *Hub) join(ctx context.Context, code string, who Member, meta Meta) (*room, error) {
	h.mu.Lock()
	r := h.rooms[code]
	h.mu.Unlock()
	now := time.Now().Unix()
	if r == nil {
		// 找最近 6 小时内用过的同号房间，没有就新建
		id, err := g.Model("lab_room").Ctx(ctx).Where("code", code).WhereGTE("last_on", now-roomIdleSecs).OrderDesc("id").Value("id")
		if err != nil {
			return nil, err
		}
		dbID := id.Int64()
		if dbID == 0 {
			dbID, err = g.Model("lab_room").Ctx(ctx).Data(g.Map{"code": code, "created_on": now, "last_on": now}).InsertAndGetId()
			if err != nil {
				return nil, err
			}
		}
		h.mu.Lock()
		if h.rooms[code] == nil {
			h.rooms[code] = &room{code: code, dbID: dbID, clients: map[*client]bool{}, course: clip(meta.Course, 32), node: clip(meta.Node, 32), host: who, since: now, public: meta.Public}
		}
		r = h.rooms[code]
		h.mu.Unlock()
	}
	_, _ = g.Model("lab_room").Ctx(ctx).Where("id", r.dbID).Data(g.Map{"last_on": now}).Update()
	if who.ChildID > 0 {
		_, _ = g.Model("lab_room_member").Ctx(ctx).Data(g.Map{"room_id": r.dbID, "child_id": who.ChildID, "name": who.Name, "avatar": who.Avatar, "joined_on": now}).InsertIgnore()
	}
	return r, nil
}

func (h *Hub) leave(c *client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, ok := c.room.clients[c]; !ok {
		return
	}
	delete(c.room.clients, c)
	close(c.send)
	if len(c.room.clients) == 0 {
		delete(h.rooms, c.room.code)
	}
}

// broadcast 发给同房间除自己以外的人
func (h *Hub) broadcast(from *client, msg []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range from.room.clients {
		if c == from {
			continue
		}
		select {
		case c.send <- msg:
		default:
			// 对方太慢、缓冲满了：丢掉这条（下一次 state 会带上完整状态）
		}
	}
}

func (c *client) readLoop(ctx context.Context) {
	defer func() {
		// 掉线也替他说一声 bye，别人马上看到他离开
		if c.peerID != "" {
			if b, err := json.Marshal(g.Map{"type": "bye", "from": g.Map{"id": c.peerID, "name": c.who.Name, "avatar": c.who.Avatar}}); err == nil {
				c.hub.broadcast(c, b)
			}
		}
		c.hub.leave(c)
		_ = c.conn.Close()
	}()
	c.conn.SetReadLimit(maxMsgBytes)
	_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error { return c.conn.SetReadDeadline(time.Now().Add(pongWait)) })
	for {
		_, raw, err := c.conn.ReadMessage()
		if err != nil {
			return
		}
		var m map[string]any
		if json.Unmarshal(raw, &m) != nil {
			continue
		}
		typ, _ := m["type"].(string)
		switch typ {
		case "hello", "presence", "bye":
		case "state":
			if c.who.WatchOnly {
				continue
			}
			// 队伍换到了别的星：广场上跟着变
			if st, ok := m["state"].(map[string]any); ok {
				course, _ := st["course"].(string)
				node, _ := st["node"].(string)
				if course != "" && node != "" {
					c.hub.mu.Lock()
					c.room.course, c.room.node = clip(course, 32), clip(node, 32)
					c.hub.mu.Unlock()
				}
			}
		case "chat":
			if c.who.WatchOnly {
				continue
			}
			// 一秒最多一条，防刷屏
			if time.Since(c.lastChat) < time.Second {
				continue
			}
			c.lastChat = time.Now()
			text, _ := m["text"].(string)
			safe, flags := SafeChat(text)
			if safe == "" {
				continue
			}
			m["text"], m["flags"], m["at"] = safe, flags, time.Now().Unix()
			c.saveChat(ctx, safe, flags)
		default:
			continue
		}
		// 用登录账号的真实昵称、头像覆盖客户端自报的（保留它的随机 id，前端用它区分标签页）
		from, _ := m["from"].(map[string]any)
		if from == nil {
			continue
		}
		from["name"], from["avatar"] = c.who.Name, c.who.Avatar
		if id, _ := from["id"].(string); id != "" && len(id) <= 32 {
			c.peerID = id
		}
		out, err := json.Marshal(m)
		if err != nil {
			continue
		}
		c.hub.broadcast(c, out)
	}
}

func (c *client) saveChat(ctx context.Context, text string, flags []string) {
	fb, _ := json.Marshal(flags)
	now := time.Now().Unix()
	if _, err := g.Model("lab_room_message").Ctx(ctx).Data(g.Map{
		"room_id": c.room.dbID, "child_id": c.who.ChildID, "name": c.who.Name, "avatar": c.who.Avatar,
		"text": text, "flags": string(fb), "created_on": now,
	}).Insert(); err != nil {
		g.Log().Warning(ctx, "save chat:", err)
	}
	_, _ = g.Model("lab_room").Ctx(ctx).Where("id", c.room.dbID).Data(g.Map{"last_on": now}).Update()
}

func (c *client) writeLoop() {
	ticker := time.NewTicker(pingPeriod)
	defer func() {
		ticker.Stop()
		_ = c.conn.Close()
	}()
	for {
		select {
		case msg, ok := <-c.send:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if !ok {
				_ = c.conn.WriteMessage(websocket.CloseMessage, nil)
				return
			}
			if err := c.conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

// Stats 当前在线的房间数和人数（服务监控用）
func (h *Hub) Stats() (rooms, people int) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, r := range h.rooms {
		rooms++
		people += len(r.clients)
	}
	return
}

// Plaza 组队广场：现在有人在、开队时选了公开的队伍（新开的在前）
func (h *Hub) Plaza() []PlazaRoom {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := []PlazaRoom{}
	for _, r := range h.rooms {
		if !r.public || len(r.clients) == 0 || r.course == "" {
			continue
		}
		pr := PlazaRoom{Code: r.code, Course: r.course, Node: r.node, Host: r.host, Since: r.since, Members: []Member{}}
		seen := map[string]bool{}
		for c := range r.clients {
			// 同一个人开了两个标签页只算一次
			k := c.who.Name + "|" + c.who.Avatar
			if seen[k] {
				continue
			}
			seen[k] = true
			pr.Members = append(pr.Members, c.who)
		}
		pr.Full = len(pr.Members) >= MaxMembers
		out = append(out, pr)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Since > out[j].Since })
	return out
}

func clip(s string, n int) string {
	s = strings.TrimSpace(s)
	if len(s) > n {
		return s[:n]
	}
	return s
}
