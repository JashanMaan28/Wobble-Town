// Wobble TV end to end: walking up to it shows the prompt; the picture and the graphics change over time on every
// channel; E on the sofa changes the channel and it survives a reload; walking away stops all TV work (and after a
// while frees it); the up-close view opens and closes (keys and Esc, without the pause menu); the live channel lists
// a match a second browser is playing, and watching it from there brings you back to the TV; a touch phone; low
// quality. Driven through window.__wt (the TV is __wt.town.tv) with real key presses and taps.
// TV_SHOTS=<folder> saves screenshots; TV_PERF=1 also measures frame times (printed to the console).
import { expect, test, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SHOTS = process.env.TV_SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
async function shot(p: Page, name: string): Promise<void> { if (SHOTS) await p.screenshot({ path: join(SHOTS, name + '.png') }); }

/** every page a test opened is closed after it, so its player doesn't sit on the sofa in the next test */
const contexts: BrowserContext[] = [];
test.afterEach(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => {}); });

async function open(browser: Browser, ctxOpts: BrowserContextOptions = {}, query = '?autoplay'): Promise<Page> {
    const ctx = await browser.newContext(ctxOpts);
    contexts.push(ctx);
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as unknown as { errors: string[] }).errors = errors;
    // Vite's hot-reload socket goes nowhere: other people editing files mustn't reload a page in the middle of a test
    await page.routeWebSocket((url) => url.pathname === '/' && url.searchParams.has('token'), () => { /* never connected */ });
    // games still being written elsewhere can't break the app for this test: a def.ts that doesn't compile yet is left out
    await page.route(/\/src\/client\/games\/[a-z]+\/def\.ts/, async (r) => {
        const res = await r.fetch();
        if (res.status() >= 400) await r.fulfill({ contentType: 'text/javascript', body: 'export const def = undefined;' }); else await r.fulfill({ response: res });
    });
    await page.goto('/' + query);
    await ready(page);
    return page;
}
async function ready(page: Page): Promise<void> {
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 30_000 });
    await page.evaluate(async () => { (window as any).__game = (await import('/src/client/state/game.ts' as string)).gameStore; });
}
const errorsOf = (p: Page) => (p as unknown as { errors: string[] }).errors;
const phase = (p: Page) => p.evaluate(() => (window as any).__game.getState().phase as string);
const press = async (p: Page, key: string) => { await p.keyboard.down(key); await p.waitForTimeout(60); await p.keyboard.up(key); await p.waitForTimeout(60); };
type Stats = { on: boolean; steps: number; draws: number; overlays: number; ms: number; frames: number; loaded: string[]; live: string };
const stats = (p: Page) => p.evaluate(() => JSON.parse(JSON.stringify((window as any).__wt.town.tv.stats)) as Stats);
const tvCh = (p: Page) => p.evaluate(() => (window as any).__wt.town.tv.ch as number);
const zoomed = (p: Page) => p.evaluate(() => !!(window as any).__wt.town.tv.rt?.zoomed);
const IDS = ['soccer', 'brawl', 'kart', 'live'];

/** a fingerprint of the screen right now: the picture (canvas or render target) and the graphics over it */
const screenPrint = (p: Page) => p.evaluate(() => {
    const w = (window as any).__wt, rt = w.town.tv.rt, c = rt?.chan;
    if (!c) return null;
    const sum = (d: ArrayLike<number>) => { let h = 0; for (let i = 0; i < d.length; i += 4 * 61) h = (h * 31 + d[i]! + d[i + 1]! * 3 + d[i + 2]! * 7) >>> 0; return h; };
    let pic = 0, picW = 0;
    if (c.cv) { picW = c.cv.width; pic = sum(c.cv.getContext('2d').getImageData(0, 0, c.cv.width, c.cv.height).data); }
    else if (c.S) { const r = c.S.rt, buf = new Uint8Array(r.width * r.height * 4); w.engine.renderer.readRenderTargetPixels(r, 0, 0, r.width, r.height, buf); pic = sum(buf); picW = r.width; }
    const o = rt.ocv;
    return { pic, picW, ov: sum(o.getContext('2d').getImageData(0, 0, o.width, o.height).data), ovW: o.width as number };
});

/** stand in front of the TV, looking at it */
async function goToTv(p: Page): Promise<void> {
    await p.evaluate(() => { const w = (window as any).__wt; w.town.teleport(146, 0.6, -71.54, Math.PI); w.town.rig.yaw = 0; w.town.rig.pitch = 0.15; w.town.rig.snap(); });
    await p.waitForTimeout(400);
}
/** sit on the middle of the sofa with a real E */
async function sitOnSofa(p: Page): Promise<void> {
    await p.evaluate(() => { const w = (window as any).__wt; w.town.teleport(146, 0.6, -65.74, Math.PI); w.town.rig.yaw = 0; w.town.rig.snap(); });
    await p.waitForTimeout(400);
    await expect(p.locator('.wt-prompt .act')).toHaveText('Sit');
    await expect(p.locator('.wt-prompt .obj')).toHaveText('Sofa');
    await press(p, 'KeyE');
    await expect.poll(() => p.evaluate(() => (window as any).__wt.me.seat?.label)).toBe('Sofa');
}
/** distinct fingerprints of the picture and of the graphics over about two seconds */
async function movement(p: Page): Promise<{ pic: number; ov: number; picW: number; ovW: number }> {
    const pics = new Set<number>(), ovs = new Set<number>();
    let picW = 0, ovW = 0;
    for (let i = 0; i < 6; i++) {
        const f = await screenPrint(p);
        if (f) { pics.add(f.pic); ovs.add(f.ov); picW = f.picW; ovW = f.ovW; }
        await p.waitForTimeout(350);
    }
    return { pic: pics.size, ov: ovs.size, picW, ovW };
}
const waitLive = (p: Page, id: string) => expect.poll(async () => (await stats(p)).live, { timeout: 20_000 }).toBe(id);

test.describe.configure({ mode: 'serial' });

test('the prompt, every channel moves, E on the sofa changes it and a reload remembers it', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser);
    expect(await tvCh(a)).toBe(0);
    // nothing loaded or running before anyone comes near
    let s = await stats(a);
    expect(s.loaded).toEqual([]);
    expect(s.steps + s.draws + s.overlays).toBe(0);
    expect(await a.evaluate(() => (window as any).__wt.town.tv.rt)).toBeNull();
    await goToTv(a);
    await expect(a.locator('.wt-prompt .obj')).toHaveText('Wobble TV');
    await expect(a.locator('.wt-prompt .act')).toHaveText('Watch up close');
    await sitOnSofa(a);
    await expect(a.locator('.wt-prompt .act')).toHaveText('Next channel');
    await expect(a.locator('.wt-prompt .obj')).toContainText('CH 1 Wobbly Soccer');
    for (let ch = 0; ch < 4; ch++) {
        expect(await tvCh(a)).toBe(ch);
        await waitLive(a, IDS[ch]!);
        await a.waitForTimeout(1800);   // past the static
        const mv = await movement(a);
        // the picture moves (the live board is all graphics: they move instead)
        if (ch < 3) expect(mv.pic, IDS[ch] + ' picture').toBeGreaterThan(2);
        expect(mv.ov, IDS[ch] + ' graphics').toBeGreaterThan(1);
        await shot(a, `sofa-ch${ch + 1}-${IDS[ch]}`);
        const st0 = await stats(a);
        expect(st0.on).toBe(true);
        await press(a, 'KeyE');
        await expect.poll(() => tvCh(a)).toBe((ch + 1) % 4);
        // only the channel on is kept
        await expect.poll(async () => (await stats(a)).live).not.toBe(IDS[ch]);
    }
    s = await stats(a);
    expect(s.loaded.sort()).toEqual([...IDS].sort());
    // E once more: CH 2, and it's still CH 2 after a reload
    await press(a, 'KeyE');
    await expect.poll(() => tvCh(a)).toBe(1);
    await a.reload();
    await ready(a);
    expect(await tvCh(a)).toBe(1);
    expect(await a.evaluate(() => localStorage.getItem('wobbleTown.tv.v1'))).toBe('1');
    // set it back to CH 1 for the other tests
    await a.evaluate(() => { const tv = (window as any).__wt.town.tv; tv.next(-1); });
    expect(errorsOf(a)).toEqual([]);
});

test('walking away stops all TV work, and after a while frees it', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser);
    await goToTv(a);
    await waitLive(a, 'soccer');
    const s0 = await stats(a);
    await a.waitForTimeout(1000);
    const s1 = await stats(a);
    expect(s1.steps - s0.steps).toBeGreaterThan(40);   // 60 a second
    expect(s1.draws).toBeGreaterThan(s0.draws);
    expect(s1.overlays).toBeGreaterThan(s0.overlays);
    // turn round: behind you it stops at once
    await a.evaluate(() => { const w = (window as any).__wt; w.town.rig.yaw = Math.PI; w.town.rig.snap(); });
    await a.waitForTimeout(500);
    const t0 = await stats(a); expect(t0.on).toBe(false);
    await a.waitForTimeout(1200);
    const t1 = await stats(a);
    expect([t1.steps, t1.draws, t1.overlays, t1.frames]).toEqual([t0.steps, t0.draws, t0.overlays, t0.frames]);
    // walk away (the spawn): nothing at all
    await a.evaluate(() => (window as any).__wt.town.teleport(-44, 0.5, 62));
    await a.waitForTimeout(500);
    const f0 = await stats(a);
    await a.waitForTimeout(2000);
    const f1 = await stats(a);
    expect(f1.on).toBe(false);
    expect([f1.steps, f1.draws, f1.overlays, f1.frames]).toEqual([f0.steps, f0.draws, f0.overlays, f0.frames]);
    // still set up (it was seen a moment ago); after the idle time everything is let go
    expect(f1.live).toBe('soccer');
    await a.evaluate(() => { (window as any).__wt.town.tv.idle.limit = 1; });
    await expect.poll(async () => (await stats(a)).live, { timeout: 5000 }).toBe('');
    // and it comes back when you do
    await goToTv(a);
    await waitLive(a, 'soccer');
    expect(errorsOf(a)).toEqual([]);
});

test('up close: E opens it, A / D change the channel, Esc closes it (not the pause menu)', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser);
    await goToTv(a);
    await waitLive(a, 'soccer');
    await press(a, 'KeyE');
    await expect.poll(() => zoomed(a)).toBe(true);
    await expect(a.locator('.wt-tvz')).toBeVisible();
    await expect(a.locator('.wt-tvz__name')).toContainText('Wobbly Soccer');
    await expect(a.locator('.wt-prompt')).toHaveCount(0);
    // bigger pictures up close
    await a.waitForTimeout(1500);
    expect((await screenPrint(a))!.picW).toBeGreaterThan(700);
    await shot(a, 'zoom-ch1');
    await press(a, 'KeyD');
    await expect.poll(() => tvCh(a)).toBe(1);
    await expect(a.locator('.wt-tvz__name')).toContainText('Wobble Brawl');
    await waitLive(a, 'brawl');
    await a.waitForTimeout(1800);
    await shot(a, 'zoom-ch2');
    await press(a, 'ArrowRight');
    await expect.poll(() => tvCh(a)).toBe(2);
    await waitLive(a, 'kart');
    await a.waitForTimeout(1800);
    await shot(a, 'zoom-ch3');
    await press(a, 'KeyA');
    await press(a, 'KeyA');
    await expect.poll(() => tvCh(a)).toBe(0);
    // you don't walk while it's up
    const p0 = await a.evaluate(() => { const me = (window as any).__wt.me; return [me.x, me.z]; });
    await a.keyboard.down('KeyW'); await a.waitForTimeout(400); await a.keyboard.up('KeyW');
    expect(await a.evaluate(() => { const me = (window as any).__wt.me; return [me.x, me.z]; })).toEqual(p0);
    await press(a, 'Escape');
    await expect.poll(() => zoomed(a)).toBe(false);
    await expect(a.locator('.wt-tvz')).toHaveCount(0);
    expect(await a.evaluate(() => { const u = (window as any).__wt.ui.getState(); return [u.menu, u.pause]; })).toEqual([null, false]);
    // E closes it too, and the Close button
    await press(a, 'KeyE');
    await expect.poll(() => zoomed(a)).toBe(true);
    await press(a, 'KeyE');
    await expect.poll(() => zoomed(a)).toBe(false);
    await press(a, 'KeyE');
    await expect.poll(() => zoomed(a)).toBe(true);
    await a.locator('.wt-tvz [data-tv="close"]').click();
    await expect.poll(() => zoomed(a)).toBe(false);
    // from the sofa: F, and you're back on the sofa after
    await sitOnSofa(a);
    await press(a, 'KeyF');
    await expect.poll(() => zoomed(a)).toBe(true);
    await press(a, 'Escape');
    await expect.poll(() => zoomed(a)).toBe(false);
    expect(await a.evaluate(() => (window as any).__wt.me.seat?.label)).toBe('Sofa');
    // at night
    await a.evaluate(() => { (window as any).__wt.town.day.clockMin = 23 * 60; });
    await a.waitForTimeout(1500);
    await shot(a, 'sofa-night');
    await press(a, 'KeyF');
    await expect.poll(() => zoomed(a)).toBe(true);
    await a.waitForTimeout(1500);
    await shot(a, 'zoom-night');
    await press(a, 'Escape');
    expect(errorsOf(a)).toEqual([]);
});

test('the live channel lists a match another browser is playing, and watching it brings you back', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser), b = await open(browser);
    const nameB = await b.evaluate(() => (window as any).__wt.net.you.name as string);
    await b.evaluate(() => (window as any).__wt.net.rooms.join('soccer', 'new', {}));
    await b.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'soccer');
    await b.evaluate(() => (window as any).__wt.games.startOnline());
    await expect.poll(() => phase(b), { timeout: 20_000 }).toBe('playing');
    // A: CH 4, up close
    await a.evaluate(() => { const tv = (window as any).__wt.town.tv; while (tv.ch !== 3) tv.next(1); });
    await goToTv(a);
    await waitLive(a, 'live');
    await press(a, 'KeyE');
    await expect.poll(() => zoomed(a)).toBe(true);
    const row = a.locator('.wt-tvz__live button').first();
    await expect(row).toContainText('Wobbly Soccer', { timeout: 10_000 });
    await expect(row).toContainText('Watch');
    // the board on the screen lists who's playing
    const board = await a.evaluate(() => { const tv = (window as any).__wt.town.tv, net = (window as any).__wt.net; return { n: tv.rt.zoom.list().length, who: net.nameOf(tv.rt.zoom.list()[0].members[0]) }; });
    expect(board).toEqual({ n: 1, who: nameB });
    await a.waitForTimeout(800);
    await shot(a, 'zoom-ch4-live');
    // Enter watches it
    await press(a, 'Enter');
    await expect.poll(() => phase(a), { timeout: 20_000 }).toBe('playing');
    expect(await a.evaluate(() => (window as any).__game.getState().watching)).toBe(true);
    expect(await a.evaluate(() => (window as any).__wt.ui.getState().chatOpen)).toBe(false);
    await a.waitForTimeout(1500);
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    // back at the TV, up close again
    await expect.poll(() => zoomed(a), { timeout: 5000 }).toBe(true);
    const at = await a.evaluate(() => { const me = (window as any).__wt.me; return Math.hypot(me.x - 146, me.z + 70.9); });
    expect(at).toBeLessThan(2);
    await press(a, 'Escape');
    await b.evaluate(() => (window as any).__wt.games.leave());
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
});

test('a touch phone: sit, tap to change the channel, 📺 for up close, ▶ and Close', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, '?autoplay&touch');
    expect(await a.evaluate(() => (window as any).__wt.engine.input.touch.visible)).toBe(true);
    await a.evaluate(() => { const w = (window as any).__wt; w.town.teleport(146, 0.6, -65.74, Math.PI); w.town.rig.yaw = 0; w.town.rig.snap(); });
    await a.waitForTimeout(500);
    await expect(a.locator('.wt-prompt .obj')).toHaveText('Sofa');
    await a.locator('.wt-prompt').tap();
    await expect.poll(() => a.evaluate(() => (window as any).__wt.me.seat?.label)).toBe('Sofa');
    const ch0 = await tvCh(a);
    await expect(a.locator('.wt-prompt .act')).toHaveText('Next channel');
    await a.locator('.wt-prompt').tap();
    await expect.poll(() => tvCh(a)).toBe((ch0 + 1) % 4);
    // the town's use button does it too
    await a.locator('.wt-btn[data-action="use"]').tap();
    await expect.poll(() => tvCh(a)).toBe((ch0 + 2) % 4);
    await a.evaluate(() => { const tv = (window as any).__wt.town.tv; while (tv.ch !== 0) tv.next(1); });
    await waitLive(a, 'soccer');
    await a.waitForTimeout(1800);
    await shot(a, 'phone-sofa');
    await a.locator('.wt-btn[data-action="tvUp"]').tap();
    await expect.poll(() => zoomed(a)).toBe(true);
    for (const sel of ['prev', 'next', 'close']) {
        const r = await a.locator(`.wt-tvz [data-tv="${sel}"]`).boundingBox();
        expect(r && r.x >= 0 && r.y >= 0 && r.x + r.width <= 844 && r.y + r.height <= 390, sel).toBe(true);
    }
    await a.waitForTimeout(1200);
    await shot(a, 'phone-zoom');
    await a.locator('.wt-tvz [data-tv="next"]').tap();
    await expect.poll(() => tvCh(a)).toBe(1);
    await a.locator('.wt-tvz [data-tv="close"]').tap();
    await expect.poll(() => zoomed(a)).toBe(false);
    expect(await a.evaluate(() => (window as any).__wt.me.seat?.label)).toBe('Sofa');
    // the jump button is back
    await expect(a.locator('.wt-btn[data-action="jump"]')).toBeVisible();
    await a.evaluate(() => { const tv = (window as any).__wt.town.tv; while (tv.ch !== 0) tv.next(1); });
    expect(errorsOf(a)).toEqual([]);
});

test('low quality: smaller pictures, still moving', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('low'));
    await sitOnSofa(a);
    for (let ch = 0; ch < 3; ch++) {
        await waitLive(a, IDS[ch]!);
        await a.waitForTimeout(1800);
        const mv = await movement(a);
        expect(mv.picW).toBe(384);
        expect(mv.ovW).toBe(512);
        expect(mv.pic).toBeGreaterThan(2);
        await shot(a, `low-ch${ch + 1}-${IDS[ch]}`);
        await press(a, 'KeyE');
    }
    await a.evaluate(() => { const tv = (window as any).__wt.town.tv; while (tv.ch !== 0) tv.next(1); });
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('auto'));
    expect(errorsOf(a)).toEqual([]);
});

// ---------- cost (TV_PERF=1): frame times far from the TV and near it on each channel, low and high quality ----------
test('cost', async ({ browser }) => {
    test.skip(!process.env.TV_PERF, 'TV_PERF=1 to measure');
    test.setTimeout(240_000);
    const a = await open(browser);
    // the time each animation frame's work takes on the main thread (the engine's whole frame: steps, update, render calls)
    await a.evaluate(() => {
        const w = window as any, raf = window.requestAnimationFrame.bind(window);
        w.__cpu = { ms: 0, n: 0 };
        window.requestAnimationFrame = (cb: FrameRequestCallback) => raf((t) => { const s = performance.now(); cb(t); w.__cpu.ms += performance.now() - s; w.__cpu.n++; });
    });
    /** main-thread ms per frame, the frame interval, and the TV's own share, over `ms` */
    const measure = (ms: number) => a.evaluate((ms) => new Promise<{ cpu: number; interval: number; tv: number }>((res) => {
        const w = window as any, tv = w.__wt.town.tv;
        const s0 = tv ? { ms: tv.stats.ms, f: tv.stats.frames } : { ms: 0, f: 0 }, c0 = { ms: w.__cpu.ms, n: w.__cpu.n }, t0 = performance.now();
        setTimeout(() => {
            const s1 = tv ? tv.stats : { ms: 0, frames: 0 }, n = w.__cpu.n - c0.n;
            res({ cpu: (w.__cpu.ms - c0.ms) / n, interval: (performance.now() - t0) / n, tv: s1.frames > s0.f ? (s1.ms - s0.ms) / (s1.frames - s0.f) : 0 });
        }, ms);
    }), ms);
    const out: Record<string, { cpu: number; interval: number; tv: number }> = {};
    for (const q of ['low', 'high']) {
        await a.evaluate((q) => (window as any).__wt.engine.commands.setQuality(q), q);
        await a.evaluate(() => (window as any).__wt.town.teleport(-44, 0.5, 62));
        await a.waitForTimeout(1500);
        out[`${q} far`] = await measure(4000);
        if (!(await a.evaluate(() => !!(window as any).__wt.town.tv))) continue;
        await sitOnSofa(a);
        for (let ch = 0; ch < 4; ch++) {
            await a.evaluate((c) => { const tv = (window as any).__wt.town.tv; while (tv.ch !== c) tv.next(1); }, ch);
            await waitLive(a, IDS[ch]!);
            await a.waitForTimeout(2000);
            out[`${q} sofa ${IDS[ch]}`] = await measure(4000);
        }
        await a.evaluate(() => { const w = (window as any).__wt; if (w.me.seat) w.me.standUp(); });
    }
    console.log('TV_COST ' + JSON.stringify(out, (_k, v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v));
});
