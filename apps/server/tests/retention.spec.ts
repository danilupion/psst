import { family } from '@psst/domain/testing/family';
import { afterEach, describe, expect, it } from 'vitest';

import { createEvent, DETAILS, drawEvent, harness } from './harness.js';

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

describe('retention', () => {
  it('deletes events, envelopes and opens N days after the event date', async () => {
    const server = await harness();
    close = server.close;
    const f = family({ A: ['Ana', 'Luis'], B: ['Pedro', 'Laura'] });
    f.config.draws.push(f.classic());
    const christmas = await createEvent(server.app, { ...DETAILS, date: '2026-12-24' });
    const [giver] = await drawEvent(server.app, christmas, f.config);
    await server.app.inject({
      method: 'POST',
      url: `/api/envelopes/${giver?.envelopeId}/open`,
      payload: {},
    });
    const later = await createEvent(server.app, { ...DETAILS, date: '2027-01-06' });

    expect(await server.store.sweep(60, '2027-02-22')).toBe(0);
    expect(await server.store.sweep(60, '2027-02-23')).toBe(1);
    expect(await server.store.event(christmas.id)).toBeUndefined();
    expect(await server.store.event(later.id)).toBeDefined();
    const envelopes = await server.db.selectFrom('app.envelopes').select('id').execute();
    const opens = await server.db.selectFrom('app.opens').select('envelope_id').execute();
    expect(envelopes).toEqual([]);
    expect(opens).toEqual([]);
  });

  it('counts from the last change when an event has no date', async () => {
    const server = await harness();
    close = server.close;
    await createEvent(server.app, { ...DETAILS, date: null });
    const today = new Date();
    const at = (days: number) => {
      const date = new Date(today);
      date.setUTCDate(date.getUTCDate() + days);
      return date.toISOString().slice(0, 10);
    };
    expect(await server.store.sweep(60, at(60))).toBe(0);
    expect(await server.store.sweep(60, at(61))).toBe(1);
  });
});
