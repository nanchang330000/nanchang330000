package server

import (
	"bufio"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/argon2"

	"online-nanchang/server/internal/config"
	"online-nanchang/server/internal/content"
)

// cst is the product time zone: Asia/Shanghai fixed offset.
var cst = time.FixedZone("CST", 8*3600)

type Server struct {
	cfg          config.Config
	db           *pgxpool.Pool
	rdb          *redis.Client
	content      *content.Pack
	worldVersion string
	hub          *Hub
	moderation   moderationCache

	flagsCache       ttlCache[map[string]bool]
	economyCache     ttlCache[float64]
	leaderboardCache leaderboardCaches
}

func New(cfg config.Config, db *pgxpool.Pool, rdb *redis.Client, pack *content.Pack, worldVersion string) *Server {
	s := &Server{cfg: cfg, db: db, rdb: rdb, content: pack, worldVersion: worldVersion}
	s.setSensitiveWords(defaultSensitiveWords())
	s.hub = newHub(s)
	s.loadSensitiveWords(context.Background())
	return s
}

// DBTX is satisfied by *pgxpool.Pool and pgx.Tx.
type DBTX interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

var (
	errInsufficientFunds = errors.New("insufficient_funds")
	errBalanceCap        = errors.New("balance_cap")
)

func newID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

func randomToken(nBytes int) string {
	b := make([]byte, nBytes)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func fail(c *gin.Context, status int, code, msg string) {
	c.AbortWithStatusJSON(status, gin.H{"code": code, "message": msg, "request_id": c.GetString("request_id")})
}

// internalError builds the standard 500 response payload for idempotent handlers.
func internalError(reqID string) gin.H {
	return internalError(reqID)
}

func failErr(c *gin.Context, err error) {
	slog.Error("server_error",
		"method", c.Request.Method,
		"path", c.Request.URL.Path,
		"status", http.StatusInternalServerError,
		"request_id", c.GetString("request_id"),
		"err", err,
	)
	fail(c, 500, "internal", "服务暂时不可用，请稍后再试")
}

const maxRequestBodyBytes = 1 << 20 // 1 MiB: generous for gameplay saves, bounded for DoS.

func bodyLimit(maxBytes int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxBytes)
		c.Next()
	}
}

func bindJSON(c *gin.Context, dst any) bool {
	if err := c.ShouldBindJSON(dst); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) || strings.Contains(err.Error(), "request body too large") {
			fail(c, http.StatusRequestEntityTooLarge, "payload_too_large", "请求体过大")
			return false
		}
		fail(c, 400, "invalid_param", "请求参数格式不正确")
		return false
	}
	return true
}

// hijackNoTimeout clears the deadlines installed by http.Server timeouts when
// a connection is hijacked for a long-lived WebSocket session.
type hijackNoTimeout struct{ http.ResponseWriter }

// WriteHeaderNow preserves gin's immediate 101 handshake flush expected by
// coder/websocket before hijacking.
func (w hijackNoTimeout) WriteHeaderNow() {
	if g, ok := w.ResponseWriter.(interface{ WriteHeaderNow() }); ok {
		g.WriteHeaderNow()
	}
}

func (w hijackNoTimeout) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	h, ok := w.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, http.ErrNotSupported
	}
	conn, brw, err := h.Hijack()
	if err == nil {
		_ = conn.SetDeadline(time.Time{})
	}
	return conn, brw, err
}

func nullable(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func ptrString(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

// HashPassword is exported for the bootstrap admin seed.
func HashPassword(pw string) (string, error) { return hashPassword(pw) }

func (s *Server) logf(msg string, args ...any) {
	slog.Info(msg, args...)
}

func validUsername(v string) bool { return content.ValidUsername(v) }
func validNickname(v string) bool { return content.ValidNickname(v) }

// ---------- password hashing ----------

const (
	argonMemory  = 32 * 1024
	argonTime    = 2
	argonThreads = 2
	argonKeyLen  = 32
	argonSaltLen = 16
	argonVersion = 19
)

func hashPassword(password string) (string, error) {
	salt := make([]byte, argonSaltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	key := argon2.IDKey([]byte(password), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argonVersion, argonMemory, argonTime, argonThreads,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key)), nil
}

func verifyPassword(password, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return false
	}
	var version, memory, iters, threads int
	if _, err := fmt.Sscanf(parts[2], "v=%d", &version); err != nil {
		return false
	}
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &memory, &iters, &threads); err != nil {
		return false
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false
	}
	want, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil {
		return false
	}
	got := argon2.IDKey([]byte(password), salt, uint32(iters), uint32(memory), uint8(threads), uint32(len(want)))
	return hmac.Equal(got, want)
}

func validPassword(pw string) bool {
	if len(pw) < 8 || len(pw) > 72 {
		return false
	}
	hasLetter, hasDigit := false, false
	for _, r := range pw {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z':
			hasLetter = true
		case r >= '0' && r <= '9':
			hasDigit = true
		}
	}
	return hasLetter && hasDigit
}

// ---------- guest tokens ----------

func (s *Server) signGuestToken(gid string, exp time.Time) string {
	payload := base64.RawURLEncoding.EncodeToString([]byte(fmt.Sprintf("%s|%d", gid, exp.Unix())))
	mac := hmac.New(sha256.New, []byte(s.cfg.SessionSecret))
	mac.Write([]byte(payload))
	return payload + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (s *Server) verifyGuestToken(token string) (string, bool) {
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return "", false
	}
	mac := hmac.New(sha256.New, []byte(s.cfg.SessionSecret))
	mac.Write([]byte(parts[0]))
	sig, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil || !hmac.Equal(sig, mac.Sum(nil)) {
		return "", false
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return "", false
	}
	var gid string
	var exp int64
	if _, err := fmt.Sscanf(string(raw), "%s", &gid); err != nil {
		return "", false
	}
	idx := strings.LastIndex(string(raw), "|")
	if idx <= 0 {
		return "", false
	}
	gid = string(raw)[:idx]
	if _, err := fmt.Sscanf(string(raw)[idx+1:], "%d", &exp); err != nil {
		return "", false
	}
	if time.Now().Unix() > exp {
		return "", false
	}
	return gid, true
}

func anonIDFromGuestToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])[:16]
}

// ---------- resident numbers ----------

func luhnCheckDigit(payload string) byte {
	sum := 0
	double := true
	for i := len(payload) - 1; i >= 0; i-- {
		d := int(payload[i] - '0')
		if double {
			d *= 2
			if d > 9 {
				d -= 9
			}
		}
		sum += d
		double = !double
	}
	return byte('0' + (10-sum%10)%10)
}

func luhnValid(s string) bool {
	if len(s) < 2 {
		return false
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	return luhnCheckDigit(s[:len(s)-1]) == s[len(s)-1]
}

// makeResidentNo builds a 15-digit resident number:
// 6-digit district code + YY + 3-digit day-of-year + 3-digit daily sequence + Luhn check.
func makeResidentNo(areaCode string, t time.Time, seq int) string {
	lt := t.In(cst)
	payload := areaCode + lt.Format("06") + fmt.Sprintf("%03d%03d", lt.YearDay(), ((seq%1000)+1000)%1000)
	return payload + string(luhnCheckDigit(payload))
}

// ---------- middleware ----------

func validOriginURL(raw string, allowPath bool) (*url.URL, bool) {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.User != nil {
		return nil, false
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return nil, false
	}
	if !allowPath && u.Path != "" && u.Path != "/" {
		return nil, false
	}
	return u, true
}

func (s *Server) sameOrigin(c *gin.Context, u *url.URL) bool {
	scheme := "http"
	if c.Request.TLS != nil {
		scheme = "https"
	}
	if forwarded := c.GetHeader("X-Forwarded-Proto"); forwarded != "" {
		scheme = strings.ToLower(strings.TrimSpace(strings.Split(forwarded, ",")[0]))
	}
	return strings.EqualFold(u.Host, c.Request.Host) && strings.EqualFold(u.Scheme, scheme)
}

func (s *Server) allowedOrigin(u *url.URL) bool {
	origin := strings.ToLower(u.Scheme + "://" + u.Host)
	for _, allowed := range s.cfg.AllowedOrigins {
		if a, err := url.Parse(allowed); err == nil && a.Host != "" {
			if strings.EqualFold(a.Scheme, u.Scheme) && strings.EqualFold(a.Host, u.Host) {
				return true
			}
		}
		if strings.EqualFold(strings.TrimRight(allowed, "/"), origin) {
			return true
		}
	}
	return false
}

func (s *Server) originGuard(c *gin.Context) {
	switch c.Request.Method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		c.Next()
		return
	}
	// Native clients and same-origin requests without an Origin header stay
	// compatible; a cross-origin Referer is still rejected as CSRF defense.
	if origin := c.GetHeader("Origin"); origin != "" {
		u, ok := validOriginURL(origin, false)
		if ok && (s.sameOrigin(c, u) || s.allowedOrigin(u)) {
			c.Next()
			return
		}
		fail(c, 403, "forbidden", "来源站点不被允许")
		return
	}
	if ref := c.GetHeader("Referer"); ref != "" {
		u, ok := validOriginURL(ref, true)
		if !ok || (!s.sameOrigin(c, u) && !s.allowedOrigin(u)) {
			fail(c, 403, "forbidden", "来源站点不被允许")
			return
		}
	}
	slog.Debug("origin_guard_no_origin",
		"method", c.Request.Method, "path", c.Request.URL.Path, "request_id", c.GetString("request_id"))
	c.Next()
}

// maintenanceGate blocks player-facing API calls while maintenance_mode is on.
// Meta stays reachable so clients can poll for the end of maintenance, and
// client error reports keep flowing so crashes are still recorded.
func (s *Server) maintenanceGate(c *gin.Context) {
	path := c.Request.URL.Path
	if c.Request.Method == http.MethodGet && path == "/api/v1/meta" {
		c.Next()
		return
	}
	if c.Request.Method == http.MethodPost && path == "/api/v1/client-errors" {
		c.Next()
		return
	}
	if s.flagBool(c.Request.Context(), "maintenance_mode") {
		c.Header("Retry-After", "60")
		fail(c, http.StatusServiceUnavailable, "maintenance", "城市正在维护，请稍后刷新")
		return
	}
	c.Next()
}

// requireResident authenticates the Redis-backed session cookie.
func (s *Server) requireResident(c *gin.Context) {
	token, err := c.Cookie("nc_sid")
	if err != nil || token == "" {
		fail(c, 401, "unauthorized", "请先登录")
		return
	}
	ctx := c.Request.Context()
	rid, err := s.rdb.Get(ctx, "sess:"+token).Result()
	if err != nil || rid == "" {
		fail(c, 401, "unauthorized", "登录已失效，请重新登录")
		return
	}
	_ = s.rdb.Expire(ctx, "sess:"+token, 30*24*time.Hour).Err()
	var status string
	var expires *time.Time
	err = s.db.QueryRow(ctx, `SELECT a.status,
		(SELECT max(s.expires_at) FROM sanctions s WHERE s.resident_id = a.id AND s.type = 'ban' AND s.lifted_at IS NULL) AS expires
		FROM accounts a WHERE a.id = $1`, rid).Scan(&status, &expires)
	if err != nil {
		fail(c, 401, "unauthorized", "登录已失效，请重新登录")
		return
	}
	if status == "banned" && (expires == nil || expires.After(time.Now())) {
		if expires != nil {
			fail(c, 403, "account_banned", "账号已被封禁至 "+expires.In(cst).Format("2006-01-02"))
		} else {
			fail(c, 403, "account_banned", "账号已被封禁")
		}
		return
	}
	c.Set("resident_id", rid)
	c.Set("session_token", token)
	c.Next()
}

func (s *Server) optionalResident(c *gin.Context) {
	token, err := c.Cookie("nc_sid")
	if err == nil && token != "" {
		if rid, err := s.rdb.Get(c.Request.Context(), "sess:"+token).Result(); err == nil && rid != "" {
			c.Set("resident_id", rid)
		}
	}
	c.Next()
}

func residentID(c *gin.Context) string {
	v, _ := c.Get("resident_id")
	s, _ := v.(string)
	return s
}

// ---------- sessions ----------

func (s *Server) createResidentSession(ctx context.Context, rid string) (string, error) {
	token := randomToken(32)
	pipe := s.rdb.TxPipeline()
	pipe.Set(ctx, "sess:"+token, rid, 30*24*time.Hour)
	pipe.SAdd(ctx, "rsess:"+rid, token)
	pipe.Expire(ctx, "rsess:"+rid, 30*24*time.Hour)
	if _, err := pipe.Exec(ctx); err != nil {
		return "", err
	}
	return token, nil
}

func (s *Server) revokeResidentSessions(ctx context.Context, rid string) {
	tokens, err := s.rdb.SMembers(ctx, "rsess:"+rid).Result()
	if err == nil {
		for _, t := range tokens {
			_ = s.rdb.Del(ctx, "sess:"+t).Err()
		}
	}
	_ = s.rdb.Del(ctx, "rsess:"+rid).Err()
}

func (s *Server) setResidentCookie(c *gin.Context, token string, maxAge int) {
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie("nc_sid", token, maxAge, "/", "", s.cfg.CookieSecure, true)
}

// ---------- rate limiting and idempotency ----------

// rateLimitScript makes INCR and PEXPIRE atomic, and self-heals any key that
// ever lost its TTL so a normal user cannot be permanently blocked.
var rateLimitScript = redis.NewScript(`
local n = redis.call('INCR', KEYS[1])
if n == 1 or redis.call('PTTL', KEYS[1]) < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return n
`)

func (s *Server) allow(ctx context.Context, key string, limit int, window time.Duration) bool {
	if s.rdb == nil {
		return true
	}
	windowMs := window.Milliseconds()
	if windowMs < 1 {
		windowMs = 1
	}
	full := "rl:" + key
	n, err := rateLimitScript.Run(ctx, s.rdb, []string{full}, windowMs).Int64()
	if err != nil {
		// Rate limiting is an anti-abuse guard, not authentication: fail open so
		// a transient Redis outage does not lock out normal players. The atomic
		// script keeps keys bounded under normal operation.
		slog.Error("rate_limiter_redis_error", "key", key, "err", err)
		return true
	}
	return n <= int64(limit)
}

// idempotent caches a handler response for a repeated Idempotency-Key.
func (s *Server) idempotent(c *gin.Context, fn func() (int, any)) {
	key := c.GetHeader("Idempotency-Key")
	rid := residentID(c)
	if key == "" || rid == "" {
		status, body := fn()
		c.JSON(status, body)
		return
	}
	cacheKey := "idem:" + rid + ":" + key
	if raw, err := s.rdb.Get(c.Request.Context(), cacheKey).Bytes(); err == nil {
		var cached struct {
			Status int             `json:"status"`
			Body   json.RawMessage `json:"body"`
		}
		if json.Unmarshal(raw, &cached) == nil {
			c.Data(cached.Status, "application/json; charset=utf-8", cached.Body)
			return
		}
	}
	status, body := fn()
	if status < 500 {
		b, _ := json.Marshal(body)
		wrapped, _ := json.Marshal(struct {
			Status int             `json:"status"`
			Body   json.RawMessage `json:"body"`
		}{Status: status, Body: b})
		_ = s.rdb.Set(c.Request.Context(), cacheKey, wrapped, 24*time.Hour).Err()
	}
	c.JSON(status, body)
}

// ---------- feature flags ----------

// loadFlags reads the whole feature_flags table once. ok is false on a DB
// error so callers keep their per-call fallback defaults.
func (s *Server) loadFlags(ctx context.Context) (map[string]bool, bool) {
	if s.db == nil {
		return nil, false
	}
	rows, err := s.db.Query(ctx, `SELECT key, value FROM feature_flags`)
	if err != nil {
		return nil, false
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var k string
		var raw []byte
		if rows.Scan(&k, &raw) == nil {
			var b bool
			if json.Unmarshal(raw, &b) == nil {
				out[k] = b
			}
		}
	}
	if rows.Err() != nil {
		return nil, false
	}
	return out, true
}

func (s *Server) cachedFlags(ctx context.Context) (map[string]bool, bool) {
	return s.flagsCache.get(ctx, flagsTTL, s.loadFlags)
}

// invalidateFlags drops the cached feature flags after an admin write.
func (s *Server) invalidateFlags() { s.flagsCache.invalidate() }

func (s *Server) flagBool(ctx context.Context, key string) bool {
	flags, ok := s.cachedFlags(ctx)
	if !ok {
		return false
	}
	return flags[key]
}

func (s *Server) chatEnabled(ctx context.Context) bool {
	flags, ok := s.cachedFlags(ctx)
	if !ok {
		return true
	}
	v, exists := flags["chat_enabled"]
	if !exists {
		return true
	}
	return v
}

func defaultFlags() map[string]bool {
	return map[string]bool{
		"presence_enabled": false, "fountain_event_enabled": false, "flag_ceremony_enabled": false,
		"fireworks_enabled": false, "invite_required": false, "dignity_mode_enabled": false, "content_safety_api": false,
		"maintenance_mode": false, "chat_enabled": true,
	}
}

func (s *Server) allFlags(ctx context.Context) map[string]bool {
	out := defaultFlags()
	flags, ok := s.cachedFlags(ctx)
	if !ok {
		return out
	}
	for k, v := range flags {
		out[k] = v
	}
	return out
}

// ---------- analytics ----------

func (s *Server) track(ctx context.Context, q DBTX, name string, anonID string, residentID *string, props map[string]any) {
	if props == nil {
		props = map[string]any{}
	}
	b, _ := json.Marshal(props)
	if _, err := q.Exec(ctx, `INSERT INTO analytics_events (event_id, name, anon_id, resident_id, source, props, client_ts)
		VALUES ($1, $2, $3, $4, 'server', $5, now()) ON CONFLICT (event_id) DO NOTHING`,
		newID(), name, nullable(anonID), residentID, b); err != nil {
		slog.Error("analytics_track_failed", "event", name, "err", err)
	}
}

func (s *Server) trackClientOrServer(ctx context.Context, name string, anonID string, residentID *string, props map[string]any) {
	s.track(ctx, s.db, name, anonID, residentID, props)
}

// ---------- coins, quests, stamps ----------

type coinGrant struct {
	Delta   int `json:"delta"`
	Balance int `json:"balance"`
}

// grantCoinsTx locks the wallet row, writes one ledger row and updates balance.
// The ledger idempotency key makes every (resident, reason, ref) grant once.
func (s *Server) grantCoinsTx(ctx context.Context, tx pgx.Tx, rid string, delta int, reason, refType, refID string) (int, error) {
	if delta == 0 {
		return s.walletBalanceTx(ctx, tx, rid)
	}
	var bal int
	if err := tx.QueryRow(ctx, `SELECT balance FROM wallets WHERE resident_id = $1 FOR UPDATE`, rid).Scan(&bal); err != nil {
		return 0, err
	}
	idem := fmt.Sprintf("%s:%s:%s", rid, reason, refID)
	// replaying an already-applied grant returns the current balance
	var prior int64
	if err := tx.QueryRow(ctx, `SELECT id FROM wallet_ledger WHERE idempotency_key = $1`, idem).Scan(&prior); err == nil {
		return bal, nil
	}
	baseDelta := delta
	delta = s.applyEconomyMultiplierTx(ctx, tx, delta, reason)
	if err := s.awardSeasonPointsTx(ctx, tx, rid, baseDelta, reason); err != nil {
		return 0, err
	}
	newBal := bal + delta
	if newBal < 0 {
		return 0, errInsufficientFunds
	}
	if s.content.Economy.MaxBalance > 0 && newBal > s.content.Economy.MaxBalance {
		return 0, errBalanceCap
	}
	if _, err := tx.Exec(ctx, `INSERT INTO wallet_ledger (resident_id, delta, reason, ref_type, ref_id, balance_after, idempotency_key)
		VALUES ($1, $2, $3, $4, $5, $6, $7)`, rid, delta, reason, refType, refID, newBal, idem); err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx, `UPDATE wallets SET balance = $1, updated_at = now() WHERE resident_id = $2`, newBal, rid); err != nil {
		return 0, err
	}
	return newBal, nil
}

// applyEconomyMultiplierTx scales gameplay earnings only; purchases and wallet
// restores are never multiplied. The multiplier lives in ops_settings.
func (s *Server) applyEconomyMultiplierTx(ctx context.Context, q DBTX, delta int, reason string) int {
	if delta <= 0 {
		return delta
	}
	if !isEarningReason(reason) {
		return delta
	}
	var raw []byte
	if err := q.QueryRow(ctx, `SELECT value FROM ops_settings WHERE key = 'economy_multiplier'`).Scan(&raw); err != nil {
		return delta
	}
	var m float64
	if json.Unmarshal(raw, &m) != nil || m <= 0 || m == 1 {
		return delta
	}
	return int(math.Round(float64(delta) * m))
}

func (s *Server) walletBalanceTx(ctx context.Context, tx pgx.Tx, rid string) (int, error) {
	var bal int
	err := tx.QueryRow(ctx, `SELECT balance FROM wallets WHERE resident_id = $1`, rid).Scan(&bal)
	return bal, err
}

// completeQuestTx marks a quest done once and pays its reward.
func (s *Server) completeQuestTx(ctx context.Context, tx pgx.Tx, rid, questID string) (completed bool, reward int, err error) {
	quest, ok := s.content.Quest(questID)
	if !ok {
		return false, 0, fmt.Errorf("unknown quest %s", questID)
	}
	tag, err := tx.Exec(ctx, `INSERT INTO quest_completions (resident_id, quest_id, reward_granted)
		VALUES ($1, $2, true) ON CONFLICT (resident_id, quest_id) DO NOTHING`, rid, questID)
	if err != nil {
		return false, 0, err
	}
	if tag.RowsAffected() == 0 {
		return false, 0, nil
	}
	if _, err := s.grantCoinsTx(ctx, tx, rid, quest.Reward, "quest_reward", "quest", questID); err != nil {
		return false, 0, err
	}
	s.track(ctx, tx, "quest_completed", "", &rid, map[string]any{"quest_id": questID})
	return true, quest.Reward, nil
}

type stampResult struct {
	Granted        bool
	Reward         int
	Balance        int
	TitleID        string
	QuestsComplete []string
}

// grantStampTx grants one MVP stamp once, pays its reward, finishes
// q_first_stamp and promotes the resident to 新南昌人 on the sixth stamp.
func (s *Server) grantStampTx(ctx context.Context, tx pgx.Tx, rid, stampID, source string) (stampResult, error) {
	res := stampResult{}
	st, ok := s.content.Stamp(stampID)
	if !ok {
		return res, fmt.Errorf("unknown stamp %s", stampID)
	}
	tag, err := tx.Exec(ctx, `INSERT INTO stamp_grants (resident_id, stamp_id, source)
		VALUES ($1, $2, $3) ON CONFLICT (resident_id, stamp_id) DO NOTHING`, rid, stampID, source)
	if err != nil {
		return res, err
	}
	res.Granted = tag.RowsAffected() > 0
	if res.Granted {
		bal, err := s.grantCoinsTx(ctx, tx, rid, st.Reward, "stamp_reward", "stamp", stampID)
		if err != nil {
			return res, err
		}
		res.Reward += st.Reward
		res.Balance = bal
		s.track(ctx, tx, "stamp_granted", "", &rid, map[string]any{"stamp_id": stampID, "source": source})
		qDone, qReward, err := s.completeQuestTx(ctx, tx, rid, "q_first_stamp")
		if err != nil {
			return res, err
		}
		if qDone {
			res.QuestsComplete = append(res.QuestsComplete, "q_first_stamp")
			res.Reward += qReward
			bal, err := s.walletBalanceTx(ctx, tx, rid)
			if err != nil {
				return res, err
			}
			res.Balance = bal
		}
	}
	mvp := s.content.UnlockedMVPStampIDs()
	var count int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM stamp_grants WHERE resident_id = $1 AND stamp_id = ANY($2)`, rid, mvp).Scan(&count); err != nil {
		return res, err
	}
	if count >= len(mvp) {
		var curTitle string
		if err := tx.QueryRow(ctx, `SELECT title_id FROM residents WHERE account_id = $1`, rid).Scan(&curTitle); err != nil {
			return res, err
		}
		if titleRank("title_new_nanchang") > titleRank(curTitle) {
			if _, err := tx.Exec(ctx, `UPDATE residents SET title_id = 'title_new_nanchang' WHERE account_id = $1`, rid); err != nil {
				return res, err
			}
			s.track(ctx, tx, "title_changed", "", &rid, map[string]any{"title_id": "title_new_nanchang"})
		}
	}
	if err := tx.QueryRow(ctx, `SELECT title_id FROM residents WHERE account_id = $1`, rid).Scan(&res.TitleID); err != nil {
		return res, err
	}
	if res.Balance == 0 {
		if bal, err := s.walletBalanceTx(ctx, tx, rid); err == nil {
			res.Balance = bal
		}
	}
	return res, nil
}

// ---------- save state ----------

type SaveState struct {
	SchemaVersion int `json:"schema_version"`
	Tutorial      struct {
		Step      string   `json:"step"`
		SeenHints []string `json:"seen_hints"`
	} `json:"tutorial"`
	Home struct {
		ApartmentID string `json:"apartment_id"`
	} `json:"home"`
	Inventory struct {
		Vehicles      []string `json:"vehicles"`
		Uniforms      []string `json:"uniforms"`
		Apartments    []string `json:"apartments"`
		Decor         []string `json:"decor"`
		Accessories   []string `json:"accessories"`
		ActiveVehicle string   `json:"active_vehicle"`
		ActiveUniform *string  `json:"active_uniform"`
	} `json:"inventory"`
	Appearance   map[string]string `json:"appearance,omitempty"`
	LastLocation *SaveLocation     `json:"lastLocation,omitempty"`
	Settings     map[string]any    `json:"settings"`
}

type SaveLocation struct {
	X   float64 `json:"x"`
	Z   float64 `json:"z"`
	Yaw float64 `json:"yaw"`
}

func validSaveLocation(loc *SaveLocation) bool {
	if loc == nil {
		return false
	}
	if math.IsNaN(loc.X) || math.IsNaN(loc.Z) || math.IsNaN(loc.Yaw) ||
		math.IsInf(loc.X, 0) || math.IsInf(loc.Z, 0) || math.IsInf(loc.Yaw, 0) {
		return false
	}
	return loc.X >= -1000 && loc.X <= 20000 && loc.Z >= -1000 && loc.Z <= 20000 && math.Abs(loc.Yaw) <= 100
}

func defaultAppearance() map[string]string {
	return map[string]string{
		"skin": "fair", "hairStyle": "short", "hairColor": "ink", "pants": "navy",
		"headShape": "standard", "gender": "neutral", "height": "standard",
	}
}

func (s *Server) defaultSaveState() SaveState {
	var st SaveState
	st.SchemaVersion = 1
	st.Tutorial.Step = "q_downstairs"
	st.Tutorial.SeenHints = []string{}
	st.Home.ApartmentID = "apt_1802"
	st.Inventory.Vehicles = s.content.DefaultVehicles()
	st.Inventory.Uniforms = s.content.DefaultUniformIDs()
	st.Inventory.Apartments = s.content.DefaultApartments()
	st.Inventory.Decor = []string{}
	st.Inventory.Accessories = []string{"pack"}
	st.Appearance = defaultAppearance()
	if len(st.Inventory.Vehicles) > 0 {
		st.Inventory.ActiveVehicle = st.Inventory.Vehicles[0]
	}
	st.Settings = map[string]any{"quality": "auto", "music": true, "ambient": true, "voice": true}
	return st
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

// sanitizeSaveState keeps server-owned ownership fields and validates
// client-editable fields against owned items.
func (s *Server) sanitizeSaveState(current, incoming SaveState) (SaveState, error) {
	out := current
	out.SchemaVersion = 1
	out.Tutorial.Step = incoming.Tutorial.Step
	if out.Tutorial.Step == "" {
		out.Tutorial.Step = current.Tutorial.Step
	}
	if incoming.Tutorial.SeenHints != nil {
		out.Tutorial.SeenHints = incoming.Tutorial.SeenHints
	}
	if incoming.Home.ApartmentID != "" {
		if !contains(current.Inventory.Apartments, incoming.Home.ApartmentID) {
			return out, errors.New("apartment not owned")
		}
		out.Home.ApartmentID = incoming.Home.ApartmentID
	} else {
		out.Home.ApartmentID = current.Home.ApartmentID
	}
	if incoming.Inventory.ActiveVehicle != "" {
		if !contains(current.Inventory.Vehicles, incoming.Inventory.ActiveVehicle) {
			return out, errors.New("vehicle not owned")
		}
		out.Inventory.ActiveVehicle = incoming.Inventory.ActiveVehicle
	} else {
		out.Inventory.ActiveVehicle = current.Inventory.ActiveVehicle
	}
	out.Inventory.Decor = current.Inventory.Decor
	if out.Inventory.Decor == nil {
		out.Inventory.Decor = []string{}
	}
	if incoming.Inventory.Accessories != nil {
		out.Inventory.Accessories = sanitizePeerAccessories(incoming.Inventory.Accessories)
	} else {
		out.Inventory.Accessories = current.Inventory.Accessories
	}
	if out.Inventory.Accessories == nil {
		out.Inventory.Accessories = []string{"pack"}
	}
	if incoming.Appearance != nil {
		if clean := sanitizePeerAppearance(incoming.Appearance); len(clean) > 0 {
			out.Appearance = clean
		} else {
			out.Appearance = current.Appearance
		}
	} else {
		out.Appearance = current.Appearance
	}
	if out.Appearance == nil {
		out.Appearance = defaultAppearance()
	}
	if incoming.LastLocation != nil {
		if !validSaveLocation(incoming.LastLocation) {
			return out, errors.New("invalid last_location")
		}
		loc := *incoming.LastLocation
		out.LastLocation = &loc
	} else {
		out.LastLocation = current.LastLocation
	}
	if incoming.Inventory.ActiveUniform != nil {
		if *incoming.Inventory.ActiveUniform != "" && !contains(current.Inventory.Uniforms, *incoming.Inventory.ActiveUniform) {
			return out, errors.New("uniform not owned")
		}
		out.Inventory.ActiveUniform = incoming.Inventory.ActiveUniform
	} else {
		out.Inventory.ActiveUniform = current.Inventory.ActiveUniform
	}
	if incoming.Settings != nil {
		settings := map[string]any{}
		for _, k := range []string{"quality", "music", "ambient", "voice"} {
			if v, ok := incoming.Settings[k]; ok {
				settings[k] = v
			} else if v, ok := current.Settings[k]; ok {
				settings[k] = v
			}
		}
		out.Settings = settings
	} else {
		out.Settings = current.Settings
	}
	return out, nil
}

// ---------- profile ----------

func (s *Server) loadProfile(ctx context.Context, q DBTX, rid string) (gin.H, error) {
	var accountID, username, status, residentNo, nickname, titleID, areaCode string
	var uniformID *string
	var accountCreated, residentCreated time.Time
	err := q.QueryRow(ctx, `SELECT a.id::text, a.username::text, a.status, a.created_at,
		r.resident_no, r.nickname, r.title_id, r.uniform_id, r.area_code, r.created_at
		FROM accounts a JOIN residents r ON r.account_id = a.id WHERE a.id = $1`, rid).Scan(
		&accountID, &username, &status, &accountCreated, &residentNo, &nickname, &titleID, &uniformID, &areaCode, &residentCreated)
	if err != nil {
		return nil, err
	}
	var balance int
	if err := q.QueryRow(ctx, `SELECT balance FROM wallets WHERE resident_id = $1`, rid).Scan(&balance); err != nil {
		return nil, err
	}
	stamps := []string{}
	rows, err := q.Query(ctx, `SELECT stamp_id FROM stamp_grants WHERE resident_id = $1 ORDER BY granted_at`, rid)
	if err == nil {
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				stamps = append(stamps, id)
			}
		}
		rows.Close()
	}
	quests := []string{}
	rows, err = q.Query(ctx, `SELECT quest_id FROM quest_completions WHERE resident_id = $1 ORDER BY completed_at`, rid)
	if err == nil {
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				quests = append(quests, id)
			}
		}
		rows.Close()
	}
	var revision int64
	var stateRaw []byte
	if err := q.QueryRow(ctx, `SELECT revision, state FROM player_saves WHERE resident_id = $1`, rid).Scan(&revision, &stateRaw); err != nil {
		return nil, err
	}
	bests := map[string]int{}
	rows, err = q.Query(ctx, `SELECT game_id, best_score FROM minigame_bests WHERE resident_id = $1`, rid)
	if err == nil {
		for rows.Next() {
			var g string
			var sc int
			if rows.Scan(&g, &sc) == nil {
				bests[g] = sc
			}
		}
		rows.Close()
	}
	checkins := []string{}
	rows, err = q.Query(ctx, `SELECT uniform_id FROM alumni_checkins WHERE resident_id = $1 ORDER BY checked_at`, rid)
	if err == nil {
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				checkins = append(checkins, id)
			}
		}
		rows.Close()
	}
	discoveries := []string{}
	rows, err = q.Query(ctx, `SELECT spot_id FROM journal_discoveries WHERE resident_id = $1 ORDER BY discovered_at, spot_id`, rid)
	if err == nil {
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				discoveries = append(discoveries, id)
			}
		}
		rows.Close()
	}
	return gin.H{
		"account":         gin.H{"id": accountID, "username": username, "status": status, "created_at": accountCreated},
		"resident":        gin.H{"resident_no": residentNo, "nickname": nickname, "title_id": titleID, "uniform_id": uniformID, "area_code": areaCode, "created_at": residentCreated},
		"wallet":          gin.H{"balance": balance},
		"stamps":          stamps,
		"quests":          quests,
		"alumni_checkins": checkins,
		"discoveries":     discoveries,
		"save":            gin.H{"revision": revision, "state": json.RawMessage(stateRaw)},
		"best_scores":     bests,
	}, nil
}
