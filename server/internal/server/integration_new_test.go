//go:build integration

package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"online-nanchang/server/internal/content"
)

func TestIntegrationNewContent(t *testing.T) {
	env := newTestEnv(t)
	a := env.newClient(t)
	r := env.register(t, a, "newcontent_01", "新内容测试", "10.1.0.1", nil)
	mustStatus(t, "register new content", r, 201)
	prof := r.body["profile"].(map[string]any)
	rid := prof["account"].(map[string]any)["id"].(string)
	save := prof["save"].(map[string]any)
	rev := int64(save["revision"].(float64))
	state := save["state"].(map[string]any)

	// appearance, accessories and lastLocation survive cloud save and are sanitized
	inv := state["inventory"].(map[string]any)
	inv["accessories"] = []any{"hat", "glasses", "pack", "scarf", "jetpack"}
	state["appearance"] = map[string]any{
		"skin": "bronze", "hairStyle": "ponytail", "hairColor": "wine", "pants": "khaki",
		"headShape": "oval", "gender": "girl", "height": "tall", "evil": "x",
	}
	state["lastLocation"] = map[string]any{"x": 3900.0, "z": 2550.0, "yaw": 1.2}
	r = env.call(t, a, "POST", "/api/v1/save", map[string]any{"base_revision": rev, "state": state}, nil)
	mustStatus(t, "save look and location", r, 200)
	rev = int64(r.body["revision"].(float64))
	st := r.body["state"].(map[string]any)
	app := st["appearance"].(map[string]any)
	if app["skin"] != "bronze" || app["hairStyle"] != "ponytail" || len(app) != 7 {
		t.Errorf("saved appearance unexpected: %v", app)
	}
	if _, ok := app["evil"]; ok {
		t.Error("unknown appearance key persisted")
	}
	acc := st["inventory"].(map[string]any)["accessories"].([]any)
	if len(acc) != 4 || strings.Join(toStrings(acc), ",") != "hat,glasses,pack,scarf" {
		t.Errorf("saved accessories unexpected: %v", acc)
	}
	loc := st["lastLocation"].(map[string]any)
	if loc["x"].(float64) != 3900 || loc["z"].(float64) != 2550 || loc["yaw"].(float64) != 1.2 {
		t.Errorf("saved location unexpected: %v", loc)
	}
	// invalid locations are rejected
	state["lastLocation"] = map[string]any{"x": 1e7, "z": 2550.0, "yaw": 1.2}
	r = env.call(t, a, "POST", "/api/v1/save", map[string]any{"base_revision": rev, "state": state}, nil)
	if r.status != 400 || r.body["code"] != "invalid_param" {
		t.Errorf("invalid location should be 400, got %d %s", r.status, r.raw)
	}
	state["lastLocation"] = map[string]any{"x": 3900.0, "z": 2550.0, "yaw": 1.2}

	// decor purchase: server-owned inventory, no double charge, forged decor ignored
	if _, err := env.pool.Exec(env.ctx, `UPDATE wallets SET balance = balance + 1000 WHERE resident_id = $1`, rid); err != nil {
		t.Fatalf("credit wallet: %v", err)
	}
	r = env.call(t, a, "POST", "/api/v1/shop/purchase", map[string]any{"item_id": "decor_gramophone"}, map[string]string{"Idempotency-Key": "decor1"})
	mustStatus(t, "buy decor", r, 200)
	if bal := r.body["wallet"].(map[string]any)["balance"].(float64); bal != 1020 {
		t.Errorf("balance after decor purchase = %v want 1020", bal)
	}
	save = r.body["save"].(map[string]any)
	rev = int64(save["revision"].(float64))
	state = save["state"].(map[string]any)
	decor := state["inventory"].(map[string]any)["decor"].([]any)
	if len(decor) != 1 || decor[0] != "decor_gramophone" {
		t.Errorf("decor inventory unexpected: %v", decor)
	}
	r = env.call(t, a, "POST", "/api/v1/shop/purchase", map[string]any{"item_id": "decor_gramophone"}, map[string]string{"Idempotency-Key": "decor2"})
	mustStatus(t, "buy decor duplicate", r, 200)
	if bal := r.body["wallet"].(map[string]any)["balance"].(float64); bal != 1020 {
		t.Errorf("duplicate decor purchase charged: %v", bal)
	}
	// client cannot grant itself decor through the save endpoint
	state["inventory"].(map[string]any)["decor"] = []any{"decor_gramophone", "decor_ink"}
	r = env.call(t, a, "POST", "/api/v1/save", map[string]any{"base_revision": rev, "state": state}, nil)
	mustStatus(t, "save forged decor", r, 200)
	rev = int64(r.body["revision"].(float64))
	state = r.body["state"].(map[string]any)
	decor = state["inventory"].(map[string]any)["decor"].([]any)
	if len(decor) != 1 {
		t.Errorf("forged decor accepted: %v", decor)
	}

	// riddle minigame completes q_riddle on first play: 18 base + 30 quest
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{"game_id": "mg_riddle"}, nil)
	mustStatus(t, "riddle session", r, 200)
	rsID := r.body["session_id"].(string)
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions/"+rsID+"/submit", map[string]any{"score": 100, "steps": []any{}}, nil)
	mustStatus(t, "riddle submit", r, 200)
	if r.body["grade"] != "S" || r.body["base_reward"].(float64) != 18 || r.body["reward"].(float64) != 48 || r.body["quest_completed"] != "q_riddle" {
		t.Errorf("riddle submit unexpected: %s", r.raw)
	}

	// fishing minigame completes q_fishing on first play: 20 base (hotspot x1.5 19:00-23:00) + 30 quest
	wantFishing := 50.0
	if h := time.Now().In(cst).Hour(); h >= 19 && h < 23 {
		wantFishing = 60
	}
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{"game_id": "mg_fishing"}, nil)
	mustStatus(t, "fishing session", r, 200)
	fsID := r.body["session_id"].(string)
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions/"+fsID+"/submit", map[string]any{"score": 100, "steps": []any{}}, nil)
	mustStatus(t, "fishing submit", r, 200)
	if r.body["grade"] != "S" || r.body["base_reward"].(float64) != 20 || r.body["reward"].(float64) != wantFishing || r.body["quest_completed"] != "q_fishing" {
		t.Errorf("fishing submit unexpected: %s", r.raw)
	}

	// new leaderboards expose both games and rank this resident
	r = env.call(t, a, "GET", "/api/v1/leaderboards", nil, nil)
	mustStatus(t, "leaderboards new content", r, 200)
	for _, key := range []string{"fishing", "riddle"} {
		board, ok := r.body[key].(map[string]any)
		if !ok {
			t.Fatalf("leaderboard %s missing: %s", key, r.raw)
		}
		me := board["me"].(map[string]any)
		if me["value"].(float64) != 100 || me["rank"].(float64) < 1 {
			t.Errorf("leaderboard %s me unexpected: %v", key, me)
		}
		if !strings.Contains(r.raw, "新内容测试") {
			t.Errorf("leaderboard %s missing nickname entry", key)
		}
	}
	// cloud save still returns the persisted look/location after game activity
	r = env.call(t, a, "GET", "/api/v1/me", nil, nil)
	mustStatus(t, "me after new content", r, 200)
	meState := r.body["save"].(map[string]any)["state"].(map[string]any)
	if meState["appearance"].(map[string]any)["skin"] != "bronze" || meState["lastLocation"].(map[string]any)["x"].(float64) != 3900 {
		t.Errorf("profile lost look/location: %v", meState["appearance"])
	}
}

func TestIntegrationGuestMergeNewFields(t *testing.T) {
	env := newTestEnv(t)
	guest := env.newClient(t)
	r := env.call(t, guest, "POST", "/api/v1/guest", nil, map[string]string{"X-Forwarded-For": "10.1.0.2"})
	mustStatus(t, "guest token", r, 201)
	token := r.body["guest_token"].(string)
	a := env.newClient(t)
	r = env.call(t, a, "POST", "/api/v1/auth/register", map[string]any{
		"username": "merge_new_01", "password": "Test12345", "nickname": "合并测试",
		"guest_token": token,
		"guest_progress": map[string]any{
			"balance": 60, "quests": []string{"q_riddle"}, "stamps": []string{},
			"best_score":    0,
			"game_best":     map[string]int{"mg_riddle": 88, "mg_fishing": 92, "mg_stall": 70, "mg_nope": 100, "mg_breakfast": 120},
			"appearance":    map[string]string{"skin": "bronze", "hairStyle": "ponytail", "hairColor": "wine", "pants": "khaki", "headShape": "oval", "gender": "girl", "height": "tall", "evil": "x"},
			"accessories":   []string{"hat", "glasses", "jetpack", "pack"},
			"last_location": map[string]any{"x": 3900.0, "z": 2550.0, "yaw": 1.2},
			"discoveries":   []string{"lm_tengwangge", "nope"},
			"fish_catches": map[string]any{
				"fish_carp":   map[string]any{"count": 3, "best_quality": "good"},
				"fish_golden": map[string]any{"count": 1500, "best_quality": "perfect"},
				"fish_nope":   map[string]any{"count": 2, "best_quality": "ok"},
				"fish_bream":  map[string]any{"count": 2, "best_quality": "nope"},
			},
		},
	}, map[string]string{"X-Forwarded-For": "10.1.0.3"})
	mustStatus(t, "register merged guest", r, 201)
	save := r.body["profile"].(map[string]any)["save"].(map[string]any)
	st := save["state"].(map[string]any)
	app := st["appearance"].(map[string]any)
	if app["skin"] != "bronze" || app["hairStyle"] != "ponytail" || len(app) != 7 {
		t.Errorf("merged appearance unexpected: %v", app)
	}
	if _, ok := app["evil"]; ok {
		t.Error("unknown appearance key merged")
	}
	acc := toStrings(st["inventory"].(map[string]any)["accessories"].([]any))
	if strings.Join(acc, ",") != "hat,glasses,pack" {
		t.Errorf("merged accessories unexpected: %v", acc)
	}
	loc := st["lastLocation"].(map[string]any)
	if loc["x"].(float64) != 3900 || loc["z"].(float64) != 2550 || loc["yaw"].(float64) != 1.2 {
		t.Errorf("merged location unexpected: %v", loc)
	}
	if bal := r.body["profile"].(map[string]any)["wallet"].(map[string]any)["balance"].(float64); bal != 260 {
		t.Errorf("merged balance = %v want 260", bal)
	}
	r = env.call(t, a, "GET", "/api/v1/me", nil, nil)
	mustStatus(t, "me after merge", r, 200)
	bests := r.body["best_scores"].(map[string]any)
	if bests["mg_riddle"].(float64) != 88 || bests["mg_fishing"].(float64) != 92 || bests["mg_stall"].(float64) != 70 {
		t.Errorf("merged minigame bests unexpected: %v", bests)
	}
	if _, ok := bests["mg_nope"]; ok {
		t.Errorf("unknown minigame best merged: %v", bests)
	}
	if _, ok := bests["mg_breakfast"]; ok {
		t.Errorf("out-of-range breakfast best merged: %v", bests)
	}
	if !strings.Contains(fmt.Sprint(r.body["quests"]), "q_riddle") {
		t.Errorf("merged quests missing q_riddle: %v", r.body["quests"])
	}
	if got := strings.Join(toStrings(r.body["discoveries"].([]any)), ","); got != "lm_tengwangge" {
		t.Errorf("merged discoveries = %q want lm_tengwangge", got)
	}
	if bal := r.body["wallet"].(map[string]any)["balance"].(float64); bal != 260 {
		t.Errorf("guest discovery merge changed balance: %v", bal)
	}
	// guest fish catches merge with clamped counts and validated quality
	r = env.call(t, a, "GET", "/api/v1/fishing/collection", nil, nil)
	mustStatus(t, "collection after merge", r, 200)
	if r.body["total"].(float64) != 12 || r.body["caught_count"].(float64) != 2 {
		t.Errorf("merged collection unexpected: %s", r.raw)
	}
	merged := map[string]map[string]any{}
	for _, item := range r.body["species"].([]any) {
		sp := item.(map[string]any)
		merged[sp["fish_id"].(string)] = sp
	}
	if _, ok := merged["fish_nope"]; ok {
		t.Errorf("unknown fish merged: %v", merged)
	}
	if _, ok := merged["fish_bream"]; ok {
		t.Errorf("invalid quality fish merged: %v", merged)
	}
	if sp, ok := merged["fish_carp"]; !ok || sp["count"].(float64) != 3 || sp["best_quality"] != "good" {
		t.Errorf("merged carp unexpected: %v", merged["fish_carp"])
	}
	if sp, ok := merged["fish_golden"]; !ok || sp["count"].(float64) != 999 || sp["best_quality"] != "perfect" {
		t.Errorf("merged golden unexpected: %v", merged["fish_golden"])
	}
}

func TestIntegrationJournalDiscoveries(t *testing.T) {
	env := newTestEnv(t)
	a := env.newClient(t)
	r := env.register(t, a, "journal_01", "手记测试", "10.1.0.5", nil)
	mustStatus(t, "register journal", r, 201)
	rid := r.body["profile"].(map[string]any)["account"].(map[string]any)["id"].(string)

	catalog := make([]string, 0, len(env.pack.JournalSpotIDs()))
	for id := range env.pack.JournalSpotIDs() {
		catalog = append(catalog, id)
	}
	sort.Strings(catalog)
	if len(catalog) != 53 {
		t.Fatalf("journal catalog size = %d, want 53", len(catalog))
	}
	first := catalog[0]

	r = env.call(t, a, "POST", "/api/v1/journal/discoveries", map[string]any{"spot_id": first}, map[string]string{"Idempotency-Key": "j1"})
	mustStatus(t, "first discovery", r, 200)
	if r.body["discovered"] != true || r.body["duplicate"] != false || r.body["spot_id"] != first ||
		r.body["reward"].(float64) != 5 || r.body["title_id"] != "title_new_resident" || r.body["title_changed"] != false {
		t.Fatalf("first discovery unexpected: %s", r.raw)
	}
	if bal := r.body["wallet"].(map[string]any)["balance"].(float64); bal != 205 {
		t.Fatalf("balance after first discovery = %v want 205", bal)
	}
	// A repeat under a different Idempotency-Key is a duplicate and pays nothing.
	r = env.call(t, a, "POST", "/api/v1/journal/discoveries", map[string]any{"spot_id": first}, map[string]string{"Idempotency-Key": "j2"})
	mustStatus(t, "repeat discovery", r, 200)
	if r.body["discovered"] != true || r.body["duplicate"] != true || r.body["reward"].(float64) != 0 ||
		r.body["wallet"].(map[string]any)["balance"].(float64) != 205 {
		t.Fatalf("repeat discovery unexpected: %s", r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/journal/discoveries", map[string]any{"spot_id": "lm_nope"}, map[string]string{"Idempotency-Key": "j3"})
	if r.status != 400 || r.body["code"] != "invalid_param" {
		t.Fatalf("unknown spot should be 400 invalid_param, got %d %s", r.status, r.raw)
	}
	r = env.call(t, a, "GET", "/api/v1/me", nil, nil)
	mustStatus(t, "me journal", r, 200)
	if got := strings.Join(toStrings(r.body["discoveries"].([]any)), ","); got != first {
		t.Fatalf("profile discoveries = %q want %q", got, first)
	}

	// 19 SQL-seeded spots plus one API discovery cross the 20-spot milestone.
	seed := func(ids []string) {
		t.Helper()
		for _, id := range ids {
			if _, err := env.pool.Exec(env.ctx, `INSERT INTO journal_discoveries (resident_id, spot_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, rid, id); err != nil {
				t.Fatalf("seed discovery %s: %v", id, err)
			}
		}
	}
	seed(catalog[1:20])
	r = env.call(t, a, "POST", "/api/v1/journal/discoveries", map[string]any{"spot_id": catalog[20]}, map[string]string{"Idempotency-Key": "j4"})
	mustStatus(t, "walker discovery", r, 200)
	if r.body["title_id"] != "title_city_walker" || r.body["title_changed"] != true || r.body["reward"].(float64) != 5 ||
		r.body["wallet"].(map[string]any)["balance"].(float64) != 210 {
		t.Fatalf("walker milestone unexpected: %s", r.raw)
	}
	// Seed all remaining spots except the last, then complete the catalog.
	seed(catalog[21 : len(catalog)-1])
	r = env.call(t, a, "POST", "/api/v1/journal/discoveries", map[string]any{"spot_id": catalog[len(catalog)-1]}, map[string]string{"Idempotency-Key": "j5"})
	mustStatus(t, "atlas discovery", r, 200)
	if r.body["title_id"] != "title_city_atlas" || r.body["title_changed"] != true {
		t.Fatalf("atlas milestone unexpected: %s", r.raw)
	}
	// Duplicating after the atlas is earned never downgrades the title.
	r = env.call(t, a, "POST", "/api/v1/journal/discoveries", map[string]any{"spot_id": first}, map[string]string{"Idempotency-Key": "j6"})
	mustStatus(t, "duplicate after atlas", r, 200)
	if r.body["title_id"] != "title_city_atlas" || r.body["title_changed"] != false || r.body["duplicate"] != true {
		t.Fatalf("duplicate after atlas unexpected: %s", r.raw)
	}
}

func TestIntegrationPresenceReplacesOldConnection(t *testing.T) {
	env := newTestEnv(t)
	a := env.newClient(t)
	r := env.register(t, a, "presence_dup_01", "双开测试", "10.1.0.4", nil)
	mustStatus(t, "register presence dup", r, 201)
	rid := r.body["profile"].(map[string]any)["account"].(map[string]any)["id"].(string)
	u, _ := url.Parse(env.base)
	var token string
	for _, ck := range a.Jar.Cookies(u) {
		if ck.Name == "nc_sid" {
			token = ck.Value
		}
	}
	if token == "" {
		t.Fatal("missing session cookie")
	}
	wsURL := "ws" + strings.TrimPrefix(env.base, "http") + "/ws/v1/presence"
	dial := func() *websocket.Conn {
		ctx, cancel := context.WithTimeout(env.ctx, 5*time.Second)
		defer cancel()
		conn, _, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{HTTPHeader: http.Header{"Cookie": {"nc_sid=" + token}}})
		if err != nil {
			t.Fatalf("dial presence: %v", err)
		}
		return conn
	}
	first := dial()
	// consume welcome on first connection
	wctx, wcancel := context.WithTimeout(env.ctx, 2*time.Second)
	_, _, _ = first.Read(wctx)
	wcancel()
	second := dial()
	defer second.Close(websocket.StatusNormalClosure, "")

	// opening the second connection closes the first with 4002 replaced
	closeStatus := websocket.StatusCode(0)
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		rctx, rcancel := context.WithTimeout(env.ctx, 400*time.Millisecond)
		_, _, err := first.Read(rctx)
		rcancel()
		if err != nil {
			closeStatus = websocket.CloseStatus(err)
			break
		}
	}
	if closeStatus != websocket.StatusCode(4002) {
		t.Errorf("old presence connection close status = %v want 4002", closeStatus)
	}
	_ = first.Close(websocket.StatusNormalClosure, "")

	// second connection sends state; its peer snapshots must never include itself
	stateMsg, _ := json.Marshal(map[string]any{"t": "state", "x": 2350.0, "y": 0, "z": 1900.0, "yaw": 0.0, "anim": "idle"})
	sctx, scancel := context.WithTimeout(env.ctx, 2*time.Second)
	if err := second.Write(sctx, websocket.MessageText, stateMsg); err != nil {
		t.Fatalf("write state: %v", err)
	}
	scancel()
	sawSelf := false
	readUntil := time.Now().Add(900 * time.Millisecond)
	for time.Now().Before(readUntil) {
		rctx, rcancel := context.WithTimeout(env.ctx, 350*time.Millisecond)
		_, data, err := second.Read(rctx)
		rcancel()
		if err != nil {
			continue
		}
		var msg struct {
			T       string `json:"t"`
			Players []struct {
				ID string `json:"id"`
			} `json:"players"`
		}
		if json.Unmarshal(data, &msg) == nil && msg.T == "peers" {
			for _, p := range msg.Players {
				if p.ID == rid {
					sawSelf = true
				}
			}
		}
	}
	if sawSelf {
		t.Error("presence snapshot included the resident's own id (self ghost)")
	}
}

func toStrings(list []any) []string {
	out := make([]string, 0, len(list))
	for _, v := range list {
		if s, ok := v.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

func TestIntegrationFishingV2(t *testing.T) {
	env := newTestEnv(t)
	a := env.newClient(t)
	r := env.register(t, a, "fishing_v2_01", "夜钓图鉴", "10.2.0.1", nil)
	mustStatus(t, "register fishing v2", r, 201)

	// start with spot/slot persists context and returns the deterministic daily pool
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{
		"game_id": "mg_fishing", "spot_id": "fish_tengwangge", "slot_id": "fish_tengwangge_west",
	}, nil)
	mustStatus(t, "fishing session with slot", r, 200)
	day := time.Now().In(cst).Format("2006-01-02")
	if r.body["day"] != day || r.body["spot_id"] != "fish_tengwangge" || r.body["slot_id"] != "fish_tengwangge_west" {
		t.Fatalf("fishing session context unexpected: %s", r.raw)
	}
	daily := toStrings(r.body["daily_fish"].([]any))
	_, slot, ok := env.pack.FishingSpotSlot("fish_tengwangge", "fish_tengwangge_west")
	if !ok {
		t.Fatal("missing fixture fishing slot")
	}
	wantDaily := content.DailyFishingFish(slot.Fish, day, "fish_tengwangge", "fish_tengwangge_west")
	if strings.Join(daily, ",") != strings.Join(wantDaily, ",") || len(daily) != 5 {
		t.Fatalf("daily_fish = %v, want %v", daily, wantDaily)
	}

	// half a pair or an unknown pair is rejected
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{"game_id": "mg_fishing", "spot_id": "fish_tengwangge"}, nil)
	if r.status != 400 || r.body["code"] != "invalid_param" {
		t.Errorf("spot without slot should be 400 invalid_param, got %d %s", r.status, r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{
		"game_id": "mg_fishing", "spot_id": "fish_tengwangge", "slot_id": "fish_qiushui_bank",
	}, nil)
	if r.status != 400 || r.body["code"] != "invalid_param" {
		t.Errorf("unknown spot/slot pair should be 400 invalid_param, got %d %s", r.status, r.raw)
	}

	// submit catches: same fish twice aggregates count and keeps best quality
	f1, f2 := daily[0], daily[1]
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{
		"game_id": "mg_fishing", "spot_id": "fish_tengwangge", "slot_id": "fish_tengwangge_west",
	}, nil)
	mustStatus(t, "fishing session second", r, 200)
	sid := r.body["session_id"].(string)
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions/"+sid+"/submit", map[string]any{
		"score": 100,
		"steps": []map[string]any{
			{"fish": f1, "quality": "good"},
			{"fish": f1, "quality": "perfect"},
			{"fish": f2, "quality": "ok"},
			{"fish": f2, "quality": "miss"},
		},
	}, nil)
	mustStatus(t, "fishing submit catches", r, 200)
	catches := r.body["catches"].([]any)
	if len(catches) != 2 {
		t.Fatalf("catches = %v, want 2 entries", catches)
	}
	byFish := map[string]map[string]any{}
	for _, item := range catches {
		c := item.(map[string]any)
		byFish[c["fish_id"].(string)] = c
	}
	if c := byFish[f1]; c == nil || c["count"].(float64) != 2 || c["best_quality"] != "perfect" || c["is_new"] != true {
		t.Errorf("first catch unexpected: %v", byFish[f1])
	}
	if c := byFish[f2]; c == nil || c["count"].(float64) != 1 || c["best_quality"] != "ok" || c["is_new"] != true {
		t.Errorf("second catch unexpected: %v", byFish[f2])
	}
	col := r.body["collection"].(map[string]any)
	if col["caught_count"].(float64) != 2 || col["total"].(float64) != 12 {
		t.Errorf("collection after submit unexpected: %v", col)
	}

	// an unknown fish and a fish outside the daily list are rejected without committing
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{
		"game_id": "mg_fishing", "spot_id": "fish_tengwangge", "slot_id": "fish_tengwangge_west",
	}, nil)
	mustStatus(t, "fishing session third", r, 200)
	sid = r.body["session_id"].(string)
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions/"+sid+"/submit", map[string]any{
		"score": 50, "steps": []map[string]any{{"fish": "fish_nope", "quality": "ok"}},
	}, nil)
	if r.status != 400 || r.body["code"] != "invalid_param" {
		t.Errorf("unknown fish should be 400 invalid_param, got %d %s", r.status, r.raw)
	}
	outside := ""
	for _, f := range env.pack.Minigames["mg_fishing"].Fish {
		found := false
		for _, id := range daily {
			if id == f.ID {
				found = true
				break
			}
		}
		if !found {
			outside = f.ID
			break
		}
	}
	if outside == "" {
		t.Fatal("no fish outside the daily pool")
	}
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions/"+sid+"/submit", map[string]any{
		"score": 50, "steps": []map[string]any{{"fish": outside, "quality": "ok"}},
	}, nil)
	if r.status != 400 || r.body["code"] != "invalid_param" {
		t.Errorf("fish outside daily pool should be 400 invalid_param, got %d %s", r.status, r.raw)
	}
	// the session is still issued after the rejected submits, so an empty submit succeeds
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions/"+sid+"/submit", map[string]any{"score": 0, "steps": []any{}}, nil)
	mustStatus(t, "fishing empty submit", r, 200)
	if len(r.body["catches"].([]any)) != 0 {
		t.Errorf("empty submit catches = %v, want empty", r.body["catches"])
	}

	// collection endpoint reports species counts
	r = env.call(t, a, "GET", "/api/v1/fishing/collection", nil, nil)
	mustStatus(t, "fishing collection", r, 200)
	if r.body["total"].(float64) != 12 || r.body["caught_count"].(float64) != 2 {
		t.Errorf("collection endpoint unexpected: %s", r.raw)
	}
	species := r.body["species"].([]any)
	if len(species) != 2 {
		t.Errorf("collection species = %v, want 2", species)
	}

	// leaderboards include the weekly fishing board
	r = env.call(t, a, "GET", "/api/v1/leaderboards", nil, nil)
	mustStatus(t, "leaderboards weekly", r, 200)
	weekly, ok := r.body["fishing_weekly"].(map[string]any)
	if !ok || weekly["title"] != "赣江夜钓周榜" || weekly["unit"] != "最佳成绩" {
		t.Fatalf("fishing_weekly missing or malformed: %s", r.raw)
	}
	me := weekly["me"].(map[string]any)
	if me["rank"].(float64) < 1 || me["value"].(float64) != 100 {
		t.Errorf("fishing_weekly me unexpected: %v", me)
	}
}

func TestIntegrationModeration(t *testing.T) {
	env := newTestEnv(t)
	aClient := env.newClient(t)
	bClient := env.newClient(t)
	admin := env.newClient(t)

	ra := env.register(t, aClient, "mod_inspect_a", "巡查甲", "10.4.0.1", nil)
	mustStatus(t, "register moderation A", ra, 201)
	rb := env.register(t, bClient, "mod_inspect_b", "巡查乙", "10.4.0.2", nil)
	mustStatus(t, "register moderation B", rb, 201)
	aProfile := ra.body["profile"].(map[string]any)
	aID := aProfile["account"].(map[string]any)["id"].(string)
	bProfile := rb.body["profile"].(map[string]any)
	bID := bProfile["account"].(map[string]any)["id"].(string)
	bNo := strings.TrimSpace(bProfile["resident"].(map[string]any)["resident_no"].(string))

	// Residents cannot reach the admin moderation routes.
	for _, call := range []struct {
		method, path string
		body         any
	}{
		{"GET", "/admin/api/v1/moderation/words", nil},
		{"PUT", "/admin/api/v1/moderation/words", map[string]any{"words": []string{"x"}}},
		{"GET", "/admin/api/v1/chat/recent", nil},
	} {
		r := env.call(t, aClient, call.method, call.path, call.body, nil)
		if r.status != 401 && r.status != 403 {
			t.Errorf("resident %s %s = %d, want 401/403", call.method, call.path, r.status)
		}
	}

	r := env.call(t, admin, "POST", "/admin/api/v1/auth/login", map[string]any{"username": "admin", "password": "Admin12345"}, nil)
	mustStatus(t, "admin login", r, 200)

	r = env.call(t, admin, "GET", "/admin/api/v1/moderation/words", nil, nil)
	mustStatus(t, "admin list words", r, 200)
	original := toStrings(r.body["words"].([]any))
	for _, want := range []string{"傻逼", "fuck"} {
		if !contains(original, want) {
			t.Fatalf("default words missing %q: %v", want, original)
		}
	}
	r = env.call(t, admin, "PUT", "/admin/api/v1/moderation/words", map[string]any{"words": []string{}}, nil)
	if r.status != 400 || r.body["code"] != "invalid_param" {
		t.Errorf("empty word list = %d %s, want 400 invalid_param", r.status, r.raw)
	}

	const customWord = "违禁测试词"
	updated := append(append([]string(nil), original...), customWord)
	r = env.call(t, admin, "PUT", "/admin/api/v1/moderation/words", map[string]any{"words": updated}, nil)
	mustStatus(t, "admin update words", r, 200)
	if !contains(toStrings(r.body["words"].([]any)), customWord) {
		t.Errorf("PUT response missing custom word: %s", r.raw)
	}
	r = env.call(t, admin, "GET", "/admin/api/v1/moderation/words", nil, nil)
	mustStatus(t, "admin list words after update", r, 200)
	if !contains(toStrings(r.body["words"].([]any)), customWord) {
		t.Errorf("GET words missing custom word after update: %s", r.raw)
	}

	cookie := chatTestCookie(t, env, aClient)
	ws := dialChatTestConn(t, env, cookie)
	defer func() { _ = ws.conn.Close(websocket.StatusNormalClosure, "") }()

	// Chat containing the newly added custom word is rejected immediately.
	ws.sendRaw(t, env, map[string]any{"t": "chat", "scope": "city", "body": "这里有" + customWord})
	e := ws.waitErr(t, "custom sensitive word")
	if e.Code != "sensitive" || e.Message != "消息包含敏感词" {
		t.Errorf("custom sensitive error = %+v", e)
	}
	ws.expectNoChat(t, "custom sensitive message must not broadcast")

	// Removing the word hot-reloads the cache; the same text now succeeds.
	r = env.call(t, admin, "PUT", "/admin/api/v1/moderation/words", map[string]any{"words": original}, nil)
	mustStatus(t, "admin restore words", r, 200)
	time.Sleep(1600 * time.Millisecond)
	ws.sendRaw(t, env, map[string]any{"t": "chat", "scope": "city", "body": "这里有" + customWord})
	frame := ws.waitChat(t, "chat after word removal")
	if frame.Message.Body != "这里有"+customWord || frame.Scope != "city" {
		t.Errorf("chat after word removal = %+v", frame)
	}

	r = env.call(t, admin, "GET", "/admin/api/v1/chat/recent?limit=5", nil, nil)
	mustStatus(t, "admin recent chat", r, 200)
	if int(r.body["max"].(float64)) != 200 {
		t.Errorf("recent chat max = %v, want 200", r.body["max"])
	}
	msgs := r.body["messages"].([]any)
	if len(msgs) != 1 {
		t.Fatalf("recent chat count = %d, want 1", len(msgs))
	}
	msg := msgs[0].(map[string]any)
	if msg["id"] != frame.Message.ID || msg["from"] != aID || msg["nickname"] != "巡查甲" ||
		msg["scope"] != "city" || msg["body"] != "这里有"+customWord {
		t.Errorf("recent chat message unexpected: %v", msg)
	}
	if _, ok := msg["uniform"]; !ok {
		t.Errorf("recent chat message missing uniform field: %v", msg)
	}
	if at, _ := msg["at"].(float64); at <= 0 {
		t.Errorf("recent chat message at = %v, want unix ms", msg["at"])
	}
	r = env.call(t, admin, "GET", "/admin/api/v1/chat/recent?limit=0", nil, nil)
	mustStatus(t, "admin recent chat limit clamp", r, 200)
	if len(r.body["messages"].([]any)) != 1 {
		t.Errorf("limit=0 should clamp to 1 message, got %s", r.raw)
	}

	// Make A and B friends so DMs are allowed.
	r = env.call(t, aClient, "POST", "/api/v1/social/friends/requests", map[string]any{"resident_no": bNo}, nil)
	mustStatus(t, "moderation friend request", r, 201)
	reqID := r.body["request_id"].(string)
	r = env.call(t, bClient, "POST", "/api/v1/social/friends/requests/"+reqID+"/respond", map[string]any{"accept": true}, nil)
	mustStatus(t, "moderation friend accept", r, 200)

	// Mute A until one hour from now.
	r = env.call(t, admin, "POST", "/admin/api/v1/players/"+aID+"/sanctions", map[string]any{
		"type": "mute", "reason": "聊天巡查禁言", "note": "测试",
		"expires_at": time.Now().Add(time.Hour).Format(time.RFC3339),
	}, nil)
	mustStatus(t, "mute sanction", r, 201)
	sanctionID := r.body["sanction_id"].(string)

	r = env.call(t, aClient, "POST", "/api/v1/social/messages", map[string]any{"to_id": bID, "body": "被禁言后的私信"}, nil)
	if r.status != 403 || r.body["code"] != "muted" || r.body["message"] != "你已被禁言" {
		t.Errorf("muted dm = %d %s, want 403 muted", r.status, r.raw)
	}
	time.Sleep(1600 * time.Millisecond)
	ws.sendRaw(t, env, map[string]any{"t": "chat", "scope": "city", "body": "禁言后的发言"})
	e = ws.waitErr(t, "muted chat")
	if e.Code != "muted" || e.Message != "你已被禁言" {
		t.Errorf("muted chat error = %+v, want muted/你已被禁言", e)
	}
	ws.expectNoChat(t, "muted chat must not broadcast")

	r = env.call(t, admin, "POST", "/admin/api/v1/players/"+aID+"/sanctions/"+sanctionID+"/lift", nil, nil)
	mustStatus(t, "lift mute", r, 200)
	r = env.call(t, aClient, "POST", "/api/v1/social/messages", map[string]any{"to_id": bID, "body": "解除后的私信"}, nil)
	mustStatus(t, "dm after lift", r, 201)
	time.Sleep(1600 * time.Millisecond)
	ws.sendRaw(t, env, map[string]any{"t": "chat", "scope": "city", "body": "解除禁言后的发言"})
	frame = ws.waitChat(t, "chat after lift")
	if frame.Message.Body != "解除禁言后的发言" {
		t.Errorf("chat after lift body = %q", frame.Message.Body)
	}

	r = env.call(t, admin, "GET", "/admin/api/v1/chat/recent?limit=1", nil, nil)
	mustStatus(t, "admin recent chat limit 1", r, 200)
	msgs = r.body["messages"].([]any)
	if len(msgs) != 1 || msgs[0].(map[string]any)["body"] != "解除禁言后的发言" {
		t.Errorf("recent chat limit=1 unexpected: %s", r.raw)
	}
}

type chatTestMessage struct {
	ID       string  `json:"id"`
	From     string  `json:"from"`
	Nickname string  `json:"nickname"`
	Uniform  *string `json:"uniform"`
	Scope    string  `json:"scope"`
	Body     string  `json:"body"`
	At       int64   `json:"at"`
}

type chatTestFrame struct {
	Scope   string
	Message chatTestMessage
	Raw     []byte
}

type chatTestError struct {
	Code    string
	Message string
}

type chatTestConn struct {
	conn   *websocket.Conn
	line   string
	chats  chan chatTestFrame
	errs   chan chatTestError
	peers  chan []wsPeer
	closed chan struct{}
}

func dialChatTestConn(t *testing.T, env *testEnv, cookie string) *chatTestConn {
	t.Helper()
	wsURL := "ws" + strings.TrimPrefix(env.base, "http") + "/ws/v1/presence"
	ctx, cancel := context.WithTimeout(env.ctx, 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{HTTPHeader: http.Header{"Cookie": {cookie}}})
	if err != nil {
		t.Fatalf("dial presence: %v", err)
	}
	// The first frame is always welcome; read it synchronously so room
	// assignment is known before the reader goroutine starts.
	rctx, rcancel := context.WithTimeout(env.ctx, 3*time.Second)
	_, data, err := conn.Read(rctx)
	rcancel()
	if err != nil {
		t.Fatalf("read welcome: %v", err)
	}
	var welcome struct {
		T    string `json:"t"`
		Line string `json:"line"`
	}
	if json.Unmarshal(data, &welcome) != nil || welcome.T != "welcome" {
		t.Fatalf("expected welcome frame, got %s", string(data))
	}
	cc := &chatTestConn{
		conn:   conn,
		line:   welcome.Line,
		chats:  make(chan chatTestFrame, 32),
		errs:   make(chan chatTestError, 16),
		peers:  make(chan []wsPeer, 16),
		closed: make(chan struct{}),
	}
	go func() {
		defer close(cc.closed)
		for {
			_, data, err := conn.Read(env.ctx)
			if err != nil {
				return
			}
			var raw struct {
				T       string          `json:"t"`
				Scope   string          `json:"scope"`
				Players []wsPeer        `json:"players"`
				Code    string          `json:"code"`
				Message json.RawMessage `json:"message"`
			}
			if json.Unmarshal(data, &raw) != nil {
				continue
			}
			switch raw.T {
			case "chat":
				var m chatTestMessage
				if json.Unmarshal(raw.Message, &m) == nil {
					cc.chats <- chatTestFrame{Scope: raw.Scope, Message: m, Raw: append([]byte(nil), raw.Message...)}
				}
			case "chat_error":
				var text string
				_ = json.Unmarshal(raw.Message, &text)
				cc.errs <- chatTestError{Code: raw.Code, Message: text}
			case "peers":
				select {
				case cc.peers <- raw.Players:
				default:
				}
			}
		}
	}()
	return cc
}

func (cc *chatTestConn) sendRaw(t *testing.T, env *testEnv, payload any) {
	t.Helper()
	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}
	wctx, cancel := context.WithTimeout(env.ctx, 2*time.Second)
	defer cancel()
	if err := cc.conn.Write(wctx, websocket.MessageText, raw); err != nil {
		t.Fatalf("write payload: %v", err)
	}
}

func (cc *chatTestConn) waitChat(t *testing.T, what string) chatTestFrame {
	t.Helper()
	select {
	case f := <-cc.chats:
		return f
	case <-time.After(2 * time.Second):
		t.Fatalf("timeout waiting for chat frame (%s)", what)
		return chatTestFrame{}
	}
}

func (cc *chatTestConn) waitErr(t *testing.T, what string) chatTestError {
	t.Helper()
	select {
	case e := <-cc.errs:
		return e
	case <-time.After(2 * time.Second):
		t.Fatalf("timeout waiting for chat_error (%s)", what)
		return chatTestError{}
	}
}

func (cc *chatTestConn) expectNoChat(t *testing.T, what string) {
	t.Helper()
	select {
	case f := <-cc.chats:
		t.Fatalf("unexpected chat frame (%s): %+v", what, f)
	case <-time.After(350 * time.Millisecond):
	}
}

func (cc *chatTestConn) waitPeersState(t *testing.T, wantIDs ...string) {
	t.Helper()
	deadline := time.After(3 * time.Second)
	for {
		select {
		case players := <-cc.peers:
			if len(wantIDs) == 0 {
				return
			}
			seen := make(map[string]bool, len(players))
			for _, p := range players {
				seen[p.ID] = true
			}
			ok := true
			for _, id := range wantIDs {
				if !seen[id] {
					ok = false
				}
			}
			if ok {
				return
			}
		case <-deadline:
			t.Fatalf("timeout waiting for peers state with %v", wantIDs)
			return
		}
	}
}

func chatTestCookie(t *testing.T, env *testEnv, c *http.Client) string {
	t.Helper()
	u, _ := url.Parse(env.base)
	for _, ck := range c.Jar.Cookies(u) {
		if ck.Name == "nc_sid" {
			return "nc_sid=" + ck.Value
		}
	}
	t.Fatal("missing nc_sid session cookie")
	return ""
}

func TestIntegrationChatChannels(t *testing.T) {
	env := newTestEnv(t)
	names := []string{"聊天甲", "聊天乙", "聊天丙", "聊天丁"}
	clients := make([]*http.Client, len(names))
	rids := make([]string, len(names))
	cookies := make([]string, len(names))
	for i, nick := range names {
		c := env.newClient(t)
		clients[i] = c
		r := env.register(t, c, fmt.Sprintf("chat_%d", i), nick, fmt.Sprintf("10.3.0.%d", i+1), nil)
		mustStatus(t, "register chat resident", r, 201)
		rids[i] = r.body["profile"].(map[string]any)["account"].(map[string]any)["id"].(string)
		cookies[i] = chatTestCookie(t, env, c)
	}
	a := dialChatTestConn(t, env, cookies[0])
	b := dialChatTestConn(t, env, cookies[1])
	c := dialChatTestConn(t, env, cookies[2])
	d := dialChatTestConn(t, env, cookies[3])
	all := []*chatTestConn{a, b, c, d}
	defer func() {
		for _, cc := range all {
			_ = cc.conn.Close(websocket.StatusNormalClosure, "")
		}
	}()
	for _, cc := range []*chatTestConn{a, b, c, d} {
		if cc.line != a.line {
			t.Fatalf("expected all chat clients on the same line, got %q vs %q", cc.line, a.line)
		}
	}

	// A and B stand 30 m apart, C stands 500 m from A, D reports no state.
	a.sendRaw(t, env, map[string]any{"t": "state", "x": 2350.0, "y": 0, "z": 1900.0, "yaw": 0.0, "anim": "idle"})
	b.sendRaw(t, env, map[string]any{"t": "state", "x": 2380.0, "y": 0, "z": 1900.0, "yaw": 0.0, "anim": "idle"})
	c.sendRaw(t, env, map[string]any{"t": "state", "x": 2350.0, "y": 0, "z": 2400.0, "yaw": 0.0, "anim": "idle"})
	a.waitPeersState(t, rids[1])
	b.waitPeersState(t, rids[0])
	c.waitPeersState(t)

	// 1. city chat from A reaches A (echo), B and C across the channel.
	a.sendRaw(t, env, map[string]any{"t": "chat", "scope": "city", "body": "  全城你好\n  大家好 "})
	fa := a.waitChat(t, "city echo to A")
	fb := b.waitChat(t, "city to B")
	fc := c.waitChat(t, "city to C")
	for _, f := range []chatTestFrame{fa, fb, fc} {
		if f.Scope != "city" || f.Message.Scope != "city" {
			t.Errorf("city frame scope = %q/%q, want city", f.Scope, f.Message.Scope)
		}
		if f.Message.Body != "全城你好 大家好" {
			t.Errorf("city body = %q, want normalized body", f.Message.Body)
		}
		if f.Message.From != rids[0] || f.Message.Nickname != "聊天甲" {
			t.Errorf("city sender = (%q, %q), want (%q, 聊天甲)", f.Message.From, f.Message.Nickname, rids[0])
		}
		if f.Message.ID == "" || f.Message.ID != fa.Message.ID || f.Message.At <= 0 {
			t.Errorf("city message id/at unexpected: id=%q at=%d", f.Message.ID, f.Message.At)
		}
		if !strings.Contains(string(f.Raw), `"uniform"`) {
			t.Errorf("chat message missing uniform field: %s", string(f.Raw))
		}
	}

	// 2. nearby chat from A reaches A and B but not C (same room, 500 m away).
	time.Sleep(1600 * time.Millisecond)
	a.sendRaw(t, env, map[string]any{"t": "chat", "scope": "nearby", "body": "附近你好"})
	na := a.waitChat(t, "nearby echo to A")
	nb := b.waitChat(t, "nearby to B")
	for _, f := range []chatTestFrame{na, nb} {
		if f.Scope != "nearby" || f.Message.Scope != "nearby" || f.Message.Body != "附近你好" {
			t.Errorf("nearby frame unexpected: scope=%q/%q body=%q", f.Scope, f.Message.Scope, f.Message.Body)
		}
	}
	c.expectNoChat(t, "nearby to far client C")

	// 3. sensitive word is rejected and reaches nobody.
	a.sendRaw(t, env, map[string]any{"t": "chat", "scope": "city", "body": "你这个 傻逼"})
	e := a.waitErr(t, "sensitive rejection")
	if e.Code != "sensitive" || e.Message != "消息包含敏感词" {
		t.Errorf("sensitive error = %+v, want sensitive/消息包含敏感词", e)
	}
	for name, cc := range map[string]*chatTestConn{"A": a, "B": b, "C": c} {
		cc.expectNoChat(t, "sensitive message must not broadcast to "+name)
	}

	// 4. invalid, empty and unknown-scope bodies are rejected with invalid_param.
	a.sendRaw(t, env, map[string]any{"t": "chat", "scope": "city", "body": "  \n\t "})
	a.sendRaw(t, env, map[string]any{"t": "chat", "scope": "city", "body": strings.Repeat("字", 81)})
	a.sendRaw(t, env, map[string]any{"t": "chat", "scope": "world", "body": "你好"})
	for _, what := range []string{"empty body", "overlong body", "unknown scope"} {
		e := a.waitErr(t, what)
		if e.Code != "invalid_param" {
			t.Errorf("%s error code = %q, want invalid_param", what, e.Code)
		}
	}
	a.expectNoChat(t, "invalid messages must not broadcast")

	// 5. sender without a state frame cannot use nearby chat.
	d.sendRaw(t, env, map[string]any{"t": "chat", "scope": "nearby", "body": "我还没定位"})
	e = d.waitErr(t, "nearby without state")
	if e.Code != "not_ready" {
		t.Errorf("not_ready error code = %q, want not_ready", e.Code)
	}
	a.expectNoChat(t, "not_ready nearby must not broadcast")
	b.expectNoChat(t, "not_ready nearby must not broadcast")
	c.expectNoChat(t, "not_ready nearby must not broadcast")

	// 6. two rapid messages: first accepted, second rate limited.
	time.Sleep(1600 * time.Millisecond)
	a.sendRaw(t, env, map[string]any{"t": "chat", "scope": "city", "body": "第一条"})
	a.sendRaw(t, env, map[string]any{"t": "chat", "scope": "city", "body": "第二条"})
	rapid := a.waitChat(t, "first rapid message echo")
	if rapid.Message.Body != "第一条" {
		t.Errorf("first rapid message body = %q, want 第一条", rapid.Message.Body)
	}
	e = a.waitErr(t, "second rapid message")
	if e.Code != "rate_limited" || e.Message != "发送太快了，稍等一下" {
		t.Errorf("rate limit error = %+v, want rate_limited/发送太快了，稍等一下", e)
	}
	for name, cc := range map[string]*chatTestConn{"B": b, "C": c} {
		f := cc.waitChat(t, "first rapid message to "+name)
		if f.Message.Body != "第一条" {
			t.Errorf("first rapid broadcast to %s body = %q, want 第一条", name, f.Message.Body)
		}
		cc.expectNoChat(t, "rate limited message must not broadcast to "+name)
	}

	// 7. admin chat_enabled=false disables city/nearby channels and DMs across lines.
	admin := env.newClient(t)
	r := env.call(t, admin, "POST", "/admin/api/v1/auth/login", map[string]any{"username": "admin", "password": "Admin12345"}, nil)
	mustStatus(t, "admin login chat toggle", r, 200)
	r = env.call(t, admin, "PUT", "/admin/api/v1/flags/chat_enabled", map[string]any{"value": false}, nil)
	mustStatus(t, "disable chat", r, 200)
	time.Sleep(1600 * time.Millisecond)
	a.sendRaw(t, env, map[string]any{"t": "chat", "scope": "city", "body": "关聊天测试"})
	e = a.waitErr(t, "chat disabled city")
	if e.Code != "chat_disabled" {
		t.Errorf("chat disabled error = %+v, want chat_disabled", e)
	}
	b.expectNoChat(t, "disabled chat must not broadcast")
	r = env.call(t, clients[0], "POST", "/api/v1/social/messages", map[string]any{"to_id": rids[1], "body": "私信测试"}, nil)
	if r.status != 403 || r.body["code"] != "chat_disabled" {
		t.Errorf("dm while chat disabled = %d %s, want 403 chat_disabled", r.status, r.raw)
	}
	r = env.call(t, admin, "PUT", "/admin/api/v1/flags/chat_enabled", map[string]any{"value": true}, nil)
	mustStatus(t, "re-enable chat", r, 200)
	a.sendRaw(t, env, map[string]any{"t": "chat", "scope": "city", "body": "恢复聊天"})
	restored := a.waitChat(t, "chat restored echo")
	if restored.Message.Body != "恢复聊天" {
		t.Errorf("restored message body = %q, want 恢复聊天", restored.Message.Body)
	}
}

func TestIntegrationMaintenance(t *testing.T) {
	env := newTestEnv(t)
	admin := env.newClient(t)
	resident := env.newClient(t)
	r := env.register(t, resident, "maint_user_01", "维护测试", "10.5.0.1", nil)
	mustStatus(t, "register maintenance resident", r, 201)
	cookie := chatTestCookie(t, env, resident)

	r = env.call(t, admin, "POST", "/admin/api/v1/auth/login", map[string]any{"username": "admin", "password": "Admin12345"}, nil)
	mustStatus(t, "admin login maintenance", r, 200)

	r = env.call(t, admin, "GET", "/admin/api/v1/flags", nil, nil)
	mustStatus(t, "admin flags before maintenance", r, 200)
	if v, ok := r.body["flags"].(map[string]any)["maintenance_mode"].(bool); !ok || v {
		t.Fatalf("maintenance_mode initial flag = %v (present=%v), want false", r.body["flags"].(map[string]any)["maintenance_mode"], ok)
	}
	r = env.call(t, resident, "GET", "/api/v1/meta", nil, nil)
	mustStatus(t, "meta before maintenance", r, 200)
	if r.body["maintenance"] != false {
		t.Fatalf("meta maintenance before switch = %v, want false", r.body["maintenance"])
	}

	r = env.call(t, admin, "PUT", "/admin/api/v1/flags/maintenance_mode", map[string]any{"value": true}, nil)
	mustStatus(t, "enable maintenance", r, 200)

	r = env.call(t, resident, "GET", "/api/v1/meta", nil, nil)
	mustStatus(t, "meta during maintenance", r, 200)
	if r.body["maintenance"] != true {
		t.Fatalf("meta maintenance during switch = %v, want true", r.body["maintenance"])
	}

	r = env.call(t, resident, "GET", "/api/v1/leaderboards", nil, nil)
	if r.status != 503 || r.body["code"] != "maintenance" || r.body["message"] != "城市正在维护，请稍后刷新" {
		t.Fatalf("leaderboards during maintenance = %d %s, want 503 maintenance", r.status, r.raw)
	}
	if got := r.headers.Get("Retry-After"); got != "60" {
		t.Errorf("leaderboards Retry-After = %q, want 60", got)
	}
	if rid, _ := r.body["request_id"].(string); rid == "" {
		t.Errorf("maintenance response missing request_id: %s", r.raw)
	}

	r = env.call(t, resident, "POST", "/api/v1/auth/login", map[string]any{"username": "maint_user_01", "password": "Test12345"}, nil)
	if r.status != 503 || r.body["code"] != "maintenance" {
		t.Errorf("login during maintenance = %d %s, want 503 maintenance", r.status, r.raw)
	}

	// Client error reporting stays open so crashes during maintenance are still captured.
	r = env.call(t, resident, "POST", "/api/v1/client-errors", map[string]any{"message": "maintenance probe"}, nil)
	mustStatus(t, "client errors during maintenance", r, 204)

	wsURL := "ws" + strings.TrimPrefix(env.base, "http") + "/ws/v1/presence"
	dctx, dcancel := context.WithTimeout(env.ctx, 5*time.Second)
	conn, resp, err := websocket.Dial(dctx, wsURL, &websocket.DialOptions{HTTPHeader: http.Header{"Cookie": {cookie}}})
	dcancel()
	if conn != nil {
		_ = conn.Close(websocket.StatusNormalClosure, "")
	}
	if err == nil {
		t.Fatal("presence dial succeeded during maintenance")
	}
	if resp == nil {
		t.Fatalf("presence dial maintenance response missing: %v", err)
	}
	if resp.StatusCode != http.StatusServiceUnavailable {
		t.Errorf("presence dial during maintenance status = %d, want 503", resp.StatusCode)
	}
	if got := resp.Header.Get("Retry-After"); got != "60" {
		t.Errorf("presence dial Retry-After = %q, want 60", got)
	}
	_ = resp.Body.Close()

	r = env.call(t, admin, "GET", "/admin/api/v1/flags", nil, nil)
	mustStatus(t, "admin flags during maintenance", r, 200)
	if enabled, _ := r.body["flags"].(map[string]any)["maintenance_mode"].(bool); !enabled {
		t.Fatalf("admin flags during maintenance = %s, want maintenance_mode true", r.raw)
	}

	r = env.call(t, admin, "PUT", "/admin/api/v1/flags/maintenance_mode", map[string]any{"value": false}, nil)
	mustStatus(t, "disable maintenance", r, 200)

	r = env.call(t, resident, "GET", "/api/v1/leaderboards", nil, nil)
	mustStatus(t, "leaderboards after maintenance", r, 200)
	r = env.call(t, resident, "GET", "/api/v1/meta", nil, nil)
	mustStatus(t, "meta after maintenance", r, 200)
	if r.body["maintenance"] != false {
		t.Fatalf("meta maintenance after switch = %v, want false", r.body["maintenance"])
	}
}
