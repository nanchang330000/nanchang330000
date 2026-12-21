CREATE TABLE ops_settings (
    key        text PRIMARY KEY,
    value      jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid
);
INSERT INTO ops_settings (key, value) VALUES ('economy_multiplier', '1'::jsonb) ON CONFLICT (key) DO NOTHING;

CREATE TABLE mails (
    id           uuid PRIMARY KEY,
    title        text NOT NULL,
    body         text NOT NULL,
    coins        integer NOT NULL DEFAULT 0 CHECK (coins >= 0),
    recipient_id uuid REFERENCES residents(account_id) ON DELETE CASCADE,
    created_by   uuid,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mails_recipient_idx ON mails (recipient_id, created_at DESC);
CREATE INDEX mails_created_idx ON mails (created_at DESC);

CREATE TABLE mail_claims (
    mail_id     uuid NOT NULL REFERENCES mails(id) ON DELETE CASCADE,
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    reward      integer NOT NULL DEFAULT 0,
    claimed_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (mail_id, resident_id)
);

CREATE TABLE world_commands (
    id         uuid PRIMARY KEY,
    kind       text NOT NULL CHECK (kind IN ('fireworks', 'banner')),
    message    text NOT NULL DEFAULT '',
    duration_s integer NOT NULL DEFAULT 10 CHECK (duration_s > 0 AND duration_s <= 120),
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);
CREATE INDEX world_commands_expiry_idx ON world_commands (expires_at DESC);
