import type { FastifyInstance } from 'fastify';

import { type EventConfig, type EventDetails } from '@psst/domain/config';
import { cryptoRng } from '@psst/domain/random';
import { drawAndSeal, type SealedGiver, uploadOf } from '@psst/domain/seal';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type AppOptions, buildApp } from '../app.js';
import { openDatabase } from '../db.js';
import { createStore } from '../store.js';

export const DETAILS: EventDetails = {
  name: 'Navidad 2026 familia',
  date: '2026-12-24',
  budget: '30 €',
  notes: 'Cena en casa de la abuela',
};

/** A server on a fresh SQLite file in a temporary directory. */
export const harness = (options: Partial<AppOptions> = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'amigo-invisible-'));
  const db = openDatabase(dir);
  const store = createStore(db);
  const app = buildApp({ store, retentionDays: 60, trustProxy: false, ...options });
  return {
    app,
    db,
    dir,
    store,
    close: async (): Promise<void> => {
      await app.close();
      if (db.open) {
        db.close();
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
};

export const auth = (token: string) => ({ authorization: `Bearer ${token}` });

export interface Created {
  id: string;
  adminToken: string;
}

export const createEvent = async (
  app: FastifyInstance,
  details: EventDetails = DETAILS,
): Promise<Created> => {
  const response = await app.inject({ method: 'POST', url: '/api/events', payload: { details } });
  if (response.statusCode !== 201) {
    throw new Error(`create: ${response.statusCode} ${response.body}`);
  }
  return response.json<Created>();
};

export const eventOf = async (app: FastifyInstance, { id, adminToken }: Created) =>
  (await app.inject({ method: 'GET', url: `/api/events/${id}`, headers: auth(adminToken) })).json<{
    version: number;
    envelopes: Array<{
      envelopeId: string;
      giverId: string;
      giverName: string;
      opens: number;
      firstOpen: { at: string; device: string } | null;
    }>;
  }>();

/** Exactly what the organizer's browser does: draw, build, encrypt, upload everything but the keys. */
export const drawEvent = async (
  app: FastifyInstance,
  event: Created,
  config: EventConfig,
  details: EventDetails = DETAILS,
): Promise<SealedGiver[]> => {
  const outcome = await drawAndSeal(details, config, cryptoRng());
  if (!outcome.ok) {
    throw new Error(`draw: ${JSON.stringify(outcome)}`);
  }
  const { version } = await eventOf(app, event);
  const response = await app.inject({
    method: 'POST',
    url: `/api/events/${event.id}/draw`,
    headers: auth(event.adminToken),
    payload: { version, details, config, envelopes: outcome.givers.map(uploadOf) },
  });
  if (response.statusCode !== 200) {
    throw new Error(`draw: ${response.statusCode} ${response.body}`);
  }
  return outcome.givers;
};

export const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
