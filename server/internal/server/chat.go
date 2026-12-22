package server

import (
	"context"
	"encoding/json"
	"math"
	"strings"
	"time"
	"unicode"
)

const (
	chatMaxRunes     = 80
	chatNearbyRadius = 150.0
	chatMinInterval  = 1500 * time.Millisecond
	chatMaxPerMinute = 10
)

type chatMessage struct {
	ID       string  `json:"id"`
	From     string  `json:"from"`
	Nickname string  `json:"nickname"`
	Uniform  *string `json:"uniform"`
	Scope    string  `json:"scope"`
	Body     string  `json:"body"`
	At       int64   `json:"at"`
}

type chatFrame struct {
	T       string      `json:"t"`
	Scope   string      `json:"scope"`
	Message chatMessage `json:"message"`
}

type chatErrorFrame struct {
	T       string `json:"t"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

// normalizeChatText trims the body and collapses any whitespace run (including
// newlines and tabs) into a single space.
func normalizeChatText(raw string) string {
	var b strings.Builder
	pendingSpace := false
	for _, r := range raw {
		if unicode.IsSpace(r) {
			if b.Len() > 0 {
				pendingSpace = true
			}
			continue
		}
		if pendingSpace {
			b.WriteByte(' ')
			pendingSpace = false
		}
		b.WriteRune(r)
	}
	return b.String()
}

func validateChatText(body string) (code, message string) {
	if body == "" {
		return "invalid_param", "消息不能为空"
	}
	if len([]rune(body)) > chatMaxRunes {
		return "invalid_param", "消息最多 80 字"
	}
	return "", ""
}

// normalizeChatBody validates a chat body against the package-level default
// blocklist. It returns the normalized body and an empty code on success, or
// the error code and message on failure.
func normalizeChatBody(raw string) (body, code, message string) {
	body = normalizeChatText(raw)
	if code, message = validateChatText(body); code != "" {
		return "", code, message
	}
	if hasSensitive(body) {
		return "", "sensitive", "消息包含敏感词"
	}
	return body, "", ""
}

// normalizeChatBody validates a chat body against the hot-reloadable server
// blocklist.
func (s *Server) normalizeChatBody(raw string) (body, code, message string) {
	body = normalizeChatText(raw)
	if code, message = validateChatText(body); code != "" {
		return "", code, message
	}
	if s.hasSensitive(body) {
		return "", "sensitive", "消息包含敏感词"
	}
	return body, "", ""
}

// chatRateLimiter enforces per-connection chat limits: one message per
// 1.5 seconds and ten messages per minute.
type chatRateLimiter struct {
	lastAt      time.Time
	windowAt    time.Time
	windowCount int
}

func (l *chatRateLimiter) allow(now time.Time) bool {
	if !l.lastAt.IsZero() && now.Sub(l.lastAt) < chatMinInterval {
		return false
	}
	if l.windowAt.IsZero() || now.Sub(l.windowAt) >= time.Minute {
		l.windowAt = now
		l.windowCount = 0
	}
	if l.windowCount >= chatMaxPerMinute {
		return false
	}
	l.lastAt = now
	l.windowCount++
	return true
}

// withinChatRange reports whether two state positions are within the nearby
// chat radius.
func withinChatRange(ax, az, bx, bz float64) bool {
	return math.Hypot(ax-bx, az-bz) <= chatNearbyRadius
}

func (h *Hub) sendChatError(c *presenceClient, code, message string) {
	raw, err := json.Marshal(chatErrorFrame{T: "chat_error", Code: code, Message: message})
	if err != nil {
		return
	}
	c.trySend(raw)
}

// handlePresenceChat validates a client chat frame and broadcasts the message.
// Frames from one connection are handled sequentially by the read loop, so the
// rate limiter needs no extra lock beyond the client mutex.
func (s *Server) handlePresenceChat(ctx context.Context, client *presenceClient, scope, rawBody string) {
	if !s.chatEnabled(ctx) {
		s.hub.sendChatError(client, "chat_disabled", "聊天功能已暂时关闭")
		return
	}
	if scope != "city" && scope != "nearby" {
		s.hub.sendChatError(client, "invalid_param", "频道参数无效")
		return
	}
	body, code, message := s.normalizeChatBody(rawBody)
	if code != "" {
		s.hub.sendChatError(client, code, message)
		return
	}
	// Mute check runs before the rate limiter so a rejected message never
	// consumes quota. Fail open on DB errors: a moderation lookup blip must
	// not silence chat for everyone.
	muted, err := s.isMuted(ctx, client.rid)
	if err != nil {
		s.logf("moderation", "isMuted check failed, allowing chat", "err", err)
	} else if muted {
		s.hub.sendChatError(client, "muted", "你已被禁言")
		return
	}
	client.mu.Lock()
	if scope == "nearby" && !client.hasState {
		client.mu.Unlock()
		s.hub.sendChatError(client, "not_ready", "位置尚未同步，请稍后再试")
		return
	}
	if !client.chatRate.allow(time.Now()) {
		client.mu.Unlock()
		s.hub.sendChatError(client, "rate_limited", "发送太快了，稍等一下")
		return
	}
	client.mu.Unlock()

	msg := chatMessage{
		ID:       newID(),
		From:     client.rid,
		Nickname: client.nickname,
		Uniform:  client.uniform,
		Scope:    scope,
		Body:     body,
		At:       time.Now().UnixMilli(),
	}
	s.hub.BroadcastChat(client, msg)
}

// deliverLocalCityChat appends a city chat message received from another node
// to chatRecent and sends it to every connected local client without republishing.
func (h *Hub) deliverLocalCityChat(msg chatMessage) {
	raw, err := json.Marshal(chatFrame{T: "chat", Scope: msg.Scope, Message: msg})
	if err != nil {
		return
	}
	h.mu.Lock()
	h.chatRecent = append(h.chatRecent, msg)
	if len(h.chatRecent) > chatRecentMax {
		h.chatRecent = append([]chatMessage(nil), h.chatRecent[len(h.chatRecent)-chatRecentMax:]...)
	}
	targets := make([]*presenceClient, 0, 64)
	for _, room := range h.rooms {
		for c := range room {
			targets = append(targets, c)
		}
	}
	h.mu.Unlock()
	for _, c := range targets {
		c.trySend(raw)
	}
}

// BroadcastChat delivers a chat frame to its recipients. City messages go to
// every connected client in every room (and are published to sibling nodes over
// Redis pub/sub); nearby messages go to clients of the sender's room that
// reported a state within 150 m, plus the sender's echo.
func (h *Hub) BroadcastChat(sender *presenceClient, msg chatMessage) {
	raw, err := json.Marshal(chatFrame{T: "chat", Scope: msg.Scope, Message: msg})
	if err != nil {
		return
	}
	h.mu.Lock()
	h.chatRecent = append(h.chatRecent, msg)
	if len(h.chatRecent) > chatRecentMax {
		h.chatRecent = append([]chatMessage(nil), h.chatRecent[len(h.chatRecent)-chatRecentMax:]...)
	}
	targets := make([]*presenceClient, 0, 64)
	if msg.Scope == "city" {
		for _, room := range h.rooms {
			for c := range room {
				targets = append(targets, c)
			}
		}
	} else {
		for c := range h.rooms[sender.room] {
			targets = append(targets, c)
		}
	}
	h.mu.Unlock()

	if msg.Scope == "city" {
		for _, c := range targets {
			c.trySend(raw)
		}
		h.publishBus(hubBusEnvelope{Kind: "chat", Chat: &msg})
		return
	}
	sender.mu.Lock()
	sx, sz := sender.state.X, sender.state.Z
	sender.mu.Unlock()
	for _, c := range targets {
		if c == sender {
			c.trySend(raw)
			continue
		}
		c.mu.Lock()
		inRange := c.hasState && withinChatRange(sx, sz, c.state.X, c.state.Z)
		c.mu.Unlock()
		if inRange {
			c.trySend(raw)
		}
	}
}

// RecentChat returns up to limit recently broadcast chat messages, newest first.
func (h *Hub) RecentChat(limit int) []chatMessage {
	if limit <= 0 {
		return []chatMessage{}
	}
	if limit > chatRecentMax {
		limit = chatRecentMax
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	n := len(h.chatRecent)
	if n > limit {
		n = limit
	}
	out := make([]chatMessage, 0, n)
	for i := len(h.chatRecent) - 1; i >= 0 && len(out) < n; i-- {
		out = append(out, h.chatRecent[i])
	}
	return out
}
