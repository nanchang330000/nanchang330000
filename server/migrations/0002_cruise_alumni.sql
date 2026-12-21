CREATE TABLE cruise_rides (
    id           uuid PRIMARY KEY,
    resident_id  uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    from_dock    text NOT NULL,
    to_dock      text NOT NULL,
    status       text NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'completed', 'aborted')),
    started_at   timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz
);
CREATE INDEX cruise_rides_resident_idx ON cruise_rides (resident_id, completed_at);

CREATE TABLE alumni_checkins (
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    uniform_id  text NOT NULL,
    checked_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resident_id, uniform_id)
);
