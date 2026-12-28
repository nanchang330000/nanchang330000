package server

import (
	"fmt"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"online-nanchang/server/internal/content"
)

// eventWindow resolves an event's start and end for the CST day containing now.
func eventWindow(ev content.Event, now time.Time) (start, end time.Time, ok bool) {
	var hh, mm int
	if _, err := fmt.Sscanf(ev.Start, "%d:%d", &hh, &mm); err != nil {
		return time.Time{}, time.Time{}, false
	}
	lt := now.In(cst)
	start = time.Date(lt.Year(), lt.Month(), lt.Day(), hh, mm, 0, 0, cst)
	end = start.Add(time.Duration(ev.DurationS) * time.Second)
	weekday := lt.Weekday()
	dayNames := map[time.Weekday]string{
		time.Monday: "mon", time.Tuesday: "tue", time.Wednesday: "wed", time.Thursday: "thu",
		time.Friday: "fri", time.Saturday: "sat", time.Sunday: "sun",
	}
	dayMatches := false
	for _, d := range ev.Days {
		if d == dayNames[weekday] {
			dayMatches = true
			break
		}
	}
	if !dayMatches {
		monthDay := lt.Format("01-02")
		for _, d := range ev.Dates {
			if d == monthDay {
				dayMatches = true
				break
			}
		}
	}
	return start, end, dayMatches
}

// eventActiveWindow resolves whether now falls inside the event's occurrence,
// including the tail of a previous-day occurrence that runs past midnight.
// The returned start/end belong to the active occurrence so callers can key
// attendance by the occurrence's start date.
func eventActiveWindow(ev content.Event, now time.Time) (start, end time.Time, active bool) {
	start, end, dayOK := eventWindow(ev, now)
	if dayOK && !now.Before(start) && !now.After(end) {
		return start, end, true
	}
	prevStart, prevEnd, prevDayOK := eventWindow(ev, now.AddDate(0, 0, -1))
	// Strictly before prevEnd keeps an event that ends exactly at midnight from
	// leaking into the next calendar day's date rule.
	if prevDayOK && !now.Before(prevStart) && now.Before(prevEnd) {
		return prevStart, prevEnd, true
	}
	return start, end, false
}

func eventActive(ev content.Event, now time.Time) bool {
	_, _, active := eventActiveWindow(ev, now)
	return active
}

// handleEventAttend serves POST /events/:event_id/attend. The path accepts a
// full event id, or the short kind key ("fountain", "fireworks").
func (s *Server) handleEventAttend(c *gin.Context) {
	key := c.Param("event_id")
	if ev, ok := s.content.Event(key); ok {
		s.attendEvent(c, ev.ID)
		return
	}
	now := time.Now()
	var first *content.Event
	for i := range s.content.Events {
		ev := &s.content.Events[i]
		if ev.Kind != key {
			continue
		}
		if first == nil {
			first = ev
		}
		if eventActive(*ev, now) {
			s.attendEvent(c, ev.ID)
			return
		}
	}
	if first != nil {
		s.attendEvent(c, first.ID)
		return
	}
	fail(c, 404, "not_found", "活动不存在")
}

func (s *Server) attendEvent(c *gin.Context, eventID string) {
	ctx := c.Request.Context()
	rid := residentID(c)
	ev, ok := s.content.Event(eventID)
	if !ok {
		failErr(c, fmt.Errorf("missing event %s", eventID))
		return
	}
	if ev.Kind != "fountain" && ev.Kind != "fireworks" {
		fail(c, 400, "invalid_param", "该活动不需要到场打卡")
		return
	}
	if ev.Flag != "" && !s.flagBool(ctx, ev.Flag) {
		fail(c, 403, "forbidden", ev.Name+"暂未开启")
		return
	}
	now := time.Now()
	start, _, active := eventActiveWindow(ev, now)
	if !active {
		fail(c, 409, "event_not_active", ev.Name+"还没开始，请在活动时段再来")
		return
	}
	dateStr := start.In(cst).Format("2006-01-02")
	s.idempotent(c, func() (int, any) {
		reqID := c.GetString("request_id")
		tx, err := s.db.Begin(ctx)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		defer tx.Rollback(ctx)
		tag, err := tx.Exec(ctx, `INSERT INTO event_attendances (resident_id, event_id, event_date)
			VALUES ($1, $2, $3) ON CONFLICT (resident_id, event_id, event_date) DO NOTHING`, rid, ev.ID, dateStr)
		if err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		granted := tag.RowsAffected() > 0
		reward := 0
		stampGranted := false
		titleID := ""
		questCompleted := ""
		if granted {
			reason := "event_attendance"
			trackName := "event_attended"
			if ev.Kind == "fountain" {
				reason = "fountain_attendance"
				trackName = "fountain_attended"
			}
			if ev.Reward > 0 {
				if _, err := s.grantCoinsTx(ctx, tx, rid, ev.Reward, reason, "event", ev.ID+":"+dateStr); err != nil {
					return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
				}
				reward += ev.Reward
			}
			s.track(ctx, tx, trackName, "", &rid, map[string]any{"event_id": ev.ID, "reward": ev.Reward})
			if ev.Kind == "fountain" {
				if st, ok := s.content.Stamp("stamp_qiushui"); ok && st.UnlockedInMVP {
					res, err := s.grantStampTx(ctx, tx, rid, "stamp_qiushui", "arrive")
					if err != nil {
						return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
					}
					stampGranted = res.Granted
					reward += res.Reward
					titleID = res.TitleID
					if len(res.QuestsComplete) > 0 {
						questCompleted = res.QuestsComplete[0]
					}
				}
			}
		}
		bal, _ := s.walletBalanceTx(ctx, tx, rid)
		if err := tx.Commit(ctx); err != nil {
			return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
		}
		out := gin.H{"granted": granted, "reward": reward, "wallet": gin.H{"balance": bal}, "stamp_granted": stampGranted}
		if titleID != "" {
			out["title_id"] = titleID
		}
		if questCompleted != "" {
			out["quest_completed"] = questCompleted
		}
		return http.StatusOK, out
	})
}
