// A preview sheet of one soccer skin with its rig: idle, charging, rising, apex, falling, landed, after, and with a hat.
//   node .claude/skills/soccer-premium-skin/preview.mjs <skin id> <out.png> [hat id]
// CHROME=/path/to/chromium if Playwright's own browser isn't installed.
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../../..');
const req = createRequire(join(root, 'package.json'));
const [skin, out, hat = 'crown'] = process.argv.slice(2);
if (!skin || !out) { console.error('usage: preview.mjs <skin id> <out.png> [hat id]'); process.exit(1); }
const { build } = req('esbuild');
const bundle = await build({ entryPoints: [join(here, 'preview-page.ts')], bundle: true, format: 'esm', write: false, logLevel: 'error' });
let pw; try { pw = req('playwright'); } catch { pw = req('@playwright/test'); }
const browser = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
// a made-up origin that serves public/, for skins that draw a picture ('/art/...')
const { readFileSync } = await import('node:fs');
await page.route('http://wt.local/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<body style="margin:0;background:#000"></body>' });
    try { return route.fulfill({ body: readFileSync(join(root, 'public', path)) }); } catch { return route.fulfill({ status: 404 }); }
});
await page.goto('http://wt.local/');
await page.evaluate(([s, h]) => { window.SKIN = s; window.HAT = h; }, [skin, hat]);
await page.addScriptTag({ content: bundle.outputFiles[0].text, type: 'module' });
await page.waitForFunction(() => window.done || document.querySelector('#err'), null, { timeout: 20000 }).catch(() => {});
if (errors.length) { console.error(errors.join('\n')); await browser.close(); process.exit(1); }
await page.locator('#sheet').screenshot({ path: out });
await browser.close();
console.log(`${skin} -> ${out}`);
