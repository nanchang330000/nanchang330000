package server

import "testing"

func TestSanitizePeerAppearance(t *testing.T) {
	in := map[string]string{
		"gender":      "girl",
		"skin":        "ivory",
		"expression":  "surprised",
		"hairColor":   "cFF55AA",
		"hatColor":    "c112233",
		"eyeColor":    "indigo",
		"badEnum":     "nope",
		"height":      "huge",
		"blush":       "unknown",
		"shirtColor":  "bad-color!",
		"vestColor":   "uniform",
		"unknownKey":  "abc",
		"empty":       "",
		"tooLongKey":  "12345678901234567",
	}
	got := sanitizePeerAppearance(in)
	if got["gender"] != "girl" || got["skin"] != "ivory" || got["expression"] != "surprised" {
		t.Fatalf("expected valid enums kept, got %#v", got)
	}
	if got["hairColor"] != "cff55aa" || got["hatColor"] != "c112233" {
		t.Fatalf("expected lowercase custom hex colors kept, got %#v", got)
	}
	if got["eyeColor"] != "indigo" || got["vestColor"] != "uniform" {
		t.Fatalf("expected valid preset colors kept, got %#v", got)
	}
	for _, dropped := range []string{"badEnum", "height", "blush", "shirtColor", "unknownKey", "empty", "tooLongKey"} {
		if _, exists := got[dropped]; exists {
			t.Fatalf("expected %q to be dropped, got %#v", dropped, got)
		}
	}
}

func TestSanitizePeerAccessoriesMutex(t *testing.T) {
	in := []string{"hat", "beret", "headphones", "glasses", "roundGlasses", "mask", "scarf", "pack", "tote", "hairclip", "hat", "fake"}
	got := sanitizePeerAccessories(in)
	want := []string{"hat", "glasses", "mask", "pack", "hairclip"}
	if len(got) != len(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("idx %d: got %v, want %v", i, got, want)
		}
	}
}
