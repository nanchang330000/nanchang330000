package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type guestProgress struct {
	Balance      int               `json:"balance"`
	Quests       []string          `json:"quests"`
	Stamps       []string          `json:"stamps"`
	BestScore    int               `json:"best_score"`
	GameBest     map[string]int    `json:"game_best,omitempty"`
	Appearance   map[string]string `json:"appearance,omitempty"`
	Accessories  []string          `json:"accessories,omitempty"`
	LastLocation *SaveLocation     `json:"last_location,omitempty"`
	Discoveries  []string          `json:"discoveries,omitempty"`
	FishCatches  map[string]struct {
		Count       int    `json:"count"`
		BestQuality string `json:"best_quality"`
	} `json:"fish_catches,omitempty"`
}

type registerReq struct {
	Username      string         `json:"username"`
	Password      string         `json:"password"`
	Nickname      string         `json:"nickname"`
	InviteCode    string         `json:"invite_code"`
	GuestToken    string         `json:"guest_token"`
	GuestProgress *guestProgress `json:"guest_progress"`
}

// Generous bounds covering the full content catalog while keeping guest merge
// work (one DB statement per element) bounded.
const (
	maxGuestQuests      = 64
	maxGuestStamps      = 64
	maxGuestDiscoveries = 256
	maxGuestAccessories = 32
	maxGuestGameBests   = 32
	maxGuestFishCatches = 64
	maxGuestAppearance  = 32
)

func validateGuestProgress(gp *guestProgress) error {
	if gp == nil {
		return nil
	}
	checks := []struct {
		name string
		n    int
		max  int
	}{
		{"quests", len(gp.Quests), maxGuestQuests},
		{"stamps", len(gp.Stamps), maxGuestStamps},
		{"discoveries", len(gp.Discoveries), maxGuestDiscoveries},
		{"accessories", len(gp.Accessories), maxGuestAccessories},
		{"game_best", len(gp.GameBest), maxGuestGameBests},
		{"fish_catches", len(gp.FishCatches), maxGuestFishCatches},
		{"appearance", len(gp.Appearance), maxGuestAppearance},
	}
	for _, c := range checks {
		if c.n > c.max {
			return fmt.Errorf("guest_progress.%s exceeds limit %d", c.name, c.max)
		}
	}
	return nil
}

func (s *Server) handleRegister(c *gin.Context) {
	ctx := c.Request.Context()
	if !s.allow(ctx, "register:"+c.ClientIP(), 10, time.Minute) {
		fail(c, 429, "rate_limited", "操作过于频繁，请稍后再试")
		return
	}
	var req registerReq
	if !bindJSON(c, &req) {
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	req.Nickname = strings.TrimSpace(req.Nickname)
	// Invite codes are stored uppercase (admin create normalizes them); accept
	// user input regardless of case or surrounding whitespace.
	req.InviteCode = strings.ToUpper(strings.TrimSpace(req.InviteCode))
	if !validUsername(req.Username) {
		fail(c, 400, "invalid_param", "用户名需为 3 至 16 位中英文、数字或下划线")
		return
	}
	if !validNickname(req.Nickname) || s.hasSensitive(req.Nickname) {
		fail(c, 409, "nickname_invalid", "该昵称不可用")
		return
	}
	if !validPassword(req.Password) {
		fail(c, 400, "invalid_param", "密码至少 8 位，且同时包含字母与数字")
		return
	}
	if err := validateGuestProgress(req.GuestProgress); err != nil {
		fail(c, 400, "invalid_param", "游客进度数据超出上限")
		return
	}
	hash, err := hashPassword(req.Password)
	if err != nil {
		failErr(c, err)
		return
	}
	inviteRequired := s.flagBool(ctx, "invite_required")

	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)

	if inviteRequired {
		var maxUses, used int
		var active bool
		err := tx.QueryRow(ctx, `SELECT max_uses, used_count, active FROM invite_codes WHERE code = $1 FOR UPDATE`, req.InviteCode).Scan(&maxUses, &used, &active)
		if err != nil || !active || used >= maxUses {
			fail(c, 409, "invite_invalid", "邀请码无效或已用完")
			return
		}
	}

	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM accounts WHERE username = $1)`, req.Username).Scan(&exists); err != nil {
		failErr(c, err)
		return
	}
	if exists {
		fail(c, 409, "username_taken", "用户名已被使用")
		return
	}

	accountID := newID()
	now := time.Now()
	if _, err := tx.Exec(ctx, `INSERT INTO accounts (id, username, password_hash, status, created_at) VALUES ($1, $2, $3, 'active', $4)`,
		accountID, req.Username, hash, now); err != nil {
		if isUniqueViolation(err) {
			fail(c, 409, "username_taken", "用户名已被使用")
			return
		}
		failErr(c, err)
		return
	}
	// District codes rotate when a district's 1,000 daily slots collide.
	// 红谷滩 first (default landing bank), then 东湖、西湖, then the other core districts.
	areaCodes := []string{"360113", "360102", "360103", "360104", "360111", "360112", "360121", "360123", "360124"}
	areaCode := areaCodes[0]
	var residentNo string
	for attempt := 0; attempt < 120; attempt++ {
		candidateArea := areaCodes[attempt%len(areaCodes)]
		candidate := makeResidentNo(candidateArea, now, int(detRand(accountID, attempt)))
		var inserted string
		// ON CONFLICT keeps the transaction usable when a daily suffix collides.
		err := tx.QueryRow(ctx, `INSERT INTO residents (account_id, resident_no, nickname, title_id, uniform_id, area_code, created_at)
			VALUES ($1, $2, $3, 'title_new_resident', NULL, $4, $5)
			ON CONFLICT (resident_no) DO NOTHING RETURNING account_id::text`, accountID, candidate, req.Nickname, candidateArea, now).Scan(&inserted)
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			failErr(c, err)
			return
		}
		residentNo = candidate
		areaCode = candidateArea
		break
	}
	_ = areaCode
	if residentNo == "" {
		failErr(c, errors.New("could not allocate resident number"))
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO wallets (resident_id, balance) VALUES ($1, 0)`, accountID); err != nil {
		failErr(c, err)
		return
	}
	if bonus := s.content.Economy.SignupBonus; bonus > 0 {
		if _, err := s.grantCoinsTx(ctx, tx, accountID, bonus, "signup_bonus", "signup", accountID); err != nil {
			failErr(c, err)
			return
		}
	}
	def := s.defaultSaveState()
	stateRaw, _ := json.Marshal(def)
	if _, err := tx.Exec(ctx, `INSERT INTO player_saves (resident_id, state, revision) VALUES ($1, $2, 1)`, accountID, stateRaw); err != nil {
		failErr(c, err)
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO save_revisions (resident_id, revision, state) VALUES ($1, 1, $2)`, accountID, stateRaw); err != nil {
		failErr(c, err)
		return
	}
	if inviteRequired {
		if _, err := tx.Exec(ctx, `UPDATE invite_codes SET used_count = used_count + 1 WHERE code = $1`, req.InviteCode); err != nil {
			failErr(c, err)
			return
		}
	}

	anonID := ""
	merged := false
	if gid, ok := s.verifyGuestToken(req.GuestToken); ok {
		anonID = anonIDFromGuestToken(req.GuestToken)
		_ = gid
		if req.GuestProgress != nil {
			if err := s.mergeGuestTx(ctx, tx, accountID, anonID, req.GuestProgress); err != nil {
				failErr(c, err)
				return
			}
			merged = true
		}
	}
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}

	token, err := s.createResidentSession(ctx, accountID)
	if err != nil {
		failErr(c, err)
		return
	}
	s.setResidentCookie(c, token, 30*24*3600)
	s.trackClientOrServer(ctx, "register_complete", anonID, &accountID, map[string]any{"invited": inviteRequired, "merged_guest": merged})

	profile, err := s.loadProfile(ctx, s.db, accountID)
	if err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"profile": profile})
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// detRand derives a deterministic small integer from an id and attempt.
func detRand(id string, attempt int) int64 {
	sum := uint64(1469598103934665603)
	for i := 0; i < len(id); i++ {
		sum ^= uint64(id[i])
		sum *= 1099511628211
	}
	sum ^= uint64(attempt) * 0x9e3779b97f4a7c15
	sum ^= sum >> 33
	return int64(sum % 1000)
}

// mergeGuestTx merges verified guest progress into a brand-new account once.
// Any DB error aborts the enclosing registration transaction so progress is
// never silently lost; failErr logs the returned error with request context.
func (s *Server) mergeGuestTx(ctx context.Context, tx pgx.Tx, rid, anonID string, gp *guestProgress) error {
	for _, q := range gp.Quests {
		if _, ok := s.content.Quest(q); !ok {
			continue
		}
		if _, err := tx.Exec(ctx, `INSERT INTO quest_completions (resident_id, quest_id, reward_granted)
			VALUES ($1, $2, false) ON CONFLICT (resident_id, quest_id) DO NOTHING`, rid, q); err != nil {
			return fmt.Errorf("merge guest quest %s: %w", q, err)
		}
	}
	for _, st := range gp.Stamps {
		cs, ok := s.content.Stamp(st)
		if !ok || !cs.UnlockedInMVP {
			continue
		}
		if _, err := tx.Exec(ctx, `INSERT INTO stamp_grants (resident_id, stamp_id, source)
			VALUES ($1, $2, 'guest_merge') ON CONFLICT (resident_id, stamp_id) DO NOTHING`, rid, st); err != nil {
			return fmt.Errorf("merge guest stamp %s: %w", st, err)
		}
	}
	for _, spot := range gp.Discoveries {
		if !s.content.JournalSpot(spot) {
			continue
		}
		if _, err := tx.Exec(ctx, `INSERT INTO journal_discoveries (resident_id, spot_id)
			VALUES ($1, $2) ON CONFLICT (resident_id, spot_id) DO NOTHING`, rid, spot); err != nil {
			return fmt.Errorf("merge guest discovery %s: %w", spot, err)
		}
	}
	bal := gp.Balance
	if bal < 0 {
		bal = 0
	}
	if bal > 500 {
		bal = 500
	}
	if bal > 0 {
		if _, err := s.grantCoinsTx(ctx, tx, rid, bal, "guest_merge", "guest", anonID); err != nil {
			return fmt.Errorf("merge guest coins: %w", err)
		}
	}
	if gp.BestScore > 0 && gp.BestScore <= 100 {
		if _, err := tx.Exec(ctx, `INSERT INTO minigame_bests (resident_id, game_id, best_score) VALUES ($1, 'mg_breakfast', $2)
			ON CONFLICT (resident_id, game_id) DO UPDATE SET best_score = GREATEST(minigame_bests.best_score, EXCLUDED.best_score)`, rid, gp.BestScore); err != nil {
			return fmt.Errorf("merge guest best score: %w", err)
		}
	}
	for gid, score := range gp.GameBest {
		if _, ok := s.content.Minigames[gid]; !ok || score <= 0 || score > 100 {
			continue
		}
		if _, err := tx.Exec(ctx, `INSERT INTO minigame_bests (resident_id, game_id, best_score) VALUES ($1, $2, $3)
			ON CONFLICT (resident_id, game_id) DO UPDATE SET best_score = GREATEST(minigame_bests.best_score, EXCLUDED.best_score)`, rid, gid, score); err != nil {
			return fmt.Errorf("merge guest game best %s: %w", gid, err)
		}
	}
	for fishID, fc := range gp.FishCatches {
		if _, ok := s.content.FishingFish(fishID); !ok || !validFishingQuality(fc.BestQuality) {
			continue
		}
		count := fc.Count
		if count < 1 {
			continue
		}
		if count > 999 {
			count = 999
		}
		if _, err := tx.Exec(ctx, `INSERT INTO fishing_catches (resident_id, fish_id, catch_count, best_quality, first_at, last_at)
			VALUES ($1, $2, $3, $4, now(), now())
			ON CONFLICT (resident_id, fish_id) DO UPDATE SET
				catch_count = GREATEST(fishing_catches.catch_count, EXCLUDED.catch_count),
				best_quality = CASE WHEN (CASE EXCLUDED.best_quality WHEN 'perfect' THEN 3 WHEN 'good' THEN 2 ELSE 1 END) >
				                         (CASE fishing_catches.best_quality WHEN 'perfect' THEN 3 WHEN 'good' THEN 2 ELSE 1 END)
				                    THEN EXCLUDED.best_quality ELSE fishing_catches.best_quality END,
				last_at = now()`, rid, fishID, count, fc.BestQuality); err != nil {
			return fmt.Errorf("merge guest fish %s: %w", fishID, err)
		}
	}
	// Guest look and last location are non-economic preferences; carry them into the new save.
	var stateRaw []byte
	if err := tx.QueryRow(ctx, `SELECT state FROM player_saves WHERE resident_id = $1 FOR UPDATE`, rid).Scan(&stateRaw); err != nil {
		return fmt.Errorf("merge guest load save: %w", err)
	}
	var st SaveState
	if err := json.Unmarshal(stateRaw, &st); err != nil {
		return fmt.Errorf("merge guest decode save: %w", err)
	}
	changed := false
	if gp.Accessories != nil {
		st.Inventory.Accessories = sanitizePeerAccessories(gp.Accessories)
		changed = true
	}
	if len(gp.Appearance) > 0 {
		if clean := sanitizePeerAppearance(gp.Appearance); len(clean) > 0 {
			st.Appearance = clean
			changed = true
		}
	}
	if validSaveLocation(gp.LastLocation) {
		loc := *gp.LastLocation
		st.LastLocation = &loc
		changed = true
	}
	if changed {
		raw, err := json.Marshal(st)
		if err != nil {
			return fmt.Errorf("merge guest encode save: %w", err)
		}
		if _, err := tx.Exec(ctx, `UPDATE player_saves SET state = $1 WHERE resident_id = $2`, raw, rid); err != nil {
			return fmt.Errorf("merge guest update save: %w", err)
		}
	}
	mvp := s.content.UnlockedMVPStampIDs()
	var count int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM stamp_grants WHERE resident_id = $1 AND stamp_id = ANY($2)`, rid, mvp).Scan(&count); err != nil {
		return fmt.Errorf("merge guest count stamps: %w", err)
	}
	if count >= len(mvp) {
		if _, err := tx.Exec(ctx, `UPDATE residents SET title_id = 'title_new_nanchang' WHERE account_id = $1 AND title_id <> 'title_new_nanchang'`, rid); err != nil {
			return fmt.Errorf("merge guest promote stamp title: %w", err)
		}
	}
	titleID, promoted, err := s.promoteJournalTitleTx(ctx, tx, rid)
	if err != nil {
		return fmt.Errorf("merge guest promote journal title: %w", err)
	}
	if promoted {
		s.track(ctx, tx, "title_changed", "", &rid, map[string]any{"title_id": titleID})
	}
	return nil
}

type loginReq struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

func (s *Server) handleLogin(c *gin.Context) {
	ctx := c.Request.Context()
	if !s.allow(ctx, "login:"+c.ClientIP(), 10, time.Minute) {
		fail(c, 429, "rate_limited", "操作过于频繁，请稍后再试")
		return
	}
	var req loginReq
	if !bindJSON(c, &req) {
		return
	}
	username := strings.TrimSpace(req.Username)
	failKey := "loginfail:" + strings.ToLower(username)
	if n, _ := s.rdb.Get(ctx, failKey).Int(); n >= 5 {
		fail(c, 429, "rate_limited", "尝试次数过多，请 15 分钟后再试")
		return
	}
	var accountID, passwordHash, status string
	var banExpires *time.Time
	err := s.db.QueryRow(ctx, `SELECT a.id::text, a.password_hash, a.status,
		(SELECT max(s.expires_at) FROM sanctions s WHERE s.resident_id = a.id AND s.type = 'ban' AND s.lifted_at IS NULL)
		FROM accounts a WHERE a.username = $1`, username).Scan(&accountID, &passwordHash, &status, &banExpires)
	if err != nil || !verifyPassword(req.Password, passwordHash) {
		pipe := s.rdb.TxPipeline()
		pipe.Incr(ctx, failKey)
		pipe.Expire(ctx, failKey, 15*time.Minute)
		_, _ = pipe.Exec(ctx)
		fail(c, 401, "unauthorized", "用户名或密码不正确")
		return
	}
	if status == "banned" {
		if banExpires == nil || banExpires.After(time.Now()) {
			if banExpires != nil {
				fail(c, 403, "account_banned", "账号已被封禁至 "+banExpires.In(cst).Format("2006-01-02"))
			} else {
				fail(c, 403, "account_banned", "账号已被封禁")
			}
			return
		}
		// expired ban: restore the account
		_, _ = s.db.Exec(ctx, `UPDATE accounts SET status = 'active' WHERE id = $1`, accountID)
	}
	_ = s.rdb.Del(ctx, failKey).Err()
	_, _ = s.db.Exec(ctx, `UPDATE accounts SET last_login_at = now() WHERE id = $1`, accountID)
	token, err := s.createResidentSession(ctx, accountID)
	if err != nil {
		failErr(c, err)
		return
	}
	s.setResidentCookie(c, token, 30*24*3600)
	s.trackClientOrServer(ctx, "login_complete", "", &accountID, nil)
	profile, err := s.loadProfile(ctx, s.db, accountID)
	if err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"profile": profile})
}

func (s *Server) handleLogout(c *gin.Context) {
	ctx := c.Request.Context()
	if token, _ := c.Get("session_token"); token != nil {
		if t, ok := token.(string); ok && t != "" {
			_ = s.rdb.Del(ctx, "sess:"+t).Err()
			_ = s.rdb.SRem(ctx, "rsess:"+residentID(c), t).Err()
		}
	}
	s.setResidentCookie(c, "", -1)
	c.Status(http.StatusNoContent)
}

func (s *Server) handleMe(c *gin.Context) {
	profile, err := s.loadProfile(c.Request.Context(), s.db, residentID(c))
	if err != nil {
		fail(c, 401, "unauthorized", "登录已失效，请重新登录")
		return
	}
	c.JSON(http.StatusOK, profile)
}

type saveReq struct {
	BaseRevision int64           `json:"base_revision"`
	State        json.RawMessage `json:"state"`
}

func (s *Server) handleSave(c *gin.Context) {
	ctx := c.Request.Context()
	var req saveReq
	if !bindJSON(c, &req) {
		return
	}
	rid := residentID(c)
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)

	var currentRaw []byte
	var revision int64
	if err := tx.QueryRow(ctx, `SELECT state, revision FROM player_saves WHERE resident_id = $1 FOR UPDATE`, rid).Scan(&currentRaw, &revision); err != nil {
		failErr(c, err)
		return
	}
	if req.BaseRevision != revision {
		c.JSON(http.StatusConflict, gin.H{
			"code": "revision_conflict", "message": "存档已在其他设备更新",
			"request_id": c.GetString("request_id"),
			"save":       gin.H{"revision": revision, "state": json.RawMessage(currentRaw)},
		})
		return
	}
	var current, incoming SaveState
	if err := json.Unmarshal(currentRaw, &current); err != nil {
		failErr(c, err)
		return
	}
	if err := json.Unmarshal(req.State, &incoming); err != nil {
		fail(c, 400, "invalid_param", "存档格式不正确")
		return
	}
	clean, err := s.sanitizeSaveState(current, incoming)
	if err != nil {
		fail(c, 400, "invalid_param", "存档字段无效："+err.Error())
		return
	}
	raw, _ := json.Marshal(clean)
	newRev := revision + 1
	if _, err := tx.Exec(ctx, `UPDATE player_saves SET state = $1, revision = $2, updated_at = now() WHERE resident_id = $3`, raw, newRev, rid); err != nil {
		failErr(c, err)
		return
	}
	// Keep the resident row in sync so the alumni board and presence reflect
	// the active school uniform.
	if _, err := tx.Exec(ctx, `UPDATE residents SET uniform_id = $1 WHERE account_id = $2`, clean.Inventory.ActiveUniform, rid); err != nil {
		failErr(c, err)
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO save_revisions (resident_id, revision, state) VALUES ($1, $2, $3)`, rid, newRev, raw); err != nil {
		failErr(c, err)
		return
	}
	if err := keepRecentSaveRevisions(ctx, tx, rid); err != nil {
		failErr(c, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"revision": newRev, "state": json.RawMessage(raw)})
}

// keepRecentSaveRevisions trims the save history to the newest 20 revisions.
// Shared by save, shop purchase and admin rollback writes so the history table
// stays bounded regardless of which path advances the save.
func keepRecentSaveRevisions(ctx context.Context, tx pgx.Tx, rid string) error {
	_, err := tx.Exec(ctx, `DELETE FROM save_revisions WHERE resident_id = $1 AND id NOT IN (
		SELECT id FROM save_revisions WHERE resident_id = $1 ORDER BY revision DESC LIMIT 20)`, rid)
	return err
}
