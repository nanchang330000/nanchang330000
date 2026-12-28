package server

import (
	"encoding/json"
	"testing"
)

func TestValidateCreatorPayload(t *testing.T) {
	raw := func(v any) json.RawMessage {
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	valid := []struct {
		kind string
		body any
	}{
		{"route", map[string]any{"stops": []string{"滕王阁", "万寿宫"}}},
		{"shop", map[string]any{"intro": "巷口拌粉老店"}},
		{"uniform", map[string]any{"palette": []string{"#0f7a6a", "#f2c14e"}}},
	}
	for _, tc := range valid {
		if err := validateCreatorPayload(tc.kind, raw(tc.body)); err != nil {
			t.Errorf("valid %s payload rejected: %v", tc.kind, err)
		}
	}
	invalid := []struct {
		name string
		kind string
		body any
	}{
		{"unknown kind", "video", map[string]any{}},
		{"route too short", "route", map[string]any{"stops": []string{"只有一站"}}},
		{"route blank stop", "route", map[string]any{"stops": []string{"滕王阁", "   "}}},
		{"route non-string stop", "route", map[string]any{"stops": []any{"滕王阁", 42}}},
		{"shop blank intro", "shop", map[string]any{"intro": "   "}},
		{"uniform palette short", "uniform", map[string]any{"palette": []string{"#000000"}}},
		{"uniform palette too long", "uniform", map[string]any{"palette": []string{"#1", "#2", "#3", "#4", "#5"}}},
		{"uniform numeric color", "uniform", map[string]any{"palette": []any{123, "#ffffff"}}},
		{"uniform null color", "uniform", map[string]any{"palette": []any{"#ffffff", nil}}},
		{"uniform blank color", "uniform", map[string]any{"palette": []string{"#ffffff", "  "}}},
		{"uniform overlong color", "uniform", map[string]any{"palette": []string{"#ffffff", "123456789012345678901234567890123"}}},
	}
	for _, tc := range invalid {
		if err := validateCreatorPayload(tc.kind, raw(tc.body)); err == nil {
			t.Errorf("%s: expected rejection", tc.name)
		}
	}
	if err := validateCreatorPayload("route", json.RawMessage(`not-json`)); err == nil {
		t.Error("malformed JSON: expected rejection")
	}
	if err := validateCreatorPayload("route", json.RawMessage(`[]`)); err == nil {
		t.Error("JSON array body: expected rejection")
	}
}
