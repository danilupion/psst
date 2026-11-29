import pg from 'pg';

// Dates (OID 1082) stay 'YYYY-MM-DD' strings: pg's default turns them into a Date at local midnight, which shifts
// the day in any time zone west of UTC. A per-pool parser, so nothing global changes; over any the pool brings.
const DATE_OID = 1082;
const withDates = (base: pg.CustomTypesConfig = pg.types): pg.CustomTypesConfig => ({
  getTypeParser: ((oid: number, format?: 'text' | 'binary') =>
    oid === DATE_OID
      ? (value: string) => value
      : base.getTypeParser(oid, format)) as typeof pg.types.getTypeParser,
});

/**
 * A pool that outlives a lost connection: when an idle connection dies (Postgres restarted, the network dropped
 * it), pg emits `error` on the pool, and with no listener Node would exit. The pool opens another when next asked.
 * Only the SQLSTATE is logged, never the message, which can carry data.
 */
export const createPool = (config: pg.PoolConfig): pg.Pool => {
  const pool = new pg.Pool({ ...config, types: withDates(config.types) });
  pool.on('error', (error: Error & { code?: unknown }) => {
    const code = typeof error.code === 'string' ? error.code : 'no SQLSTATE';
    console.warn(`A database connection was lost (${code}); the pool opens another when needed`);
  });
  return pool;
};
