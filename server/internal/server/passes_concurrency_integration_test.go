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

// Concurrent purchases of the same tourism pass must serialize: one request
// buys it, the other reports duplicate instead of a unique-key 500, and the
// wallet is charged exactly once.
func TestIntegrationPassConcurrentPurchase(t *testing.T) {
	env := newTestEnv(t)
	c := env.newClient(t)
	mustStatus(t, "register", env.register(t, c, "pass_race_01", "并发套票", "10.7.0.1", nil), 201)
	before := walletBalanceOf(t, env, c)

	const passID = "pass_ganjiang"
	pass, ok := env.pack.TourismPassByID(passID)
	if !ok {
		t.Fatalf("missing pass %s", passID)
	}

	type purchaseResult struct {
		status    int
		duplicate bool
		balance   float64
		raw       string
	}
	const n = 2
	results := make([]purchaseResult, n)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			req, err := http.NewRequest("POST", env.base+"/api/v1/passes/"+passID+"/purchase", bytes.NewReader(nil))
			if err != nil {
				results[i] = purchaseResult{raw: err.Error()}
				return
			}
			<-start
			resp, err := c.Do(req)
			if err != nil {
				results[i] = purchaseResult{raw: err.Error()}
				return
			}
			defer resp.Body.Close()
			raw, _ := io.ReadAll(resp.Body)
			var parsed map[string]any
			_ = json.Unmarshal(raw, &parsed)
			res := purchaseResult{status: resp.StatusCode, raw: string(raw)}
			if v, ok := parsed["duplicate"].(bool); ok {
				res.duplicate = v
			}
			if w, ok := parsed["wallet"].(map[string]any); ok {
				if b, ok := w["balance"].(float64); ok {
					res.balance = b
				}
			}
			results[i] = res
		}(i)
	}
	close(start)
	wg.Wait()

	fresh, dup := 0, 0
	for _, res := range results {
		if res.status != 200 {
			t.Fatalf("concurrent purchase: status=%d raw=%s", res.status, res.raw)
		}
		if res.duplicate {
			dup++
		} else {
			fresh++
		}
	}
	if fresh != 1 || dup != 1 {
		t.Fatalf("purchase results fresh=%d dup=%d, want 1/1: %+v", fresh, dup, results)
	}
	if got, want := walletBalanceOf(t, env, c), before-float64(pass.Price); got != want {
		t.Fatalf("wallet after concurrent purchase = %v, want %v", got, want)
	}
}
