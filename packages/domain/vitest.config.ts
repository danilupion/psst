import base from '@slango.configs/vitest/default';
import { defineConfig, mergeConfig } from 'vitest/config';

// The matching's property tests run thousands of draws against a brute force: about a second each on their own, but
// several times that on a busy CI runner or next to other packages' builds. Their time bounds are about never
// hanging, not about speed.
export default mergeConfig(base, defineConfig({ test: { testTimeout: 60_000 } }));
