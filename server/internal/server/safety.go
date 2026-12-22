package server

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

// sensitiveWords is the built-in MVP blocklist. A third-party content safety
// API can be layered on later behind the content_safety_api flag.
var sensitiveWords = []string{
	"傻逼", "妈的", "操你", "他妈的", "狗日的", "法轮功", "六四事件", " fuck ", "shit", "bitch", "nigger",
}

func hasSensitive(s string) bool {
	lower := strings.ToLower(s)
	for _, w := range sensitiveWords {
		if strings.Contains(lower, strings.TrimSpace(w)) {
			return true
		}
	}
	return false
}

func filterSensitive(s string) string {
	out := s
	for _, w := range sensitiveWords {
		w = strings.TrimSpace(w)
		idx := strings.Index(strings.ToLower(out), w)
		for idx >= 0 {
			out = out[:idx] + "***" + out[idx+len(w):]
			idx = strings.Index(strings.ToLower(out), w)
		}
	}
	return out
}

type reportReq struct {
	TargetPlayerID string `json:"target_player_id"`
	Reason         string `json:"reason"`
	Detail         string `json:"detail"`
}

func (s *Server) handleReport(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	var req reportReq
	if !bindJSON(c, &req) {
		return
	}
	switch req.Reason {
	case "nickname", "behavior", "other":
	default:
		fail(c, 400, "invalid_param", "举报原因无效")
		return
	}
	if req.TargetPlayerID == "" || req.TargetPlayerID == rid {
		fail(c, 400, "invalid_param", "举报对象无效")
		return
	}
	detail := s.filterSensitive(strings.TrimSpace(req.Detail))
	if len([]rune(detail)) > 200 {
		fail(c, 400, "invalid_param", "补充说明最多 200 字")
		return
	}
	var targetExists bool
	if err := s.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM residents WHERE account_id = $1)`, req.TargetPlayerID).Scan(&targetExists); err != nil || !targetExists {
		fail(c, 404, "not_found", "被举报玩家不存在")
		return
	}
	if !s.allow(ctx, "report:"+rid+":"+req.TargetPlayerID, 3, 24*time.Hour) {
		fail(c, 429, "rate_limited", "24 小时内对同一玩家最多举报 3 次")
		return
	}
	var existingID string
	var existingStatus string
	err := s.db.QueryRow(ctx, `SELECT id::text, status FROM reports WHERE reporter_id = $1 AND target_player_id = $2 AND status IN ('open','reviewing')`, rid, req.TargetPlayerID).Scan(&existingID, &existingStatus)
	if err == nil {
		c.JSON(http.StatusOK, gin.H{"report_id": existingID, "status": existingStatus, "duplicate": true})
		return
	}
	if err != nil && err != pgx.ErrNoRows {
		failErr(c, err)
		return
	}
	id := newID()
	if _, err := s.db.Exec(ctx, `INSERT INTO reports (id, reporter_id, target_player_id, reason, detail, status)
		VALUES ($1, $2, $3, $4, $5, 'open')`, id, rid, req.TargetPlayerID, req.Reason, detail); err != nil {
		failErr(c, err)
		return
	}
	s.track(ctx, s.db, "report_submitted", "", &rid, map[string]any{"reason": req.Reason})
	c.JSON(http.StatusCreated, gin.H{"report_id": id, "status": "open"})
}
