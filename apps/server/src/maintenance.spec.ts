import { family } from '@psst/domain/testing/family';
import { afterEach, describe, expect, it } from 'vitest';

import { deviceLabel } from './device.js';
import { deleteAfter } from './store.js';
import { createEvent, DETAILS, drawEvent, harness } from './testing/harness.js';
import { visitorAddress } from './visitor.js';

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

describe('retention', () => {
  it('deletes events, envelopes and opens N days after the event date', async () => {
    const server = harness();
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

    expect(server.store.sweep(60, '2027-02-22')).toBe(0);
    expect(server.store.sweep(60, '2027-02-23')).toBe(1);
    expect(server.store.event(christmas.id)).toBeUndefined();
    expect(server.store.event(later.id)).toBeDefined();
    const count = (table: string) =>
      server.db.prepare(`SELECT count(*) FROM ${table}`).pluck().get();
    expect(count('envelopes')).toBe(0);
    expect(count('opens')).toBe(0);
  });

  it('counts from the last change when an event has no date', () => {
    expect(
      deleteAfter(
        { details: { ...DETAILS, date: null }, updatedAt: '2026-11-29T10:00:00.000Z' },
        60,
      ),
    ).toBe('2027-01-28');
    expect(deleteAfter({ details: DETAILS, updatedAt: '2026-11-29T10:00:00.000Z' }, 60)).toBe(
      '2027-02-22',
    );
  });
});

describe('deviceLabel', () => {
  it.each([
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      'iPhone · Safari',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
      'iPhone · Chrome',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      'Android · Chrome',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
      'Android · Samsung Internet',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
      'Android · WebView',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      'Windows · Edge',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:133.0) Gecko/20100101 Firefox/133.0',
      'Mac · Firefox',
    ],
    [undefined, 'Dispositivo desconocido'],
    ['curl/8.7.1', 'Otro sistema · otro navegador'],
  ])('labels %s', (agent, label) => {
    expect(deviceLabel(agent)).toBe(label);
  });
});

describe('visitorAddress', () => {
  it('takes the last forwarded address only behind a proxy', () => {
    expect(visitorAddress('203.0.113.9, 198.51.100.7', '10.0.0.5', true)).toBe('198.51.100.7');
    expect(visitorAddress('203.0.113.9', '10.0.0.5', false)).toBe('10.0.0.5');
    expect(visitorAddress('not-an-ip', '10.0.0.5', true)).toBe('10.0.0.5');
    expect(visitorAddress(undefined, undefined, true)).toBe('unknown');
  });
});
