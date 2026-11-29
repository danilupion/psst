import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDatabase } from './db/client.js';
import { seedDemo } from './demo.js';
import { createStore } from './store.js';

const config = loadConfig(process.env);
const db = createDatabase(config.appDatabaseUrl);
const store = createStore(db);

// The server runs as psst_app, which owns nothing: the owner's connection is the migration Job's alone.
if (await store.connectedAsOwner()) {
  console.error(
    'APP_DATABASE_URL logs in as the schema owner: use the runtime role (psst_app) instead',
  );
  process.exit(1);
}

const app = buildApp({
  store,
  retentionDays: config.retentionDays,
  trustProxy: config.trustProxy,
  organizerCode: config.organizerCode,
  webRoot: config.webRoot,
  logger: { level: config.logLevel },
});

// Retention: at start, then hourly. Events go RETENTION_DAYS after their date, with their envelopes and opens.
const sweep = async (): Promise<void> => {
  try {
    const deleted = await store.sweep(config.retentionDays, new Date().toISOString().slice(0, 10));
    if (deleted > 0) {
      app.log.info({ deleted }, 'Retention: deleted past events');
    }
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    app.log.error({ code: typeof code === 'string' ? code : 'unknown' }, 'Retention sweep failed');
  }
};
await sweep();
const sweeper = setInterval(() => void sweep(), 60 * 60_000);
sweeper.unref();

const shutdown = async (): Promise<void> => {
  clearInterval(sweeper);
  await app.close();
  await db.destroy();
  process.exit(0);
};
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());

await app.listen({ host: config.host, port: config.port });

if (config.demo) {
  const origin = config.publicOrigin ?? `http://localhost:${config.port}`;
  // The one place a link is logged: a fictional demo event, on purpose.
  console.log(
    `\nDemo: open the organizer's page at\n\n  ${origin}${await seedDemo(store, new Date())}\n`,
  );
}
