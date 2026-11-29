import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db.js';
import { seedDemo } from './demo.js';
import { createStore } from './store.js';

const config = loadConfig(process.env);
const db = openDatabase(config.dataDir);
const store = createStore(db);

const app = buildApp({
  store,
  retentionDays: config.retentionDays,
  trustProxy: config.trustProxy,
  organizerCode: config.organizerCode,
  webRoot: config.webRoot,
  logger: { level: config.logLevel },
});

// Retention: at start, then hourly. Events go RETENTION_DAYS after their date, with their envelopes and opens.
const sweep = (): void => {
  const deleted = store.sweep(config.retentionDays, new Date().toISOString().slice(0, 10));
  if (deleted > 0) {
    app.log.info({ deleted }, 'Retention: deleted past events');
  }
};
sweep();
const sweeper = setInterval(sweep, 60 * 60_000);
sweeper.unref();

const shutdown = async (): Promise<void> => {
  clearInterval(sweeper);
  await app.close();
  db.close();
  process.exit(0);
};
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());

await app.listen({ host: config.host, port: config.port });

if (config.demo) {
  const origin = config.publicOrigin ?? `http://localhost:${config.port}`;
  // The one place a link is logged: a fictional demo event, on purpose.
  console.log(
    `\nDemo: open the organizer's page at\n\n  ${origin}${seedDemo(store, new Date())}\n`,
  );
}
