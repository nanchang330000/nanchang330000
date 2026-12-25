package config

import (
	"strings"
	"testing"
)

func validConfig() Config {
	return Config{
		DatabaseURL:   "postgres://localhost/test",
		RedisAddr:     "127.0.0.1:6379",
		SessionSecret: "unit-fixture-session-value-0123456789abcdef",
		AdminPassword: "UnitFixturePass2026",
		AppBuild:      "release-2026",
		AppEnv:        "production",
	}
}

func TestValidateServeRequiresFields(t *testing.T) {
	c := validConfig()
	c.DatabaseURL = ""
	c.RedisAddr = ""
	c.SessionSecret = ""
	c.AdminPassword = ""
	err := c.ValidateServe()
	if err == nil {
		t.Fatal("expected error for empty required fields")
	}
	for _, name := range []string{"DATABASE_URL", "REDIS_ADDR", "SESSION_SECRET", "ADMIN_PASSWORD"} {
		if !strings.Contains(err.Error(), name) {
			t.Errorf("missing %s in error: %v", name, err)
		}
	}
}

func TestValidateServeRejectsPlaceholdersOutsideDev(t *testing.T) {
	cases := []struct {
		name   string
		secret string
		pass   string
	}{
		{"dev session secret", "dev-secret-change-me-before-beta", "StrongAdminPass2026"},
		{"short session secret", "short-secret", "StrongAdminPass2026"},
		{"template secret", "{{SESSION_SECRET}}", "StrongAdminPass2026"},
		{"known default admin password", "unit-fixture-session-value-0123456789abcdef", "admin123456"},
		{"template admin password", "unit-fixture-session-value-0123456789abcdef", "{{ADMIN_PASSWORD}}"},
		{"weak admin password", "unit-fixture-session-value-0123456789abcdef", "abcdefghijkl"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			c := validConfig()
			c.SessionSecret = tc.secret
			c.AdminPassword = tc.pass
			if err := c.ValidateServe(); err == nil {
				t.Errorf("expected placeholder config to be rejected")
			}
		})
	}
}

func TestValidateServeAcceptsDevAndStrongProd(t *testing.T) {
	if err := validConfig().ValidateServe(); err != nil {
		t.Errorf("strong production config rejected: %v", err)
	}

	// Local make up stack: APP_BUILD=dev, COOKIE_SECURE=false, APP_ENV unset.
	local := validConfig()
	local.AppEnv = ""
	local.AppBuild = "dev"
	local.CookieSecure = false
	local.SessionSecret = "dev-secret-change-me-before-beta"
	local.AdminPassword = "{{LOCAL_DEV_PASSWORD}}"
	if err := local.ValidateServe(); err != nil {
		t.Errorf("local compose dev config rejected: %v", err)
	}

	// Explicit APP_ENV=dev overrides a non-dev APP_BUILD.
	explicit := validConfig()
	explicit.AppEnv = "dev"
	explicit.SessionSecret = "dev-secret-change-me"
	explicit.AdminPassword = "admin123456"
	if err := explicit.ValidateServe(); err != nil {
		t.Errorf("explicit dev config rejected: %v", err)
	}

	// APP_ENV=prod with APP_BUILD=dev must still enforce strong secrets.
	prod := validConfig()
	prod.AppEnv = "prod"
	prod.AppBuild = "dev"
	prod.SessionSecret = "dev-secret-change-me"
	if err := prod.ValidateServe(); err == nil {
		t.Error("APP_ENV=prod with dev default accepted")
	}
}
