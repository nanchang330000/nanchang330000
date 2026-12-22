package server

import (
	"context"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

type journalDiscoverReq struct {
	SpotID string `json:"spot_id"`
}

// titleRank orders resident titles so journal milestones never downgrade a
// higher title. Unknown titles sit at the common rank 1.
func titleRank(id string) int {
	switch id {
	case "title_new_resident":
		return 0
	case "title_city_atlas":
		return 2
	default:
		return 1
	}
}

// promoteJournalTitleTx promotes the resident to the best journal milestone
// title reached by their current discovery count.
func (s *Server) promoteJournalTitleTx(ctx context.Context, tx pgx.Tx, rid string) (string, bool, error) {
	var count int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM journal_discoveries WHERE resident_id = $1`, rid).Scan(&count); err != nil {
		return "", false, err
	}
	var current string
	if err := tx.QueryRow(ctx, `SELECT title_id FROM residents WHERE account_id = $1`, rid).Scan(&current); err != nil {
		return "", false, err
	}
	candidate := s.content.JournalTitleFor(count)
	if candidate == "" || titleRank(candidate) <= titleRank(current) {
		return current, false, nil
	}
	if _, err := tx.Exec(ctx, `UPDATE residents SET title_id = $1 WHERE account_id = $2`, candidate, rid); err != nil {
		return "", false, err
	}
	return candidate, true, nil
}

// handleJournalDiscover records a one-time 洪城手记 discovery for a catalog
// spot and grants the configured coin reward. Repeated discoveries are
// idempotent and pay nothing further.
func (s *Server) handleJournalDiscover(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	var req journalDiscoverReq
	if !bindJSON(c, &req) {
		return
	}
	if !s.content.JournalSpot(req.SpotID) {
		fail(c, 400, "invalid_param", "手记地点不存在")
		return
	}
	rewardCfg := s.content.Journal.Reward
	if rewardCfg < 0 {
		rewardCfg = 0
	}
	s.idempotent(c, func() (int, any) {
		reqID := c.GetString("request_id")
		tx, err := s.db.Begin(ctx)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		defer tx.Rollback(ctx)
		tag, err := tx.Exec(ctx, `INSERT INTO journal_discoveries (resident_id, spot_id) VALUES ($1, $2)
			ON CONFLICT (resident_id, spot_id) DO NOTHING`, rid, req.SpotID)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		granted := tag.RowsAffected() > 0
		reward := 0
		if granted && rewardCfg > 0 {
			if _, err := s.grantCoinsTx(ctx, tx, rid, rewardCfg, "journal_discovery", "spot", req.SpotID); err != nil {
				return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
			}
			reward = rewardCfg
		}
		if granted {
			s.track(ctx, tx, "journal_discovered", "", &rid, map[string]any{
				"spot_id": req.SpotID, "reward": reward,
			})
		}
		titleID, titleChanged, err := s.promoteJournalTitleTx(ctx, tx, rid)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		if titleChanged {
			s.track(ctx, tx, "title_changed", "", &rid, map[string]any{"title_id": titleID})
		}
		bal, _ := s.walletBalanceTx(ctx, tx, rid)
		if err := tx.Commit(ctx); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		return http.StatusOK, gin.H{
			"discovered": true, "duplicate": !granted, "spot_id": req.SpotID,
			"reward": reward, "wallet": gin.H{"balance": bal},
			"title_id": titleID, "title_changed": titleChanged,
		}
	})
}
