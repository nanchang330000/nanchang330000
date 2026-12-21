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
	for _, d := range ev.Days {
		if d == dayNames[weekday] {
			return start, end, true
		}
	}
	return start, end, false
}

func eventActive(ev content.Event, now time.Time) bool {
	start, end, dayOK := eventWindow(ev, now)
	return dayOK && !now.Before(start) && !now.After(end)
}

func (s *Server) handleFountainAttend(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	if !s.flagBool(ctx, "fountain_event_enabled") {
		fail(c, 403, "forbidden", "喷泉活动暂未开启")
		return
	}
	ev, ok := s.content.Event("ev_fountain_daily")
	if !ok {
		failErr(c, fmt.Errorf("missing fountain event"))
		return
	}
	now := time.Now()
	start, _, dayOK := eventWindow(ev, now)
	if !dayOK || !eventActive(ev, now) {
		fail(c, 409, "event_not_active", "喷泉还没开始，每日 19:30 至 19:40 再来")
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
			if _, err := s.grantCoinsTx(ctx, tx, rid, ev.Reward, "fountain_attendance", "event", ev.ID+":"+dateStr); err != nil {
				return 500, gin.H{"code": "internal", "message": "服务暂时不可用", "request_id": reqID}
			}
			reward += ev.Reward
			s.track(ctx, tx, "fountain_attended", "", &rid, map[string]any{"reward": ev.Reward})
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
