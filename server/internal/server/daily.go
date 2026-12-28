package server

import (
	"context"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

var dailyStreakRewards = []int{10, 12, 15, 18, 20, 25, 35}

type dailyCommissionDef struct {
	ID     string
	Title  string
	Desc   string
	Target int
	Reward int
}

var dailyCommissionDefs = []dailyCommissionDef{
	{
		ID:     "daily_minigame",
		Title:  "烟火小游戏",
		Desc:   "今日完成任意 1 局过早摊、夜市、夜钓或灯谜。",
		Target: 1,
		Reward: 15,
	},
	{
		ID:     "daily_transit",
		Title:  "一江两岸通达",
		Desc:   "今日乘坐 1 次跨江地铁或「滕王阁号」游船。",
		Target: 1,
		Reward: 15,
	},
	{
		ID:     "daily_explore",
		Title:  "洪城日常打卡",
		Desc:   "今日收录 1 处手记、盖章、校服打卡或夜钓渔获。",
		Target: 1,
		Reward: 20,
	},
}

func dailyCommissionByID(id string) (dailyCommissionDef, bool) {
	for _, d := range dailyCommissionDefs {
		if d.ID == id {
			return d, true
		}
	}
	return dailyCommissionDef{}, false
}

// dailyCheckinReward returns the HCC reward for a 1-indexed streak day.
// Days beyond 7 repeat the day-7 cap reward.
func dailyCheckinReward(streak int) int {
	if streak <= 0 {
		return dailyStreakRewards[0]
	}
	if streak >= len(dailyStreakRewards) {
		return dailyStreakRewards[len(dailyStreakRewards)-1]
	}
	return dailyStreakRewards[streak-1]
}

// dailyNextReward returns the reward the next check-in will pay for the given
// current streak (0 when there is no streak yet). Days past the ladder cap
// continue to pay the top reward via dailyCheckinReward.
func dailyNextReward(streak int) int {
	if streak < 0 {
		streak = 0
	}
	return dailyCheckinReward(streak + 1)
}

// dailyDayBounds computes today's date string, UTC start instant, and
// yesterday's date string in Beijing time (UTC+8).
func dailyDayBounds(now time.Time) (day string, start time.Time, prevDay string) {
	local := now.In(cst)
	y, m, d := local.Date()
	dayStart := time.Date(y, m, d, 0, 0, 0, 0, cst)
	return dayStart.Format("2006-01-02"), dayStart.UTC(), dayStart.AddDate(0, 0, -1).Format("2006-01-02")
}

func (s *Server) dailyProgress(ctx context.Context, rid string, dayStart time.Time) (map[string]int, error) {
	out := map[string]int{
		"daily_minigame": 0,
		"daily_transit":  0,
		"daily_explore":  0,
	}
	var mg int
	if err := s.db.QueryRow(ctx, `SELECT count(*) FROM minigame_sessions
		WHERE resident_id = $1 AND status = 'submitted' AND submitted_at >= $2`, rid, dayStart).Scan(&mg); err != nil {
		return nil, err
	}
	out["daily_minigame"] = mg

	var metro, cruise int
	if err := s.db.QueryRow(ctx, `SELECT count(*) FROM metro_rides
		WHERE resident_id = $1 AND status = 'completed' AND completed_at >= $2`, rid, dayStart).Scan(&metro); err != nil {
		return nil, err
	}
	if err := s.db.QueryRow(ctx, `SELECT count(*) FROM cruise_rides
		WHERE resident_id = $1 AND status = 'completed' AND completed_at >= $2`, rid, dayStart).Scan(&cruise); err != nil {
		return nil, err
	}
	out["daily_transit"] = metro + cruise

	var journal, stamps, alumni, fish int
	if err := s.db.QueryRow(ctx, `SELECT count(*) FROM journal_discoveries
		WHERE resident_id = $1 AND discovered_at >= $2`, rid, dayStart).Scan(&journal); err != nil {
		return nil, err
	}
	if err := s.db.QueryRow(ctx, `SELECT count(*) FROM stamp_grants
		WHERE resident_id = $1 AND granted_at >= $2`, rid, dayStart).Scan(&stamps); err != nil {
		return nil, err
	}
	if err := s.db.QueryRow(ctx, `SELECT count(*) FROM alumni_checkins
		WHERE resident_id = $1 AND checked_at >= $2`, rid, dayStart).Scan(&alumni); err != nil {
		return nil, err
	}
	if err := s.db.QueryRow(ctx, `SELECT count(*) FROM fishing_catches
		WHERE resident_id = $1 AND last_at >= $2`, rid, dayStart).Scan(&fish); err != nil {
		return nil, err
	}
	out["daily_explore"] = journal + stamps + alumni + fish
	return out, nil
}

func (s *Server) handleDailyStatus(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	day, dayStart, prevDay := dailyDayBounds(time.Now())

	checkedIn := false
	streak := 0
	var todayStreak int
	if err := s.db.QueryRow(ctx, `SELECT streak FROM daily_checkins WHERE resident_id = $1 AND day = $2::date`, rid, day).Scan(&todayStreak); err == nil {
		checkedIn = true
		streak = todayStreak
	} else {
		var prevStreak int
		if err := s.db.QueryRow(ctx, `SELECT streak FROM daily_checkins WHERE resident_id = $1 AND day = $2::date`, rid, prevDay).Scan(&prevStreak); err == nil {
			streak = prevStreak
		}
	}
	var totalDays int
	_ = s.db.QueryRow(ctx, `SELECT count(*) FROM daily_checkins WHERE resident_id = $1`, rid).Scan(&totalDays)

	prog, err := s.dailyProgress(ctx, rid, dayStart)
	if err != nil {
		failErr(c, err)
		return
	}
	claimed := map[string]bool{}
	rows, err := s.db.Query(ctx, `SELECT commission_id FROM daily_commission_claims WHERE resident_id = $1 AND day = $2::date`, rid, day)
	if err != nil {
		failErr(c, err)
		return
	}
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			claimed[id] = true
		}
	}
	rows.Close()

	commissions := make([]gin.H, 0, len(dailyCommissionDefs))
	for _, d := range dailyCommissionDefs {
		p := prog[d.ID]
		if p > d.Target {
			p = d.Target
		}
		commissions = append(commissions, gin.H{
			"id":        d.ID,
			"title":     d.Title,
			"desc":      d.Desc,
			"progress":  p,
			"target":    d.Target,
			"reward":    d.Reward,
			"completed": prog[d.ID] >= d.Target,
			"claimed":   claimed[d.ID],
		})
	}
	// When not checked in today, streak is yesterday's streak; when checked in,
	// streak is today's streak. Either way the next check-in pays streak+1.
	nextReward := dailyNextReward(streak)
	c.JSON(http.StatusOK, gin.H{
		"day": day,
		"checkin": gin.H{
			"checked_in":  checkedIn,
			"streak":      streak,
			"next_reward": nextReward,
			"total_days":  totalDays,
		},
		"commissions": commissions,
	})
}

func (s *Server) handleDailyCheckin(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	day, _, prevDay := dailyDayBounds(time.Now())

	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)

	var existingStreak, existingReward int
	if err := tx.QueryRow(ctx, `SELECT streak, reward FROM daily_checkins WHERE resident_id = $1 AND day = $2::date`, rid, day).Scan(&existingStreak, &existingReward); err == nil {
		bal, _ := s.walletBalanceTx(ctx, tx, rid)
		_ = tx.Commit(ctx)
		c.JSON(http.StatusOK, gin.H{
			"checked_in": true, "duplicate": true, "day": day,
			"streak": existingStreak, "reward": 0, "wallet": gin.H{"balance": bal},
		})
		return
	}

	prevStreak := 0
	_ = tx.QueryRow(ctx, `SELECT streak FROM daily_checkins WHERE resident_id = $1 AND day = $2::date`, rid, prevDay).Scan(&prevStreak)
	streak := prevStreak + 1
	reward := dailyCheckinReward(streak)

	tag, err := tx.Exec(ctx, `INSERT INTO daily_checkins (resident_id, day, streak, reward)
		VALUES ($1, $2::date, $3, $4) ON CONFLICT DO NOTHING`, rid, day, streak, reward)
	if err != nil {
		failErr(c, err)
		return
	}
	if tag.RowsAffected() == 0 {
		bal, _ := s.walletBalanceTx(ctx, tx, rid)
		_ = tx.Commit(ctx)
		c.JSON(http.StatusOK, gin.H{
			"checked_in": true, "duplicate": true, "day": day,
			"streak": streak, "reward": 0, "wallet": gin.H{"balance": bal},
		})
		return
	}
	bal, err := s.grantCoinsTx(ctx, tx, rid, reward, "daily_checkin", "daily_checkin", day)
	if err != nil {
		failErr(c, err)
		return
	}
	s.track(ctx, tx, "daily_checkin", "", &rid, map[string]any{"day": day, "streak": streak, "reward": reward})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"checked_in": true, "duplicate": false, "day": day,
		"streak": streak, "reward": reward, "wallet": gin.H{"balance": bal},
	})
}

func (s *Server) handleDailyCommissionClaim(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	commID := c.Param("id")
	def, ok := dailyCommissionByID(commID)
	if !ok {
		fail(c, 404, "not_found", "每日委托不存在")
		return
	}
	day, dayStart, _ := dailyDayBounds(time.Now())
	prog, err := s.dailyProgress(ctx, rid, dayStart)
	if err != nil {
		failErr(c, err)
		return
	}
	if prog[commID] < def.Target {
		fail(c, 409, "not_completed", "委托尚未完成")
		return
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)

	tag, err := tx.Exec(ctx, `INSERT INTO daily_commission_claims (resident_id, day, commission_id, reward)
		VALUES ($1, $2::date, $3, $4) ON CONFLICT DO NOTHING`, rid, day, commID, def.Reward)
	if err != nil {
		failErr(c, err)
		return
	}
	if tag.RowsAffected() == 0 {
		fail(c, 409, "already_claimed", "今日已领取该委托奖励")
		return
	}
	bal, err := s.grantCoinsTx(ctx, tx, rid, def.Reward, "daily_commission", "daily_commission", day+":"+commID)
	if err != nil {
		failErr(c, err)
		return
	}
	s.track(ctx, tx, "daily_commission_claimed", "", &rid, map[string]any{"day": day, "commission_id": commID, "reward": def.Reward})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"commission_id": commID, "claimed": true, "day": day,
		"reward": def.Reward, "wallet": gin.H{"balance": bal},
	})
}
