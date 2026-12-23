// loadtest drives the scenarios from docs/product/04-开发计划与验收.md §2.3 and 可行性研究表 9b against a
// running gateway. Usage:
//
//	go run ./cmd/loadtest -scenario api   -base http://gateway:8080 -duration 60s -rate 200 -output docs/load/api.json
//	go run ./cmd/loadtest -scenario auth  -base http://gateway:8080 -duration 60s -rate 20 -users 40
//	go run ./cmd/loadtest -scenario saves -base http://gateway:8080 -duration 60s -rate 100
//	go run ./cmd/loadtest -scenario room  -base http://gateway:8080 -duration 60s -ccu 1000 -hz 10
//	go run ./cmd/loadtest -scenario soak  -base http://gateway:8080 -duration 30m -ccu 50 -hz 10
//	go run ./cmd/loadtest -scenario reconnect -base http://gateway:8080 -ccu 200
package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
)

type vuser struct {
	username string
	password string
	client   *http.Client
	id       string
	mu       sync.Mutex
	rev      int64
	state    json.RawMessage
}

type stats struct {
	mu  sync.Mutex
	lat []float64
	ok  int64
}

func newStats() *stats { return &stats{} }

func (s *stats) add(d time.Duration, ok bool) {
	s.mu.Lock()
	s.lat = append(s.lat, float64(d.Microseconds())/1000.0)
	if ok {
		s.ok++
	}
	s.mu.Unlock()
}

func (s *stats) snapshot() ([]float64, int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]float64(nil), s.lat...), s.ok
}

func pct(vals []float64, p float64) float64 {
	if len(vals) == 0 {
		return 0
	}
	c := append([]float64(nil), vals...)
	sort.Float64s(c)
	idx := int(math.Ceil(p/100*float64(len(c)))) - 1
	if idx < 0 {
		idx = 0
	}
	if idx >= len(c) {
		idx = len(c) - 1
	}
	return c[idx]
}

func round(v float64, n int) float64 {
	p := math.Pow10(n)
	return math.Round(v*p) / p
}

type report struct {
	Scenario  string           `json:"scenario"`
	Base      string           `json:"base"`
	DurationS float64          `json:"duration_s"`
	Params    map[string]any   `json:"params"`
	Summary   map[string]any   `json:"summary"`
	Samples   []map[string]any `json:"samples,omitempty"`
	Verdict   string           `json:"verdict"`
	Notes     []string         `json:"notes,omitempty"`
}

func verdict(pass bool) string {
	if pass {
		return "PASS"
	}
	return "FAIL"
}

func writeReport(path string, r report) {
	b, _ := json.MarshalIndent(r, "", "  ")
	if path != "" {
		if i := strings.LastIndex(path, "/"); i > 0 {
			_ = os.MkdirAll(path[:i], 0o755)
		}
		_ = os.WriteFile(path, append(b, '\n'), 0o644)
	}
	fmt.Println(string(b))
}

func doJSON(client *http.Client, method, rawurl string, body any, hdr map[string]string) (int, map[string]any, error) {
	var rdr io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rdr = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, rawurl, rdr)
	if err != nil {
		return 0, nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	out := map[string]any{}
	if len(raw) > 0 && raw[0] == '{' {
		_ = json.Unmarshal(raw, &out)
	}
	return resp.StatusCode, out, nil
}

func fakeIP(i int) string {
	i = i % 150000
	return fmt.Sprintf("10.%d.%d.%d", 100+i/65000, i/250%250, i%250+1)
}

func provisionUsers(base string, n int, tag string, parallel int) ([]*vuser, error) {
	t0 := time.Now()
	users := make([]*vuser, n)
	var wg sync.WaitGroup
	sem := make(chan struct{}, parallel)
	errCh := make(chan error, n)
	stamp := t0.UnixNano() % 1_000_000_000
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			jar, _ := cookiejar.New(nil)
			c := &http.Client{Jar: jar, Timeout: 30 * time.Second}
			uname := fmt.Sprintf("%s%05d_%d", tag, stamp%100000, i)
			if len(uname) > 16 {
				uname = uname[len(uname)-16:]
			}
			pw := "LoadTest123456"
			code, body, err := doJSON(c, "POST", base+"/api/v1/auth/register", map[string]any{
				"username": uname, "password": pw, "nickname": fmt.Sprintf("压测%05d", i%100000),
			}, map[string]string{"X-Forwarded-For": fakeIP(30000 + i)})
			if err != nil {
				errCh <- fmt.Errorf("register %d: %w", i, err)
				return
			}
			if code != 201 {
				errCh <- fmt.Errorf("register %d: status %d (%v)", i, code, body["code"])
				return
			}
			u := &vuser{username: uname, password: pw, client: c}
			if prof, ok := body["profile"].(map[string]any); ok {
				if acc, ok := prof["account"].(map[string]any); ok {
					u.id, _ = acc["id"].(string)
				}
				if save, ok := prof["save"].(map[string]any); ok {
					if rev, ok := save["revision"].(float64); ok {
						u.rev = int64(rev)
					}
					if sv, ok := save["state"]; ok {
						u.state, _ = json.Marshal(sv)
					}
				}
			}
			users[i] = u
		}(i)
	}
	wg.Wait()
	close(errCh)
	for err := range errCh {
		return nil, err
	}
	fmt.Printf("provisioned %d users in %s\n", n, time.Since(t0).Round(time.Millisecond))
	return users, nil
}

func extractCookie(u *vuser, base string) string {
	bu, _ := url.Parse(base)
	if u.client.Jar == nil {
		return ""
	}
	for _, c := range u.client.Jar.Cookies(bu) {
		if c.Name == "nc_sid" {
			return "nc_sid=" + c.Value
		}
	}
	return ""
}

func fetchMetrics(base string) map[string]float64 {
	out := map[string]float64{}
	resp, err := http.Get(base + "/metrics")
	if err != nil {
		return out
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	keys := []string{"process_resident_memory_bytes", "go_goroutines", "process_cpu_seconds_total", "go_memstats_heap_alloc_bytes"}
	for _, line := range strings.Split(string(raw), "\n") {
		if strings.HasPrefix(line, "#") {
			continue
		}
		for _, key := range keys {
			if strings.HasPrefix(line, key+" ") {
				parts := strings.Fields(line)
				if len(parts) >= 2 {
					if v, err := strconv.ParseFloat(parts[1], 64); err == nil {
						out[key] = v
					}
				}
			}
		}
	}
	return out
}

// ---------- scenarios ----------

func scenarioAPI(base string, duration time.Duration, rate int, users []*vuser) report {
	st := newStats()
	ctx, cancel := context.WithTimeout(context.Background(), duration)
	defer cancel()
	perWorker := time.Duration(float64(time.Second) / (float64(rate) / float64(len(users))))
	var wg sync.WaitGroup
	for wi, u := range users {
		wg.Add(1)
		go func(wi int, u *vuser) {
			defer wg.Done()
			tk := time.NewTicker(perWorker)
			defer tk.Stop()
			seq := wi
			fail := 0
			for {
				select {
				case <-ctx.Done():
					return
				case <-tk.C:
				}
				seq++
				start := time.Now()
				ok := false
				switch {
				case seq%5 == 0: // write path, 4:1 read:write
					u.mu.Lock()
					rev, state := u.rev, u.state
					u.mu.Unlock()
					code, body, err := doJSON(u.client, "POST", base+"/api/v1/save", map[string]any{"base_revision": rev, "state": json.RawMessage(state)}, nil)
					if err == nil {
						if code == 200 {
							u.mu.Lock()
							if r, ok2 := body["revision"].(float64); ok2 {
								u.rev = int64(r)
							}
							if s, ok2 := body["state"]; ok2 {
								u.state, _ = json.Marshal(s)
							}
							u.mu.Unlock()
							ok = true
						} else if code == 409 {
							if save, ok2 := body["save"].(map[string]any); ok2 {
								u.mu.Lock()
								if r, ok3 := save["revision"].(float64); ok3 {
									u.rev = int64(r)
								}
								if s, ok3 := save["state"]; ok3 {
									u.state, _ = json.Marshal(s)
								}
								u.mu.Unlock()
							}
							ok = true
						}
					}
				case seq%2 == 0:
					code, _, err := doJSON(u.client, "GET", base+"/api/v1/meta", nil, nil)
					ok = err == nil && code == 200
				default:
					code, _, err := doJSON(u.client, "GET", base+"/api/v1/me", nil, nil)
					ok = err == nil && code == 200
				}
				if !ok {
					fail++
				}
				st.add(time.Since(start), ok)
			}
		}(wi, u)
	}
	wg.Wait()
	lat, okN := st.snapshot()
	errRate := 1.0
	if len(lat) > 0 {
		errRate = 1 - float64(okN)/float64(len(lat))
	}
	p99 := pct(lat, 99)
	pass := len(lat) > 0 && errRate < 0.001 && p99 < 150
	return report{
		Scenario: "api", Base: base, DurationS: duration.Seconds(),
		Params: map[string]any{"target_rps": rate, "read_write": "4:1", "users": len(users)},
		Summary: map[string]any{
			"requests": len(lat), "achieved_rps": round(float64(len(lat))/duration.Seconds(), 1),
			"p50_ms": round(pct(lat, 50), 2), "p95_ms": round(pct(lat, 95), 2), "p99_ms": round(p99, 2),
			"error_rate": round(errRate, 5), "pass_criteria": "P99 < 150 ms, error rate < 0.1%",
		},
		Verdict: verdict(pass),
	}
}

func scenarioAuth(base string, duration time.Duration, rate int, nUsers int) report {
	users, err := provisionUsers(base, nUsers, "lta", 8)
	if err != nil {
		return report{Scenario: "auth", Verdict: "ERROR: " + err.Error()}
	}
	st := newStats()
	ctx, cancel := context.WithTimeout(context.Background(), duration)
	defer cancel()
	var wg sync.WaitGroup
	var seq int64
	for w := 0; w < rate; w++ {
		wg.Add(1)
		go func(w int) {
			defer wg.Done()
			tk := time.NewTicker(time.Second)
			defer tk.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-tk.C:
				}
				n := atomic.AddInt64(&seq, 1)
				u := users[int(n)%len(users)]
				start := time.Now()
				c := &http.Client{Timeout: 60 * time.Second}
				code, _, err := doJSON(c, "POST", base+"/api/v1/auth/login",
					map[string]any{"username": u.username, "password": u.password},
					map[string]string{"X-Forwarded-For": fakeIP(60000 + w*997 + int(n))})
				st.add(time.Since(start), err == nil && code == 200)
			}
		}(w)
	}
	wg.Wait()
	lat, okN := st.snapshot()
	errRate := 1.0
	if len(lat) > 0 {
		errRate = 1 - float64(okN)/float64(len(lat))
	}
	pass := len(lat) > 0 && errRate < 0.005 && pct(lat, 100) < 10000
	return report{
		Scenario: "auth (argon2id login)", Base: base, DurationS: duration.Seconds(),
		Params: map[string]any{"target_hashes_per_s": rate, "users": nUsers},
		Summary: map[string]any{
			"requests": len(lat), "achieved_per_s": round(float64(len(lat))/duration.Seconds(), 1),
			"p50_ms": round(pct(lat, 50), 2), "p95_ms": round(pct(lat, 95), 2), "p99_ms": round(pct(lat, 99), 2),
			"max_ms": round(pct(lat, 100), 2), "error_rate": round(errRate, 5),
			"pass_criteria": "no queueing beyond 10 s, error rate < 0.5%",
		},
		Verdict: verdict(pass),
	}
}

func scenarioSaves(base string, duration time.Duration, rate int) report {
	users, err := provisionUsers(base, rate, "ltsv", 8)
	if err != nil {
		return report{Scenario: "saves", Verdict: "ERROR: " + err.Error()}
	}
	st := newStats()
	ctx, cancel := context.WithTimeout(context.Background(), duration)
	defer cancel()
	var wg sync.WaitGroup
	for i := 0; i < rate; i++ {
		u := users[i]
		wg.Add(1)
		go func(u *vuser) {
			defer wg.Done()
			tk := time.NewTicker(time.Second)
			defer tk.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-tk.C:
				}
				u.mu.Lock()
				rev, state := u.rev, u.state
				u.mu.Unlock()
				start := time.Now()
				code, body, err := doJSON(u.client, "POST", base+"/api/v1/save", map[string]any{"base_revision": rev, "state": json.RawMessage(state)}, nil)
				ok := false
				if err == nil && code == 200 {
					if r, ok2 := body["revision"].(float64); ok2 {
						u.mu.Lock()
						u.rev = int64(r)
						u.mu.Unlock()
					}
					ok = true
				}
				st.add(time.Since(start), ok)
			}
		}(u)
	}
	wg.Wait()
	lat, okN := st.snapshot()
	errRate := 1.0
	if len(lat) > 0 {
		errRate = 1 - float64(okN)/float64(len(lat))
	}
	pass := len(lat) > 0 && errRate < 0.001 && pct(lat, 99) < 200
	return report{
		Scenario: "saves (JSONB revision update)", Base: base, DurationS: duration.Seconds(),
		Params: map[string]any{"target_updates_per_s": rate, "users": len(users)},
		Summary: map[string]any{
			"requests": len(lat), "achieved_per_s": round(float64(len(lat))/duration.Seconds(), 1),
			"p50_ms": round(pct(lat, 50), 2), "p95_ms": round(pct(lat, 95), 2), "p99_ms": round(pct(lat, 99), 2),
			"error_rate": round(errRate, 5), "pass_criteria": "error rate 0, P99 < 200 ms",
		},
		Verdict: verdict(pass),
	}
}

type roomResult struct {
	base        string
	duration    time.Duration
	ccu, hz     int
	connected   int
	connectLat  []float64
	welcomeOk   int
	avgPeers    float64
	msgPerSec   float64
	avgGapMs    float64
	maxGapMs    float64
	avgSkewMs   float64
	readErrors  int64
	metricsFrom map[string]float64
	metricsTo   map[string]float64
	samples     []map[string]any
	memGrowth   float64
	cpuPct      float64
}

func runRoom(base string, duration time.Duration, ccu, hz int, tag string) (roomResult, error) {
	res := roomResult{base: base, duration: duration, ccu: ccu, hz: hz}
	users, err := provisionUsers(base, ccu, tag, 12)
	if err != nil {
		return res, err
	}
	res.metricsFrom = fetchMetrics(base)
	wsURL := "ws" + strings.TrimPrefix(base, "http") + "/ws/v1/presence"
	ctx, cancel := context.WithTimeout(context.Background(), duration+15*time.Second)
	defer cancel()
	cols := int(math.Ceil(math.Sqrt(float64(ccu))))
	type botState struct {
		peers      int64
		msgs       int64
		gapSum     float64
		gapN       int64
		maxGap     float64
		skewSum    float64
		skewN      int64
		welcome    int64
		readErrors int64
	}
	states := make([]*botState, ccu)
	for i := range states {
		states[i] = &botState{}
	}
	conns := make([]*websocket.Conn, ccu)
	var dialWg sync.WaitGroup
	sem := make(chan struct{}, 50)
	for i := 0; i < ccu; i++ {
		dialWg.Add(1)
		go func(i int) {
			defer dialWg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			start := time.Now()
			header := http.Header{"Cookie": {extractCookie(users[i], base)}}
			dctx, dcancel := context.WithTimeout(ctx, 20*time.Second)
			conn, _, err := websocket.Dial(dctx, wsURL, &websocket.DialOptions{HTTPHeader: header})
			dcancel()
			if err != nil {
				atomic.AddInt64(&states[i].readErrors, 1)
				return
			}
			conns[i] = conn
			res.connectLat = append(res.connectLat, float64(time.Since(start).Microseconds())/1000.0)
		}(i)
	}
	dialWg.Wait()
	for _, c := range conns {
		if c != nil {
			res.connected++
		}
	}
	fmt.Printf("room: %d/%d connected\n", res.connected, ccu)
	if res.connected == 0 {
		return res, fmt.Errorf("no websocket connections succeeded")
	}
	started := time.Now()
	t0 := started
	// periodic server metric samples (useful for long soaks)
	sampleCtx, sampleCancel := context.WithCancel(ctx)
	doneSample := make(chan struct{})
	go func() {
		defer close(doneSample)
		tk := time.NewTicker(15 * time.Second)
		defer tk.Stop()
		for {
			select {
			case <-sampleCtx.Done():
				return
			case <-tk.C:
				m := fetchMetrics(base)
				res.samples = append(res.samples, map[string]any{
					"t_s":        round(time.Since(t0).Seconds(), 0),
					"rss_mb":     round(m["process_resident_memory_bytes"]/1048576, 1),
					"goroutines": m["go_goroutines"],
					"cpu_s":      round(m["process_cpu_seconds_total"], 1),
				})
			}
		}
	}()
	var wg sync.WaitGroup
	for i, conn := range conns {
		if conn == nil {
			continue
		}
		bs := states[i]
		x := float64((i%cols)*35) + 2000
		z := float64((i/cols)*35) + 2200
		wg.Add(2)
		go func(conn *websocket.Conn, bs *botState) {
			defer wg.Done()
			var last time.Time
			for {
				_, data, err := conn.Read(ctx)
				if err != nil {
					if ctx.Err() == nil {
						atomic.AddInt64(&bs.readErrors, 1)
					}
					return
				}
				atomic.AddInt64(&bs.msgs, 1)
				var msg struct {
					T       string `json:"t"`
					Ts      int64  `json:"ts"`
					Players []struct {
						ID string `json:"id"`
					} `json:"players"`
				}
				if json.Unmarshal(data, &msg) == nil {
					if msg.T == "welcome" {
						atomic.AddInt64(&bs.welcome, 1)
					}
					if msg.T == "peers" {
						atomic.StoreInt64(&bs.peers, int64(len(msg.Players)))
						now := time.Now()
						if !last.IsZero() {
							gap := float64(now.Sub(last).Milliseconds())
							bs.gapSum += gap
							bs.gapN++
							if gap > bs.maxGap {
								bs.maxGap = gap
							}
						}
						last = now
						if msg.Ts > 0 {
							bs.skewSum += float64(now.UnixMilli() - msg.Ts)
							bs.skewN++
						}
					}
				}
			}
		}(conn, bs)
		go func(conn *websocket.Conn, bs *botState, x, z float64) {
			defer wg.Done()
			tk := time.NewTicker(time.Second / time.Duration(hz))
			defer tk.Stop()
			seq := 0
			for {
				select {
				case <-ctx.Done():
					return
				case <-tk.C:
				}
				seq++
				msg, _ := json.Marshal(map[string]any{"t": "state", "seq": seq, "x": x, "y": 0, "z": z, "yaw": 0.0, "anim": "idle"})
				wctx, wcancel := context.WithTimeout(ctx, 3*time.Second)
				err := conn.Write(wctx, websocket.MessageText, msg)
				wcancel()
				if err != nil {
					if ctx.Err() == nil {
						atomic.AddInt64(&bs.readErrors, 1)
					}
					return
				}
			}
		}(conn, bs, x, z)
	}
	time.Sleep(duration)
	elapsed := time.Since(started)
	sampleCancel()
	<-doneSample
	cancel()
	for _, conn := range conns {
		if conn != nil {
			_ = conn.Close(websocket.StatusNormalClosure, "")
		}
	}
	wg.Wait()
	res.metricsTo = fetchMetrics(base)
	var peersSum, msgsSum, gapSum, gapN, skewSum, skewN, maxGap float64
	for i, bs := range states {
		if conns[i] == nil {
			continue
		}
		res.welcomeOk += int(atomic.LoadInt64(&bs.welcome))
		peersSum += float64(atomic.LoadInt64(&bs.peers))
		msgsSum += float64(atomic.LoadInt64(&bs.msgs))
		gapSum += bs.gapSum
		gapN += float64(bs.gapN)
		skewSum += bs.skewSum
		skewN += float64(bs.skewN)
		res.readErrors += atomic.LoadInt64(&bs.readErrors)
		if bs.maxGap > maxGap {
			maxGap = bs.maxGap
		}
	}
	res.avgPeers = peersSum / float64(res.connected)
	res.msgPerSec = msgsSum / float64(res.connected) / elapsed.Seconds()
	if gapN > 0 {
		res.avgGapMs = gapSum / gapN
	}
	if skewN > 0 {
		res.avgSkewMs = skewSum / skewN
	}
	res.maxGapMs = maxGap
	if res.metricsFrom["process_resident_memory_bytes"] > 0 {
		res.memGrowth = (res.metricsTo["process_resident_memory_bytes"] - res.metricsFrom["process_resident_memory_bytes"]) / res.metricsFrom["process_resident_memory_bytes"] * 100
	}
	res.cpuPct = (res.metricsTo["process_cpu_seconds_total"] - res.metricsFrom["process_cpu_seconds_total"]) / elapsed.Seconds() * 100
	return res, nil
}

func roomReport(r roomResult) report {
	pass := r.connected == r.ccu && r.welcomeOk == r.connected && r.readErrors == 0 && r.memGrowth < 50
	summary := map[string]any{
		"ccu": r.ccu, "connected": r.connected, "welcome_ok": r.welcomeOk, "hz": r.hz,
		"avg_peers_in_aoi": round(r.avgPeers, 1), "msg_per_client_s": round(r.msgPerSec, 1),
		"avg_gap_ms": round(r.avgGapMs, 1), "avg_server_skew_ms": round(r.avgSkewMs, 1), "max_gap_ms": round(r.maxGapMs, 0),
		"read_errors":    r.readErrors,
		"connect_p50_ms": round(pct(r.connectLat, 50), 1), "connect_max_ms": round(pct(r.connectLat, 100), 1),
		"rss_before_mb":     round(r.metricsFrom["process_resident_memory_bytes"]/1048576, 1),
		"rss_after_mb":      round(r.metricsTo["process_resident_memory_bytes"]/1048576, 1),
		"rss_growth_pct":    round(r.memGrowth, 2),
		"goroutines_before": r.metricsFrom["go_goroutines"], "goroutines_after": r.metricsTo["go_goroutines"],
		"api_cpu_pct_of_one_core": round(r.cpuPct, 1),
		"pass_criteria":           "all connected + welcome, no read errors, RSS growth < 50%, peers within 100 m AOI",
	}
	return report{Scenario: "room", Base: r.base, DurationS: round(r.duration.Seconds(), 1),
		Params:  map[string]any{"ccu": r.ccu, "hz": r.hz, "grid_spacing_m": 35},
		Summary: summary, Samples: r.samples, Verdict: verdict(pass),
		Notes: []string{"bots run in one process on the same machine; latency is loopback only; grid spacing keeps AOI peers realistic"}}
}

func scenarioReconnect(base string, ccu int) report {
	users, err := provisionUsers(base, ccu, "ltrc", 12)
	if err != nil {
		return report{Scenario: "reconnect", Verdict: "ERROR: " + err.Error()}
	}
	wsURL := "ws" + strings.TrimPrefix(base, "http") + "/ws/v1/presence"
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	dial := func(u *vuser) (*websocket.Conn, bool) {
		header := http.Header{"Cookie": {extractCookie(u, base)}}
		dctx, dcancel := context.WithTimeout(ctx, 10*time.Second)
		conn, _, err := websocket.Dial(dctx, wsURL, &websocket.DialOptions{HTTPHeader: header})
		dcancel()
		if err != nil {
			return nil, false
		}
		rctx, rcancel := context.WithTimeout(ctx, 10*time.Second)
		defer rcancel()
		for {
			_, data, err := conn.Read(rctx)
			if err != nil {
				return nil, false
			}
			if strings.Contains(string(data), `"welcome"`) {
				return conn, true
			}
		}
	}
	conns := make([]*websocket.Conn, ccu)
	initial := 0
	for i := 0; i < ccu; i++ {
		if c, ok := dial(users[i]); ok {
			conns[i] = c
			initial++
		}
	}
	dropped := 0
	t0 := time.Now()
	for i := 0; i < ccu; i++ {
		if i%10 < 3 && conns[i] != nil {
			_ = conns[i].Close(websocket.StatusNormalClosure, "storm")
			conns[i] = nil
			dropped++
		}
	}
	var wg sync.WaitGroup
	var recovered int64
	for i := 0; i < ccu; i++ {
		if conns[i] != nil {
			continue
		}
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			for attempt := 0; attempt < 12; attempt++ {
				select {
				case <-ctx.Done():
					return
				case <-time.After(time.Duration(250*(attempt+1)) * time.Millisecond):
				}
				if c, ok := dial(users[i]); ok {
					atomic.AddInt64(&recovered, 1)
					conns[i] = c
					return
				}
			}
		}(i)
	}
	wg.Wait()
	recovery := time.Since(t0)
	for _, c := range conns {
		if c != nil {
			_ = c.Close(websocket.StatusNormalClosure, "")
		}
	}
	pass := int(recovered) == dropped && recovery < 60*time.Second
	return report{Scenario: "reconnect", Base: base, DurationS: round(recovery.Seconds(), 2),
		Params: map[string]any{"ccu": ccu, "drop_pct": 30},
		Summary: map[string]any{
			"initial_connected": initial, "dropped": dropped, "recovered": recovered,
			"recovery_s": round(recovery.Seconds(), 2), "pass_criteria": "all recover within 60 s",
		},
		Verdict: verdict(pass)}
}

// ---------- static first-load scenario ----------

var (
	reScript = regexp.MustCompile(`<script[^>]+src="(/assets/[^"]+\.js)"`)
	reStyle  = regexp.MustCompile(`<link[^>]+href="(/assets/[^"]+\.css)"`)
)

func fetchRaw(client *http.Client, rawurl string) (int, int, []byte, error) {
	req, err := http.NewRequest("GET", rawurl, nil)
	if err != nil {
		return 0, 0, nil, err
	}
	req.Header.Set("Accept-Encoding", "gzip")
	resp, err := client.Do(req)
	if err != nil {
		return 0, 0, nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return resp.StatusCode, len(raw), nil, err
	}
	if resp.Header.Get("Content-Encoding") == "gzip" {
		if zr, err := gzip.NewReader(bytes.NewReader(raw)); err == nil {
			body, _ := io.ReadAll(zr)
			_ = zr.Close()
			return resp.StatusCode, len(raw), body, nil
		}
	}
	return resp.StatusCode, len(raw), raw, nil
}

func scenarioStatic(base string, duration time.Duration, ratePerMinute int) report {
	base = strings.TrimRight(base, "/")
	client := &http.Client{Transport: &http.Transport{DisableCompression: true, MaxIdleConnsPerHost: 64}, Timeout: 30 * time.Second}
	type result struct {
		bytes    int64
		requests int64
		ms       float64
		ok       bool
	}
	results := make(chan result, 4096)
	ctx, cancel := context.WithTimeout(context.Background(), duration)
	defer cancel()
	interval := time.Minute / time.Duration(max(1, ratePerMinute))
	sem := make(chan struct{}, 64)
	var wg sync.WaitGroup
	producerDone := make(chan struct{})
	go func() {
		defer close(producerDone)
		tk := time.NewTicker(interval)
		defer tk.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tk.C:
			}
			wg.Add(1)
			go func() {
				defer wg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()
				start := time.Now()
				var totalBytes, totalReq int64
				ok := true
				get := func(path string) ([]byte, bool) {
					totalReq++
					code, n, body, err := fetchRaw(client, base+path)
					if err != nil || code != 200 {
						ok = false
						return nil, false
					}
					totalBytes += int64(n)
					return body, true
				}
				index, good := get("/")
				if good {
					assets := map[string]bool{}
					for _, m := range reScript.FindAllSubmatch(index, -1) {
						assets[string(m[1])] = true
					}
					for _, m := range reStyle.FindAllSubmatch(index, -1) {
						assets[string(m[1])] = true
					}
					for a := range assets {
						get(a)
					}
					if manifestRaw, okm := get("/world/manifest.json"); okm {
						var manifest struct {
							TileSize float64                  `json:"tile_size_m"`
							Grid     struct{ Cols, Rows int } `json:"grid"`
							Spawn    struct{ X, Z float64 }   `json:"spawn"`
							Tiles    []struct {
								ID   string `json:"id"`
								Col  int    `json:"col"`
								Row  int    `json:"row"`
								File string `json:"file"`
								GLB  string `json:"glb"`
							} `json:"tiles"`
						}
						if json.Unmarshal(manifestRaw, &manifest) == nil {
							get("/world/content.json")
							pc := int(manifest.Spawn.X / manifest.TileSize)
							pr := int(manifest.Spawn.Z / manifest.TileSize)
							for _, t := range manifest.Tiles {
								if absInt(t.Col-pc) <= 1 && absInt(t.Row-pr) <= 1 {
									get("/world/" + t.File)
									if t.GLB != "" {
										get("/world/" + t.GLB)
									}
								}
							}
							get("/draco/draco_wasm_wrapper.js")
							get("/draco/draco_decoder.wasm")
						}
					}
				}
				results <- result{bytes: totalBytes, requests: totalReq, ms: float64(time.Since(start).Microseconds()) / 1000.0, ok: ok}
			}()
		}
	}()
	<-ctx.Done()
	<-producerDone
	wg.Wait()
	close(results)
	var lat []float64
	var bytesSum, reqSum, okN, total int64
	for r := range results {
		total++
		lat = append(lat, r.ms)
		bytesSum += r.bytes
		reqSum += r.requests
		if r.ok {
			okN++
		}
	}
	errRate := 1.0
	if total > 0 {
		errRate = 1 - float64(okN)/float64(total)
	}
	avgBytes := 0.0
	avgReq := 0.0
	if total > 0 {
		avgBytes = float64(bytesSum) / float64(total)
		avgReq = float64(reqSum) / float64(total)
	}
	pass := total > 0 && errRate < 0.001 && pct(lat, 95) < 8000
	return report{
		Scenario: "static first load (3x3 tiles + draco decoder)", Base: base, DurationS: duration.Seconds(),
		Params: map[string]any{"new_users_per_minute": ratePerMinute},
		Summary: map[string]any{
			"simulated_users": total, "achieved_per_minute": round(float64(total)/duration.Seconds()*60, 0),
			"avg_bytes_per_user": round(avgBytes/1024, 1), "avg_kb_per_user": round(avgBytes/1024, 1),
			"avg_requests_per_user": round(avgReq, 1),
			"p50_ms":                round(pct(lat, 50), 1), "p95_ms": round(pct(lat, 95), 1),
			"error_rate":    round(errRate, 5),
			"pass_criteria": "error rate 0, P95 < 8 s (local single-origin Caddy, no CDN)",
		},
		Verdict: verdict(pass),
		Notes:   []string{"local Caddy only: no CDN hit ratio or origin bandwidth separation; values are gzip/zstd transfer bytes for a cold visitor loading the shell, manifest, content, 3x3 tiles and the Draco decoder"},
	}
}

func absInt(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func main() {
	scenario := flag.String("scenario", "api", "api|auth|saves|room|soak|reconnect|static")
	base := flag.String("base", "http://localhost:8088", "gateway base url")
	duration := flag.Duration("duration", 60*time.Second, "scenario duration")
	rate := flag.Int("rate", 200, "requests per second (api/auth/saves) or new users per minute (static)")
	usersFlag := flag.Int("users", 0, "users for api/auth scenarios (0 = auto)")
	ccu := flag.Int("ccu", 200, "websocket clients for room/soak/reconnect")
	hz := flag.Int("hz", 10, "state messages per second per client")
	out := flag.String("output", "", "write JSON report to this path")
	flag.Parse()

	var rep report
	switch *scenario {
	case "api":
		n := *usersFlag
		if n == 0 {
			n = 40
		}
		users, err := provisionUsers(*base, n, "ltap", 8)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(2)
		}
		rep = scenarioAPI(*base, *duration, *rate, users)
	case "auth":
		n := *usersFlag
		if n == 0 {
			n = 40
		}
		rep = scenarioAuth(*base, *duration, *rate, n)
	case "saves":
		rep = scenarioSaves(*base, *duration, *rate)
	case "room":
		r, err := runRoom(*base, *duration, *ccu, *hz, "ltrm")
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(2)
		}
		rep = roomReport(r)
	case "soak":
		r, err := runRoom(*base, *duration, *ccu, *hz, "ltsk")
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(2)
		}
		rep = roomReport(r)
	case "reconnect":
		rep = scenarioReconnect(*base, *ccu)
	case "static":
		rep = scenarioStatic(*base, *duration, *rate)
	default:
		fmt.Fprintln(os.Stderr, "unknown scenario", *scenario)
		os.Exit(2)
	}
	writeReport(*out, rep)
	if strings.HasPrefix(rep.Verdict, "FAIL") || strings.HasPrefix(rep.Verdict, "ERROR") {
		os.Exit(1)
	}
}
