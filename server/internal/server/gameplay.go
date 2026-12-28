package server

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

func (s *Server) handleQuestComplete(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	questID := c.Param("quest_id")
	if questID != "q_downstairs" {
		fail(c, 409, "quest_not_client_completable", "该任务只能由服务端自动完成")
		return
	}
	s.idempotent(c, func() (int, any) {
		tx, err := s.db.Begin(ctx)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": c.GetString("request_id")}
		}
		defer tx.Rollback(ctx)
		completed, reward, err := s.completeQuestTx(ctx, tx, rid, questID)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": c.GetString("request_id")}
		}
		balance, _ := s.walletBalanceTx(ctx, tx, rid)
		if err := tx.Commit(ctx); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": c.GetString("request_id")}
		}
		return http.StatusOK, gin.H{
			"quest_id": questID, "completed": completed, "reward": reward,
			"wallet": gin.H{"balance": balance},
		}
	})
}

// normalizeStampSource trims the client-supplied stamp source, defaults blank
// values to "crossing" and caps the stored label at 32 runes.
func normalizeStampSource(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "crossing"
	}
	return truncate(s, 32)
}

func (s *Server) handleStampGrant(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	stampID := c.Param("stamp_id")
	st, ok := s.content.Stamp(stampID)
	if !ok {
		fail(c, 404, "not_found", "印章不存在")
		return
	}
	if !st.UnlockedInMVP || st.Grant != "client" {
		fail(c, 400, "stamp_not_client_grantable", "该印章不能通过此接口领取")
		return
	}
	var body struct {
		Source string `json:"source"`
	}
	_ = c.ShouldBindJSON(&body)
	source := normalizeStampSource(body.Source)
	s.idempotent(c, func() (int, any) {
		tx, err := s.db.Begin(ctx)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": c.GetString("request_id")}
		}
		defer tx.Rollback(ctx)
		res, err := s.grantStampTx(ctx, tx, rid, stampID, source)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": c.GetString("request_id")}
		}
		if err := tx.Commit(ctx); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": c.GetString("request_id")}
		}
		out := gin.H{
			"granted": res.Granted, "stamp_id": stampID, "reward": res.Reward,
			"wallet": gin.H{"balance": res.Balance}, "title_id": res.TitleID,
		}
		if len(res.QuestsComplete) > 0 {
			out["quest_completed"] = res.QuestsComplete[0]
		}
		return http.StatusOK, out
	})
}

type poemReq struct {
	Answers []int `json:"answers"`
}

func (s *Server) handlePoem(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	if !s.allow(ctx, "poem:"+rid, 1, time.Second) {
		fail(c, 429, "rate_limited", "操作过于频繁，请稍后再试")
		return
	}
	var req poemReq
	if !bindJSON(c, &req) {
		return
	}
	task, ok := s.content.TengwanggePoemTask()
	if !ok {
		failErr(c, errors.New("missing poem task"))
		return
	}
	if len(req.Answers) != len(task.Questions) {
		fail(c, 400, "invalid_param", "请回答全部题目")
		return
	}
	correct := 0
	for i, q := range task.Questions {
		if req.Answers[i] < 0 || req.Answers[i] >= len(q.Options) {
			fail(c, 400, "invalid_param", "答案选项无效")
			return
		}
		if req.Answers[i] == q.AnswerIndex {
			correct++
		}
	}
	passed := correct >= task.PassCorrect
	var attemptNo int
	_ = s.db.QueryRow(ctx, `SELECT count(*) FROM analytics_events WHERE resident_id = $1 AND name = 'poem_attempt'`, rid).Scan(&attemptNo)
	attemptNo++
	s.track(ctx, s.db, "poem_attempt", "", &rid, map[string]any{"correct_count": correct, "passed": passed, "attempt_no": attemptNo})

	out := gin.H{"correct": correct, "passed": passed, "stamp_granted": false, "reward": 0}
	if passed {
		tx, err := s.db.Begin(ctx)
		if err != nil {
			failErr(c, err)
			return
		}
		defer tx.Rollback(ctx)
		res, err := s.grantStampTx(ctx, tx, rid, task.StampID, "poem")
		if err != nil {
			failErr(c, err)
			return
		}
		if err := tx.Commit(ctx); err != nil {
			failErr(c, err)
			return
		}
		out["stamp_granted"] = res.Granted
		out["reward"] = res.Reward
		out["wallet"] = gin.H{"balance": res.Balance}
		out["title_id"] = res.TitleID
		if len(res.QuestsComplete) > 0 {
			out["quest_completed"] = res.QuestsComplete[0]
		}
	} else {
		var bal int
		_ = s.db.QueryRow(ctx, `SELECT balance FROM wallets WHERE resident_id = $1`, rid).Scan(&bal)
		out["wallet"] = gin.H{"balance": bal}
	}
	c.JSON(http.StatusOK, out)
}

type purchaseReq struct {
	ItemID string `json:"item_id"`
}

func (s *Server) handlePurchase(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	var req purchaseReq
	if !bindJSON(c, &req) {
		return
	}
	item, ok := s.content.ShopItem(req.ItemID)
	if !ok {
		fail(c, 404, "not_found", "商品不存在")
		return
	}
	s.idempotent(c, func() (int, any) {
		reqID := c.GetString("request_id")
		tx, err := s.db.Begin(ctx)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		defer tx.Rollback(ctx)
		var stateRaw []byte
		var revision int64
		if err := tx.QueryRow(ctx, `SELECT state, revision FROM player_saves WHERE resident_id = $1 FOR UPDATE`, rid).Scan(&stateRaw, &revision); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		var state SaveState
		if err := json.Unmarshal(stateRaw, &state); err != nil {
			return 500, gin.H{"code": "internal", "message": "存档损坏", "request_id": reqID}
		}
		owned := false
		switch item.Kind {
		case "vehicle":
			owned = contains(state.Inventory.Vehicles, item.ItemID)
		case "apartment":
			owned = contains(state.Inventory.Apartments, item.ItemID)
		case "decor":
			owned = contains(state.Inventory.Decor, item.ItemID)
		}
		if owned {
			bal, _ := s.walletBalanceTx(ctx, tx, rid)
			_ = tx.Commit(ctx)
			return http.StatusOK, gin.H{"item_id": item.ItemID, "wallet": gin.H{"balance": bal}, "save": gin.H{"revision": revision, "state": json.RawMessage(stateRaw)}}
		}
		bal, err := s.grantCoinsTx(ctx, tx, rid, -item.Price, "purchase", "shop", item.ItemID)
		if errors.Is(err, errInsufficientFunds) {
			return http.StatusConflict, gin.H{"code": "insufficient_funds", "message": "洪城币不足", "request_id": reqID}
		}
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		switch item.Kind {
		case "vehicle":
			state.Inventory.Vehicles = append(state.Inventory.Vehicles, item.ItemID)
			state.Inventory.ActiveVehicle = item.ItemID
		case "apartment":
			state.Inventory.Apartments = append(state.Inventory.Apartments, item.ItemID)
			state.Home.ApartmentID = item.ItemID
		case "decor":
			state.Inventory.Decor = append(state.Inventory.Decor, item.ItemID)
		}
		newRaw, _ := json.Marshal(state)
		newRev := revision + 1
		if _, err := tx.Exec(ctx, `UPDATE player_saves SET state = $1, revision = $2, updated_at = now() WHERE resident_id = $3`, newRaw, newRev, rid); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		if _, err := tx.Exec(ctx, `INSERT INTO save_revisions (resident_id, revision, state) VALUES ($1, $2, $3)`, rid, newRev, newRaw); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		if err := keepRecentSaveRevisions(ctx, tx, rid); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		s.track(ctx, tx, "shop_purchase", "", &rid, map[string]any{"item_id": item.ItemID, "price": item.Price})
		if err := tx.Commit(ctx); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		return http.StatusOK, gin.H{
			"item_id": item.ItemID, "wallet": gin.H{"balance": bal},
			"save": gin.H{"revision": newRev, "state": json.RawMessage(newRaw)},
		}
	})
}

var _ = pgx.ErrNoRows
