package server

import (
	"sync"
	"testing"
)

func TestHubReserveRoomHonorsCapacityConcurrently(t *testing.T) {
	h := &Hub{
		rooms: map[string]map[*presenceClient]struct{}{
			"l0": {},
			"l1": {},
		},
		roomList: []string{"l0", "l1"},
		capacity: 1,
	}
	const n = 12
	var wg sync.WaitGroup
	start := make(chan struct{})
	results := make(chan bool, n)
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_, ok := h.reserveRoom(&presenceClient{}, "")
			results <- ok
		}()
	}
	close(start)
	wg.Wait()
	close(results)
	admitted := 0
	for ok := range results {
		if ok {
			admitted++
		}
	}
	if admitted != 2 {
		t.Fatalf("admitted = %d, want 2 (2 rooms x capacity 1)", admitted)
	}
	if len(h.rooms["l0"]) != 1 || len(h.rooms["l1"]) != 1 {
		t.Fatalf("room sizes = %d/%d, want 1/1", len(h.rooms["l0"]), len(h.rooms["l1"]))
	}
}

func TestHubReserveRoomPrefersFriendLineThenFallsBack(t *testing.T) {
	h := &Hub{
		rooms: map[string]map[*presenceClient]struct{}{
			"l0": {},
			"l1": {},
		},
		roomList: []string{"l0", "l1"},
		capacity: 1,
	}
	first, ok := h.reserveRoom(&presenceClient{}, "l1")
	if !ok || first != "l1" {
		t.Fatalf("preferred reserve = %q, %v; want l1, true", first, ok)
	}
	// l1 is now full even though l0 is empty: preferred line falls back to l0.
	second, ok := h.reserveRoom(&presenceClient{}, "l1")
	if !ok || second != "l0" {
		t.Fatalf("fallback reserve = %q, %v; want l0, true", second, ok)
	}
	if _, ok := h.reserveRoom(&presenceClient{}, "l0"); ok {
		t.Fatal("expected room_full once every line is at capacity")
	}
}
