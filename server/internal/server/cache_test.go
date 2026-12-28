package server

import (
	"context"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func primeCache[T any](c *ttlCache[T], v T) {
	c.mu.Lock()
	c.val = v
	c.ok = true
	c.expires = time.Now().Add(time.Minute)
	c.mu.Unlock()
}

func TestTTLCacheHitAndExpiry(t *testing.T) {
	var c ttlCache[int]
	var calls atomic.Int32
	fetch := func(context.Context) (int, bool) {
		return int(calls.Add(1)), true
	}
	for i := 0; i < 3; i++ {
		v, ok := c.get(context.Background(), time.Minute, fetch)
		if !ok || v != 1 {
			t.Fatalf("cached get = %d, %v; want 1, true", v, ok)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("fetch calls = %d, want 1", calls.Load())
	}
	var exp ttlCache[int]
	var expCalls atomic.Int32
	expFetch := func(context.Context) (int, bool) {
		return int(expCalls.Add(1)), true
	}
	v, ok := exp.get(context.Background(), 10*time.Millisecond, expFetch)
	if !ok || v != 1 {
		t.Fatalf("initial get = %d, %v; want 1, true", v, ok)
	}
	time.Sleep(30 * time.Millisecond)
	v, ok = exp.get(context.Background(), 10*time.Millisecond, expFetch)
	if !ok || v != 2 {
		t.Fatalf("get after expiry = %d, %v; want 2, true", v, ok)
	}
}

func TestTTLCacheCoalescesConcurrentRefreshes(t *testing.T) {
	var c ttlCache[string]
	var calls atomic.Int32
	started := make(chan struct{})
	release := make(chan struct{})
	fetch := func(context.Context) (string, bool) {
		calls.Add(1)
		close(started)
		<-release
		return "snapshot", true
	}
	const n = 16
	results := make(chan string, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			v, ok := c.get(context.Background(), time.Minute, fetch)
			if !ok {
				v = "miss"
			}
			results <- v
		}()
	}
	<-started
	time.Sleep(20 * time.Millisecond)
	close(release)
	wg.Wait()
	close(results)
	for v := range results {
		if v != "snapshot" {
			t.Fatalf("result = %q, want snapshot", v)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("fetch calls = %d, want 1", calls.Load())
	}
}

func TestTTLCacheFailureNotCached(t *testing.T) {
	var c ttlCache[string]
	var calls atomic.Int32
	if v, ok := c.get(context.Background(), time.Minute, func(context.Context) (string, bool) {
		calls.Add(1)
		return "", false
	}); ok || v != "" {
		t.Fatalf("failed fetch = %q, %v; want zero, false", v, ok)
	}
	v, ok := c.get(context.Background(), time.Minute, func(context.Context) (string, bool) {
		calls.Add(1)
		return "recovered", true
	})
	if !ok || v != "recovered" {
		t.Fatalf("recovered get = %q, %v; want recovered, true", v, ok)
	}
	if calls.Load() != 2 {
		t.Fatalf("fetch calls = %d, want 2", calls.Load())
	}
}

func TestTTLCacheInvalidate(t *testing.T) {
	var c ttlCache[string]
	var calls atomic.Int32
	fetch := func(context.Context) (string, bool) {
		return fmt.Sprintf("v%d", calls.Add(1)), true
	}
	if v, _ := c.get(context.Background(), time.Minute, fetch); v != "v1" {
		t.Fatalf("first get = %q, want v1", v)
	}
	if v, _ := c.get(context.Background(), time.Minute, fetch); v != "v1" {
		t.Fatalf("cached get = %q, want v1", v)
	}
	c.invalidate()
	if v, _ := c.get(context.Background(), time.Minute, fetch); v != "v2" {
		t.Fatalf("get after invalidate = %q, want v2", v)
	}
}

func TestTTLCacheInvalidateDiscardsInFlightLoad(t *testing.T) {
	var c ttlCache[string]
	started := make(chan struct{})
	release := make(chan struct{})
	done := make(chan struct{})
	go func() {
		defer close(done)
		c.get(context.Background(), time.Minute, func(context.Context) (string, bool) {
			close(started)
			<-release
			return "old", true
		})
	}()
	<-started
	c.invalidate()
	close(release)
	<-done

	v, ok := c.get(context.Background(), time.Minute, func(context.Context) (string, bool) {
		return "fresh", true
	})
	if !ok || v != "fresh" {
		t.Fatalf("get after in-flight invalidate = %q, %v; want fresh, true", v, ok)
	}
}

func TestTTLCacheInvalidateDuringInFlightReturnsFresh(t *testing.T) {
	var c ttlCache[string]
	var calls atomic.Int32
	started := make(chan struct{})
	release := make(chan struct{})
	fetch := func(context.Context) (string, bool) {
		if calls.Add(1) == 1 {
			close(started)
			<-release
			return "stale", true
		}
		return "fresh", true
	}
	type result struct {
		v  string
		ok bool
	}
	first := make(chan result, 1)
	go func() {
		v, ok := c.get(context.Background(), time.Minute, fetch)
		first <- result{v, ok}
	}()
	<-started
	// A second caller joins the in-flight load, then the cache is invalidated
	// before that load finishes. Both callers must observe the fresh value.
	waiter := make(chan result, 1)
	go func() {
		v, ok := c.get(context.Background(), time.Minute, fetch)
		waiter <- result{v, ok}
	}()
	// Give the waiter a moment to attach to the in-flight load.
	time.Sleep(30 * time.Millisecond)
	c.invalidate()
	close(release)
	// The fetcher that started before invalidation must not return its stale
	// snapshot; it reports a miss so callers fall back instead of seeing old data.
	if r := <-first; r.ok || r.v != "" {
		t.Fatalf("stale fetcher result = %q, %v; want zero, false", r.v, r.ok)
	}
	// The waiter attached to the invalidated load retries and gets fresh data.
	if r := <-waiter; !r.ok || r.v != "fresh" {
		t.Fatalf("waiter result = %q, %v; want fresh, true", r.v, r.ok)
	}
	if calls.Load() != 2 {
		t.Fatalf("fetch calls = %d, want 2 (one stale + one fresh)", calls.Load())
	}
}

func TestTTLCacheWaiterContextCancel(t *testing.T) {
	var c ttlCache[string]
	started := make(chan struct{})
	release := make(chan struct{})
	done := make(chan struct{})
	go func() {
		defer close(done)
		c.get(context.Background(), time.Minute, func(context.Context) (string, bool) {
			close(started)
			<-release
			return "slow", true
		})
	}()
	<-started
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if v, ok := c.get(ctx, time.Minute, func(context.Context) (string, bool) {
		t.Fatal("waiter must not start a second fetch")
		return "", false
	}); ok || v != "" {
		t.Fatalf("canceled waiter = %q, %v; want zero, false", v, ok)
	}
	close(release)
	<-done
}

func TestKeyedCacheSeparatesKeys(t *testing.T) {
	var c keyedCache[string]
	var calls atomic.Int32
	a, ok := c.get(context.Background(), "game:mg_breakfast", time.Minute, func(context.Context) (string, bool) {
		calls.Add(1)
		return "breakfast", true
	})
	if !ok || a != "breakfast" {
		t.Fatalf("key a = %q, %v", a, ok)
	}
	b, ok := c.get(context.Background(), "game:mg_fishing", time.Minute, func(context.Context) (string, bool) {
		calls.Add(1)
		return "fishing", true
	})
	if !ok || b != "fishing" {
		t.Fatalf("key b = %q, %v", b, ok)
	}
	a2, _ := c.get(context.Background(), "game:mg_breakfast", time.Minute, func(context.Context) (string, bool) {
		calls.Add(1)
		return "unexpected", true
	})
	if a2 != "breakfast" || calls.Load() != 2 {
		t.Fatalf("key a2 = %q, calls = %d; want breakfast, 2", a2, calls.Load())
	}
}

func TestFlagsFallbackWithoutDB(t *testing.T) {
	s := testServer(t) // nil DB
	ctx := context.Background()
	flags := s.allFlags(ctx)
	wantDefaults := defaultFlags()
	if len(flags) != len(wantDefaults) {
		t.Fatalf("allFlags len = %d, want %d", len(flags), len(wantDefaults))
	}
	for k, want := range wantDefaults {
		if got, ok := flags[k]; !ok || got != want {
			t.Errorf("allFlags[%q] = %v (present=%v), want %v", k, got, ok, want)
		}
	}
	if s.flagBool(ctx, "maintenance_mode") {
		t.Error("flagBool(maintenance_mode) with nil DB = true, want false")
	}
	if !s.chatEnabled(ctx) {
		t.Error("chatEnabled with nil DB = false, want true")
	}
	if got := s.economyMultiplier(ctx); got != 1 {
		t.Errorf("economyMultiplier with nil DB = %v, want 1", got)
	}
}

func TestFlagsCacheMergesAndInvalidates(t *testing.T) {
	s := testServer(t)
	ctx := context.Background()
	primeCache(&s.flagsCache, map[string]bool{
		"maintenance_mode": true,
		"chat_enabled":     false,
		"extra_flag":       true,
	})

	flags := s.allFlags(ctx)
	if !flags["maintenance_mode"] || flags["chat_enabled"] || !flags["extra_flag"] {
		t.Fatalf("allFlags from cache = %v", flags)
	}
	if _, ok := flags["presence_enabled"]; !ok {
		t.Error("default flag presence_enabled missing from allFlags")
	}
	if !s.flagBool(ctx, "maintenance_mode") || s.flagBool(ctx, "chat_enabled") {
		t.Error("flagBool did not read cached flags")
	}
	if s.chatEnabled(ctx) {
		t.Error("chatEnabled = true, want false from cached flags")
	}
	// Mutating the returned map must not corrupt the cached snapshot.
	flags["maintenance_mode"] = false
	if !s.flagBool(ctx, "maintenance_mode") {
		t.Error("cached flags were mutated through allFlags result")
	}
	// A second allFlags call returns a fresh map.
	again := s.allFlags(ctx)
	if !again["maintenance_mode"] {
		t.Error("second allFlags lost maintenance_mode")
	}
	if &again == &flags {
		t.Error("allFlags returned the same map header")
	}

	s.invalidateFlags()
	if s.flagBool(ctx, "maintenance_mode") {
		t.Error("flagBool after invalidate with nil DB = true, want false")
	}
	if !s.chatEnabled(ctx) {
		t.Error("chatEnabled after invalidate with nil DB = false, want true")
	}
	fallback := s.allFlags(ctx)
	if fallback["maintenance_mode"] || !fallback["chat_enabled"] {
		t.Errorf("allFlags fallback after invalidate = %v", fallback)
	}
}

func TestEconomyMultiplierCacheInvalidates(t *testing.T) {
	s := testServer(t)
	ctx := context.Background()
	primeCache(&s.economyCache, 2.5)
	if got := s.economyMultiplier(ctx); got != 2.5 {
		t.Fatalf("economyMultiplier cached = %v, want 2.5", got)
	}
	s.invalidateEconomyMultiplier()
	if got := s.economyMultiplier(ctx); got != 1 {
		t.Fatalf("economyMultiplier after invalidate = %v, want 1", got)
	}
}

func TestLeaderboardNilDBSafety(t *testing.T) {
	s := testServer(t)
	ctx := context.Background()
	schools := map[string]schoolInfo{"u1": {name: "一中"}}
	entries, me := s.bridgeBoard(ctx, "rid", []string{"s1", "s2"}, schools)
	if entries == nil || len(entries) != 0 {
		t.Fatalf("nil DB bridge entries = %v, want empty non-nil", entries)
	}
	if me["rank"] != 0 || me["value"] != 0 {
		t.Fatalf("nil DB bridge me = %v, want rank 0 value 0", me)
	}
	entries, me = s.breakfastBoard(ctx, "rid", "mg_breakfast", schools)
	if entries == nil || len(entries) != 0 || me["rank"] != 0 || me["value"] != 0 {
		t.Fatalf("nil DB breakfast = %v %v", entries, me)
	}
	entries, me = s.fishingWeeklyBoardCached(ctx, "rid", schools)
	if entries == nil || len(entries) != 0 || me["rank"] != 0 || me["value"] != 0 {
		t.Fatalf("nil DB weekly = %v %v", entries, me)
	}
	entries, me = s.alumniBoard(ctx, "rid", schools)
	if entries == nil || len(entries) != 0 {
		t.Fatalf("nil DB alumni entries = %v, want empty non-nil", entries)
	}
	if me["rank"] != 0 || me["value"] != 0 || me["uniform_id"] != "" || me["school_name"] != "" {
		t.Fatalf("nil DB alumni me = %v", me)
	}
}

func TestLeaderboardSnapshotTop50AndMe(t *testing.T) {
	schools := map[string]schoolInfo{"u1": {name: "一中"}}
	rows := make([]leaderboardRow, 0, 60)
	byAccount := map[string]leaderboardRow{}
	for i := 0; i < 60; i++ {
		uid := "u1"
		row := leaderboardRow{
			accountID:  fmt.Sprintf("acct-%02d", i),
			pos:        i + 1, // preserve SQL rank() values, including ties
			nickname:   fmt.Sprintf("nick-%02d", i),
			titleID:    "t1",
			uniformID:  &uid,
			residentNo: fmt.Sprintf("no-%02d", i),
			value:      60 - i,
		}
		rows = append(rows, row)
		byAccount[row.accountID] = row
	}
	// Simulate a tie at rank 3 for the 3rd and 4th rows.
	rows[3].pos = rows[2].pos
	byAccount[rows[3].accountID] = rows[3]
	board := &rankedBoard{rows: rows, byAccount: byAccount}

	entries := boardEntries(board, true, schools)
	if len(entries) != leaderboardLimit {
		t.Fatalf("entries len = %d, want %d", len(entries), leaderboardLimit)
	}
	if entries[0]["rank"] != 1 || entries[2]["rank"] != 3 || entries[3]["rank"] != 3 {
		t.Errorf("rank semantics changed: %v %v %v", entries[0]["rank"], entries[2]["rank"], entries[3]["rank"])
	}
	if entries[0]["nickname"] != "nick-00" || entries[49]["nickname"] != "nick-49" {
		t.Errorf("entry ordering changed: first=%v last=%v", entries[0]["nickname"], entries[49]["nickname"])
	}
	if entries[0]["school_name"] != "一中" {
		t.Errorf("school_name = %v, want 一中", entries[0]["school_name"])
	}
	// Returned slices/maps are fresh per request.
	entries[0]["nickname"] = "mutated"
	again := boardEntries(board, true, schools)
	if again[0]["nickname"] != "nick-00" {
		t.Error("cached snapshot was mutated through entries map")
	}
	// "me" works for a resident outside the top 50.
	me := boardMe(board, true, "acct-55")
	if me["rank"] != 56 || me["value"] != 5 {
		t.Errorf("me beyond top 50 = %v, want rank 56 value 5", me)
	}
	if me := boardMe(board, true, "acct-02"); me["rank"] != 3 || me["value"] != 58 {
		t.Errorf("me inside top 50 = %v, want rank 3 value 58", me)
	}
	if me := boardMe(board, true, "unknown"); me["rank"] != 0 || me["value"] != 0 {
		t.Errorf("me unknown = %v, want 0/0", me)
	}
	if me := boardMe(board, true, ""); len(me) != 2 || me["rank"] != 0 || me["value"] != 0 {
		t.Errorf("anonymous me = %v, want rank/value 0", me)
	}
	if entries := boardEntries(nil, false, schools); entries == nil || len(entries) != 0 {
		t.Errorf("failed board entries = %v, want empty non-nil", entries)
	}
	if me := boardMe(nil, false, "acct-00"); len(me) != 2 || me["rank"] != 0 || me["value"] != 0 {
		t.Errorf("failed board me = %v, want rank/value 0", me)
	}
}

func TestAlumniBoardFromSnapshot(t *testing.T) {
	s := testServer(t)
	schools := map[string]schoolInfo{
		"u1": {name: "一中", palette: []string{"#111"}},
		"u2": {name: "二中", palette: []string{"#222"}},
	}
	snap := &alumniSnapshot{
		entries: []alumniRow{
			{rank: 1, uniformID: "u2", value: 5},
			{rank: 2, uniformID: "u1", value: 2},
		},
		rankByUniform:  map[string]int{"u2": 1, "u1": 2},
		valueByUniform: map[string]int{"u2": 5, "u1": 2},
		residentUniform: map[string]*string{
			"r-u1": nil, // nil uniform handled below
			"r-u2": strPtr("u2"),
			"r-u3": strPtr("u-unknown"),
		},
	}
	entry := &ttlCache[*alumniSnapshot]{}
	primeCache(entry, snap)
	s.leaderboardCache.alumni.mu.Lock()
	s.leaderboardCache.alumni.entries = map[string]*ttlCache[*alumniSnapshot]{"alumni": entry}
	s.leaderboardCache.alumni.mu.Unlock()

	ctx := context.Background()
	entries, me := s.alumniBoard(ctx, "r-u2", schools)
	if len(entries) != 2 {
		t.Fatalf("alumni entries len = %d, want 2", len(entries))
	}
	if entries[0]["rank"] != 1 || entries[0]["uniform_id"] != "u2" || entries[0]["school_name"] != "二中" ||
		entries[0]["value"] != 5 {
		t.Errorf("alumni entry 0 = %v", entries[0])
	}
	palette, ok := entries[0]["palette"].([]string)
	if !ok || len(palette) != 1 || palette[0] != "#222" {
		t.Errorf("alumni palette = %v", entries[0]["palette"])
	}
	if me["rank"] != 1 || me["value"] != 5 || me["uniform_id"] != "u2" || me["school_name"] != "二中" {
		t.Errorf("alumni me r-u2 = %v", me)
	}

	// Fresh entries slice per request.
	entries[0]["school_name"] = "mutated"
	entries2, _ := s.alumniBoard(ctx, "r-u2", schools)
	if entries2[0]["school_name"] != "二中" {
		t.Error("alumni snapshot entries were mutated through response map")
	}

	// Resident with a uniform unknown to the school table gets its uniform text
	// but rank/value stay zero.
	_, me = s.alumniBoard(ctx, "r-u3", schools)
	if me["rank"] != 0 || me["value"] != 0 || me["uniform_id"] != "u-unknown" || me["school_name"] != "" {
		t.Errorf("alumni me r-u3 = %v", me)
	}

	// Resident with NULL uniform keeps the default me shape.
	_, me = s.alumniBoard(ctx, "r-u1", schools)
	if len(me) != 4 || me["rank"] != 0 || me["value"] != 0 || me["uniform_id"] != "" || me["school_name"] != "" {
		t.Errorf("alumni me r-u1 = %v", me)
	}

	// Anonymous caller keeps the default me shape.
	_, me = s.alumniBoard(ctx, "", schools)
	if len(me) != 4 || me["rank"] != 0 || me["value"] != 0 || me["uniform_id"] != "" || me["school_name"] != "" {
		t.Errorf("alumni me anonymous = %v", me)
	}
}

func strPtr(v string) *string { return &v }
