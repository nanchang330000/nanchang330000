package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

// Config is loaded from environment variables only. Serve validates required
// fields at startup and exits with the names of any missing ones.
type Config struct {
	Port              string
	DatabaseURL       string
	RedisAddr         string
	RedisPassword     string
	SessionSecret     string
	CookieSecure      bool
	ContentPath       string
	WorldManifestPath string
	AppBuild          string
	AllowedOrigins    []string
	AdminUsername     string
	AdminPassword     string
	LogLevel          string
	AppEnv            string

	PresenceRoomCapacity int
	PresenceMaxRooms     int
}

func Load() Config {
	cfg := Config{
		Port:              env("PORT", "8080"),
		DatabaseURL:       os.Getenv("DATABASE_URL"),
		RedisAddr:         env("REDIS_ADDR", "127.0.0.1:6379"),
		RedisPassword:     os.Getenv("REDIS_PASSWORD"),
		SessionSecret:     env("SESSION_SECRET", "dev-secret-change-me"),
		CookieSecure:      envBool("COOKIE_SECURE", false),
		ContentPath:       env("CONTENT_PATH", "content/content.json"),
		WorldManifestPath: env("WORLD_MANIFEST_PATH", "world-build/manifest.json"),
		AppBuild:          env("APP_BUILD", "dev"),
		AppEnv:            strings.TrimSpace(os.Getenv("APP_ENV")),
		AllowedOrigins:    splitList(os.Getenv("ALLOWED_ORIGINS")),
		AdminUsername:     env("ADMIN_USERNAME", "admin"),
		AdminPassword:     os.Getenv("ADMIN_PASSWORD"),
		LogLevel:          env("LOG_LEVEL", "info"),

		PresenceRoomCapacity: envInt("PRESENCE_ROOM_CAPACITY", 300),
		PresenceMaxRooms:     envInt("PRESENCE_MAX_ROOMS", 8),
	}
	if cfg.PresenceRoomCapacity <= 0 {
		cfg.PresenceRoomCapacity = 300
	}
	if cfg.PresenceMaxRooms <= 0 {
		cfg.PresenceMaxRooms = 8
	}
	if cfg.Port == "" {
		cfg.Port = "8080"
	}
	return cfg
}

// isDevMode reports whether placeholder defaults are acceptable for local play.
// APP_ENV explicitly decides when set; otherwise the local compose stack from
// deploy/.env.example is recognized by APP_BUILD=dev with COOKIE_SECURE=false.
func (c Config) isDevMode() bool {
	switch strings.ToLower(strings.TrimSpace(c.AppEnv)) {
	case "dev", "development", "local":
		return true
	case "":
		return c.AppBuild == "dev" && !c.CookieSecure
	default:
		return false
	}
}

// ValidateServe checks required settings and rejects known placeholder secrets
// outside explicit local development mode.
func (c Config) ValidateServe() error {
	var missing []string
	if c.DatabaseURL == "" {
		missing = append(missing, "DATABASE_URL")
	}
	if c.RedisAddr == "" {
		missing = append(missing, "REDIS_ADDR")
	}
	if c.SessionSecret == "" {
		missing = append(missing, "SESSION_SECRET")
	}
	if c.AdminPassword == "" {
		missing = append(missing, "ADMIN_PASSWORD")
	}
	if len(missing) > 0 {
		return fmt.Errorf("missing required config: %s", strings.Join(missing, ", "))
	}
	if c.isDevMode() {
		return nil
	}
	var unsafe []string
	if !strongSessionSecret(c.SessionSecret) {
		unsafe = append(unsafe, "SESSION_SECRET")
	}
	if !strongAdminPassword(c.AdminPassword) {
		unsafe = append(unsafe, "ADMIN_PASSWORD")
	}
	if len(unsafe) > 0 {
		return fmt.Errorf("unsafe %s for non-dev environment; set generated random values (or APP_ENV=dev for local play)", strings.Join(unsafe, ", "))
	}
	return nil
}

func looksLikePlaceholder(s string) bool {
	lower := strings.ToLower(strings.TrimSpace(s))
	for _, marker := range []string{"{{", "}}", "change-me", "changeme", "dev-secret", "placeholder", "your_", "example"} {
		if strings.Contains(lower, marker) {
			return true
		}
	}
	switch lower {
	case "secret", "password", "admin", "admin123456", "12345678":
		return true
	}
	return false
}

func strongSessionSecret(s string) bool {
	return len(s) >= 24 && !looksLikePlaceholder(s)
}

func strongAdminPassword(s string) bool {
	if len(s) < 12 || len(s) > 72 || looksLikePlaceholder(s) {
		return false
	}
	hasLetter, hasDigit := false, false
	for _, r := range s {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z':
			hasLetter = true
		case r >= '0' && r <= '9':
			hasDigit = true
		}
	}
	return hasLetter && hasDigit
}

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func envBool(key string, def bool) bool {
	v := os.Getenv(key)
	if v == "" {
		return def
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return def
	}
	return b
}

func envInt(key string, def int) int {
	v := os.Getenv(key)
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return def
	}
	return n
}

func splitList(v string) []string {
	if v == "" {
		return nil
	}
	parts := strings.Split(v, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, strings.TrimRight(p, "/"))
		}
	}
	return out
}
