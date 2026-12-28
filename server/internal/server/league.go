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

// earningReasons are the gameplay rewards that feed season points (and the
// same set the admin economy multiplier scales).
func isEarningReason(reason string) bool {
	switch reason {
	case "quest_reward", "stamp_reward", "minigame_reward", "event_attendance", "fountain_attendance",
		"cruise_attendance", "alumni_checkin", "suburban_visit", "creator_approved", "journal_discovery",
		"daily_checkin", "daily_commission":
		return true
	}
	return false
}

func (s *Server) awardSeasonPointsTx(ctx context.Context, tx pgx.Tx, rid string, points int, reason string) error {
	if points <= 0 || !isEarningReason(reason) {
		return nil
	}
	var seasonID string
	err := tx.QueryRow(ctx, `SELECT id::text FROM seasons WHERE active AND starts_at <= now() AND ends_at > now()
		ORDER BY starts_at DESC LIMIT 1`).Scan(&seasonID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO season_scores (season_id, resident_id, points, updated_at)
		VALUES ($1, $2, $3, now())
		ON CONFLICT (season_id, resident_id) DO UPDATE
		SET points = season_scores.points + EXCLUDED.points, updated_at = now()`, seasonID, rid, points)
	return err
}

func (s *Server) uniformInfo(id string) (name string, palette []string) {
	for _, u := range s.content.Uniforms {
		if u.ID == id {
			return u.SchoolName, u.Palette
		}
	}
	return "未选校服", []string{}
}

type leagueTeam struct {
	Rank       int      `json:"rank"`
	UniformID  string   `json:"uniform_id"`
	SchoolName string   `json:"school_name"`
	Palette    []string `json:"palette"`
	Points     int      `json:"points"`
	Members    int      `json:"members"`
}

type leaguePlayer struct {
	Rank       int    `json:"rank"`
	ResidentID string `json:"resident_id"`
	Nickname   string `json:"nickname"`
	UniformID  string `json:"uniform_id"`
	SchoolName string `json:"school_name"`
	Points     int    `json:"points"`
}

func (s *Server) handleLeagueCurrent(c *gin.Context) {
	ctx := c.Request.Context()
	var seasonID, seasonName string
	var startsAt, endsAt time.Time
	err := s.db.QueryRow(ctx, `SELECT id::text, name, starts_at, ends_at FROM seasons
		WHERE active AND starts_at <= now() AND ends_at > now() ORDER BY starts_at DESC LIMIT 1`).Scan(&seasonID, &seasonName, &startsAt, &endsAt)
	if errors.Is(err, pgx.ErrNoRows) {
		c.JSON(http.StatusOK, gin.H{"season": nil, "teams": []leagueTeam{}, "players": []leaguePlayer{}, "total_players": 0, "me": nil})
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	teams := []leagueTeam{}
	rows, err := s.db.Query(ctx, `SELECT COALESCE(r.uniform_id, ''), COALESCE(SUM(ss.points), 0)::int, count(DISTINCT ss.resident_id)::int
		FROM season_scores ss JOIN residents r ON r.account_id = ss.resident_id
		WHERE ss.season_id = $1 GROUP BY 1 ORDER BY 2 DESC, 3 DESC LIMIT 20`, seasonID)
	if err != nil {
		failErr(c, err)
		return
	}
	for rows.Next() {
		var uid string
		var points, members int
		if rows.Scan(&uid, &points, &members) == nil {
			name, palette := s.uniformInfo(uid)
			teams = append(teams, leagueTeam{Rank: len(teams) + 1, UniformID: uid, SchoolName: name, Palette: palette, Points: points, Members: members})
		}
	}
	rows.Close()

	players := []leaguePlayer{}
	rows, err = s.db.Query(ctx, `SELECT ss.resident_id::text, r.nickname, COALESCE(r.uniform_id, ''), ss.points
		FROM season_scores ss JOIN residents r ON r.account_id = ss.resident_id
		WHERE ss.season_id = $1 ORDER BY ss.points DESC, ss.updated_at ASC LIMIT 50`, seasonID)
	if err != nil {
		failErr(c, err)
		return
	}
	var me *leaguePlayer
	var meRank int
	var meTeamRank int
	rid := residentID(c)
	if rid != "" {
		var pts int
		var updated time.Time
		if err = s.db.QueryRow(ctx, `SELECT points, updated_at FROM season_scores WHERE season_id = $1 AND resident_id = $2`, seasonID, rid).Scan(&pts, &updated); err == nil {
			_ = s.db.QueryRow(ctx, `SELECT count(*)+1 FROM season_scores WHERE season_id = $1 AND (points > $2 OR (points = $2 AND updated_at < $3))`, seasonID, pts, updated).Scan(&meRank)
			me = &leaguePlayer{Rank: meRank, ResidentID: rid, Points: pts}
		}
	}
	for rows.Next() {
		var p leaguePlayer
		if rows.Scan(&p.ResidentID, &p.Nickname, &p.UniformID, &p.Points) == nil {
			p.Rank = len(players) + 1
			p.SchoolName, _ = s.uniformInfo(p.UniformID)
			if me != nil && p.ResidentID == rid {
				p.Rank = me.Rank
				me = &p
			}
			players = append(players, p)
		}
	}
	rows.Close()
	var total int
	_ = s.db.QueryRow(ctx, `SELECT count(*) FROM season_scores WHERE season_id = $1`, seasonID).Scan(&total)
	if me != nil {
		// Find team rank for the player's school.
		if me.UniformID == "" && me.ResidentID == rid {
			var uid string
			if err := s.db.QueryRow(ctx, `SELECT COALESCE(uniform_id, '') FROM residents WHERE account_id = $1`, rid).Scan(&uid); err == nil {
				me.UniformID = uid
			}
		}
		me.SchoolName, _ = s.uniformInfo(me.UniformID)
		for _, t := range teams {
			if t.UniformID == me.UniformID {
				meTeamRank = t.Rank
				break
			}
		}
	}
	outMe := any(nil)
	if me != nil {
		outMe = gin.H{"rank": me.Rank, "points": me.Points, "uniform_id": me.UniformID, "school_name": me.SchoolName, "team_rank": meTeamRank}
	}
	c.JSON(http.StatusOK, gin.H{
		"season": gin.H{"id": seasonID, "name": seasonName, "starts_at": startsAt, "ends_at": endsAt},
		"teams":  teams, "players": players, "total_players": total, "me": outMe,
	})
}

func (s *Server) handleAdminSeasons(c *gin.Context) {
	rows, err := s.db.Query(c.Request.Context(), `SELECT id::text, name, starts_at, ends_at, active, created_at FROM seasons ORDER BY created_at DESC LIMIT 30`)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	out := []gin.H{}
	for rows.Next() {
		var id, name string
		var startsAt, endsAt, createdAt time.Time
		var active bool
		if rows.Scan(&id, &name, &startsAt, &endsAt, &active, &createdAt) == nil {
			out = append(out, gin.H{"id": id, "name": name, "starts_at": startsAt, "ends_at": endsAt, "active": active, "created_at": createdAt})
		}
	}
	c.JSON(http.StatusOK, gin.H{"seasons": out})
}

// resolveSeasonWindow parses optional RFC3339 bounds for a new season. When
// ends_at is omitted it defaults to 30 days after the resolved start time, not
// after now, so a future start date never fails the ordering check.
func resolveSeasonWindow(now time.Time, startsRaw, endsRaw string) (startsAt, endsAt time.Time, msg string) {
	startsAt = now
	endsAt = now.AddDate(0, 0, 30)
	var err error
	if startsRaw != "" {
		if startsAt, err = time.Parse(time.RFC3339, startsRaw); err != nil {
			return time.Time{}, time.Time{}, "开始时间格式应为 RFC3339"
		}
	}
	if endsRaw != "" {
		if endsAt, err = time.Parse(time.RFC3339, endsRaw); err != nil {
			return time.Time{}, time.Time{}, "结束时间格式应为 RFC3339"
		}
	} else {
		endsAt = startsAt.AddDate(0, 0, 30)
	}
	if !endsAt.After(startsAt) {
		return time.Time{}, time.Time{}, "结束时间必须晚于开始时间"
	}
	return startsAt, endsAt, ""
}

func (s *Server) handleAdminCreateSeason(c *gin.Context) {
	ctx := c.Request.Context()
	var req struct {
		Name     string `json:"name"`
		StartsAt string `json:"starts_at"`
		EndsAt   string `json:"ends_at"`
	}
	if !bindJSON(c, &req) {
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if n := len([]rune(req.Name)); n < 2 || n > 40 {
		fail(c, 400, "invalid_param", "赛季名称需为 2 至 40 字")
		return
	}
	startsAt, endsAt, msg := resolveSeasonWindow(time.Now(), req.StartsAt, req.EndsAt)
	if msg != "" {
		fail(c, 400, "invalid_param", msg)
		return
	}
	id := newID()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `UPDATE seasons SET active = false, ends_at = LEAST(ends_at, now()) WHERE active = true`); err != nil {
		failErr(c, err)
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO seasons (id, name, starts_at, ends_at, active, created_by) VALUES ($1, $2, $3, $4, true, $5)`,
		id, req.Name, startsAt, endsAt, nullable(adminIDFrom(c))); err != nil {
		failErr(c, err)
		return
	}
	s.audit(ctx, tx, adminIDFrom(c), "season.create", "season", id, nil, gin.H{"name": req.Name, "starts_at": startsAt, "ends_at": endsAt})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id, "name": req.Name, "starts_at": startsAt, "ends_at": endsAt, "active": true})
}

func (s *Server) handleAdminEndSeason(c *gin.Context) {
	ctx := c.Request.Context()
	id := c.Param("id")
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `UPDATE seasons SET active = false, ends_at = LEAST(ends_at, now()) WHERE id = $1 AND active = true`, id)
	if err != nil {
		failErr(c, err)
		return
	}
	if tag.RowsAffected() == 0 {
		fail(c, 404, "not_found", "赛季不存在或已结束")
		return
	}
	s.audit(ctx, tx, adminIDFrom(c), "season.end", "season", id, nil, gin.H{"active": false})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"id": id, "active": false})
}
