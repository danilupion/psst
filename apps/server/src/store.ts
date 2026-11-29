import { fromBase64Url, toBase64Url } from '@psst/domain/bytes';
import { type EventConfig, type EventDetails } from '@psst/domain/config';
import { sql } from 'kysely';

import type { Database } from './db/client.js';

/**
 * Every query the server runs, as psst_app. Times go in and out as ISO 8601 strings in UTC; dates as YYYY-MM-DD.
 */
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

const iso = (value: Date | string): string => new Date(value).toISOString();

const detailsColumns = (details: EventDetails, config: EventConfig) => ({
  name: details.name,
  date: details.date,
  budget: details.budget,
  notes: details.notes,
  config_json: JSON.stringify(config),
});

export const createStore = (db: Database) => {
  const missingOrConflict = async (id: string): Promise<'conflict' | 'missing'> => {
    const found = await db
      .selectFrom('app.events')
      .select('id')
      .where('id', '=', id)
      .executeTakeFirst();
    return found ? 'conflict' : 'missing';
  };

  return {
    createEvent: async (
      id: string,
      details: EventDetails,
      config: EventConfig,
      hash: Buffer,
      now: string,
    ): Promise<void> => {
      await db
        .insertInto('app.events')
        .values({
          id,
          ...detailsColumns(details, config),
          admin_token_hash: hash,
          created_at: now,
          updated_at: now,
        })
        .execute();
    },

    event: async (id: string): Promise<EventRecord | undefined> => {
      const row = await db
        .selectFrom('app.events')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();
      if (!row) {
        return undefined;
      }
      return {
        id: row.id,
        details: { name: row.name, date: row.date, budget: row.budget, notes: row.notes },
        config: row.config_json as unknown as EventConfig,
        adminTokenHash: row.admin_token_hash,
        version: row.version,
        drawnVersion: row.drawn_version,
        createdAt: iso(row.created_at),
        updatedAt: iso(row.updated_at),
        drawnAt: row.drawn_at === null ? null : iso(row.drawn_at),
      };
    },

    /** Saves edits, if nobody else saved since `version` (optimistic concurrency). */
    update: async (
      id: string,
      version: number,
      details: EventDetails,
      config: EventConfig,
      now: string,
    ): Promise<Write> => {
      const result = await db
        .updateTable('app.events')
        .set({ ...detailsColumns(details, config), version: version + 1, updated_at: now })
        .where('id', '=', id)
        .where('version', '=', version)
        .executeTakeFirst();
      return result.numUpdatedRows === 1n ? { version: version + 1 } : missingOrConflict(id);
    },

    /**
     * A draw: the config it was drawn from and the new envelopes, replacing every earlier envelope (and their opens,
     * by cascade) in one transaction.
     */
    replaceEnvelopes: async (
      id: string,
      version: number,
      details: EventDetails,
      config: EventConfig,
      envelopes: readonly EnvelopeUpload[],
      now: string,
    ): Promise<Write> => {
      const written = await db.transaction().execute(async (trx) => {
        const result = await trx
          .updateTable('app.events')
          .set({
            ...detailsColumns(details, config),
            version: version + 1,
            drawn_version: version + 1,
            updated_at: now,
            drawn_at: now,
          })
          .where('id', '=', id)
          .where('version', '=', version)
          .executeTakeFirst();
        if (result.numUpdatedRows !== 1n) {
          return false;
        }
        await trx.deleteFrom('app.envelopes').where('event_id', '=', id).execute();
        await trx
          .insertInto('app.envelopes')
          .values(
            envelopes.map((envelope, position) => ({
              id: envelope.envelopeId,
              event_id: id,
              giver_id: envelope.giverId,
              giver_name: envelope.giverName,
              position,
              iv: Buffer.from(fromBase64Url(envelope.iv)),
              ciphertext: Buffer.from(fromBase64Url(envelope.ciphertext)),
              created_at: now,
            })),
          )
          .execute();
        return true;
      });
      return written ? { version: version + 1 } : missingOrConflict(id);
    },

    deleteEvent: async (id: string): Promise<boolean> => {
      const result = await db.deleteFrom('app.events').where('id', '=', id).executeTakeFirst();
      return result.numDeletedRows === 1n;
    },

    status: async (eventId: string): Promise<EnvelopeStatus[]> => {
      const rows = await db
        .selectFrom('app.envelopes as e')
        .leftJoin(
          (eb) =>
            eb
              .selectFrom('app.opens')
              .select([
                'envelope_id',
                sql<string>`count(*)`.as('opens'),
                sql<Date>`min(opened_at)`.as('first_at'),
                sql<string>`(array_agg(device_label ORDER BY opened_at))[1]`.as('first_device'),
              ])
              .groupBy('envelope_id')
              .as('o'),
          (join) => join.onRef('o.envelope_id', '=', 'e.id'),
        )
        .select(['e.id', 'e.giver_id', 'e.giver_name', 'o.opens', 'o.first_at', 'o.first_device'])
        .where('e.event_id', '=', eventId)
        .orderBy('e.position')
        .execute();
      return rows.map((row) => ({
        envelopeId: row.id,
        giverId: row.giver_id,
        giverName: row.giver_name,
        opens: Number(row.opens ?? 0),
        firstOpen: row.first_at ? { at: iso(row.first_at), device: row.first_device ?? '' } : null,
      }));
    },

    /** What a link shows before it's opened: whose it is. Nothing else. */
    meta: async (envelopeId: string): Promise<{ giverName: string } | undefined> => {
      const row = await db
        .selectFrom('app.envelopes')
        .select('giver_name')
        .where('id', '=', envelopeId)
        .executeTakeFirst();
      return row ? { giverName: row.giver_name } : undefined;
    },

    /** Records an open, then hands over the ciphertext and every open so far (this one included). */
    open: async (
      envelopeId: string,
      device: string,
      now: string,
    ): Promise<{ ciphertext: string; iv: string; opens: Open[] } | undefined> =>
      db.transaction().execute(async (trx) => {
        const sealed = await trx
          .selectFrom('app.envelopes')
          .select(['iv', 'ciphertext'])
          .where('id', '=', envelopeId)
          .executeTakeFirst();
        if (!sealed) {
          return undefined;
        }
        await trx
          .insertInto('app.opens')
          .values({ envelope_id: envelopeId, opened_at: now, device_label: device })
          .execute();
        const opens = await trx
          .selectFrom('app.opens')
          .select(['opened_at', 'device_label'])
          .where('envelope_id', '=', envelopeId)
          .orderBy('opened_at')
          .execute();
        return {
          iv: toBase64Url(sealed.iv),
          ciphertext: toBase64Url(sealed.ciphertext),
          opens: opens.map((open) => ({ at: iso(open.opened_at), device: open.device_label })),
        };
      }),

    /** Deletes every event whose date (or last change, without one) is more than `days` days before `today`. */
    sweep: async (days: number, today: string): Promise<number> => {
      const result = await db
        .deleteFrom('app.events')
        .where(
          sql<boolean>`coalesce(date, (updated_at AT TIME ZONE 'UTC')::date) + ${days}::integer < ${today}::date`,
        )
        .executeTakeFirst();
      return Number(result.numDeletedRows);
    },

    /** Whether the connection logs in as the schema's owner: the server must not (the owner runs migrations only). */
    connectedAsOwner: async (): Promise<boolean> => {
      const { rows } = await sql<{ owner: boolean }>`
        SELECT pg_get_userbyid(nspowner) = current_user AS owner FROM pg_namespace WHERE nspname = 'app'
      `.execute(db);
      return rows[0]?.owner ?? false;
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
