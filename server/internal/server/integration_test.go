//go:build integration

package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"online-nanchang/server/internal/config"
	"online-nanchang/server/internal/content"
	"online-nanchang/server/migrations"
)

type wsPeer struct {
	ID       string `json:"id"`
	Nickname string `json:"nickname"`
}

type testEnv struct {
	srv  *Server
	http *httptest.Server
	base string
	pool *pgxpool.Pool
	rdb  *redis.Client
	cfg  config.Config
	ctx  context.Context
	pack *content.Pack
}

func newTestEnv(t *testing.T) *testEnv {
	t.Helper()
	dbURL := os.Getenv("TEST_DATABASE_URL")
	redisAddr := os.Getenv("TEST_REDIS_ADDR")
	if dbURL == "" || redisAddr == "" {
		t.Skip("TEST_DATABASE_URL / TEST_REDIS_ADDR not set; run via make test-integration")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	if err := pool.Ping(ctx); err != nil {
		t.Fatalf("ping pg: %v", err)
	}
	rdb := redis.NewClient(&redis.Options{Addr: redisAddr})
	if err := rdb.Ping(ctx).Err(); err != nil {
		t.Fatalf("ping redis: %v", err)
	}
	if _, err := pool.Exec(ctx, `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`); err != nil {
		t.Fatalf("reset schema: %v", err)
	}
	entries, err := migrations.Files.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	names := []string{}
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".sql") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	for _, name := range names {
		raw, err := migrations.Files.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, string(raw)); err != nil {
			t.Fatalf("migration %s: %v", name, err)
		}
	}
	for _, key := range []string{"presence_enabled", "fountain_event_enabled", "flag_ceremony_enabled", "fireworks_enabled", "dignity_mode_enabled"} {
		if _, err := pool.Exec(ctx, `INSERT INTO feature_flags (key, value) VALUES ($1, 'true'::jsonb)`, key); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := pool.Exec(ctx, `INSERT INTO feature_flags (key, value) VALUES ('invite_required', 'false'::jsonb), ('content_safety_api', 'false'::jsonb)`); err != nil {
		t.Fatal(err)
	}
	adminHash, err := hashPassword("Admin12345")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO admin_users (id, username, password_hash) VALUES (gen_random_uuid(), 'admin', $1)`, adminHash); err != nil {
		t.Fatal(err)
	}
	pack, err := content.Load(filepath.Join("..", "..", "..", "content", "content.json"))
	if err != nil {
		t.Fatalf("content: %v", err)
	}
	cfg := config.Config{SessionSecret: "integration-secret", ContentPath: "content/content.json", AdminUsername: "admin", AdminPassword: "Admin12345"}
	s := New(cfg, pool, rdb, pack, "testworld")
	hs := httptest.NewServer(s.Router())
	env := &testEnv{srv: s, http: hs, base: hs.URL, pool: pool, rdb: rdb, cfg: cfg, ctx: ctx, pack: pack}
	t.Cleanup(func() {
		hs.Close()
		pool.Close()
		_ = rdb.Close()
	})
	return env
}

type httpResult struct {
	status  int
	body    map[string]any
	raw     string
	headers http.Header
}

func (e *testEnv) newClient(t *testing.T) *http.Client {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	return &http.Client{Jar: jar, Timeout: 20 * time.Second}
}

func (e *testEnv) call(t *testing.T, c *http.Client, method, path string, body any, headers map[string]string) httpResult {
	t.Helper()
	var rdr io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rdr = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, e.base+path, rdr)
	if err != nil {
		t.Fatal(err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := c.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	out := httpResult{status: resp.StatusCode, raw: string(raw), headers: resp.Header}
	_ = json.Unmarshal(raw, &out.body)
	return out
}

func (e *testEnv) register(t *testing.T, c *http.Client, username, nickname, ip string, extra map[string]any) httpResult {
	t.Helper()
	payload := map[string]any{"username": username, "password": "Test12345", "nickname": nickname}
	for k, v := range extra {
		payload[k] = v
	}
	return e.call(t, c, "POST", "/api/v1/auth/register", payload, map[string]string{"X-Forwarded-For": ip})
}

func mustStatus(t *testing.T, name string, r httpResult, want int) {
	t.Helper()
	if r.status != want {
		t.Fatalf("%s: status %d want %d body=%s", name, r.status, want, r.raw)
	}
}

func TestIntegrationFullFlow(t *testing.T) {
	env := newTestEnv(t)
	anon := env.newClient(t)

	r := env.call(t, anon, "GET", "/api/v1/meta", nil, nil)
	mustStatus(t, "meta", r, 200)
	if r.body["world_version"] != "testworld" {
		t.Errorf("meta world_version = %v", r.body["world_version"])
	}
	if flags, ok := r.body["flags"].(map[string]any); !ok || flags["presence_enabled"] != true {
		t.Errorf("meta flags missing presence_enabled: %v", r.body["flags"])
	}
	r = env.call(t, anon, "POST", "/api/v1/guest", nil, nil)
	mustStatus(t, "guest", r, 201)
	guestToken, _ := r.body["guest_token"].(string)
	if guestToken == "" {
		t.Fatal("empty guest token")
	}

	a := env.newClient(t)
	r = env.register(t, a, "alice_01", "南昌小艾", "10.0.0.1", map[string]any{
		"guest_token":    guestToken,
		"guest_progress": map[string]any{"balance": 60, "quests": []string{"q_downstairs"}, "stamps": []string{"stamp_qiushui"}, "best_score": 50},
	})
	mustStatus(t, "register", r, 201)
	profile := r.body["profile"].(map[string]any)
	resident := profile["resident"].(map[string]any)
	rno, _ := resident["resident_no"].(string)
	if len(rno) != 15 || !luhnValid(rno) {
		t.Errorf("resident_no %q invalid", rno)
	}
	if bal := profile["wallet"].(map[string]any)["balance"].(float64); bal != 260 {
		t.Errorf("guest merge + signup balance = %v, want 260", bal)
	}
	stamps := fmt.Sprint(profile["stamps"])
	if !strings.Contains(stamps, "stamp_qiushui") {
		t.Errorf("guest stamps not merged: %v", profile["stamps"])
	}
	accountID := profile["account"].(map[string]any)["id"].(string)

	// duplicate username rejected case-insensitively
	r = env.register(t, env.newClient(t), "ALICE_01", "另一个人", "10.0.0.2", nil)
	if r.status != 409 || r.body["code"] != "username_taken" {
		t.Errorf("duplicate username: %d %s", r.status, r.raw)
	}
	// bad nickname rejected
	r = env.register(t, env.newClient(t), "badnick_1", "<script>", "10.0.0.3", nil)
	if r.status != 409 || r.body["code"] != "nickname_invalid" {
		t.Errorf("bad nickname: %d %s", r.status, r.raw)
	}

	// save revision flow
	save := profile["save"].(map[string]any)
	rev := int64(save["revision"].(float64))
	state := save["state"].(map[string]any)
	r = env.call(t, a, "POST", "/api/v1/save", map[string]any{"base_revision": rev, "state": state}, nil)
	mustStatus(t, "save ok", r, 200)
	if int64(r.body["revision"].(float64)) != rev+1 {
		t.Errorf("save revision = %v want %d", r.body["revision"], rev+1)
	}
	r = env.call(t, a, "POST", "/api/v1/save", map[string]any{"base_revision": rev, "state": state}, nil)
	if r.status != 409 || r.body["code"] != "revision_conflict" || r.body["save"] == nil {
		t.Errorf("save conflict: %d %s", r.status, r.raw)
	}
	// client cannot set unowned vehicle
	badState := fmt.Sprintf(`{"schema_version":1,"tutorial":{"step":"x","seen_hints":[]},"home":{"apartment_id":"apt_1802"},"inventory":{"vehicles":["vh_hongcheng_car"],"uniforms":[],"apartments":["apt_1802"],"active_vehicle":"vh_hongcheng_car","active_uniform":null},"settings":{}}`)
	r = env.call(t, a, "POST", "/api/v1/save", map[string]any{"base_revision": rev + 1, "state": json.RawMessage(badState)}, nil)
	if r.status != 400 {
		t.Errorf("unowned vehicle save should be 400, got %d %s", r.status, r.raw)
	}
	// picking a school uniform in the save syncs residents.uniform_id (alumni board)
	state["inventory"].(map[string]any)["active_uniform"] = "uniform_ncu"
	r = env.call(t, a, "POST", "/api/v1/save", map[string]any{"base_revision": rev + 1, "state": state}, nil)
	mustStatus(t, "save uniform", r, 200)
	// 母校打卡: first check-in rewards coins, repeats are idempotent
	r = env.call(t, a, "POST", "/api/v1/alumni/checkins", map[string]any{"uniform_id": "uniform_ncu"}, nil)
	mustStatus(t, "alumni checkin", r, 200)
	if r.body["duplicate"] != false || r.body["reward"].(float64) != 5 || r.body["school_name"] != "南昌大学" {
		t.Errorf("alumni checkin unexpected: %s", r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/alumni/checkins", map[string]any{"uniform_id": "uniform_ncu"}, nil)
	if r.status != 200 || r.body["duplicate"] != true || r.body["reward"].(float64) != 0 {
		t.Errorf("alumni checkin duplicate unexpected: %d %s", r.status, r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/alumni/checkins", map[string]any{"uniform_id": "uniform_nope"}, nil)
	if r.status != 400 || r.body["code"] != "invalid_param" {
		t.Errorf("unknown uniform checkin: %d %s", r.status, r.raw)
	}

	// quests
	r = env.call(t, a, "POST", "/api/v1/quests/q_downstairs/complete", nil, map[string]string{"Idempotency-Key": "q1"})
	mustStatus(t, "downstairs", r, 200)
	if r.body["completed"] != false {
		t.Errorf("q_downstairs should already be merged done: %v", r.body)
	}
	r = env.call(t, a, "POST", "/api/v1/quests/q_metro/complete", nil, nil)
	if r.status != 409 || r.body["code"] != "quest_not_client_completable" {
		t.Errorf("quest guard: %d %s", r.status, r.raw)
	}

	// minigame
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{"game_id": "mg_breakfast"}, nil)
	mustStatus(t, "minigame session", r, 200)
	sessionID := r.body["session_id"].(string)
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions/"+sessionID+"/submit", map[string]any{"score": 95, "steps": []any{}}, nil)
	mustStatus(t, "minigame submit", r, 200)
	if r.body["grade"] != "S" || r.body["reward"].(float64) != 45 || r.body["quest_completed"] != "q_breakfast" {
		t.Errorf("minigame result unexpected: %s", r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions/"+sessionID+"/submit", map[string]any{"score": 95, "steps": []any{}}, nil)
	if r.status != 409 || r.body["code"] != "already_completed" {
		t.Errorf("minigame double submit: %d %s", r.status, r.raw)
	}
	// night market stall minigame: no breakfast quest, hotspot multiplies 20 -> 30
	stallReward := 20.0
	if h := time.Now().In(cst).Hour(); h >= 20 && h < 23 {
		stallReward = 30
	}
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{"game_id": "mg_stall"}, nil)
	mustStatus(t, "stall session", r, 200)
	stallSession := r.body["session_id"].(string)
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions/"+stallSession+"/submit", map[string]any{"score": 95, "steps": []any{}}, nil)
	mustStatus(t, "stall submit", r, 200)
	if r.body["game_id"] != "mg_stall" || r.body["base_reward"].(float64) != 20 || r.body["quest_completed"] != nil {
		t.Errorf("stall result unexpected: %s", r.raw)
	}
	if r.body["reward"].(float64) != stallReward {
		t.Errorf("stall reward = %v want %v: %s", r.body["reward"], stallReward, r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{"game_id": "mg_nope"}, nil)
	if r.status != 400 || r.body["code"] != "invalid_param" {
		t.Errorf("unknown game: %d %s", r.status, r.raw)
	}

	// metro ride
	r = env.call(t, a, "POST", "/api/v1/metro/rides", map[string]any{"from_station": "ms_qiushui", "to_station": "ms_tengwangge"}, nil)
	mustStatus(t, "metro start", r, 200)
	rideID := r.body["ride_id"].(string)
	r = env.call(t, a, "POST", "/api/v1/metro/rides/"+rideID+"/complete", nil, nil)
	if r.status != 409 || r.body["code"] != "ride_too_short" {
		t.Errorf("metro too short: %d %s", r.status, r.raw)
	}
	// river cruise starts in parallel and shares the same 15s wait
	r = env.call(t, a, "POST", "/api/v1/cruises/rides", map[string]any{"from_dock": "dock_tengwangge", "to_dock": "dock_qiushui"}, nil)
	mustStatus(t, "cruise start", r, 200)
	cruiseID := r.body["ride_id"].(string)
	if r.body["duration_s"].(float64) != 28 || r.body["min_complete_after_s"].(float64) != 15 {
		t.Errorf("cruise start payload unexpected: %s", r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/cruises/rides/"+cruiseID+"/complete", nil, nil)
	if r.status != 409 || r.body["code"] != "ride_too_short" {
		t.Errorf("cruise too short: %d %s", r.status, r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/cruises/rides", map[string]any{"from_dock": "dock_tengwangge", "to_dock": "dock_tengwangge"}, nil)
	if r.status != 400 || r.body["code"] != "invalid_param" {
		t.Errorf("same-dock cruise should be 400: %d %s", r.status, r.raw)
	}
	time.Sleep(15300 * time.Millisecond)
	r = env.call(t, a, "POST", "/api/v1/metro/rides/"+rideID+"/complete", nil, map[string]string{"Idempotency-Key": "ride1"})
	mustStatus(t, "metro complete", r, 200)
	if r.body["quest_completed"] != "q_metro" || r.body["exit"].(map[string]any)["station_id"] != "ms_tengwangge" {
		t.Errorf("metro result unexpected: %s", r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/cruises/rides/"+cruiseID+"/complete", nil, map[string]string{"Idempotency-Key": "cruise1"})
	mustStatus(t, "cruise complete", r, 200)
	if r.body["completed"] != true || r.body["daily_first"] != true || r.body["reward"].(float64) != 10 ||
		r.body["exit"].(map[string]any)["dock_id"] != "dock_qiushui" {
		t.Errorf("cruise result unexpected: %s", r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/cruises/rides/"+cruiseID+"/complete", nil, map[string]string{"Idempotency-Key": "cruise1b"})
	if r.status != 200 || r.body["duplicate"] != true || r.body["reward"].(float64) != 0 {
		t.Errorf("cruise duplicate unexpected: %d %s", r.status, r.raw)
	}

	// stamps + poem
	r = env.call(t, a, "POST", "/api/v1/stamps/stamp_bridge_bayi", map[string]any{"source": "crossing"}, map[string]string{"Idempotency-Key": "st1"})
	mustStatus(t, "stamp", r, 200)
	if r.body["granted"] != true || r.body["reward"].(float64) != 70 || r.body["quest_completed"] != "q_first_stamp" {
		t.Errorf("stamp result unexpected: %s", r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/stamps/stamp_bridge_bayi", map[string]any{"source": "crossing"}, map[string]string{"Idempotency-Key": "st2"})
	if r.status != 200 || r.body["granted"] != false || r.body["reward"].(float64) != 0 {
		t.Errorf("stamp idempotent failed: %s", r.raw)
	}
	r = env.call(t, a, "POST", "/api/v1/stamps/stamp_tengwangge", nil, nil)
	if r.status != 400 || r.body["code"] != "stamp_not_client_grantable" {
		t.Errorf("poem stamp via client endpoint: %d %s", r.status, r.raw)
	}

	// leaderboards: public board without auth, me ranks with session
	r = env.call(t, anon, "GET", "/api/v1/leaderboards", nil, nil)
	mustStatus(t, "leaderboards public", r, 200)
	if r.body["bridges"] == nil || r.body["breakfast"] == nil || r.body["fishing"] == nil || r.body["riddle"] == nil || r.body["alumni"] == nil {
		t.Errorf("leaderboards missing sections: %s", r.raw)
	}
	r = env.call(t, a, "GET", "/api/v1/leaderboards", nil, nil)
	mustStatus(t, "leaderboards me", r, 200)
	bf := r.body["breakfast"].(map[string]any)
	bfMe := bf["me"].(map[string]any)
	if bfMe["value"].(float64) != 95 || bfMe["rank"].(float64) < 1 {
		t.Errorf("breakfast me unexpected: %v", bfMe)
	}
	bfEntries := bf["entries"].([]any)
	if len(bfEntries) == 0 || bfEntries[0].(map[string]any)["nickname"] != "南昌小艾" {
		t.Errorf("breakfast entries unexpected: %v", bfEntries)
	}
	brMe := r.body["bridges"].(map[string]any)["me"].(map[string]any)
	if brMe["value"].(float64) < 1 || brMe["rank"].(float64) < 1 {
		t.Errorf("bridges me unexpected: %v", brMe)
	}
	al := r.body["alumni"].(map[string]any)
	alEntries := al["entries"].([]any)
	if len(alEntries) == 0 {
		t.Fatalf("alumni entries empty: %s", r.raw)
	}
	top := alEntries[0].(map[string]any)
	if top["uniform_id"] != "uniform_ncu" || top["school_name"] != "南昌大学" || top["value"].(float64) != 1 {
		t.Errorf("alumni top unexpected: %v", top)
	}
	alMe := al["me"].(map[string]any)
	if alMe["rank"].(float64) != 1 || alMe["uniform_id"] != "uniform_ncu" {
		t.Errorf("alumni me unexpected: %v", alMe)
	}
	r = env.call(t, a, "POST", "/api/v1/landmarks/tengwangge/poem", map[string]any{"answers": []int{0, 0, 0}}, nil)
	mustStatus(t, "poem pass", r, 200)
	if r.body["passed"] != true || r.body["stamp_granted"] != true || r.body["reward"].(float64) != 20 {
		t.Errorf("poem pass unexpected: %s", r.raw)
	}
	time.Sleep(1100 * time.Millisecond)
	r = env.call(t, a, "POST", "/api/v1/landmarks/tengwangge/poem", map[string]any{"answers": []int{1, 1, 1}}, nil)
	if r.status != 200 || r.body["passed"] != false || r.body["stamp_granted"] != false {
		t.Errorf("poem fail unexpected: %s", r.raw)
	}

	// shop insufficient funds
	r = env.call(t, a, "POST", "/api/v1/shop/purchase", map[string]any{"item_id": "vh_hongcheng_car"}, map[string]string{"Idempotency-Key": "buy1"})
	if r.status != 409 || r.body["code"] != "insufficient_funds" {
		t.Errorf("purchase insufficient: %d %s", r.status, r.raw)
	}

	// fountain outside window (or granted inside window)
	fountainReward := 0.0
	r = env.call(t, a, "POST", "/api/v1/events/fountain/attend", nil, nil)
	if r.status != 200 && r.status != 409 {
		t.Errorf("fountain attend status %d", r.status)
	}
	if r.status == 200 && r.body["granted"] == true {
		fountainReward = r.body["reward"].(float64)
	}
	// weekend fireworks via the generic event route (200 inside Sat 20:30-20:35 CST, else 409)
	fireworksReward := 0.0
	r = env.call(t, a, "POST", "/api/v1/events/fireworks/attend", nil, nil)
	if r.status != 200 && r.status != 409 {
		t.Errorf("fireworks attend status %d: %s", r.status, r.raw)
	}
	if r.status == 200 && r.body["granted"] == true {
		fireworksReward = r.body["reward"].(float64)
	}
	r = env.call(t, a, "POST", "/api/v1/events/ev_flag_weekend/attend", nil, nil)
	if r.status != 400 || r.body["code"] != "invalid_param" {
		t.Errorf("flag event attend should be 400: %d %s", r.status, r.raw)
	}

	// profile consistency after actions
	r = env.call(t, a, "GET", "/api/v1/me", nil, nil)
	mustStatus(t, "me", r, 200)
	me := r.body
	wantBalance := 450 + stallReward + fountainReward + fireworksReward
	if bal := me["wallet"].(map[string]any)["balance"].(float64); bal != wantBalance {
		t.Errorf("final balance = %v want %v (200signup+60merge+45+stall+40+10cruise+70+20+5checkin+events)", bal, wantBalance)
	}
	if !strings.Contains(fmt.Sprint(me["alumni_checkins"]), "uniform_ncu") {
		t.Errorf("me alumni_checkins missing uniform_ncu: %v", me["alumni_checkins"])
	}

	// second player, report flow
	b := env.newClient(t)
	r = env.register(t, b, "bob_01", "南昌小博", "10.0.0.4", nil)
	mustStatus(t, "register bob", r, 201)
	bobID := r.body["profile"].(map[string]any)["account"].(map[string]any)["id"].(string)
	r = env.call(t, a, "POST", "/api/v1/reports", map[string]any{"target_player_id": bobID, "reason": "nickname", "detail": "自动测试举报"}, nil)
	mustStatus(t, "report", r, 201)
	reportID := r.body["report_id"].(string)
	r = env.call(t, a, "POST", "/api/v1/reports", map[string]any{"target_player_id": bobID, "reason": "other", "detail": "重复举报"}, nil)
	if r.status != 200 || r.body["duplicate"] != true || r.body["report_id"] != reportID {
		t.Errorf("report dedup: %d %s", r.status, r.raw)
	}

	// analytics dedupe + client errors
	r = env.call(t, anon, "POST", "/api/v1/analytics/events", map[string]any{"anon_id": "anon-it", "events": []map[string]any{
		{"event_id": "ev-it-1", "name": "boot_ready", "client_ts": time.Now().UTC().Format(time.RFC3339), "props": map[string]any{"load_ms": 1234}},
		{"event_id": "ev-it-1", "name": "boot_ready", "client_ts": time.Now().UTC().Format(time.RFC3339), "props": map[string]any{"load_ms": 1234}},
	}}, nil)
	mustStatus(t, "analytics", r, 200)
	if r.body["accepted"].(float64) != 1 || r.body["duplicates"].(float64) != 1 {
		t.Errorf("analytics dedupe: %s", r.raw)
	}
	r = env.call(t, anon, "POST", "/api/v1/client-errors", map[string]any{"message": "integration test error", "stack": "stack", "app_build": "test", "world_version": "testworld"}, nil)
	mustStatus(t, "client-errors", r, 204)

	// admin flow
	admin := env.newClient(t)
	r = env.call(t, admin, "POST", "/admin/api/v1/auth/login", map[string]any{"username": "admin", "password": "Admin12345"}, nil)
	mustStatus(t, "admin login", r, 200)
	r = env.call(t, a, "GET", "/admin/api/v1/reports", nil, nil)
	if r.status != 401 {
		t.Errorf("resident using admin endpoint should be 401, got %d", r.status)
	}
	r = env.call(t, admin, "GET", "/admin/api/v1/reports?status=open", nil, nil)
	mustStatus(t, "admin reports", r, 200)
	if !strings.Contains(r.raw, reportID) {
		t.Errorf("report %s not in admin list", reportID)
	}
	r = env.call(t, admin, "POST", "/admin/api/v1/reports/"+reportID+"/resolve", map[string]any{"action": "ban", "note": "测试封禁"}, nil)
	mustStatus(t, "resolve ban", r, 200)
	r = env.call(t, b, "GET", "/api/v1/me", nil, nil)
	if r.status != 401 && r.status != 403 {
		t.Errorf("banned session should be rejected, got %d", r.status)
	}
	b2 := env.newClient(t)
	r = env.call(t, b2, "POST", "/api/v1/auth/login", map[string]any{"username": "bob_01", "password": "Test12345"}, nil)
	if r.status != 403 || r.body["code"] != "account_banned" {
		t.Errorf("banned login should be 403 account_banned: %d %s", r.status, r.raw)
	}
	r = env.call(t, admin, "GET", "/admin/api/v1/players/"+bobID, nil, nil)
	mustStatus(t, "player detail", r, 200)
	var sanctionID string
	for _, s := range r.body["sanctions"].([]any) {
		sm := s.(map[string]any)
		if sm["lifted_at"] == nil && sm["type"] == "ban" {
			sanctionID = sm["id"].(string)
		}
	}
	if sanctionID == "" {
		t.Fatal("ban sanction not found")
	}
	r = env.call(t, admin, "POST", "/admin/api/v1/players/"+bobID+"/sanctions/"+sanctionID+"/lift", nil, nil)
	mustStatus(t, "lift", r, 200)
	r = env.call(t, b2, "POST", "/api/v1/auth/login", map[string]any{"username": "bob_01", "password": "Test12345"}, nil)
	mustStatus(t, "login after lift", r, 200)

	// rollback save for alice to revision 1
	r = env.call(t, admin, "POST", "/admin/api/v1/players/"+accountID+"/rollback", map[string]any{"revision": 1}, nil)
	mustStatus(t, "rollback", r, 200)
	r = env.call(t, a, "GET", "/api/v1/me", nil, nil)
	mustStatus(t, "me after rollback", r, 200)
	if r.body["wallet"].(map[string]any)["balance"].(float64) != wantBalance {
		t.Errorf("rollback must not change wallet: %v want %v", r.body["wallet"], wantBalance)
	}
	if r.body["save"].(map[string]any)["revision"].(float64) != float64(rev+3) {
		t.Errorf("save revision after rollback = %v want %d", r.body["save"].(map[string]any)["revision"], rev+3)
	}

	// flags, errors, invites, gates
	r = env.call(t, admin, "PUT", "/admin/api/v1/flags/presence_enabled", map[string]any{"value": true}, nil)
	mustStatus(t, "set flag", r, 200)
	r = env.call(t, admin, "GET", "/admin/api/v1/errors", nil, nil)
	mustStatus(t, "errors", r, 200)
	if !strings.Contains(r.raw, "integration test error") {
		t.Errorf("client error not aggregated: %s", r.raw)
	}
	r = env.call(t, admin, "POST", "/admin/api/v1/invites", map[string]any{"max_uses": 5}, nil)
	mustStatus(t, "invite create", r, 201)
	code := r.body["code"].(string)
	r = env.call(t, admin, "DELETE", "/admin/api/v1/invites/"+code, nil, nil)
	mustStatus(t, "invite revoke", r, 204)
	r = env.call(t, admin, "GET", "/admin/api/v1/metrics/gates", nil, nil)
	mustStatus(t, "gates", r, 200)
	if r.body["registrations"].(float64) < 2 {
		t.Errorf("gates registrations = %v", r.body["registrations"])
	}

	// logout invalidates session
	r = env.call(t, a, "POST", "/api/v1/auth/logout", nil, nil)
	mustStatus(t, "logout", r, 204)
	r = env.call(t, a, "GET", "/api/v1/me", nil, nil)
	mustStatus(t, "me after logout", r, 401)
}

func TestPresenceBots(t *testing.T) {
	env := newTestEnv(t)
	const bots = 50
	cookies := make([]string, 0, bots+1)
	for i := 0; i < bots+1; i++ {
		c := env.newClient(t)
		ip := fmt.Sprintf("10.1.%d.%d", i/200, i%200+1)
		r := env.register(t, c, fmt.Sprintf("bot_%03d", i), fmt.Sprintf("居民%03d", i), ip, nil)
		if r.status != 201 {
			t.Fatalf("register bot %d: %d %s", i, r.status, r.raw)
		}
		// extract cookie from jar
		u, _ := url.Parse(env.base)
		var token string
		for _, ck := range c.Jar.Cookies(u) {
			if ck.Name == "nc_sid" {
				token = ck.Value
			}
		}
		if token == "" {
			t.Fatalf("bot %d missing session cookie", i)
		}
		cookies = append(cookies, "nc_sid="+token)
	}
	wsURL := "ws" + strings.TrimPrefix(env.base, "http") + "/ws/v1/presence"

	type botConn struct {
		conn  *websocket.Conn
		mu    sync.Mutex
		peers []wsPeer
		last  []byte
	}
	conns := make([]*botConn, 0, bots)
	for i := 0; i < bots; i++ {
		ctx, cancel := context.WithTimeout(env.ctx, 10*time.Second)
		conn, _, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{HTTPHeader: http.Header{"Cookie": {cookies[i]}}})
		cancel()
		if err != nil {
			t.Fatalf("bot %d dial: %v", i, err)
		}
		bc := &botConn{conn: conn}
		conns = append(conns, bc)
		go func(bc *botConn) {
			for {
				_, data, err := bc.conn.Read(env.ctx)
				if err != nil {
					return
				}
				var msg struct {
					T       string   `json:"t"`
					Players []wsPeer `json:"players"`
				}
				if json.Unmarshal(data, &msg) == nil {
					bc.mu.Lock()
					bc.last = data
					if msg.T == "peers" {
						bc.peers = msg.Players
					}
					bc.mu.Unlock()
				}
			}
		}(bc)
	}
	defer func() {
		for _, bc := range conns {
			_ = bc.conn.Close(websocket.StatusNormalClosure, "")
		}
	}()
	// all bots stand within 30 m of each other near the spawn point
	stop := make(chan struct{})
	var wg sync.WaitGroup
	for i, bc := range conns {
		wg.Add(1)
		go func(i int, bc *botConn) {
			defer wg.Done()
			tk := time.NewTicker(100 * time.Millisecond)
			defer tk.Stop()
			for {
				select {
				case <-stop:
					return
				case <-tk.C:
					msg, _ := json.Marshal(map[string]any{
						"t": "state", "seq": i, "x": 2350 + float64(i%10), "y": 0, "z": 1900 + float64(i/10),
						"yaw": 0.0, "anim": "idle",
					})
					wctx, cancel := context.WithTimeout(env.ctx, 2*time.Second)
					_ = bc.conn.Write(wctx, websocket.MessageText, msg)
					cancel()
				}
			}
		}(i, bc)
	}
	deadline := time.Now().Add(6 * time.Second)
	var maxPeers int
	for time.Now().Before(deadline) {
		conns[0].mu.Lock()
		n := len(conns[0].peers)
		conns[0].mu.Unlock()
		if n > maxPeers {
			maxPeers = n
		}
		if maxPeers >= bots-1 {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if maxPeers < bots-1 {
		t.Fatalf("client 0 saw %d peers, want %d", maxPeers, bots-1)
	}
	close(stop)
	wg.Wait()

	// With a 300-client line capacity the 51st client still joins line_core_0.
	ctx, cancel := context.WithTimeout(env.ctx, 5*time.Second)
	extra, _, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{HTTPHeader: http.Header{"Cookie": {cookies[bots]}}})
	cancel()
	if err != nil {
		t.Fatalf("extra dial: %v", err)
	}
	rctx, rcancel := context.WithTimeout(env.ctx, 3*time.Second)
	_, data, err := extra.Read(rctx)
	rcancel()
	if err != nil || !strings.Contains(string(data), `"welcome"`) || !strings.Contains(string(data), "line_core_0") {
		t.Fatalf("51st client expected welcome on line_core_0, got err=%v data=%s", err, string(data))
	}
	_ = extra.Close(websocket.StatusNormalClosure, "")
}

func TestIntegrationExtensions(t *testing.T) {
	env := newTestEnv(t)
	alice := env.newClient(t)
	bob := env.newClient(t)
	admin := env.newClient(t)

	ra := env.register(t, alice, "ext_alice", "扩展甲", "10.0.0.31", nil)
	mustStatus(t, "register alice", ra, 201)
	rb := env.register(t, bob, "ext_bob", "扩展乙", "10.0.0.32", nil)
	mustStatus(t, "register bob", rb, 201)
	aliceProfile := ra.body["profile"].(map[string]any)
	bobProfile := rb.body["profile"].(map[string]any)
	aliceID := aliceProfile["account"].(map[string]any)["id"].(string)
	bobID := bobProfile["account"].(map[string]any)["id"].(string)
	bobNo := bobProfile["resident"].(map[string]any)["resident_no"].(string)

	r := env.call(t, admin, "POST", "/admin/api/v1/auth/login", map[string]any{"username": "admin", "password": "Admin12345"}, nil)
	mustStatus(t, "admin login", r, 200)

	// --- mail: targeted + broadcast, coin attachment, duplicate claim ---
	r = env.call(t, admin, "POST", "/admin/api/v1/mails", map[string]any{"title": "欢迎信", "body": "调整后的第一封邮件", "coins": 12, "recipient_id": bobNo}, nil)
	mustStatus(t, "send targeted mail", r, 201)
	r = env.call(t, admin, "POST", "/admin/api/v1/mails", map[string]any{"title": "全城公告信", "body": "大家都能收到", "coins": 3}, nil)
	mustStatus(t, "send broadcast mail", r, 201)

	r = env.call(t, bob, "GET", "/api/v1/mail", nil, nil)
	mustStatus(t, "bob mail list", r, 200)
	if len(r.body["mails"].([]any)) != 2 {
		t.Fatalf("bob should see 2 mails, got %s", r.raw)
	}
	var targetedID string
	for _, m := range r.body["mails"].([]any) {
		mm := m.(map[string]any)
		if mm["title"] == "欢迎信" {
			targetedID = mm["id"].(string)
		}
	}
	if targetedID == "" {
		t.Fatal("targeted mail not found")
	}
	r = env.call(t, alice, "GET", "/api/v1/mail", nil, nil)
	mustStatus(t, "alice mail list", r, 200)
	if len(r.body["mails"].([]any)) != 1 {
		t.Fatalf("alice should only see broadcast mail, got %s", r.raw)
	}
	r = env.call(t, alice, "POST", "/api/v1/mail/"+targetedID+"/claim", nil, nil)
	if r.status != 404 {
		t.Fatalf("alice must not claim bob's targeted mail: %d %s", r.status, r.raw)
	}
	r = env.call(t, bob, "POST", "/api/v1/mail/"+targetedID+"/claim", nil, nil)
	mustStatus(t, "bob claim mail", r, 200)
	if r.body["reward"].(float64) != 12 || r.body["duplicate"].(bool) {
		t.Fatalf("claim mail unexpected: %s", r.raw)
	}
	r = env.call(t, bob, "POST", "/api/v1/mail/"+targetedID+"/claim", nil, nil)
	mustStatus(t, "bob duplicate claim", r, 200)
	if r.body["reward"].(float64) != 0 || !r.body["duplicate"].(bool) {
		t.Fatalf("duplicate claim unexpected: %s", r.raw)
	}

	// --- economy multiplier + season points ---
	r = env.call(t, admin, "PUT", "/admin/api/v1/ops/settings", map[string]any{"economy_multiplier": 2.0}, nil)
	mustStatus(t, "set multiplier", r, 200)
	r = env.call(t, bob, "GET", "/api/v1/meta", nil, nil)
	mustStatus(t, "meta multiplier", r, 200)
	if r.body["economy_multiplier"].(float64) != 2 {
		t.Fatalf("meta multiplier = %v", r.body["economy_multiplier"])
	}
	r = env.call(t, bob, "POST", "/api/v1/minigame/sessions", map[string]any{"game_id": "mg_breakfast"}, nil)
	mustStatus(t, "minigame session", r, 200)
	sessionID := r.body["session_id"].(string)
	r = env.call(t, bob, "POST", "/api/v1/minigame/sessions/"+sessionID+"/submit", map[string]any{"score": 95, "steps": []any{}}, map[string]string{"Idempotency-Key": "ext-mg-1"})
	mustStatus(t, "minigame submit multiplied", r, 200)
	// 200 signup + 12 (mail) + (15 minigame + 30 breakfast quest)*2 = 302
	if got := r.body["wallet"].(map[string]any)["balance"].(float64); got != 302 {
		t.Fatalf("wallet after doubled reward = %v want 302 (%s)", got, r.raw)
	}
	// Season points are base rewards (45) and the seeded season should list bob.
	r = env.call(t, bob, "GET", "/api/v1/league/current", nil, nil)
	mustStatus(t, "league current", r, 200)
	if r.body["season"] == nil {
		t.Fatalf("seeded season missing: %s", r.raw)
	}
	me := r.body["me"].(map[string]any)
	if me["points"].(float64) != 45 || me["rank"].(float64) < 1 {
		t.Fatalf("league me unexpected: %s", r.raw)
	}
	r = env.call(t, admin, "POST", "/admin/api/v1/seasons", map[string]any{"name": "测试春季联赛", "ends_at": time.Now().AddDate(0, 1, 0).Format(time.RFC3339)}, nil)
	mustStatus(t, "create season", r, 201)
	r = env.call(t, bob, "GET", "/api/v1/league/current", nil, nil)
	mustStatus(t, "league after rotate", r, 200)
	if r.body["season"].(map[string]any)["name"] != "测试春季联赛" || r.body["me"] != nil {
		t.Fatalf("new season should start empty: %s", r.raw)
	}

	// --- world director ---
	r = env.call(t, admin, "POST", "/admin/api/v1/world/commands", map[string]any{"kind": "banner", "message": "测试全城广播", "duration_s": 15}, nil)
	mustStatus(t, "world command", r, 201)
	r = env.call(t, alice, "GET", "/api/v1/world/current", nil, nil)
	mustStatus(t, "world current", r, 200)
	if r.body["command"].(map[string]any)["message"] != "测试全城广播" {
		t.Fatalf("world current unexpected: %s", r.raw)
	}

	// --- tourism pass + coupon ---
	r = env.call(t, bob, "GET", "/api/v1/passes", nil, nil)
	mustStatus(t, "passes list", r, 200)
	if len(r.body["passes"].([]any)) < 2 {
		t.Fatalf("expected passes catalog: %s", r.raw)
	}
	r = env.call(t, bob, "POST", "/api/v1/passes/pass_ganjiang/purchase", nil, nil)
	mustStatus(t, "buy pass", r, 200)
	if r.body["wallet"].(map[string]any)["balance"].(float64) != 294 {
		t.Fatalf("wallet after pass = %s", r.raw)
	}
	r = env.call(t, bob, "POST", "/api/v1/passes/pass_ganjiang/purchase", nil, nil)
	mustStatus(t, "buy pass duplicate", r, 200)
	if !r.body["duplicate"].(bool) {
		t.Fatalf("duplicate pass purchase should be flagged: %s", r.raw)
	}
	r = env.call(t, bob, "POST", "/api/v1/passes/coupons/coupon_cruise_5/claim", nil, nil)
	mustStatus(t, "claim coupon", r, 200)
	if r.body["reward"].(float64) != 5 || r.body["wallet"].(map[string]any)["balance"].(float64) != 299 {
		t.Fatalf("claim coupon unexpected: %s", r.raw)
	}
	r = env.call(t, bob, "POST", "/api/v1/passes/coupons/coupon_cruise_5/claim", nil, nil)
	if r.status != 409 {
		t.Fatalf("duplicate coupon claim should be 409: %d %s", r.status, r.raw)
	}
	r = env.call(t, alice, "POST", "/api/v1/passes/coupons/coupon_cruise_5/claim", nil, nil)
	if r.status != 403 {
		t.Fatalf("unowned coupon should be 403: %d %s", r.status, r.raw)
	}

	// --- suburban routes ---
	r = env.call(t, bob, "GET", "/api/v1/suburban/routes", nil, nil)
	mustStatus(t, "suburban routes", r, 200)
	routes := r.body["routes"].([]any)
	if len(routes) < 3 {
		t.Fatalf("expected 3 suburban routes: %s", r.raw)
	}
	routeID := routes[0].(map[string]any)["id"].(string)
	r = env.call(t, bob, "POST", "/api/v1/suburban/routes/"+routeID+"/visit", map[string]any{"answer_index": 1}, nil)
	mustStatus(t, "suburban wrong", r, 200)
	if r.body["correct"].(bool) {
		t.Fatalf("wrong answer marked correct: %s", r.raw)
	}
	r = env.call(t, bob, "POST", "/api/v1/suburban/routes/"+routeID+"/visit", map[string]any{"answer_index": 0}, nil)
	mustStatus(t, "suburban right", r, 200)
	if !r.body["correct"].(bool) || !r.body["first_visit"].(bool) || r.body["reward"].(float64) != 15 {
		t.Fatalf("suburban visit unexpected: %s", r.raw)
	}
	r = env.call(t, bob, "POST", "/api/v1/suburban/routes/"+routeID+"/visit", map[string]any{"answer_index": 0}, nil)
	mustStatus(t, "suburban repeat", r, 200)
	if r.body["reward"].(float64) != 0 {
		t.Fatalf("repeat visit should not reward: %s", r.raw)
	}

	// --- creator submission + review ---
	r = env.call(t, alice, "POST", "/api/v1/creator/submissions", map[string]any{"kind": "route", "title": "周末老城散步线", "payload": map[string]any{"stops": []string{"滕王阁", "万寿宫"}}}, nil)
	mustStatus(t, "creator submit", r, 201)
	subID := r.body["id"].(string)
	r = env.call(t, admin, "GET", "/admin/api/v1/creator/submissions?status=pending", nil, nil)
	mustStatus(t, "admin creator queue", r, 200)
	if !strings.Contains(r.raw, subID) {
		t.Fatalf("submission not in admin queue: %s", r.raw)
	}
	r = env.call(t, admin, "POST", "/admin/api/v1/creator/submissions/"+subID+"/review", map[string]any{"approve": true, "note": "路线清楚"}, nil)
	mustStatus(t, "creator approve", r, 200)
	if r.body["reward"].(float64) != 20 {
		t.Fatalf("creator reward unexpected: %s", r.raw)
	}
	r = env.call(t, admin, "POST", "/admin/api/v1/creator/submissions/"+subID+"/review", map[string]any{"approve": true, "note": "重复"}, nil)
	if r.status != 409 {
		t.Fatalf("repeat review should be 409: %d %s", r.status, r.raw)
	}
	r = env.call(t, bob, "GET", "/api/v1/creator/feed", nil, nil)
	mustStatus(t, "creator feed", r, 200)
	if !strings.Contains(r.raw, "周末老城散步线") {
		t.Fatalf("approved submission not in feed: %s", r.raw)
	}

	// --- social: friends, dm, ride invite ---
	r = env.call(t, bob, "POST", "/api/v1/social/friends/requests", map[string]any{"resident_no": bobNo}, nil)
	if r.status != 400 {
		t.Fatalf("self friend request should be 400: %d %s", r.status, r.raw)
	}
	r = env.call(t, alice, "POST", "/api/v1/social/friends/requests", map[string]any{"resident_no": bobNo}, nil)
	mustStatus(t, "friend request", r, 201)
	reqID := r.body["request_id"].(string)
	r = env.call(t, bob, "GET", "/api/v1/social/overview", nil, nil)
	mustStatus(t, "bob overview", r, 200)
	if len(r.body["incoming"].([]any)) != 1 {
		t.Fatalf("bob should have 1 incoming request: %s", r.raw)
	}
	r = env.call(t, bob, "POST", "/api/v1/social/friends/requests/"+reqID+"/respond", map[string]any{"accept": true}, nil)
	mustStatus(t, "accept friend", r, 200)
	r = env.call(t, alice, "GET", "/api/v1/social/overview", nil, nil)
	mustStatus(t, "alice overview", r, 200)
	if len(r.body["friends"].([]any)) != 1 {
		t.Fatalf("alice should have 1 friend: %s", r.raw)
	}
	r = env.call(t, alice, "POST", "/api/v1/social/messages", map[string]any{"to_id": bobID, "body": "晚上去秋水广场看喷泉吗"}, nil)
	mustStatus(t, "send dm", r, 201)
	r = env.call(t, bob, "GET", "/api/v1/social/messages?with="+aliceID, nil, nil)
	mustStatus(t, "bob messages", r, 200)
	if len(r.body["messages"].([]any)) != 1 {
		t.Fatalf("bob should see 1 message: %s", r.raw)
	}
	r = env.call(t, alice, "POST", "/api/v1/social/rides", map[string]any{"to_id": bobID}, nil)
	mustStatus(t, "ride invite", r, 201)
	inviteID := r.body["invite_id"].(string)
	r = env.call(t, bob, "GET", "/api/v1/social/overview", nil, nil)
	mustStatus(t, "bob overview ride", r, 200)
	if r.body["ride_invite"] == nil {
		t.Fatalf("bob should see ride invite: %s", r.raw)
	}
	r = env.call(t, bob, "POST", "/api/v1/social/rides/"+inviteID+"/respond", map[string]any{"accept": true}, nil)
	mustStatus(t, "ride accept", r, 200)
	if r.body["status"] != "accepted" {
		t.Fatalf("ride status = %s", r.raw)
	}
	r = env.call(t, bob, "POST", "/api/v1/social/rides/"+inviteID+"/end", nil, nil)
	mustStatus(t, "ride end", r, 200)
	r = env.call(t, alice, "GET", "/api/v1/social/overview", nil, nil)
	mustStatus(t, "alice overview after ride", r, 200)
	if r.body["active_ride"] != nil {
		t.Fatalf("ride should be ended: %s", r.raw)
	}
}

func TestIntegrationSignupBonusOnce(t *testing.T) {
	env := newTestEnv(t)
	a := env.newClient(t)
	r := env.register(t, a, "signup_bonus_01", "首登测试", "10.6.0.1", nil)
	mustStatus(t, "register signup bonus", r, 201)
	profile := r.body["profile"].(map[string]any)
	if bal := profile["wallet"].(map[string]any)["balance"].(float64); bal != 200 {
		t.Fatalf("signup balance = %v want 200", bal)
	}
	accountID := profile["account"].(map[string]any)["id"].(string)

	r = env.call(t, a, "POST", "/api/v1/auth/logout", nil, nil)
	mustStatus(t, "logout", r, 204)
	r = env.call(t, a, "POST", "/api/v1/auth/login", map[string]any{"username": "signup_bonus_01", "password": "Test12345"}, nil)
	mustStatus(t, "login signup bonus", r, 200)
	if bal := r.body["profile"].(map[string]any)["wallet"].(map[string]any)["balance"].(float64); bal != 200 {
		t.Fatalf("balance after login = %v want 200", bal)
	}

	var count, total int
	if err := env.pool.QueryRow(env.ctx, `SELECT count(*), COALESCE(sum(delta), 0) FROM wallet_ledger WHERE resident_id = $1 AND reason = 'signup_bonus'`, accountID).Scan(&count, &total); err != nil {
		t.Fatalf("query signup ledger: %v", err)
	}
	if count != 1 || total != 200 {
		t.Fatalf("signup_bonus ledger count=%d total=%d, want 1 and 200", count, total)
	}
}

func TestIntegrationAdminGatesFunnel(t *testing.T) {
	env := newTestEnv(t)
	a := env.newClient(t)
	r := env.register(t, a, "funnel_01", "漏斗测试", "10.7.0.1", nil)
	mustStatus(t, "register funnel", r, 201)
	accountID := r.body["profile"].(map[string]any)["account"].(map[string]any)["id"].(string)

	admin := env.newClient(t)
	r = env.call(t, admin, "POST", "/admin/api/v1/auth/login", map[string]any{"username": "admin", "password": "Admin12345"}, nil)
	mustStatus(t, "admin login", r, 200)

	gates := func() map[string]any {
		t.Helper()
		r := env.call(t, admin, "GET", "/admin/api/v1/metrics/gates", nil, nil)
		mustStatus(t, "gates funnel", r, 200)
		f, ok := r.body["funnel"].(map[string]any)
		if !ok {
			t.Fatalf("gates missing funnel: %s", r.raw)
		}
		return f
	}
	f := gates()
	if f["registered"].(float64) != 1 || f["first_quest"].(float64) != 0 || f["first_play"].(float64) != 0 || f["first_purchase"].(float64) != 0 || f["d1_returned"].(float64) != 0 {
		t.Fatalf("funnel after register = %v", f)
	}
	if f["first_purchase_minutes_p50"] != nil {
		t.Fatalf("funnel p50 after register = %v, want null", f["first_purchase_minutes_p50"])
	}

	r = env.call(t, a, "POST", "/api/v1/quests/q_downstairs/complete", nil, map[string]string{"Idempotency-Key": "funnel-q1"})
	mustStatus(t, "funnel first quest", r, 200)
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions", map[string]any{"game_id": "mg_breakfast"}, nil)
	mustStatus(t, "funnel minigame session", r, 200)
	sessionID := r.body["session_id"].(string)
	r = env.call(t, a, "POST", "/api/v1/minigame/sessions/"+sessionID+"/submit", map[string]any{"score": 95, "steps": []any{}}, nil)
	mustStatus(t, "funnel minigame submit", r, 200)
	r = env.call(t, a, "POST", "/api/v1/shop/purchase", map[string]any{"item_id": "decor_porcelain"}, map[string]string{"Idempotency-Key": "funnel-buy1"})
	mustStatus(t, "funnel first purchase", r, 200)

	f = gates()
	if f["registered"].(float64) != 1 || f["first_quest"].(float64) != 1 || f["first_play"].(float64) != 1 || f["first_purchase"].(float64) != 1 || f["d1_returned"].(float64) != 0 {
		t.Fatalf("funnel after actions = %v", f)
	}
	if f["quest_rate"].(float64) != 1 || f["play_rate"].(float64) != 1 || f["purchase_rate"].(float64) != 1 {
		t.Fatalf("funnel rates after actions = %v", f)
	}
	p50, ok := f["first_purchase_minutes_p50"].(float64)
	if !ok || p50 < 0 || p50 > 30 {
		t.Fatalf("funnel first purchase p50 = %v, want 0..30 minutes", f["first_purchase_minutes_p50"])
	}

	if _, err := env.pool.Exec(env.ctx, `INSERT INTO analytics_events (event_id, name, resident_id, source, server_ts) VALUES ($1, 'boot_ready', $2, 'server', now() + interval '1 day')`, "funnel-d1", accountID); err != nil {
		t.Fatalf("insert d1 boot_ready: %v", err)
	}
	f = gates()
	if f["d1_returned"].(float64) != 1 || f["d1_rate"].(float64) != 1 {
		t.Fatalf("funnel after d1 = %v", f)
	}
}
