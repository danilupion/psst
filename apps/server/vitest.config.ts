import base from '@slango.configs/vitest/default';
import { defineConfig, mergeConfig } from 'vitest/config';

// Unit tests only: no database needed (the database tests are `test:db`). A commit that touches only database tests
// has no unit test to run (lint-staged's `vitest related`), which is not a failure.
export default mergeConfig(
  base,
  defineConfig({ test: { include: ['src/**/*.spec.ts'], passWithNoTests: true } }),
);
