CREATE TABLE suburban_visits (
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    route_id    text NOT NULL,
    visited_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resident_id, route_id)
);

CREATE TABLE creator_submissions (
    id          uuid PRIMARY KEY,
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    kind        text NOT NULL CHECK (kind IN ('route', 'shop', 'uniform')),
    title       text NOT NULL,
    payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
    status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    review_note text NOT NULL DEFAULT '',
    reviewed_by uuid,
    created_at  timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz
);
CREATE INDEX creator_submissions_status_idx ON creator_submissions (status, created_at DESC);
CREATE INDEX creator_submissions_resident_idx ON creator_submissions (resident_id, created_at DESC);
