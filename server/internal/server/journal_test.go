package server

import "testing"

func TestJournalCatalog(t *testing.T) {
	p := testPack(t)
	ids := p.JournalSpotIDs()
	if len(ids) != 54 {
		t.Fatalf("journal catalog size = %d, want 54", len(ids))
	}
	for _, id := range []string{"lm_tengwangge", "fish_tengwangge", "riddle_shengjinta", "br_bayidaqiao"} {
		if !p.JournalSpot(id) {
			t.Errorf("JournalSpot(%q) = false, want true", id)
		}
	}
	for _, id := range []string{"", "lm_nope", "title_city_walker"} {
		if p.JournalSpot(id) {
			t.Errorf("JournalSpot(%q) = true, want false", id)
		}
	}
}

func TestJournalTitleFor(t *testing.T) {
	p := testPack(t)
	cases := map[int]string{
		0:  "",
		19: "",
		20: "title_city_walker",
		52: "title_city_walker",
		53: "title_city_walker",
		54: "title_city_atlas",
	}
	for count, want := range cases {
		if got := p.JournalTitleFor(count); got != want {
			t.Errorf("JournalTitleFor(%d) = %q, want %q", count, got, want)
		}
	}
}
