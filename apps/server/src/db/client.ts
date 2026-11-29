import { Kysely, PostgresDialect } from 'kysely';

import type { DB } from './generated.js';

import { createPool } from './pool.js';

export type Database = Kysely<DB>;

/** The server's database: psst_app's connection string, never the owner's (the migration Job's). */
export const createDatabase = (
  connectionString: string,
  applicationName = 'psst-server',
): Database =>
  new Kysely<DB>({
    dialect: new PostgresDialect({
      pool: createPool({ connectionString, max: 10, application_name: applicationName }),
    }),
  });
