package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

func (s *Server) loadEconomyMultiplier(ctx context.Context) (float64, bool) {
	if s.db == nil {
		return 0, false
	}
	var raw []byte
	if err := s.db.QueryRow(ctx, `SELECT value FROM ops_settings WHERE key = 'economy_multiplier'`).Scan(&raw); err != nil {
		return 0, false
	}
	var m float64
	if json.Unmarshal(raw, &m) != nil || m <= 0 {
		return 1, true
	}
	return m, true
}

func (s *Server) economyMultiplier(ctx context.Context) float64 {
	m, ok := s.economyCache.get(ctx, economyTTL, s.loadEconomyMultiplier)
	if !ok {
		return 1
	}
	return m
}

// invalidateEconomyMultiplier drops the cached multiplier after an admin write.
func (s *Server) invalidateEconomyMultiplier() { s.economyCache.invalidate() }

func (s *Server) currentEconomyMultiplier(c *gin.Context) float64 {
	return s.economyMultiplier(c.Request.Context())
}

func (s *Server) handleAdminOpsSettings(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"economy_multiplier": s.currentEconomyMultiplier(c)})
}

func (s *Server) handleAdminUpdateOpsSettings(c *gin.Context) {
	ctx := c.Request.Context()
	adminID := adminIDFrom(c)
	var req struct {
		EconomyMultiplier *float64 `json:"economy_multiplier"`
	}
	if !bindJSON(c, &req) {
		return
	}
	if req.EconomyMultiplier == nil || *req.EconomyMultiplier < 0.5 || *req.EconomyMultiplier > 3.0 {
		fail(c, 400, "invalid_param", "经济倍率需在 0.5 至 3.0 之间")
		return
	}
	before := s.currentEconomyMultiplier(c)
	raw, _ := json.Marshal(*req.EconomyMultiplier)
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `INSERT INTO ops_settings (key, value, updated_at, updated_by) VALUES ('economy_multiplier', $1, now(), $2)
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
		raw, nullable(adminID)); err != nil {
		failErr(c, err)
		return
	}
	s.audit(ctx, tx, adminID, "ops.economy_multiplier", "ops_setting", "economy_multiplier", gin.H{"economy_multiplier": before}, gin.H{"economy_multiplier": *req.EconomyMultiplier})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	s.invalidateEconomyMultiplier()
	c.JSON(http.StatusOK, gin.H{"economy_multiplier": *req.EconomyMultiplier})
}

func (s *Server) handleAdminMails(c *gin.Context) {
	rows, err := s.db.Query(c.Request.Context(), `SELECT m.id::text, m.title, m.body, m.coins,
			COALESCE(m.recipient_id::text, ''), COALESCE(r.nickname, ''), m.created_at,
			(SELECT count(*) FROM mail_claims mc WHERE mc.mail_id = m.id)::int
		FROM mails m LEFT JOIN residents r ON r.account_id = m.recipient_id
		ORDER BY m.created_at DESC LIMIT 100`)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var id, title, body, recipientID, recipientNick string
		var coins, claimed int
		var createdAt time.Time
		if rows.Scan(&id, &title, &body, &coins, &recipientID, &recipientNick, &createdAt, &claimed) == nil {
			out = append(out, gin.H{
				"id": id, "title": title, "body": body, "coins": coins,
				"recipient_id": recipientID, "recipient_nickname": recipientNick,
				"created_at": createdAt, "claimed_count": claimed,
			})
		}
	}
	c.JSON(http.StatusOK, gin.H{"mails": out})
}

func (s *Server) handleAdminCreateMail(c *gin.Context) {
	ctx := c.Request.Context()
	adminID := adminIDFrom(c)
	var req struct {
		Title       string `json:"title"`
		Body        string `json:"body"`
		Coins       int    `json:"coins"`
		RecipientID string `json:"recipient_id"`
	}
	if !bindJSON(c, &req) {
		return
	}
	req.Title = strings.TrimSpace(req.Title)
	req.Body = strings.TrimSpace(req.Body)
	req.RecipientID = strings.TrimSpace(req.RecipientID)
	if n := len([]rune(req.Title)); n == 0 || n > 40 {
		fail(c, 400, "invalid_param", "邮件标题需为 1 至 40 字")
		return
	}
	if n := len([]rune(req.Body)); n == 0 || n > 500 {
		fail(c, 400, "invalid_param", "邮件正文需为 1 至 500 字")
		return
	}
	if req.Coins < 0 || req.Coins > 1000 {
		fail(c, 400, "invalid_param", "随信洪城币需为 0 至 1000")
		return
	}
	var recipient *string
	if req.RecipientID != "" {
		var resolved string
		if err := s.db.QueryRow(ctx, `SELECT account_id::text FROM residents WHERE account_id::text = $1 OR resident_no = $1 LIMIT 1`, req.RecipientID).Scan(&resolved); err != nil {
			fail(c, 404, "not_found", "收件居民不存在")
			return
		}
		recipient = &resolved
	}
	id := newID()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `INSERT INTO mails (id, title, body, coins, recipient_id, created_by, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, now())`, id, req.Title, req.Body, req.Coins, recipient, nullable(adminID)); err != nil {
		failErr(c, err)
		return
	}
	s.audit(ctx, tx, adminID, "mail.send", "mail", id, nil, gin.H{"title": req.Title, "coins": req.Coins, "recipient_id": req.RecipientID})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

func (s *Server) handleMails(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	rows, err := s.db.Query(ctx, `SELECT m.id::text, m.title, m.body, m.coins, m.created_at,
			mc.claimed_at, COALESCE(mc.reward, 0)
		FROM mails m
		LEFT JOIN mail_claims mc ON mc.mail_id = m.id AND mc.resident_id = $1
		WHERE m.recipient_id IS NULL OR m.recipient_id = $1
		ORDER BY m.created_at DESC LIMIT 50`, rid)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var id, title, body string
		var coins, reward int
		var createdAt time.Time
		var claimedAt *time.Time
		if rows.Scan(&id, &title, &body, &coins, &createdAt, &claimedAt, &reward) == nil {
			out = append(out, gin.H{
				"id": id, "title": title, "body": body, "coins": coins, "created_at": createdAt,
				"claimed": claimedAt != nil, "claimed_at": claimedAt, "reward": reward,
			})
		}
	}
	c.JSON(http.StatusOK, gin.H{"mails": out})
}

func (s *Server) handleMailClaim(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	mailID := c.Param("id")
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	var coins int
	var recipient *string
	err = tx.QueryRow(ctx, `SELECT coins, recipient_id::text FROM mails WHERE id = $1`, mailID).Scan(&coins, &recipient)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && recipient != nil && *recipient != rid) {
		fail(c, 404, "not_found", "邮件不存在")
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	tag, err := tx.Exec(ctx, `INSERT INTO mail_claims (mail_id, resident_id, reward) VALUES ($1, $2, $3)
		ON CONFLICT (mail_id, resident_id) DO NOTHING`, mailID, rid, coins)
	if err != nil {
		failErr(c, err)
		return
	}
	first := tag.RowsAffected() > 0
	reward := 0
	bal, err := s.walletBalanceTx(ctx, tx, rid)
	if err != nil {
		failErr(c, err)
		return
	}
	if first && coins > 0 {
		bal, err = s.grantCoinsTx(ctx, tx, rid, coins, "admin_mail", "mail", mailID)
		if err != nil {
			failErr(c, err)
			return
		}
		reward = coins
	}
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"mail_id": mailID, "claimed": true, "duplicate": !first, "reward": reward, "wallet": gin.H{"balance": bal}})
}

func (s *Server) handleAdminWorldCommands(c *gin.Context) {
	rows, err := s.db.Query(c.Request.Context(), `SELECT id::text, kind, message, duration_s, created_at, expires_at
		FROM world_commands ORDER BY created_at DESC LIMIT 20`)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var id, kind, message string
		var duration int
		var createdAt, expiresAt time.Time
		if rows.Scan(&id, &kind, &message, &duration, &createdAt, &expiresAt) == nil {
			out = append(out, gin.H{"id": id, "kind": kind, "message": message, "duration_s": duration, "created_at": createdAt, "expires_at": expiresAt})
		}
	}
	c.JSON(http.StatusOK, gin.H{"commands": out})
}

func (s *Server) handleAdminCreateWorldCommand(c *gin.Context) {
	ctx := c.Request.Context()
	adminID := adminIDFrom(c)
	var req struct {
		Kind      string `json:"kind"`
		Message   string `json:"message"`
		DurationS int    `json:"duration_s"`
	}
	if !bindJSON(c, &req) {
		return
	}
	req.Kind = strings.TrimSpace(req.Kind)
	req.Message = strings.TrimSpace(req.Message)
	if req.Kind != "fireworks" && req.Kind != "banner" {
		fail(c, 400, "invalid_param", "世界指令类型仅支持 fireworks 或 banner")
		return
	}
	if n := len([]rune(req.Message)); n > 80 {
		fail(c, 400, "invalid_param", "指令文案最长 80 字")
		return
	}
	if req.Message == "" {
		if req.Kind == "fireworks" {
			req.Message = "城主点亮了赣江两岸的烟花"
		} else {
			fail(c, 400, "invalid_param", "广播文案必填")
			return
		}
	}
	if req.DurationS == 0 {
		if req.Kind == "fireworks" {
			req.DurationS = 10
		} else {
			req.DurationS = 8
		}
	}
	if req.DurationS < 1 || req.DurationS > 60 {
		fail(c, 400, "invalid_param", "持续时长需为 1 至 60 秒")
		return
	}
	id := newID()
	expires := time.Now().Add(time.Duration(req.DurationS) * time.Second)
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `INSERT INTO world_commands (id, kind, message, duration_s, created_by, created_at, expires_at)
		VALUES ($1, $2, $3, $4, $5, now(), $6)`, id, req.Kind, req.Message, req.DurationS, nullable(adminID), expires); err != nil {
		failErr(c, err)
		return
	}
	s.audit(ctx, tx, adminID, "world.command", "world_command", id, nil, gin.H{"kind": req.Kind, "message": req.Message, "duration_s": req.DurationS})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	if s.hub != nil {
		s.hub.BroadcastEvent(req.Kind, req.Message, req.DurationS)
	}
	c.JSON(http.StatusCreated, gin.H{"id": id, "kind": req.Kind, "message": req.Message, "duration_s": req.DurationS, "expires_at": expires})
}

func (s *Server) handleWorldCurrent(c *gin.Context) {
	var id, kind, message string
	var duration int
	var createdAt, expiresAt time.Time
	err := s.db.QueryRow(c.Request.Context(), `SELECT id::text, kind, message, duration_s, created_at, expires_at
		FROM world_commands WHERE expires_at > now() ORDER BY created_at DESC LIMIT 1`).Scan(&id, &kind, &message, &duration, &createdAt, &expiresAt)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"command": nil})
		return
	}
	c.JSON(http.StatusOK, gin.H{"command": gin.H{"id": id, "kind": kind, "message": message, "duration_s": duration, "created_at": createdAt, "expires_at": expiresAt}})
}
