package server

import (
	"strings"
	"testing"
	"time"
)

func TestNormalizeChatBody(t *testing.T) {
	okCases := []struct {
		raw  string
		want string
	}{
		{"你好南昌", "你好南昌"},
		{"  hello   world  ", "hello world"},
		{"第一行\n\t第二行", "第一行 第二行"},
		{"多  个\n\n空白 \t 合并", "多 个 空白 合并"},
		{strings.Repeat("字", 80), strings.Repeat("字", 80)},
	}
	for _, tc := range okCases {
		got, code, msg := normalizeChatBody(tc.raw)
		if code != "" || msg != "" {
			t.Errorf("normalizeChatBody(%q) rejected: code=%q msg=%q", tc.raw, code, msg)
			continue
		}
		if got != tc.want {
			t.Errorf("normalizeChatBody(%q) = %q, want %q", tc.raw, got, tc.want)
		}
	}

	errCases := []struct {
		raw  string
		code string
	}{
		{"", "invalid_param"},
		{"   \n\t  ", "invalid_param"},
		{strings.Repeat("字", 81), "invalid_param"},
		{"你好 傻逼 test", "sensitive"},
	}
	for _, tc := range errCases {
		_, code, msg := normalizeChatBody(tc.raw)
		if code != tc.code {
			t.Errorf("normalizeChatBody(%q) code = %q, want %q", tc.raw, code, tc.code)
		}
		if msg == "" {
			t.Errorf("normalizeChatBody(%q) returned empty error message", tc.raw)
		}
	}
	if _, code, msg := normalizeChatBody("你这个傻逼"); code != "sensitive" || msg != "消息包含敏感词" {
		t.Errorf("sensitive error = (%q, %q), want (sensitive, 消息包含敏感词)", code, msg)
	}
}

func TestChatRateLimiter(t *testing.T) {
	var l chatRateLimiter
	t0 := time.Unix(1000, 0)
	if !l.allow(t0) {
		t.Fatal("first message should be allowed")
	}
	if l.allow(t0.Add(500 * time.Millisecond)) {
		t.Fatal("message within 1.5s should be denied")
	}
	if !l.allow(t0.Add(1500 * time.Millisecond)) {
		t.Fatal("message at 1.5s boundary should be allowed")
	}
	// 8 more spaced messages reach the 10/minute cap.
	now := t0.Add(1500 * time.Millisecond)
	for i := 0; i < 8; i++ {
		now = now.Add(1500 * time.Millisecond)
		if now.Sub(t0) >= time.Minute {
			t.Fatalf("test setup exceeded one minute window at step %d", i)
		}
		if !l.allow(now) {
			t.Fatalf("message %d within minute quota should be allowed", i+3)
		}
	}
	next := now.Add(1500 * time.Millisecond)
	if l.allow(next) {
		t.Fatal("11th message within a minute should be denied")
	}
	if !l.allow(t0.Add(time.Minute)) {
		t.Fatal("message after the minute window should be allowed")
	}
}

func TestWithinChatRange(t *testing.T) {
	cases := []struct {
		ax, az, bx, bz float64
		want           bool
	}{
		{0, 0, 0, 0, true},
		{0, 0, 150, 0, true},
		{0, 0, 0, 150, true},
		{0, 0, 150.01, 0, false},
		{0, 0, 0, -150.01, false},
		{100, 100, 60, 220, true},
		{100, 100, 400, 400, false},
	}
	for _, tc := range cases {
		if got := withinChatRange(tc.ax, tc.az, tc.bx, tc.bz); got != tc.want {
			t.Errorf("withinChatRange(%v,%v,%v,%v) = %v, want %v", tc.ax, tc.az, tc.bx, tc.bz, got, tc.want)
		}
	}
}
