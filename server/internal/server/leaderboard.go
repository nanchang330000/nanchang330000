package server

import (
	"context"
	"net/http"
	"sort"
	"strconv"
	"strings"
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
	fishingWeeklyEntries, fishingWeeklyMe := s.fishingWeeklyBoardCached(ctx, rid, schools)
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

// leaderboardCaches holds immutable per-board ranked snapshots. A cache hit
// answers both the top-50 entries and the caller's own "me" lookup without
// touching the database.
type leaderboardCaches struct {
	ranked keyedCache[*rankedBoard]
	alumni keyedCache[*alumniSnapshot]
}

type leaderboardRow struct {
	accountID  string
	pos        int
	nickname   string
	titleID    string
	uniformID  *string
	residentNo string
	value      int
}

type rankedBoard struct {
	rows      []leaderboardRow
	byAccount map[string]leaderboardRow
}

// loadRankedBoard loads the complete ranked table (not just the top 50) so
// any resident's rank/value can be derived from the cached snapshot.
func (s *Server) loadRankedBoard(ctx context.Context, query string, args ...any) (*rankedBoard, bool) {
	if s.db == nil {
		return nil, false
	}
	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, false
	}
	defer rows.Close()
	board := &rankedBoard{rows: []leaderboardRow{}, byAccount: map[string]leaderboardRow{}}
	for rows.Next() {
		var row leaderboardRow
		if rows.Scan(&row.pos, &row.accountID, &row.nickname, &row.titleID, &row.uniformID, &row.residentNo, &row.value) == nil {
			board.rows = append(board.rows, row)
			board.byAccount[row.accountID] = row
		}
	}
	if rows.Err() != nil {
		return nil, false
	}
	return board, true
}

func boardEntries(board *rankedBoard, ok bool, schools map[string]schoolInfo) []gin.H {
	entries := []gin.H{}
	if !ok || board == nil {
		return entries
	}
	limit := len(board.rows)
	if limit > leaderboardLimit {
		limit = leaderboardLimit
	}
	for _, row := range board.rows[:limit] {
		entries = append(entries, gin.H{
			"rank": row.pos, "nickname": row.nickname, "title_id": row.titleID, "uniform_id": row.uniformID,
			"resident_no": row.residentNo, "school_name": schoolNameOf(schools, row.uniformID), "value": row.value,
		})
	}
	return entries
}

func boardMe(board *rankedBoard, ok bool, rid string) gin.H {
	me := gin.H{"rank": 0, "value": 0}
	if !ok || board == nil || rid == "" {
		return me
	}
	if row, found := board.byAccount[rid]; found {
		me["rank"] = row.pos
		me["value"] = row.value
	}
	return me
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
	key := "bridges:" + strings.Join(stampIDs, ",")
	board, ok := s.leaderboardCache.ranked.get(ctx, key, leaderboardTTL, func(ctx context.Context) (*rankedBoard, bool) {
		return s.loadRankedBoard(ctx, bridgeBoardCTE+`
			SELECT pos, account_id::text, nickname, title_id, uniform_id, resident_no, value
			FROM ranked ORDER BY pos, resident_no`, stampIDs)
	})
	return boardEntries(board, ok, schools), boardMe(board, ok, rid)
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
	key := "game:" + gameID
	board, ok := s.leaderboardCache.ranked.get(ctx, key, leaderboardTTL, func(ctx context.Context) (*rankedBoard, bool) {
		return s.loadRankedBoard(ctx, breakfastBoardCTE+`
			SELECT pos, account_id::text, nickname, title_id, uniform_id, resident_no, value
			FROM ranked ORDER BY pos, resident_no`, gameID)
	})
	return boardEntries(board, ok, schools), boardMe(board, ok, rid)
}

// fishingWeeklyBoardCached mirrors fishing.go's weekly board over the cached
// ranked snapshot, keyed by the current week start so a new week gets a fresh
// board immediately.
func (s *Server) fishingWeeklyBoardCached(ctx context.Context, rid string, schools map[string]schoolInfo) ([]gin.H, gin.H) {
	weekStart := weekStartCST(time.Now())
	key := "fishing_weekly:" + strconv.FormatInt(weekStart.Unix(), 10)
	board, ok := s.leaderboardCache.ranked.get(ctx, key, leaderboardTTL, func(ctx context.Context) (*rankedBoard, bool) {
		return s.loadRankedBoard(ctx, fishingWeeklyBoardCTE+`
			SELECT pos, account_id::text, nickname, title_id, uniform_id, resident_no, value
			FROM ranked ORDER BY pos, resident_no`, weekStart)
	})
	return boardEntries(board, ok, schools), boardMe(board, ok, rid)
}

type alumniRow struct {
	rank      int
	uniformID string
	value     int
}

type alumniSnapshot struct {
	entries         []alumniRow
	rankByUniform   map[string]int
	valueByUniform  map[string]int
	residentUniform map[string]*string
}

// loadAlumniSnapshot loads every resident's uniform along with per-uniform
// active counts so both the school entries and any resident's "me" shape are
// derivable without another query.
func (s *Server) loadAlumniSnapshot(ctx context.Context, schools map[string]schoolInfo) (*alumniSnapshot, bool) {
	if s.db == nil {
		return nil, false
	}
	rows, err := s.db.Query(ctx, `SELECT r.account_id::text, r.uniform_id, c.cnt
		FROM residents r
		LEFT JOIN (
			SELECT r2.uniform_id, count(*)::int AS cnt
			FROM residents r2 JOIN accounts a ON a.id = r2.account_id AND a.status = 'active'
			WHERE r2.uniform_id IS NOT NULL
			GROUP BY r2.uniform_id
		) c ON c.uniform_id = r.uniform_id`)
	if err != nil {
		return nil, false
	}
	defer rows.Close()
	residentUniform := map[string]*string{}
	counts := map[string]int{}
	for rows.Next() {
		var accountID string
		var uid *string
		var cnt *int
		if rows.Scan(&accountID, &uid, &cnt) != nil {
			continue
		}
		var uidCopy *string
		if uid != nil {
			v := *uid
			uidCopy = &v
			if cnt != nil {
				counts[v] = *cnt
			}
		}
		residentUniform[accountID] = uidCopy
	}
	if rows.Err() != nil {
		return nil, false
	}
	uids := make([]string, 0, len(counts))
	for uid := range counts {
		uids = append(uids, uid)
	}
	sort.Slice(uids, func(i, j int) bool {
		if counts[uids[i]] != counts[uids[j]] {
			return counts[uids[i]] > counts[uids[j]]
		}
		return uids[i] < uids[j]
	})
	snap := &alumniSnapshot{
		entries:         []alumniRow{},
		rankByUniform:   map[string]int{},
		valueByUniform:  map[string]int{},
		residentUniform: residentUniform,
	}
	for _, uid := range uids {
		if _, known := schools[uid]; !known {
			continue
		}
		rank := len(snap.entries) + 1
		count := counts[uid]
		snap.rankByUniform[uid] = rank
		snap.valueByUniform[uid] = count
		snap.entries = append(snap.entries, alumniRow{rank: rank, uniformID: uid, value: count})
	}
	return snap, true
}

func (s *Server) alumniBoard(ctx context.Context, rid string, schools map[string]schoolInfo) ([]gin.H, gin.H) {
	snap, ok := s.leaderboardCache.alumni.get(ctx, "alumni", leaderboardTTL, func(ctx context.Context) (*alumniSnapshot, bool) {
		return s.loadAlumniSnapshot(ctx, schools)
	})
	entries := []gin.H{}
	if ok && snap != nil {
		for _, row := range snap.entries {
			info := schools[row.uniformID]
			entries = append(entries, gin.H{
				"rank": row.rank, "uniform_id": row.uniformID, "school_name": info.name, "palette": info.palette, "value": row.value,
			})
		}
	}
	me := gin.H{"rank": 0, "value": 0, "uniform_id": "", "school_name": ""}
	if ok && snap != nil && rid != "" {
		if uid, found := snap.residentUniform[rid]; found && uid != nil {
			me["uniform_id"] = *uid
			me["school_name"] = schoolNameOf(schools, uid)
			if rank, exists := snap.rankByUniform[*uid]; exists {
				me["rank"] = rank
				me["value"] = snap.valueByUniform[*uid]
			}
		}
	}
	return entries, me
}
