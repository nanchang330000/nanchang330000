package server

import (
	"context"
	"sync"
	"time"
)

const (
	flagsTTL       = 5 * time.Second
	economyTTL     = 10 * time.Second
	leaderboardTTL = 15 * time.Second
)

// ttlCache caches one immutable snapshot with a TTL. Concurrent callers share a
// single refresh (one goroutine runs fetch, the rest wait on its done channel),
// so a hot cache hit does no work and a cold cache does one fetch.
// The zero value is ready to use.
type ttlCache[T any] struct {
	mu         sync.RWMutex
	val        T
	ok         bool
	expires    time.Time
	loading    chan struct{}
	loadingGen uint64
	gen        uint64
}

// get returns the cached value when it is fresh, otherwise calls fetch while
// coalescing concurrent refreshes. A failed fetch (ok=false) is not cached so
// the next call retries. invalidate bumps gen so an in-flight fetch started
// before the invalidation cannot repopulate the cache with stale data.
func (c *ttlCache[T]) get(ctx context.Context, ttl time.Duration, fetch func(context.Context) (T, bool)) (T, bool) {
	var zero T
	for {
		c.mu.Lock()
		if c.ok && time.Now().Before(c.expires) {
			v := c.val
			c.mu.Unlock()
			return v, true
		}
		if c.loading != nil {
			ch := c.loading
			gen := c.loadingGen
			c.mu.Unlock()
			select {
			case <-ch:
				c.mu.Lock()
				if c.ok && time.Now().Before(c.expires) {
					v := c.val
					c.mu.Unlock()
					return v, true
				}
				changed := c.gen != gen
				c.mu.Unlock()
				if changed {
					// Cache was invalidated while waiting: fetch the fresh value.
					continue
				}
				return zero, false
			case <-ctx.Done():
				return zero, false
			}
		}
		ch := make(chan struct{})
		c.loading = ch
		gen := c.gen
		c.loadingGen = gen
		c.mu.Unlock()

		v, ok := fetch(ctx)

		c.mu.Lock()
		stored := false
		if c.gen == gen {
			if ok {
				c.val = v
				c.ok = true
				c.expires = time.Now().Add(ttl)
				stored = true
			} else {
				c.ok = false
				c.expires = time.Time{}
			}
		}
		c.loading = nil
		close(ch)
		c.mu.Unlock()
		if !ok {
			return zero, false
		}
		if !stored {
			// Invalidated while fetching: discard instead of handing back the stale snapshot.
			return zero, false
		}
		return v, true
	}
}

// invalidate drops the cached snapshot immediately.
func (c *ttlCache[T]) invalidate() {
	c.mu.Lock()
	c.gen++
	c.ok = false
	c.expires = time.Time{}
	c.mu.Unlock()
}

// keyedCache holds one ttlCache per key (e.g. per game_id or stamp set).
type keyedCache[V any] struct {
	mu      sync.Mutex
	entries map[string]*ttlCache[V]
}

func (c *keyedCache[V]) get(ctx context.Context, key string, ttl time.Duration, fetch func(context.Context) (V, bool)) (V, bool) {
	c.mu.Lock()
	if c.entries == nil {
		c.entries = map[string]*ttlCache[V]{}
	}
	entry := c.entries[key]
	if entry == nil {
		entry = &ttlCache[V]{}
		c.entries[key] = entry
	}
	c.mu.Unlock()
	return entry.get(ctx, ttl, fetch)
}

func (c *keyedCache[V]) invalidateAll() {
	c.mu.Lock()
	for _, entry := range c.entries {
		entry.invalidate()
	}
	c.mu.Unlock()
}
