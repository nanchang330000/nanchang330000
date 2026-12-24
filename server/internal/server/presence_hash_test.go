package server

import "testing"

func TestHashPeerList(t *testing.T) {
	uniform := "uniform_ncu"
	vehicle := "ebike"
	base := []peerState{{
		ID: "r1", Nickname: "小艾", Uniform: &uniform, Vehicle: &vehicle,
		X: 12.5, Y: 0, Z: 30.25, Yaw: 1.5, Anim: "idle",
		Appearance:  map[string]string{"skin": "wheat", "hairStyle": "bun"},
		Accessories: []string{"hat", "glasses"},
	}}
	altOrder := []peerState{{
		ID: "r1", Nickname: "小艾", Uniform: &uniform, Vehicle: &vehicle,
		X: 12.5, Y: 0, Z: 30.25, Yaw: 1.5, Anim: "idle",
		Appearance:  map[string]string{"hairStyle": "bun", "skin": "wheat"},
		Accessories: []string{"hat", "glasses"},
	}}
	if hashPeerList(base) != hashPeerList(altOrder) {
		t.Fatal("hash should ignore appearance map insertion order")
	}
	moved := []peerState{base[0]}
	moved[0].X += 0.01
	if hashPeerList(base) == hashPeerList(moved) {
		t.Fatal("hash should change when a peer moves")
	}
	changedAnim := []peerState{base[0]}
	changedAnim[0].Anim = "walk"
	if hashPeerList(base) == hashPeerList(changedAnim) {
		t.Fatal("hash should change when animation changes")
	}
	noAccessory := []peerState{base[0]}
	noAccessory[0].Accessories = []string{"hat"}
	if hashPeerList(base) == hashPeerList(noAccessory) {
		t.Fatal("hash should change when accessories change")
	}
	if hashPeerList(nil) == hashPeerList(base) {
		t.Fatal("empty and non-empty lists should differ")
	}
}
