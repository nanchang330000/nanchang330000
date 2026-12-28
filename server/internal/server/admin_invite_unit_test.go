package server

import "testing"

func TestValidInviteCode(t *testing.T) {
	for _, code := range []string{"ABCD", "BETA_CODE_1", "NC-2026", "123456789012345678901234"} {
		if !validInviteCode(code) {
			t.Errorf("validInviteCode(%q) = false, want true", code)
		}
	}
	for _, code := range []string{"ABC", "1234567890123456789012345", "beta_code", "TE ST", "中文邀请码", "BAD!"} {
		if validInviteCode(code) {
			t.Errorf("validInviteCode(%q) = true, want false", code)
		}
	}
}
