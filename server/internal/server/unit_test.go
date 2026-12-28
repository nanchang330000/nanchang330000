package server

import (
	"math"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"online-nanchang/server/internal/config"
	"online-nanchang/server/internal/content"
)

func testPack(t *testing.T) *content.Pack {
	t.Helper()
	p, err := content.Load(filepath.Join("..", "..", "..", "content", "content.json"))
	if err != nil {
		t.Fatalf("load content: %v", err)
	}
	return p
}

func testServer(t *testing.T) *Server {
	t.Helper()
	pack := testPack(t)
	cfg := config.Config{SessionSecret: "unit-test-secret", ContentPath: "content/content.json"}
	return New(cfg, nil, nil, pack, "testworld")
}

func TestRewardForScore(t *testing.T) {
	bands := [][2]int{{90, 15}, {75, 10}, {60, 6}, {0, 3}}
	cases := []struct {
		score int
		want  int
	}{
		{0, 3}, {59, 3}, {60, 6}, {74, 6}, {75, 10}, {89, 10}, {90, 15}, {100, 15},
	}
	for _, c := range cases {
		got, err := rewardForScore(bands, c.score)
		if err != nil || got != c.want {
			t.Errorf("rewardForScore(%d) = %d, %v; want %d", c.score, got, err, c.want)
		}
	}
	for _, bad := range []int{-1, 101} {
		if _, err := rewardForScore(bands, bad); err == nil {
			t.Errorf("rewardForScore(%d) expected error", bad)
		}
	}
}

func TestGradeForScore(t *testing.T) {
	for score, want := range map[int]string{0: "C", 59: "C", 60: "B", 74: "B", 75: "A", 89: "A", 90: "S", 100: "S"} {
		if got := gradeForScore(score); got != want {
			t.Errorf("gradeForScore(%d) = %s, want %s", score, got, want)
		}
	}
}

func TestResidentNumber(t *testing.T) {
	day := time.Date(2026, 12, 21, 10, 0, 0, 0, cst)
	seen := map[string]bool{}
	for seq := 0; seq < 1000; seq++ {
		no := makeResidentNo("360113", day, seq)
		if len(no) != 15 {
			t.Fatalf("resident no %q has length %d, want 15", no, len(no))
		}
		if !luhnValid(no) {
			t.Errorf("resident no %q fails luhn", no)
		}
		// 360113 + YY(26) + day-of-year(355) + seq(3)
		if !strings.HasPrefix(no, "36011326355") {
			t.Errorf("unexpected prefix for %q", no)
		}
		if seen[no] {
			t.Errorf("duplicate resident no %q for seq %d", no, seq)
		}
		seen[no] = true
		broken := no[:14] + string('0'+(no[14]-'0'+1)%10)
		if luhnValid(broken) {
			t.Errorf("broken check digit accepted: %q", broken)
		}
	}
	if luhnValid("36011326122107x") || luhnValid("") || luhnValid("1") {
		t.Error("invalid inputs accepted by luhnValid")
	}
}

func TestWhitelist(t *testing.T) {
	goodUsers := []string{"abc", "张三李", "user_01", "a234567890123456"}
	for _, u := range goodUsers {
		if !validUsername(u) {
			t.Errorf("username %q should be valid", u)
		}
	}
	badUsers := []string{"ab", "a2345678901234567", "a b", "<script>", "a/b", "a\"b", "a'b", "用户😀", "a.b"}
	for _, u := range badUsers {
		if validUsername(u) {
			t.Errorf("username %q should be invalid", u)
		}
	}
	if !validNickname("南昌老表") || !validNickname("abc") || validNickname("ab") || validNickname("a_b") || validNickname("一二三四五六七八九十一二三四五六七") {
		t.Error("nickname rule mismatch")
	}
}

func TestSensitiveWords(t *testing.T) {
	if !hasSensitive("你是傻逼吗") || !hasSensitive("FUCK you") {
		t.Error("expected sensitive word detected")
	}
	if hasSensitive("南昌拌粉真好吃") {
		t.Error("clean text flagged")
	}
	if got := filterSensitive("你好傻逼"); strings.Contains(got, "傻逼") {
		t.Errorf("filterSensitive left word: %q", got)
	}
}

func TestEventWindow(t *testing.T) {
	ev := content.Event{ID: "ev_fountain_daily", Kind: "fountain", Start: "19:30", DurationS: 600,
		Days: []string{"mon", "tue", "wed", "thu", "fri", "sat", "sun"}}
	loc := cst
	cases := []struct {
		hour, min, sec int
		active         bool
	}{
		{19, 24, 59, false}, {19, 25, 0, false}, {19, 30, 0, true}, {19, 35, 0, true}, {19, 40, 0, true}, {19, 40, 1, false},
	}
	for _, c := range cases {
		now := time.Date(2026, 12, 21, c.hour, c.min, c.sec, 0, loc)
		if got := eventActive(ev, now); got != c.active {
			t.Errorf("fountain at %02d:%02d:%02d active=%v want %v", c.hour, c.min, c.sec, got, c.active)
		}
	}
	start, end, dayOK := eventWindow(ev, time.Date(2026, 12, 21, 12, 0, 0, 0, loc))
	if !dayOK || start.In(loc).Hour() != 19 || start.In(loc).Minute() != 30 || end.Sub(start) != 10*time.Minute {
		t.Errorf("unexpected fountain window: dayOK=%v start=%v end=%v", dayOK, start, end)
	}
	flag := content.Event{ID: "ev_flag_weekend", Kind: "flag", Start: "08:00", DurationS: 1200, Days: []string{"sat", "sun"}}
	sat := time.Date(2026, 12, 19, 8, 5, 0, 0, loc) // 2026-12-19 is a Saturday
	if sat.Weekday() != time.Saturday {
		t.Fatalf("test date is %v", sat.Weekday())
	}
	if !eventActive(flag, sat) {
		t.Error("flag ceremony should be active Saturday 08:05")
	}
	mon := time.Date(2026, 12, 21, 8, 5, 0, 0, loc)
	if eventActive(flag, mon) {
		t.Error("flag ceremony should not be active Monday")
	}
	if eventActive(flag, sat.Add(25*time.Minute)) {
		t.Error("flag ceremony should end after 20 minutes")
	}
}

func TestEventWindowCrossMidnightContinuation(t *testing.T) {
	// A festival event starting 23:30 with a 60-minute duration runs until 00:30
	// the next day; attendance after midnight must still resolve to the Dec 31 occurrence.
	ev := content.Event{ID: "ev_long_ny", Kind: "fireworks", Dates: []string{"12-31"}, Start: "23:30", DurationS: 3600}
	if !eventActive(ev, time.Date(2027, 1, 1, 0, 15, 0, 0, cst)) {
		t.Error("cross-midnight event should still be active at 2027-01-01 00:15")
	}
	start, end, active := eventActiveWindow(ev, time.Date(2027, 1, 1, 0, 15, 0, 0, cst))
	if !active || start.In(cst).Day() != 31 || start.In(cst).Month() != time.December || end.In(cst).Hour() != 0 || end.In(cst).Minute() != 30 {
		t.Errorf("unexpected cross-midnight window: active=%v start=%v end=%v", active, start, end)
	}
	if eventActive(ev, time.Date(2027, 1, 1, 0, 30, 0, 0, cst)) {
		t.Error("cross-midnight event should end before 00:30 on the next day")
	}
	if _, _, active := eventActiveWindow(ev, time.Date(2027, 1, 2, 0, 15, 0, 0, cst)); active {
		t.Error("cross-midnight continuation must not fire two days later")
	}
}

func TestGuestToken(t *testing.T) {
	s := testServer(t)
	exp := time.Now().Add(time.Hour)
	tok := s.signGuestToken("guest-123", exp)
	if gid, ok := s.verifyGuestToken(tok); !ok || gid != "guest-123" {
		t.Fatalf("verify failed: gid=%q ok=%v", gid, ok)
	}
	if _, ok := s.verifyGuestToken(tok + "x"); ok {
		t.Error("tampered token accepted")
	}
	expired := s.signGuestToken("guest-123", time.Now().Add(-time.Minute))
	if _, ok := s.verifyGuestToken(expired); ok {
		t.Error("expired token accepted")
	}
	if anonIDFromGuestToken(tok) == "" || len(anonIDFromGuestToken(tok)) != 16 {
		t.Error("anon id should be 16 hex chars")
	}
}

func TestPasswordHash(t *testing.T) {
	hash, err := hashPassword("Test1234")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(hash, "$argon2id$v=19$") {
		t.Errorf("unexpected PHC prefix: %s", hash[:20])
	}
	if !verifyPassword("Test1234", hash) {
		t.Error("correct password rejected")
	}
	if verifyPassword("Test12345", hash) || verifyPassword("test1234", hash) {
		t.Error("wrong password accepted")
	}
	if verifyPassword("x", "garbage") {
		t.Error("garbage hash accepted")
	}
	for _, pw := range []string{"Test1234", "a1234567", "abcdefg1"} {
		if !validPassword(pw) {
			t.Errorf("%q should be valid", pw)
		}
	}
	for _, pw := range []string{"short1", "abc123", "abcdefgh", "12345678"} {
		if validPassword(pw) {
			t.Errorf("%q should be invalid", pw)
		}
	}
}

func TestSanitizeSaveState(t *testing.T) {
	s := testServer(t)
	cur := s.defaultSaveState()
	if len(cur.Inventory.Uniforms) != 29 || cur.Inventory.ActiveVehicle != "vh_ebike_shared" {
		t.Fatalf("unexpected default state: %+v", cur.Inventory)
	}
	incoming := cur
	incoming.Inventory.Vehicles = []string{"vh_hongcheng_car"} // client tries to grant itself a car
	incoming.Inventory.ActiveVehicle = "vh_hongcheng_car"
	if _, err := s.sanitizeSaveState(cur, incoming); err == nil {
		t.Error("expected error for unowned active vehicle")
	}
	incoming = cur
	incoming.Inventory.ActiveVehicle = "vh_ebike_shared"
	uniform := "uniform_ncu"
	incoming.Inventory.ActiveUniform = &uniform
	out, err := s.sanitizeSaveState(cur, incoming)
	if err != nil {
		t.Fatal(err)
	}
	if out.Inventory.ActiveUniform == nil || *out.Inventory.ActiveUniform != "uniform_ncu" {
		t.Error("active uniform not applied")
	}
	if len(out.Inventory.Vehicles) != 1 || out.Inventory.Vehicles[0] != "vh_ebike_shared" {
		t.Error("ownership fields must stay server owned")
	}
	incoming = cur
	incoming.Home.ApartmentID = "apt_2802"
	if _, err := s.sanitizeSaveState(cur, incoming); err == nil {
		t.Error("expected error for unowned apartment")
	}
	incoming = cur
	bad := "not-a-uniform"
	incoming.Inventory.ActiveUniform = &bad
	if _, err := s.sanitizeSaveState(cur, incoming); err == nil {
		t.Error("expected error for unknown uniform")
	}
	curWithDecor := cur
	curWithDecor.Inventory.Decor = []string{"decor_gramophone"}
	incoming = curWithDecor
	incoming.Inventory.Decor = []string{"decor_gramophone", "decor_ink"} // client tries to grant decor
	out, err = s.sanitizeSaveState(curWithDecor, incoming)
	if err != nil {
		t.Fatal(err)
	}
	if len(out.Inventory.Decor) != 1 || out.Inventory.Decor[0] != "decor_gramophone" {
		t.Errorf("decor must stay server owned, got %v", out.Inventory.Decor)
	}
}

func TestSaveStateAppearanceAndLocation(t *testing.T) {
	s := testServer(t)
	cur := s.defaultSaveState()
	if len(cur.Inventory.Accessories) == 0 || cur.Appearance["skin"] != "fair" || len(cur.Appearance) != 7 {
		t.Fatalf("default look state unexpected: acc=%v appearance=%v", cur.Inventory.Accessories, cur.Appearance)
	}
	incoming := cur
	incoming.Inventory.Accessories = []string{"hat", "hat", "jetpack", "scarf", "glasses", "pack", "mask", "headphones", "scarf"}
	incoming.Appearance = map[string]string{
		"skin": "bronze", "hairStyle": "ponytail", "hairColor": "wine", "pants": "khaki",
		"headShape": "oval", "gender": "girl", "height": "tall", "evil": "x", "bad": "<script>",
	}
	incoming.LastLocation = &SaveLocation{X: 3900.5, Z: 2550.25, Yaw: 1.2}
	out, err := s.sanitizeSaveState(cur, incoming)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(out.Inventory.Accessories, ",") != "hat,scarf,glasses,pack" {
		t.Errorf("accessories sanitize unexpected: %v", out.Inventory.Accessories)
	}
	if out.Appearance["skin"] != "bronze" || out.Appearance["hairStyle"] != "ponytail" || len(out.Appearance) != 7 {
		t.Errorf("appearance sanitize unexpected: %v", out.Appearance)
	}
	if _, ok := out.Appearance["evil"]; ok {
		t.Error("unknown appearance key kept")
	}
	if out.LastLocation == nil || out.LastLocation.X != 3900.5 || out.LastLocation.Z != 2550.25 || out.LastLocation.Yaw != 1.2 {
		t.Errorf("last location not persisted: %+v", out.LastLocation)
	}
	// intentionally emptying accessories is preserved as an empty slice
	emptyLook := cur
	emptyLook.Inventory.Accessories = []string{}
	out, err = s.sanitizeSaveState(cur, emptyLook)
	if err != nil || out.Inventory.Accessories == nil || len(out.Inventory.Accessories) != 0 {
		t.Errorf("empty accessories should stay empty: %v err=%v", out.Inventory.Accessories, err)
	}
	// out-of-range or non-finite locations are rejected
	for _, loc := range []*SaveLocation{{X: math.NaN(), Z: 1, Yaw: 0}, {X: 1e7, Z: 0, Yaw: 0}, {X: 0, Z: 0, Yaw: 200}} {
		bad := cur
		bad.LastLocation = loc
		if _, err := s.sanitizeSaveState(cur, bad); err == nil {
			t.Errorf("invalid location accepted: %+v", loc)
		}
	}
	// legacy saves without appearance/location get sane defaults on next save
	legacy := cur
	legacy.Inventory.Accessories = nil
	legacy.Appearance = nil
	out, err = s.sanitizeSaveState(legacy, legacy)
	if err != nil {
		t.Fatal(err)
	}
	if len(out.Inventory.Accessories) == 0 || out.Appearance["skin"] != "fair" || out.LastLocation != nil {
		t.Errorf("legacy defaults unexpected: acc=%v appearance=%v loc=%v", out.Inventory.Accessories, out.Appearance, out.LastLocation)
	}
}

func TestAssignRoom(t *testing.T) {
	names := roomNames(3)
	if len(names) != 3 || names[0] != "line_core_0" || names[2] != "line_core_2" {
		t.Fatalf("unexpected room names: %v", names)
	}
	counts := map[string]int{"line_core_0": 300, "line_core_1": 299, "line_core_2": 0}
	room, ok := assignRoom(counts, names, 300)
	if !ok || room != "line_core_1" {
		t.Fatalf("expected overflow to line_core_1, got %q ok=%v", room, ok)
	}
	counts["line_core_1"] = 300
	room, ok = assignRoom(counts, names, 300)
	if !ok || room != "line_core_2" {
		t.Fatalf("expected line_core_2, got %q ok=%v", room, ok)
	}
	counts["line_core_2"] = 300
	if _, ok := assignRoom(counts, names, 300); ok {
		t.Fatal("expected all rooms full")
	}
}

func TestSanitizePeerLook(t *testing.T) {
	app := sanitizePeerAppearance(map[string]string{
		"skin": "wheat", "hairStyle": "bun", "gender": "girl",
		"evil": "x", "pants": "<script>", "height": strings.Repeat("a", 20),
	})
	if len(app) != 3 || app["skin"] != "wheat" || app["hairStyle"] != "bun" || app["gender"] != "girl" {
		t.Fatalf("unexpected sanitized appearance: %v", app)
	}
	if _, ok := app["evil"]; ok {
		t.Fatal("unknown appearance key should be dropped")
	}
	acc := sanitizePeerAccessories([]string{"hat", "hat", "mask", "jetpack", "glasses", "pack", "headphones", "scarf", "extra"})
	if len(acc) != 4 || strings.Join(acc, ",") != "hat,mask,glasses,pack" {
		t.Fatalf("unexpected sanitized accessories: %v", acc)
	}
	if empty := sanitizePeerAccessories([]string{}); empty == nil || len(empty) != 0 {
		t.Fatalf("empty accessory list should stay non-nil empty slice, got %#v", empty)
	}
}

func TestContentPackIntegrity(t *testing.T) {
	p := testPack(t)
	if len(p.UnlockedMVPStampIDs()) != 6 {
		t.Errorf("want 6 mvp stamps, got %d", len(p.UnlockedMVPStampIDs()))
	}
	if len(p.Landmarks) != 12 || len(p.Metro.Stations) != 7 || len(p.Foods) != 10 || len(p.Streets) != 8 || len(p.Voices) != 24 || len(p.Uniforms) != 29 {
		t.Errorf("content counts drift: landmarks=%d stations=%d foods=%d streets=%d voices=%d uniforms=%d",
			len(p.Landmarks), len(p.Metro.Stations), len(p.Foods), len(p.Streets), len(p.Voices), len(p.Uniforms))
	}
	if len(p.Cruises) != 1 || len(p.Cruises[0].Docks) != 3 || len(p.Cruises[0].Segments) != 6 {
		t.Errorf("cruise config drift: %+v", p.Cruises)
	}
	if _, seg, from, to, ok := p.CruiseByDocks("dock_tengwangge", "dock_qiushui"); !ok || seg.DurationS != 28 || from.Name != "滕王阁码头" || to.Name != "秋水广场码头" {
		t.Errorf("cruise segment lookup unexpected: %v %+v", ok, seg)
	}
	if _, _, _, _, ok := p.CruiseByDocks("dock_tengwangge", "dock_tengwangge"); ok {
		t.Error("same-dock cruise should be rejected")
	}
	if _, ok := p.Uniform("uniform_jxau"); !ok {
		t.Error("missing expanded uniform uniform_jxau")
	}
	if _, ok := p.Uniform("uniform_ncnu"); !ok {
		t.Error("missing expanded uniform uniform_ncnu")
	}
	if ev, ok := p.Event("ev_fireworks_sat"); !ok || ev.Kind != "fireworks" || ev.Start != "20:30" || len(ev.Days) != 1 || ev.Days[0] != "sat" {
		t.Errorf("fireworks event unexpected: %+v", ev)
	}
	if ev, ok := p.Event("ev_fireworks_army_day"); !ok || ev.Kind != "fireworks" || ev.Start != "20:00" || len(ev.Dates) != 1 || ev.Dates[0] != "08-01" {
		t.Errorf("army day fireworks event unexpected: %+v", ev)
	}
	if ev, ok := p.Event("ev_fireworks_national_day"); !ok || ev.Kind != "fireworks" || ev.Start != "20:30" || len(ev.Dates) != 7 || ev.Dates[0] != "10-01" || ev.Dates[6] != "10-07" {
		t.Errorf("national day fireworks event unexpected: %+v", ev)
	}
	if ev, ok := p.Event("ev_fireworks_new_year"); !ok || ev.Kind != "fireworks" || ev.Start != "23:30" || ev.DurationS != 1800 || len(ev.Dates) != 1 || ev.Dates[0] != "12-31" {
		t.Errorf("new year fireworks event unexpected: %+v", ev)
	}
	if _, ok := p.RideableSegment("ms_qiushui", "ms_tengwangge"); !ok {
		t.Error("missing rideable segment qiushui->tengwangge")
	}
	if _, ok := p.RideableSegment("ms_wanshougong", "ms_bayi_square"); ok {
		t.Error("non-rideable segment accepted")
	}
	for _, d := range p.DignityContent {
		if d.ReviewedBy == "" || d.ReviewedAt == "" {
			t.Errorf("dignity content %s missing review", d.ID)
		}
	}
}

func TestHotspotWindow(t *testing.T) {
	hs := &content.HotspotConfig{Start: "20:00", End: "23:00", Multiplier: 1.5}
	at := func(h, m int) time.Time {
		return time.Date(2026, 12, 21, h, m, 0, 0, cst)
	}
	if hotspotActive(hs, at(19, 59)) || !hotspotActive(hs, at(20, 0)) || !hotspotActive(hs, at(22, 59)) || hotspotActive(hs, at(23, 0)) {
		t.Error("20:00-23:00 window boundaries wrong")
	}
	if hotspotActive(nil, at(21, 0)) {
		t.Error("nil hotspot should be inactive")
	}
	wrap := &content.HotspotConfig{Start: "22:00", End: "02:00", Multiplier: 2}
	if !hotspotActive(wrap, at(23, 30)) || !hotspotActive(wrap, at(1, 0)) || hotspotActive(wrap, at(2, 0)) || hotspotActive(wrap, at(12, 0)) {
		t.Error("wrap-around window wrong")
	}
	got, applied := applyHotspot(20, hs, at(21, 0))
	if !applied || got != 30 {
		t.Errorf("applyHotspot 20*1.5 = %d applied=%v, want 30 true", got, applied)
	}
	got, applied = applyHotspot(15, hs, at(21, 0))
	if !applied || got != 22 {
		t.Errorf("applyHotspot 15*1.5 floor = %d applied=%v, want 22 true", got, applied)
	}
	if got, applied := applyHotspot(0, hs, at(21, 0)); applied || got != 0 {
		t.Errorf("zero reward should not multiply: %d %v", got, applied)
	}
	if got, applied := applyHotspot(20, hs, at(10, 0)); applied || got != 20 {
		t.Errorf("outside window should stay 20: %d %v", got, applied)
	}
}

func TestContentPackNightMarket(t *testing.T) {
	p := testPack(t)
	if len(p.NightMarkets) != 2 {
		t.Fatalf("want 2 night markets, got %d", len(p.NightMarkets))
	}
	g, ok := p.Minigames["mg_stall"]
	if !ok || g.DurationS != 25 || g.Hotspot == nil || g.Hotspot.Start != "20:00" || g.Hotspot.Multiplier != 1.5 {
		t.Errorf("mg_stall config unexpected: %+v", g)
	}
	if len(g.Foods) != 6 {
		t.Errorf("mg_stall foods = %d, want 6", len(g.Foods))
	}
}

func TestContentPackFishing(t *testing.T) {
	p := testPack(t)
	g, ok := p.Minigames["mg_fishing"]
	if !ok || g.DurationS != 30 || g.Hotspot == nil || g.Hotspot.Start != "19:00" || g.Hotspot.End != "23:00" || g.Hotspot.Multiplier != 1.5 {
		t.Errorf("mg_fishing config unexpected: %+v", g)
	}
	if g.DailyRewardedRounds != 5 || len(g.RewardBands) != 4 || g.RewardBands[0][0] != 90 || g.RewardBands[0][1] != 20 {
		t.Errorf("mg_fishing rewards unexpected: %+v", g)
	}
	q, ok := p.Quest("q_fishing")
	if !ok || q.Reward != 30 || q.Trigger != "minigame:mg_fishing" {
		t.Errorf("q_fishing quest unexpected: %+v", q)
	}
	if p.Economy.QuestRewards["q_fishing"] != 30 {
		t.Errorf("q_fishing quest_rewards unexpected: %+v", p.Economy.QuestRewards)
	}
}

func TestContentPackRiddle(t *testing.T) {
	p := testPack(t)
	g, ok := p.Minigames["mg_riddle"]
	if !ok || g.DurationS != 45 || g.DailyRewardedRounds != 5 || len(g.RewardBands) != 4 || g.RewardBands[0][0] != 90 || g.RewardBands[0][1] != 18 {
		t.Errorf("mg_riddle config unexpected: %+v", g)
	}
	if g.Hotspot != nil {
		t.Errorf("mg_riddle should not have a hotspot: %+v", g.Hotspot)
	}
	eco, ok := p.Economy.Minigame["mg_riddle"]
	if !ok || eco.DurationS != 45 || eco.DailyRewardedRounds != 5 {
		t.Errorf("mg_riddle economy unexpected: %+v", eco)
	}
	q, ok := p.Quest("q_riddle")
	if !ok || q.Reward != 30 || q.Trigger != "minigame:mg_riddle" {
		t.Errorf("q_riddle quest unexpected: %+v", q)
	}
	if p.Economy.QuestRewards["q_riddle"] != 30 {
		t.Errorf("q_riddle quest_rewards unexpected: %+v", p.Economy.QuestRewards)
	}
}

func TestOnboardingRewardsContent(t *testing.T) {
	p := testPack(t)
	total := 0
	for _, q := range p.Quests {
		if p.Economy.QuestRewards[q.ID] != q.Reward {
			t.Errorf("quest %s reward %d != quest_rewards %d", q.ID, q.Reward, p.Economy.QuestRewards[q.ID])
		}
		total += q.Reward
	}
	if len(p.Quests) != 6 || total != 210 {
		t.Errorf("quest rewards total = %d across %d quests, want 210 across 6", total, len(p.Quests))
	}
	if p.Economy.SignupBonus != 200 {
		t.Errorf("signup_bonus = %d, want 200", p.Economy.SignupBonus)
	}
}

func TestEventWindowFireworks(t *testing.T) {
	ev := content.Event{ID: "ev_fireworks_sat", Kind: "fireworks", Days: []string{"sat"}, Start: "20:30", DurationS: 300}
	sat := func(h, m, s int) time.Time { return time.Date(2026, 12, 26, h, m, s, 0, cst) }
	if eventActive(ev, sat(20, 29, 59)) {
		t.Error("fireworks active before 20:30")
	}
	if !eventActive(ev, sat(20, 30, 0)) || !eventActive(ev, sat(20, 35, 0)) {
		t.Error("fireworks should be active 20:30-20:35 on Saturday")
	}
	if eventActive(ev, sat(20, 35, 1)) {
		t.Error("fireworks active after 20:35")
	}
	sun := time.Date(2026, 12, 27, 20, 31, 0, 0, cst)
	if eventActive(ev, sun) {
		t.Error("fireworks should not be active on Sunday")
	}
}

func TestEventWindowDates(t *testing.T) {
	nat := content.Event{ID: "ev_fireworks_national_day", Kind: "fireworks",
		Dates: []string{"10-01", "10-02", "10-03", "10-04", "10-05", "10-06", "10-07"}, Start: "20:30", DurationS: 300}
	if !eventActive(nat, time.Date(2026, 10, 3, 20, 30, 0, 0, cst)) {
		t.Error("national day fireworks should be active 2026-10-03 20:30")
	}
	if eventActive(nat, time.Date(2026, 10, 3, 20, 35, 1, 0, cst)) {
		t.Error("national day fireworks should end after 20:35")
	}
	if _, _, dayOK := eventWindow(nat, time.Date(2026, 10, 8, 20, 30, 0, 0, cst)); dayOK {
		t.Error("national day fireworks date rule should not match 10-08")
	}
	if eventActive(nat, time.Date(2026, 10, 8, 20, 31, 0, 0, cst)) {
		t.Error("national day fireworks should be inactive on 10-08")
	}
	army := content.Event{ID: "ev_fireworks_army_day", Kind: "fireworks", Dates: []string{"08-01"}, Start: "20:00", DurationS: 300}
	if !eventActive(army, time.Date(2026, 8, 1, 20, 5, 0, 0, cst)) {
		t.Error("army day fireworks should be active 2026-08-01 20:05")
	}
	ny := content.Event{ID: "ev_fireworks_new_year", Kind: "fireworks", Dates: []string{"12-31"}, Start: "23:30", DurationS: 1800}
	if !eventActive(ny, time.Date(2026, 12, 31, 23, 45, 0, 0, cst)) {
		t.Error("new year fireworks should be active 2026-12-31 23:45")
	}
	if _, _, dayOK := eventWindow(ny, time.Date(2027, 1, 1, 0, 0, 0, 0, cst)); dayOK {
		t.Error("new year fireworks date rule should not match 2027-01-01 00:00")
	}
	if eventActive(ny, time.Date(2027, 1, 1, 0, 0, 0, 0, cst)) {
		t.Error("new year fireworks should be inactive 2027-01-01 00:00")
	}
}
