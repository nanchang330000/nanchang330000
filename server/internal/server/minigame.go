package server

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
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

func (s *Server) handleMinigameSession(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	var req struct {
		GameID string `json:"game_id"`
	}
	if !bindJSON(c, &req) {
		return
	}
	game, ok := s.content.Minigames[req.GameID]
	if !ok || req.GameID != "mg_breakfast" {
		fail(c, 400, "invalid_param", "玩法不存在")
		return
	}
	var b [8]byte
	_, _ = rand.Read(b[:])
	seed := int64(binary.BigEndian.Uint64(b[:]) & 0x7fffffffffffffff)
	now := time.Now()
	exp := now.Add(90 * time.Second)
	id := newID()
	if _, err := s.db.Exec(ctx, `INSERT INTO minigame_sessions (id, resident_id, game_id, seed, status, started_at, expires_at)
		VALUES ($1, $2, $3, $4, 'issued', $5, $6)`, id, rid, req.GameID, seed, now, exp); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"session_id":    id,
		"seed":          seed,
		"expires_at":    exp.In(cst).Format(time.RFC3339),
		"rules_version": s.content.ContentVersion,
		"duration_s":    game.DurationS,
	})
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
	game, ok := s.content.Minigames["mg_breakfast"]
	if !ok {
		failErr(c, errors.New("missing minigame config"))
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
	err = tx.QueryRow(ctx, `SELECT game_id, status, expires_at FROM minigame_sessions
		WHERE id = $1 AND resident_id = $2 FOR UPDATE`, sessionID, rid).Scan(&gameID, &status, &expiresAt)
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

	bandReward, err := rewardForScore(game.RewardBands, req.Score)
	if err != nil {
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
	if done, qReward, err := s.completeQuestTx(ctx, tx, rid, "q_breakfast"); err == nil && done {
		questCompleted = "q_breakfast"
		totalReward += qReward
	}
	balance, err := s.walletBalanceTx(ctx, tx, rid)
	if err != nil {
		failErr(c, err)
		return
	}
	grade := gradeForScore(req.Score)
	s.track(ctx, tx, "minigame_end", "", &rid, map[string]any{
		"game_id": gameID, "score": req.Score, "grade": grade, "reward": reward, "round_index_today": roundIndex,
	})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	out := gin.H{
		"accepted": true, "score": req.Score, "grade": grade, "reward": totalReward,
		"best_score": bestScore, "rewarded_rounds_today": roundIndex,
		"wallet": gin.H{"balance": balance},
	}
	if questCompleted != "" {
		out["quest_completed"] = questCompleted
	}
	c.JSON(http.StatusOK, out)
}

func dayStartCST(t time.Time) time.Time {
	lt := t.In(cst)
	return time.Date(lt.Year(), lt.Month(), lt.Day(), 0, 0, 0, 0, cst)
}

var _ = context.Background
