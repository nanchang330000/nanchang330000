package server

import (
	"encoding/json"
	"testing"
)

func TestAssignRoomPreferred(t *testing.T) {
	names := []string{"line_core_0", "line_core_1", "line_core_2"}
	counts := map[string]int{"line_core_0": 10, "line_core_1": 299, "line_core_2": 0}
	// Friend on line_core_1 with spare capacity.
	if room, ok := assignRoomPreferred(counts, names, 300, "line_core_1"); !ok || room != "line_core_1" {
		t.Errorf("preferred room = %q (%v), want line_core_1 (true)", room, ok)
	}
	// Preferred line full falls back to first available line.
	counts["line_core_1"] = 300
	if room, ok := assignRoomPreferred(counts, names, 300, "line_core_1"); !ok || room != "line_core_0" {
		t.Errorf("full preferred room = %q (%v), want line_core_0 (true)", room, ok)
	}
	// Unknown preferred line falls back cleanly.
	if room, ok := assignRoomPreferred(counts, names, 300, "line_nope"); !ok || room != "line_core_0" {
		t.Errorf("unknown preferred room = %q (%v), want line_core_0 (true)", room, ok)
	}
}

func TestHubApplyBusEnvelope(t *testing.T) {
	s := &Server{}
	s.setSensitiveWords([]string{"oldword"})
	c1 := &presenceClient{rid: "r1", send: make(chan []byte, 8)}
	c2 := &presenceClient{rid: "r2", send: make(chan []byte, 8)}
	h := &Hub{
		s:          s,
		instanceID: "node-a",
		rooms: map[string]map[*presenceClient]struct{}{
			"line_core_0": {c1: {}},
			"line_core_1": {c2: {}},
		},
		roomList: []string{"line_core_0", "line_core_1"},
		capacity: 300,
	}

	// Remote city chat reaches every local room and records in chatRecent.
	h.applyBusEnvelope(hubBusEnvelope{
		Origin: "node-b",
		Kind:   "chat",
		Chat:   &chatMessage{ID: "m1", From: "rx", Nickname: "远端", Scope: "city", Body: "跨节点你好", At: 1},
	})
	for _, cc := range []*presenceClient{c1, c2} {
		select {
		case raw := <-cc.send:
			var f chatFrame
			if err := json.Unmarshal(raw, &f); err != nil || f.Message.Body != "跨节点你好" {
				t.Errorf("unexpected chat frame: %s (%v)", raw, err)
			}
		default:
			t.Errorf("expected client %s to receive remote city chat", cc.rid)
		}
	}
	if rec := h.RecentChat(5); len(rec) != 1 || rec[0].ID != "m1" {
		t.Errorf("RecentChat = %+v, want [m1]", rec)
	}

	// Direct message reaches only the target resident.
	h.applyBusEnvelope(hubBusEnvelope{
		Origin:  "node-b",
		Kind:    "direct",
		Target:  "r2",
		Payload: map[string]any{"t": "social", "kind": "dm", "text": "hi"},
	})
	select {
	case <-c2.send:
	default:
		t.Errorf("expected r2 to receive direct bus message")
	}
	select {
	case raw := <-c1.send:
		t.Errorf("r1 should not receive r2 direct message: %s", raw)
	default:
	}

	// Sensitive words reload updates server cache.
	h.applyBusEnvelope(hubBusEnvelope{Origin: "node-b", Kind: "words", Words: []string{"newword"}})
	if !s.hasSensitive("newword") || s.hasSensitive("oldword") {
		t.Errorf("words hot reload mismatch: %v", s.sensitiveWordList())
	}
}
