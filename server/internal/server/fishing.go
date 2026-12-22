package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"

	"online-nanchang/server/internal/content"
)

// fishingQualityRank orders catch quality: perfect 3, good 2, ok 1.
func fishingQualityRank(q string) int {
	switch q {
	case "perfect":
		return 3
	case "good":
		return 2
	case "ok":
		return 1
	default:
		return 0
	}
}

func validFishingQuality(q string) bool { return fishingQualityRank(q) > 0 }

func betterFishingQuality(a, b string) string {
	if fishingQualityRank(a) >= fishingQualityRank(b) {
		return a
	}
	return b
}

type fishingSessionContext struct {
	SpotID    string   `json:"spot_id,omitempty"`
	SlotID    string   `json:"slot_id,omitempty"`
	Day       string   `json:"day,omitempty"`
	DailyFish []string `json:"daily_fish,omitempty"`
}

type fishingCatchStep struct {
	Fish    string `json:"fish"`
	Quality string `json:"quality"`
}

type fishingRoundCatch struct {
	Fish        string
	Count       int
	BestQuality string
}

type fishingCatchResult struct {
	FishID      string `json:"fish_id"`
	Quality     string `json:"quality"`
	Count       int    `json:"count"`
	BestQuality string `json:"best_quality"`
	IsNew       bool   `json:"is_new"`
}

// parseFishingSteps validates mg_fishing submit steps. Entries with quality
// "miss" are skipped. Missing/unknown fish, bad quality and fish outside the
// session's daily pool are rejected; an empty steps array stays valid.
func parseFishingSteps(raw []json.RawMessage, game content.Minigame, fctx fishingSessionContext) ([]fishingRoundCatch, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	compendium := map[string]bool{}
	for _, f := range game.Fish {
		compendium[f.ID] = true
	}
	daily := map[string]bool{}
	for _, id := range fctx.DailyFish {
		daily[id] = true
	}
	byFish := map[string]*fishingRoundCatch{}
	for _, item := range raw {
		var step fishingCatchStep
		if err := json.Unmarshal(item, &step); err != nil {
			return nil, errors.New("渔获记录格式不正确")
		}
		if step.Quality == "miss" {
			continue
		}
		if !validFishingQuality(step.Quality) {
			return nil, errors.New("渔获评价无效")
		}
		if step.Fish == "" {
			return nil, errors.New("渔获缺少鱼种")
		}
		if !compendium[step.Fish] {
			return nil, errors.New("未知鱼种")
		}
		if len(daily) == 0 || !daily[step.Fish] {
			return nil, errors.New("鱼种不在今日鱼情内")
		}
		if cur, ok := byFish[step.Fish]; ok {
			cur.Count++
			cur.BestQuality = betterFishingQuality(cur.BestQuality, step.Quality)
		} else {
			byFish[step.Fish] = &fishingRoundCatch{Fish: step.Fish, Count: 1, BestQuality: step.Quality}
		}
	}
	out := make([]fishingRoundCatch, 0, len(byFish))
	for _, c := range byFish {
		out = append(out, *c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Fish < out[j].Fish })
	return out, nil
}

// recordFishingCatchesTx upserts each caught fish in the submit transaction,
// incrementing catch_count, keeping the best quality rank, keeping first_at
// and refreshing last_at. It reports whether the fish is new for the resident.
func (s *Server) recordFishingCatchesTx(ctx context.Context, tx pgx.Tx, rid string, catches []fishingRoundCatch, now time.Time) ([]fishingCatchResult, error) {
	out := make([]fishingCatchResult, 0, len(catches))
	for _, c := range catches {
		var prevCount int
		var prevBest string
		err := tx.QueryRow(ctx, `SELECT catch_count, best_quality FROM fishing_catches
			WHERE resident_id = $1 AND fish_id = $2 FOR UPDATE`, rid, c.Fish).Scan(&prevCount, &prevBest)
		isNew := errors.Is(err, pgx.ErrNoRows)
		if err != nil && !isNew {
			return nil, err
		}
		total := c.Count
		best := c.BestQuality
		if !isNew {
			total += prevCount
			best = betterFishingQuality(prevBest, c.BestQuality)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO fishing_catches (resident_id, fish_id, catch_count, best_quality, first_at, last_at)
			VALUES ($1, $2, $3, $4, $5, $5)
			ON CONFLICT (resident_id, fish_id) DO UPDATE SET
				catch_count = EXCLUDED.catch_count, best_quality = EXCLUDED.best_quality, last_at = EXCLUDED.last_at`,
			rid, c.Fish, total, best, now); err != nil {
			return nil, err
		}
		out = append(out, fishingCatchResult{
			FishID: c.Fish, Quality: c.BestQuality, Count: total, BestQuality: best, IsNew: isNew,
		})
	}
	return out, nil
}

func (s *Server) fishingCaughtCountTx(ctx context.Context, tx pgx.Tx, rid string) (int, error) {
	var n int
	err := tx.QueryRow(ctx, `SELECT count(*) FROM fishing_catches WHERE resident_id = $1`, rid).Scan(&n)
	return n, err
}

func (s *Server) handleFishingCollection(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	total := len(s.content.Minigames["mg_fishing"].Fish)
	rows, err := s.db.Query(ctx, `SELECT fish_id, catch_count, best_quality, first_at, last_at
		FROM fishing_catches WHERE resident_id = $1 ORDER BY fish_id`, rid)
	if err != nil {
		failErr(c, err)
		return
	}
	defer rows.Close()
	species := []gin.H{}
	for rows.Next() {
		var fishID, bestQuality string
		var count int
		var firstAt, lastAt time.Time
		if err := rows.Scan(&fishID, &count, &bestQuality, &firstAt, &lastAt); err != nil {
			failErr(c, err)
			return
		}
		species = append(species, gin.H{
			"fish_id": fishID, "count": count, "best_quality": bestQuality,
			"first_at": firstAt.In(cst).Format(time.RFC3339), "last_at": lastAt.In(cst).Format(time.RFC3339),
		})
	}
	if err := rows.Err(); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"total": total, "caught_count": len(species), "species": species})
}

// weekStartCST returns Monday 00:00 CST of the week containing t.
func weekStartCST(t time.Time) time.Time {
	lt := t.In(cst)
	offset := (int(lt.Weekday()) + 6) % 7
	return time.Date(lt.Year(), lt.Month(), lt.Day(), 0, 0, 0, 0, cst).AddDate(0, 0, -offset)
}

const fishingWeeklyBoardCTE = `WITH best AS (
		SELECT DISTINCT ON (ms.resident_id) ms.resident_id, COALESCE(ms.score, 0) AS value, ms.submitted_at AS tie_at
		FROM minigame_sessions ms
		WHERE ms.game_id = 'mg_fishing' AND ms.status = 'submitted' AND ms.submitted_at >= $1
		ORDER BY ms.resident_id, COALESCE(ms.score, 0) DESC, ms.submitted_at ASC
	), agg AS (
		SELECT r.account_id, r.nickname, r.title_id, r.uniform_id, r.resident_no, b.value, b.tie_at
		FROM best b
		JOIN residents r ON r.account_id = b.resident_id
		JOIN accounts a ON a.id = r.account_id AND a.status = 'active'
	), ranked AS (
		SELECT rank() OVER (ORDER BY value DESC, tie_at ASC, resident_no ASC) AS pos, *
		FROM agg
	)`

// fishingWeeklyBoard ranks this week's submitted mg_fishing sessions by each
// resident's best score, tie-broken by earliest best time then resident_no.
func (s *Server) fishingWeeklyBoard(ctx context.Context, rid string, schools map[string]schoolInfo) ([]gin.H, gin.H) {
	weekStart := weekStartCST(time.Now())
	entries := []gin.H{}
	rows, err := s.db.Query(ctx, fishingWeeklyBoardCTE+`
		SELECT pos, nickname, title_id, uniform_id, resident_no, value
		FROM ranked ORDER BY pos, resident_no LIMIT $2`, weekStart, leaderboardLimit)
	if err == nil {
		for rows.Next() {
			var pos, value int
			var nickname, titleID, residentNo string
			var uniformID *string
			if rows.Scan(&pos, &nickname, &titleID, &uniformID, &residentNo, &value) == nil {
				entries = append(entries, gin.H{
					"rank": pos, "nickname": nickname, "title_id": titleID, "uniform_id": uniformID,
					"resident_no": residentNo, "school_name": schoolNameOf(schools, uniformID), "value": value,
				})
			}
		}
		rows.Close()
	}
	me := gin.H{"rank": 0, "value": 0}
	if rid != "" {
		var pos, value int
		err := s.db.QueryRow(ctx, fishingWeeklyBoardCTE+`
			SELECT pos, value FROM ranked WHERE account_id = $2`, weekStart, rid).Scan(&pos, &value)
		if err == nil {
			me = gin.H{"rank": pos, "value": value}
		}
	}
	return entries, me
}
