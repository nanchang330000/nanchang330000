package server

import (
	"fmt"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestNormalizeSensitiveWordList(t *testing.T) {
	got, err := normalizeSensitiveWordList([]string{"  FUCK ", "傻逼", "fuck", " 傻逼 "})
	if err != nil {
		t.Fatalf("normalize valid list: %v", err)
	}
	if len(got) != 2 || got[0] != "fuck" || got[1] != "傻逼" {
		t.Errorf("normalize valid list = %v, want [fuck 傻逼]", got)
	}

	badCases := []struct {
		name string
		in   []string
	}{
		{"empty list", nil},
		{"blank word", []string{"ok", "   "}},
		{"too long", []string{strings.Repeat("字", 31)}},
		{"too many", func() []string {
			words := make([]string, 201)
			for i := range words {
				words[i] = fmt.Sprintf("w%03d", i)
			}
			return words
		}()},
	}
	for _, tc := range badCases {
		if _, err := normalizeSensitiveWordList(tc.in); err == nil {
			t.Errorf("%s: expected error", tc.name)
		}
	}

	// 30 runes is the boundary and 200 unique words is the cap.
	thirty := strings.Repeat("字", 30)
	if _, err := normalizeSensitiveWordList([]string{thirty}); err != nil {
		t.Errorf("30 rune word rejected: %v", err)
	}
	maxWords := make([]string, 200)
	for i := range maxWords {
		maxWords[i] = fmt.Sprintf("w%03d", i)
	}
	if out, err := normalizeSensitiveWordList(maxWords); err != nil || len(out) != 200 {
		t.Errorf("200 words rejected: len=%d err=%v", len(out), err)
	}
}

func TestModerationCache(t *testing.T) {
	s := testServer(t)
	defaults := s.sensitiveWordList()
	if len(defaults) == 0 {
		t.Fatal("default sensitive words not loaded when db is nil")
	}
	for i := 1; i < len(defaults); i++ {
		if defaults[i-1] > defaults[i] {
			t.Fatalf("sensitive word list not sorted: %v", defaults)
		}
	}
	for _, w := range defaults {
		if w != strings.ToLower(strings.TrimSpace(w)) || w == "" {
			t.Errorf("sensitive word %q is not normalized", w)
		}
	}
	if !s.hasSensitive("你是个 FUCK") || !s.hasSensitive("傻逼") {
		t.Error("server cache missed default words")
	}
	if s.hasSensitive("南昌拌粉真好吃") {
		t.Error("server cache flagged clean text")
	}
	if out := s.filterSensitive("傻逼 和 傻逼"); strings.Contains(out, "傻逼") {
		t.Errorf("filterSensitive left word: %q", out)
	}
	// Unicode lowercase must not shift byte offsets or split runes.
	for _, in := range []string{"İfuck", "İ fuck", "Kfuck", "fuckİ"} {
		out := s.filterSensitive(in)
		if !utf8.ValidString(out) {
			t.Errorf("filterSensitive(%q) produced invalid UTF-8: %q", in, out)
		}
		if strings.Contains(strings.ToLower(out), "fuck") {
			t.Errorf("filterSensitive(%q) left word: %q", in, out)
		}
	}
	if got := s.filterSensitive("İfuck"); got != "İ***" {
		t.Errorf("filterSensitive(İfuck) = %q, want %q", got, "İ***")
	}
	if got := filterSensitive("İfuck"); got != "İ***" {
		t.Errorf("package filterSensitive(İfuck) = %q, want %q", got, "İ***")
	}

	s.setSensitiveWords([]string{"自定义词", "aaa"})
	if got := s.sensitiveWordList(); len(got) != 2 || got[0] != "aaa" || got[1] != "自定义词" {
		t.Errorf("word list after replace = %v", got)
	}
	if !s.hasSensitive("这里有自定义词") || !s.hasSensitive("aaa") {
		t.Error("server cache did not pick up replacement words")
	}
	if s.hasSensitive("你是傻逼吗") {
		t.Error("server cache still matches removed default word")
	}
	if !hasSensitive("你是傻逼吗") {
		t.Error("package-level default list should stay intact")
	}
}
