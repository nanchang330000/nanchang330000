package server

import (
	"encoding/json"
	"testing"
	"time"
)

func TestBroadcastPeersSkipsUnchangedAndHeartbeats(t *testing.T) {
	h := &Hub{
		rooms:    map[string]map[*presenceClient]struct{}{"line_core_0": {}},
		roomList: []string{"line_core_0"},
	}
	a := &presenceClient{rid: "a", room: "line_core_0", send: make(chan []byte, 8)}
	b := &presenceClient{rid: "b", room: "line_core_0", send: make(chan []byte, 8)}
	a.state = peerState{ID: "a", X: 0, Z: 0, Anim: "idle"}
	b.state = peerState{ID: "b", X: 10, Z: 0, Anim: "idle"}
	a.hasState, b.hasState = true, true
	a.hadPeers, b.hadPeers = true, true
	h.rooms["line_core_0"][a] = struct{}{}
	h.rooms["line_core_0"][b] = struct{}{}

	drain := func(c *presenceClient) []byte {
		select {
		case msg := <-c.send:
			return msg
		default:
			return nil
		}
	}

	h.broadcastPeers()
	if msg := drain(a); msg == nil {
		t.Fatal("first broadcast should deliver peers")
	}
	h.broadcastPeers()
	if msg := drain(a); msg != nil {
		t.Fatalf("unchanged broadcast within 1s should be skipped, got %s", msg)
	}

	// Heartbeat after 1 second resends the same peer list.
	a.lastPeersSent = time.Now().Add(-2 * time.Second)
	h.broadcastPeers()
	msg := drain(a)
	if msg == nil {
		t.Fatal("unchanged peer list should heartbeat after 1s")
	}
	var frame struct {
		T       string      `json:"t"`
		Players []peerState `json:"players"`
	}
	if err := json.Unmarshal(msg, &frame); err != nil || frame.T != "peers" || len(frame.Players) != 1 {
		t.Fatalf("unexpected heartbeat frame: %s", msg)
	}

	// State change must broadcast immediately, even within the heartbeat window.
	b.mu.Lock()
	b.state.X = 12
	b.mu.Unlock()
	h.broadcastPeers()
	if msg := drain(a); msg == nil {
		t.Fatal("moved peer should broadcast immediately")
	}
}
