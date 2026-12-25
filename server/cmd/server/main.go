package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"sort"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"online-nanchang/server/internal/config"
	"online-nanchang/server/internal/content"
	"online-nanchang/server/internal/server"
	"online-nanchang/server/migrations"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	cmd := "serve"
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}
	var err error
	switch cmd {
	case "serve":
		err = serve()
	case "migrate":
		if len(os.Args) > 2 && os.Args[2] != "up" {
			err = fmt.Errorf("unsupported migrate command %q (only: migrate up)", os.Args[2])
		} else {
			err = migrateUp()
		}
	case "healthcheck":
		err = healthcheck()
	default:
		fmt.Fprintf(os.Stderr, "usage: server [serve|migrate up|healthcheck]\n")
		os.Exit(2)
	}
	if err != nil {
		slog.Error("exit", "err", err.Error())
		os.Exit(1)
	}
}

func serve() error {
	cfg := config.Load()
	if err := cfg.ValidateServe(); err != nil {
		fmt.Fprintln(os.Stderr, err.Error())
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()

	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return fmt.Errorf("db pool: %w", err)
	}
	defer pool.Close()
	pingCtx, pc := context.WithTimeout(ctx, 15*time.Second)
	defer pc()
	if err := pool.Ping(pingCtx); err != nil {
		return fmt.Errorf("postgres ping: %w", err)
	}
	rdb := redis.NewClient(&redis.Options{Addr: cfg.RedisAddr, Password: cfg.RedisPassword})
	defer rdb.Close()
	if err := rdb.Ping(pingCtx).Err(); err != nil {
		return fmt.Errorf("redis ping: %w", err)
	}
	pack, err := content.Load(cfg.ContentPath)
	if err != nil {
		return err
	}
	if err := ensureBootstrap(ctx, pool, cfg); err != nil {
		return fmt.Errorf("bootstrap: %w", err)
	}
	worldVersion := readWorldVersion(cfg.WorldManifestPath)
	srv := server.New(cfg, pool, rdb, pack, worldVersion)
	httpSrv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srv.Router(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	errCh := make(chan error, 1)
	go func() {
		slog.Info("listening", "port", cfg.Port, "world_version", worldVersion, "content_version", pack.ContentVersion, "build", cfg.AppBuild)
		errCh <- httpSrv.ListenAndServe()
	}()
	select {
	case <-ctx.Done():
		shutCtx, sc := context.WithTimeout(context.Background(), 10*time.Second)
		defer sc()
		_ = httpSrv.Shutdown(shutCtx)
		return nil
	case err := <-errCh:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	}
}

func migrateUp() error {
	cfg := config.Load()
	if err := cfg.ValidateServe(); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err := runMigrations(ctx, pool); err != nil {
		return err
	}
	if err := ensureBootstrap(ctx, pool, cfg); err != nil {
		return err
	}
	slog.Info("migrations complete")
	return nil
}

func runMigrations(ctx context.Context, pool *pgxpool.Pool) error {
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()
	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock(424242)`); err != nil {
		return err
	}
	defer conn.Exec(context.Background(), `SELECT pg_advisory_unlock(424242)`)
	if _, err := conn.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`); err != nil {
		return err
	}
	entries, err := migrations.Files.ReadDir(".")
	if err != nil {
		return err
	}
	names := []string{}
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".sql") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	for _, name := range names {
		var applied bool
		if err := conn.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = $1)`, name).Scan(&applied); err != nil {
			return err
		}
		if applied {
			continue
		}
		sqlBytes, err := migrations.Files.ReadFile(name)
		if err != nil {
			return err
		}
		tx, err := conn.Begin(ctx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, string(sqlBytes)); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("migration %s: %w", name, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO schema_migrations (version) VALUES ($1)`, name); err != nil {
			_ = tx.Rollback(ctx)
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		slog.Info("migration applied", "version", name)
	}
	return nil
}

func ensureBootstrap(ctx context.Context, pool *pgxpool.Pool, cfg config.Config) error {
	defaults := map[string]bool{
		"presence_enabled":       true,
		"fountain_event_enabled": true,
		"flag_ceremony_enabled":  true,
		"fireworks_enabled":      true,
		"invite_required":        false,
		"dignity_mode_enabled":   true,
		"content_safety_api":     false,
	}
	for k, v := range defaults {
		raw, _ := json.Marshal(v)
		if _, err := pool.Exec(ctx, `INSERT INTO feature_flags (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`, k, raw); err != nil {
			return err
		}
	}
	var exists bool
	if err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM admin_users WHERE username = $1)`, cfg.AdminUsername).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		if cfg.AdminPassword == "" {
			return fmt.Errorf("missing required config: ADMIN_PASSWORD (refusing to seed an admin with an empty password)")
		}
		hash, err := server.HashPassword(cfg.AdminPassword)
		if err != nil {
			return err
		}
		if _, err := pool.Exec(ctx, `INSERT INTO admin_users (id, username, password_hash) VALUES (gen_random_uuid(), $1, $2) ON CONFLICT (username) DO NOTHING`, cfg.AdminUsername, hash); err != nil {
			return err
		}
	}
	return nil
}

func readWorldVersion(path string) string {
	raw, err := os.ReadFile(path)
	if err != nil {
		return "dev"
	}
	var m struct {
		WorldVersion string `json:"world_version"`
	}
	if json.Unmarshal(raw, &m) != nil || m.WorldVersion == "" {
		return "dev"
	}
	return m.WorldVersion
}

func healthcheck() error {
	cfg := config.Load()
	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Get("http://127.0.0.1:" + cfg.Port + "/healthz")
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("healthcheck status %d", resp.StatusCode)
	}
	return nil
}
