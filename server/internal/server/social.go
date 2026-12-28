package server

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

func (s *Server) residentBrief(ctx context.Context, rid string) (nickname, residentNo, uniformID string, err error) {
	err = s.db.QueryRow(ctx, `SELECT nickname, resident_no, COALESCE(uniform_id, '') FROM residents WHERE account_id = $1`, rid).
		Scan(&nickname, &residentNo, &uniformID)
	return
}

func (s *Server) areFriends(ctx context.Context, a, b string) bool {
	var ok bool
	if err := s.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM friendships WHERE resident_id = $1 AND friend_id = $2)`, a, b).Scan(&ok); err != nil {
		s.logf("social: friendship lookup failed", "err", err)
		return false
	}
	return ok
}

func (s *Server) handleSocialOverview(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	friends := []gin.H{}
	var onlineSet map[string]struct{}
	if s.hub != nil {
		onlineSet = s.hub.OnlineSet()
	}
	rows, err := s.db.Query(ctx, `WITH my_friends AS (
			SELECT f.friend_id
			FROM friendships f
			WHERE f.resident_id = $1
		), unread AS (
			SELECT m.from_id AS friend_id, count(*)::int AS cnt
			FROM direct_messages m
			JOIN my_friends mf ON mf.friend_id = m.from_id
			WHERE m.to_id = $1 AND m.read_at IS NULL
			GROUP BY m.from_id
		), pair_msgs AS (
			SELECT m.from_id AS friend_id, m.body, m.created_at
			FROM direct_messages m
			JOIN my_friends mf ON mf.friend_id = m.from_id
			WHERE m.to_id = $1
			UNION ALL
			SELECT m.to_id AS friend_id, m.body, m.created_at
			FROM direct_messages m
			JOIN my_friends mf ON mf.friend_id = m.to_id
			WHERE m.from_id = $1
		), latest AS (
			SELECT DISTINCT ON (friend_id) friend_id, body, created_at
			FROM pair_msgs
			ORDER BY friend_id, created_at DESC
		)
		SELECT mf.friend_id::text, r.nickname, r.resident_no, COALESCE(r.uniform_id, ''),
			COALESCE(u.cnt, 0), COALESCE(l.body, ''), l.created_at
		FROM my_friends mf
		JOIN residents r ON r.account_id = mf.friend_id
		LEFT JOIN unread u ON u.friend_id = mf.friend_id
		LEFT JOIN latest l ON l.friend_id = mf.friend_id
		ORDER BY r.nickname LIMIT 100`, rid)
	if err != nil {
		failErr(c, err)
		return
	}
	for rows.Next() {
		var id, nickname, rno, uid, last string
		var unread int
		var lastAt *time.Time
		if rows.Scan(&id, &nickname, &rno, &uid, &unread, &last, &lastAt) == nil {
			school, _ := s.uniformInfo(uid)
			_, online := onlineSet[id]
			friends = append(friends, gin.H{
				"id": id, "nickname": nickname, "resident_no": strings.TrimSpace(rno), "uniform_id": uid, "school_name": school,
				"online": online, "unread": unread, "last_message": last, "last_message_at": lastAt,
			})
		}
	}
	if err := rows.Err(); err != nil {
		failErr(c, err)
		return
	}
	rows.Close()

	incoming := []gin.H{}
	rows, err = s.db.Query(ctx, `SELECT fr.id::text, fr.created_at, fr.from_id::text, r.nickname, r.resident_no
		FROM friend_requests fr JOIN residents r ON r.account_id = fr.from_id
		WHERE fr.to_id = $1 AND fr.status = 'pending' ORDER BY fr.created_at DESC LIMIT 50`, rid)
	if err != nil {
		failErr(c, err)
		return
	}
	for rows.Next() {
		var id, fromID, nickname, rno string
		var created time.Time
		if rows.Scan(&id, &created, &fromID, &nickname, &rno) == nil {
			incoming = append(incoming, gin.H{"id": id, "created_at": created, "from": gin.H{"id": fromID, "nickname": nickname, "resident_no": strings.TrimSpace(rno)}})
		}
	}
	if err := rows.Err(); err != nil {
		failErr(c, err)
		return
	}
	rows.Close()

	outgoing := []gin.H{}
	rows, err = s.db.Query(ctx, `SELECT fr.id::text, fr.created_at, fr.to_id::text, r.nickname, r.resident_no
		FROM friend_requests fr JOIN residents r ON r.account_id = fr.to_id
		WHERE fr.from_id = $1 AND fr.status = 'pending' ORDER BY fr.created_at DESC LIMIT 50`, rid)
	if err != nil {
		failErr(c, err)
		return
	}
	for rows.Next() {
		var id, toID, nickname, rno string
		var created time.Time
		if rows.Scan(&id, &created, &toID, &nickname, &rno) == nil {
			outgoing = append(outgoing, gin.H{"id": id, "created_at": created, "to": gin.H{"id": toID, "nickname": nickname, "resident_no": strings.TrimSpace(rno)}})
		}
	}
	if err := rows.Err(); err != nil {
		failErr(c, err)
		return
	}
	rows.Close()

	var rideInvite any
	var riID, riFrom, riNick string
	var riCreated, riExpires time.Time
	if err := s.db.QueryRow(ctx, `SELECT ri.id::text, ri.created_at, ri.expires_at, ri.from_id::text, r.nickname
		FROM ride_invites ri JOIN residents r ON r.account_id = ri.from_id
		WHERE ri.to_id = $1 AND ri.status = 'pending' AND ri.expires_at > now()
		ORDER BY ri.created_at DESC LIMIT 1`, rid).Scan(&riID, &riCreated, &riExpires, &riFrom, &riNick); err == nil {
		rideInvite = gin.H{"id": riID, "created_at": riCreated, "expires_at": riExpires, "from": gin.H{"id": riFrom, "nickname": riNick}}
	}
	var activeRide any
	var arID, arPartner, arNick, arRole string
	var arExpires time.Time
	if err := s.db.QueryRow(ctx, `SELECT ri.id::text, ri.expires_at,
			CASE WHEN ri.from_id = $1 THEN ri.to_id::text ELSE ri.from_id::text END,
			CASE WHEN ri.from_id = $1 THEN 'driver' ELSE 'passenger' END,
			r.nickname
		FROM ride_invites ri
		JOIN residents r ON r.account_id = CASE WHEN ri.from_id = $1 THEN ri.to_id ELSE ri.from_id END
		WHERE (ri.from_id = $1 OR ri.to_id = $1) AND ri.status = 'accepted' AND ri.expires_at > now()
		ORDER BY ri.responded_at DESC LIMIT 1`, rid).Scan(&arID, &arExpires, &arPartner, &arRole, &arNick); err == nil {
		activeRide = gin.H{"id": arID, "role": arRole, "expires_at": arExpires, "partner": gin.H{"id": arPartner, "nickname": arNick}}
	}
	c.JSON(http.StatusOK, gin.H{"friends": friends, "incoming": incoming, "outgoing": outgoing, "ride_invite": rideInvite, "active_ride": activeRide})
}

func (s *Server) handleFriendRequest(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	if !s.allow(ctx, "friendreq:"+rid, 20, time.Minute) {
		fail(c, 429, "rate_limited", "好友申请太频繁，请稍后再试")
		return
	}
	var req struct {
		ResidentNo string `json:"resident_no"`
		ResidentID string `json:"resident_id"`
	}
	if !bindJSON(c, &req) {
		return
	}
	rno := strings.TrimSpace(req.ResidentNo)
	tid := strings.TrimSpace(req.ResidentID)
	if rno == "" && tid == "" {
		fail(c, 400, "invalid_param", "请填写居民号")
		return
	}
	var targetID, targetNick, targetRNO string
	var err error
	if tid != "" {
		err = s.db.QueryRow(ctx, `SELECT account_id::text, nickname, resident_no FROM residents WHERE account_id = $1`, tid).Scan(&targetID, &targetNick, &targetRNO)
	} else {
		err = s.db.QueryRow(ctx, `SELECT account_id::text, nickname, resident_no FROM residents WHERE trim(resident_no) = $1`, rno).Scan(&targetID, &targetNick, &targetRNO)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		fail(c, 404, "not_found", "没有找到这位居民")
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	if targetID == rid {
		fail(c, 400, "invalid_param", "不能添加自己为好友")
		return
	}
	if s.areFriends(ctx, rid, targetID) {
		fail(c, 409, "already_friends", "你们已经是好友了")
		return
	}
	myNick, _, _, _ := s.residentBrief(ctx, rid)
	// If the other side already asked us, accept that request instead of duplicating.
	var reverseID string
	if err := s.db.QueryRow(ctx, `SELECT id::text FROM friend_requests WHERE from_id = $1 AND to_id = $2 AND status = 'pending' LIMIT 1`, targetID, rid).Scan(&reverseID); err == nil {
		tx, err := s.db.Begin(ctx)
		if err != nil {
			failErr(c, err)
			return
		}
		defer tx.Rollback(ctx)
		if _, err = tx.Exec(ctx, `UPDATE friend_requests SET status = 'accepted', responded_at = now() WHERE id = $1`, reverseID); err != nil {
			failErr(c, err)
			return
		}
		if _, err = tx.Exec(ctx, `INSERT INTO friendships (resident_id, friend_id) VALUES ($1, $2), ($2, $1) ON CONFLICT DO NOTHING`, rid, targetID); err != nil {
			failErr(c, err)
			return
		}
		if err = tx.Commit(ctx); err != nil {
			failErr(c, err)
			return
		}
		if s.hub != nil {
			s.hub.SendToResident(targetID, gin.H{"t": "social", "kind": "friend_accepted", "request_id": reverseID, "from": rid, "nickname": myNick})
		}
		c.JSON(http.StatusOK, gin.H{"status": "accepted", "request_id": reverseID})
		return
	}
	var existingID string
	if err := s.db.QueryRow(ctx, `SELECT id::text FROM friend_requests WHERE from_id = $1 AND to_id = $2 AND status = 'pending' LIMIT 1`, rid, targetID).Scan(&existingID); err == nil {
		c.JSON(http.StatusOK, gin.H{"status": "pending", "request_id": existingID})
		return
	}
	id := newID()
	if _, err := s.db.Exec(ctx, `INSERT INTO friend_requests (id, from_id, to_id) VALUES ($1, $2, $3)`, id, rid, targetID); err != nil {
		failErr(c, err)
		return
	}
	if s.hub != nil {
		s.hub.SendToResident(targetID, gin.H{"t": "social", "kind": "friend_request", "request_id": id, "from": rid, "nickname": myNick})
	}
	c.JSON(http.StatusCreated, gin.H{"status": "pending", "request_id": id})
}

func (s *Server) handleFriendRespond(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	requestID := c.Param("id")
	var req struct {
		Accept bool `json:"accept"`
	}
	if !bindJSON(c, &req) {
		return
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	var fromID string
	err = tx.QueryRow(ctx, `SELECT from_id::text FROM friend_requests WHERE id = $1 AND to_id = $2 AND status = 'pending' FOR UPDATE`, requestID, rid).Scan(&fromID)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(c, 404, "not_found", "好友申请不存在或已处理")
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	status := "declined"
	if req.Accept {
		status = "accepted"
		if _, err = tx.Exec(ctx, `INSERT INTO friendships (resident_id, friend_id) VALUES ($1, $2), ($2, $1) ON CONFLICT DO NOTHING`, rid, fromID); err != nil {
			failErr(c, err)
			return
		}
	}
	if _, err = tx.Exec(ctx, `UPDATE friend_requests SET status = $1, responded_at = now() WHERE id = $2`, status, requestID); err != nil {
		failErr(c, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	if s.hub != nil && req.Accept {
		myNick, _, _, _ := s.residentBrief(ctx, rid)
		s.hub.SendToResident(fromID, gin.H{"t": "social", "kind": "friend_accepted", "request_id": requestID, "from": rid, "nickname": myNick})
	}
	c.JSON(http.StatusOK, gin.H{"request_id": requestID, "status": status})
}

func (s *Server) handleFriendDelete(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	friendID := c.Param("id")
	if _, err := s.db.Exec(ctx, `DELETE FROM friendships WHERE (resident_id = $1 AND friend_id = $2) OR (resident_id = $2 AND friend_id = $1)`, rid, friendID); err != nil {
		failErr(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (s *Server) handleSocialMessages(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	friendID := strings.TrimSpace(c.Query("with"))
	if friendID == "" {
		fail(c, 400, "invalid_param", "缺少好友 ID")
		return
	}
	if !s.areFriends(ctx, rid, friendID) {
		fail(c, 403, "forbidden", "只能和好友私信")
		return
	}
	nickname, rno, uid, err := s.residentBrief(ctx, friendID)
	if err != nil {
		fail(c, 404, "not_found", "好友不存在")
		return
	}
	school, _ := s.uniformInfo(uid)
	if _, err := s.db.Exec(ctx, `UPDATE direct_messages SET read_at = now() WHERE from_id = $1 AND to_id = $2 AND read_at IS NULL`, friendID, rid); err != nil {
		failErr(c, err)
		return
	}
	rows, err := s.db.Query(ctx, `SELECT id, from_id::text, to_id::text, body, created_at FROM (
			SELECT id::text, from_id::text, to_id::text, body, created_at FROM direct_messages
			WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)
			ORDER BY created_at DESC LIMIT 100
		) t ORDER BY created_at ASC`, rid, friendID)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	msgs := []gin.H{}
	for rows.Next() {
		var id, fromID, toID, body string
		var created time.Time
		if rows.Scan(&id, &fromID, &toID, &body, &created) == nil {
			msgs = append(msgs, gin.H{"id": id, "from_id": fromID, "to_id": toID, "body": body, "created_at": created, "mine": fromID == rid})
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"messages": msgs,
		"friend":   gin.H{"id": friendID, "nickname": nickname, "resident_no": strings.TrimSpace(rno), "school_name": school, "online": s.hub != nil && s.hub.IsOnline(friendID)},
	})
}

func (s *Server) handleSocialSendMessage(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	if !s.chatEnabled(ctx) {
		fail(c, 403, "chat_disabled", "聊天功能已暂时关闭")
		return
	}
	var req struct {
		ToID string `json:"to_id"`
		Body string `json:"body"`
	}
	if !bindJSON(c, &req) {
		return
	}
	req.ToID = strings.TrimSpace(req.ToID)
	req.Body = strings.TrimSpace(req.Body)
	if req.ToID == "" || req.Body == "" {
		fail(c, 400, "invalid_param", "消息内容不能为空")
		return
	}
	if n := len([]rune(req.Body)); n > 300 {
		fail(c, 400, "invalid_param", "私信最长 300 字")
		return
	}
	if s.hasSensitive(req.Body) {
		fail(c, 400, "sensitive", "消息包含敏感词")
		return
	}
	muted, err := s.isMuted(ctx, rid)
	if err != nil {
		s.logf("moderation", "isMuted check failed, allowing dm", "err", err)
	} else if muted {
		fail(c, 403, "muted", "你已被禁言")
		return
	}
	if !s.areFriends(ctx, rid, req.ToID) {
		fail(c, 403, "forbidden", "只能给好友发私信")
		return
	}
	if !s.allow(ctx, "dm:"+rid, 20, time.Minute) {
		fail(c, 429, "rate_limited", "发送太快了，稍后再试")
		return
	}
	id := newID()
	var created time.Time
	if err := s.db.QueryRow(ctx, `INSERT INTO direct_messages (id, from_id, to_id, body)
		VALUES ($1, $2, $3, $4) RETURNING created_at`, id, rid, req.ToID, req.Body).Scan(&created); err != nil {
		failErr(c, err)
		return
	}
	nickname, _, _, _ := s.residentBrief(ctx, rid)
	if s.hub != nil {
		s.hub.SendToResident(req.ToID, gin.H{"t": "social", "kind": "dm", "id": id, "from": rid, "nickname": nickname, "text": req.Body, "created_at": created})
	}
	c.JSON(http.StatusCreated, gin.H{"id": id, "from_id": rid, "to_id": req.ToID, "body": req.Body, "created_at": created, "mine": true})
}

func (s *Server) handleRideInvite(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	if !s.allow(ctx, "rideinvite:"+rid, 20, time.Minute) {
		fail(c, 429, "rate_limited", "邀请同乘太频繁，请稍后再试")
		return
	}
	var req struct {
		ToID string `json:"to_id"`
	}
	if !bindJSON(c, &req) {
		return
	}
	req.ToID = strings.TrimSpace(req.ToID)
	if req.ToID == "" {
		fail(c, 400, "invalid_param", "请选择同乘好友")
		return
	}
	if !s.areFriends(ctx, rid, req.ToID) {
		fail(c, 403, "forbidden", "只能邀请好友同乘")
		return
	}
	_, _ = s.db.Exec(ctx, `UPDATE ride_invites SET status = 'expired' WHERE status = 'pending' AND expires_at <= now()`)
	var existingID string
	if err := s.db.QueryRow(ctx, `SELECT id::text FROM ride_invites WHERE from_id = $1 AND to_id = $2 AND status = 'pending' AND expires_at > now() ORDER BY created_at DESC LIMIT 1`, rid, req.ToID).Scan(&existingID); err == nil {
		c.JSON(http.StatusOK, gin.H{"invite_id": existingID, "status": "pending"})
		return
	}
	id := newID()
	var expires time.Time
	if err := s.db.QueryRow(ctx, `INSERT INTO ride_invites (id, from_id, to_id, expires_at)
		VALUES ($1, $2, $3, now() + interval '2 minutes') RETURNING expires_at`, id, rid, req.ToID).Scan(&expires); err != nil {
		failErr(c, err)
		return
	}
	nickname, _, _, _ := s.residentBrief(ctx, rid)
	if s.hub != nil {
		s.hub.SendToResident(req.ToID, gin.H{"t": "social", "kind": "ride_invite", "invite_id": id, "from": rid, "nickname": nickname, "expires_at": expires})
	}
	c.JSON(http.StatusCreated, gin.H{"invite_id": id, "status": "pending", "expires_at": expires})
}

func (s *Server) handleRideRespond(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	inviteID := c.Param("id")
	var req struct {
		Accept bool `json:"accept"`
	}
	if !bindJSON(c, &req) {
		return
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	var fromID string
	err = tx.QueryRow(ctx, `SELECT from_id::text FROM ride_invites WHERE id = $1 AND to_id = $2 AND status = 'pending' AND expires_at > now() FOR UPDATE`, inviteID, rid).Scan(&fromID)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(c, 404, "not_found", "同乘邀请不存在或已过期")
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	status := "declined"
	if req.Accept {
		status = "accepted"
		if _, err := tx.Exec(ctx, `UPDATE ride_invites SET status = 'accepted', responded_at = now(), expires_at = now() + interval '10 minutes' WHERE id = $1`, inviteID); err != nil {
			failErr(c, err)
			return
		}
	} else {
		if _, err := tx.Exec(ctx, `UPDATE ride_invites SET status = 'declined', responded_at = now() WHERE id = $1`, inviteID); err != nil {
			failErr(c, err)
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	fromNick, _, _, _ := s.residentBrief(ctx, fromID)
	myNick, _, _, _ := s.residentBrief(ctx, rid)
	out := gin.H{"invite_id": inviteID, "status": status, "from": gin.H{"id": fromID, "nickname": fromNick}}
	if req.Accept {
		if s.hub != nil {
			s.hub.SendToResident(fromID, gin.H{"t": "social", "kind": "ride_accepted", "invite_id": inviteID, "from": rid, "nickname": myNick})
		}
		driver := gin.H{"x": 0.0, "z": 0.0, "yaw": 0.0, "vehicle": nil}
		if st, ok := s.hub.PeekResident(fromID); ok {
			driver = gin.H{"x": st.X, "z": st.Z, "yaw": st.Yaw, "vehicle": st.Vehicle}
		}
		out["driver"] = driver
	} else if s.hub != nil {
		s.hub.SendToResident(fromID, gin.H{"t": "social", "kind": "ride_declined", "invite_id": inviteID, "from": rid, "nickname": myNick})
	}
	c.JSON(http.StatusOK, out)
}

func (s *Server) handleRideEnd(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	inviteID := c.Param("id")
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	var fromID, toID string
	err = tx.QueryRow(ctx, `SELECT from_id::text, to_id::text FROM ride_invites
		WHERE id = $1 AND (from_id = $2 OR to_id = $2) AND status = 'accepted' FOR UPDATE`, inviteID, rid).Scan(&fromID, &toID)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(c, 404, "not_found", "同乘不存在或已结束")
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE ride_invites SET status = 'ended' WHERE id = $1`, inviteID); err != nil {
		failErr(c, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	partner := toID
	if rid == toID {
		partner = fromID
	}
	myNick, _, _, _ := s.residentBrief(ctx, rid)
	if s.hub != nil {
		s.hub.SendToResident(partner, gin.H{"t": "social", "kind": "ride_ended", "invite_id": inviteID, "from": rid, "nickname": myNick})
	}
	c.JSON(http.StatusOK, gin.H{"invite_id": inviteID, "status": "ended"})
}
