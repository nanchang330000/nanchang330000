package server

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

type couponClaimRow struct {
	SourcePass string
	Claimed    bool
}

func (s *Server) handlePasses(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	ownedPasses := map[string]bool{}
	couponWallet := map[string]couponClaimRow{}
	if rid != "" {
		rows, err := s.db.Query(ctx, `SELECT pass_id FROM pass_purchases WHERE resident_id = $1`, rid)
		if err != nil {
			failErr(c, err)
			return
		}
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				ownedPasses[id] = true
			}
		}
		rows.Close()
		rows, err = s.db.Query(ctx, `SELECT coupon_id, source_pass, claimed_at IS NOT NULL FROM coupon_wallets WHERE resident_id = $1`, rid)
		if err != nil {
			failErr(c, err)
			return
		}
		for rows.Next() {
			var cid, src string
			var claimed bool
			if rows.Scan(&cid, &src, &claimed) == nil {
				couponWallet[cid] = couponClaimRow{SourcePass: src, Claimed: claimed}
			}
		}
		rows.Close()
	}
	couponsFlat := make([]gin.H, 0, len(s.content.MerchantCoupons))
	couponViews := map[string]gin.H{}
	for _, cp := range s.content.MerchantCoupons {
		w, owned := couponWallet[cp.ID]
		view := gin.H{
			"id": cp.ID, "name": cp.Name, "merchant": cp.Merchant, "intro": cp.Intro, "reward": cp.Reward,
			"owned": owned, "claimed": w.Claimed, "source_pass": w.SourcePass,
		}
		couponViews[cp.ID] = view
		couponsFlat = append(couponsFlat, view)
	}
	passes := make([]gin.H, 0, len(s.content.TourismPasses))
	for _, tp := range s.content.TourismPasses {
		items := make([]gin.H, 0, len(tp.Coupons))
		for _, cid := range tp.Coupons {
			if v, ok := couponViews[cid]; ok {
				items = append(items, v)
			}
		}
		passes = append(passes, gin.H{
			"id": tp.ID, "name": tp.Name, "intro": tp.Intro, "price": tp.Price,
			"coupons": items, "owned": ownedPasses[tp.ID],
		})
	}
	c.JSON(http.StatusOK, gin.H{"passes": passes, "coupons": couponsFlat})
}

func (s *Server) handlePurchasePass(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	passID := c.Param("id")
	tp, ok := s.content.TourismPassByID(passID)
	if !ok {
		fail(c, 404, "not_found", "套票不存在")
		return
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	// Serialize purchases per resident so concurrent buys of the same pass see
	// the first commit through the owned check below instead of failing on the
	// pass_purchases unique key.
	var lockedBalance int
	if err := tx.QueryRow(ctx, `SELECT balance FROM wallets WHERE resident_id = $1 FOR UPDATE`, rid).Scan(&lockedBalance); err != nil {
		failErr(c, err)
		return
	}
	var owned bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pass_purchases WHERE resident_id = $1 AND pass_id = $2)`, rid, passID).Scan(&owned); err != nil {
		failErr(c, err)
		return
	}
	if owned {
		bal, _ := s.walletBalanceTx(ctx, tx, rid)
		_ = tx.Commit(ctx)
		c.JSON(http.StatusOK, gin.H{"pass_id": passID, "duplicate": true, "coupons_added": []string{}, "wallet": gin.H{"balance": bal}})
		return
	}
	bal, err := s.grantCoinsTx(ctx, tx, rid, -tp.Price, "pass_purchase", "pass", passID)
	if errors.Is(err, errInsufficientFunds) {
		fail(c, 409, "insufficient_funds", "洪城币不足")
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO pass_purchases (resident_id, pass_id) VALUES ($1, $2)`, rid, passID); err != nil {
		failErr(c, err)
		return
	}
	added := []string{}
	for _, cid := range tp.Coupons {
		tag, err := tx.Exec(ctx, `INSERT INTO coupon_wallets (resident_id, coupon_id, source_pass) VALUES ($1, $2, $3)
			ON CONFLICT (resident_id, coupon_id) DO NOTHING`, rid, cid, passID)
		if err != nil {
			failErr(c, err)
			return
		}
		if tag.RowsAffected() > 0 {
			added = append(added, cid)
		}
	}
	s.track(ctx, tx, "pass_purchased", "", &rid, map[string]any{"pass_id": passID, "price": tp.Price})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"pass_id": passID, "duplicate": false, "coupons_added": added, "wallet": gin.H{"balance": bal}})
}

func (s *Server) handleClaimCoupon(c *gin.Context) {
	ctx := c.Request.Context()
	rid := residentID(c)
	couponID := c.Param("id")
	cp, ok := s.content.MerchantCouponByID(couponID)
	if !ok {
		fail(c, 404, "not_found", "商户券不存在")
		return
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	var claimed bool
	err = tx.QueryRow(ctx, `SELECT claimed_at IS NOT NULL FROM coupon_wallets WHERE resident_id = $1 AND coupon_id = $2 FOR UPDATE`, rid, couponID).Scan(&claimed)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(c, 403, "coupon_not_owned", "还没有这张商户券，先购买对应套票")
		return
	}
	if err != nil {
		failErr(c, err)
		return
	}
	if claimed {
		fail(c, 409, "already_claimed", "这张商户券已经兑换过了")
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE coupon_wallets SET claimed_at = now() WHERE resident_id = $1 AND coupon_id = $2`, rid, couponID); err != nil {
		failErr(c, err)
		return
	}
	bal, err := s.grantCoinsTx(ctx, tx, rid, cp.Reward, "coupon_redeem", "coupon", couponID)
	if err != nil {
		failErr(c, err)
		return
	}
	s.track(ctx, tx, "coupon_redeemed", "", &rid, map[string]any{"coupon_id": couponID, "merchant": cp.Merchant, "reward": cp.Reward})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"coupon_id": couponID, "claimed": true, "reward": cp.Reward, "wallet": gin.H{"balance": bal}})
}
