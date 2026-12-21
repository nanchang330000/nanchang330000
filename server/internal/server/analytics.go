package server

import (
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
)

type analyticsEventIn struct {
	EventID  string          `json:"event_id"`
	Name     string          `json:"name"`
	AnonID   string          `json:"anon_id"`
	ClientTS json.RawMessage `json:"client_ts"`
	Props    map[string]any  `json:"props"`
}

type analyticsIn struct {
	AnonID string             `json:"anon_id"`
	Events []analyticsEventIn `json:"events"`
}

func parseClientTS(raw json.RawMessage) time.Time {
	now := time.Now()
	if len(raw) == 0 {
		return now
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		if t, err := time.Parse(time.RFC3339, s); err == nil {
			return t
		}
		if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
			return t
		}
	}
	var n int64
	if json.Unmarshal(raw, &n) == nil {
		if n > 1e12 {
			return time.UnixMilli(n)
		}
		if n > 0 {
			return time.Unix(n, 0)
		}
	}
	return now
}

func (s *Server) handleAnalyticsEvents(c *gin.Context) {
	ctx := c.Request.Context()
	if !s.allow(ctx, "analytics:"+c.ClientIP(), 600, time.Minute) {
		fail(c, 429, "rate_limited", "上报过于频繁")
		return
	}
	var req analyticsIn
	if !bindJSON(c, &req) {
		return
	}
	if len(req.Events) == 0 || len(req.Events) > 20 {
		fail(c, 400, "invalid_param", "每批事件数量需为 1 至 20 条")
		return
	}
	rid := residentID(c)
	var ridPtr *string
	if rid != "" {
		ridPtr = &rid
	}
	accepted, duplicates := 0, 0
	for _, ev := range req.Events {
		if ev.EventID == "" || ev.Name == "" || len(ev.EventID) > 80 || len(ev.Name) > 64 {
			fail(c, 400, "invalid_param", "事件缺少 event_id 或 name")
			return
		}
		anon := ev.AnonID
		if anon == "" {
			anon = req.AnonID
		}
		props, _ := json.Marshal(ev.Props)
		if len(props) == 0 || string(props) == "null" {
			props = []byte("{}")
		}
		tag, err := s.db.Exec(ctx, `INSERT INTO analytics_events (event_id, name, anon_id, resident_id, source, props, client_ts, server_ts)
			VALUES ($1, $2, $3, $4, 'client', $5, $6, now()) ON CONFLICT (event_id) DO NOTHING`,
			ev.EventID, ev.Name, nullable(truncate(anon, 64)), ridPtr, props, parseClientTS(ev.ClientTS))
		if err != nil {
			failErr(c, err)
			return
		}
		if tag.RowsAffected() > 0 {
			accepted++
		} else {
			duplicates++
		}
	}
	c.JSON(http.StatusOK, gin.H{"accepted": accepted, "duplicates": duplicates})
}

var _ = strconv.Itoa
