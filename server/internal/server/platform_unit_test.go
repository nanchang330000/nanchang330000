package server

import (
	"encoding/json"
	"testing"
	"time"
)

func TestTruncatePreservesRunes(t *testing.T) {
	cases := []struct {
		name string
		in   string
		n    int
		want string
	}{
		{"short", "洪城", 5, "洪城"},
		{"rune cut", "洪城abc", 2, "洪城"},
		{"zero", "洪城", 0, ""},
		{"negative", "洪城", -1, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := truncate(tc.in, tc.n); got != tc.want {
				t.Fatalf("truncate(%q, %d) = %q, want %q", tc.in, tc.n, got, tc.want)
			}
		})
	}
}

func TestParseClientTSFormats(t *testing.T) {
	want := time.Date(2026, 12, 28, 10, 0, 0, 0, time.UTC)
	cases := []struct {
		name string
		raw  string
	}{
		{"rfc3339", `"2026-12-28T10:00:00Z"`},
		{"rfc3339 nano", `"2026-12-28T10:00:00.000000000Z"`},
		{"unix milliseconds", `1798452000000`},
		{"unix seconds", `1798452000`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := parseClientTS(json.RawMessage(tc.raw)); !got.Equal(want) {
				t.Fatalf("parseClientTS(%s) = %s, want %s", tc.raw, got, want)
			}
		})
	}
}
