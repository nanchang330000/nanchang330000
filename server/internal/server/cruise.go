package server

import (
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

type cruiseStartReq struct {
	FromDock string `json:"from_dock"`
	ToDock   string `json:"to_dock"`
}

func (s *Server) handleCruiseStart(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	var req cruiseStartReq
	if !bindJSON(c, &req) {
		return
	}
	cruise, seg, _, _, ok := s.content.CruiseByDocks(req.FromDock, req.ToDock)
	if !ok {
		fail(c, 400, "invalid_param", "该码头之间暂无游船航线")
		return
	}
	now := time.Now()
	id := newID()
	if _, err := s.db.Exec(ctx, `INSERT INTO cruise_rides (id, resident_id, from_dock, to_dock, status, started_at)
		VALUES ($1, $2, $3, $4, 'started', $5)`, id, rid, seg.From, seg.To, now); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"ride_id":              id,
		"cruise_id":            cruise.ID,
		"from_dock":            seg.From,
		"to_dock":              seg.To,
		"started_at":           now.In(cst).Format(time.RFC3339),
		"min_complete_after_s": cruise.MinCompleteAfterS,
		"duration_s":           seg.DurationS,
		"subtitle":             seg.Subtitle,
		"audio_id":             seg.AudioID,
	})
}

func (s *Server) handleCruiseComplete(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	rideID := c.Param("id")
	s.idempotent(c, func() (int, any) {
		reqID := c.GetString("request_id")
		tx, err := s.db.Begin(ctx)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		defer tx.Rollback(ctx)
		var fromDock, toDock, status string
		var startedAt time.Time
		err = tx.QueryRow(ctx, `SELECT from_dock, to_dock, status, started_at FROM cruise_rides
			WHERE id = $1 AND resident_id = $2 FOR UPDATE`, rideID, rid).Scan(&fromDock, &toDock, &status, &startedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			return 404, gin.H{"code": "not_found", "message": "乘船记录不存在", "request_id": reqID}
		}
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		cruise, _, _, toDockDef, ok := s.content.CruiseByDocks(fromDock, toDock)
		if !ok {
			return 500, gin.H{"code": "internal", "message": "航线配置缺失", "request_id": reqID}
		}
		exit := gin.H{"dock_id": toDockDef.ID, "name": toDockDef.Name, "x": toDockDef.Pos.X, "z": toDockDef.Pos.Z}
		if status == "completed" {
			bal, _ := s.walletBalanceTx(ctx, tx, rid)
			_ = tx.Commit(ctx)
			return http.StatusOK, gin.H{"completed": true, "duplicate": true, "exit": exit, "reward": 0, "daily_first": false, "wallet": gin.H{"balance": bal}}
		}
		elapsed := time.Since(startedAt)
		if elapsed < time.Duration(cruise.MinCompleteAfterS)*time.Second {
			return http.StatusConflict, gin.H{"code": "ride_too_short", "message": "游船还没靠岸，请稍候", "request_id": reqID}
		}
		now := time.Now()
		if _, err := tx.Exec(ctx, `UPDATE cruise_rides SET status = 'completed', completed_at = $1 WHERE id = $2`, now, rideID); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		// Serialize completion per resident before checking the daily first-ride
		// bonus so concurrent completions cannot both claim it.
		var lockedBalance int
		if err := tx.QueryRow(ctx, `SELECT balance FROM wallets WHERE resident_id = $1 FOR UPDATE`, rid).Scan(&lockedBalance); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		var earlier int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM cruise_rides WHERE resident_id = $1 AND status = 'completed'
			AND completed_at >= $2 AND id <> $3`, rid, dayStartCST(now), rideID).Scan(&earlier); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		dailyFirst := earlier == 0
		reward := 0
		if dailyFirst && cruise.DailyReward > 0 {
			if _, err := s.grantCoinsTx(ctx, tx, rid, cruise.DailyReward, "cruise_attendance", "cruise_ride", rideID); err != nil {
				return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
			}
			reward = cruise.DailyReward
		}
		bal, _ := s.walletBalanceTx(ctx, tx, rid)
		s.track(ctx, tx, "cruise_completed", "", &rid, map[string]any{
			"cruise_id": cruise.ID, "from_dock": fromDock, "to_dock": toDock, "duration_ms": elapsed.Milliseconds(),
			"reward": reward, "daily_first": dailyFirst,
		})
		if err := tx.Commit(ctx); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		return http.StatusOK, gin.H{
			"completed": true, "exit": exit, "reward": reward, "daily_first": dailyFirst,
			"wallet": gin.H{"balance": bal},
		}
	})
}
