package migrations

import "embed"

// Files holds the ordered, forward-only SQL migrations.
//
//go:embed *.sql
var Files embed.FS
