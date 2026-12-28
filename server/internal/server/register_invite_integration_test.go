//go:build integration

package server

import "testing"

// Invite codes are stored uppercase by admin creation; registration must accept
// lowercase / padded input from the player instead of reporting invalid.
func TestIntegrationRegisterInviteCodeNormalized(t *testing.T) {
	env := newTestEnv(t)
	admin := env.newClient(t)
	mustStatus(t, "admin login", env.call(t, admin, "POST", "/admin/api/v1/auth/login", map[string]any{
		"username": "admin", "password": "Admin12345",
	}, nil), 200)
	// Toggle invite requirement through the same admin API operators use.
	r := env.call(t, admin, "PUT", "/admin/api/v1/flags/invite_required", map[string]any{"value": true}, nil)
	mustStatus(t, "enable invite_required", r, 200)
	r = env.call(t, admin, "POST", "/admin/api/v1/invites", map[string]any{"code": "beta_code_1", "max_uses": 1}, nil)
	mustStatus(t, "create invite", r, 201)
	if r.body["code"] != "BETA_CODE_1" {
		t.Fatalf("invite code stored = %v, want BETA_CODE_1", r.body["code"])
	}

	c := env.newClient(t)
	r = env.register(t, c, "invite_user_1", "邀请测试", "10.11.0.1", map[string]any{
		"invite_code": "  beta_code_1  ",
	})
	mustStatus(t, "register with lowercase padded invite", r, 201)

	// The single-use code is now exhausted for the next registration.
	c2 := env.newClient(t)
	r = env.register(t, c2, "invite_user_2", "邀请测试二", "10.11.0.2", map[string]any{
		"invite_code": "BETA_CODE_1",
	})
	if r.status != 409 || r.body["code"] != "invite_invalid" {
		t.Fatalf("exhausted invite = %d %s, want 409 invite_invalid", r.status, r.raw)
	}
}
