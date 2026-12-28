//go:build integration

package server

import "testing"

// Both shop purchases and admin rollbacks append save revisions; like normal
// saves they must trim history to the newest 20 rows.
func TestIntegrationSaveRevisionRetention(t *testing.T) {
	env := newTestEnv(t)
	c := env.newClient(t)
	r := env.register(t, c, "rev_retain_01", "版本保留", "10.12.0.1", nil)
	mustStatus(t, "register", r, 201)
	profile := r.body["profile"].(map[string]any)
	accountID := profile["account"].(map[string]any)["id"].(string)

	// Seed enough balance for repeated decor purchases.
	if _, err := env.pool.Exec(env.ctx, `UPDATE wallets SET balance = 100000 WHERE resident_id = $1`, accountID); err != nil {
		t.Fatalf("seed wallet: %v", err)
	}
	// Buy different decor items in a loop using direct repeated purchases of the cheapest item;
	// already-owned items do not create a new revision, so alternate among decor items.
	decor := []string{}
	for _, item := range env.pack.Shop {
		if item.Kind == "decor" {
			decor = append(decor, item.ItemID)
		}
	}
	if len(decor) == 0 {
		t.Fatal("no decor shop items")
	}
	for i := 0; i < 24; i++ {
		res := env.call(t, c, "POST", "/api/v1/shop/purchase", map[string]any{"item_id": decor[i%len(decor)]}, nil)
		if res.status != 200 {
			// Some content decor may be owned by default; skip those responses.
			if res.status != 409 {
				t.Fatalf("purchase %d (%s) = %d %s", i, decor[i%len(decor)], res.status, res.raw)
			}
		}
	}

	countRevisions := func() int {
		var n int
		if err := env.pool.QueryRow(env.ctx, `SELECT count(*) FROM save_revisions WHERE resident_id = $1`, accountID).Scan(&n); err != nil {
			t.Fatalf("count revisions: %v", err)
		}
		return n
	}
	if n := countRevisions(); n > 20 {
		t.Fatalf("revisions after purchases = %d, want <= 20", n)
	}

	// Repeated admin rollbacks also append revisions and must keep the cap.
	admin := env.newClient(t)
	mustStatus(t, "admin login", env.call(t, admin, "POST", "/admin/api/v1/auth/login", map[string]any{
		"username": "admin", "password": "Admin12345",
	}, nil), 200)
	for i := 0; i < 24; i++ {
		res := env.call(t, admin, "POST", "/admin/api/v1/players/"+accountID+"/rollback", map[string]any{"revision": 1}, nil)
		if i > 0 && res.status != 200 {
			// Once revision 1 ages out of the newest 20 window, rollback should 404.
			if res.status == 404 {
				break
			}
			t.Fatalf("rollback %d = %d %s", i, res.status, res.raw)
		}
	}
	if n := countRevisions(); n > 20 {
		t.Fatalf("revisions after rollbacks = %d, want <= 20", n)
	}
}
