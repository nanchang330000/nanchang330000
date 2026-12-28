package server

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"

	"online-nanchang/server/internal/content"
)

func gradeForScore(score int) string {
	switch {
	case score >= 90:
		return "S"
	case score >= 75:
		return "A"
	case score >= 60:
		return "B"
	default:
		return "C"
	}
}

// rewardForScore returns the coin band for score against bands sorted by
// descending MinScore. Bands are [minScore, coins].
func rewardForScore(bands [][2]int, score int) (int, error) {
	if score < 0 || score > 100 {
		return 0, errors.New("score out of range")
	}
	for _, band := range bands {
		if score >= band[0] {
			return band[1], nil
		}
	}
	return 0, errors.New("no matching reward band")
}

// hotspotActive reports whether now falls inside the configured CST window.
// Windows that cross midnight (start after end) are supported.
func hotspotActive(h *content.HotspotConfig, now time.Time) bool {
	if h == nil || h.Multiplier <= 1 {
		return false
	}
	start, ok1 := content.ParseClockMinutes(h.Start)
	end, ok2 := content.ParseClockMinutes(h.End)
	if !ok1 || !ok2 || start == end {
		return false
	}
	lt := now.In(cst)
	cur := lt.Hour()*60 + lt.Minute()
	if start < end {
		return cur >= start && cur < end
	}
	return cur >= start || cur < end
}

// applyHotspot multiplies a positive reward during a hotspot window. The
// floor keeps coin amounts integral.
func applyHotspot(reward int, h *content.HotspotConfig, now time.Time) (int, bool) {
	if reward <= 0 || !hotspotActive(h, now) {
		return reward, false
	}
	return int(math.Floor(float64(reward)*h.Multiplier + 1e-9)), true
}

func hotspotMultiplier(h *content.HotspotConfig) float64 {
	if h == nil || h.Multiplier < 1 {
		return 1
	}
	return h.Multiplier
}

func (s *Server) handleMinigameSession(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	if !s.allow(ctx, "minigame_session:"+rid, 30, time.Minute) {
		fail(c, 429, "rate_limited", "开局太频繁，请稍后再试")
		return
	}
	var req struct {
		GameID string `json:"game_id"`
		SpotID string `json:"spot_id"`
		SlotID string `json:"slot_id"`
	}
	if !bindJSON(c, &req) {
		return
	}
	game, ok := s.content.Minigames[req.GameID]
	if !ok || game.DurationS <= 0 {
		fail(c, 400, "invalid_param", "玩法不存在")
		return
	}
	now := time.Now()
	var sessionCtx *fishingSessionContext
	if req.GameID == "mg_fishing" && (req.SpotID != "" || req.SlotID != "") {
		if req.SpotID == "" || req.SlotID == "" {
			fail(c, 400, "invalid_param", "钓点与钓位需成对选择")
			return
		}
		_, slot, ok := s.content.FishingSpotSlot(req.SpotID, req.SlotID)
		if !ok {
			fail(c, 400, "invalid_param", "钓位不存在")
			return
		}
		day := now.In(cst).Format("2006-01-02")
		sessionCtx = &fishingSessionContext{
			SpotID: req.SpotID, SlotID: req.SlotID, Day: day,
			DailyFish: content.DailyFishingFish(slot.Fish, day, req.SpotID, req.SlotID),
		}
	}
	var ctxRaw any
	if sessionCtx != nil {
		raw, _ := json.Marshal(sessionCtx)
		ctxRaw = raw
	}
	var b [8]byte
	_, _ = rand.Read(b[:])
	seed := int64(binary.BigEndian.Uint64(b[:]) & 0x7fffffffffffffff)
	exp := now.Add(90 * time.Second)
	id := newID()
	if _, err := s.db.Exec(ctx, `INSERT INTO minigame_sessions (id, resident_id, game_id, seed, status, started_at, expires_at, context)
		VALUES ($1, $2, $3, $4, 'issued', $5, $6, $7)`, id, rid, req.GameID, seed, now, exp, ctxRaw); err != nil {
		failErr(c, err)
		return
	}
	out := gin.H{
		"session_id":         id,
		"game_id":            req.GameID,
		"seed":               seed,
		"expires_at":         exp.In(cst).Format(time.RFC3339),
		"rules_version":      s.content.ContentVersion,
		"duration_s":         game.DurationS,
		"hotspot_active":     hotspotActive(game.Hotspot, now),
		"hotspot_multiplier": hotspotMultiplier(game.Hotspot),
	}
	if req.GameID == "mg_fishing" {
		day := now.In(cst).Format("2006-01-02")
		spotID, slotID := "", ""
		daily := []string{}
		if sessionCtx != nil {
			day = sessionCtx.Day
			spotID = sessionCtx.SpotID
			slotID = sessionCtx.SlotID
			daily = sessionCtx.DailyFish
		}
		out["day"] = day
		out["spot_id"] = spotID
		out["slot_id"] = slotID
		out["daily_fish"] = daily
	}
	c.JSON(http.StatusOK, out)
}

type minigameSubmitReq struct {
	Score int               `json:"score"`
	Steps []json.RawMessage `json:"steps"`
}

func (s *Server) handleMinigameSubmit(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	sessionID := c.Param("id")
	var req minigameSubmitReq
	if !bindJSON(c, &req) {
		return
	}
	if req.Score < 0 || req.Score > 100 {
		fail(c, 400, "invalid_param", "分数超出范围")
		return
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)

	var gameID, status string
	var expiresAt time.Time
	var ctxRaw []byte
	err = tx.QueryRow(ctx, `SELECT game_id, status, expires_at, context FROM minigame_sessions
		WHERE id = $1 AND resident_id = $2 FOR UPDATE`, sessionID, rid).Scan(&gameID, &status, &expiresAt, &ctxRaw)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(c, 404, "not_found", "对局不存在")
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	if status == "submitted" {
		fail(c, 409, "already_completed", "这一局已经结算过了")
		return
	}
	now := time.Now()
	if status == "expired" || now.After(expiresAt) {
		_, _ = tx.Exec(ctx, `UPDATE minigame_sessions SET status = 'expired' WHERE id = $1`, sessionID)
		_ = tx.Commit(ctx)
		fail(c, 409, "session_expired", "对局已超时，请重新开始")
		return
	}

	game, ok := s.content.Minigames[gameID]
	if !ok || game.DurationS <= 0 {
		failErr(c, errors.New("missing minigame config"))
		return
	}
	bandReward, err := rewardForScore(game.RewardBands, req.Score)
	if err != nil {
		failErr(c, err)
		return
	}
	var roundCatches []fishingRoundCatch
	if gameID == "mg_fishing" {
		var fishCtx fishingSessionContext
		if len(ctxRaw) > 0 {
			_ = json.Unmarshal(ctxRaw, &fishCtx)
		}
		roundCatches, err = parseFishingSteps(req.Steps, game, fishCtx)
		if err != nil {
			fail(c, 400, "invalid_param", err.Error())
			return
		}
	}
	// Serialize submissions per resident before counting today's rewarded rounds.
	// Without this lock, concurrent submits of different sessions can both read
	// the same roundsToday and exceed DailyRewardedRounds.
	var lockedBalance int
	if err := tx.QueryRow(ctx, `SELECT balance FROM wallets WHERE resident_id = $1 FOR UPDATE`, rid).Scan(&lockedBalance); err != nil {
		failErr(c, err)
		return
	}
	dayStart := dayStartCST(now)
	var roundsToday int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM minigame_sessions WHERE resident_id = $1 AND game_id = $2
		AND status = 'submitted' AND submitted_at >= $3`, rid, gameID, dayStart).Scan(&roundsToday); err != nil {
		failErr(c, err)
		return
	}
	roundIndex := roundsToday + 1
	reward := bandReward
	if roundIndex > game.DailyRewardedRounds {
		reward = 0
	}
	reward, hotspotApplied := applyHotspot(reward, game.Hotspot, now)
	metrics, _ := json.Marshal(gin.H{"steps": req.Steps, "round_index_today": roundIndex})
	if _, err := tx.Exec(ctx, `UPDATE minigame_sessions SET status = 'submitted', score = $1, metrics = $2, submitted_at = $3 WHERE id = $4`,
		req.Score, metrics, now, sessionID); err != nil {
		failErr(c, err)
		return
	}
	var bestScore int
	if err := tx.QueryRow(ctx, `INSERT INTO minigame_bests (resident_id, game_id, best_score, updated_at)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (resident_id, game_id) DO UPDATE SET best_score = GREATEST(minigame_bests.best_score, EXCLUDED.best_score), updated_at = EXCLUDED.updated_at
		RETURNING best_score`, rid, gameID, req.Score, now).Scan(&bestScore); err != nil {
		failErr(c, err)
		return
	}
	totalReward := reward
	if reward > 0 {
		if _, err := s.grantCoinsTx(ctx, tx, rid, reward, "minigame_reward", "minigame_session", sessionID); err != nil {
			failErr(c, err)
			return
		}
	}
	questCompleted := ""
	if gameID == "mg_breakfast" {
		if done, qReward, err := s.completeQuestTx(ctx, tx, rid, "q_breakfast"); err == nil && done {
			questCompleted = "q_breakfast"
			totalReward += qReward
		}
	}
	var catchesOut []fishingCatchResult
	var collectionOut gin.H
	if gameID == "mg_fishing" {
		if done, qReward, err := s.completeQuestTx(ctx, tx, rid, "q_fishing"); err == nil && done {
			questCompleted = "q_fishing"
			totalReward += qReward
		}
		catchesOut, err = s.recordFishingCatchesTx(ctx, tx, rid, roundCatches, now)
		if err != nil {
			failErr(c, err)
			return
		}
		caughtCount, err := s.fishingCaughtCountTx(ctx, tx, rid)
		if err != nil {
			failErr(c, err)
			return
		}
		collectionOut = gin.H{"caught_count": caughtCount, "total": len(game.Fish)}
	}
	if gameID == "mg_riddle" {
		if done, qReward, err := s.completeQuestTx(ctx, tx, rid, "q_riddle"); err == nil && done {
			questCompleted = "q_riddle"
			totalReward += qReward
		}
	}
	balance, err := s.walletBalanceTx(ctx, tx, rid)
	if err != nil {
		failErr(c, err)
		return
	}
	grade := gradeForScore(req.Score)
	s.track(ctx, tx, "minigame_end", "", &rid, map[string]any{
		"game_id": gameID, "score": req.Score, "grade": grade, "reward": reward, "base_reward": bandReward,
		"hotspot_applied": hotspotApplied, "round_index_today": roundIndex,
	})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	out := gin.H{
		"accepted": true, "game_id": gameID, "score": req.Score, "grade": grade, "reward": totalReward,
		"base_reward": bandReward, "hotspot_applied": hotspotApplied, "hotspot_multiplier": hotspotMultiplier(game.Hotspot),
		"best_score": bestScore, "rewarded_rounds_today": roundIndex,
		"wallet": gin.H{"balance": balance},
	}
	if questCompleted != "" {
		out["quest_completed"] = questCompleted
	}
	if gameID == "mg_fishing" {
		if catchesOut == nil {
			catchesOut = []fishingCatchResult{}
		}
		out["catches"] = catchesOut
		out["collection"] = collectionOut
	}
	c.JSON(http.StatusOK, out)
}

func dayStartCST(t time.Time) time.Time {
	lt := t.In(cst)
	return time.Date(lt.Year(), lt.Month(), lt.Day(), 0, 0, 0, 0, cst)
}

var _ = context.Background
