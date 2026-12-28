//go:build integration

package server

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"sync"
	"testing"
)

// Concurrent completions of two rides for the same resident must grant the
// daily first-ride bonus exactly once and the other ride must pay 0.
func TestIntegrationCruiseConcurrentDailyFirstReward(t *testing.T) {
	env := newTestEnv(t)
	c := env.newClient(t)
	mustStatus(t, "register", env.register(t, c, "cruise_race_01", "并发游船", "10.8.0.1", nil), 201)
	before := walletBalanceOf(t, env, c)

	const n = 2
	rideIDs := make([]string, 0, n)
	for i := 0; i < n; i++ {
		r := env.call(t, c, "POST", "/api/v1/cruises/rides", map[string]any{
			"from_dock": "dock_tengwangge", "to_dock": "dock_qiushui",
		}, nil)
		mustStatus(t, "cruise start", r, 200)
		rideIDs = append(rideIDs, r.body["ride_id"].(string))
	}
	// Age both rides past min_complete_after_s without sleeping 15s.
	if _, err := env.pool.Exec(env.ctx, `UPDATE cruise_rides SET started_at = now() - interval '1 minute' WHERE resident_id = (SELECT account_id FROM residents WHERE nickname = '并发游船')`); err != nil {
		t.Fatalf("age cruise rides: %v", err)
	}

	type completeResult struct {
		status int
		reward float64
		raw    string
		duplic bool
	}
	results := make([]completeResult, n)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i, id := range rideIDs {
		wg.Add(1)
		go func(i int, id string) {
			defer wg.Done()
			req, err := http.NewRequest("POST", env.base+"/api/v1/cruises/rides/"+id+"/complete", bytes.NewReader(nil))
			if err != nil {
				results[i] = completeResult{raw: err.Error()}
				return
			}
			req.Header.Set("Idempotency-Key", "cruise-race-"+id)
			<-start
			resp, err := c.Do(req)
			if err != nil {
				results[i] = completeResult{raw: err.Error()}
				return
			}
			defer resp.Body.Close()
			raw, _ := io.ReadAll(resp.Body)
			var parsed map[string]any
			_ = json.Unmarshal(raw, &parsed)
			res := completeResult{status: resp.StatusCode, raw: string(raw)}
			if v, ok := parsed["reward"].(float64); ok {
				res.reward = v
			}
			if v, ok := parsed["daily_first"].(bool); ok {
				res.duplic = v
			}
			results[i] = res
		}(i, id)
	}
	close(start)
	wg.Wait()

	paid := 0
	totalReward := 0.0
	for _, res := range results {
		if res.status != 200 {
			t.Fatalf("concurrent cruise complete: status=%d raw=%s", res.status, res.raw)
		}
		if res.reward > 0 {
			paid++
			totalReward += res.reward
		}
	}
	cruise, _, _, _, ok := env.pack.CruiseByDocks("dock_tengwangge", "dock_qiushui")
	if !ok {
		t.Fatal("missing cruise config")
	}
	if paid != 1 || totalReward != float64(cruise.DailyReward) {
		t.Fatalf("daily first rewards paid=%d total=%v, want 1 ride paying %d; results=%+v", paid, totalReward, cruise.DailyReward, results)
	}
	if got, want := walletBalanceOf(t, env, c), before+float64(cruise.DailyReward); got != want {
		t.Fatalf("wallet after concurrent cruise complete = %v, want %v", got, want)
	}
}
