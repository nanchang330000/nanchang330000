package server

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"

	"online-nanchang/server/internal/config"
)

// fakeLimiter speaks minimal RESP so allow() can be tested without extra deps.
type fakeLimiter struct {
	ln           net.Listener
	mu           sync.Mutex
	counts       map[string]int64
	expiry       map[string]time.Time
	fail         bool
	lastWindowMs int64
	lastScript   string
}

func newFakeLimiter(t *testing.T) *fakeLimiter {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	f := &fakeLimiter{ln: ln, counts: map[string]int64{}, expiry: map[string]time.Time{}}
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go f.handle(conn)
		}
	}()
	t.Cleanup(func() { _ = ln.Close() })
	return f
}

func readRespCommand(r *bufio.Reader) ([]string, error) {
	line, err := r.ReadString('\n')
	if err != nil {
		return nil, err
	}
	line = strings.TrimRight(line, "\r\n")
	if !strings.HasPrefix(line, "*") {
		return nil, fmt.Errorf("unexpected resp line %q", line)
	}
	n, err := strconv.Atoi(line[1:])
	if err != nil {
		return nil, err
	}
	args := make([]string, 0, n)
	for i := 0; i < n; i++ {
		l, err := r.ReadString('\n')
		if err != nil {
			return nil, err
		}
		l = strings.TrimRight(l, "\r\n")
		size, err := strconv.Atoi(strings.TrimPrefix(l, "$"))
		if err != nil {
			return nil, err
		}
		buf := make([]byte, size+2)
		if _, err := io.ReadFull(r, buf); err != nil {
			return nil, err
		}
		args = append(args, string(buf[:size]))
	}
	return args, nil
}

func (f *fakeLimiter) handle(conn net.Conn) {
	defer conn.Close()
	r := bufio.NewReader(conn)
	for {
		args, err := readRespCommand(r)
		if err != nil {
			return
		}
		if len(args) == 0 {
			continue
		}
		switch strings.ToUpper(args[0]) {
		case "CLIENT", "PING", "AUTH", "SELECT":
			_, _ = io.WriteString(conn, "+OK\r\n")
		case "EVALSHA":
			_, _ = io.WriteString(conn, "-NOSCRIPT No matching script. Please use EVAL.\r\n")
		case "EVAL":
			key := args[3]
			ms, _ := strconv.ParseInt(args[len(args)-1], 10, 64)
			f.mu.Lock()
			f.lastWindowMs = ms
			f.lastScript = args[1]
			fail := f.fail
			if !fail {
				if exp, ok := f.expiry[key]; ok && time.Now().After(exp) {
					delete(f.counts, key)
					delete(f.expiry, key)
				}
				f.counts[key]++
				n := f.counts[key]
				if n == 1 {
					f.expiry[key] = time.Now().Add(time.Duration(ms) * time.Millisecond)
				}
				f.mu.Unlock()
				_, _ = fmt.Fprintf(conn, ":%d\r\n", n)
			} else {
				f.mu.Unlock()
				_, _ = io.WriteString(conn, "-ERR simulated redis outage\r\n")
			}
		default:
			_, _ = io.WriteString(conn, "-ERR unsupported command\r\n")
		}
	}
}

func (f *fakeLimiter) client() *redis.Client {
	return redis.NewClient(&redis.Options{Addr: f.ln.Addr().String()})
}

func captureLogs(t *testing.T, fn func()) string {
	t.Helper()
	var buf bytes.Buffer
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	defer slog.SetDefault(prev)
	fn()
	return buf.String()
}

func TestAllowEnforcesLimitAndExpiry(t *testing.T) {
	f := newFakeLimiter(t)
	s := testServer(t)
	s.rdb = f.client()
	defer s.rdb.Close()

	ctx := context.Background()
	if !s.allow(ctx, "unit", 2, 120*time.Millisecond) || !s.allow(ctx, "unit", 2, 120*time.Millisecond) {
		t.Fatal("first two requests should be allowed")
	}
	if s.allow(ctx, "unit", 2, 120*time.Millisecond) {
		t.Fatal("third request should be rate limited")
	}
	f.mu.Lock()
	ms := f.lastWindowMs
	f.mu.Unlock()
	if ms != 120 {
		t.Errorf("window passed to script = %d ms, want 120", ms)
	}
	time.Sleep(150 * time.Millisecond)
	if !s.allow(ctx, "unit", 2, 120*time.Millisecond) {
		t.Fatal("counter should reset after window expiry")
	}
}

func TestAllowFailsOpenAndLogsOnRedisError(t *testing.T) {
	f := newFakeLimiter(t)
	f.fail = true
	s := testServer(t)
	s.rdb = f.client()
	defer s.rdb.Close()

	var allowed bool
	logs := captureLogs(t, func() {
		allowed = s.allow(context.Background(), "unit-error", 1, time.Minute)
	})
	if !allowed {
		t.Fatal("expected fail-open on Redis outage")
	}
	if !strings.Contains(logs, "rate_limiter_redis_error") || !strings.Contains(logs, "unit-error") {
		t.Errorf("expected rate limiter error log, got %q", logs)
	}
}

func TestRateLimitScriptAtomicExpire(t *testing.T) {
	f := newFakeLimiter(t)
	s := testServer(t)
	s.rdb = f.client()
	defer s.rdb.Close()
	s.allow(context.Background(), "script-check", 1, time.Minute)
	f.mu.Lock()
	script := f.lastScript
	f.mu.Unlock()
	for _, want := range []string{"redis.call('INCR'", "redis.call('PEXPIRE'", "redis.call('PTTL'"} {
		if !strings.Contains(script, want) {
			t.Errorf("Lua script missing %s: %s", want, script)
		}
	}
}

func TestFailErrLogsContextWithoutLeakingDetail(t *testing.T) {
	gin.SetMode(gin.ReleaseMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/api/v1/save", nil)
	c.Set("request_id", "req-123")

	logs := captureLogs(t, func() {
		failErr(c, errors.New("internal-db-detail-should-not-leak"))
	})
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500", w.Code)
	}
	if strings.Contains(w.Body.String(), "internal-db-detail-should-not-leak") {
		t.Errorf("error detail leaked to client: %s", w.Body.String())
	}
	for _, want := range []string{"server_error", "POST", "/api/v1/save", "status=500", "req-123", "internal-db-detail-should-not-leak"} {
		if !strings.Contains(logs, want) {
			t.Errorf("log missing %q: %s", want, logs)
		}
	}
}

func TestBodyLimitRejectsOversizedPayload(t *testing.T) {
	s := testServer(t)
	// Valid JSON that exceeds the limit so the decoder actually reads past it.
	body := append([]byte(`{"username":"`), bytes.Repeat([]byte("a"), maxRequestBodyBytes)...)
	body = append(body, []byte(`"}`)...)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/register", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	s.Router().ServeHTTP(w, req)
	if w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status = %d, want 413", w.Code)
	}
	if !strings.Contains(w.Body.String(), "payload_too_large") {
		t.Errorf("unexpected body: %s", w.Body.String())
	}
}

func TestValidateGuestProgressLimits(t *testing.T) {
	if err := validateGuestProgress(nil); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name string
		gp   guestProgress
	}{
		{"quests", guestProgress{Quests: make([]string, maxGuestQuests+1)}},
		{"stamps", guestProgress{Stamps: make([]string, maxGuestStamps+1)}},
		{"discoveries", guestProgress{Discoveries: make([]string, maxGuestDiscoveries+1)}},
		{"accessories", guestProgress{Accessories: make([]string, maxGuestAccessories+1)}},
		{"game_best", guestProgress{GameBest: func() map[string]int {
			m := map[string]int{}
			for i := 0; i <= maxGuestGameBests; i++ {
				m[strconv.Itoa(i)] = 1
			}
			return m
		}()}},
		{"fish_catches", guestProgress{FishCatches: func() map[string]struct {
			Count       int    `json:"count"`
			BestQuality string `json:"best_quality"`
		} {
			m := map[string]struct {
				Count       int    `json:"count"`
				BestQuality string `json:"best_quality"`
			}{}
			for i := 0; i <= maxGuestFishCatches; i++ {
				m[strconv.Itoa(i)] = struct {
					Count       int    `json:"count"`
					BestQuality string `json:"best_quality"`
				}{Count: 1, BestQuality: "good"}
			}
			return m
		}()}},
		{"appearance", guestProgress{Appearance: func() map[string]string {
			m := map[string]string{}
			for i := 0; i <= maxGuestAppearance; i++ {
				m[strconv.Itoa(i)] = "1"
			}
			return m
		}()}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if err := validateGuestProgress(&tc.gp); err == nil || !strings.Contains(err.Error(), tc.name) {
				t.Errorf("expected limit error for %s, got %v", tc.name, err)
			}
		})
	}
	atLimit := guestProgress{
		Quests:      make([]string, maxGuestQuests),
		Stamps:      make([]string, maxGuestStamps),
		Discoveries: make([]string, maxGuestDiscoveries),
		Accessories: make([]string, maxGuestAccessories),
	}
	if err := validateGuestProgress(&atLimit); err != nil {
		t.Errorf("exact limit should be accepted: %v", err)
	}
}

func TestOriginGuard(t *testing.T) {
	s := testServer(t)
	s.cfg.AllowedOrigins = []string{"https://allowed.example"}
	r := gin.New()
	r.Use(s.originGuard)
	r.POST("/api/v1/save", func(c *gin.Context) { c.Status(http.StatusOK) })

	cases := []struct {
		name    string
		origin  string
		referer string
		proto   string
		want    int
	}{
		{"same origin", "http://game.local", "", "", 200},
		{"same origin via proxy", "https://game.local", "", "https", 200},
		{"scheme mismatch", "https://game.local", "", "", 403},
		{"foreign origin", "http://evil.example", "", "", 403},
		{"null origin", "null", "", "", 403},
		{"origin with path", "http://game.local/evil", "", "", 403},
		{"allowed origin", "https://allowed.example", "", "", 200},
		{"no origin native client", "", "", "", 200},
		{"no origin foreign referer", "", "http://evil.example/page", "", 403},
		{"no origin same referer", "", "http://game.local/page", "", 200},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodPost, "http://game.local/api/v1/save", nil)
			if tc.origin != "" {
				req.Header.Set("Origin", tc.origin)
			}
			if tc.referer != "" {
				req.Header.Set("Referer", tc.referer)
			}
			if tc.proto != "" {
				req.Header.Set("X-Forwarded-Proto", tc.proto)
			}
			r.ServeHTTP(w, req)
			if w.Code != tc.want {
				t.Errorf("status = %d, want %d (%s)", w.Code, tc.want, w.Body.String())
			}
		})
	}
}

func TestLoadAdminPasswordHasNoHardcodedDefault(t *testing.T) {
	t.Setenv("ADMIN_PASSWORD", "")
	if cfg := config.Load(); cfg.AdminPassword != "" {
		t.Error("expected empty ADMIN_PASSWORD when unset")
	}
}
