import { defineConfig } from 'vite';

// The build must satisfy the server's CSP: no inline script or style, nothing from another origin. Vite emits only
// external module scripts and stylesheets; the modulepreload polyfill (inlined otherwise) is off, and so is inlining
// small assets as data: URIs.
export default defineConfig({
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: {
    target: 'es2022',
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    sourcemap: false,
  },
  server: {
    // `pnpm dev`: the API runs on its own port; the browser sees one origin.
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
});
