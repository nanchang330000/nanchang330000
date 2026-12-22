package server

import (
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

type metroRideReq struct {
	FromStation string `json:"from_station"`
	ToStation   string `json:"to_station"`
}

func (s *Server) handleMetroRideStart(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	var req metroRideReq
	if !bindJSON(c, &req) {
		return
	}
	seg, ok := s.content.RideableSegment(req.FromStation, req.ToStation)
	if !ok {
		fail(c, 400, "invalid_param", "只支持秋水广场与滕王阁之间的过江段")
		return
	}
	now := time.Now()
	id := newID()
	if _, err := s.db.Exec(ctx, `INSERT INTO metro_rides (id, resident_id, from_station, to_station, status, started_at)
		VALUES ($1, $2, $3, $4, 'started', $5)`, id, rid, seg.From, seg.To, now); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"ride_id":              id,
		"started_at":           now.In(cst).Format(time.RFC3339),
		"min_complete_after_s": 15,
		"duration_s":           seg.DurationS,
		"subtitle":             seg.Subtitle,
		"audio_id":             seg.AudioID,
	})
}

func (s *Server) handleMetroRideComplete(c *gin.Context) {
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
		var status, fromStation, toStation string
		var startedAt time.Time
		err = tx.QueryRow(ctx, `SELECT status, from_station, to_station, started_at FROM metro_rides
			WHERE id = $1 AND resident_id = $2 FOR UPDATE`, rideID, rid).Scan(&status, &fromStation, &toStation, &startedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			return 404, gin.H{"code": "not_found", "message": "乘车记录不存在", "request_id": reqID}
		}
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		station, ok := s.content.Station(toStation)
		if !ok {
			return 500, gin.H{"code": "internal", "message": "站点配置缺失", "request_id": reqID}
		}
		exit := gin.H{"station_id": station.ID, "x": station.Pos.X, "z": station.Pos.Z}
		if status == "completed" {
			bal, _ := s.walletBalanceTx(ctx, tx, rid)
			_ = tx.Commit(ctx)
			return http.StatusOK, gin.H{"completed": true, "duplicate": true, "exit": exit, "reward": 0, "wallet": gin.H{"balance": bal}}
		}
		elapsed := time.Since(startedAt)
		if elapsed < 15*time.Second {
			return http.StatusConflict, gin.H{"code": "ride_too_short", "message": "请完成乘车后再下车", "request_id": reqID}
		}
		if _, err := tx.Exec(ctx, `UPDATE metro_rides SET status = 'completed', completed_at = now() WHERE id = $1`, rideID); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		done, reward, err := s.completeQuestTx(ctx, tx, rid, "q_metro")
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		bal, _ := s.walletBalanceTx(ctx, tx, rid)
		s.track(ctx, tx, "metro_ride_completed", "", &rid, map[string]any{
			"from_station": fromStation, "to_station": station.ID, "duration_ms": elapsed.Milliseconds(),
		})
		if err := tx.Commit(ctx); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		out := gin.H{"completed": true, "exit": exit, "reward": reward, "wallet": gin.H{"balance": bal}}
		if done {
			out["quest_completed"] = "q_metro"
		}
		return http.StatusOK, out
	})
}
