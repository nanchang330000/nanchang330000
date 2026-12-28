//go:build integration

package server

import "testing"

// Login trims surrounding whitespace the same way registration does, while
// keeping usernames case-sensitive.
func TestIntegrationLoginTrimsUsernameWhitespace(t *testing.T) {
	env := newTestEnv(t)
	c := env.newClient(t)
	mustStatus(t, "register", env.register(t, c, "TrimUser_1", "空格测试", "10.9.0.1", nil), 201)

	padded := env.newClient(t)
	r := env.call(t, padded, "POST", "/api/v1/auth/login", map[string]any{
		"username": "  TrimUser_1  ", "password": "Test12345",
	}, map[string]string{"X-Forwarded-For": "10.9.0.2"})
	mustStatus(t, "padded login", r, 200)

	wrongCase := env.newClient(t)
	r = env.call(t, wrongCase, "POST", "/api/v1/auth/login", map[string]any{
		"username": "trimuser_1", "password": "Test12345",
	}, map[string]string{"X-Forwarded-For": "10.9.0.3"})
	if r.status != 401 || r.body["code"] != "unauthorized" {
		t.Fatalf("wrong-case login = %d %s, want 401 unauthorized", r.status, r.raw)
	}
}
