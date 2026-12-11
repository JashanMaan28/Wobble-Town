import { defineConfig } from 'vitest/config';
import { cloudflareTest } from '@cloudflare/vitest-pool-workers';

// The load test (scripts/load/world.load.ts): many players in one real World, in the Workers runtime. Not part of
// `npm test` (it takes a couple of minutes): `npx vitest run --config vitest.load.config.ts`.
export default defineConfig({
    plugins: [
        cloudflareTest({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: { compatibilityDate: '2026-08-22', bindings: { ADMIN_PASSWORD: 'test-admin-pw' } },
        }),
    ],
    test: { name: 'load', include: ['scripts/load/**/*.load.ts'], maxWorkers: 1, isolate: false, testTimeout: 300_000 },
});
