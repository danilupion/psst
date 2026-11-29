// Before every end-to-end run: the e2e database exists (made on first use) and is rebuilt from the migrations, as
// the owner, as in production. Then Playwright starts the server on it, as psst_app. Run directly by Node (type
// stripping).
import { resolveBinary } from 'dbmate';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';

import { DATABASE, urls } from './env.ts';

const run = promisify(execFile);
const db = urls();

const admin = new pg.Client({ connectionString: db.superuserTest });
await admin.connect();
try {
  const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [
    DATABASE,
  ]);
  if (rowCount === 0) {
    await admin.query(`CREATE DATABASE ${DATABASE} OWNER psst_owner`);
    await admin.query(`GRANT CONNECT ON DATABASE ${DATABASE} TO psst_app`);
  }
} finally {
  await admin.end();
}

// Everything the owner made goes, then every migration again.
const owner = new pg.Client({ connectionString: db.owner });
await owner.connect();
try {
  await owner.query(`
    DO $$
    DECLARE s record;
    BEGIN
      FOR s IN SELECT nspname FROM pg_namespace WHERE nspowner = current_user::regrole AND nspname <> 'public' LOOP
        EXECUTE format('DROP SCHEMA %I CASCADE', s.nspname);
      END LOOP;
    END $$;
    DROP TABLE IF EXISTS public.schema_migrations;
  `);
} finally {
  await owner.end();
}
await run(resolveBinary(), [
  '--url',
  db.owner,
  '--migrations-dir',
  fileURLToPath(new URL('../db/migrations', import.meta.url)),
  '--no-dump-schema',
  'up',
]);
