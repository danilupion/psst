import { openEnvelope } from '@psst/domain/envelope';
import { family } from '@psst/domain/testing/family';
import pg from 'pg';
import { afterEach, describe, expect, it } from 'vitest';

import { superuserUrl } from './env.js';
import { createEvent, drawEvent, eventOf, harness } from './harness.js';

/**
 * The server never holds a pair. After real draws (a re-draw and opens included), look at the database the way a
 * server admin or a backup would, and look for every receiver's name.
 *
 * Names are not secret in themselves (the organizer's config lists the people, and envelopes carry givers' names), so
 * a name may appear exactly as often as those permitted places hold it. Any extra copy (a results column, a payload
 * stored in the clear) fails the test. The names are distinctive, so no other text matches them by chance.
 */
const PAYLOAD_MARKERS = ['"receiver"', '"coGivers"', '"assignments"', '"sameUnit"'];

const occurrences = (haystack: string | Buffer, needle: string): number => {
  const text = Buffer.isBuffer(haystack) ? haystack : Buffer.from(haystack, 'utf8');
  const bytes = Buffer.from(needle, 'utf8');
  let found = 0;
  for (let at = text.indexOf(bytes); at !== -1; at = text.indexOf(bytes, at + 1)) {
    found += 1;
  }
  return found;
};

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

describe('secrecy at rest', () => {
  it('leaves no receiver anywhere in the database beyond the participant list', async () => {
    const server = await harness();
    close = server.close;
    const f = family({
      'Casa Ríos': ['Aurelio', 'Begoña', '*Celestino', '*Dorotea'],
      'Casa Soto': ['Eustaquio', 'Filomena', '*Gumersindo'],
      'Casa Vela': ['Hermenegilda', 'Indalecio'],
      'Piso de Jacinta': ['Jacinta'],
    });
    f.config.exclusions.push(f.exclude('Jacinta', 'Aurelio'));
    f.config.draws.push(f.classic(undefined, { singleLoop: true }), f.kidsDraw());

    const event = await createEvent(server.app);
    const first = await drawEvent(server.app, event, f.config);
    const givers = await drawEvent(server.app, event, f.config);
    // Some opens, as on the day.
    const receivers = new Set<string>();
    for (const giver of givers) {
      const opened = await server.app.inject({
        method: 'POST',
        url: `/api/envelopes/${giver.envelopeId}/open`,
        payload: {},
      });
      const { iv, ciphertext } = opened.json<{ iv: string; ciphertext: string }>();
      const payload = await openEnvelope({
        envelopeId: giver.envelopeId,
        key: giver.key,
        iv,
        ciphertext,
      });
      for (const assignment of payload.assignments) {
        if (assignment.flavour === 'classic') {
          receivers.add(assignment.receiver);
        } else {
          for (const kid of assignment.kids) {
            receivers.add(kid.name);
          }
        }
      }
    }
    expect((await eventOf(server.app, event)).envelopes).toHaveLength(7);
    // Every adult and every kid receives something.
    expect(receivers.size).toBe(10);

    const superuser = new pg.Client({ connectionString: superuserUrl() });
    await superuser.connect();
    try {
      // 1. No column anywhere could hold a receiver.
      const columns = await superuser.query<{ column: string }>(
        `SELECT table_name || '.' || column_name AS column FROM information_schema.columns
         WHERE table_schema NOT IN ('pg_catalog', 'information_schema')`,
      );
      expect(
        columns.rows
          .map((row) => row.column)
          .filter((column) => /receiver|result|pair|key$/u.test(column)),
      ).toEqual([]);

      // 2. Every row of every table, as a dump (a backup) holds it, against the permitted places.
      const tables = await superuser.query<{ name: string }>(
        `SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables WHERE schemaname IN ('app', 'public')`,
      );
      let everything = '';
      for (const { name } of tables.rows) {
        const rows = await superuser.query<{ row: string }>(`SELECT t::text AS row FROM ${name} t`);
        everything += rows.rows.map((row) => row.row).join('\n');
      }
      const permitted = (
        await superuser.query<{ text: string }>(
          `SELECT concat_ws(' ', name, budget, notes, config_json::text) AS text FROM app.events
             UNION ALL SELECT giver_name FROM app.envelopes`,
        )
      ).rows
        .map((row) => row.text)
        .join('\n');
      for (const marker of PAYLOAD_MARKERS) {
        expect(occurrences(everything, marker)).toBe(0);
      }
      for (const name of receivers) {
        expect({ name, copies: occurrences(everything, name) }).toEqual({
          name,
          copies: occurrences(permitted, name),
        });
      }

      // 3. The tables' files on disk, dead rows (the first draw's envelopes) and TOAST included: nothing shaped like
      // a payload, and never a key.
      await superuser.query('CHECKPOINT');
      const files = await superuser.query<{ bytes: Buffer }>(
        `SELECT pg_read_binary_file(pg_relation_filepath(c.oid)) AS bytes
         FROM pg_class c
         WHERE pg_relation_filepath(c.oid) IS NOT NULL
           AND (c.relnamespace = 'app'::regnamespace
             OR c.oid IN (SELECT reltoastrelid FROM pg_class WHERE relnamespace = 'app'::regnamespace))`,
      );
      expect(files.rows.length).toBeGreaterThan(3);
      const disk = Buffer.concat(files.rows.map((row) => row.bytes));
      for (const marker of PAYLOAD_MARKERS) {
        expect(occurrences(disk, marker)).toBe(0);
      }
      for (const giver of [...first, ...givers]) {
        expect(occurrences(disk, giver.key)).toBe(0);
      }
      // And the scan reads the real data: the givers' names, which the envelopes hold in plaintext, are there.
      expect(occurrences(disk, 'Aurelio')).toBeGreaterThan(0);
    } finally {
      await superuser.end();
    }
  });
});
