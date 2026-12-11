// Wobble Kart end to end: solo races on every track, keyboard and touch driving, finishing and coming back
// to town, an online race between two browsers, the sim leaving mid-race, and a third browser watching.
// Driven through window.__wt (and the match's own window.__kart), not through menus.
// KART_SHOTS=<folder> saves screenshots along the way.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { newPage, TEN_MINUTES, type PageOpts } from './harness/clock';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SHOTS = process.env.KART_SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
async function shot(p: Page, name: string): Promise<void> { if (SHOTS) await p.screenshot({ path: join(SHOTS, name + '.png') }); }

async function open(browser: Browser, ctxOpts: PageOpts = {}): Promise<Page> {
    const page = await newPage(browser, ctxOpts);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as unknown as { errors: string[] }).errors = errors;
    // Vite's hot-reload socket goes nowhere: other people editing files mustn't reload a page in the middle of a race
    await page.routeWebSocket((url) => url.pathname === '/' && url.searchParams.has('token'), () => { /* never connected to the dev server */ });
    await page.goto('/?autoplay');
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 30_000 });
    await page.evaluate(async () => { (window as any).__game = (await import('/src/client/state/game.ts' as string)).gameStore; });
    return page;
}
const errorsOf = (p: Page) => (p as unknown as { errors: string[] }).errors;
const phase = (p: Page) => p.evaluate(() => (window as any).__game.getState().phase as string);
const inTown = (p: Page) => p.evaluate(() => { const w = (window as any).__wt; return w.engine.scene === w.town; });
const racePhase = (p: Page) => p.evaluate(() => (window as any).__kart?.race.phase as string | undefined);
/** every kart's [x, z] */
const positions = (p: Page) => p.evaluate(() => (window as any).__kart.race.racers.map((k: any) => [k.pos.x, k.pos.z]) as [number, number][]);
const moved = (a: [number, number][], b: [number, number][]) => a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]));
const myProgress = (p: Page) => p.evaluate(() => { const r = (window as any).__kart.race; return r.me.progress as number; });

/** put my kart just before the line on its last lap, rolling */
async function nearFinish(p: Page): Promise<void> {
    await p.evaluate(() => {
        const m = (window as any).__kart, r = m.race, k = r.me, T = m.track, KN = T.p.length, i = KN - 40, q = T.p[i];
        k.lap = r.laps - 1; k.half = true; k.idx = k.prevIdx = i; k.pos.set(q.x, q.y, q.z); k.h = T.heading(i); k.speed = 70; k.vel.set(Math.sin(k.h) * 70, 0, Math.cos(k.h) * 70); k.air = false; k.spin = 0;
    });
}

/**
 * online, the others only believe a finish that was possible: no sooner than every lap at the fastest any kart goes
 * (kart/guard.ts minRaceTime, VMAX_K = 1.9). Wait for the race clock to pass that before teleporting to the line.
 */
async function waitHonestFinish(p: Page): Promise<void> {
    const soonest = await p.evaluate(() => { const r = (window as any).__kart.race; return (r.laps * r.track.len) / (r.top * 1.9); });
    await expect.poll(() => p.evaluate(() => (window as any).__kart.race.raceT as number), { timeout: 90_000, intervals: [500] }).toBeGreaterThan(soonest + 1);
}

async function soloRace(p: Page, cfg: Record<string, unknown>, pick: Record<string, unknown> = {}): Promise<void> {
    await p.evaluate(([c, k]) => (window as any).__wt.games.playSolo('kart', c, k), [cfg, pick] as const);
    await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => racePhase(p), { timeout: 15_000 }).toBe('race');
}

test.describe.configure({ mode: 'serial' });

test('solo: every track starts, the karts drive themselves round, Esc-style leave goes back to town', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser);
    for (const track of ['sunset', 'coast', 'canyon', 'neon']) {
        await soloRace(a, { track, laps: 2, racers: 8 });
        expect(await inTown(a)).toBe(false);
        expect(await a.evaluate(() => (window as any).__kart.race.racers.length)).toBe(8);
        const p0 = await positions(a);
        await a.waitForTimeout(2500);
        const d = moved(p0, await positions(a));
        // the bots (everyone but me, slot 5) are off the line and away
        expect(d.filter((x, i) => i !== 4 && x > 20).length).toBeGreaterThanOrEqual(6);
        await shot(a, `solo-${track}`);
        // the HUD is up: place, lap, the track name
        await expect(a.locator('.kart-hud .kart-pos b')).toBeVisible();
        await expect(a.locator('.kart-track')).toContainText(track === 'sunset' ? 'Sunset Circuit' : track === 'coast' ? 'Coastline GP' : track === 'canyon' ? 'Canyon Rush' : 'Neon Night');
        await a.evaluate(() => (window as any).__wt.games.leave());
        await expect.poll(() => phase(a)).toBe('town');
        expect(await inTown(a)).toBe(true);
    }
    expect(errorsOf(a)).toEqual([]);
});

test('solo: driving with the keyboard makes progress, items work, a short race finishes and Back to Town returns', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser);
    await soloRace(a, { track: 'coast', laps: 2, racers: 4, speed: 'fast' }, { color: 1 });
    expect(await a.evaluate(() => (window as any).__kart.race.me.color)).toBe('#1e88e5');
    await a.locator('canvas.wt-view').click({ position: { x: 640, y: 300 } });
    const before = await myProgress(a);
    await a.keyboard.down('KeyW');
    await a.waitForTimeout(3000);
    const speed = await a.evaluate(() => (window as any).__kart.race.me.speed as number);
    expect(speed).toBeGreaterThan(50);
    expect(await myProgress(a) - before).toBeGreaterThan(100);
    // steer: A turns left (the heading goes up)
    const h0 = await a.evaluate(() => (window as any).__kart.race.me.h as number);
    await a.keyboard.down('KeyA'); await a.waitForTimeout(400); await a.keyboard.up('KeyA');
    expect(await a.evaluate(() => (window as any).__kart.race.me.h as number)).toBeGreaterThan(h0 + 0.2);
    // items: give me an orb and fire it with Shift; a turbo with E
    await a.evaluate(() => { (window as any).__kart.race.me.item = 'orb'; });
    await a.keyboard.press('ShiftLeft');
    await expect.poll(() => a.evaluate(() => (window as any).__kart.race.orbs.length)).toBeGreaterThan(0);
    await a.waitForTimeout(150);
    await shot(a, 'solo-orb');
    await a.evaluate(() => { (window as any).__kart.race.me.item = 'turbo'; });
    await a.keyboard.press('KeyE');
    await expect.poll(() => a.evaluate(() => (window as any).__kart.race.me.boostT)).toBeGreaterThan(0.5);
    await a.evaluate(() => { (window as any).__kart.race.me.item = 'shield'; });
    await a.keyboard.press('KeyX');
    await a.waitForTimeout(300);
    await shot(a, 'solo-shield-boost');
    await a.evaluate(() => { (window as any).__kart.race.me.item = 'oil'; });
    await a.keyboard.press('ShiftLeft');
    await expect.poll(() => a.evaluate(() => (window as any).__kart.race.oils.length)).toBeGreaterThan(0);
    // a drift: hold Space while turning, the sparks charge
    await a.keyboard.down('KeyD'); await a.keyboard.down('Space'); await a.waitForTimeout(900);
    expect(await a.evaluate(() => (window as any).__kart.race.me.drifting)).toBe(true);
    await shot(a, 'solo-drift');
    await a.keyboard.up('Space'); await a.keyboard.up('KeyD');
    // the last lap: across the line, FINISH, then the results
    await nearFinish(a);
    await expect.poll(() => a.evaluate(() => (window as any).__kart.race.me.finished), { timeout: 8000 }).toBe(true);
    await a.waitForTimeout(300);
    await shot(a, 'solo-finish');
    await expect(a.locator('.kart-res')).toBeVisible({ timeout: 8000 });
    await a.keyboard.up('KeyW');
    await expect(a.locator('.kart-res .kart-row.kart-me')).toHaveCount(1);
    await expect(a.locator('.kart-res .kart-row:not(.kart-head)')).toHaveCount(4);
    await shot(a, 'solo-results');
    // Race Again (Enter): a fresh grid on the same track
    await a.keyboard.press('Enter');
    await expect(a.locator('.kart-res')).toHaveCount(0);
    expect(await racePhase(a)).toBe('countdown');
    await a.waitForTimeout(1200);
    await shot(a, 'solo-countdown');
    await expect.poll(() => racePhase(a), { timeout: 8000 }).toBe('race');
    await nearFinish(a);
    await a.keyboard.down('KeyW');
    await expect(a.locator('.kart-res')).toBeVisible({ timeout: 12_000 });
    await a.keyboard.up('KeyW');
    await a.locator('.kart-res button', { hasText: 'Back to Town' }).click();
    await expect.poll(() => phase(a)).toBe('town');
    expect(await inTown(a)).toBe(true);
    expect(errorsOf(a)).toEqual([]);
});

test('low quality: the track still builds, with less scenery', async ({ browser }) => {
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('low'));
    await soloRace(a, { track: 'sunset', laps: 2, racers: 6 });
    await a.waitForTimeout(1500);
    await shot(a, 'low-sunset');
    expect(await a.evaluate(() => (window as any).__wt.engine.quality)).toBe('low');
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('auto'));
    expect(errorsOf(a)).toEqual([]);
});

test('phone: touch controls drive (auto gas, the stick steers, DRIFT and ITEM buttons)', async ({ browser }) => {
    const a = await open(browser, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await soloRace(a, { track: 'canyon', laps: 2, racers: 4 });
    // the first touch shows the touch controls (on a real phone they're up from the start)
    await a.touchscreen.tap(600, 120);
    await expect(a.locator('.wt-btn[data-action="kDrift"]')).toBeVisible();
    await expect(a.locator('.wt-btn[data-action="kItem"]')).toBeVisible();
    const before = await myProgress(a);
    await a.waitForTimeout(2500);
    expect(await myProgress(a) - before).toBeGreaterThan(80);   // gas is automatic on touch
    // steer with the stick: press on the left side and drag right
    const h0 = await a.evaluate(() => (window as any).__kart.race.me.h as number);
    await a.evaluate(() => {
        const z = document.querySelector('.wt-stickzone')!;
        const ev = (t: string, x: number) => z.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'touch', clientX: x, clientY: 300, bubbles: true }));
        ev('pointerdown', 150); ev('pointermove', 210);
    });
    await a.waitForTimeout(500);
    expect(await a.evaluate(() => (window as any).__kart.race.me.h as number)).toBeLessThan(h0 - 0.2);   // right = heading down
    await a.evaluate(() => (window as any).__kart.race.me.item = 'turbo');
    await a.evaluate(() => { const b = document.querySelector('.wt-btn[data-action="kItem"]')!; b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 8, pointerType: 'touch', bubbles: true })); b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8, pointerType: 'touch', bubbles: true })); });
    await expect.poll(() => a.evaluate(() => (window as any).__kart.race.me.boostT)).toBeGreaterThan(0.3);
    await a.waitForTimeout(400);
    await shot(a, 'phone-canyon');
    await a.evaluate(() => { const z = document.querySelector('.wt-stickzone')!; z.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'touch', bubbles: true })); });
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    expect(errorsOf(a)).toEqual([]);
});

async function onlinePair(browser: Browser, cfg: Record<string, unknown>, clockShiftA = 0) {
    // clockShiftA: A's page clock runs this far ahead of B's (see harness/clock.ts)
    const a = await open(browser, { clockShift: clockShiftA }), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string), idB = await b.evaluate(() => (window as any).__wt.net.id as string);
    await a.evaluate(() => (window as any).__wt.net.rooms.join('kart', 'new', { color: 0 }));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'kart');
    const room = await a.evaluate(() => (window as any).__wt.net.rooms.current.id as string);
    await a.evaluate((c) => (window as any).__wt.net.rooms.setCfg(c), cfg as any);
    await b.evaluate((room) => (window as any).__wt.net.rooms.join('kart', room, { color: 2 }), room);
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.members.length === 2);
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await b.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await a.evaluate(() => (window as any).__wt.games.startOnline());
    await expect.poll(() => phase(a), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => phase(b), { timeout: 20_000 }).toBe('playing');
    return { a, b, idA, idB, room };
}
const kartOf = (p: Page, id: string) => p.evaluate((id) => { const k = (window as any).__kart.race.racers.find((r: any) => r.id === id); return { x: k.pos.x, z: k.pos.z, progress: k.progress, finished: k.finished, local: k.local }; }, id);

test('online: two browsers race, each sees the other move, both finish, results, back to the lobby', async ({ browser }) => {
    test.setTimeout(150_000);
    const { a, b, idA, idB } = await onlinePair(browser, { track: 'neon', laps: 2, racers: 6 });
    // the same grid on both screens, with their own picks
    const gridA = await a.evaluate(() => (window as any).__kart.race.racers.map((k: any) => k.id + k.color));
    expect(await b.evaluate(() => (window as any).__kart.race.racers.map((k: any) => k.id + k.color))).toEqual(gridA);
    expect(gridA.length).toBe(6);
    // the countdown is on the server's clock: GO on both within a moment of each other
    await expect.poll(() => racePhase(a), { timeout: 15_000 }).toBe('race');
    await expect.poll(() => racePhase(b), { timeout: 2000 }).toBe('race');
    const tA = await a.evaluate(() => (window as any).__kart.race.raceT), tB = await b.evaluate(() => (window as any).__kart.race.raceT);
    expect(Math.abs(tA - tB)).toBeLessThan(1);
    // A drives with the keyboard; B sees A's kart go
    await a.locator('canvas.wt-view').click({ position: { x: 640, y: 300 } });
    await a.keyboard.down('KeyW');
    const seen0 = await kartOf(b, idA);
    await a.waitForTimeout(2500);
    const seen1 = await kartOf(b, idA), real = await kartOf(a, idA);
    expect(Math.hypot(seen1.x - seen0.x, seen1.z - seen0.z)).toBeGreaterThan(60);
    expect(Math.hypot(seen1.x - real.x, seen1.z - real.z)).toBeLessThan(25);   // drawn near where A really is
    expect(seen1.local).toBe(false);
    // B drives too (touch-free, keyboard); A sees B's kart move
    await b.locator('canvas.wt-view').click({ position: { x: 640, y: 300 } });
    await b.keyboard.down('KeyW');
    const o0 = await kartOf(a, idB); await b.waitForTimeout(2000); const o1 = await kartOf(a, idB);
    expect(Math.hypot(o1.x - o0.x, o1.z - o0.z)).toBeGreaterThan(40);
    // the bots move on the non-sim screen too
    const pa = await positions(b); await b.waitForTimeout(1000); const pb = await positions(b);
    expect(moved(pa, pb).filter((d) => d > 20).length).toBeGreaterThanOrEqual(5);
    await shot(b, 'online-b');
    // both finish
    await waitHonestFinish(a);
    await nearFinish(a); await nearFinish(b);
    await expect.poll(() => kartOf(b, idA).then((k) => k.finished), { timeout: 10_000 }).toBe(true);
    await expect.poll(() => kartOf(a, idB).then((k) => k.finished), { timeout: 10_000 }).toBe(true);
    await expect(a.locator('.kart-res')).toBeVisible({ timeout: 10_000 });
    await expect(b.locator('.kart-res')).toBeVisible({ timeout: 10_000 });
    await expect(a.locator('.kart-back')).toContainText('Back to the lobby in', { timeout: 5000 });
    await shot(a, 'online-results');
    // the sim closes the race after the results have been up a while: everyone back in town, the room in its lobby
    await expect.poll(() => phase(a), { timeout: 30_000 }).toBe('town');
    await expect.poll(() => phase(b), { timeout: 5000 }).toBe('town');
    expect(await a.evaluate(() => (window as any).__wt.net.rooms.current?.state)).toBe('lobby');
    await a.keyboard.up('KeyW'); await b.keyboard.up('KeyW');
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
});

test('online: the sim leaves mid-race, the other player takes over the bots and they carry on; a watcher sees it all', async ({ browser }) => {
    test.setTimeout(150_000);
    // A (the host, so the sim on a tie) opened the game ten minutes before B: after the handover the bots' states
    // come on a clock ten minutes behind the one they came on before
    const { a, b, idA, idB, room } = await onlinePair(browser, { track: 'sunset', laps: 3, racers: 8 }, TEN_MINUTES);
    await expect.poll(() => racePhase(a), { timeout: 15_000 }).toBe('race');
    // a third browser starts watching
    const c = await open(browser);
    await c.evaluate((room) => (window as any).__wt.net.rooms.watch('kart', room), room);
    await expect.poll(() => phase(c), { timeout: 20_000 }).toBe('playing');
    expect(await c.evaluate(() => (window as any).__kart.ctx.watching)).toBe(true);
    expect(await c.evaluate(() => (window as any).__kart.race.me)).toBeNull();
    let sent = 0;
    await c.exposeFunction('__countSend', () => { sent++; });
    await c.evaluate(() => { const m = (window as any).__wt.net.rooms.mesh; const s = m.send.bind(m); m.send = (...x: unknown[]) => { (window as any).__countSend(); return s(...x); }; });
    const w0 = await positions(c); await c.waitForTimeout(2000); const w1 = await positions(c);
    expect(moved(w0, w1).filter((d) => d > 20).length).toBeGreaterThanOrEqual(6);
    await expect(c.locator('.kart-watch')).toContainText('WATCHING');
    // switch who the watcher follows, and the camera
    await c.keyboard.press('ArrowRight'); await c.keyboard.press('KeyV');
    await c.waitForTimeout(800);
    await shot(c, 'watch-high');
    await c.keyboard.press('KeyV');
    await c.waitForTimeout(800);
    await shot(c, 'watch-chase');
    // who's the sim? they walk away
    const sim = await a.evaluate(() => (window as any).__wt.net.rooms.current.sim as string);
    expect(sim, 'the sim (who leaves) is A, the browser with the shifted clock').toBe(idA);
    const [leaver, stayer, stayerId] = sim === idA ? [a, b, idB] : [b, a, idA];
    const leaverId = sim;
    await leaver.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(leaver)).toBe('town');
    await expect.poll(() => stayer.evaluate(() => (window as any).__wt.net.rooms.current?.sim), { timeout: 10_000 }).toBe(stayerId);
    await expect.poll(() => stayer.evaluate(() => (window as any).__kart.race.racers.filter((k: any) => !k.human).every((k: any) => k.local)), { timeout: 5000 }).toBe(true);
    // the leaver's kart is gone from both screens
    await expect.poll(() => stayer.evaluate((id) => (window as any).__kart.race.racers.find((k: any) => k.id === id).left, leaverId)).toBe(true);
    await expect.poll(() => c.evaluate((id) => (window as any).__kart.race.racers.find((k: any) => k.id === id).left, leaverId)).toBe(true);
    // the bots carry on under the new sim, on its screen and the watcher's
    const bots0 = await stayer.evaluate(() => (window as any).__kart.race.racers.filter((k: any) => !k.human).map((k: any) => k.progress));
    await stayer.waitForTimeout(3000);
    const bots1 = await stayer.evaluate(() => (window as any).__kart.race.racers.filter((k: any) => !k.human).map((k: any) => k.progress));
    expect(bots1.filter((p: number, i: number) => p - bots0[i] > 100).length).toBeGreaterThanOrEqual(5);
    const v0 = await positions(c); await c.waitForTimeout(1500); const v1 = await positions(c);
    // if this ever fails, the message says how the watcher was connected to the others at that moment
    const links = await c.evaluate(() => JSON.stringify([...(window as any).__wt.net.rooms.mesh.links]));
    expect(moved(v0, v1).filter((d) => d > 20).length, `watcher links: ${links}`).toBeGreaterThanOrEqual(5);
    await shot(c, 'watch-after-sim-left');
    // the stayer finishes: the race closes, the watcher sees the results and everyone goes back
    await waitHonestFinish(stayer);
    await nearFinish(stayer);
    await stayer.keyboard.down('KeyW');
    await expect(c.locator('.kart-res')).toBeVisible({ timeout: 15_000 });
    await expect(c.locator('.kart-res h2')).toContainText('WINS');
    await shot(c, 'watch-results');
    await expect.poll(() => phase(stayer), { timeout: 30_000 }).toBe('town');
    await expect.poll(() => phase(c), { timeout: 10_000 }).toBe('town');
    await stayer.keyboard.up('KeyW');
    expect(sent).toBe(0);
    for (const p of [a, b, c]) expect(errorsOf(p)).toEqual([]);
});
