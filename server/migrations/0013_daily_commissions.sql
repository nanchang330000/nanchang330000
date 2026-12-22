CREATE TABLE IF NOT EXISTS daily_checkins (
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    day         date NOT NULL,
    streak      integer NOT NULL DEFAULT 1,
    reward      integer NOT NULL DEFAULT 10,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resident_id, day)
);

CREATE TABLE IF NOT EXISTS daily_commission_claims (
    resident_id   uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    day           date NOT NULL,
    commission_id text NOT NULL,
    reward        integer NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resident_id, day, commission_id)
);
