import { defineConfig } from '@playwright/test';

// Browser tests against the real dev server (client + Worker + Durable Object + D1).
// E2E_PORT lets several runs happen side by side; each gets its own local database.
const port = Number(process.env.E2E_PORT ?? 5210);

export default defineConfig({
    testDir: 'e2e',
    timeout: 60_000,
    fullyParallel: false,
    workers: 1,
    // matches against bots that move at random are not perfectly repeatable: one more try before a test counts as failed
    retries: 1,
    reporter: [['list']],
    use: {
        baseURL: `http://localhost:${port}`,
        // the installed Edge: no browser download, real WebGL and WebRTC
        channel: 'msedge',
        headless: true,
        viewport: { width: 1280, height: 720 },
        launchOptions: { args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] },
    },
    webServer: {
        command: `npx vite --port ${port} --strictPort`,
        url: `http://localhost:${port}`,
        reuseExistingServer: true,
        timeout: 60_000,
        env: { WT_STATE: `.wrangler/e2e-${port}`, WT_E2E: '1' },
    },
});
