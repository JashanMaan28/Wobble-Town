import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// The test harness pages (e2e/harness/: the unit viewer, the UI kit) without the Worker: plain Vite, no Cloudflare
// runtime, so it starts anywhere (the full dev server's local database can fail to open on Windows, in deep
// folders). `npm run harness`, then open /e2e/harness/anim-viewer.html.
export default defineConfig({
    // the repo, wherever it is started from
    root: fileURLToPath(new URL('.', import.meta.url)),
    plugins: [react()],
    server: { port: Number(process.env.PORT ?? 5193), strictPort: false },
});
