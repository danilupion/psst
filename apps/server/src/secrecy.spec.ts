import { openEnvelope } from '@psst/domain/envelope';
import { family } from '@psst/domain/testing/family';
import Database from 'better-sqlite3';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { DATABASE_FILE } from './db.js';
import { createEvent, drawEvent, eventOf, harness } from './testing/harness.js';

/**
 * The server never holds a pair. After real draws (and a re-draw, and opens), read the database's raw files as a
 * server admin would and look for every receiver's name.
 *
 * Names are not secret in themselves (the organizer's config lists the people, and envelopes carry givers' names),
 * so a name may appear exactly as often as those permitted places hold it. Any extra copy, a ciphertext left in the
 * clear, a results column, a deleted row lingering on disk, fails the test. Names are distinctive, so a random byte
 * sequence won't match them.
 */
const raw = (dir: string): Buffer =>
  Buffer.concat(
    readdirSync(dir)
      .filter((name) => name.startsWith(DATABASE_FILE))
      .map((name) => readFileSync(join(dir, name))),
  );

const occurrences = (haystack: Buffer, needle: string): number => {
  const bytes = Buffer.from(needle, 'utf8');
  let found = 0;
  for (let at = haystack.indexOf(bytes); at !== -1; at = haystack.indexOf(bytes, at + 1)) {
    found += 1;
  }
  return found;
};

const countIn = (texts: readonly string[], needle: string): number =>
  texts.reduce((sum, text) => sum + text.split(needle).length - 1, 0);

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

describe('secrecy at rest', () => {
  it('leaves no receiver anywhere in the database files beyond the participant list', async () => {
    const server = harness();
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
    await drawEvent(server.app, event, f.config);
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

    // While running: what's in the files, WAL included, must never look like a payload.
    const live = raw(server.dir);
    for (const marker of ['"receiver"', '"coGivers"', '"assignments"', '"sameUnit"']) {
      expect(occurrences(live, marker)).toBe(0);
    }
    for (const giver of givers) {
      expect(occurrences(live, giver.key)).toBe(0);
    }

    // Stopped: the WAL is checkpointed into the database file; count every name against the permitted places.
    await server.app.close();
    server.db.close();
    expect(existsSync(join(server.dir, `${DATABASE_FILE}-wal`))).toBe(false);
    const file = raw(server.dir);

    const readonly = new Database(join(server.dir, DATABASE_FILE), { readonly: true });
    const permitted = [
      ...(
        readonly
          .prepare(
            "SELECT name, coalesce(budget, ''), coalesce(notes, ''), config_json FROM events",
          )
          .raw()
          .all() as string[][]
      ).flat(),
      ...(readonly.prepare('SELECT giver_name FROM envelopes').pluck().all() as string[]),
    ];
    const columns = readonly
      .prepare(
        "SELECT name FROM pragma_table_info('envelopes') UNION ALL SELECT name FROM pragma_table_info('opens')",
      )
      .pluck()
      .all();
    readonly.close();
    expect(columns).not.toContain('receiver');
    expect(columns).not.toContain('receiver_name');

    for (const name of receivers) {
      expect({ name, copies: occurrences(file, name) }).toEqual({
        name,
        copies: countIn(permitted, name),
      });
    }
  });
});
