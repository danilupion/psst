import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The SQLite database. Three tables, and no column anywhere holds a receiver:
 *
 * - events: details, the config (people, households, exclusions, draws: no results) and a hash of the admin token;
 * - envelopes: per giver, the giver's name (the participant list isn't secret), the IV and the ciphertext;
 * - opens: when an envelope was opened, and a coarse device label. No IP addresses.
 *
 * secure_delete zeroes deleted rows on disk, and the WAL is truncated after deletions (store.ts), so a redraw or the
 * retention sweep leaves nothing behind in the files.
 */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE events (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    date TEXT,
    budget TEXT,
    notes TEXT,
    config_json TEXT NOT NULL,
    admin_token_hash BLOB NOT NULL,
    version INTEGER NOT NULL,
    drawn_version INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    drawn_at TEXT
  ) STRICT;

  CREATE TABLE envelopes (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    giver_id TEXT NOT NULL,
    giver_name TEXT NOT NULL,
    iv BLOB NOT NULL,
    ciphertext BLOB NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX envelopes_event ON envelopes (event_id);

  CREATE TABLE opens (
    envelope_id TEXT NOT NULL REFERENCES envelopes (id) ON DELETE CASCADE,
    opened_at TEXT NOT NULL,
    device_label TEXT NOT NULL
  ) STRICT;
  CREATE INDEX opens_envelope ON opens (envelope_id, opened_at);
  `,
];

export const DATABASE_FILE = 'amigo-invisible.sqlite';

export const openDatabase = (dataDir: string): Database.Database => {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(join(dataDir, DATABASE_FILE));
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('secure_delete = ON');
  db.pragma('busy_timeout = 5000');
  // After each checkpoint that resets the WAL, truncate it: old page images don't linger in the file.
  db.pragma('journal_size_limit = 0');
  migrate(db);
  return db;
};

const migrate = (db: Database.Database): void => {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let version = current; version < MIGRATIONS.length; version += 1) {
    db.transaction(() => {
      db.exec(MIGRATIONS[version] ?? '');
      db.pragma(`user_version = ${version + 1}`);
    })();
  }
};
