import base from '@slango.configs/vitest/default';
import { defineConfig, mergeConfig } from 'vitest/config';

// Database tests: rebuild psst_test from the migrations once, then run serially against it, as psst_app.
export default mergeConfig(
  base,
  defineConfig({
    test: {
      include: ['tests/**/*.spec.ts'],
      globalSetup: ['./tests/global-setup.ts'],
      fileParallelism: false,
    },
  }),
);
