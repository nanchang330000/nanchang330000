package server

import (
	"errors"
	"fmt"
	"math"
	"net/http"

	"github.com/gin-gonic/gin"
)

type teleportReq struct {
	PoiID string  `json:"poi_id"`
	X     float64 `json:"x"`
	Z     float64 `json:"z"`
}

func (s *Server) handleTeleport(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	var req teleportReq
	if !bindJSON(c, &req) {
		return
	}
	if req.PoiID == "" || len(req.PoiID) > 128 ||
		math.IsNaN(req.X) || math.IsNaN(req.Z) || math.IsInf(req.X, 0) || math.IsInf(req.Z, 0) ||
		req.X < 0 || req.X > 20000 || req.Z < 0 || req.Z > 20000 ||
		!s.content.TeleportPoiValid(req.PoiID, req.X, req.Z) {
		fail(c, 400, "invalid_param", "传送目标无效")
		return
	}
	cost := s.content.Economy.TeleportCost
	if cost <= 0 {
		cost = 10
	}
	s.idempotent(c, func() (int, any) {
		reqID := c.GetString("request_id")
		tx, err := s.db.Begin(ctx)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		defer tx.Rollback(ctx)
		// Unique refID per ride keeps the ledger key from collapsing repeat visits to the same POI;
		// request-level replay protection lives in s.idempotent (Idempotency-Key header).
		bal, err := s.grantCoinsTx(ctx, tx, rid, -cost, "teleport", req.PoiID, newID())
		if errors.Is(err, errInsufficientFunds) {
			return 409, gin.H{"code": "insufficient_funds", "message": fmt.Sprintf("洪城币不足，每次传送需要 %d 洪城币", cost)}
		}
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		if err := tx.Commit(ctx); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		return http.StatusOK, gin.H{"cost": cost, "wallet": gin.H{"balance": bal}}
	})
}
