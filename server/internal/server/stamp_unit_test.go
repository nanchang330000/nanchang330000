package server

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestNormalizeStampSource(t *testing.T) {
	if got := normalizeStampSource(""); got != "crossing" {
		t.Errorf("blank source = %q, want crossing", got)
	}
	if got := normalizeStampSource("   \t "); got != "crossing" {
		t.Errorf("whitespace source = %q, want crossing", got)
	}
	if got := normalizeStampSource("  arrive  "); got != "arrive" {
		t.Errorf("trimmed source = %q, want arrive", got)
	}
	long := strings.Repeat("过", 40)
	got := normalizeStampSource(long)
	if utf8.RuneCountInString(got) != 32 || !utf8.ValidString(got) {
		t.Errorf("long source len=%d valid=%v, want 32 valid runes", utf8.RuneCountInString(got), utf8.ValidString(got))
	}
}
