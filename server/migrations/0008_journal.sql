CREATE TABLE journal_discoveries (
    resident_id   uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    spot_id       text NOT NULL,
    discovered_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resident_id, spot_id)
);
