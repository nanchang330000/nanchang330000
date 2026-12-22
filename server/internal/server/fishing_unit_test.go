package server

import (
	"encoding/json"
	"testing"
	"time"

	"online-nanchang/server/internal/content"
)

func TestDailyFishingFishParityAndDeterminism(t *testing.T) {
	p := testPack(t)
	_, slot, ok := p.FishingSpotSlot("fish_tengwangge", "fish_tengwangge_west")
	if !ok {
		t.Fatal("missing fixture slot fish_tengwangge_west")
	}
	orig := append([]string(nil), slot.Fish...)
	got := content.DailyFishingFish(slot.Fish, "2026-12-22", "fish_tengwangge", "fish_tengwangge_west")
	want := []string{"fish_bream", "fish_mandarin", "fish_golden", "fish_crucian", "fish_catfish"}
	if len(got) != len(want) {
		t.Fatalf("daily pool = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("daily pool = %v, want %v", got, want)
		}
	}
	// Deterministic across calls and different days change the selection.
	if again := content.DailyFishingFish(slot.Fish, "2026-12-22", "fish_tengwangge", "fish_tengwangge_west"); len(again) != len(got) || again[0] != got[0] || again[4] != got[4] {
		t.Errorf("DailyFishingFish not deterministic: %v vs %v", again, got)
	}
	other := content.DailyFishingFish(slot.Fish, "2026-01-01", "fish_tengwangge", "fish_tengwangge_west")
	if len(other) != 5 {
		t.Errorf("other day pool length = %d, want 5", len(other))
	}
	// The input slice must not be mutated.
	for i := range orig {
		if slot.Fish[i] != orig[i] {
			t.Fatalf("input pool mutated: %v", slot.Fish)
		}
	}
}

func TestDailyFishingFishShortPool(t *testing.T) {
	pool := []string{"fish_c", "fish_a", "fish_b"}
	got := content.DailyFishingFish(pool, "2026-12-22", "fish_qiushui", "fish_qiushui_bank")
	if len(got) != 3 {
		t.Fatalf("short pool length = %d, want 3", len(got))
	}
	seen := map[string]bool{}
	for _, id := range got {
		seen[id] = true
	}
	for _, id := range pool {
		if !seen[id] {
			t.Errorf("short pool missing %s: %v", id, got)
		}
	}
	if got := content.DailyFishingFish(nil, "2026-12-22", "a", "b"); len(got) != 0 {
		t.Errorf("empty pool = %v, want empty", got)
	}
}

func TestParseFishingStepsValidation(t *testing.T) {
	p := testPack(t)
	game := p.Minigames["mg_fishing"]
	raw := func(steps ...map[string]any) []json.RawMessage {
		out := make([]json.RawMessage, 0, len(steps))
		for _, s := range steps {
			b, _ := json.Marshal(s)
			out = append(out, b)
		}
		return out
	}
	// Empty steps stay valid.
	if catches, err := parseFishingSteps(nil, game, fishingSessionContext{}); err != nil || len(catches) != 0 {
		t.Errorf("empty steps = %v, %v; want empty nil error", catches, err)
	}
	// Miss entries are skipped, including their fish field.
	catches, err := parseFishingSteps(raw(
		map[string]any{"fish": "", "quality": "miss"},
		map[string]any{"fish": "fish_carp", "quality": "good"},
		map[string]any{"fish": "fish_carp", "quality": "perfect"},
	), game, fishingSessionContext{})
	if err != nil {
		t.Fatalf("valid steps rejected: %v", err)
	}
	if len(catches) != 1 || catches[0].Fish != "fish_carp" || catches[0].Count != 2 || catches[0].BestQuality != "perfect" {
		t.Errorf("aggregated catches = %+v", catches)
	}
	// Unknown or missing fish and bad quality are rejected.
	unknownFish := []struct {
		name  string
		steps []json.RawMessage
	}{
		{"unknown fish", raw(map[string]any{"fish": "fish_nope", "quality": "ok"})},
		{"missing fish", raw(map[string]any{"fish": "", "quality": "ok"})},
		{"bad quality", raw(map[string]any{"fish": "fish_carp", "quality": "great"})},
		{"daily restriction", raw(map[string]any{"fish": "fish_golden", "quality": "ok"})},
	}
	for _, tc := range unknownFish {
		ctx := fishingSessionContext{}
		if tc.name == "daily restriction" {
			ctx = fishingSessionContext{DailyFish: []string{"fish_carp", "fish_crucian"}}
		}
		if _, err := parseFishingSteps(tc.steps, game, ctx); err == nil {
			t.Errorf("%s: expected rejection", tc.name)
		}
	}
	// Old sessions without context allow any compendium fish.
	if _, err := parseFishingSteps(raw(map[string]any{"fish": "fish_longbarbel", "quality": "ok"}), game, fishingSessionContext{}); err != nil {
		t.Errorf("old session rejected compendium fish: %v", err)
	}
}

func TestFishingQualityRank(t *testing.T) {
	if fishingQualityRank("perfect") <= fishingQualityRank("good") ||
		fishingQualityRank("good") <= fishingQualityRank("ok") ||
		fishingQualityRank("ok") <= fishingQualityRank("nope") {
		t.Errorf("quality rank order unexpected: %d %d %d %d",
			fishingQualityRank("perfect"), fishingQualityRank("good"), fishingQualityRank("ok"), fishingQualityRank("nope"))
	}
	if betterFishingQuality("good", "perfect") != "perfect" {
		t.Error("betterFishingQuality should upgrade good to perfect")
	}
	if betterFishingQuality("perfect", "good") != "perfect" {
		t.Error("betterFishingQuality should keep perfect")
	}
	if betterFishingQuality("ok", "ok") != "ok" {
		t.Error("betterFishingQuality same quality")
	}
}

func TestWeekStartCST(t *testing.T) {
	// 2026-12-22 is a Tuesday; the week starts Monday 2026-12-21 00:00 CST.
	tue := time.Date(2026, 12, 22, 15, 30, 0, 0, cst)
	got := weekStartCST(tue)
	want := time.Date(2026, 12, 21, 0, 0, 0, 0, cst)
	if !got.Equal(want) {
		t.Errorf("weekStartCST(Tue) = %v, want %v", got, want)
	}
	sun := time.Date(2026, 12, 27, 23, 59, 0, 0, cst)
	if got := weekStartCST(sun); !got.Equal(want) {
		t.Errorf("weekStartCST(Sun) = %v, want %v", got, want)
	}
	mon := time.Date(2026, 12, 21, 0, 0, 0, 0, cst)
	if got := weekStartCST(mon); !got.Equal(mon) {
		t.Errorf("weekStartCST(Mon 00:00) = %v, want %v", got, mon)
	}
	// Saturday 23:30 UTC is Sunday 07:30 CST, which still belongs to the same week.
	utcSat := time.Date(2026, 12, 26, 23, 30, 0, 0, time.UTC)
	if got := weekStartCST(utcSat); !got.Equal(want) {
		t.Errorf("weekStartCST(Sat UTC) = %v, want %v", got, want)
	}
}
