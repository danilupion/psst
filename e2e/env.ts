// What the end-to-end run needs, shared by setup.ts and the Playwright config. Run directly by Node (type stripping),
// so it imports nothing from the project.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set: copy .env.example to .env and run \`pnpm db:up\` (CI sets it).`,
    );
  }
  return value;
};

/** The run's own database, rebuilt from the migrations before every run (setup.ts). */
export const DATABASE = 'psst_e2e';

/** A role's connection, to the e2e database: the test database's URLs, renamed. */
const onE2e = (url: string): string => {
  const parsed = new URL(url);
  parsed.pathname = `/${DATABASE}`;
  return parsed.toString();
};

export const urls = () => ({
  owner: onE2e(required('TEST_DATABASE_URL')),
  /** The superuser on the test database, to create the e2e database when it doesn't exist yet. */
  superuserTest: required('TEST_SUPERUSER_DATABASE_URL'),
  app: onE2e(required('TEST_APP_DATABASE_URL')),
});

export const PORT = 4317;
