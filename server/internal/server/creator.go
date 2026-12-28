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

func (s *Server) handleSuburbanRoutes(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	visited := map[string]bool{}
	if rid != "" {
		rows, err := s.db.Query(ctx, `SELECT route_id FROM suburban_visits WHERE resident_id = $1`, rid)
		if err != nil {
			failErr(c, err)
			return
		}
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				visited[id] = true
			}
		}
		rows.Close()
	}
	out := make([]gin.H, 0, len(s.content.SuburbanRoutes))
	for _, r := range s.content.SuburbanRoutes {
		out = append(out, gin.H{
			"id": r.ID, "name": r.Name, "destination": r.Destination, "intro": r.Intro, "eta": r.ETA,
			"reward": r.Reward, "question": gin.H{"prompt": r.Question.Prompt, "options": r.Question.Options}, "visited": visited[r.ID],
		})
	}
	c.JSON(http.StatusOK, gin.H{"routes": out})
}

func (s *Server) handleSuburbanVisit(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	routeID := c.Param("id")
	route, ok := s.content.SuburbanRouteByID(routeID)
	if !ok {
		fail(c, 404, "not_found", "近郊专线不存在")
		return
	}
	var req struct {
		AnswerIndex int `json:"answer_index"`
	}
	if !bindJSON(c, &req) {
		return
	}
	if req.AnswerIndex < 0 || req.AnswerIndex >= len(route.Question.Options) {
		fail(c, 400, "invalid_param", "答案选项无效")
		return
	}
	if req.AnswerIndex != route.Question.AnswerIndex {
		var bal int
		if err := s.db.QueryRow(ctx, `SELECT balance FROM wallets WHERE resident_id = $1`, rid).Scan(&bal); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			failErr(c, err)
			return
		}
		c.JSON(http.StatusOK, gin.H{"correct": false, "first_visit": false, "reward": 0, "wallet": gin.H{"balance": bal}})
		return
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `INSERT INTO suburban_visits (resident_id, route_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, rid, routeID)
	if err != nil {
		failErr(c, err)
		return
	}
	first := tag.RowsAffected() > 0
	reward := 0
	bal, err := s.walletBalanceTx(ctx, tx, rid)
	if err != nil {
		failErr(c, err)
		return
	}
	if first && route.Reward > 0 {
		bal, err = s.grantCoinsTx(ctx, tx, rid, route.Reward, "suburban_visit", "suburban_route", routeID)
		if err != nil {
			failErr(c, err)
			return
		}
		reward = route.Reward
	}
	if first {
		s.track(ctx, tx, "suburban_visited", "", &rid, map[string]any{"route_id": routeID, "reward": reward})
	}
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"correct": true, "first_visit": first, "reward": reward, "wallet": gin.H{"balance": bal}})
}

type creatorSubmission struct {
	ID         string
	Resident   string
	Kind       string
	Title      string
	Payload    []byte
	Status     string
	Note       string
	CreatedAt  time.Time
	Nickname   string
	ResidentNo string
}

func validateCreatorPayload(kind string, raw json.RawMessage) error {
	var p map[string]any
	if err := json.Unmarshal(raw, &p); err != nil {
		return errors.New("内容格式需为 JSON 对象")
	}
	switch kind {
	case "route":
		stops, ok := p["stops"].([]any)
		if !ok || len(stops) < 2 || len(stops) > 8 {
			return errors.New("路线投稿需要 2 至 8 个站点（stops 数组）")
		}
		for _, v := range stops {
			if s, ok := v.(string); !ok || strings.TrimSpace(s) == "" {
				return errors.New("路线站点需为非空文本")
			}
		}
	case "shop":
		if intro, _ := p["intro"].(string); strings.TrimSpace(intro) == "" {
			return errors.New("店铺投稿需要填写介绍（intro）")
		}
	case "uniform":
		palette, ok := p["palette"].([]any)
		if !ok || len(palette) < 2 || len(palette) > 4 {
			return errors.New("校服投稿需要 2 至 4 个配色（palette 数组）")
		}
		for _, v := range palette {
			s, ok := v.(string)
			if !ok || strings.TrimSpace(s) == "" || len([]rune(s)) > 32 {
				return errors.New("校服配色需为 1 至 32 字的非空文本")
			}
		}
	default:
		return errors.New("投稿类型仅支持 route、shop 或 uniform")
	}
	return nil
}

func (s *Server) handleCreatorSubmit(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	if !s.allow(ctx, "creator:"+rid, 5, time.Minute) {
		fail(c, 429, "rate_limited", "投稿太快了，稍后再试")
		return
	}
	var req struct {
		Kind    string          `json:"kind"`
		Title   string          `json:"title"`
		Payload json.RawMessage `json:"payload"`
	}
	if !bindJSON(c, &req) {
		return
	}
	req.Kind = strings.TrimSpace(req.Kind)
	req.Title = strings.TrimSpace(req.Title)
	if req.Kind != "route" && req.Kind != "shop" && req.Kind != "uniform" {
		fail(c, 400, "invalid_param", "投稿类型仅支持 route、shop 或 uniform")
		return
	}
	if n := len([]rune(req.Title)); n < 2 || n > 40 {
		fail(c, 400, "invalid_param", "作品标题需为 2 至 40 字")
		return
	}
	if len(req.Payload) == 0 || len(req.Payload) > 4000 {
		fail(c, 400, "invalid_param", "作品内容不能为空且不超过 4000 字节")
		return
	}
	if err := validateCreatorPayload(req.Kind, req.Payload); err != nil {
		fail(c, 400, "invalid_param", err.Error())
		return
	}
	if s.hasSensitive(req.Title) || s.hasSensitive(string(req.Payload)) {
		fail(c, 400, "sensitive", "作品内容包含敏感词")
		return
	}
	id := newID()
	if _, err := s.db.Exec(ctx, `INSERT INTO creator_submissions (id, resident_id, kind, title, payload) VALUES ($1, $2, $3, $4, $5)`,
		id, rid, req.Kind, req.Title, req.Payload); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id, "status": "pending"})
}

func (s *Server) handleCreatorMine(c *gin.Context) {
	rows, err := s.db.Query(c.Request.Context(), `SELECT id::text, kind, title, payload, status, review_note, created_at
		FROM creator_submissions WHERE resident_id = $1 ORDER BY created_at DESC LIMIT 30`, residentID(c))
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var id, kind, title, status, note string
		var payload []byte
		var created time.Time
		if rows.Scan(&id, &kind, &title, &payload, &status, &note, &created) == nil {
			out = append(out, gin.H{"id": id, "kind": kind, "title": title, "payload": json.RawMessage(payload), "status": status, "review_note": note, "created_at": created})
		}
	}
	c.JSON(http.StatusOK, gin.H{"submissions": out})
}

func (s *Server) handleCreatorFeed(c *gin.Context) {
	rows, err := s.db.Query(c.Request.Context(), `SELECT cs.id::text, cs.kind, cs.title, cs.payload, cs.created_at,
			r.nickname, trim(r.resident_no)
		FROM creator_submissions cs JOIN residents r ON r.account_id = cs.resident_id
		WHERE cs.status = 'approved' ORDER BY cs.reviewed_at DESC LIMIT 50`)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var id, kind, title, nickname, rno string
		var payload []byte
		var created time.Time
		if rows.Scan(&id, &kind, &title, &payload, &created, &nickname, &rno) == nil {
			out = append(out, gin.H{"id": id, "kind": kind, "title": title, "payload": json.RawMessage(payload), "created_at": created,
				"author": gin.H{"nickname": nickname, "resident_no": rno}})
		}
	}
	c.JSON(http.StatusOK, gin.H{"submissions": out})
}

func (s *Server) handleAdminCreatorSubmissions(c *gin.Context) {
	status := c.Query("status")
	if status == "" {
		status = "pending"
	}
	rows, err := s.db.Query(c.Request.Context(), `SELECT cs.id::text, cs.kind, cs.title, cs.payload, cs.status, cs.review_note, cs.created_at,
			r.nickname, trim(r.resident_no), cs.resident_id::text
		FROM creator_submissions cs JOIN residents r ON r.account_id = cs.resident_id
		WHERE ($1 = 'all' OR cs.status = $1) ORDER BY cs.created_at DESC LIMIT 100`, status)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var id, kind, title, st, note, nickname, rno, residentID string
		var payload []byte
		var created time.Time
		if rows.Scan(&id, &kind, &title, &payload, &st, &note, &created, &nickname, &rno, &residentID) == nil {
			out = append(out, gin.H{"id": id, "kind": kind, "title": title, "payload": json.RawMessage(payload), "status": st, "review_note": note, "created_at": created,
				"resident_id": residentID, "author": gin.H{"nickname": nickname, "resident_no": rno}})
		}
	}
	c.JSON(http.StatusOK, gin.H{"submissions": out})
}

func (s *Server) handleAdminReviewSubmission(c *gin.Context) {
	ctx := c.Request.Context()
	id := c.Param("id")
	var req struct {
		Approve bool   `json:"approve"`
		Note    string `json:"note"`
	}
	if !bindJSON(c, &req) {
		return
	}
	if n := len([]rune(req.Note)); n > 200 {
		fail(c, 400, "invalid_param", "审核备注最长 200 字")
		return
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	var residentID, status string
	err = tx.QueryRow(ctx, `SELECT resident_id::text, status FROM creator_submissions WHERE id = $1 FOR UPDATE`, id).Scan(&residentID, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(c, 404, "not_found", "投稿不存在")
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	if status != "pending" {
		fail(c, 409, "already_completed", "该投稿已审核")
		return
	}
	newStatus := "rejected"
	reward := 0
	if req.Approve {
		newStatus = "approved"
		if _, err := s.grantCoinsTx(ctx, tx, residentID, 20, "creator_approved", "creator_submission", id); err != nil {
			failErr(c, err)
			return
		}
		reward = 20
	}
	if _, err := tx.Exec(ctx, `UPDATE creator_submissions SET status = $1, review_note = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $4`,
		newStatus, req.Note, nullable(adminIDFrom(c)), id); err != nil {
		failErr(c, err)
		return
	}
	s.audit(ctx, tx, adminIDFrom(c), "creator.review", "creator_submission", id, gin.H{"status": status}, gin.H{"status": newStatus, "note": req.Note})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	out := gin.H{"id": id, "status": newStatus, "reward": reward}
	if s.hub != nil {
		s.hub.SendToResident(residentID, gin.H{"t": "social", "kind": "creator_reviewed", "submission_id": id, "status": newStatus, "note": req.Note})
	}
	c.JSON(http.StatusOK, out)
}
