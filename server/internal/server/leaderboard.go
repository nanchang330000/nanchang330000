package server

import (
	"context"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

const leaderboardLimit = 50

type schoolInfo struct {
	name    string
	palette []string
}

func (s *Server) schoolLookup() map[string]schoolInfo {
	out := make(map[string]schoolInfo, len(s.content.Uniforms))
	for _, u := range s.content.Uniforms {
		out[u.ID] = schoolInfo{name: u.SchoolName, palette: u.Palette}
	}
	return out
}

func schoolNameOf(lookup map[string]schoolInfo, uniformID *string) string {
	if uniformID == nil {
		return ""
	}
	return lookup[*uniformID].name
}

// handleLeaderboards serves the public boards: bridge stamps collected, best
// breakfast, night-fishing and riddle minigame scores, and residents per school uniform.
func (s *Server) handleLeaderboards(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	now := time.Now()
	schools := s.schoolLookup()

	bridgeStamps := []string{}
	for _, st := range s.content.Stamps {
		if st.Category == "crossing" {
			bridgeStamps = append(bridgeStamps, st.ID)
		}
	}

	bridgesEntries, bridgesMe := s.bridgeBoard(ctx, rid, bridgeStamps, schools)
	breakfastEntries, breakfastMe := s.breakfastBoard(ctx, rid, "mg_breakfast", schools)
	fishingEntries, fishingMe := s.breakfastBoard(ctx, rid, "mg_fishing", schools)
	fishingWeeklyEntries, fishingWeeklyMe := s.fishingWeeklyBoard(ctx, rid, schools)
	riddleEntries, riddleMe := s.breakfastBoard(ctx, rid, "mg_riddle", schools)
	alumniEntries, alumniMe := s.alumniBoard(ctx, rid, schools)

	c.JSON(http.StatusOK, gin.H{
		"generated_at": now.In(cst).Format(time.RFC3339),
		"bridges": gin.H{
			"title":        "十桥打卡榜",
			"unit":         "枚过江印章",
			"total_stamps": len(bridgeStamps),
			"entries":      bridgesEntries,
			"me":           bridgesMe,
		},
		"breakfast": gin.H{
			"title":   "拌粉速度榜",
			"unit":    "最佳成绩",
			"entries": breakfastEntries,
			"me":      breakfastMe,
		},
		"fishing": gin.H{
			"title":   "赣江夜钓榜",
			"unit":    "最佳成绩",
			"entries": fishingEntries,
			"me":      fishingMe,
		},
		"fishing_weekly": gin.H{
			"title":   "赣江夜钓周榜",
			"unit":    "最佳成绩",
			"entries": fishingWeeklyEntries,
			"me":      fishingWeeklyMe,
		},
		"riddle": gin.H{
			"title":   "绳金塔灯谜榜",
			"unit":    "最佳成绩",
			"entries": riddleEntries,
			"me":      riddleMe,
		},
		"alumni": gin.H{
			"title":   "校友人气榜",
			"unit":    "位居民",
			"entries": alumniEntries,
			"me":      alumniMe,
		},
	})
}

const bridgeBoardCTE = `WITH agg AS (
		SELECT r.account_id, r.nickname, r.title_id, r.uniform_id, r.resident_no,
		       count(sg.stamp_id)::int AS value, max(sg.granted_at) AS tie_at
		FROM residents r
		JOIN accounts a ON a.id = r.account_id AND a.status = 'active'
		JOIN stamp_grants sg ON sg.resident_id = r.account_id
		WHERE sg.stamp_id = ANY($1)
		GROUP BY r.account_id
	), ranked AS (
		SELECT rank() OVER (ORDER BY value DESC, tie_at ASC, resident_no ASC) AS pos, *
		FROM agg
	)`

func (s *Server) bridgeBoard(ctx context.Context, rid string, stampIDs []string, schools map[string]schoolInfo) ([]gin.H, gin.H) {
	entries := []gin.H{}
	rows, err := s.db.Query(ctx, bridgeBoardCTE+`
		SELECT pos, nickname, title_id, uniform_id, resident_no, value
		FROM ranked ORDER BY pos, resident_no LIMIT $2`, stampIDs, leaderboardLimit)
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
		err := s.db.QueryRow(ctx, bridgeBoardCTE+`
			SELECT pos, value FROM ranked WHERE account_id = $2`, stampIDs, rid).Scan(&pos, &value)
		if err == nil {
			me = gin.H{"rank": pos, "value": value}
		}
	}
	return entries, me
}

const breakfastBoardCTE = `WITH ranked AS (
		SELECT rank() OVER (ORDER BY b.best_score DESC, b.updated_at ASC, r.resident_no ASC) AS pos,
		       r.account_id, r.nickname, r.title_id, r.uniform_id, r.resident_no, b.best_score AS value
		FROM minigame_bests b
		JOIN residents r ON r.account_id = b.resident_id
		JOIN accounts a ON a.id = r.account_id AND a.status = 'active'
		WHERE b.game_id = $1
	)`

func (s *Server) breakfastBoard(ctx context.Context, rid, gameID string, schools map[string]schoolInfo) ([]gin.H, gin.H) {
	entries := []gin.H{}
	rows, err := s.db.Query(ctx, breakfastBoardCTE+`
		SELECT pos, nickname, title_id, uniform_id, resident_no, value
		FROM ranked ORDER BY pos, resident_no LIMIT $2`, gameID, leaderboardLimit)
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
		err := s.db.QueryRow(ctx, breakfastBoardCTE+`
			SELECT pos, value FROM ranked WHERE account_id = $2`, gameID, rid).Scan(&pos, &value)
		if err == nil {
			me = gin.H{"rank": pos, "value": value}
		}
	}
	return entries, me
}

func (s *Server) alumniBoard(ctx context.Context, rid string, schools map[string]schoolInfo) ([]gin.H, gin.H) {
	entries := []gin.H{}
	rows, err := s.db.Query(ctx, `SELECT r.uniform_id, count(*)::int
		FROM residents r JOIN accounts a ON a.id = r.account_id AND a.status = 'active'
		WHERE r.uniform_id IS NOT NULL
		GROUP BY r.uniform_id
		ORDER BY count(*) DESC, r.uniform_id ASC`)
	rankByUniform := map[string]int{}
	valueByUniform := map[string]int{}
	if err == nil {
		for rows.Next() {
			var uid string
			var count int
			if rows.Scan(&uid, &count) != nil {
				continue
			}
			info, ok := schools[uid]
			if !ok {
				continue
			}
			rank := len(entries) + 1
			rankByUniform[uid] = rank
			valueByUniform[uid] = count
			entries = append(entries, gin.H{
				"rank": rank, "uniform_id": uid, "school_name": info.name, "palette": info.palette, "value": count,
			})
		}
		rows.Close()
	}
	me := gin.H{"rank": 0, "value": 0, "uniform_id": "", "school_name": ""}
	if rid != "" {
		var uid *string
		err := s.db.QueryRow(ctx, `SELECT uniform_id FROM residents WHERE account_id = $1`, rid).Scan(&uid)
		if err == nil && uid != nil {
			me["uniform_id"] = *uid
			me["school_name"] = schoolNameOf(schools, uid)
			if rank, ok := rankByUniform[*uid]; ok {
				me["rank"] = rank
				me["value"] = valueByUniform[*uid]
			}
		}
	}
	return entries, me
}
