CREATE TABLE friend_requests (
    id           uuid PRIMARY KEY,
    from_id      uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    to_id        uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    responded_at timestamptz,
    CHECK (from_id <> to_id)
);
CREATE UNIQUE INDEX friend_requests_pending_idx ON friend_requests (from_id, to_id) WHERE status = 'pending';

CREATE TABLE friendships (
    resident_id uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    friend_id   uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resident_id, friend_id),
    CHECK (resident_id <> friend_id)
);

CREATE TABLE direct_messages (
    id         uuid PRIMARY KEY,
    from_id    uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    to_id      uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    body       text NOT NULL,
    read_at    timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX direct_messages_pair_idx ON direct_messages (from_id, to_id, created_at DESC);
CREATE INDEX direct_messages_inbox_idx ON direct_messages (to_id, read_at);

CREATE TABLE ride_invites (
    id           uuid PRIMARY KEY,
    from_id      uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    to_id        uuid NOT NULL REFERENCES residents(account_id) ON DELETE CASCADE,
    status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'ended', 'expired')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    responded_at timestamptz,
    expires_at   timestamptz NOT NULL DEFAULT now() + interval '2 minutes',
    CHECK (from_id <> to_id)
);
CREATE INDEX ride_invites_participants_idx ON ride_invites (from_id, to_id, status);
