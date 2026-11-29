import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

/** The server's settings, from the environment (see .env.example). */
export interface ServerConfig {
  host: string;
  port: number;
  logLevel: string;
  /** psst_app's connection string: the server's role, which owns nothing (never the owner's, the migrations'). */
  appDatabaseUrl: string;
  /** Events, their envelopes and opens are deleted this many days after the event's date. */
  retentionDays: number;
  /**
   * Behind a reverse proxy, the visitor's address is the last X-Forwarded-For entry (the one the proxy adds). Only
   * ever used, in memory, to rate-limit; never stored or logged.
   */
  trustProxy: boolean;
  /** When set, creating an event asks for it: keeps strangers from using a public instance. */
  organizerCode: string | undefined;
  /** The built web app (apps/web/dist). */
  webRoot: string;
  /** Seed a fictional demo event on start, and print its admin link. */
  demo: boolean;
  /** Only to print the demo's link: the origin the browser uses. */
  publicOrigin: string | undefined;
}

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];

const flag = (value: string | undefined, name: string): boolean => {
  if (value === undefined || value === '') {
    return false;
  }
  if (!['true', 'false', '1', '0'].includes(value)) {
    throw new Error(`${name} must be true or false`);
  }
  return value === 'true' || value === '1';
};

const integer = (
  value: string | undefined,
  fallback: number,
  name: string,
  min: number,
  max: number,
): number => {
  const parsed = value === undefined || value === '' ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return parsed;
};

const required = (env: NodeJS.ProcessEnv, name: string): string => {
  const value = env[name];
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
};

const defaultWebRoot = (): string => {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve('@psst/web/package.json')), 'dist');
};

export const loadConfig = (env: NodeJS.ProcessEnv): ServerConfig => {
  const logLevel = env.LOG_LEVEL ?? 'info';
  if (!LOG_LEVELS.includes(logLevel)) {
    throw new Error(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}`);
  }
  const organizerCode = env.ORGANIZER_CODE?.trim() || undefined;
  if (organizerCode !== undefined && organizerCode.length < 6) {
    throw new Error('ORGANIZER_CODE must have at least 6 characters');
  }
  const publicOrigin = env.PUBLIC_ORIGIN?.replace(/\/$/u, '') || undefined;
  if (publicOrigin !== undefined && !/^https?:\/\/[^/]+$/u.test(publicOrigin)) {
    throw new Error('PUBLIC_ORIGIN must be an origin such as https://amigo.example.org');
  }
  return {
    host: env.HOST ?? '127.0.0.1',
    port: integer(env.PORT, 3000, 'PORT', 1, 65_535),
    logLevel,
    appDatabaseUrl: required(env, 'APP_DATABASE_URL'),
    retentionDays: integer(env.RETENTION_DAYS, 60, 'RETENTION_DAYS', 1, 3_650),
    trustProxy: flag(env.TRUST_PROXY, 'TRUST_PROXY'),
    organizerCode,
    webRoot: env.WEB_ROOT ? resolve(env.WEB_ROOT) : defaultWebRoot(),
    demo: flag(env.DEMO, 'DEMO'),
    publicOrigin,
  };
};
