import { base64UrlLength, fromBase64Url, toBase64Url } from '@psst/domain/bytes';
import {
  emptyConfig,
  eventConfigSchema,
  eventDetailsSchema,
  giversOf,
  LIMITS,
} from '@psst/domain/config';
import { isEnvelopeId, isIv, MAX_CIPHERTEXT_BYTES, PAD_BLOCK } from '@psst/domain/envelope';
import { integrityIssues, readinessIssues } from '@psst/domain/validate';
import Fastify, {
  type FastifyInstance,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

import { deviceLabel } from './device.js';
import { createRateLimiter, visitorKey } from './rate-limit.js';
import { API_CSP, commonHeaders } from './security.js';
import { serveWeb } from './static.js';
import { deleteAfter, type EventRecord, type Store } from './store.js';
import { visitorAddress } from './visitor.js';

export interface Limits {
  /** Events created per visitor per hour. */
  create: number;
  /** Organizer requests (every edit autosaves) per visitor per minute. */
  admin: number;
  /** Link previews (whose link is it) per visitor per minute. */
  meta: number;
  /** Opens per visitor per minute. */
  open: number;
}

const DEFAULT_LIMITS: Limits = { create: 10, admin: 300, meta: 60, open: 10 };

export interface AppOptions {
  store: Store;
  retentionDays: number;
  trustProxy: boolean;
  organizerCode?: string | undefined;
  /** The built web app; without it, the API only (tests). */
  webRoot?: string | undefined;
  logger?: FastifyServerOptions['logger'];
  limits?: Partial<Limits>;
  now?: () => Date;
}

/** An answer the API gives on purpose: a status and a small JSON body, never an internal message. */
class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly body: Record<string, unknown>,
  ) {
    super(String(body.error));
  }
}

const EVENT_ID = /^[\w-]{22}$/u;
const ADMIN_TOKEN = /^Bearer ([\w-]{43})$/u;

const hashToken = (token: string): Buffer => createHash('sha256').update(token).digest();

const sameSecret = (given: string, expected: string): boolean =>
  timingSafeEqual(hashToken(given), hashToken(expected));

const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Refusal(400, { error: 'invalid' });
  }
  return result.data;
};

const createBody = z.object({
  details: eventDetailsSchema,
  code: z.string().max(200).optional(),
});

const updateBody = z.object({
  version: z.number().int().positive(),
  details: eventDetailsSchema,
  config: eventConfigSchema,
});

const envelopeBody = z.object({
  envelopeId: z.string().refine(isEnvelopeId),
  giverId: z.string().max(32),
  giverName: z.string().max(LIMITS.name),
  iv: z.string().refine(isIv),
  ciphertext: z
    .string()
    .max(base64UrlLength(MAX_CIPHERTEXT_BYTES))
    .regex(/^[\w-]+$/u),
});

const drawBody = updateBody.extend({
  envelopes: z.array(envelopeBody).min(1).max(LIMITS.people),
});

/** Request logs: the method, the route's pattern and the status. No body, no address, no User-Agent, no ids. */
const serializers = {
  req: (request: { method: string; routeOptions?: { url?: string | undefined } | undefined }) => ({
    method: request.method,
    route: request.routeOptions?.url ?? 'unmatched',
  }),
  res: (reply: { statusCode: number }) => ({ statusCode: reply.statusCode }),
};

export const buildApp = ({
  store,
  retentionDays,
  trustProxy,
  organizerCode,
  webRoot,
  logger = false,
  limits = {},
  now = () => new Date(),
}: AppOptions): FastifyInstance => {
  const app = Fastify({
    logger: logger === false || logger === true ? logger : { ...logger, serializers },
    // Longer than a reverse proxy's usual idle timeout (60s), so the proxy closes idle connections first.
    keepAliveTimeout: 75_000,
    // A family's draw is a few tens of kilobytes.
    bodyLimit: 2 * 1024 * 1024,
  });

  const rates = { ...DEFAULT_LIMITS, ...limits };
  const limiters = {
    create: createRateLimiter({ limit: rates.create, windowMs: 60 * 60_000 }),
    admin: createRateLimiter({ limit: rates.admin, windowMs: 60_000 }),
    meta: createRateLimiter({ limit: rates.meta, windowMs: 60_000 }),
    open: createRateLimiter({ limit: rates.open, windowMs: 60_000 }),
  };
  const limit = (name: keyof typeof limiters, request: FastifyRequest): void => {
    const visitor = visitorKey(
      visitorAddress(request.headers['x-forwarded-for'], request.ip, trustProxy),
    );
    if (!limiters[name](`${name}:${visitor}`)) {
      throw new Refusal(429, { error: 'rateLimited' });
    }
  };

  // A fault never reaches the client as its message, nor the log with a request's data.
  app.setErrorHandler(async (error, request, reply) => {
    if (error instanceof Refusal) {
      if (error.status === 429) {
        void reply.header('retry-after', '60');
      }
      return reply.code(error.status).send(error.body);
    }
    const { statusCode, code } = (error ?? {}) as { statusCode?: unknown; code?: unknown };
    if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send({ error: 'invalid' });
    }
    request.log.error({ code: typeof code === 'string' ? code : 'unknown' }, 'Request failed');
    return reply.code(500).send({ error: 'unexpected' });
  });
  app.setNotFoundHandler(async (_request, reply) => {
    commonHeaders(reply);
    return reply.code(404).send({ error: 'notFound' });
  });

  // Liveness only; not logged, since probes run every few seconds.
  app.get('/healthz', { logLevel: 'silent' }, async () => ({ status: 'ok' }));

  const adminEvent = async (
    request: FastifyRequest<{ Params: { id: string } }>,
  ): Promise<EventRecord> => {
    limit('admin', request);
    const { id } = request.params;
    const record = EVENT_ID.test(id) ? await store.event(id) : undefined;
    const token = ADMIN_TOKEN.exec(request.headers.authorization ?? '')?.[1];
    // A missing event and a wrong token look the same: no way to probe for events.
    if (!record || !token || !timingSafeEqual(hashToken(token), record.adminTokenHash)) {
      throw new Refusal(404, { error: 'notFound' });
    }
    return record;
  };

  const eventView = async (record: EventRecord) => ({
    id: record.id,
    details: record.details,
    config: record.config,
    version: record.version,
    drawnVersion: record.drawnVersion,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    drawnAt: record.drawnAt,
    deleteAfter: deleteAfter(record, retentionDays),
    envelopes: await store.status(record.id),
  });

  const written = <T>(result: 'conflict' | 'missing' | T): T => {
    if (result === 'missing') {
      throw new Refusal(404, { error: 'notFound' });
    }
    if (result === 'conflict') {
      throw new Refusal(409, { error: 'conflict' });
    }
    return result;
  };

  void app.register(
    async (api) => {
      // JSON bodies only: a cross-site form can send text/plain without a preflight, and could fake an open.
      api.removeContentTypeParser('text/plain');
      api.addHook('onRequest', async (_request, reply) => {
        commonHeaders(reply)
          .header('cache-control', 'no-store')
          .header('content-security-policy', API_CSP);
      });

      api.get('/info', async () => ({ organizerCode: organizerCode !== undefined, retentionDays }));

      api.post('/events', async (request, reply) => {
        limit('create', request);
        const { details, code } = parse(createBody, request.body);
        if (
          organizerCode !== undefined &&
          (code === undefined || !sameSecret(code, organizerCode))
        ) {
          throw new Refusal(403, { error: 'organizerCode' });
        }
        const id = toBase64Url(randomBytes(16));
        const adminToken = toBase64Url(randomBytes(32));
        // Only the token's hash is stored: whoever reads the database can't act as the organizer.
        await store.createEvent(
          id,
          details,
          emptyConfig(),
          hashToken(adminToken),
          now().toISOString(),
        );
        return reply.code(201).send({ id, adminToken });
      });

      api.get<{ Params: { id: string } }>('/events/:id', async (request) =>
        eventView(await adminEvent(request)),
      );

      api.put<{ Params: { id: string } }>('/events/:id', async (request) => {
        const record = await adminEvent(request);
        const { version, details, config } = parse(updateBody, request.body);
        const issues = integrityIssues(config);
        if (issues.length > 0) {
          throw new Refusal(422, {
            error: 'integrity',
            issues: issues.map((issue) => issue.message),
          });
        }
        return written(
          await store.update(record.id, version, details, config, now().toISOString()),
        );
      });

      api.post<{ Params: { id: string } }>('/events/:id/draw', async (request) => {
        const record = await adminEvent(request);
        const { version, details, config, envelopes } = parse(drawBody, request.body);
        const issues = [...integrityIssues(config), ...readinessIssues(config)];
        if (issues.length > 0) {
          throw new Refusal(422, {
            error: 'integrity',
            issues: issues.map((issue) => issue.message),
          });
        }
        // One envelope per giver, in the config's order (never an order that follows from the results), each under
        // its giver's name, all of one length (so sizes give no name away).
        const givers = giversOf(config);
        const lengths = new Set(
          envelopes.map((envelope) => fromBase64Url(envelope.ciphertext).length),
        );
        const [length = 0] = lengths;
        if (
          envelopes.length !== givers.length ||
          envelopes.some(
            (envelope, index) =>
              envelope.giverId !== givers[index]?.id || envelope.giverName !== givers[index]?.name,
          ) ||
          new Set(envelopes.map((envelope) => envelope.envelopeId)).size !== envelopes.length ||
          lengths.size !== 1 ||
          length < PAD_BLOCK + 16
        ) {
          throw new Refusal(422, { error: 'envelopes' });
        }
        const at = now().toISOString();
        const result = written(
          await store.replaceEnvelopes(record.id, version, details, config, envelopes, at),
        );
        return { version: result.version, drawnAt: at };
      });

      api.delete<{ Params: { id: string } }>('/events/:id', async (request, reply) => {
        const record = await adminEvent(request);
        await store.deleteEvent(record.id);
        return reply.code(204).send();
      });

      // Loading a link fetches only whose it is: a preview or a prefetch is not an open.
      api.get<{ Params: { id: string } }>('/envelopes/:id', async (request) => {
        limit('meta', request);
        const meta = isEnvelopeId(request.params.id)
          ? await store.meta(request.params.id)
          : undefined;
        if (!meta) {
          throw new Refusal(404, { error: 'notFound' });
        }
        return meta;
      });

      // Only a tap on «Descubrir» POSTs here: the open is recorded, then the ciphertext handed over.
      api.post<{ Params: { id: string } }>('/envelopes/:id/open', async (request) => {
        limit('open', request);
        parse(z.object({}), request.body);
        const opened = isEnvelopeId(request.params.id)
          ? await store.open(
              request.params.id,
              deviceLabel(request.headers['user-agent']),
              now().toISOString(),
            )
          : undefined;
        if (!opened) {
          throw new Refusal(404, { error: 'notFound' });
        }
        return opened;
      });

      api.setNotFoundHandler(async (_request, reply) =>
        reply.code(404).send({ error: 'notFound' }),
      );
    },
    { prefix: '/api' },
  );

  if (webRoot !== undefined) {
    void app.register(async (web) => {
      web.addHook('onRequest', async (request, reply) => {
        if (request.url.startsWith('/api/')) {
          commonHeaders(reply).header('cache-control', 'no-store');
          return reply.code(404).send({ error: 'notFound' });
        }
        return undefined;
      });
      serveWeb(web, webRoot);
    });
  }

  return app;
};
