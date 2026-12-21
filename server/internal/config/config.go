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
		AllowedOrigins:    splitList(os.Getenv("ALLOWED_ORIGINS")),
		AdminUsername:     env("ADMIN_USERNAME", "admin"),
		AdminPassword:     env("ADMIN_PASSWORD", "admin123456"),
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

// ValidateServe returns the names of required settings that are missing.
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
	if len(missing) > 0 {
		return fmt.Errorf("missing required config: %s", strings.Join(missing, ", "))
	}
	return nil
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
