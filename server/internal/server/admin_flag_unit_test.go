package server

import "testing"

func TestIsKnownFlag(t *testing.T) {
	for _, key := range []string{
		"presence_enabled", "fountain_event_enabled", "flag_ceremony_enabled",
		"fireworks_enabled", "invite_required", "dignity_mode_enabled",
		"content_safety_api", "maintenance_mode", "chat_enabled",
	} {
		if !isKnownFlag(key) {
			t.Errorf("isKnownFlag(%q) = false, want true", key)
		}
	}
	for _, key := range []string{"", "unknown_flag", "presence_enabled ", "PRESENCE_ENABLED"} {
		if isKnownFlag(key) {
			t.Errorf("isKnownFlag(%q) = true, want false", key)
		}
	}
}
