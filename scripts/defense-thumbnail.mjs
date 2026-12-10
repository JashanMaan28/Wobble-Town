// Renders Wobble Defense's game card, public/art/defense.webp (640×480), from e2e/harness/thumbnail.html: the game's own
// map, unit and enemy models in one fight. Draws at 1280×960 and scales down, so edges stay smooth.
// Needs the dev server:  WT_E2E=1 npx vite --port 5173   then   node scripts/defense-thumbnail.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const url = process.env.URL ?? 'http://localhost:5173/e2e/harness/thumbnail.html';
// CHROME=/path/to/chromium if Playwright's own browser isn't installed; SwiftShader so it runs without a GPU
const browser = await chromium.launch({
    ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(url);
await page.waitForFunction(() => window.thumb?.ready, null, { timeout: 120_000 });
await page.waitForTimeout(2000);   // a few frames, so shadows and bloom have settled
const data = await page.evaluate(() => {
    const src = document.querySelector('canvas');
    const c = document.createElement('canvas'); c.width = 640; c.height = 480;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, 640, 480);
    return c.toDataURL('image/webp', 0.9);
});
await browser.close();
const out = join(root, 'public/art/defense.webp');
writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
console.log('wrote', out);
