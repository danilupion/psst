import { openEnvelope } from '@psst/domain/envelope';
import { uploadOf } from '@psst/domain/seal';
import { family } from '@psst/domain/testing/family';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';

import { API_CSP, PAGE_CSP } from '../src/security.js';
import { auth, createEvent, DETAILS, drawEvent, eventOf, harness, IPHONE } from './harness.js';

const households = () =>
  family({
    'Casa Ríos': ['Ana', 'Luis', '*Marta'],
    'Casa Soto': ['Pedro', 'Laura', '*Nora'],
    'Casa Vela': ['Sofía'],
  });

const withDraws = () => {
  const f = households();
  f.config.draws.push(f.classic(), f.kidsDraw());
  return f;
};

let running: Array<Awaited<ReturnType<typeof harness>>> = [];
const start = async (options: Parameters<typeof harness>[0] = {}) => {
  const server = await harness(options);
  running.push(server);
  return server;
};
afterEach(async () => {
  await Promise.all(running.map((server) => server.close()));
  running = [];
});

describe('events', () => {
  it('creates an event whose admin token is the only way in', async () => {
    const { app, db } = await start();
    const event = await createEvent(app);
    expect(event.id).toMatch(/^[\w-]{22}$/u);
    expect(event.adminToken).toMatch(/^[\w-]{43}$/u);

    const url = `/api/events/${event.id}`;
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(404);
    const wrong = `${event.adminToken.slice(0, -1)}${event.adminToken.endsWith('A') ? 'B' : 'A'}`;
    expect((await app.inject({ method: 'GET', url, headers: auth(wrong) })).statusCode).toBe(404);
    const ok = await app.inject({ method: 'GET', url, headers: auth(event.adminToken) });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ details: DETAILS, version: 1, drawnAt: null, envelopes: [] });

    // Only a hash of the token is stored.
    const { admin_token_hash: stored } = await db
      .selectFrom('app.events')
      .select('admin_token_hash')
      .executeTakeFirstOrThrow();
    expect(stored).toHaveLength(32);
    expect(stored.toString('utf8')).not.toContain(event.adminToken);
  });

  it('saves edits with optimistic concurrency, and refuses an inconsistent config', async () => {
    const { app } = await start();
    const event = await createEvent(app);
    const { config } = households();
    const url = `/api/events/${event.id}`;
    const saved = await app.inject({
      method: 'PUT',
      url,
      headers: auth(event.adminToken),
      payload: { version: 1, details: DETAILS, config },
    });
    expect(saved.json()).toEqual({ version: 2 });
    const stale = await app.inject({
      method: 'PUT',
      url,
      headers: auth(event.adminToken),
      payload: { version: 1, details: DETAILS, config },
    });
    expect(stale.statusCode).toBe(409);
    const dangling = await app.inject({
      method: 'PUT',
      url,
      headers: auth(event.adminToken),
      payload: {
        version: 2,
        details: DETAILS,
        config: { ...config, exclusions: [{ id: 'x1', from: 'nobody', to: 'p1', twoWay: false }] },
      },
    });
    expect(dangling.statusCode).toBe(422);
    expect(dangling.json()).toEqual({
      error: 'integrity',
      issues: ['Una exclusión menciona a alguien que ya no está en el evento.'],
    });
  });

  it('deletes an event with everything in it', async () => {
    const { app, db } = await start();
    const event = await createEvent(app);
    const givers = await drawEvent(app, event, withDraws().config);
    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/events/${event.id}`,
      headers: auth(event.adminToken),
    });
    expect(removed.statusCode).toBe(204);
    expect(await db.selectFrom('app.envelopes').select('id').execute()).toEqual([]);
    const meta = await app.inject({
      method: 'GET',
      url: `/api/envelopes/${givers[0]?.envelopeId}`,
    });
    expect(meta.statusCode).toBe(404);
  });

  it('asks for the organizer code when one is set', async () => {
    const { app } = await start({ organizerCode: 'turrón-2026' });
    expect((await app.inject({ method: 'GET', url: '/api/info' })).json()).toEqual({
      organizerCode: true,
      retentionDays: 60,
    });
    const without = await app.inject({
      method: 'POST',
      url: '/api/events',
      payload: { details: DETAILS },
    });
    expect(without.statusCode).toBe(403);
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/events',
      payload: { details: DETAILS, code: 'polvorón' },
    });
    expect(wrong.statusCode).toBe(403);
    const right = await app.inject({
      method: 'POST',
      url: '/api/events',
      payload: { details: DETAILS, code: 'turrón-2026' },
    });
    expect(right.statusCode).toBe(201);
  });
});

describe('draws', () => {
  it('stores one envelope per giver, in the config order, none for who only receives', async () => {
    const { app } = await start();
    const event = await createEvent(app);
    const { config } = withDraws();
    await drawEvent(app, event, config);
    const { envelopes, version } = await eventOf(app, event);
    expect(version).toBe(2);
    expect(envelopes.map((envelope) => envelope.giverName)).toEqual([
      'Ana',
      'Luis',
      'Pedro',
      'Laura',
      'Sofía',
    ]);
    expect(envelopes.every((envelope) => envelope.opens === 0 && envelope.firstOpen === null)).toBe(
      true,
    );
  });

  it('refuses envelopes that do not match the givers, their order, or one length', async () => {
    const { app } = await start();
    const event = await createEvent(app);
    const { config } = withDraws();
    const givers = await drawEvent(app, event, config);
    const uploads = givers.map(uploadOf);
    const post = async (envelopes: unknown[]) =>
      (
        await app.inject({
          method: 'POST',
          url: `/api/events/${event.id}/draw`,
          headers: auth(event.adminToken),
          payload: { version: 2, details: DETAILS, config, envelopes },
        })
      ).statusCode;
    expect(await post([...uploads].reverse())).toBe(422);
    expect(await post(uploads.slice(1))).toBe(422);
    const [first, ...rest] = uploads;
    if (!first) {
      throw new Error('Givers');
    }
    expect(await post([{ ...first, ciphertext: `${first.ciphertext}AAAAAAAA` }, ...rest])).toBe(
      422,
    );
    expect(await post([{ ...first, giverName: 'Alguien' }, ...rest])).toBe(422);
    // The real thing still goes through.
    expect(await post(uploads)).toBe(200);
  });

  it('re-drawing replaces every envelope and forgets their opens', async () => {
    const { app, db } = await start();
    const event = await createEvent(app);
    const { config } = withDraws();
    const before = await drawEvent(app, event, config);
    await app.inject({
      method: 'POST',
      url: `/api/envelopes/${before[0]?.envelopeId}/open`,
      payload: {},
    });
    const after = await drawEvent(app, event, config);
    for (const old of before) {
      const meta = await app.inject({ method: 'GET', url: `/api/envelopes/${old.envelopeId}` });
      expect(meta.statusCode).toBe(404);
    }
    expect(await db.selectFrom('app.opens').select('envelope_id').execute()).toEqual([]);
    const { envelopes } = await eventOf(app, event);
    expect(envelopes.map((envelope) => envelope.envelopeId)).toEqual(
      after.map((giver) => giver.envelopeId),
    );
  });
});

describe('envelopes', () => {
  it('shows whose a link is without opening it, and only a POST opens it', async () => {
    const { app } = await start();
    const event = await createEvent(app);
    const [ana] = await drawEvent(app, event, withDraws().config);
    if (!ana) {
      throw new Error('Ana gives');
    }
    const url = `/api/envelopes/${ana.envelopeId}`;
    // Previews, prefetchers, reloads: GETs never count, and never see the ciphertext.
    for (let visit = 0; visit < 3; visit += 1) {
      const meta = await app.inject({ method: 'GET', url });
      expect(meta.json()).toEqual({ giverName: 'Ana' });
    }
    expect((await eventOf(app, event)).envelopes[0]?.opens).toBe(0);

    const first = await app.inject({
      method: 'POST',
      url: `${url}/open`,
      headers: { 'user-agent': IPHONE },
      payload: {},
    });
    expect(first.statusCode).toBe(200);
    const opened = first.json<{
      iv: string;
      ciphertext: string;
      opens: Array<{ at: string; device: string }>;
    }>();
    expect(opened.opens).toEqual([{ at: expect.any(String), device: 'iPhone · Safari' }]);
    const payload = await openEnvelope({ envelopeId: ana.envelopeId, key: ana.key, ...opened });
    expect(payload.giver).toBe('Ana');
    expect(payload.assignments.map((assignment) => assignment.flavour)).toEqual([
      'classic',
      'kids',
    ]);

    const second = await app.inject({
      method: 'POST',
      url: `${url}/open`,
      headers: { 'user-agent': '' },
      payload: {},
    });
    expect(second.json<{ opens: unknown[] }>().opens).toEqual([
      { at: expect.any(String), device: 'iPhone · Safari' },
      { at: expect.any(String), device: 'Dispositivo desconocido' },
    ]);
    const status = (await eventOf(app, event)).envelopes[0];
    expect(status).toMatchObject({
      giverName: 'Ana',
      opens: 2,
      firstOpen: { device: 'iPhone · Safari' },
    });
  });

  it('opens only on a JSON request, which a cross-site form cannot send', async () => {
    const { app } = await start();
    const event = await createEvent(app);
    const [ana] = await drawEvent(app, event, withDraws().config);
    const url = `/api/envelopes/${ana?.envelopeId}/open`;
    const text = await app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'text/plain' },
      body: '{}',
    });
    expect(text.statusCode).toBe(415);
    const form = await app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'a=1',
    });
    expect(form.statusCode).toBe(415);
    expect((await app.inject({ method: 'POST', url })).statusCode).toBe(400);
    expect((await eventOf(app, event)).envelopes[0]?.opens).toBe(0);
  });

  it('answers unknown envelopes with 404, and rate-limits opens', async () => {
    const { app } = await start({ limits: { open: 3 } });
    expect((await app.inject({ method: 'GET', url: '/api/envelopes/nope' })).statusCode).toBe(404);
    const unknown = '/api/envelopes/AAAAAAAAAAAAAAAAAAAAAA/open';
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await app.inject({ method: 'POST', url: unknown, payload: {} })).statusCode).toBe(
        404,
      );
    }
    const limited = await app.inject({ method: 'POST', url: unknown, payload: {} });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBe('60');
  });
});

describe('headers', () => {
  it('sends a strict CSP and no Referer on pages, and no-store data from the API', async () => {
    const webRoot = mkdtempSync(join(tmpdir(), 'psst-web-'));
    mkdirSync(join(webRoot, 'assets'), { recursive: true });
    writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>Amigo Invisible</title>');
    writeFileSync(join(webRoot, 'assets', 'index-abc123.js'), 'console.log(1)');
    onTestFinished(() => rmSync(webRoot, { recursive: true, force: true }));
    const { app } = await start({ webRoot });

    for (const path of ['/', '/admin/abcdefghijklmnopqrstuv', '/s/abcdefghijklmnopqrstuv']) {
      const page = await app.inject({ method: 'GET', url: path });
      expect(page.statusCode).toBe(200);
      expect(page.headers['content-security-policy']).toBe(PAGE_CSP);
      expect(page.headers['referrer-policy']).toBe('no-referrer');
      expect(page.headers['x-frame-options']).toBe('DENY');
      expect(page.body).toContain('Amigo Invisible');
    }
    expect(PAGE_CSP).toContain("script-src 'self'");
    expect(PAGE_CSP).not.toContain('unsafe-inline');

    const asset = await app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
    expect(asset.headers['cache-control']).toContain('immutable');
    expect(asset.headers['content-type']).toContain('text/javascript');
    expect((await app.inject({ method: 'GET', url: '/nope' })).statusCode).toBe(404);

    const api = await app.inject({ method: 'GET', url: '/api/info' });
    expect(api.headers['content-security-policy']).toBe(API_CSP);
    expect(api.headers['cache-control']).toBe('no-store');
    expect(api.headers['referrer-policy']).toBe('no-referrer');
    const missing = await app.inject({ method: 'GET', url: '/api/nope' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'notFound' });
  });
});

describe('logs', () => {
  it('log requests without bodies, names, addresses, devices or ids', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const { app } = await start({ logger: { level: 'info', stream } });
    const event = await createEvent(app);
    const givers = await drawEvent(app, event, withDraws().config);
    const [ana] = givers;
    await app.inject({ method: 'GET', url: `/api/envelopes/${ana?.envelopeId}` });
    await app.inject({
      method: 'POST',
      url: `/api/envelopes/${ana?.envelopeId}/open`,
      headers: { 'user-agent': IPHONE },
      payload: {},
    });
    const log = lines.join('');
    expect(log).toContain('/api/envelopes/:id/open');
    expect(log).toContain('"statusCode":200');
    for (const secretish of [
      event.id,
      event.adminToken,
      ...givers.flatMap((giver) => [giver.envelopeId, giver.ciphertext.slice(0, 20), giver.key]),
      'Ana',
      'Marta',
      'iPhone',
      '127.0.0.1',
      'remoteAddress',
    ]) {
      expect(log).not.toContain(secretish);
    }
  });
});
