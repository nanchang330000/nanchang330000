package server

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

const (
	sensitiveWordMaxRunes = 30
	sensitiveWordMaxCount = 200
	// Channel messages (city / nearby 150 m) are intentionally ephemeral: the hub keeps
	// only the latest 200 in memory for admin inspection and drops them on restart.
	chatRecentMax = 200
)

// moderationCache holds the hot-reloadable sensitive word list for this Server.
// The package-level list in safety.go stays as the unit-test fallback.
type moderationCache struct {
	mu    sync.RWMutex
	words []string
}

// defaultSensitiveWords normalizes the built-in blocklist for the cache fallback.
func defaultSensitiveWords() []string {
	words := make([]string, 0, len(sensitiveWords))
	seen := make(map[string]struct{}, len(sensitiveWords))
	for _, w := range sensitiveWords {
		w = strings.ToLower(strings.TrimSpace(w))
		if w == "" {
			continue
		}
		if _, dup := seen[w]; dup {
			continue
		}
		seen[w] = struct{}{}
		words = append(words, w)
	}
	sort.Strings(words)
	return words
}

// normalizeSensitiveWordList trims and lowercases every word, dedupes the
// result and enforces non-empty words, max 30 runes and max 200 unique words.
func normalizeSensitiveWordList(in []string) ([]string, error) {
	if len(in) == 0 {
		return nil, errors.New("至少保留 1 个敏感词")
	}
	seen := make(map[string]struct{}, len(in))
	out := make([]string, 0, len(in))
	for _, raw := range in {
		w := strings.ToLower(strings.TrimSpace(raw))
		if w == "" {
			return nil, errors.New("敏感词不能为空")
		}
		if utf8.RuneCountInString(w) > sensitiveWordMaxRunes {
			return nil, fmt.Errorf("单个敏感词最多 %d 字", sensitiveWordMaxRunes)
		}
		if _, dup := seen[w]; dup {
			continue
		}
		seen[w] = struct{}{}
		out = append(out, w)
		if len(out) > sensitiveWordMaxCount {
			return nil, fmt.Errorf("敏感词最多 %d 个", sensitiveWordMaxCount)
		}
	}
	sort.Strings(out)
	return out, nil
}

func (s *Server) setSensitiveWords(words []string) {
	sorted := append([]string(nil), words...)
	sort.Strings(sorted)
	s.moderation.mu.Lock()
	s.moderation.words = sorted
	s.moderation.mu.Unlock()
}

func (s *Server) sensitiveWordList() []string {
	s.moderation.mu.RLock()
	out := append([]string(nil), s.moderation.words...)
	s.moderation.mu.RUnlock()
	if out == nil {
		out = []string{}
	}
	return out
}

func (s *Server) loadSensitiveWords(ctx context.Context) {
	if s.db == nil {
		return
	}
	rows, err := s.db.Query(ctx, `SELECT word FROM sensitive_words ORDER BY word`)
	if err != nil {
		s.logf("moderation", "load sensitive words failed, using built-in list", "err", err)
		return
	}
	defer rows.Close()
	words := []string{}
	for rows.Next() {
		var w string
		if rows.Scan(&w) == nil && w != "" {
			words = append(words, w)
		}
	}
	if rows.Err() != nil {
		s.logf("moderation", "read sensitive words failed, using built-in list", "err", rows.Err())
		return
	}
	s.setSensitiveWords(words)
}

func (s *Server) hasSensitive(input string) bool {
	lower := strings.ToLower(input)
	s.moderation.mu.RLock()
	defer s.moderation.mu.RUnlock()
	for _, w := range s.moderation.words {
		if w != "" && strings.Contains(lower, w) {
			return true
		}
	}
	return false
}

func (s *Server) filterSensitive(input string) string {
	return replaceSensitive(input, s.sensitiveWordList())
}

// replaceSensitive masks every occurrence of any word in input with "***".
// Matching is case-insensitive per rune, so Unicode case mappings that change
// UTF-8 byte length (e.g. 'İ' -> 'i') cannot shift byte offsets or corrupt the
// surrounding text the way byte-index slicing on strings.ToLower did.
func replaceSensitive(input string, words []string) string {
	runes := []rune(input)
	for _, raw := range words {
		trimmed := []rune(strings.TrimSpace(raw))
		if len(trimmed) == 0 {
			continue
		}
		word := make([]rune, len(trimmed))
		for i, r := range trimmed {
			word[i] = unicode.ToLower(r)
		}
		out := make([]rune, 0, len(runes))
		for i := 0; i < len(runes); {
			if hasLowerPrefix(runes[i:], word) {
				out = append(out, '*', '*', '*')
				i += len(word)
				continue
			}
			out = append(out, runes[i])
			i++
		}
		runes = out
	}
	return string(runes)
}

func hasLowerPrefix(runes, lowerWord []rune) bool {
	if len(runes) < len(lowerWord) {
		return false
	}
	for i, w := range lowerWord {
		if unicode.ToLower(runes[i]) != w {
			return false
		}
	}
	return true
}

// isMuted reports whether the resident has an active mute sanction.
func (s *Server) isMuted(ctx context.Context, rid string) (bool, error) {
	if s.db == nil {
		return false, nil
	}
	var muted bool
	err := s.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM sanctions
		WHERE resident_id = $1 AND type = 'mute' AND lifted_at IS NULL
		AND (expires_at IS NULL OR expires_at > now()))`, rid).Scan(&muted)
	return muted, err
}

func (s *Server) handleAdminModerationWords(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"words": s.sensitiveWordList()})
}

func (s *Server) handleAdminUpdateModerationWords(c *gin.Context) {
	ctx := c.Request.Context()
	adminID := adminIDFrom(c)
	var req struct {
		Words []string `json:"words"`
	}
	if !bindJSON(c, &req) {
		return
	}
	words, err := normalizeSensitiveWordList(req.Words)
	if err != nil {
		fail(c, 400, "invalid_param", err.Error())
		return
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		failErr(c, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `DELETE FROM sensitive_words`); err != nil {
		failErr(c, err)
		return
	}
	if len(words) > 0 {
		if _, err := tx.Exec(ctx, `INSERT INTO sensitive_words (word) SELECT unnest($1::text[]) ON CONFLICT (word) DO NOTHING`, words); err != nil {
			failErr(c, err)
			return
		}
	}
	s.audit(ctx, tx, adminID, "moderation.words.update", "moderation", "words", nil, gin.H{"count": len(words)})
	if err := tx.Commit(ctx); err != nil {
		failErr(c, err)
		return
	}
	s.setSensitiveWords(words)
	if s.hub != nil {
		s.hub.publishBus(hubBusEnvelope{Kind: "words", Words: words})
	}
	c.JSON(http.StatusOK, gin.H{"words": s.sensitiveWordList()})
}

func (s *Server) handleAdminRecentChat(c *gin.Context) {
	limit := 100
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	if limit < 1 {
		limit = 1
	}
	if limit > chatRecentMax {
		limit = chatRecentMax
	}
	c.JSON(http.StatusOK, gin.H{"messages": s.hub.RecentChat(limit), "max": chatRecentMax})
}
