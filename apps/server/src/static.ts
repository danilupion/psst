import type { FastifyInstance } from 'fastify';

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

import { commonHeaders, PAGE_CSP } from './security.js';

/**
 * The built web app, read into memory at start (a few small files). Paths the app routes itself (/, /admin/<id>,
 * /s/<id>) get index.html: loading a link is never an "open", only a tap on the page's button is (POST).
 */
const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

interface File {
  body: Buffer;
  type: string;
  immutable: boolean;
}

const walk = (root: string, dir = root): Array<[string, File]> =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return walk(root, path);
    }
    const url = `/${relative(root, path).split(sep).join('/')}`;
    const file: File = {
      body: readFileSync(path),
      type: TYPES[extname(name)] ?? 'application/octet-stream',
      // Vite fingerprints everything under /assets.
      immutable: url.startsWith('/assets/'),
    };
    return [[url, file]];
  });

const APP_ROUTES = [/^\/$/u, /^\/admin\/[\w-]{1,64}$/u, /^\/s\/[\w-]{1,64}$/u];

export const serveWeb = (app: FastifyInstance, webRoot: string): void => {
  const files = new Map(walk(webRoot));
  const index = files.get('/index.html');
  if (!index) {
    throw new Error(`No index.html in ${webRoot}: build the web app first (pnpm build)`);
  }

  app.get('/*', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '/';
    commonHeaders(reply);
    const file = path === '/index.html' ? undefined : files.get(path);
    if (file) {
      return reply
        .header('content-type', file.type)
        .header(
          'cache-control',
          file.immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
        )
        .send(file.body);
    }
    if (APP_ROUTES.some((route) => route.test(path))) {
      return reply
        .header('content-type', index.type)
        .header('cache-control', 'no-cache')
        .header('content-security-policy', PAGE_CSP)
        .send(index.body);
    }
    return reply
      .code(404)
      .header('content-type', 'text/plain; charset=utf-8')
      .header('cache-control', 'no-cache')
      .send('No encontrado');
  });
};
