CREATE INDEX IF NOT EXISTS sanctions_resident_type_idx ON sanctions (resident_id, type);
CREATE INDEX IF NOT EXISTS minigame_sessions_weekly_idx ON minigame_sessions (game_id, status, submitted_at DESC);
