CREATE TABLE seasons (
    id         uuid PRIMARY KEY,
    name       text NOT NULL,
    starts_at  timestamptz NOT NULL,
    ends_at    timestamptz NOT NULL,
    active     boolean NOT NULL DEFAULT true,
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at)
);
CREATE INDEX seasons_active_idx ON seasons (active, starts_at DESC);

CREATE TABLE season_scores (
    season_id   uuid NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    points      integer NOT NULL DEFAULT 0 CHECK (points >= 0),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (season_id, resident_id)
);
CREATE INDEX season_scores_points_idx ON season_scores (season_id, points DESC);

-- Seed the first open season so a fresh install has something to join.
INSERT INTO seasons (id, name, starts_at, ends_at, active)
VALUES ('00000000-0000-0000-0000-000000000101', '洪城冬季校园联赛', now() - interval '1 day', now() + interval '90 days', true);
