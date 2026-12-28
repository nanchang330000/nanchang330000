//go:build integration

package server

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sort"
	"sync"
	"testing"
)

// Concurrent submissions of different sessions for the same resident must be
// serialized so that at most DailyRewardedRounds rounds get a coin reward and
// every round sees a unique 1-based round_index_today.
func TestIntegrationMinigameConcurrentDailyCap(t *testing.T) {
	env := newTestEnv(t)
	c := env.newClient(t)
	mustStatus(t, "register", env.register(t, c, "mg_race_01", "并发小游戏", "10.6.0.1", nil), 201)

	const rounds = 8
	sessions := make([]string, 0, rounds)
	for i := 0; i < rounds; i++ {
		r := env.call(t, c, "POST", "/api/v1/minigame/sessions", map[string]any{"game_id": "mg_riddle"}, nil)
		mustStatus(t, "session start", r, 200)
		sessions = append(sessions, r.body["session_id"].(string))
	}

	type submitResult struct {
		idx      int
		status   int
		reward   float64
		roundIdx float64
		raw      string
	}
	results := make([]submitResult, rounds)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i, sid := range sessions {
		wg.Add(1)
		go func(i int, sid string) {
			defer wg.Done()
			body, _ := json.Marshal(map[string]any{"score": 100, "steps": []any{}})
			req, err := http.NewRequest("POST", env.base+"/api/v1/minigame/sessions/"+sid+"/submit", bytes.NewReader(body))
			if err != nil {
				results[i] = submitResult{idx: i, raw: err.Error()}
				return
			}
			req.Header.Set("Content-Type", "application/json")
			<-start
			resp, err := c.Do(req)
			if err != nil {
				results[i] = submitResult{idx: i, raw: err.Error()}
				return
			}
			defer resp.Body.Close()
			raw, _ := io.ReadAll(resp.Body)
			var parsed map[string]any
			_ = json.Unmarshal(raw, &parsed)
			res := submitResult{idx: i, status: resp.StatusCode, raw: string(raw)}
			if v, ok := parsed["reward"].(float64); ok {
				res.reward = v
			}
			if v, ok := parsed["rewarded_rounds_today"].(float64); ok {
				res.roundIdx = v
			}
			results[i] = res
		}(i, sid)
	}
	close(start)
	wg.Wait()

	rewarded := 0
	indexes := make([]int, 0, rounds)
	for _, res := range results {
		if res.status != 200 {
			t.Fatalf("concurrent submit %d: status=%d raw=%s", res.idx, res.status, res.raw)
		}
		if res.reward > 0 {
			rewarded++
		}
		indexes = append(indexes, int(res.roundIdx))
	}
	sort.Ints(indexes)
	for i, got := range indexes {
		if got != i+1 {
			t.Fatalf("rewarded_rounds_today = %v, want 1..%d (duplicate round under concurrency)", indexes, rounds)
		}
	}
	// mg_riddle.daily_rewarded_rounds == 5; the first round also gets the
	// one-off q_riddle quest bonus, so exactly 5 responses report a reward.
	if rewarded != 5 {
		t.Fatalf("rewarded submissions = %d, want 5; results=%s", rewarded, fmt.Sprint(results))
	}
}
