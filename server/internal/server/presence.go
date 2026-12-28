package server

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/gin-gonic/gin"
)

const (
	presenceAOI      = 100.0
	presenceMaxPeers = 50 // peers rendered per client within AOI
)

// roomNames lists presence lines in fill order. Clients are auto-assigned to
// the first line with free capacity; overflow spills into the next line.
func roomNames(maxRooms int) []string {
	names := make([]string, 0, maxRooms)
	for i := 0; i < maxRooms; i++ {
		names = append(names, "line_core_"+strconv.Itoa(i))
	}
	return names
}

// assignRoom picks the first room under capacity; ok=false means all lines full.
func assignRoom(counts map[string]int, names []string, capacity int) (string, bool) {
	for _, name := range names {
		if counts[name] < capacity {
			return name, true
		}
	}
	return "", false
}

// assignRoomPreferred tries to place the resident on their friend's line when
// it is known and has spare capacity, otherwise falls back to assignRoom.
func assignRoomPreferred(counts map[string]int, names []string, capacity int, preferred string) (string, bool) {
	if preferred != "" {
		for _, name := range names {
			if name == preferred && counts[name] < capacity {
				return name, true
			}
		}
	}
	return assignRoom(counts, names, capacity)
}

// reserveRoom atomically counts room sizes, picks a room and inserts the client
// under h.mu, so concurrent handshakes cannot both claim the last free slot.
func (h *Hub) reserveRoom(client *presenceClient, preferred string) (string, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	counts := make(map[string]int, len(h.roomList))
	for _, name := range h.roomList {
		counts[name] = len(h.rooms[name])
	}
	roomName, ok := assignRoomPreferred(counts, h.roomList, h.capacity, preferred)
	if !ok {
		return "", false
	}
	client.room = roomName
	h.rooms[roomName][client] = struct{}{}
	return roomName, true
}

type peerState struct {
	ID          string            `json:"id"`
	Nickname    string            `json:"nickname"`
	Uniform     *string           `json:"uniform"`
	Vehicle     *string           `json:"vehicle"`
	Appearance  map[string]string `json:"appearance,omitempty"`
	Accessories []string          `json:"accessories"`
	X           float64           `json:"x"`
	Y           float64           `json:"y"`
	Z           float64           `json:"z"`
	Yaw         float64           `json:"yaw"`
	Anim        string            `json:"anim"`
}

var peerAppearanceKeys = map[string]struct{}{
	"skin": {}, "hairStyle": {}, "hairColor": {}, "hairHighlight": {}, "hairSheen": {},
	"browColor": {}, "eyeColor": {}, "eyeColorR": {}, "blush": {}, "lip": {}, "faceMark": {},
	"expression": {}, "pants": {}, "shirtColor": {}, "vestColor": {}, "tieColor": {},
	"sockColor": {}, "shoeColor": {}, "packColor": {}, "idlePose": {},
	"headShape": {}, "gender": {}, "height": {},
	"hatColor": {}, "beretColor": {}, "glassesColor": {}, "headphonesColor": {},
	"scarfColor": {}, "toteColor": {}, "hairclipColor": {}, "maskColor": {},
}

var peerColorKeys = map[string]struct{}{
	"hairColor": {}, "hairHighlight": {}, "browColor": {}, "eyeColor": {}, "eyeColorR": {},
	"pants": {}, "shirtColor": {}, "vestColor": {}, "tieColor": {},
	"sockColor": {}, "shoeColor": {}, "packColor": {},
	"hatColor": {}, "beretColor": {}, "glassesColor": {}, "headphonesColor": {},
	"scarfColor": {}, "toteColor": {}, "hairclipColor": {}, "maskColor": {},
}

var peerEnumValues = map[string]map[string]struct{}{
	"skin":       {"ivory": {}, "fair": {}, "peach": {}, "warm": {}, "wheat": {}, "bronze": {}},
	"hairStyle":  {"short": {}, "bun": {}, "ponytail": {}, "bob": {}},
	"hairSheen":  {"matte": {}, "natural": {}, "glossy": {}},
	"blush":      {"none": {}, "soft": {}, "peach": {}, "sunburn": {}},
	"lip":        {"natural": {}, "rose": {}, "coral": {}, "milktea": {}, "berry": {}},
	"faceMark":   {"none": {}, "tearMoleL": {}, "tearMoleR": {}, "freckles": {}},
	"expression": {"relaxed": {}, "happy": {}, "cool": {}, "angry": {}, "sorrow": {}, "wink": {}, "surprised": {}},
	"idlePose":   {"casual": {}, "cheerful": {}, "wave": {}, "cool": {}},
	"headShape":  {"standard": {}, "round": {}, "oval": {}, "square": {}},
	"gender":     {"neutral": {}, "boy": {}, "girl": {}},
	"height":     {"petite": {}, "short": {}, "standard": {}, "slender": {}, "tall": {}},
}

var peerAccessoryIDs = map[string]struct{}{
	"hat": {}, "glasses": {}, "roundGlasses": {}, "beret": {}, "hairclip": {},
	"pack": {}, "tote": {}, "mask": {}, "headphones": {}, "scarf": {},
}

var peerAccessoryMutexGroups = [][]string{
	{"hat", "beret", "headphones"},
	{"glasses", "roundGlasses"},
	{"mask", "scarf"},
	{"pack", "tote"},
}

func isValidCustomHexID(v string) bool {
	if len(v) != 7 || (v[0] != 'c' && v[0] != 'C') {
		return false
	}
	for i := 1; i < 7; i++ {
		r := v[i]
		if (r < '0' || r > '9') && (r < 'a' || r > 'f') && (r < 'A' || r > 'F') {
			return false
		}
	}
	return true
}

// sanitizePeerAppearance keeps only known appearance slots with valid enum ids or c<6hex> colors.
func sanitizePeerAppearance(in map[string]string) map[string]string {
	out := make(map[string]string, len(peerAppearanceKeys))
	for k, v := range in {
		if _, ok := peerAppearanceKeys[k]; !ok || len(v) == 0 || len(v) > 16 {
			continue
		}
		if _, isEnum := peerEnumValues[k]; isEnum {
			if _, ok := peerEnumValues[k][v]; ok {
				out[k] = v
			}
			continue
		}
		if _, isColor := peerColorKeys[k]; isColor && isValidCustomHexID(v) {
			out[k] = "c" + string([]byte{
				toLowerASCII(v[1]), toLowerASCII(v[2]), toLowerASCII(v[3]),
				toLowerASCII(v[4]), toLowerASCII(v[5]), toLowerASCII(v[6]),
			})
			continue
		}
		valid := true
		for _, r := range v {
			if (r < 'a' || r > 'z') && (r < 'A' || r > 'Z') && (r < '0' || r > '9') {
				valid = false
				break
			}
		}
		if valid {
			out[k] = v
		}
	}
	return out
}

func toLowerASCII(b byte) byte {
	if b >= 'A' && b <= 'Z' {
		return b + ('a' - 'A')
	}
	return b
}

// sanitizePeerAccessories keeps up to ten known accessory ids while enforcing mutex groups.
func sanitizePeerAccessories(in []string) []string {
	out := make([]string, 0, len(peerAccessoryIDs))
	seen := make(map[string]struct{}, len(in))
	for _, id := range in {
		if _, ok := peerAccessoryIDs[id]; !ok {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		conflict := false
		for _, grp := range peerAccessoryMutexGroups {
			inGrp := false
			for _, g := range grp {
				if g == id {
					inGrp = true
					break
				}
			}
			if !inGrp {
				continue
			}
			for _, g := range grp {
				if g != id {
					if _, exists := seen[g]; exists {
						conflict = true
						break
					}
				}
			}
		}
		if conflict {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
		if len(out) >= len(peerAccessoryIDs) {
			break
		}
	}
	return out
}

type presenceClient struct {
	rid      string
	room     string
	nickname string
	uniform  *string
	send     chan []byte
	closeFn  func(code websocket.StatusCode, reason string)
	mu       sync.Mutex
	state    peerState
	hasState bool
	hadPeers bool
	closed   bool
	lastMsg  time.Time
	msgCount int
	chatRate chatRateLimiter

	lastPeersHash uint64
	lastPeersSent time.Time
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
		presenceSendDropped.Inc()
	}
}

const presenceBusChannel = "presence:bus"

type hubEventPayload struct {
	Kind      string `json:"kind"`
	Phase     string `json:"phase"`
	DurationS int    `json:"duration_s"`
}

type hubBusEnvelope struct {
	Origin  string           `json:"origin"`
	Kind    string           `json:"kind"` // "chat" | "event" | "direct" | "words"
	Target  string           `json:"target,omitempty"`
	Chat    *chatMessage     `json:"chat,omitempty"`
	Event   *hubEventPayload `json:"event,omitempty"`
	Payload map[string]any   `json:"payload,omitempty"`
	Words   []string         `json:"words,omitempty"`
}

type Hub struct {
	s          *Server
	instanceID string
	mu         sync.Mutex
	rooms      map[string]map[*presenceClient]struct{}
	roomList   []string
	capacity   int
	chatRecent []chatMessage
}

func newHub(s *Server) *Hub {
	capacity := s.cfg.PresenceRoomCapacity
	if capacity <= 0 {
		capacity = 300
	}
	maxRooms := s.cfg.PresenceMaxRooms
	if maxRooms <= 0 {
		maxRooms = 8
	}
	names := roomNames(maxRooms)
	rooms := make(map[string]map[*presenceClient]struct{}, len(names))
	for _, n := range names {
		rooms[n] = map[*presenceClient]struct{}{}
		presenceRoomClients.WithLabelValues(n).Set(0)
	}
	h := &Hub{s: s, instanceID: newID(), rooms: rooms, roomList: names, capacity: capacity}
	go h.run()
	if s.rdb != nil {
		go h.subscribeKicks()
		go h.subscribeBus()
	}
	return h
}

func (h *Hub) subscribeBus() {
	ctx := context.Background()
	backoff := time.Second
	for {
		if h.s == nil || h.s.rdb == nil {
			return
		}
		pubsub := h.s.rdb.Subscribe(ctx, presenceBusChannel)
		ch := pubsub.Channel()
		for msg := range ch {
			backoff = time.Second
			var env hubBusEnvelope
			if json.Unmarshal([]byte(msg.Payload), &env) != nil || env.Origin == h.instanceID {
				continue
			}
			h.applyBusEnvelope(env)
		}
		_ = pubsub.Close()
		time.Sleep(backoff)
		if backoff < 10*time.Second {
			backoff *= 2
		}
	}
}

func (h *Hub) applyBusEnvelope(env hubBusEnvelope) {
	switch env.Kind {
	case "chat":
		if env.Chat != nil && env.Chat.Scope == "city" {
			h.deliverLocalCityChat(*env.Chat)
		}
	case "event":
		if env.Event != nil && env.Event.Kind != "" {
			h.deliverLocalEvent(env.Event.Kind, env.Event.Phase, env.Event.DurationS)
		}
	case "direct":
		if env.Target != "" && env.Payload != nil {
			h.deliverLocalDirect(env.Target, env.Payload)
		}
	case "words":
		if h.s != nil && env.Words != nil {
			h.s.setSensitiveWords(env.Words)
		}
	}
}

func (h *Hub) publishBus(env hubBusEnvelope) {
	if h.s == nil || h.s.rdb == nil {
		return
	}
	env.Origin = h.instanceID
	raw, err := json.Marshal(env)
	if err != nil {
		return
	}
	_ = h.s.rdb.Publish(context.Background(), presenceBusChannel, raw).Err()
}

func (h *Hub) roomOf(rid string) string {
	h.mu.Lock()
	defer h.mu.Unlock()
	for name, room := range h.rooms {
		for c := range room {
			if c.rid == rid {
				return name
			}
		}
	}
	return ""
}

func (h *Hub) subscribeKicks() {
	ctx := context.Background()
	backoff := time.Second
	for {
		if h.s == nil || h.s.rdb == nil {
			return
		}
		pubsub := h.s.rdb.Subscribe(ctx, "presence:kick")
		for msg := range pubsub.Channel() {
			backoff = time.Second
			h.KickResident(msg.Payload)
		}
		_ = pubsub.Close()
		time.Sleep(backoff)
		if backoff < 10*time.Second {
			backoff *= 2
		}
	}
}

// replaceResident closes any previous presence connection for the same resident,
// so a refreshed or second tab cannot linger as a ghost copy of the player.
func (h *Hub) replaceResident(rid string, except *presenceClient) {
	h.mu.Lock()
	var victims []*presenceClient
	for _, room := range h.rooms {
		for c := range room {
			if c.rid == rid && c != except {
				victims = append(victims, c)
				delete(room, c)
			}
		}
	}
	for name := range h.rooms {
		h.updateRoomGaugeLocked(name)
	}
	h.mu.Unlock()
	for _, c := range victims {
		c.mu.Lock()
		if !c.closed {
			c.closed = true
			close(c.send)
		}
		c.mu.Unlock()
		c.closeFn(websocket.StatusCode(4002), "replaced")
	}
}

func (h *Hub) KickResident(rid string) {
	h.mu.Lock()
	var victims []*presenceClient
	for _, room := range h.rooms {
		for c := range room {
			if c.rid == rid {
				victims = append(victims, c)
				delete(room, c)
			}
		}
	}
	for name := range h.rooms {
		h.updateRoomGaugeLocked(name)
	}
	h.mu.Unlock()
	for _, c := range victims {
		c.mu.Lock()
		if !c.closed {
			c.closed = true
			close(c.send)
		}
		c.mu.Unlock()
		c.closeFn(websocket.StatusCode(4003), "banned")
	}
}

func (h *Hub) OnlineSet() map[string]struct{} {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := make(map[string]struct{}, 64)
	for _, room := range h.rooms {
		for c := range room {
			out[c.rid] = struct{}{}
		}
	}
	return out
}

func (h *Hub) clientsOf(rid string) []*presenceClient {
	h.mu.Lock()
	defer h.mu.Unlock()
	var out []*presenceClient
	for _, room := range h.rooms {
		for c := range room {
			if c.rid == rid {
				out = append(out, c)
			}
		}
	}
	return out
}

func (h *Hub) deliverLocalDirect(rid string, payload map[string]any) {
	clients := h.clientsOf(rid)
	if len(clients) == 0 {
		return
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return
	}
	for _, c := range clients {
		c.trySend(raw)
	}
}

func (h *Hub) SendToResident(rid string, payload map[string]any) {
	h.deliverLocalDirect(rid, payload)
	h.publishBus(hubBusEnvelope{Kind: "direct", Target: rid, Payload: payload})
}

func (h *Hub) IsOnline(rid string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, room := range h.rooms {
		for c := range room {
			if c.rid == rid {
				return true
			}
		}
	}
	return false
}

func (h *Hub) PeekResident(rid string) (peerState, bool) {
	h.mu.Lock()
	var found *presenceClient
	for _, room := range h.rooms {
		for c := range room {
			if c.rid == rid {
				found = c
				break
			}
		}
		if found != nil {
			break
		}
	}
	h.mu.Unlock()
	if found == nil {
		return peerState{}, false
	}
	found.mu.Lock()
	defer found.mu.Unlock()
	if !found.hasState {
		return peerState{}, false
	}
	return found.state, true
}

func (h *Hub) deliverLocalEvent(kind, phase string, durationS int) {
	if kind == "" {
		return
	}
	payload, _ := json.Marshal(gin.H{"t": "event", "kind": kind, "phase": phase, "duration_s": durationS})
	h.mu.Lock()
	clients := make([]*presenceClient, 0, 64)
	for _, room := range h.rooms {
		for c := range room {
			clients = append(clients, c)
		}
	}
	h.mu.Unlock()
	for _, c := range clients {
		c.trySend(payload)
	}
}

func (h *Hub) BroadcastEvent(kind, phase string, durationS int) {
	if kind == "" {
		return
	}
	h.deliverLocalEvent(kind, phase, durationS)
	h.publishBus(hubBusEnvelope{
		Kind:  "event",
		Event: &hubEventPayload{Kind: kind, Phase: phase, DurationS: durationS},
	})
}

func (h *Hub) run() {
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for range ticker.C {
		start := time.Now()
		h.broadcastPeers()
		presenceBroadcastSeconds.Observe(time.Since(start).Seconds())
	}
}

func (h *Hub) broadcastPeers() {
	// snapshot per room, reading client state under the client lock
	h.mu.Lock()
	type roomSnap struct {
		name    string
		clients []*presenceClient
	}
	snaps := make([]roomSnap, 0, len(h.roomList))
	for _, name := range h.roomList {
		room := h.rooms[name]
		if len(room) == 0 {
			continue
		}
		list := make([]*presenceClient, 0, len(room))
		for c := range room {
			c.mu.Lock()
			has := c.hasState
			c.mu.Unlock()
			if has {
				list = append(list, c)
			}
		}
		if len(list) > 0 {
			snaps = append(snaps, roomSnap{name: name, clients: list})
		}
	}
	h.mu.Unlock()
	ts := time.Now().UnixMilli()
	type nearby struct {
		dist float64
		peer peerState
	}
	for _, snap := range snaps {
		// Spatial hash grid sized to presenceAOI turns O(N^2) room scans into O(N) cell lookups.
		type cellKey struct{ cx, cz int }
		type entry struct {
			client *presenceClient
			state  peerState
		}
		all := make([]entry, len(snap.clients))
		grid := make(map[cellKey][]int, len(snap.clients))
		for i, cl := range snap.clients {
			cl.mu.Lock()
			st := cl.state
			cl.mu.Unlock()
			all[i] = entry{client: cl, state: st}
			k := cellKey{int(math.Floor(st.X / presenceAOI)), int(math.Floor(st.Z / presenceAOI))}
			grid[k] = append(grid[k], i)
		}
		for i := range all {
			me := all[i].client
			mx, mz := all[i].state.X, all[i].state.Z
			mcx := int(math.Floor(mx / presenceAOI))
			mcz := int(math.Floor(mz / presenceAOI))
			list := make([]nearby, 0, 16)
			seen := make(map[string]struct{}, 16)
			for dx := -1; dx <= 1; dx++ {
				for dz := -1; dz <= 1; dz++ {
					for _, j := range grid[cellKey{mcx + dx, mcz + dz}] {
						if j == i {
							continue
						}
						other := all[j].client
						if other.rid == me.rid {
							continue
						}
						peer := all[j].state
						if _, dup := seen[peer.ID]; dup {
							continue
						}
						d := math.Hypot(peer.X-mx, peer.Z-mz)
						if d <= presenceAOI {
							seen[peer.ID] = struct{}{}
							list = append(list, nearby{dist: d, peer: peer})
						}
					}
				}
			}
			sort.Slice(list, func(i, j int) bool {
				if list[i].dist != list[j].dist {
					return list[i].dist < list[j].dist
				}
				return list[i].peer.ID < list[j].peer.ID
			})
			if len(list) > presenceMaxPeers {
				list = list[:presenceMaxPeers]
			}
			if len(list) == 0 {
				me.mu.Lock()
				had := me.hadPeers
				sent := !me.lastPeersSent.IsZero()
				me.hadPeers = false
				me.mu.Unlock()
				if !had && sent {
					continue
				}
			} else {
				me.mu.Lock()
				me.hadPeers = true
				me.mu.Unlock()
			}
			players := make([]peerState, 0, len(list))
			for _, n := range list {
				players = append(players, n.peer)
			}
			hash := hashPeerList(players)
			me.mu.Lock()
			skip := len(players) > 0 && me.lastPeersHash == hash && time.Since(me.lastPeersSent) < time.Second
			if !skip {
				me.lastPeersHash = hash
				me.lastPeersSent = time.Now()
			}
			me.mu.Unlock()
			if skip {
				continue
			}
			payload, _ := json.Marshal(gin.H{"t": "peers", "ts": ts, "players": players})
			me.trySend(payload)
		}
	}
}

// hashPeerList fingerprints the visible peer list so unchanged idle broadcasts can be skipped cheaply.
func hashPeerList(players []peerState) uint64 {
	h := uint64(1469598103934665603)
	const prime = uint64(1099511628211)
	addByte := func(b byte) {
		h ^= uint64(b)
		h *= prime
	}
	addStr := func(v string) {
		for i := 0; i < len(v); i++ {
			addByte(v[i])
		}
		addByte(0)
	}
	addU64 := func(v uint64) {
		for i := 0; i < 8; i++ {
			addByte(byte(v >> (8 * i)))
		}
	}
	addF64 := func(v float64) { addU64(math.Float64bits(v)) }
	for _, p := range players {
		addStr(p.ID)
		addStr(p.Nickname)
		addStr(p.Anim)
		addF64(p.X)
		addF64(p.Y)
		addF64(p.Z)
		addF64(p.Yaw)
		if p.Uniform != nil {
			addStr(*p.Uniform)
		} else {
			addByte(0)
		}
		if p.Vehicle != nil {
			addStr(*p.Vehicle)
		} else {
			addByte(0)
		}
		if len(p.Appearance) > 0 {
			keys := make([]string, 0, len(p.Appearance))
			for k := range p.Appearance {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			for _, k := range keys {
				addStr(k)
				addStr(p.Appearance[k])
			}
		}
		addByte(0xfd)
		for _, a := range p.Accessories {
			addStr(a)
		}
		addByte(0xfe)
	}
	return h
}

func (s *Server) handlePresence(c *gin.Context) {
	ctx := c.Request.Context()
	if s.flagBool(ctx, "maintenance_mode") {
		c.Header("Retry-After", "60")
		fail(c, http.StatusServiceUnavailable, "maintenance", "城市正在维护，请稍后刷新")
		return
	}
	rid := residentID(c)
	if rid == "" {
		fail(c, 401, "unauthorized", "请先登录")
		return
	}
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
	// Verify the WebSocket handshake Origin against Host (native clients without
	// Origin remain supported) and clear HTTP server deadlines after hijack.
	acceptOpts := &websocket.AcceptOptions{}
	for _, allowed := range s.cfg.AllowedOrigins {
		if u, err := url.Parse(allowed); err == nil && u.Host != "" {
			acceptOpts.OriginPatterns = append(acceptOpts.OriginPatterns, u.Host)
		}
	}
	conn, err := websocket.Accept(hijackNoTimeout{c.Writer}, c.Request, acceptOpts)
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

	preferredRoom := ""
	if followID := strings.TrimSpace(c.Query("follow")); followID != "" && followID != rid && s.areFriends(ctx, rid, followID) {
		preferredRoom = s.hub.roomOf(followID)
	}
	roomName, ok := s.hub.reserveRoom(client, preferredRoom)
	if !ok {
		presenceRoomFull.Inc()
		msg, _ := json.Marshal(gin.H{"t": "error", "code": "room_full"})
		_ = conn.Write(ctx, websocket.MessageText, msg)
		_ = conn.Close(websocket.StatusCode(4001), "room_full")
		return
	}
	s.hub.replaceResident(rid, client)
	s.hub.mu.Lock()
	peerCount := len(s.hub.rooms[roomName]) - 1
	s.hub.updateRoomGaugeLocked(roomName)
	s.hub.mu.Unlock()
	defer func() {
		s.hub.mu.Lock()
		delete(s.hub.rooms[roomName], client)
		s.hub.updateRoomGaugeLocked(roomName)
		s.hub.mu.Unlock()
		client.mu.Lock()
		if !client.closed {
			client.closed = true
			close(client.send)
		}
		client.mu.Unlock()
		_ = conn.Close(websocket.StatusNormalClosure, "")
	}()

	welcome, _ := json.Marshal(gin.H{"t": "welcome", "self_id": rid, "line": roomName, "tick_hz": 10, "peers": []peerState{}, "peer_count": peerCount})
	client.trySend(welcome)
	// Replay a very recent world-director command to clients that join right after it fired.
	var wKind, wMsg string
	var wDur int
	if err := s.db.QueryRow(ctx, `SELECT kind, message, duration_s FROM world_commands
		WHERE expires_at > now() AND created_at > now() - interval '20 seconds' ORDER BY created_at DESC LIMIT 1`).Scan(&wKind, &wMsg, &wDur); err == nil {
		if ev, marshalErr := json.Marshal(gin.H{"t": "event", "kind": wKind, "phase": wMsg, "duration_s": wDur}); marshalErr == nil {
			client.trySend(ev)
		}
	}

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
			T           string            `json:"t"`
			X           float64           `json:"x"`
			Y           float64           `json:"y"`
			Z           float64           `json:"z"`
			Yaw         float64           `json:"yaw"`
			Anim        string            `json:"anim"`
			Vehicle     *string           `json:"vehicle"`
			Uniform     *string           `json:"uniform"`
			Appearance  map[string]string `json:"appearance"`
			Accessories []string          `json:"accessories"`
			Scope       string            `json:"scope"`
			Body        string            `json:"body"`
		}
		if json.Unmarshal(data, &m) != nil {
			continue
		}
		if m.T == "chat" {
			s.handlePresenceChat(ctx, client, m.Scope, m.Body)
			continue
		}
		if m.T != "state" {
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
		if m.Appearance != nil {
			client.state.Appearance = sanitizePeerAppearance(m.Appearance)
		}
		if m.Accessories != nil {
			client.state.Accessories = sanitizePeerAccessories(m.Accessories)
		}
		client.hasState = true
		client.mu.Unlock()
	}
}

func (s *Server) publishKick(ctx context.Context, rid string) {
	_ = s.rdb.Publish(ctx, "presence:kick", rid).Err()
}

var _ = http.StatusOK
