//go:build integration

package server

import "testing"

// Rolling back a save must also resync the denormalized residents.uniform_id
// so alumni boards and presence show the uniform of the restored revision.
func TestIntegrationAdminRollbackSyncsUniform(t *testing.T) {
	env := newTestEnv(t)
	c := env.newClient(t)
	r := env.register(t, c, "rollback_01", "回滚测试", "10.10.0.1", nil)
	mustStatus(t, "register", r, 201)
	profile := r.body["profile"].(map[string]any)
	accountID := profile["account"].(map[string]any)["id"].(string)
	save := profile["save"].(map[string]any)
	baseState := save["state"].(map[string]any)

	if len(env.pack.Uniforms) < 2 {
		t.Fatal("need at least two uniforms")
	}
	u1 := env.pack.Uniforms[0].ID
	u2 := env.pack.Uniforms[1].ID

	postSave := func(rev float64, uniformID string) float64 {
		state := map[string]any{}
		for k, v := range baseState {
			state[k] = v
		}
		inv := map[string]any{}
		for k, v := range baseState["inventory"].(map[string]any) {
			inv[k] = v
		}
		inv["uniforms"] = []any{u1, u2}
		inv["active_uniform"] = uniformID
		state["inventory"] = inv
		res := env.call(t, c, "POST", "/api/v1/save", map[string]any{"base_revision": rev, "state": state}, nil)
		mustStatus(t, "save "+uniformID, res, 200)
		return res.body["revision"].(float64)
	}

	rev2 := postSave(1, u1)
	rev3 := postSave(rev2, u2)

	meUniform := func() any {
		res := env.call(t, c, "GET", "/api/v1/me", nil, nil)
		mustStatus(t, "me", res, 200)
		return res.body["resident"].(map[string]any)["uniform_id"]
	}
	if got := meUniform(); got != u2 {
		t.Fatalf("uniform after saves = %v, want %s", got, u2)
	}

	admin := env.newClient(t)
	mustStatus(t, "admin login", env.call(t, admin, "POST", "/admin/api/v1/auth/login", map[string]any{
		"username": "admin", "password": "Admin12345",
	}, nil), 200)
	// Roll back to rev2 (uniform u1); denormalized resident row must follow.
	res := env.call(t, admin, "POST", "/admin/api/v1/players/"+accountID+"/rollback", map[string]any{"revision": rev2}, nil)
	mustStatus(t, "rollback to rev2", res, 200)
	if got := meUniform(); got != u1 {
		t.Fatalf("uniform after rollback to rev2 = %v, want %s", got, u1)
	}
	// Roll back to the registration revision (no uniform); resident row clears it.
	res = env.call(t, admin, "POST", "/admin/api/v1/players/"+accountID+"/rollback", map[string]any{"revision": 1}, nil)
	mustStatus(t, "rollback to rev1", res, 200)
	if got := meUniform(); got != nil {
		t.Fatalf("uniform after rollback to rev1 = %v, want nil", got)
	}
	_ = rev3
}
