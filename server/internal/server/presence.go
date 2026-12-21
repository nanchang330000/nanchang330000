package server

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"sort"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/gin-gonic/gin"
)

const (
	presenceRoom     = "line_core"
	presenceCapacity = 50
	presenceAOI      = 100.0
)

type peerState struct {
	ID       string  `json:"id"`
	Nickname string  `json:"nickname"`
	Uniform  *string `json:"uniform"`
	Vehicle  *string `json:"vehicle"`
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Z        float64 `json:"z"`
	Yaw      float64 `json:"yaw"`
	Anim     string  `json:"anim"`
}

type presenceClient struct {
	rid      string
	nickname string
	uniform  *string
	send     chan []byte
	closeFn  func(code websocket.StatusCode, reason string)
	mu       sync.Mutex
	state    peerState
	hasState bool
	closed   bool
	lastMsg  time.Time
	msgCount int
}

// trySend enqueues a frame without blocking. Holding mu guarantees the
// channel cannot be closed underneath the send.
func (c *presenceClient) trySend(msg []byte) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed {
		return
	}
	select {
	case c.send <- msg:
	default:
	}
}

type Hub struct {
	s       *Server
	mu      sync.Mutex
	clients map[*presenceClient]struct{}
}

func newHub(s *Server) *Hub {
	h := &Hub{s: s, clients: map[*presenceClient]struct{}{}}
	go h.run()
	if s.rdb != nil {
		go h.subscribeKicks()
	}
	return h
}

func (h *Hub) subscribeKicks() {
	ctx := context.Background()
	pubsub := h.s.rdb.Subscribe(ctx, "presence:kick")
	defer pubsub.Close()
	for msg := range pubsub.Channel() {
		h.KickResident(msg.Payload)
	}
}

func (h *Hub) KickResident(rid string) {
	h.mu.Lock()
	var victims []*presenceClient
	for c := range h.clients {
		if c.rid == rid {
			victims = append(victims, c)
			delete(h.clients, c)
		}
	}
	h.mu.Unlock()
	for _, c := range victims {
		c.closeFn(websocket.StatusCode(4003), "banned")
	}
}

func (h *Hub) run() {
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for range ticker.C {
		h.broadcastPeers()
	}
}

func (h *Hub) broadcastPeers() {
	h.mu.Lock()
	all := make([]*presenceClient, 0, len(h.clients))
	for c := range h.clients {
		c.mu.Lock()
		has := c.hasState
		c.mu.Unlock()
		if has {
			all = append(all, c)
		}
	}
	h.mu.Unlock()
	if len(all) == 0 {
		return
	}
	ts := time.Now().UnixMilli()
	for _, me := range all {
		me.mu.Lock()
		mx, mz := me.state.X, me.state.Z
		me.mu.Unlock()
		type nearby struct {
			dist float64
			peer peerState
		}
		list := make([]nearby, 0, len(all))
		for _, other := range all {
			if other == me {
				continue
			}
			other.mu.Lock()
			peer := other.state
			other.mu.Unlock()
			d := math.Hypot(peer.X-mx, peer.Z-mz)
			if d <= presenceAOI {
				list = append(list, nearby{dist: d, peer: peer})
			}
		}
		sort.Slice(list, func(i, j int) bool { return list[i].dist < list[j].dist })
		if len(list) > presenceCapacity {
			list = list[:presenceCapacity]
		}
		players := make([]peerState, 0, len(list))
		for _, n := range list {
			players = append(players, n.peer)
		}
		payload, _ := json.Marshal(gin.H{"t": "peers", "ts": ts, "players": players})
		me.trySend(payload)
	}
}

func (s *Server) handlePresence(c *gin.Context) {
	rid := residentID(c)
	if rid == "" {
		fail(c, 401, "unauthorized", "请先登录")
		return
	}
	ctx := c.Request.Context()
	if !s.flagBool(ctx, "presence_enabled") {
		fail(c, 403, "forbidden", "同屏可见已关闭")
		return
	}
	var nickname string
	var uniform *string
	if err := s.db.QueryRow(ctx, `SELECT nickname, uniform_id FROM residents WHERE account_id = $1`, rid).Scan(&nickname, &uniform); err != nil {
		fail(c, 401, "unauthorized", "居民档案不存在")
		return
	}
	conn, err := websocket.Accept(c.Writer, c.Request, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return
	}
	conn.SetReadLimit(1 << 13)

	client := &presenceClient{
		rid: rid, nickname: nickname, uniform: uniform,
		send: make(chan []byte, 64),
	}
	client.closeFn = func(code websocket.StatusCode, reason string) {
		_ = conn.Close(code, reason)
	}
	client.state = peerState{ID: rid, Nickname: nickname, Uniform: uniform, Anim: "idle"}

	s.hub.mu.Lock()
	if len(s.hub.clients) >= presenceCapacity {
		s.hub.mu.Unlock()
		msg, _ := json.Marshal(gin.H{"t": "error", "code": "room_full"})
		_ = conn.Write(ctx, websocket.MessageText, msg)
		_ = conn.Close(websocket.StatusCode(4001), "room_full")
		return
	}
	s.hub.clients[client] = struct{}{}
	peerCount := len(s.hub.clients) - 1
	s.hub.mu.Unlock()
	defer func() {
		s.hub.mu.Lock()
		delete(s.hub.clients, client)
		s.hub.mu.Unlock()
		client.mu.Lock()
		if !client.closed {
			client.closed = true
			close(client.send)
		}
		client.mu.Unlock()
		_ = conn.Close(websocket.StatusNormalClosure, "")
	}()

	welcome, _ := json.Marshal(gin.H{"t": "welcome", "self_id": rid, "line": presenceRoom, "tick_hz": 10, "peers": []peerState{}, "peer_count": peerCount})
	client.trySend(welcome)

	// writer goroutine serializes all writes to the connection
	writeDone := make(chan struct{})
	go func() {
		defer close(writeDone)
		for msg := range client.send {
			wctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			err := conn.Write(wctx, websocket.MessageText, msg)
			cancel()
			if err != nil {
				return
			}
		}
	}()

	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		var m struct {
			T       string  `json:"t"`
			X       float64 `json:"x"`
			Y       float64 `json:"y"`
			Z       float64 `json:"z"`
			Yaw     float64 `json:"yaw"`
			Anim    string  `json:"anim"`
			Vehicle *string `json:"vehicle"`
			Uniform *string `json:"uniform"`
		}
		if json.Unmarshal(data, &m) != nil || m.T != "state" {
			continue
		}
		now := time.Now()
		client.mu.Lock()
		if now.Sub(client.lastMsg) > time.Second {
			client.lastMsg = now
			client.msgCount = 0
		}
		client.msgCount++
		if client.msgCount > 40 { // cap input at 40 Hz
			client.mu.Unlock()
			continue
		}
		if math.Abs(m.X) > 1e5 || math.Abs(m.Z) > 1e5 || math.IsNaN(m.X) || math.IsNaN(m.Z) {
			client.mu.Unlock()
			continue
		}
		anim := m.Anim
		if anim == "" {
			anim = "idle"
		}
		client.state.X, client.state.Y, client.state.Z, client.state.Yaw = m.X, m.Y, m.Z, m.Yaw
		client.state.Anim = anim
		client.state.Vehicle = m.Vehicle
		if m.Uniform != nil {
			client.state.Uniform = m.Uniform
		} else {
			client.state.Uniform = client.uniform
		}
		client.hasState = true
		client.mu.Unlock()
	}
}

func (s *Server) publishKick(ctx context.Context, rid string) {
	_ = s.rdb.Publish(ctx, "presence:kick", rid).Err()
}

var _ = http.StatusOK
