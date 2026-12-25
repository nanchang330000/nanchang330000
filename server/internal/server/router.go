package server

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

func (s *Server) requestID() gin.HandlerFunc {
	return func(c *gin.Context) {
		id := c.GetHeader("X-Request-Id")
		if id == "" {
			id = newID()
		}
		c.Set("request_id", id)
		c.Header("X-Request-Id", id)
		c.Next()
	}
}

func (s *Server) accessLog() gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		c.Next()
		s.logf("http", "method", c.Request.Method, "path", c.FullPath(), "status", c.Writer.Status(),
			"ms", time.Since(start).Milliseconds(), "request_id", c.GetString("request_id"))
	}
}

// Router wires every MVP endpoint. Paths match docs/product/03-数据与接口契约.md.
func (s *Server) Router() *gin.Engine {
	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(s.requestID())
	r.Use(s.accessLog())
	r.Use(bodyLimit(maxRequestBodyBytes))
	r.Use(s.originGuard)

	r.GET("/healthz", s.handleHealthz)
	r.GET("/metrics", gin.WrapH(promhttp.Handler()))

	api := r.Group("/api/v1", s.maintenanceGate)
	{
		api.GET("/meta", s.handleMeta)
		api.POST("/guest", s.handleGuest)

		api.POST("/auth/register", s.handleRegister)
		api.POST("/auth/login", s.handleLogin)
		api.POST("/auth/logout", s.requireResident, s.handleLogout)

		api.GET("/me", s.requireResident, s.handleMe)
		api.POST("/save", s.requireResident, s.handleSave)

		api.POST("/quests/:quest_id/complete", s.requireResident, s.handleQuestComplete)
		api.GET("/daily", s.requireResident, s.handleDailyStatus)
		api.POST("/daily/checkin", s.requireResident, s.handleDailyCheckin)
		api.POST("/daily/commissions/:id/claim", s.requireResident, s.handleDailyCommissionClaim)

		api.POST("/minigame/sessions", s.requireResident, s.handleMinigameSession)
		api.POST("/minigame/sessions/:id/submit", s.requireResident, s.handleMinigameSubmit)
		api.GET("/fishing/collection", s.requireResident, s.handleFishingCollection)

		api.GET("/leaderboards", s.optionalResident, s.handleLeaderboards)
		api.GET("/league/current", s.optionalResident, s.handleLeagueCurrent)
		api.GET("/passes", s.optionalResident, s.handlePasses)
		api.POST("/passes/:id/purchase", s.requireResident, s.handlePurchasePass)
		api.POST("/passes/coupons/:id/claim", s.requireResident, s.handleClaimCoupon)

		api.GET("/suburban/routes", s.optionalResident, s.handleSuburbanRoutes)
		api.POST("/suburban/routes/:id/visit", s.requireResident, s.handleSuburbanVisit)
		api.GET("/creator/feed", s.optionalResident, s.handleCreatorFeed)
		api.GET("/creator/submissions", s.requireResident, s.handleCreatorMine)
		api.POST("/creator/submissions", s.requireResident, s.handleCreatorSubmit)

		api.POST("/stamps/:stamp_id", s.requireResident, s.handleStampGrant)
		api.POST("/landmarks/tengwangge/poem", s.requireResident, s.handlePoem)

		api.POST("/metro/rides", s.requireResident, s.handleMetroRideStart)
		api.POST("/metro/rides/:id/complete", s.requireResident, s.handleMetroRideComplete)

		api.POST("/events/:event_id/attend", s.requireResident, s.handleEventAttend)
		api.POST("/cruises/rides", s.requireResident, s.handleCruiseStart)
		api.POST("/cruises/rides/:id/complete", s.requireResident, s.handleCruiseComplete)
		api.POST("/alumni/checkins", s.requireResident, s.handleAlumniCheckin)
		api.POST("/journal/discoveries", s.requireResident, s.handleJournalDiscover)

		api.POST("/shop/purchase", s.requireResident, s.handlePurchase)
		api.POST("/teleport", s.requireResident, s.handleTeleport)

		api.POST("/reports", s.requireResident, s.handleReport)

		api.GET("/mail", s.requireResident, s.handleMails)
		api.POST("/mail/:id/claim", s.requireResident, s.handleMailClaim)
		api.GET("/world/current", s.optionalResident, s.handleWorldCurrent)

		api.GET("/social/overview", s.requireResident, s.handleSocialOverview)
		api.POST("/social/friends/requests", s.requireResident, s.handleFriendRequest)
		api.POST("/social/friends/requests/:id/respond", s.requireResident, s.handleFriendRespond)
		api.DELETE("/social/friends/:id", s.requireResident, s.handleFriendDelete)
		api.GET("/social/messages", s.requireResident, s.handleSocialMessages)
		api.POST("/social/messages", s.requireResident, s.handleSocialSendMessage)
		api.POST("/social/rides", s.requireResident, s.handleRideInvite)
		api.POST("/social/rides/:id/respond", s.requireResident, s.handleRideRespond)
		api.POST("/social/rides/:id/end", s.requireResident, s.handleRideEnd)

		api.POST("/analytics/events", s.optionalResident, s.handleAnalyticsEvents)
		api.POST("/client-errors", s.optionalResident, s.handleClientError)
	}

	r.GET("/ws/v1/presence", s.optionalResident, s.handlePresence)

	admin := r.Group("/admin/api/v1")
	{
		admin.POST("/auth/login", s.handleAdminLogin)
		admin.POST("/auth/logout", s.requireAdmin, s.handleAdminLogout)

		admin.GET("/reports", s.requireAdmin, s.handleAdminReports)
		admin.POST("/reports/:id/resolve", s.requireAdmin, s.handleAdminResolveReport)

		admin.GET("/moderation/words", s.requireAdmin, s.handleAdminModerationWords)
		admin.PUT("/moderation/words", s.requireAdmin, s.handleAdminUpdateModerationWords)
		admin.GET("/chat/recent", s.requireAdmin, s.handleAdminRecentChat)

		admin.GET("/players", s.requireAdmin, s.handleAdminPlayers)
		admin.GET("/players/:resident_id", s.requireAdmin, s.handleAdminPlayerDetail)
		admin.POST("/players/:resident_id/sanctions", s.requireAdmin, s.handleAdminSanction)
		admin.POST("/players/:resident_id/sanctions/:sid/lift", s.requireAdmin, s.handleAdminLiftSanction)
		admin.POST("/players/:resident_id/rollback", s.requireAdmin, s.handleAdminRollback)

		admin.GET("/flags", s.requireAdmin, s.handleAdminFlags)
		admin.PUT("/flags/:key", s.requireAdmin, s.handleAdminSetFlag)

		admin.GET("/announcements", s.requireAdmin, s.handleAdminAnnouncements)
		admin.POST("/announcements", s.requireAdmin, s.handleAdminCreateAnnouncement)
		admin.PATCH("/announcements/:id", s.requireAdmin, s.handleAdminUpdateAnnouncement)

		admin.GET("/errors", s.requireAdmin, s.handleAdminErrors)
		admin.GET("/invites", s.requireAdmin, s.handleAdminInvites)
		admin.POST("/invites", s.requireAdmin, s.handleAdminCreateInvite)
		admin.DELETE("/invites/:code", s.requireAdmin, s.handleAdminDeleteInvite)

		admin.GET("/metrics/gates", s.requireAdmin, s.handleAdminGates)

		admin.GET("/ops/settings", s.requireAdmin, s.handleAdminOpsSettings)
		admin.PUT("/ops/settings", s.requireAdmin, s.handleAdminUpdateOpsSettings)
		admin.GET("/mails", s.requireAdmin, s.handleAdminMails)
		admin.POST("/mails", s.requireAdmin, s.handleAdminCreateMail)
		admin.GET("/world/commands", s.requireAdmin, s.handleAdminWorldCommands)
		admin.POST("/world/commands", s.requireAdmin, s.handleAdminCreateWorldCommand)
		admin.GET("/seasons", s.requireAdmin, s.handleAdminSeasons)
		admin.POST("/seasons", s.requireAdmin, s.handleAdminCreateSeason)
		admin.POST("/seasons/:id/end", s.requireAdmin, s.handleAdminEndSeason)
		admin.GET("/creator/submissions", s.requireAdmin, s.handleAdminCreatorSubmissions)
		admin.POST("/creator/submissions/:id/review", s.requireAdmin, s.handleAdminReviewSubmission)
	}

	r.NoRoute(func(c *gin.Context) {
		fail(c, 404, "not_found", "接口不存在")
	})
	return r
}
