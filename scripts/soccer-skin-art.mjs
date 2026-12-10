// Draws the top half of every Wobbly Soccer skin (body, skin extras and eyes, team 1, facing right) with the game's own
// cosmetics registry, and saves each as public/art/soccer/skins/<id>.webp for the lobby's skin picker.
// Run it again after adding or changing skins:  node scripts/soccer-skin-art.mjs
// Only some (a new premium skin, say), leaving the rest as they are:  node scripts/soccer-skin-art.mjs soccer_kraken
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public/art/soccer/skins');
const registry = readFileSync(join(root, 'src/client/games/soccer/cosmetics/registry.js'), 'utf8')
    .replace(/export default Cosmetics;\s*$/, 'window.Cosmetics = Cosmetics;');

// CHROME=/path/to/chromium if Playwright's own browser isn't installed
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage();
// a made-up origin that serves public/, for skins that draw a picture (a photo face) from '/art/...'
await page.route('http://wt.local/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' });
    try { return route.fulfill({ body: readFileSync(join(root, 'public', path)) }); } catch { return route.fulfill({ status: 404 }); }
});
await page.goto('http://wt.local/');
await page.addScriptTag({ content: registry, type: 'module' });
await page.waitForFunction(() => window.Cosmetics);

const only = process.argv.slice(2);
const shots = await page.evaluate(async (only) => {
    const C = window.Cosmetics;
    // draw every skin once to start loading the pictures they use, then wait for them
    const scratch = document.createElement('canvas').getContext('2d');
    for (const skin of C.list('skin', { all: true })) C.draw('skin', 'extras', scratch, skin, { r: 60, t: 0, look: 1, team: '#00d2ff', teamNum: 1, hat: null, zoom: 1 });
    await C.imagesReady();
    // drawn big on a canvas as wide and tall as a skin's extras may reach, then cut from the top of whatever was drawn to
    // just below the eyes, fitted (bottom-aligned, centred) into one size so every skin's blob sits the same way
    // a skin with a face of its own (eyes: false) is cut lower, below the chin
    const r = 60, X = 2.4 * r, TOP = 2.6 * r, OW = 156, OH = 96;
    return C.list('skin', { all: true }).filter((skin) => !only.length || only.includes(skin.id)).map((skin) => {
        const CUT = (skin.eyes === false ? 0.85 : 0.1) * r;
        const cv = document.createElement('canvas');
        cv.width = 2 * X; cv.height = TOP + CUT;
        const g = cv.getContext('2d');
        g.translate(X, TOP);
        const c = { r, t: 0, look: 1, team: '#00d2ff', teamNum: 1, hat: null, zoom: 1 };
        C.draw('skin', 'body', g, skin, c);
        C.draw('skin', 'extras', g, skin, c);
        // the eyes, as the game draws them (scaled from its 32px blob)
        const k = r / 32, ey = -r * 0.4;
        if (skin.eyes !== false) {
            g.fillStyle = '#ffffff'; g.beginPath(); g.arc(r * 0.4, ey, 8 * k, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#000000'; g.beginPath(); g.arc(r * 0.45, ey, 4 * k, 0, Math.PI * 2); g.fill();
        }
        // what was drawn: its widest reach from the centre line and its top
        const px = g.getImageData(0, 0, cv.width, cv.height).data;
        let x0 = cv.width, x1 = 0, y0 = cv.height;
        for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
            if (px[(y * cv.width + x) * 4 + 3] < 8) continue;
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y;
        }
        const hw = Math.max(1.25 * r, X - x0, x1 + 1 - X), top = Math.min(TOP - 1.45 * r, y0);
        let sw = 2 * hw, sh = cv.height - top;
        // grow the cut to the picture's shape rather than stretch it
        if (sw / sh > OW / OH) sh = sw * OH / OW; else sw = sh * OW / OH;
        const o = document.createElement('canvas');
        o.width = OW; o.height = OH;
        o.getContext('2d').drawImage(cv, X - sw / 2, cv.height - sh, sw, sh, 0, 0, OW, OH);
        return { id: skin.id, url: o.toDataURL('image/webp', 0.9) };
    });
}, only);
await browser.close();

mkdirSync(out, { recursive: true });
for (const { id, url } of shots) writeFileSync(join(out, `${id}.webp`), Buffer.from(url.split(',')[1], 'base64'));
console.log(`${shots.length} skins -> ${out}`);
