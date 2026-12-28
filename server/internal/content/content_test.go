package content

import (
	"math"
	"path/filepath"
	"testing"
)

func testPack(t *testing.T) *Pack {
	t.Helper()
	p, err := Load(filepath.Join("..", "..", "..", "content", "content.json"))
	if err != nil {
		t.Fatalf("load content: %v", err)
	}
	return p
}

func TestParseClockMinutesStrict(t *testing.T) {
	valid := map[string]int{"00:00": 0, "09:05": 9*60 + 5, "19:30": 19*60 + 30, "23:59": 23*60 + 59}
	for in, want := range valid {
		if got, ok := ParseClockMinutes(in); !ok || got != want {
			t.Errorf("ParseClockMinutes(%q) = %d, %v; want %d, true", in, got, ok, want)
		}
	}
	for _, in := range []string{" 9:00", "+1:00", "-1:00", "9:00", "24:00", "23:60", "ab:cd", "12:3 ", ""} {
		if got, ok := ParseClockMinutes(in); ok {
			t.Errorf("ParseClockMinutes(%q) = %d, true; want reject", in, got)
		}
	}
}

func TestTeleportPoiValid(t *testing.T) {
	p := testPack(t)
	lm := p.Landmarks[0]
	if !p.TeleportPoiValid(lm.ID, lm.Pos.X, lm.Pos.Z) {
		t.Errorf("landmark anchor %s should be valid", lm.ID)
	}
	if !p.TeleportPoiValid(lm.ID, lm.Pos.X+TeleportPoiRadiusM-0.5, lm.Pos.Z) {
		t.Errorf("landmark %s just inside radius should be valid", lm.ID)
	}
	if p.TeleportPoiValid(lm.ID, lm.Pos.X+TeleportPoiRadiusM+1, lm.Pos.Z) {
		t.Errorf("landmark %s beyond radius should be invalid", lm.ID)
	}
	if p.TeleportPoiValid("poi_missing", lm.Pos.X, lm.Pos.Z) {
		t.Errorf("unknown POI id should be invalid")
	}
	if p.TeleportPoiValid(lm.ID, math.NaN(), lm.Pos.Z) || p.TeleportPoiValid(lm.ID, math.Inf(1), lm.Pos.Z) {
		t.Errorf("non-finite coordinates should be invalid")
	}

	// every other teleportable POI kind accepts its own anchor
	for _, s := range p.Streets {
		if !p.TeleportPoiValid(s.ID, s.Pos.X, s.Pos.Z) {
			t.Errorf("street %s anchor should be valid", s.ID)
		}
	}
	for _, s := range p.Foods {
		if !p.TeleportPoiValid(s.ID, s.Pos.X, s.Pos.Z) {
			t.Errorf("food %s anchor should be valid", s.ID)
		}
	}
	for _, s := range p.EarlyStalls {
		if !p.TeleportPoiValid(s.ID, s.Pos.X, s.Pos.Z) {
			t.Errorf("early stall %s anchor should be valid", s.ID)
		}
	}
	for _, s := range p.Metro.Stations {
		if !p.TeleportPoiValid(s.ID, s.Pos.X, s.Pos.Z) {
			t.Errorf("station %s anchor should be valid", s.ID)
		}
	}
	for _, s := range p.NightMarkets {
		if !p.TeleportPoiValid(s.ID, s.Pos.X, s.Pos.Z) {
			t.Errorf("night market %s anchor should be valid", s.ID)
		}
	}
	for _, cr := range p.Cruises {
		for _, d := range cr.Docks {
			if !p.TeleportPoiValid(d.ID, d.Pos.X, d.Pos.Z) {
				t.Errorf("dock %s anchor should be valid", d.ID)
			}
		}
	}
	for _, s := range p.FishingSpots {
		if !p.TeleportPoiValid(s.ID, s.Pos.X, s.Pos.Z) {
			t.Errorf("fishing spot %s anchor should be valid", s.ID)
		}
	}
	for _, s := range p.RiddleSpots {
		if !p.TeleportPoiValid(s.ID, s.Pos.X, s.Pos.Z) {
			t.Errorf("riddle spot %s anchor should be valid", s.ID)
		}
	}

	// crossings validate distance to the segment rather than a single point
	for _, c := range p.Crossings {
		mx, mz := (c.Trigger.X1+c.Trigger.X2)/2, (c.Trigger.Z1+c.Trigger.Z2)/2
		if !p.TeleportPoiValid(c.ID, mx, mz) {
			t.Errorf("crossing %s midpoint should be valid", c.ID)
		}
		if !p.TeleportPoiValid(c.ID, c.Trigger.X1, c.Trigger.Z1) {
			t.Errorf("crossing %s endpoint should be valid", c.ID)
		}
		if p.TeleportPoiValid(c.ID, 0, 0) {
			t.Errorf("crossing %s far away point should be invalid", c.ID)
		}
		// 450 m perpendicular from the midpoint is still within radius; 550 m is not
		dx, dz := c.Trigger.X2-c.Trigger.X1, c.Trigger.Z2-c.Trigger.Z1
		length := math.Hypot(dx, dz)
		nx, nz := -dz/length, dx/length
		if !p.TeleportPoiValid(c.ID, mx+nx*450, mz+nz*450) {
			t.Errorf("crossing %s 450m offset should be valid", c.ID)
		}
		if p.TeleportPoiValid(c.ID, mx+nx*550, mz+nz*550) {
			t.Errorf("crossing %s 550m offset should be invalid", c.ID)
		}
	}
}
