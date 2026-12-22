CREATE INDEX IF NOT EXISTS ride_invites_pending_expires_idx ON ride_invites (expires_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS analytics_events_resident_name_idx ON analytics_events (resident_id, name);
CREATE INDEX IF NOT EXISTS direct_messages_inbox_created_idx ON direct_messages (to_id, from_id, created_at DESC);
