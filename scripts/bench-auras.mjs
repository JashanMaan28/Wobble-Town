// How fast Wobble RNG's auras draw: frames a second with vsync and the frame cap off, so the number is how much work a
// frame is (GPU and CPU), not the screen's refresh rate. Runs against a dev server that's already up:
//
//   npx vite --port 5299                      (in another terminal)
//   node scripts/bench-auras.mjs [--port 5299] [--soft] [--throttle 4] [--secs 6] [--runs 1] [--only grid-all,town-low] [--no-bare]
//
// --soft draws on SwiftShader (the CPU), the closest a desktop gets to a weak Chromebook GPU; the default is the
// real GPU. --throttle slows the page's CPU down that many times (a Chromebook's CPU, with a fast GPU). Each scene
// prints its frames a second, the JavaScript time a frame and the GPU time a frame (a timer query, ms), then runs
// again with no auras (unless --no-bare) to show what the auras themselves cost.
//
// Scenarios: the dev aura lineup (auras.html) with every aura, with the nine rarest, and one Impossible aura seen from
// the game's own camera; and the town by the Lucky Shrine wearing an Impossible aura with 13 others round you, at
// each quality (there, "no auras" also takes away the shrine's showcase auras and its weather).

import { chromium } from '@playwright/test';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const has = (k) => process.argv.includes('--' + k);
const port = Number(arg('port', 5299)), secs = Number(arg('secs', 6)), runs = Number(arg('runs', 1)), throttle = Number(arg('throttle', 1));
const withBare = !has('no-bare');
const only = arg('only', '')?.split(',').filter(Boolean) ?? [];
const base = `http://localhost:${port}`;

const RARE = 'everything,zeropoint,wobbleverse,paradox,tear,genesis,cosmic,lastwobble,halcyon';
const WEARERS = ['genesis', 'cosmic', 'nebula', 'leviathan', 'solarflare', 'aurora', 'glacier', 'finale', 'voltage', 'prism', 'thunderclap', 'neon', 'lighthouse'];

// each scene, and the same scene with no auras (`bare`): what the auras cost is the difference
const SCENES = [
    { name: 'grid-all', url: '/auras.html', bare: '/auras.html?fx=0' },
    { name: 'grid-rarest', url: `/auras.html?ids=${RARE}`, bare: `/auras.html?ids=${RARE}&fx=0` },
    { name: 'close-impossible', url: '/auras.html?ids=wobbleverse&aura=wobbleverse&cam=self', bare: '/auras.html?ids=wobbleverse&aura=wobbleverse&cam=self&fx=0' },
    { name: 'town-high', town: 'high' },
    { name: 'town-medium', town: 'medium' },
    { name: 'town-low', town: 'low' },
];

// counts frames and times every animation-frame callback (the JavaScript a frame costs)
// ...and, with a GPU timer query from one frame to the next, the GPU time a frame (gpu: total ms, gpuN: frames timed)
const COUNTER = () => {
    const w = window;
    w.__bench = { frames: 0, js: 0, gpu: 0, gpuN: 0 };
    const raf = w.requestAnimationFrame.bind(w);
    w.requestAnimationFrame = (cb) => raf((t) => { const a = performance.now(); try { cb(t); } finally { w.__bench.js += performance.now() - a; } });
    let gl = null, ext = null, q = null;
    const pending = [];
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
        const c = get.call(this, kind, ...rest);
        if (!gl && kind === 'webgl2' && c && this.isConnected) { gl = c; ext = c.getExtension('EXT_disjoint_timer_query_webgl2'); }
        return c;
    };
    const tick = () => {
        w.__bench.frames++;
        if (gl && ext) {
            if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q); q = null; }
            while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
                const p = pending.shift();
                if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { w.__bench.gpu += gl.getQueryParameter(p, gl.QUERY_RESULT) / 1e6; w.__bench.gpuN++; }
                gl.deleteQuery(p);
            }
            if (pending.length < 8) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
        }
        raf(tick);
    };
    raf(tick);
};

async function townSetup(page, quality, bare) {
    await page.waitForFunction(() => { const w = window.__wt; return w?.ui && w.net.status === 'on' && w.engine.frames > 5; }, null, { timeout: 60_000 });
    await page.evaluate(({ wearers, bare }) => {
        const wt = window.__wt, town = wt.town, rt = town.rng, layer = rt.layer;
        town.teleport(-12, 0.5, 104, Math.PI);
        // no auras: nobody's, and not the shrine's showcase or weather either (the whole of Wobble RNG's drawing)
        if (bare) {
            Object.defineProperty(rt, 'myAura', { get: () => '', set: () => {}, configurable: true });
            const sh = rt.shrine, frame = sh.frame.bind(sh);
            sh.frame = (...a) => { frame(...a); sh.showRoot.visible = false; sh.weather.visible = false; };
            return;
        }
        const me = wt.me, G = me.av.root.constructor;
        const fakes = wearers.map((a, i) => {
            const root = new G(), ang = i / wearers.length * Math.PI * 2, r = 9 + (i % 3) * 5;
            root.position.set(-12 + Math.cos(ang) * r, 0.5, 104 + Math.sin(ang) * r);
            return { id: 'bench' + i, ch: { av: { root }, tagY: 7.2 }, aura: a, shown: true };
        });
        const orig = layer.update.bind(layer);
        layer.update = (list, ...rest) => orig(list.concat(fakes), ...rest);
        Object.defineProperty(rt, 'myAura', { get: () => 'wobbleverse', set: () => {}, configurable: true });
    }, { wearers: WEARERS, bare });
    // a moment for the textures and shaders to settle in
    await page.waitForTimeout(2500);
    const q = await page.evaluate(() => window.__wt.engine.quality);
    if (q !== quality) throw new Error(`quality is ${q}, wanted ${quality}`);
}

async function measure(browser, sc, bare) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
    if (sc.town) {
        await ctx.addInitScript((q) => localStorage.setItem('wobbleTown.settings.v1', JSON.stringify({ quality: q, qualityMode: 'manual', qualityUser: true, autoRes: false, volume: 0 })), sc.town);
    }
    await ctx.addInitScript(COUNTER);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    if (throttle > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: throttle });
    await page.goto(base + (sc.town ? '/?autoplay' : bare ? sc.bare : sc.url));
    if (sc.town) await townSetup(page, sc.town, bare);
    else { await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 }); await page.waitForTimeout(2500); }
    const a = await page.evaluate(() => ({ ...window.__bench, t: performance.now() }));
    await page.waitForTimeout(secs * 1000);
    const b = await page.evaluate(() => ({ ...window.__bench, t: performance.now() }));
    const gpu = await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl'); const e = gl?.getExtension('WEBGL_debug_renderer_info'); return gl ? String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'none'; });
    await ctx.close();
    const n = b.frames - a.frames;
    return { fps: n / ((b.t - a.t) / 1000), js: (b.js - a.js) / Math.max(1, n), gms: b.gpuN > a.gpuN ? (b.gpu - a.gpu) / (b.gpuN - a.gpuN) : NaN, gpu, errors };
}

const args = ['--disable-gpu-vsync', '--disable-frame-rate-limit', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'];
if (has('soft')) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
else args.push('--use-angle=metal', '--enable-gpu');
const browser = await chromium.launch({ channel: 'chrome', headless: !has('headed'), args });
let gpuShown = false;
const median = (xs) => xs.sort((x, y) => x - y)[xs.length >> 1];
for (const sc of SCENES) {
    if (only.length && !only.includes(sc.name)) continue;
    const row = {};
    for (const bare of withBare ? [false, true] : [false]) {
        const res = [];
        for (let i = 0; i < runs; i++) res.push(await measure(browser, sc, bare));
        if (!gpuShown) { console.log('renderer:', res[0].gpu, throttle > 1 ? `(CPU ${throttle}x slower)` : ''); gpuShown = true; }
        row[bare ? 'bare' : 'on'] = { fps: median(res.map((r) => r.fps)), js: median(res.map((r) => r.js)), gms: median(res.map((r) => r.gms)), errors: res.flatMap((r) => r.errors) };
    }
    const { on, bare } = row, ms = 1000 / on.fps;
    let line = `${sc.name.padEnd(17)} ${on.fps.toFixed(1).padStart(7)} fps ${ms.toFixed(2).padStart(8)} ms/frame ${on.js.toFixed(2).padStart(7)} ms js ${on.gms.toFixed(2).padStart(7)} ms gpu`;
    if (bare) line += `   | no auras ${bare.fps.toFixed(1).padStart(7)} fps: auras cost ${(ms - 1000 / bare.fps).toFixed(2).padStart(7)} ms/frame, ${(on.js - bare.js).toFixed(2).padStart(6)} ms js, ${(on.gms - bare.gms).toFixed(2).padStart(6)} ms gpu`;
    const errors = [...on.errors, ...(bare?.errors ?? [])];
    console.log(line + (errors.length ? '  ERRORS: ' + errors.join(' | ') : ''));
}
await browser.close();
