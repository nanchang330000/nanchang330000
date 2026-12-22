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
	if bal := r.body["wallet"].(map[string]any)["balance"].(float64); bal != 820 {
		t.Errorf("balance after decor purchase = %v want 820", bal)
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
	if bal := r.body["wallet"].(map[string]any)["balance"].(float64); bal != 820 {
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

	// riddle minigame completes q_riddle on first play: 18 base + 10 quest
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{"game_id": "mg_riddle"}, nil)
	mustStatus(t, "riddle session", r, 200)
	rsID := r.body["session_id"].(string)
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions/"+rsID+"/submit", map[string]any{"score": 100, "steps": []any{}}, nil)
	mustStatus(t, "riddle submit", r, 200)
	if r.body["grade"] != "S" || r.body["base_reward"].(float64) != 18 || r.body["reward"].(float64) != 28 || r.body["quest_completed"] != "q_riddle" {
		t.Errorf("riddle submit unexpected: %s", r.raw)
	}

	// fishing minigame completes q_fishing on first play: 20 base (hotspot x1.5 19:00-23:00) + 10 quest
	wantFishing := 30.0
	if h := time.Now().In(cst).Hour(); h >= 19 && h < 23 {
		wantFishing = 40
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
	if bal := r.body["profile"].(map[string]any)["wallet"].(map[string]any)["balance"].(float64); bal != 60 {
		t.Errorf("merged balance = %v want 60", bal)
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
	if bal := r.body["wallet"].(map[string]any)["balance"].(float64); bal != 60 {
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
	if bal := r.body["wallet"].(map[string]any)["balance"].(float64); bal != 5 {
		t.Fatalf("balance after first discovery = %v want 5", bal)
	}
	// A repeat under a different Idempotency-Key is a duplicate and pays nothing.
	r = env.call(t, a, "POST", "/api/v1/journal/discoveries", map[string]any{"spot_id": first}, map[string]string{"Idempotency-Key": "j2"})
	mustStatus(t, "repeat discovery", r, 200)
	if r.body["discovered"] != true || r.body["duplicate"] != true || r.body["reward"].(float64) != 0 ||
		r.body["wallet"].(map[string]any)["balance"].(float64) != 5 {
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
		r.body["wallet"].(map[string]any)["balance"].(float64) != 10 {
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
