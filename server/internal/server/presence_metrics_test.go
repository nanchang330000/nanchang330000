package server

import (
	"bufio"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/prometheus/client_golang/prometheus/promhttp"
)

func presenceMetric(t *testing.T, name string) float64 {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/metrics", nil)
	rec := httptest.NewRecorder()
	promhttp.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("/metrics status = %d, want 200", rec.Code)
	}
	scanner := bufio.NewScanner(rec.Body)
	for scanner.Scan() {
		line := scanner.Text()
		if strings.HasPrefix(line, name+" ") {
			v, err := strconv.ParseFloat(strings.TrimSpace(strings.TrimPrefix(line, name)), 64)
			if err != nil {
				t.Fatalf("parse %s: %v", line, err)
			}
			return v
		}
	}
	t.Fatalf("metric %s not found in /metrics output", name)
	return 0
}

func TestPresenceTrySendCountsDroppedFrames(t *testing.T) {
	const metric = "nanchang_presence_send_dropped_total"
	before := presenceMetric(t, metric)

	c := &presenceClient{send: make(chan []byte, 1)}
	c.trySend([]byte("first"))
	c.trySend([]byte("overflow"))

	if got := presenceMetric(t, metric); got != before+1 {
		t.Fatalf("dropped frames counter = %v, want %v", got, before+1)
	}
	select {
	case msg := <-c.send:
		if string(msg) != "first" {
			t.Fatalf("queued frame = %q, want first", msg)
		}
	default:
		t.Fatal("expected the first frame to stay queued")
	}
}
