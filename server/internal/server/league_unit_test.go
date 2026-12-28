package server

import (
	"testing"
	"time"
)

func TestResolveSeasonWindow(t *testing.T) {
	now := time.Date(2026, 12, 28, 10, 0, 0, 0, cst)

	// Both bounds omitted: starts now, ends 30 days later.
	starts, ends, msg := resolveSeasonWindow(now, "", "")
	if msg != "" || !starts.Equal(now) || !ends.Equal(now.AddDate(0, 0, 30)) {
		t.Fatalf("default window = %v..%v msg=%q", starts, ends, msg)
	}

	// Future start with omitted end must default relative to the start, not now.
	future := now.AddDate(0, 0, 45)
	starts, ends, msg = resolveSeasonWindow(now, future.Format(time.RFC3339), "")
	if msg != "" || !starts.Equal(future) || !ends.Equal(future.AddDate(0, 0, 30)) {
		t.Fatalf("future-start window = %v..%v msg=%q", starts, ends, msg)
	}

	// Explicit valid end wins.
	explicitEnd := future.AddDate(0, 0, 7)
	starts, ends, msg = resolveSeasonWindow(now, future.Format(time.RFC3339), explicitEnd.Format(time.RFC3339))
	if msg != "" || !starts.Equal(future) || !ends.Equal(explicitEnd) {
		t.Fatalf("explicit window = %v..%v msg=%q", starts, ends, msg)
	}

	// Invalid formats and reversed bounds report the expected validation messages.
	cases := []struct {
		name, startsRaw, endsRaw, wantMsg string
	}{
		{"bad start", "2026/12/28", "", "开始时间格式应为 RFC3339"},
		{"bad end", "", "not-a-time", "结束时间格式应为 RFC3339"},
		{"end equals start", future.Format(time.RFC3339), future.Format(time.RFC3339), "结束时间必须晚于开始时间"},
		{"end before start", future.Format(time.RFC3339), now.Format(time.RFC3339), "结束时间必须晚于开始时间"},
	}
	for _, tc := range cases {
		if _, _, got := resolveSeasonWindow(now, tc.startsRaw, tc.endsRaw); got != tc.wantMsg {
			t.Errorf("%s: msg = %q, want %q", tc.name, got, tc.wantMsg)
		}
	}
}
