CREATE TABLE pass_purchases (
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    pass_id     text NOT NULL,
    purchased_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resident_id, pass_id)
);

CREATE TABLE coupon_wallets (
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    coupon_id   text NOT NULL,
    source_pass text NOT NULL,
    acquired_at timestamptz NOT NULL DEFAULT now(),
    claimed_at  timestamptz,
    PRIMARY KEY (resident_id, coupon_id)
);
