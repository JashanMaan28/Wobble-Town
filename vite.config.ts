import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';

// One dev server runs both halves: the React/three.js client and the Worker
// (with its Durable Object and D1 database) in the real Workers runtime.
// WT_STATE picks where the local database lives, so test runs don't share one.
// WT_E2E (set by the browser tests) switches hot reload off, so editing files while tests run
// can't reload their pages halfway through. It also approves new usernames at once (NAME_REVIEW, src/server/names.ts),
// so the tests' fresh accounts show their names.
export default defineConfig({
    cacheDir: process.env.WT_E2E ? `node_modules/.vite-e2e-${Number(process.env.E2E_PORT ?? 5210)}` : 'node_modules/.vite-town',
    plugins: [react(), cloudflare({
        persistState: { path: process.env.WT_STATE ?? '.wrangler/state' },
        ...(process.env.WT_E2E ? { config: { vars: { NAME_REVIEW: 'off' } } } : {}),
    })],
    server: process.env.WT_E2E ? { hmr: false } : {},
    // hidden source maps: for PostHog's error tracking (deploy.yml uploads them), never served (public/.assetsignore)
    build: { target: 'es2022', chunkSizeWarningLimit: 900, sourcemap: 'hidden' },
});
