//go:build integration

package server

import (
	"testing"
	"time"
)

func TestIntegrationAdminAnnouncementUpdateEndsAfterStart(t *testing.T) {
	env := newTestEnv(t)
	admin := env.newClient(t)
	mustStatus(t, "admin login", env.call(t, admin, "POST", "/admin/api/v1/auth/login", map[string]any{
		"username": "admin", "password": "Admin12345",
	}, nil), 200)

	ends := time.Now().Add(24 * time.Hour).UTC().Format(time.RFC3339)
	r := env.call(t, admin, "POST", "/admin/api/v1/announcements", map[string]any{
		"title": "测试公告", "body": "公告正文", "ends_at": ends,
	}, nil)
	mustStatus(t, "create announcement", r, 201)
	id := r.body["id"].(string)

	// ends_at before the announcement's starts_at must be rejected.
	past := time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)
	r = env.call(t, admin, "PATCH", "/admin/api/v1/announcements/"+id, map[string]any{"ends_at": past}, nil)
	if r.status != 400 || r.body["code"] != "invalid_param" {
		t.Fatalf("patch past ends_at = %d %s, want 400 invalid_param", r.status, r.raw)
	}
	// A valid later end still updates.
	later := time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)
	r = env.call(t, admin, "PATCH", "/admin/api/v1/announcements/"+id, map[string]any{"ends_at": later}, nil)
	mustStatus(t, "patch valid ends_at", r, 200)
	// Unknown id reports 404 when ends_at is patched.
	unknown := time.Now().Add(72 * time.Hour).UTC().Format(time.RFC3339)
	r = env.call(t, admin, "PATCH", "/admin/api/v1/announcements/no-such-id", map[string]any{"ends_at": unknown}, nil)
	if r.status != 404 || r.body["code"] != "not_found" {
		t.Fatalf("patch unknown announcement = %d %s, want 404 not_found", r.status, r.raw)
	}
}
