package server

import (
	"testing"
	"time"
)

func TestDailyCheckinRewardLadder(t *testing.T) {
	cases := map[int]int{
		0: 10, 1: 10, 2: 12, 3: 15, 4: 18, 5: 20, 6: 25, 7: 35, 10: 35,
	}
	for streak, want := range cases {
		if got := dailyCheckinReward(streak); got != want {
			t.Errorf("dailyCheckinReward(%d) = %d, want %d", streak, got, want)
		}
	}
}

func TestDailyNextReward(t *testing.T) {
	cases := map[int]int{
		0:  10, // no streak yet -> first check-in pays 10
		1:  12, // checked in day 1 / streak from yesterday 1 -> next pays day-2 reward
		2:  15,
		3:  18,
		4:  20,
		5:  25,
		6:  35,
		7:  35,
		10: 35,
	}
	for streak, want := range cases {
		if got := dailyNextReward(streak); got != want {
			t.Errorf("dailyNextReward(%d) = %d, want %d", streak, got, want)
		}
	}
	if got := dailyNextReward(-3); got != 10 {
		t.Errorf("dailyNextReward(-3) = %d, want 10", got)
	}
}

func TestDailyDayBoundsCST(t *testing.T) {
	// 2026-12-22 16:30 UTC == 2026-12-23 00:30 CST.
	now := time.Date(2026, 12, 22, 16, 30, 0, 0, time.UTC)
	day, start, prev := dailyDayBounds(now)
	if day != "2026-12-23" {
		t.Errorf("day = %q, want 2026-12-23", day)
	}
	if prev != "2026-12-22" {
		t.Errorf("prev = %q, want 2026-12-22", prev)
	}
	wantStart := time.Date(2026, 12, 22, 16, 0, 0, 0, time.UTC)
	if !start.Equal(wantStart) {
		t.Errorf("start = %v, want %v", start, wantStart)
	}
}

func TestDailyCommissionCatalog(t *testing.T) {
	if len(dailyCommissionDefs) != 3 {
		t.Fatalf("len(dailyCommissionDefs) = %d, want 3", len(dailyCommissionDefs))
	}
	for _, d := range dailyCommissionDefs {
		got, ok := dailyCommissionByID(d.ID)
		if !ok || got.Reward <= 0 || got.Target <= 0 {
			t.Errorf("invalid daily commission def: %+v", d)
		}
	}
	if _, ok := dailyCommissionByID("daily_unknown"); ok {
		t.Errorf("expected unknown commission id to miss")
	}
	if !isEarningReason("daily_checkin") || !isEarningReason("daily_commission") {
		t.Errorf("daily earning reasons must be recognized by isEarningReason")
	}
}
