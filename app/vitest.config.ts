import { defineConfig } from 'vitest/config';

// Two kinds of tests: plain unit tests (shared + client logic, in Node) and server tests
// (the Worker and the World Durable Object, in the real Workers runtime).
export default defineConfig({
    test: { projects: ['vitest.unit.config.ts', 'vitest.server.config.ts'] },
});
