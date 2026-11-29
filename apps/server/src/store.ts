import type Database from 'better-sqlite3';

import { fromBase64Url, toBase64Url } from '@psst/domain/bytes';
import { type EventConfig, type EventDetails } from '@psst/domain/config';

/** Every query the server runs. Times are ISO 8601 strings in UTC. */
export interface EventRecord {
  id: string;
  details: EventDetails;
  config: EventConfig;
  adminTokenHash: Buffer;
  version: number;
  drawnVersion: number | null;
  createdAt: string;
  updatedAt: string;
  drawnAt: string | null;
}

export interface EnvelopeUpload {
  envelopeId: string;
  giverId: string;
  giverName: string;
  iv: string;
  ciphertext: string;
}

export interface Open {
  at: string;
  device: string;
}

export interface EnvelopeStatus {
  envelopeId: string;
  giverId: string;
  giverName: string;
  opens: number;
  firstOpen: Open | null;
}

export type Write = 'conflict' | 'missing' | { version: number };

interface EventRow {
  id: string;
  name: string;
  date: string | null;
  budget: string | null;
  notes: string | null;
  config_json: string;
  admin_token_hash: Buffer;
  version: number;
  drawn_version: number | null;
  created_at: string;
  updated_at: string;
  drawn_at: string | null;
}

const toRecord = (row: EventRow): EventRecord => ({
  id: row.id,
  details: { name: row.name, date: row.date, budget: row.budget, notes: row.notes },
  config: JSON.parse(row.config_json) as EventConfig,
  adminTokenHash: row.admin_token_hash,
  version: row.version,
  drawnVersion: row.drawn_version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  drawnAt: row.drawn_at,
});

export const createStore = (db: Database.Database) => {
  const statements = {
    insertEvent: db.prepare(
      `INSERT INTO events (id, name, date, budget, notes, config_json, admin_token_hash, version, created_at, updated_at)
       VALUES (@id, @name, @date, @budget, @notes, @config, @hash, 1, @now, @now)`,
    ),
    event: db.prepare('SELECT * FROM events WHERE id = ?'),
    update: db.prepare(
      `UPDATE events SET name = @name, date = @date, budget = @budget, notes = @notes, config_json = @config,
         version = version + 1, updated_at = @now
       WHERE id = @id AND version = @version`,
    ),
    drawn: db.prepare(
      `UPDATE events SET name = @name, date = @date, budget = @budget, notes = @notes, config_json = @config,
         version = version + 1, drawn_version = version + 1, updated_at = @now, drawn_at = @now
       WHERE id = @id AND version = @version`,
    ),
    versionOf: db.prepare('SELECT version FROM events WHERE id = ?').pluck(),
    deleteEnvelopes: db.prepare('DELETE FROM envelopes WHERE event_id = ?'),
    insertEnvelope: db.prepare(
      `INSERT INTO envelopes (id, event_id, giver_id, giver_name, iv, ciphertext, created_at)
       VALUES (@id, @eventId, @giverId, @giverName, @iv, @ciphertext, @now)`,
    ),
    deleteEvent: db.prepare('DELETE FROM events WHERE id = ?'),
    meta: db.prepare('SELECT giver_name AS giverName FROM envelopes WHERE id = ?'),
    sealed: db.prepare('SELECT iv, ciphertext FROM envelopes WHERE id = ?'),
    insertOpen: db.prepare(
      'INSERT INTO opens (envelope_id, opened_at, device_label) VALUES (?, ?, ?)',
    ),
    opens: db.prepare(
      'SELECT opened_at AS at, device_label AS device FROM opens WHERE envelope_id = ? ORDER BY opened_at, rowid',
    ),
    status: db.prepare(
      `SELECT e.id AS envelopeId, e.giver_id AS giverId, e.giver_name AS giverName,
         (SELECT count(*) FROM opens o WHERE o.envelope_id = e.id) AS opens,
         (SELECT o.opened_at FROM opens o WHERE o.envelope_id = e.id ORDER BY o.opened_at, o.rowid LIMIT 1) AS firstAt,
         (SELECT o.device_label FROM opens o WHERE o.envelope_id = e.id ORDER BY o.opened_at, o.rowid LIMIT 1)
           AS firstDevice
       FROM envelopes e WHERE e.event_id = ? ORDER BY e.rowid`,
    ),
    sweep: db.prepare(
      `DELETE FROM events
       WHERE date(coalesce(date, substr(updated_at, 1, 10)), '+' || @days || ' days') < @today`,
    ),
  };

  // Deleted rows are zeroed in place (secure_delete); this also empties the WAL, where older copies of the pages
  // could still be.
  const truncateWal = (): void => {
    db.pragma('wal_checkpoint(TRUNCATE)');
  };

  const detailsParams = (details: EventDetails, config: EventConfig) => ({
    name: details.name,
    date: details.date,
    budget: details.budget,
    notes: details.notes,
    config: JSON.stringify(config),
  });

  const missingOrConflict = (id: string): 'conflict' | 'missing' =>
    statements.versionOf.get(id) === undefined ? 'missing' : 'conflict';

  return {
    createEvent: (
      id: string,
      details: EventDetails,
      config: EventConfig,
      hash: Buffer,
      now: string,
    ): void => {
      statements.insertEvent.run({ id, hash, now, ...detailsParams(details, config) });
    },

    event: (id: string): EventRecord | undefined => {
      const row = statements.event.get(id) as EventRow | undefined;
      return row ? toRecord(row) : undefined;
    },

    /** Saves edits, if nobody else saved since `version` (optimistic concurrency). */
    update: (
      id: string,
      version: number,
      details: EventDetails,
      config: EventConfig,
      now: string,
    ): Write => {
      const { changes } = statements.update.run({
        id,
        version,
        now,
        ...detailsParams(details, config),
      });
      return changes === 1 ? { version: version + 1 } : missingOrConflict(id);
    },

    /**
     * A draw: the config it was drawn from and the new envelopes, replacing every earlier envelope (and their opens)
     * in one transaction.
     */
    replaceEnvelopes: db.transaction(
      (
        id: string,
        version: number,
        details: EventDetails,
        config: EventConfig,
        envelopes: readonly EnvelopeUpload[],
        now: string,
      ): Write => {
        const { changes } = statements.drawn.run({
          id,
          version,
          now,
          ...detailsParams(details, config),
        });
        if (changes !== 1) {
          return missingOrConflict(id);
        }
        statements.deleteEnvelopes.run(id);
        for (const envelope of envelopes) {
          statements.insertEnvelope.run({
            id: envelope.envelopeId,
            eventId: id,
            giverId: envelope.giverId,
            giverName: envelope.giverName,
            iv: Buffer.from(fromBase64Url(envelope.iv)),
            ciphertext: Buffer.from(fromBase64Url(envelope.ciphertext)),
            now,
          });
        }
        return { version: version + 1 };
      },
    ),

    deleteEvent: (id: string): boolean => {
      const deleted = statements.deleteEvent.run(id).changes === 1;
      truncateWal();
      return deleted;
    },

    afterDraw: truncateWal,

    status: (eventId: string): EnvelopeStatus[] =>
      (
        statements.status.all(eventId) as Array<
          Omit<EnvelopeStatus, 'firstOpen'> & { firstAt: string | null; firstDevice: string | null }
        >
      ).map(({ firstAt, firstDevice, ...rest }) => ({
        ...rest,
        firstOpen: firstAt === null ? null : { at: firstAt, device: firstDevice ?? '' },
      })),

    /** What a link shows before it's opened: whose it is. Nothing else. */
    meta: (envelopeId: string): { giverName: string } | undefined =>
      statements.meta.get(envelopeId) as { giverName: string } | undefined,

    /** Records an open, then hands over the ciphertext and every open so far (this one included). */
    open: db.transaction(
      (
        envelopeId: string,
        device: string,
        now: string,
      ): { ciphertext: string; iv: string; opens: Open[] } | undefined => {
        const sealed = statements.sealed.get(envelopeId) as
          { ciphertext: Buffer; iv: Buffer } | undefined;
        if (!sealed) {
          return undefined;
        }
        statements.insertOpen.run(envelopeId, now, device);
        return {
          iv: toBase64Url(sealed.iv),
          ciphertext: toBase64Url(sealed.ciphertext),
          opens: statements.opens.all(envelopeId) as Open[],
        };
      },
    ),

    /** Deletes every event whose date (or last change, without one) is more than `days` days before `today`. */
    sweep: (days: number, today: string): number => {
      const { changes } = statements.sweep.run({ days, today });
      if (changes > 0) {
        truncateWal();
      }
      return changes;
    },
  };
};

export type Store = ReturnType<typeof createStore>;

/** The date after which the sweep deletes an event. */
export const deleteAfter = (
  record: Pick<EventRecord, 'details' | 'updatedAt'>,
  days: number,
): string => {
  const base = new Date(`${record.details.date ?? record.updatedAt.slice(0, 10)}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
};
