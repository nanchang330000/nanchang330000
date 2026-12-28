package server

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

func (s *Server) handleHealthz(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}

func (s *Server) handleMeta(c *gin.Context) {
	ctx := c.Request.Context()
	announcements := []gin.H{}
	rows, err := s.db.Query(ctx, `SELECT id::text, title, body, starts_at, ends_at FROM announcements
		WHERE active = true AND starts_at <= now() AND ends_at >= now() ORDER BY created_at DESC LIMIT 5`)
	if err != nil {
		s.logf("meta: announcements query failed", "err", err)
	} else {
		for rows.Next() {
			var id, title, body string
			var starts, ends time.Time
			if rows.Scan(&id, &title, &body, &starts, &ends) == nil {
				announcements = append(announcements, gin.H{
					"id": id, "title": title, "body": body,
					"starts_at": starts.In(cst).Format(time.RFC3339), "ends_at": ends.In(cst).Format(time.RFC3339),
				})
			}
		}
		if err := rows.Err(); err != nil {
			s.logf("meta: announcements read failed", "err", err)
		}
		rows.Close()
	}
	c.JSON(http.StatusOK, gin.H{
		"server_time":        time.Now().In(cst).Format(time.RFC3339),
		"app_build":          s.cfg.AppBuild,
		"world_version":      s.worldVersion,
		"content_version":    s.content.ContentVersion,
		"assets_base_url":    "/world/",
		"flags":              s.allFlags(ctx),
		"maintenance":        s.flagBool(ctx, "maintenance_mode"),
		"announcements":      announcements,
		"economy_multiplier": s.currentEconomyMultiplier(c),
	})
}

func (s *Server) handleGuest(c *gin.Context) {
	exp := time.Now().Add(30 * 24 * time.Hour)
	token := s.signGuestToken(newID(), exp)
	c.JSON(http.StatusCreated, gin.H{
		"guest_token": token,
		"expires_at":  exp.In(cst).Format(time.RFC3339),
	})
}

type clientErrorReq struct {
	Message      string `json:"message"`
	Stack        string `json:"stack"`
	AppBuild     string `json:"app_build"`
	WorldVersion string `json:"world_version"`
	RequestID    string `json:"request_id"`
	Actor        string `json:"actor"`
	Fatal        bool   `json:"fatal"`
}

func truncate(s string, n int) string {
	if n <= 0 {
		return ""
	}
	rs := []rune(s)
	if len(rs) <= n {
		return s
	}
	return string(rs[:n])
}

func (s *Server) handleClientError(c *gin.Context) {
	if !s.allow(c.Request.Context(), "clienterr:"+c.ClientIP(), 30, time.Minute) {
		c.Status(http.StatusNoContent)
		return
	}
	var req clientErrorReq
	if err := c.ShouldBindJSON(&req); err != nil || req.Message == "" {
		fail(c, 400, "invalid_param", "请求参数格式不正确")
		return
	}
	actor := truncate(req.Actor, 64)
	if rid := residentID(c); rid != "" {
		actor = rid
	}
	_, err := s.db.Exec(c.Request.Context(), `INSERT INTO client_errors (actor, app_build, world_version, message, stack, request_id)
		VALUES ($1, $2, $3, $4, $5, $6)`,
		nullable(actor), truncate(req.AppBuild, 64), truncate(req.WorldVersion, 64),
		truncate(req.Message, 500), truncate(req.Stack, 4000), truncate(req.RequestID, 64))
	if err != nil {
		failErr(c, err)
		return
	}
	// record the client error event for the crash-rate metric
	rid := residentID(c)
	var ridPtr *string
	if rid != "" {
		ridPtr = &rid
	}
	b, _ := json.Marshal(map[string]any{"fatal": req.Fatal, "message": truncate(req.Message, 120)})
	_, _ = s.db.Exec(c.Request.Context(), `INSERT INTO analytics_events (event_id, name, anon_id, resident_id, source, props, client_ts)
		VALUES ($1, 'error_client', $2, $3, 'client', $4, now()) ON CONFLICT (event_id) DO NOTHING`,
		newID(), nullable(truncate(req.Actor, 64)), ridPtr, b)
	c.Status(http.StatusNoContent)
}
