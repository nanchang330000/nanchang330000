package server

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

func adminIDFrom(c *gin.Context) string {
	v, _ := c.Get("admin_id")
	s, _ := v.(string)
	return s
}

func (s *Server) requireAdmin(c *gin.Context) {
	token, err := c.Cookie("nc_admin_sid")
	if err != nil || token == "" {
		fail(c, 401, "unauthorized", "请先登录后台")
		return
	}
	id, err := s.rdb.Get(c.Request.Context(), "asess:"+token).Result()
	if err != nil || id == "" {
		fail(c, 401, "unauthorized", "后台登录已失效")
		return
	}
	_ = s.rdb.Expire(c.Request.Context(), "asess:"+token, 8*time.Hour).Err()
	c.Set("admin_id", id)
	c.Next()
}

type adminLoginReq struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

func (s *Server) handleAdminLogin(c *gin.Context) {
	ctx := c.Request.Context()
	if !s.allow(ctx, "adminlogin:"+c.ClientIP(), 10, time.Minute) {
		fail(c, 429, "rate_limited", "操作过于频繁，请稍后再试")
		return
	}
	var req adminLoginReq
	if !bindJSON(c, &req) {
		return
	}
	var id, hash string
	username := strings.TrimSpace(req.Username)
	err := s.db.QueryRow(ctx, `SELECT id::text, password_hash FROM admin_users WHERE username = $1`, username).Scan(&id, &hash)
	if err != nil || !verifyPassword(req.Password, hash) {
		fail(c, 401, "unauthorized", "管理员账号或密码不正确")
		return
	}
	token := randomToken(32)
	if err := s.rdb.Set(ctx, "asess:"+token, id, 8*time.Hour).Err(); err != nil {
		failErr(c, err)
		return
	}
	_, _ = s.db.Exec(ctx, `UPDATE admin_users SET last_login_at = now() WHERE id = $1`, id)
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie("nc_admin_sid", token, 8*3600, "/", "", s.cfg.CookieSecure, true)
	c.JSON(http.StatusOK, gin.H{"admin": gin.H{"id": id, "username": username}})
}

func (s *Server) handleAdminLogout(c *gin.Context) {
	if token, err := c.Cookie("nc_admin_sid"); err == nil && token != "" {
		_ = s.rdb.Del(c.Request.Context(), "asess:"+token).Err()
	}
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie("nc_admin_sid", "", -1, "/", "", s.cfg.CookieSecure, true)
	c.Status(http.StatusNoContent)
}

func (s *Server) audit(ctx context.Context, q DBTX, adminID, action, targetType, targetID string, before, after any) {
	b, _ := json.Marshal(before)
	a, _ := json.Marshal(after)
	if _, err := q.Exec(ctx, `INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, before, after)
		VALUES ($1, $2, $3, $4, $5, $6)`, nullable(adminID), action, targetType, targetID, b, a); err != nil {
		slog.Error("admin_audit_failed", "action", action, "target_type", targetType, "target_id", targetID, "err", err)
	}
}

func (s *Server) handleAdminReports(c *gin.Context) {
	ctx := c.Request.Context()
	status := c.Query("status")
	rows, err := s.db.Query(ctx, `SELECT r.id::text, r.reason, r.detail, r.status, COALESCE(r.action, ''), COALESCE(r.handled_note, ''),
			r.created_at, r.handled_at,
			r.reporter_id::text, rep.nickname, rep.resident_no,
			r.target_player_id::text, tgt.nickname, tgt.resident_no
		FROM reports r
		JOIN residents rep ON rep.account_id = r.reporter_id
		JOIN residents tgt ON tgt.account_id = r.target_player_id
		WHERE ($1 = '' OR $1 = 'all' OR r.status = $1)
		ORDER BY r.created_at DESC LIMIT 100`, status)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var id, reason, detail, st, action, note, repID, repNick, repNo, tgtID, tgtNick, tgtNo string
		var created time.Time
		var handledAt *time.Time
		if rows.Scan(&id, &reason, &detail, &st, &action, &note, &created, &handledAt,
			&repID, &repNick, &repNo, &tgtID, &tgtNick, &tgtNo) != nil {
			continue
		}
		out = append(out, gin.H{
			"id": id, "reason": reason, "detail": detail, "status": st, "action": action, "handled_note": note,
			"created_at": created, "handled_at": handledAt,
			"reporter": gin.H{"id": repID, "nickname": repNick, "resident_no": repNo},
			"target":   gin.H{"id": tgtID, "nickname": tgtNick, "resident_no": tgtNo},
		})
	}
	c.JSON(http.StatusOK, gin.H{"reports": out})
}

type resolveReportReq struct {
	Action string `json:"action"`
	Note   string `json:"note"`
}

func (s *Server) handleAdminResolveReport(c *gin.Context) {
	ctx := c.Request.Context()
	adminID := adminIDFrom(c)
	reportID := c.Param("id")
	var req resolveReportReq
	if !bindJSON(c, &req) {
		return
	}
	switch req.Action {
	case "none", "warn", "mute", "ban":
	default:
		fail(c, 400, "invalid_param", "处置动作无效")
		return
	}
	if strings.TrimSpace(req.Note) == "" {
		fail(c, 400, "invalid_param", "处理备注必填")
		return
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	var targetID, reason, status, detail string
	err = tx.QueryRow(ctx, `SELECT target_player_id::text, reason, status, detail FROM reports WHERE id = $1 FOR UPDATE`, reportID).Scan(&targetID, &reason, &status, &detail)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(c, 404, "not_found", "举报不存在")
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	if status == "resolved" {
		fail(c, 409, "already_completed", "该举报已处理")
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE reports SET status = 'resolved', action = $1, handled_by = $2, handled_note = $3, handled_at = now() WHERE id = $4`,
		req.Action, adminID, req.Note, reportID); err != nil {
		failErr(c, err)
		return
	}
	sanctionID := ""
	if req.Action != "none" {
		sanctionID, err = s.applySanctionTx(ctx, tx, adminID, targetID, req.Action, "举报："+reason+" "+detail, req.Note, nil)
		if err != nil {
			failErr(c, err)
			return
		}
	}
	s.audit(ctx, tx, adminID, "report.resolve", "report", reportID, gin.H{"status": status}, gin.H{"action": req.Action, "note": req.Note})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	if req.Action == "ban" {
		s.revokeResidentSessions(ctx, targetID)
		s.publishKick(ctx, targetID)
	}
	out := gin.H{"report_id": reportID, "status": "resolved", "action": req.Action}
	if sanctionID != "" {
		out["sanction_id"] = sanctionID
	}
	c.JSON(http.StatusOK, out)
}

// applySanctionTx inserts a sanction and flips the account to banned on a ban.
// The caller revokes sessions and kicks presence after commit.
func (s *Server) applySanctionTx(ctx context.Context, tx pgx.Tx, adminID, residentID, typ, reason, note string, expiresAt *time.Time) (string, error) {
	id := newID()
	if _, err := tx.Exec(ctx, `INSERT INTO sanctions (id, resident_id, type, reason, note, expires_at, created_by)
		VALUES ($1, $2, $3, $4, $5, $6, $7)`, id, residentID, typ, reason, note, expiresAt, nullable(adminID)); err != nil {
		return "", err
	}
	if typ == "ban" {
		if _, err := tx.Exec(ctx, `UPDATE accounts SET status = 'banned' WHERE id = $1`, residentID); err != nil {
			return "", err
		}
	}
	s.track(ctx, tx, "sanction_issued", "", &residentID, map[string]any{"type": typ})
	return id, nil
}

func (s *Server) handleAdminPlayers(c *gin.Context) {
	ctx := c.Request.Context()
	q := strings.TrimSpace(c.Query("q"))
	rows, err := s.db.Query(ctx, `SELECT r.account_id::text, r.resident_no, r.nickname, a.username::text, a.status, r.created_at, w.balance
		FROM residents r JOIN accounts a ON a.id = r.account_id JOIN wallets w ON w.resident_id = r.account_id
		WHERE $1 = '' OR r.resident_no ILIKE '%' || $1 || '%' OR r.nickname ILIKE '%' || $1 || '%' OR a.username::text ILIKE '%' || $1 || '%'
		ORDER BY r.created_at DESC LIMIT 50`, q)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var id, no, nick, username, status string
		var created time.Time
		var bal int
		if rows.Scan(&id, &no, &nick, &username, &status, &created, &bal) == nil {
			out = append(out, gin.H{"id": id, "resident_no": no, "nickname": nick, "username": username, "status": status, "created_at": created, "balance": bal})
		}
	}
	c.JSON(http.StatusOK, gin.H{"players": out})
}

func (s *Server) handleAdminPlayerDetail(c *gin.Context) {
	ctx := c.Request.Context()
	rid := c.Param("resident_id")
	profile, err := s.loadProfile(ctx, s.db, rid)
	if err != nil {
		fail(c, 404, "not_found", "玩家不存在")
		return
	}
	sanctions := []gin.H{}
	rows, err := s.db.Query(ctx, `SELECT id::text, type, reason, note, expires_at, created_at, lifted_at FROM sanctions WHERE resident_id = $1 ORDER BY created_at DESC LIMIT 50`, rid)
	if err == nil {
		for rows.Next() {
			var id, typ, reason, note string
			var created time.Time
			var expires, lifted *time.Time
			if rows.Scan(&id, &typ, &reason, &note, &expires, &created, &lifted) == nil {
				sanctions = append(sanctions, gin.H{"id": id, "type": typ, "reason": reason, "note": note, "expires_at": expires, "created_at": created, "lifted_at": lifted})
			}
		}
		rows.Close()
	}
	revisions := []gin.H{}
	rows, err = s.db.Query(ctx, `SELECT revision, created_at FROM save_revisions WHERE resident_id = $1 ORDER BY revision DESC LIMIT 20`, rid)
	if err == nil {
		for rows.Next() {
			var rev int64
			var created time.Time
			if rows.Scan(&rev, &created) == nil {
				revisions = append(revisions, gin.H{"revision": rev, "created_at": created})
			}
		}
		rows.Close()
	}
	ledger := []gin.H{}
	rows, err = s.db.Query(ctx, `SELECT delta, reason, COALESCE(ref_type, ''), COALESCE(ref_id, ''), balance_after, created_at FROM wallet_ledger WHERE resident_id = $1 ORDER BY id DESC LIMIT 50`, rid)
	if err == nil {
		for rows.Next() {
			var delta, balAfter int
			var reason, refType, refID string
			var created time.Time
			if rows.Scan(&delta, &reason, &refType, &refID, &balAfter, &created) == nil {
				ledger = append(ledger, gin.H{"delta": delta, "reason": reason, "ref_type": refType, "ref_id": refID, "balance_after": balAfter, "created_at": created})
			}
		}
		rows.Close()
	}
	c.JSON(http.StatusOK, gin.H{"profile": profile, "sanctions": sanctions, "revisions": revisions, "ledger": ledger})
}

type sanctionReq struct {
	Type      string `json:"type"`
	Reason    string `json:"reason"`
	Note      string `json:"note"`
	ExpiresAt string `json:"expires_at"`
}

func (s *Server) handleAdminSanction(c *gin.Context) {
	ctx := c.Request.Context()
	adminID := adminIDFrom(c)
	rid := c.Param("resident_id")
	var req sanctionReq
	if !bindJSON(c, &req) {
		return
	}
	switch req.Type {
	case "warn", "mute", "ban":
	default:
		fail(c, 400, "invalid_param", "处置类型无效")
		return
	}
	if strings.TrimSpace(req.Reason) == "" {
		fail(c, 400, "invalid_param", "原因必填")
		return
	}
	var expires *time.Time
	if req.ExpiresAt != "" {
		t, err := time.Parse(time.RFC3339, req.ExpiresAt)
		if err != nil {
			fail(c, 400, "invalid_param", "到期时间格式应为 RFC3339")
			return
		}
		expires = &t
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM residents WHERE account_id = $1)`, rid).Scan(&exists); err != nil || !exists {
		fail(c, 404, "not_found", "玩家不存在")
		return
	}
	id, err := s.applySanctionTx(ctx, tx, adminID, rid, req.Type, req.Reason, req.Note, expires)
	if err != nil {
		failErr(c, err)
		return
	}
	s.audit(ctx, tx, adminID, "player.sanction", "resident", rid, nil, gin.H{"sanction_id": id, "type": req.Type, "reason": req.Reason})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	if req.Type == "ban" {
		s.revokeResidentSessions(ctx, rid)
		s.publishKick(ctx, rid)
	}
	c.JSON(http.StatusCreated, gin.H{"sanction_id": id, "type": req.Type})
}

func (s *Server) handleAdminLiftSanction(c *gin.Context) {
	ctx := c.Request.Context()
	adminID := adminIDFrom(c)
	rid := c.Param("resident_id")
	sid := c.Param("sid")
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	var typ string
	err = tx.QueryRow(ctx, `UPDATE sanctions SET lifted_at = now() WHERE id = $1 AND resident_id = $2 AND lifted_at IS NULL RETURNING type`, sid, rid).Scan(&typ)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(c, 404, "not_found", "处置记录不存在或已解除")
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	if typ == "ban" {
		var activeBans int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM sanctions WHERE resident_id = $1 AND type = 'ban' AND lifted_at IS NULL AND (expires_at IS NULL OR expires_at > now())`, rid).Scan(&activeBans); err != nil {
			failErr(c, err)
			return
		}
		if activeBans == 0 {
			if _, err := tx.Exec(ctx, `UPDATE accounts SET status = 'active' WHERE id = $1`, rid); err != nil {
				failErr(c, err)
				return
			}
		}
	}
	s.audit(ctx, tx, adminID, "player.lift_sanction", "sanction", sid, gin.H{"type": typ}, gin.H{"lifted": true})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"sanction_id": sid, "lifted": true})
}

type rollbackReq struct {
	Revision int64 `json:"revision"`
}

func (s *Server) handleAdminRollback(c *gin.Context) {
	ctx := c.Request.Context()
	adminID := adminIDFrom(c)
	rid := c.Param("resident_id")
	var req rollbackReq
	if !bindJSON(c, &req) {
		return
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	var oldState []byte
	err = tx.QueryRow(ctx, `SELECT state FROM save_revisions WHERE resident_id = $1 AND revision = $2`, rid, req.Revision).Scan(&oldState)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(c, 404, "not_found", "历史版本不存在")
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	var curRev int64
	if err := tx.QueryRow(ctx, `SELECT revision FROM player_saves WHERE resident_id = $1 FOR UPDATE`, rid).Scan(&curRev); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			fail(c, 404, "not_found", "玩家存档不存在")
			return
		}
		failErr(c, err)
		return
	}
	var restored SaveState
	if err := json.Unmarshal(oldState, &restored); err != nil {
		fail(c, 400, "invalid_param", "历史存档损坏，无法回滚")
		return
	}
	newRev := curRev + 1
	if _, err := tx.Exec(ctx, `UPDATE player_saves SET state = $1, revision = $2, updated_at = now() WHERE resident_id = $3`, oldState, newRev, rid); err != nil {
		failErr(c, err)
		return
	}
	// Keep the denormalized active uniform in sync with the restored save so
	// alumni boards and presence reflect the rolled-back school.
	if _, err := tx.Exec(ctx, `UPDATE residents SET uniform_id = $1 WHERE account_id = $2`, restored.Inventory.ActiveUniform, rid); err != nil {
		failErr(c, err)
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO save_revisions (resident_id, revision, state) VALUES ($1, $2, $3)`, rid, newRev, oldState); err != nil {
		failErr(c, err)
		return
	}
	if err := keepRecentSaveRevisions(ctx, tx, rid); err != nil {
		failErr(c, err)
		return
	}
	s.audit(ctx, tx, adminID, "player.rollback", "resident", rid, gin.H{"revision": curRev}, gin.H{"revision": newRev, "restored_from": req.Revision})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"revision": newRev, "restored_from": req.Revision, "state": json.RawMessage(oldState)})
}

func (s *Server) handleAdminFlags(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"flags": s.allFlags(c.Request.Context())})
}

// isKnownFlag reports whether key is one of the supported feature flags.
func isKnownFlag(key string) bool {
	_, ok := defaultFlags()[key]
	return ok
}

func (s *Server) handleAdminSetFlag(c *gin.Context) {
	ctx := c.Request.Context()
	key := c.Param("key")
	var req struct {
		Value *bool `json:"value"`
	}
	if !bindJSON(c, &req) {
		return
	}
	if req.Value == nil {
		fail(c, 400, "invalid_param", "value 必须为布尔值")
		return
	}
	if !isKnownFlag(key) {
		fail(c, 400, "invalid_param", "未知特性开关")
		return
	}
	raw, _ := json.Marshal(*req.Value)
	tag, err := s.db.Exec(ctx, `INSERT INTO feature_flags (key, value, updated_by, updated_at) VALUES ($1, $2, $3, now())
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
		key, raw, nullable(adminIDFrom(c)))
	if err != nil {
		failErr(c, err)
		return
	}
	_ = tag
	s.invalidateFlags()
	s.audit(ctx, s.db, adminIDFrom(c), "flag.set", "flag", key, nil, gin.H{"value": *req.Value})
	c.JSON(http.StatusOK, gin.H{"key": key, "value": *req.Value})
}

func (s *Server) handleAdminAnnouncements(c *gin.Context) {
	rows, err := s.db.Query(c.Request.Context(), `SELECT id::text, title, body, starts_at, ends_at, active, created_at FROM announcements ORDER BY created_at DESC LIMIT 50`)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var id, title, body string
		var starts, ends, created time.Time
		var active bool
		if rows.Scan(&id, &title, &body, &starts, &ends, &active, &created) == nil {
			out = append(out, gin.H{"id": id, "title": title, "body": body, "starts_at": starts, "ends_at": ends, "active": active, "created_at": created})
		}
	}
	c.JSON(http.StatusOK, gin.H{"announcements": out})
}

type announcementReq struct {
	Title    string `json:"title"`
	Body     string `json:"body"`
	StartsAt string `json:"starts_at"`
	EndsAt   string `json:"ends_at"`
}

func (s *Server) handleAdminCreateAnnouncement(c *gin.Context) {
	ctx := c.Request.Context()
	var req announcementReq
	if !bindJSON(c, &req) {
		return
	}
	req.Title = strings.TrimSpace(req.Title)
	req.Body = strings.TrimSpace(req.Body)
	if len([]rune(req.Title)) == 0 || len([]rune(req.Title)) > 30 {
		fail(c, 400, "invalid_param", "标题需为 1 至 30 字")
		return
	}
	if len([]rune(req.Body)) == 0 || len([]rune(req.Body)) > 200 {
		fail(c, 400, "invalid_param", "正文需为 1 至 200 字")
		return
	}
	starts := time.Now()
	if req.StartsAt != "" {
		t, err := time.Parse(time.RFC3339, req.StartsAt)
		if err != nil {
			fail(c, 400, "invalid_param", "开始时间格式不正确")
			return
		}
		starts = t
	}
	ends, err := time.Parse(time.RFC3339, req.EndsAt)
	if err != nil || !ends.After(starts) {
		fail(c, 400, "invalid_param", "结束时间必须晚于开始时间")
		return
	}
	id := newID()
	if _, err := s.db.Exec(ctx, `INSERT INTO announcements (id, title, body, starts_at, ends_at, active, created_by) VALUES ($1, $2, $3, $4, $5, true, $6)`,
		id, req.Title, req.Body, starts, ends, nullable(adminIDFrom(c))); err != nil {
		failErr(c, err)
		return
	}
	s.audit(ctx, s.db, adminIDFrom(c), "announcement.create", "announcement", id, nil, req)
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

func (s *Server) handleAdminUpdateAnnouncement(c *gin.Context) {
	ctx := c.Request.Context()
	id := c.Param("id")
	var req struct {
		Active *bool   `json:"active"`
		Title  *string `json:"title"`
		Body   *string `json:"body"`
		EndsAt *string `json:"ends_at"`
	}
	if !bindJSON(c, &req) {
		return
	}
	var ends *time.Time
	if req.EndsAt != nil {
		t, err := time.Parse(time.RFC3339, *req.EndsAt)
		if err != nil {
			fail(c, 400, "invalid_param", "结束时间格式不正确")
			return
		}
		ends = &t
	}
	if req.Title != nil {
		trimmed := strings.TrimSpace(*req.Title)
		if len([]rune(trimmed)) == 0 || len([]rune(trimmed)) > 30 {
			fail(c, 400, "invalid_param", "标题需为 1 至 30 字")
			return
		}
		req.Title = &trimmed
	}
	if req.Body != nil {
		trimmed := strings.TrimSpace(*req.Body)
		if len([]rune(trimmed)) == 0 || len([]rune(trimmed)) > 200 {
			fail(c, 400, "invalid_param", "正文需为 1 至 200 字")
			return
		}
		req.Body = &trimmed
	}
	if ends != nil {
		var startsAt time.Time
		if err := s.db.QueryRow(ctx, `SELECT starts_at FROM announcements WHERE id = $1`, id).Scan(&startsAt); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				fail(c, 404, "not_found", "公告不存在")
				return
			}
			failErr(c, err)
			return
		}
		if !ends.After(startsAt) {
			fail(c, 400, "invalid_param", "结束时间必须晚于开始时间")
			return
		}
	}
	tag, err := s.db.Exec(ctx, `UPDATE announcements SET
			active = COALESCE($2, active), title = COALESCE($3, title), body = COALESCE($4, body), ends_at = COALESCE($5, ends_at)
		WHERE id = $1`, id, req.Active, req.Title, req.Body, ends)
	if err != nil {
		failErr(c, err)
		return
	}
	if tag.RowsAffected() == 0 {
		fail(c, 404, "not_found", "公告不存在")
		return
	}
	s.audit(ctx, s.db, adminIDFrom(c), "announcement.update", "announcement", id, nil, req)
	c.JSON(http.StatusOK, gin.H{"id": id, "updated": true})
}

func (s *Server) handleAdminErrors(c *gin.Context) {
	rows, err := s.db.Query(c.Request.Context(), `SELECT message, COALESCE(app_build, ''), count(*)::int, max(created_at),
		(array_agg(stack ORDER BY created_at DESC))[1]
		FROM client_errors WHERE created_at > now() - interval '7 days'
		GROUP BY message, app_build ORDER BY count(*) DESC LIMIT 100`)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var msg, build, stack string
		var count int
		var last time.Time
		if rows.Scan(&msg, &build, &count, &last, &stack) == nil {
			out = append(out, gin.H{"message": msg, "app_build": build, "count": count, "last_seen": last, "stack": stack})
		}
	}
	c.JSON(http.StatusOK, gin.H{"errors": out})
}

func (s *Server) handleAdminInvites(c *gin.Context) {
	rows, err := s.db.Query(c.Request.Context(), `SELECT code, max_uses, used_count, active, created_at FROM invite_codes ORDER BY created_at DESC LIMIT 100`)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var code string
		var maxUses, used int
		var active bool
		var created time.Time
		if rows.Scan(&code, &maxUses, &used, &active, &created) == nil {
			out = append(out, gin.H{"code": code, "max_uses": maxUses, "used_count": used, "active": active, "created_at": created})
		}
	}
	c.JSON(http.StatusOK, gin.H{"invites": out})
}

// validInviteCode accepts 4–24 uppercase ASCII letters, digits, underscores or hyphens.
func validInviteCode(code string) bool {
	if len(code) < 4 || len(code) > 24 {
		return false
	}
	for i := 0; i < len(code); i++ {
		b := code[i]
		if !((b >= 'A' && b <= 'Z') || (b >= '0' && b <= '9') || b == '_' || b == '-') {
			return false
		}
	}
	return true
}

func (s *Server) handleAdminCreateInvite(c *gin.Context) {
	ctx := c.Request.Context()
	var req struct {
		Code    string `json:"code"`
		MaxUses int    `json:"max_uses"`
	}
	if err := c.ShouldBindJSON(&req); err != nil && c.Request.ContentLength > 0 {
		fail(c, 400, "invalid_param", "请求参数格式不正确")
		return
	}
	code := strings.ToUpper(strings.TrimSpace(req.Code))
	if code == "" {
		code = "NC" + strings.ToUpper(randomToken(4))
	}
	if !validInviteCode(code) {
		fail(c, 400, "invalid_param", "邀请码需为 4 至 24 位字母、数字、下划线或中划线")
		return
	}
	maxUses := req.MaxUses
	if maxUses == 0 {
		maxUses = 50
	}
	if maxUses < 1 || maxUses > 10000 {
		fail(c, 400, "invalid_param", "可用次数需为 1 至 10000")
		return
	}
	if _, err := s.db.Exec(ctx, `INSERT INTO invite_codes (code, max_uses, created_by) VALUES ($1, $2, $3)`,
		code, maxUses, nullable(adminIDFrom(c))); err != nil {
		if isUniqueViolation(err) {
			fail(c, 409, "invalid_param", "邀请码已存在")
			return
		}
		failErr(c, err)
		return
	}
	s.audit(ctx, s.db, adminIDFrom(c), "invite.create", "invite", code, nil, gin.H{"max_uses": maxUses})
	c.JSON(http.StatusCreated, gin.H{"code": code, "max_uses": maxUses})
}

func (s *Server) handleAdminDeleteInvite(c *gin.Context) {
	ctx := c.Request.Context()
	code := c.Param("code")
	tag, err := s.db.Exec(ctx, `UPDATE invite_codes SET active = false WHERE code = $1`, code)
	if err != nil {
		failErr(c, err)
		return
	}
	if tag.RowsAffected() == 0 {
		fail(c, 404, "not_found", "邀请码不存在")
		return
	}
	s.audit(ctx, s.db, adminIDFrom(c), "invite.revoke", "invite", code, nil, gin.H{"active": false})
	c.Status(http.StatusNoContent)
}

type retentionRow struct {
	D0       string  `json:"d0"`
	Cohort   int     `json:"cohort"`
	Retained int     `json:"retained_d1"`
	Rate     float64 `json:"d1_rate"`
}

type onboardingFunnel struct {
	Registered              int      `json:"registered"`
	FirstQuest              int      `json:"first_quest"`
	FirstPlay               int      `json:"first_play"`
	FirstPurchase           int      `json:"first_purchase"`
	D1Returned              int      `json:"d1_returned"`
	QuestRate               float64  `json:"quest_rate"`
	PlayRate                float64  `json:"play_rate"`
	PurchaseRate            float64  `json:"purchase_rate"`
	D1Rate                  float64  `json:"d1_rate"`
	FirstPurchaseMinutesP50 *float64 `json:"first_purchase_minutes_p50"`
}

func (s *Server) onboardingFunnelMetrics(ctx context.Context, from, rangeEnd time.Time) onboardingFunnel {
	f := onboardingFunnel{}
	_ = s.db.QueryRow(ctx, `WITH cohort AS (
			SELECT resident_id, MIN(server_ts) AS registered_at
			FROM analytics_events
			WHERE name = 'register_complete' AND resident_id IS NOT NULL AND server_ts >= $1 AND server_ts < $2
			GROUP BY resident_id
		), steps AS (
			SELECT c.resident_id,
				EXISTS (SELECT 1 FROM analytics_events e WHERE e.resident_id = c.resident_id AND e.name = 'quest_completed' AND e.server_ts >= c.registered_at) AS first_quest,
				EXISTS (SELECT 1 FROM analytics_events e WHERE e.resident_id = c.resident_id AND e.server_ts >= c.registered_at AND e.name IN ('minigame_end', 'stamp_granted', 'metro_ride_completed', 'cruise_completed', 'fountain_attended', 'event_attended', 'alumni_checkin', 'journal_discovered')) AS first_play,
				EXISTS (SELECT 1 FROM analytics_events e WHERE e.resident_id = c.resident_id AND e.name = 'shop_purchase' AND e.server_ts >= c.registered_at) AS first_purchase,
				EXISTS (SELECT 1 FROM analytics_events e WHERE e.resident_id = c.resident_id AND e.name = 'boot_ready' AND (e.server_ts AT TIME ZONE 'Asia/Shanghai')::date = (c.registered_at AT TIME ZONE 'Asia/Shanghai')::date + 1) AS d1_returned
			FROM cohort c
		)
		SELECT count(*)::int,
			count(*) FILTER (WHERE first_quest)::int,
			count(*) FILTER (WHERE first_play)::int,
			count(*) FILTER (WHERE first_purchase)::int,
			count(*) FILTER (WHERE d1_returned)::int
		FROM steps`, from, rangeEnd).Scan(&f.Registered, &f.FirstQuest, &f.FirstPlay, &f.FirstPurchase, &f.D1Returned)
	if f.Registered > 0 {
		f.QuestRate = float64(f.FirstQuest) / float64(f.Registered)
		f.PlayRate = float64(f.FirstPlay) / float64(f.Registered)
		f.PurchaseRate = float64(f.FirstPurchase) / float64(f.Registered)
		f.D1Rate = float64(f.D1Returned) / float64(f.Registered)
	}
	_ = s.db.QueryRow(ctx, `WITH cohort AS (
			SELECT resident_id, MIN(server_ts) AS registered_at
			FROM analytics_events
			WHERE name = 'register_complete' AND resident_id IS NOT NULL AND server_ts >= $1 AND server_ts < $2
			GROUP BY resident_id
		), first_purchase AS (
			SELECT c.resident_id, c.registered_at, MIN(e.server_ts) AS purchased_at
			FROM cohort c
			JOIN analytics_events e ON e.resident_id = c.resident_id AND e.name = 'shop_purchase' AND e.server_ts >= c.registered_at
			GROUP BY c.resident_id, c.registered_at
		)
		SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (purchased_at - registered_at)) / 60)
		FROM first_purchase`, from, rangeEnd).Scan(&f.FirstPurchaseMinutesP50)
	return f
}

func (s *Server) handleAdminGates(c *gin.Context) {
	ctx := c.Request.Context()
	now := time.Now().In(cst)
	to := now
	from := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, cst).AddDate(0, 0, -13)
	if v := c.Query("from"); v != "" {
		if t, err := time.ParseInLocation("2006-01-02", v, cst); err == nil {
			from = t
		}
	}
	if v := c.Query("to"); v != "" {
		if t, err := time.ParseInLocation("2006-01-02", v, cst); err == nil {
			to = t
		}
	}
	rangeEnd := time.Date(to.Year(), to.Month(), to.Day(), 0, 0, 0, 0, cst).AddDate(0, 0, 1)

	retention := []retentionRow{}
	rows, err := s.db.Query(ctx, `WITH first_boot AS (
			SELECT COALESCE(resident_id::text, anon_id) AS player, (server_ts AT TIME ZONE 'Asia/Shanghai')::date AS d0
			FROM analytics_events WHERE name = 'boot_ready' AND server_ts >= $1 AND server_ts < $2 GROUP BY 1, 2
		), cohort AS (SELECT player, MIN(d0) AS d0 FROM first_boot GROUP BY player),
		activity AS (
			SELECT DISTINCT COALESCE(resident_id::text, anon_id) AS player, (server_ts AT TIME ZONE 'Asia/Shanghai')::date AS d
			FROM analytics_events WHERE name = 'boot_ready'
		)
		SELECT to_char(c.d0, 'YYYY-MM-DD'), count(*)::int, count(a.player)::int
		FROM cohort c LEFT JOIN activity a ON a.player = c.player AND a.d = c.d0 + 1
		GROUP BY c.d0 ORDER BY c.d0`, from, rangeEnd)
	if err == nil {
		for rows.Next() {
			var r retentionRow
			if rows.Scan(&r.D0, &r.Cohort, &r.Retained) == nil {
				if r.Cohort > 0 {
					r.Rate = float64(r.Retained) / float64(r.Cohort)
				}
				retention = append(retention, r)
			}
		}
		rows.Close()
	}
	var loadP50, loadP90 *float64
	_ = s.db.QueryRow(ctx, `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY (props->>'load_ms')::numeric),
			percentile_cont(0.9) WITHIN GROUP (ORDER BY (props->>'load_ms')::numeric)
		FROM analytics_events WHERE name = 'boot_ready' AND props ? 'load_ms' AND server_ts >= $1 AND server_ts < $2`, from, rangeEnd).Scan(&loadP50, &loadP90)
	var registrations int
	_ = s.db.QueryRow(ctx, `SELECT count(DISTINCT resident_id) FROM analytics_events WHERE name = 'register_complete' AND server_ts >= $1 AND server_ts < $2`, from, rangeEnd).Scan(&registrations)
	var bootPlayers, sharers int
	_ = s.db.QueryRow(ctx, `SELECT count(DISTINCT COALESCE(resident_id::text, anon_id)) FROM analytics_events WHERE name = 'boot_ready' AND server_ts >= $1 AND server_ts < $2`, from, rangeEnd).Scan(&bootPlayers)
	_ = s.db.QueryRow(ctx, `SELECT count(DISTINCT COALESCE(resident_id::text, anon_id)) FROM analytics_events WHERE name = 'share_export' AND server_ts >= $1 AND server_ts < $2`, from, rangeEnd).Scan(&sharers)
	shareRate := 0.0
	if bootPlayers > 0 {
		shareRate = float64(sharers) / float64(bootPlayers)
	}
	quests := map[string]int{}
	rows, err = s.db.Query(ctx, `SELECT props->>'quest_id', count(DISTINCT resident_id)::int FROM analytics_events
		WHERE name = 'quest_completed' AND server_ts >= $1 AND server_ts < $2 GROUP BY 1`, from, rangeEnd)
	if err == nil {
		for rows.Next() {
			var q string
			var n int
			if rows.Scan(&q, &n) == nil {
				quests[q] = n
			}
		}
		rows.Close()
	}
	var stamps, minigameRounds, fountain int
	var avgScore *float64
	_ = s.db.QueryRow(ctx, `SELECT count(*) FROM analytics_events WHERE name = 'stamp_granted' AND server_ts >= $1 AND server_ts < $2`, from, rangeEnd).Scan(&stamps)
	_ = s.db.QueryRow(ctx, `SELECT count(*), avg((props->>'score')::numeric) FROM analytics_events WHERE name = 'minigame_end' AND server_ts >= $1 AND server_ts < $2`, from, rangeEnd).Scan(&minigameRounds, &avgScore)
	_ = s.db.QueryRow(ctx, `SELECT count(*) FROM analytics_events WHERE name = 'fountain_attended' AND server_ts >= $1 AND server_ts < $2`, from, rangeEnd).Scan(&fountain)
	c.JSON(http.StatusOK, gin.H{
		"from": from.Format("2006-01-02"), "to": to.Format("2006-01-02"),
		"registrations": registrations, "retention": retention,
		"funnel":      s.onboardingFunnelMetrics(ctx, from, rangeEnd),
		"load_ms_p50": loadP50, "load_ms_p90": loadP90,
		"boot_players": bootPlayers, "sharers": sharers, "share_rate": shareRate,
		"quest_completions": quests, "stamps_granted": stamps,
		"minigame_rounds": minigameRounds, "minigame_avg_score": avgScore,
		"fountain_attended": fountain,
	})
}
