import { defineConfig, devices } from '@playwright/test';

import { PORT, urls } from './env.ts';

// Against the production build (turbo builds the server and the web app first), on the e2e database that setup.ts
// rebuilt. 127.0.0.1 is a secure context, as WebCrypto and the Clipboard API need, without HTTPS.
export default defineConfig({
  testDir: './tests',
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  // A phone first: links arrive through WhatsApp.
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'] } }],
  webServer: {
    command: 'node ../apps/server/dist/server.js',
    url: `http://127.0.0.1:${PORT}/healthz`,
    env: {
      HOST: '127.0.0.1',
      PORT: String(PORT),
      APP_DATABASE_URL: urls().app,
      LOG_LEVEL: 'warn',
    },
  },
});
