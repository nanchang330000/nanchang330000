CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE accounts (
    id            uuid PRIMARY KEY,
    username      citext NOT NULL UNIQUE,
    password_hash text   NOT NULL,
    status        text   NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'banned')),
    created_at    timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz
);

CREATE TABLE residents (
    account_id  uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    resident_no char(15) NOT NULL UNIQUE,
    nickname    text NOT NULL,
    title_id    text NOT NULL DEFAULT 'title_new_resident',
    uniform_id  text,
    area_code   char(6) NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE player_saves (
    resident_id uuid PRIMARY KEY REFERENCES residents(account_id) ON DELETE CASCADE,
    state       jsonb NOT NULL,
    revision    bigint NOT NULL DEFAULT 1,
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE save_revisions (
    id          bigserial PRIMARY KEY,
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    revision    bigint NOT NULL,
    state       jsonb NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (resident_id, revision)
);

CREATE TABLE wallets (
    resident_id uuid PRIMARY KEY REFERENCES residents(account_id) ON DELETE CASCADE,
    balance     int NOT NULL DEFAULT 0 CHECK (balance >= 0),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE wallet_ledger (
    id              bigserial PRIMARY KEY,
    resident_id     uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    delta           int NOT NULL,
    reason          text NOT NULL,
    ref_type        text,
    ref_id          text,
    balance_after   int NOT NULL CHECK (balance_after >= 0),
    idempotency_key text NOT NULL UNIQUE,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_ledger_resident_idx ON wallet_ledger (resident_id, created_at);

CREATE TABLE quest_completions (
    resident_id    uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    quest_id       text NOT NULL,
    reward_granted boolean NOT NULL DEFAULT true,
    completed_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resident_id, quest_id)
);

CREATE TABLE stamp_grants (
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    stamp_id    text NOT NULL,
    source      text NOT NULL,
    granted_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resident_id, stamp_id)
);

CREATE TABLE minigame_sessions (
    id           uuid PRIMARY KEY,
    resident_id  uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    game_id      text NOT NULL,
    seed         bigint NOT NULL,
    status       text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'submitted', 'expired')),
    score        int,
    metrics      jsonb,
    started_at   timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz NOT NULL,
    submitted_at timestamptz
);
CREATE INDEX minigame_sessions_resident_idx ON minigame_sessions (resident_id, game_id, submitted_at);

CREATE TABLE minigame_bests (
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    game_id     text NOT NULL,
    best_score  int NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resident_id, game_id)
);

CREATE TABLE metro_rides (
    id            uuid PRIMARY KEY,
    resident_id   uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    from_station  text NOT NULL,
    to_station    text NOT NULL,
    status        text NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'completed', 'aborted')),
    started_at    timestamptz NOT NULL DEFAULT now(),
    completed_at  timestamptz
);

CREATE TABLE event_attendances (
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    event_id    text NOT NULL,
    event_date  date NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resident_id, event_id, event_date)
);

CREATE TABLE reports (
    id               uuid PRIMARY KEY,
    reporter_id      uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    target_player_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    reason           text NOT NULL CHECK (reason IN ('nickname', 'behavior', 'other')),
    detail           text NOT NULL DEFAULT '',
    status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved')),
    action           text CHECK (action IN ('none', 'warn', 'mute', 'ban')),
    handled_by       uuid,
    handled_note     text,
    created_at       timestamptz NOT NULL DEFAULT now(),
    handled_at       timestamptz
);
CREATE UNIQUE INDEX reports_open_unique ON reports (reporter_id, target_player_id) WHERE status IN ('open', 'reviewing');

CREATE TABLE sanctions (
    id          uuid PRIMARY KEY,
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    type        text NOT NULL CHECK (type IN ('warn', 'mute', 'ban')),
    reason      text NOT NULL,
    note        text NOT NULL DEFAULT '',
    expires_at  timestamptz,
    created_by  uuid,
    created_at  timestamptz NOT NULL DEFAULT now(),
    lifted_at   timestamptz
);

CREATE TABLE feature_flags (
    key        text PRIMARY KEY,
    value      jsonb NOT NULL,
    updated_by uuid,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE announcements (
    id         uuid PRIMARY KEY,
    title      text NOT NULL,
    body       text NOT NULL,
    starts_at  timestamptz NOT NULL DEFAULT now(),
    ends_at    timestamptz NOT NULL,
    active     boolean NOT NULL DEFAULT true,
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE invite_codes (
    code       text PRIMARY KEY,
    max_uses   int NOT NULL DEFAULT 50,
    used_count int NOT NULL DEFAULT 0,
    active     boolean NOT NULL DEFAULT true,
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_users (
    id            uuid PRIMARY KEY,
    username      text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz
);

CREATE TABLE admin_audit_log (
    id          bigserial PRIMARY KEY,
    admin_id    uuid,
    action      text NOT NULL,
    target_type text,
    target_id   text,
    before      jsonb,
    after       jsonb,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_log_created_idx ON admin_audit_log (created_at);

CREATE TABLE client_errors (
    id            bigserial PRIMARY KEY,
    actor         text,
    app_build     text,
    world_version text,
    message       text NOT NULL,
    stack         text,
    request_id    text,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_errors_msg_build_idx ON client_errors (message, app_build, created_at);

CREATE TABLE analytics_events (
    id          bigserial PRIMARY KEY,
    event_id    text NOT NULL UNIQUE,
    name        text NOT NULL,
    anon_id     text,
    resident_id uuid,
    source      text NOT NULL CHECK (source IN ('client', 'server')),
    props       jsonb NOT NULL DEFAULT '{}'::jsonb,
    client_ts   timestamptz,
    server_ts   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX analytics_events_name_time_idx ON analytics_events (name, server_ts);
CREATE INDEX analytics_events_resident_time_idx ON analytics_events (resident_id, server_ts);
CREATE INDEX analytics_events_anon_time_idx ON analytics_events (anon_id, server_ts);
