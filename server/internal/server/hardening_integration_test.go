//go:build integration

package server

import (
	"bytes"
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestIntegrationRateLimitAtomicTTL(t *testing.T) {
	env := newTestEnv(t)
	ctx := context.Background()
	key := "verify_ttl:" + newID()
	if !env.srv.allow(ctx, key, 2, 2*time.Second) || !env.srv.allow(ctx, key, 2, 2*time.Second) {
		t.Fatal("first two requests should be allowed")
	}
	if env.srv.allow(ctx, key, 2, 2*time.Second) {
		t.Fatal("third request should be limited")
	}
	ttl := env.rdb.PTTL(ctx, "rl:"+key).Val()
	if ttl <= 0 || ttl > 2*time.Second {
		t.Errorf("rate limit key TTL = %v, want (0, 2s]", ttl)
	}
}

func TestIntegrationPayloadAndGuestProgressLimits(t *testing.T) {
	env := newTestEnv(t)
	c := env.newClient(t)

	oversized := append([]byte(`{"username":"`), bytes.Repeat([]byte("a"), maxRequestBodyBytes)...)
	oversized = append(oversized, []byte(`"}`)...)
	req, err := http.NewRequest(http.MethodPost, env.base+"/api/v1/auth/register", bytes.NewReader(oversized))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusRequestEntityTooLarge {
		t.Errorf("oversized body status = %d, want 413", resp.StatusCode)
	}

	r := env.register(t, c, "limituser1", "边界测试", "10.9.0.1", map[string]any{
		"guest_progress": map[string]any{"quests": make([]string, maxGuestQuests+1)},
	})
	if r.status != http.StatusBadRequest || r.body["code"] != "invalid_param" {
		t.Errorf("over-limit guest progress status = %d body = %s", r.status, r.raw)
	}
}

func TestIntegrationWebSocketOriginCheck(t *testing.T) {
	env := newTestEnv(t)
	c := env.newClient(t)
	r := env.register(t, c, "wsorigin1", "来源测试", "10.9.0.2", nil)
	mustStatus(t, "register", r, 201)

	u, err := http.NewRequest(http.MethodGet, env.base, nil)
	if err != nil {
		t.Fatal(err)
	}
	var cookie string
	for _, ck := range c.Jar.Cookies(u.URL) {
		if ck.Name == "nc_sid" {
			cookie = "nc_sid=" + ck.Value
		}
	}
	if cookie == "" {
		t.Fatal("missing session cookie")
	}

	// Valid same-origin handshake succeeds (no Origin header, native client).
	wsBase := "ws" + strings.TrimPrefix(env.base, "http")
	conn, _, err := websocket.Dial(context.Background(), wsBase+"/ws/v1/presence", &websocket.DialOptions{
		HTTPHeader: http.Header{"Cookie": {cookie}},
	})
	if err != nil {
		t.Fatalf("dial without origin: %v", err)
	}
	_ = conn.Close(websocket.StatusNormalClosure, "")

	// Cross-origin browser handshake is rejected.
	headers := http.Header{"Cookie": {cookie}}
	headers.Set("Origin", "https://evil.example")
	_, resp, err := websocket.Dial(context.Background(), wsBase+"/ws/v1/presence", &websocket.DialOptions{HTTPHeader: headers})
	if err == nil {
		t.Fatal("cross-origin WebSocket should be rejected")
	}
	if resp != nil && resp.StatusCode != http.StatusForbidden {
		t.Errorf("cross-origin status = %d, want 403", resp.StatusCode)
	}
}
