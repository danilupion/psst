-- migrate:up

-- Three tables, and no column anywhere holds a receiver or a result.

-- An event: its details, its config (people, households, exclusions and draw definitions, so the organizer can edit
-- and draw again: never a result) and a SHA-256 of the organizer's token, never the token.
CREATE TABLE app.events (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{22}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  date date,
  budget text CHECK (char_length(budget) <= 40),
  notes text CHECK (char_length(notes) <= 1000),
  config_json jsonb NOT NULL,
  admin_token_hash bytea NOT NULL CHECK (octet_length(admin_token_hash) = 32),
  -- Optimistic concurrency: every save names the version it edited.
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  -- The version the current envelopes were drawn from: later edits aren't in them.
  drawn_version integer,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  drawn_at timestamptz
);

-- The retention sweep: by date, or by last change for events without one.
CREATE INDEX events_retention ON app.events (coalesce(date, (updated_at AT TIME ZONE 'UTC')::date));

-- One giver's sealed result: their name (the participant list isn't secret), the IV and the AES-GCM ciphertext. The
-- key is only in the giver's link, never here.
CREATE TABLE app.envelopes (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{22}$'),
  event_id text NOT NULL REFERENCES app.events (id) ON DELETE CASCADE,
  giver_id text NOT NULL CHECK (char_length(giver_id) <= 32),
  giver_name text NOT NULL CHECK (char_length(giver_name) BETWEEN 1 AND 40),
  -- The giver's place in the config's list of people: never an order that follows from the results.
  position integer NOT NULL CHECK (position >= 0),
  iv bytea NOT NULL CHECK (octet_length(iv) = 12),
  ciphertext bytea NOT NULL CHECK (octet_length(ciphertext) <= 32784),
  created_at timestamptz NOT NULL,
  UNIQUE (event_id, position)
);

-- When an envelope was opened, and on what kind of device ("iPhone · Safari"). No IP addresses.
CREATE TABLE app.opens (
  envelope_id text NOT NULL REFERENCES app.envelopes (id) ON DELETE CASCADE,
  opened_at timestamptz NOT NULL,
  device_label text NOT NULL CHECK (char_length(device_label) <= 60)
);
CREATE INDEX opens_envelope ON app.opens (envelope_id, opened_at);

-- The server's role: events are created, edited, drawn and deleted; envelopes replaced on every draw; opens only
-- added (they go with their envelope).
GRANT SELECT, INSERT, UPDATE, DELETE ON app.events TO psst_app;
GRANT SELECT, INSERT, DELETE ON app.envelopes TO psst_app;
GRANT SELECT, INSERT ON app.opens TO psst_app;

-- migrate:down
-- Forward-only: migrations are never rolled back. Recover by restoring a backup.
