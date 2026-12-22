package server

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

type alumniCheckinReq struct {
	UniformID string `json:"uniform_id"`
}

// handleAlumniCheckin records a one-time "母校打卡" for a school uniform and
// grants the configured coin reward. Repeated check-ins are idempotent.
func (s *Server) handleAlumniCheckin(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	var req alumniCheckinReq
	if !bindJSON(c, &req) {
		return
	}
	uniform, ok := s.content.Uniform(req.UniformID)
	if !ok {
		fail(c, 400, "invalid_param", "校服不存在")
		return
	}
	var currentUniform *string
	if err := s.db.QueryRow(ctx, `SELECT uniform_id FROM residents WHERE account_id = $1`, rid).Scan(&currentUniform); err != nil {
		failErr(c, err)
		return
	}
	if currentUniform == nil || *currentUniform != uniform.ID {
		fail(c, 400, "invalid_param", "请先换上对应校服后再打卡")
		return
	}
	rewardCfg := s.content.Economy.AlumniCheckinReward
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
		tag, err := tx.Exec(ctx, `INSERT INTO alumni_checkins (resident_id, uniform_id) VALUES ($1, $2)
			ON CONFLICT (resident_id, uniform_id) DO NOTHING`, rid, uniform.ID)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		granted := tag.RowsAffected() > 0
		reward := 0
		if granted && rewardCfg > 0 {
			if _, err := s.grantCoinsTx(ctx, tx, rid, rewardCfg, "alumni_checkin", "uniform", uniform.ID); err != nil {
				return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
			}
			reward = rewardCfg
		}
		bal, _ := s.walletBalanceTx(ctx, tx, rid)
		if granted {
			s.track(ctx, tx, "alumni_checkin", "", &rid, map[string]any{
				"uniform_id": uniform.ID, "school_name": uniform.SchoolName, "reward": reward,
			})
		}
		if err := tx.Commit(ctx); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		return http.StatusOK, gin.H{
			"checked_in": true, "duplicate": !granted, "uniform_id": uniform.ID,
			"school_name": uniform.SchoolName, "reward": reward, "wallet": gin.H{"balance": bal},
		}
	})
}
