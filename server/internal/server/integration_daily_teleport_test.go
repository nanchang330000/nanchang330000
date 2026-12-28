//go:build integration

package server

import (
	"net/http"
	"strings"
	"testing"
)

func walletBalanceOf(t *testing.T, env *testEnv, c *http.Client) float64 {
	t.Helper()
	r := env.call(t, c, "GET", "/api/v1/me", nil, nil)
	mustStatus(t, "me wallet", r, 200)
	wallet, ok := r.body["wallet"].(map[string]any)
	if !ok {
		t.Fatalf("me wallet missing: %s", r.raw)
	}
	bal, ok := wallet["balance"].(float64)
	if !ok {
		t.Fatalf("me wallet balance missing: %s", r.raw)
	}
	return bal
}

func TestIntegrationDailyCheckinAndCommissions(t *testing.T) {
	env := newTestEnv(t)
	anon := env.newClient(t)
	r := env.call(t, anon, "GET", "/api/v1/daily", nil, nil)
	if r.status != 401 || r.body["code"] != "unauthorized" {
		t.Errorf("anonymous daily = %d %s, want 401 unauthorized", r.status, r.raw)
	}
	r = env.call(t, anon, "POST", "/api/v1/daily/checkin", nil, nil)
	if r.status != 401 || r.body["code"] != "unauthorized" {
		t.Errorf("anonymous daily checkin = %d %s, want 401 unauthorized", r.status, r.raw)
	}

	a := env.newClient(t)
	r = env.register(t, a, "daily_01", "每日测试", "10.5.0.1", nil)
	mustStatus(t, "register daily", r, 201)
	balance := walletBalanceOf(t, env, a)

	r = env.call(t, a, "GET", "/api/v1/daily", nil, nil)
	mustStatus(t, "daily initial", r, 200)
	day, _ := r.body["day"].(string)
	if len(day) != 10 || day[4] != '-' || day[7] != '-' {
		t.Errorf("daily day = %q, want YYYY-MM-DD", day)
	}
	ci, ok := r.body["checkin"].(map[string]any)
	if !ok {
		t.Fatalf("daily checkin missing: %s", r.raw)
	}
	if ci["checked_in"] != false || ci["streak"].(float64) != 0 || ci["next_reward"].(float64) != 10 || ci["total_days"].(float64) != 0 {
		t.Errorf("initial checkin unexpected: %s", r.raw)
	}
	comms, ok := r.body["commissions"].([]any)
	if !ok || len(comms) != 3 {
		t.Fatalf("daily commissions unexpected: %s", r.raw)
	}
	wantRewards := map[string]float64{"daily_minigame": 15, "daily_transit": 15, "daily_explore": 20}
	for _, raw := range comms {
		c, ok := raw.(map[string]any)
		if !ok {
			t.Fatalf("commission entry not an object: %v", raw)
		}
		id, _ := c["id"].(string)
		want, known := wantRewards[id]
		if !known || c["reward"].(float64) != want {
			t.Errorf("commission %q unexpected: %v", id, c)
		}
		if c["progress"].(float64) != 0 || c["completed"] != false || c["claimed"] != false || c["target"].(float64) < 1 {
			t.Errorf("commission %q initial state unexpected: %v", id, c)
		}
		delete(wantRewards, id)
	}
	if len(wantRewards) != 0 {
		t.Errorf("missing daily commissions: %v", wantRewards)
	}

	// claim before completion and unknown ids are rejected
	r = env.call(t, a, "POST", "/api/v1/daily/commissions/daily_minigame/claim", nil, nil)
	if r.status != 409 || r.body["code"] != "not_completed" {
		t.Errorf("uncompleted commission claim = %d %s, want 409 not_completed", r.status, r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/daily/commissions/daily_unknown/claim", nil, nil)
	if r.status != 404 || r.body["code"] != "not_found" {
		t.Errorf("unknown commission claim = %d %s, want 404 not_found", r.status, r.raw)
	}

	// first check-in pays 10 and advances the streak; replay is idempotent for the day
	r = env.call(t, a, "POST", "/api/v1/daily/checkin", nil, nil)
	mustStatus(t, "checkin", r, 200)
	if r.body["checked_in"] != true || r.body["duplicate"] != false || r.body["streak"].(float64) != 1 || r.body["reward"].(float64) != 10 {
		t.Errorf("checkin response unexpected: %s", r.raw)
	}
	if got := walletBalanceOf(t, env, a); got != balance+10 {
		t.Errorf("balance after checkin = %v want %v", got, balance+10)
	}
	balance += 10
	r = env.call(t, a, "POST", "/api/v1/daily/checkin", nil, nil)
	mustStatus(t, "checkin duplicate", r, 200)
	if r.body["duplicate"] != true || r.body["reward"].(float64) != 0 || r.body["streak"].(float64) != 1 {
		t.Errorf("duplicate checkin unexpected: %s", r.raw)
	}
	if got := walletBalanceOf(t, env, a); got != balance {
		t.Errorf("balance after duplicate checkin = %v want %v", got, balance)
	}

	// one submitted minigame completes daily_minigame; one journal discovery completes daily_explore
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{"game_id": "mg_riddle"}, nil)
	mustStatus(t, "riddle start", r, 200)
	sid := r.body["session_id"].(string)
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions/"+sid+"/submit", map[string]any{"score": 100, "steps": []any{}}, nil)
	mustStatus(t, "riddle submit", r, 200)
	r = env.call(t, a, "POST", "/api/v1/journal/discoveries", map[string]any{"spot_id": "lm_tengwangge"}, map[string]string{"Idempotency-Key": "daily-journal"})
	mustStatus(t, "journal discover", r, 200)

	r = env.call(t, a, "GET", "/api/v1/daily", nil, nil)
	mustStatus(t, "daily progress", r, 200)
	state := map[string]map[string]any{}
	for _, raw := range r.body["commissions"].([]any) {
		c := raw.(map[string]any)
		state[c["id"].(string)] = c
	}
	if state["daily_minigame"]["progress"].(float64) != 1 || state["daily_minigame"]["completed"] != true {
		t.Errorf("daily_minigame progress unexpected: %v", state["daily_minigame"])
	}
	if state["daily_explore"]["progress"].(float64) < 1 || state["daily_explore"]["completed"] != true {
		t.Errorf("daily_explore progress unexpected: %v", state["daily_explore"])
	}
	if state["daily_transit"]["progress"].(float64) != 0 || state["daily_transit"]["completed"] != false {
		t.Errorf("daily_transit should still be incomplete: %v", state["daily_transit"])
	}
	ci = r.body["checkin"].(map[string]any)
	if ci["checked_in"] != true || ci["streak"].(float64) != 1 || ci["total_days"].(float64) != 1 || ci["next_reward"].(float64) != 12 {
		t.Errorf("checkin status after checkin unexpected: %s", r.raw)
	}

	// claim each completed commission exactly once
	balance = walletBalanceOf(t, env, a)
	for _, tc := range []struct {
		id     string
		reward float64
	}{
		{"daily_minigame", 15},
		{"daily_explore", 20},
	} {
		r = env.call(t, a, "POST", "/api/v1/daily/commissions/"+tc.id+"/claim", nil, nil)
		mustStatus(t, "claim "+tc.id, r, 200)
		if r.body["claimed"] != true || r.body["reward"].(float64) != tc.reward || r.body["commission_id"] != tc.id || r.body["day"] != day {
			t.Errorf("claim %s response unexpected: %s", tc.id, r.raw)
		}
		balance += tc.reward
		if got := walletBalanceOf(t, env, a); got != balance {
			t.Errorf("balance after claim %s = %v want %v", tc.id, got, balance)
		}
		r = env.call(t, a, "POST", "/api/v1/daily/commissions/"+tc.id+"/claim", nil, nil)
		if r.status != 409 || r.body["code"] != "already_claimed" {
			t.Errorf("duplicate claim %s = %d %s, want 409 already_claimed", tc.id, r.status, r.raw)
		}
		if got := walletBalanceOf(t, env, a); got != balance {
			t.Errorf("balance after duplicate claim %s = %v want %v", tc.id, got, balance)
		}
	}

	r = env.call(t, a, "GET", "/api/v1/daily", nil, nil)
	mustStatus(t, "daily claimed", r, 200)
	for _, raw := range r.body["commissions"].([]any) {
		c := raw.(map[string]any)
		id := c["id"].(string)
		if id == "daily_transit" {
			if c["claimed"] != false {
				t.Errorf("daily_transit should not be claimed: %v", c)
			}
			continue
		}
		if c["claimed"] != true {
			t.Errorf("commission %s not marked claimed: %v", id, c)
		}
	}
}

func TestIntegrationTeleport(t *testing.T) {
	env := newTestEnv(t)
	anon := env.newClient(t)
	r := env.call(t, anon, "POST", "/api/v1/teleport", map[string]any{"poi_id": "lm_tengwangge", "x": 3914.2, "z": 2511.6}, nil)
	if r.status != 401 || r.body["code"] != "unauthorized" {
		t.Errorf("anonymous teleport = %d %s, want 401 unauthorized", r.status, r.raw)
	}

	a := env.newClient(t)
	r = env.register(t, a, "teleport_01", "传送测试", "10.6.0.1", nil)
	mustStatus(t, "register teleport", r, 201)
	rid := r.body["profile"].(map[string]any)["account"].(map[string]any)["id"].(string)

	invalid := []map[string]any{
		{"x": 3914.2, "z": 2511.6},
		{"poi_id": strings.Repeat("x", 129), "x": 3914.2, "z": 2511.6},
		{"poi_id": "poi_missing", "x": 3914.2, "z": 2511.6},
		{"poi_id": "lm_tengwangge", "x": 3914.2, "z": -0.5},
		{"poi_id": "lm_tengwangge", "x": 3914.2, "z": 20001},
		{"poi_id": "lm_tengwangge", "x": -1, "z": 2511.6},
		{"poi_id": "lm_tengwangge", "x": 20001, "z": 2511.6},
		// far from the named POI: rejected even though the coordinates are in bounds
		{"poi_id": "lm_tengwangge", "x": 100, "z": 100},
	}
	for _, body := range invalid {
		r = env.call(t, a, "POST", "/api/v1/teleport", body, nil)
		if r.status != 400 || r.body["code"] != "invalid_param" {
			t.Errorf("invalid teleport %v = %d %s, want 400 invalid_param", body, r.status, r.raw)
		}
	}

	if _, err := env.pool.Exec(env.ctx, `UPDATE wallets SET balance = 9 WHERE resident_id = $1`, rid); err != nil {
		t.Fatalf("set balance: %v", err)
	}
	target := map[string]any{"poi_id": "lm_tengwangge", "x": 3914.2, "z": 2511.6}
	r = env.call(t, a, "POST", "/api/v1/teleport", target, map[string]string{"Idempotency-Key": "tp-poor"})
	if r.status != 409 || r.body["code"] != "insufficient_funds" {
		t.Errorf("short balance teleport = %d %s, want 409 insufficient_funds", r.status, r.raw)
	}
	if got := walletBalanceOf(t, env, a); got != 9 {
		t.Errorf("balance after failed teleport = %v want 9", got)
	}

	if _, err := env.pool.Exec(env.ctx, `UPDATE wallets SET balance = 100 WHERE resident_id = $1`, rid); err != nil {
		t.Fatalf("set balance: %v", err)
	}
	r = env.call(t, a, "POST", "/api/v1/teleport", target, map[string]string{"Idempotency-Key": "tp-1"})
	mustStatus(t, "teleport", r, 200)
	if r.body["cost"].(float64) != 10 || r.body["wallet"].(map[string]any)["balance"].(float64) != 90 {
		t.Errorf("teleport response unexpected: %s", r.raw)
	}
	// same idempotency key replays the cached response without charging again
	r = env.call(t, a, "POST", "/api/v1/teleport", target, map[string]string{"Idempotency-Key": "tp-1"})
	mustStatus(t, "teleport replay", r, 200)
	if r.body["wallet"].(map[string]any)["balance"].(float64) != 90 {
		t.Errorf("teleport replay response unexpected: %s", r.raw)
	}
	if got := walletBalanceOf(t, env, a); got != 90 {
		t.Errorf("balance after teleport replay = %v want 90", got)
	}
	// a new key charges again
	r = env.call(t, a, "POST", "/api/v1/teleport", target, map[string]string{"Idempotency-Key": "tp-2"})
	mustStatus(t, "teleport second", r, 200)
	if got := walletBalanceOf(t, env, a); got != 80 {
		t.Errorf("balance after second teleport = %v want 80", got)
	}
	// bridge/highway POIs validate against the crossing segment (midpoint accepted)
	r = env.call(t, a, "POST", "/api/v1/teleport", map[string]any{"poi_id": "br_bayidaqiao", "x": 3924.9, "z": 1144.75}, map[string]string{"Idempotency-Key": "tp-bridge"})
	mustStatus(t, "teleport bridge", r, 200)
	if got := walletBalanceOf(t, env, a); got != 70 {
		t.Errorf("balance after bridge teleport = %v want 70", got)
	}
	var ledgers int
	if err := env.pool.QueryRow(env.ctx, `SELECT count(*) FROM wallet_ledger WHERE resident_id = $1 AND reason = 'teleport'`, rid).Scan(&ledgers); err != nil {
		t.Fatalf("count ledger: %v", err)
	}
	if ledgers != 3 {
		t.Errorf("teleport ledger rows = %d want 3", ledgers)
	}
}
