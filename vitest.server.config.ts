import { defineConfig } from 'vitest/config';
import { cloudflareTest } from '@cloudflare/vitest-pool-workers';

// Server tests: the Worker, the World Durable Object and accounts on D1, in the real Workers runtime.
// WebSockets to Durable Objects don't work with per-file storage isolation, so the files share one
// runtime and storage, one after another. Each test talks to its own World (idFromName) and uses
// its own usernames, so they don't see each other.
export default defineConfig({
    plugins: [
        cloudflareTest({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: {
                // the workerd bundled with this pool only knows dates up to 2026-08-22 (wrangler.jsonc says 2026-10-01)
                compatibilityDate: '2026-08-22',
                bindings: { ADMIN_PASSWORD: 'test-admin-pw', ADMIN_USERS: 'TestBoss, someone_else', GOOGLE_TEST: '1', GOOGLE_CLIENT_ID: 'test-client' },
            },
        }),
    ],
    test: {
        name: 'server',
        include: ['src/server/**/*.test.ts'],
        maxWorkers: 1,
        sequence: { groupOrder: 1 },
        isolate: false,
        testTimeout: 20_000,
    },
});
