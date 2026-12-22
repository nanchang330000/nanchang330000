ALTER TABLE minigame_sessions ADD COLUMN IF NOT EXISTS context jsonb;

CREATE TABLE fishing_catches (
    resident_id  uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    fish_id      text NOT NULL,
    catch_count  integer NOT NULL DEFAULT 0,
    best_quality text NOT NULL DEFAULT 'ok',
    first_at     timestamptz NOT NULL DEFAULT now(),
    last_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resident_id, fish_id)
);
CREATE INDEX fishing_catches_resident_idx ON fishing_catches (resident_id);
