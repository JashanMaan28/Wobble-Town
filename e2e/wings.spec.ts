// Wobble Wings end to end: the hangar in town opens the lobby; solo in both modes on every map; flying with the
// keyboard; guns and a missile hitting a bot; bots dogfighting; a short match finishing and going back to town; low
// quality; a phone (landscape and portrait); two browsers online (each sees the other fly, a hit from one damages the
// other, a missile seen by both, scores agree, the end for both); the sim leaving mid-match with the bots carrying on;
// and a third browser watching. Driven through window.__wt and the match's own window.__wings.
// WINGS_SHOTS=<folder> saves screenshots along the way.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { newPage, TEN_MINUTES, type PageOpts } from './harness/clock';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Wobble Wings is shelved (src/shared/games.ts): it isn't in the menus, the town or the server, so its tests are off until it comes back.
test.skip(true, 'Wobble Wings is shelved');

const SHOTS = process.env.WINGS_SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
async function shot(p: Page, name: string): Promise<void> { if (SHOTS) await p.screenshot({ path: join(SHOTS, name + '.png') }); }

async function open(browser: Browser, ctxOpts: PageOpts = {}, url = '/?autoplay'): Promise<Page> {
    const page = await newPage(browser, ctxOpts);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as unknown as { errors: string[] }).errors = errors;
    // Vite's hot-reload socket goes nowhere: other people editing files mustn't reload a page in the middle of a match
    await page.routeWebSocket((u) => u.pathname === '/' && u.searchParams.has('token'), () => { /* never connected to the dev server */ });
    await page.goto(url);
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 30_000 });
    await page.evaluate(async () => { (window as any).__game = (await import('/src/client/state/game.ts' as string)).gameStore; });
    return page;
}
const errorsOf = (p: Page) => (p as unknown as { errors: string[] }).errors;
const phase = (p: Page) => p.evaluate(() => (window as any).__game.getState().phase as string);
const inTown = (p: Page) => p.evaluate(() => { const w = (window as any).__wt; return w.engine.scene === w.town; });
const fightPhase = (p: Page) => p.evaluate(() => (window as any).__wings?.rules.phase as string | undefined);
const positions = (p: Page) => p.evaluate(() => (window as any).__wings.rules.planes.map((e: any) => [e.pos.x, e.pos.y, e.pos.z]) as number[][]);
const moved = (a: number[][], b: number[][]) => a.map((p, i) => Math.hypot(p[0]! - b[i]![0]!, p[1]! - b[i]![1]!, p[2]! - b[i]![2]!));
const me = (p: Page) => p.evaluate(() => { const e = (window as any).__wings.rules.me; return { speed: e.speed, thr: e.thr, yaw: e.yaw, pitch: e.pitch, hp: e.hp, alive: e.alive, kills: e.kills, lockT: e.lockT, x: e.pos.x, y: e.pos.y, z: e.pos.z }; });
const planeOf = (p: Page, id: string) => p.evaluate((id) => { const e = (window as any).__wings.rules.planes.find((q: any) => q.id === id); return { x: e.pos.x, y: e.pos.y, z: e.pos.z, hp: e.hp, alive: e.alive, kills: e.kills, deaths: e.deaths, local: e.local, i: e.i }; }, id);

async function solo(p: Page, cfg: Record<string, unknown>): Promise<void> {
    await p.evaluate((c) => (window as any).__wt.games.playSolo('wings', c), cfg);
    await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => fightPhase(p), { timeout: 15_000 }).toBe('fight');
}

/** everyone but me out of the way; me high in open sky heading north (+z); `ahead` bots parked in front of my nose */
async function arrange(p: Page, ahead: number): Promise<void> {
    await p.evaluate((ahead) => {
        const R = (window as any).__wings.rules, m = R.me;
        m.pos.set(0, 1250, -1400); m.yaw = 0; m.pitch = 0; m.roll = 0; m.speed = 125; m.thr = 0.5; m.hp = 100; m.alive = true; m.invT = 0; m.misCd = 0; m.lockC = null; m.lockT = 0;
        let k = 0;
        for (const e of R.planes) {
            if (e === m) continue;
            e.bot.t = 99; e.firing = false; e.invT = 0; e.hp = 100; e.alive = true; e.respawnT = 0;
            if (k++ < ahead) { e.pos.set(0, 1250, -1400 + 260); e.yaw = 0; e.pitch = 0; e.roll = 0; e.speed = m.speed; e.thr = m.thr; e.vel.set(0, 0, m.speed); }
            else { e.pos.set(1500, 1300, 1000 + k * 60); }
        }
    }, ahead);
}
/** the bots stop fighting and fly straight on (so they stay where a test put them) */
const freezeBots = (p: Page, on = true) => p.evaluate((on) => { const R = (window as any).__wings.rules; for (const e of R.planes) if (!e.human) e.bot.hold = on; }, on);

test.describe.configure({ mode: 'serial' });

test('town: the hangar at the airfield opens the Wobble Wings lobby', async ({ browser }) => {
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.town.teleport(-140, 0.5, -166, 0));
    await a.waitForTimeout(500);
    await expect(a.locator('.wt-prompt .obj')).toHaveText('Wobble Wings');
    await a.keyboard.press('KeyE');
    await expect.poll(() => a.evaluate(() => (window as any).__game.getState().lobby)).toBe('wings');
    await shot(a, 'town-lobby');
    await a.evaluate(() => { const w = (window as any).__wt; w.town.teleport(-140, 0.5, -140, 0); w.town.rig.yaw = 0; w.town.rig.pitch = 0.25; w.town.rig.distT = 40; w.town.rig.snap?.(); (window as any).__game.setState({ lobby: null }); });
    await a.waitForTimeout(700);
    await shot(a, 'town-hangar');
    expect(errorsOf(a)).toEqual([]);
});

test('solo: both modes on every map start, bots fly, the HUD is up, leaving goes back to town', async ({ browser }) => {
    test.setTimeout(180_000);
    const a = await open(browser);
    for (const [mode, map] of [['ffa', 'isles'], ['teams', 'canyon'], ['ffa', 'peaks'], ['teams', 'random']] as const) {
        await solo(a, { mode, map, n: 6 });
        expect(await inTown(a)).toBe(false);
        expect(await a.evaluate(() => (window as any).__wings.rules.planes.length)).toBe(6);
        expect(await a.evaluate(() => (window as any).__wings.rules.mode)).toBe(mode);
        if (map !== 'random') expect(await a.evaluate(() => (window as any).__wings.mapId)).toBe(map);
        const p0 = await positions(a);
        await a.waitForTimeout(2000);
        const d = moved(p0, await positions(a));
        expect(d.filter((x) => x > 100).length).toBeGreaterThanOrEqual(5);
        await expect(a.locator('.wings-hud .wings-panel')).toBeVisible();
        await expect(a.locator('.wings-hud .wings-clock')).toBeVisible();
        if (mode === 'teams') await expect(a.locator('.wings-team.wings-blue')).toBeVisible();
        await shot(a, `solo-${mode}-${map}`);
        await a.evaluate(() => (window as any).__wt.games.leave());
        await expect.poll(() => phase(a)).toBe('town');
        expect(await inTown(a)).toBe(true);
    }
    expect(errorsOf(a)).toEqual([]);
});

test('solo: the keyboard flies, guns and a missile hit a bot, bots dogfight, a short match ends, Rematch, Back to Town', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser);
    await solo(a, { mode: 'ffa', map: 'isles', n: 4, kills: 10 });
    await a.locator('canvas.wt-view').click({ position: { x: 640, y: 300 } });
    await arrange(a, 0);
    // throttle up (W) speeds up; A turns left (yaw goes up); S slows down
    const s0 = await me(a);
    await a.keyboard.down('KeyW'); await a.waitForTimeout(1200); await a.keyboard.up('KeyW');
    const s1 = await me(a);
    expect(s1.thr).toBeGreaterThan(0.9);
    await a.waitForTimeout(600);
    expect((await me(a)).speed).toBeGreaterThan(s0.speed + 20);
    await a.keyboard.down('KeyA'); await a.waitForTimeout(500); await a.keyboard.up('KeyA');
    expect((await me(a)).yaw).toBeGreaterThan(s1.yaw + 0.3);
    await a.keyboard.down('KeyS'); await a.waitForTimeout(1500); await a.keyboard.up('KeyS');
    expect((await me(a)).thr).toBeLessThan(0.2);
    await a.keyboard.down('ShiftLeft'); await a.waitForTimeout(800);
    expect(await a.evaluate(() => (window as any).__wings.rules.me.boosting)).toBe(true);
    await shot(a, 'solo-boost');
    await a.keyboard.up('ShiftLeft');
    // guns: a bot parked in front of the nose, hold F
    await arrange(a, 1); await freezeBots(a);
    const target = await a.evaluate(() => (window as any).__wings.rules.planes.find((e: any) => !e.human).id as string);
    await a.keyboard.down('KeyF'); await a.waitForTimeout(450); await a.keyboard.up('KeyF');
    await expect.poll(() => planeOf(a, target).then((t) => t.hp)).toBeLessThan(100);
    await shot(a, 'solo-guns');
    // lock on, then a missile (Q): the bot takes missile damage
    await arrange(a, 1);
    await expect.poll(() => me(a).then((m) => m.lockT), { timeout: 4000 }).toBeGreaterThanOrEqual(1);
    await a.waitForTimeout(100);
    await shot(a, 'solo-lock');
    const hp0 = (await planeOf(a, target)).hp;
    await a.keyboard.press('KeyQ');
    await expect.poll(() => a.evaluate(() => (window as any).__wings.rules.missiles.length), { timeout: 2000 }).toBe(1);
    await a.waitForTimeout(200);
    await shot(a, 'solo-missile');
    await expect.poll(() => planeOf(a, target).then((t) => t.hp), { timeout: 6000 }).toBeLessThanOrEqual(hp0 - 48);
    // shoot it down: an explosion, a kill in the feed
    await a.evaluate((id) => { const R = (window as any).__wings.rules, t = R.planes.find((e: any) => e.id === id); R.damage(t, 200, R.me); }, target);
    await a.waitForTimeout(150);
    await shot(a, 'solo-explosion');
    expect((await me(a)).kills).toBe(1);
    await expect(a.locator('.wings-feed .wings-line').first().locator('svg[aria-label="shot down"]')).toHaveCount(1);
    // the bots fly themselves again and fight each other (a bot flies me so I'm in it too)
    await freezeBots(a, false);
    await a.evaluate(() => { (window as any).__wings.auto = true; });
    await a.waitForTimeout(400);
    await shot(a, 'solo-dogfight');
    await expect.poll(() => a.evaluate(() => (window as any).__wings.rules.planes.filter((e: any) => !e.human).reduce((s: number, e: any) => s + e.kills + e.deaths, 0)), { timeout: 60_000, intervals: [2000] }).toBeGreaterThan(2);
    await a.evaluate(() => { (window as any).__wings.auto = false; });
    // the scoreboard (hold Tab)
    await a.keyboard.down('Tab');
    await expect(a.locator('.wings-board')).toBeVisible();
    await a.waitForTimeout(400);
    await shot(a, 'solo-scoreboard');
    await a.keyboard.up('Tab');
    await expect(a.locator('.wings-board')).toHaveCount(0);
    // a short match: I reach the kill target
    await a.evaluate(() => { const R = (window as any).__wings.rules; R.me.kills = R.target; R.checkEnd(); });
    await expect(a.locator('.wings-res')).toBeVisible();
    await expect(a.locator('.wings-res h2')).toContainText('VICTORY');
    await expect(a.locator('.wings-res .wings-row.wings-me')).toHaveCount(1);
    await expect(a.locator('.wings-res .wings-row:not(.wings-head)')).toHaveCount(4);
    await a.waitForTimeout(500);
    await shot(a, 'solo-results');
    // Rematch (Enter): a fresh match
    await a.keyboard.press('Enter');
    await expect(a.locator('.wings-res')).toHaveCount(0);
    await expect.poll(() => fightPhase(a), { timeout: 8000 }).toBe('fight');
    await a.evaluate(() => { const R = (window as any).__wings.rules; R.clock = R.limit; });
    await expect(a.locator('.wings-res')).toBeVisible({ timeout: 5000 });
    await a.locator('.wings-res button', { hasText: 'Back to Town' }).click();
    await expect.poll(() => phase(a)).toBe('town');
    expect(await inTown(a)).toBe(true);
    expect(errorsOf(a)).toEqual([]);
});

test('low quality: the map still builds, with less on it', async ({ browser }) => {
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('low'));
    await solo(a, { mode: 'ffa', map: 'canyon', n: 8 });
    await a.waitForTimeout(1500);
    expect(await a.evaluate(() => (window as any).__wt.engine.quality)).toBe('low');
    await shot(a, 'low-canyon');
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('auto'));
    expect(errorsOf(a)).toEqual([]);
});

for (const [name, vp] of [['landscape', { width: 844, height: 390 }], ['portrait', { width: 390, height: 844 }]] as const) {
    test(`phone (${name}): the stick flies, the buttons fire, throttle and drop flares`, async ({ browser }) => {
        const a = await open(browser, { viewport: vp, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, '/?autoplay&touch');
        await solo(a, { mode: 'ffa', map: 'peaks', n: 4 });
        for (const act of ['wFire', 'wMis', 'wFlare', 'wBoost', 'wUp', 'wDown']) await expect(a.locator(`.wt-btn[data-action="${act}"]`)).toBeVisible();
        await arrange(a, 0);
        // the stick: drag right turns right (yaw goes down), drag up pulls the nose up
        const y0 = (await me(a)).yaw;
        await a.evaluate(() => {
            const z = document.querySelector('.wt-stickzone')!, r = z.getBoundingClientRect();
            const ev = (t: string, x: number, y: number) => z.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
            const x = r.left + r.width * 0.4, y = r.top + r.height * 0.6;
            ev('pointerdown', x, y); ev('pointermove', x + 60, y - 40);
        });
        await a.waitForTimeout(500);
        const m1 = await me(a);
        expect(m1.yaw).toBeLessThan(y0 - 0.2);
        expect(m1.pitch).toBeGreaterThan(0.1);
        await a.evaluate(() => { const z = document.querySelector('.wt-stickzone')!; z.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'touch', bubbles: true })); });
        const tap = (act: string, ms = 0) => a.evaluate(async ([act, ms]) => {
            const b = document.querySelector(`.wt-btn[data-action="${act}"]`)!;
            b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 8, pointerType: 'touch', bubbles: true }));
            await new Promise((r) => setTimeout(r, ms as number));
            b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8, pointerType: 'touch', bubbles: true }));
        }, [act, ms] as const);
        const t0 = (await me(a)).thr;
        await tap('wUp', 600);
        expect((await me(a)).thr).toBeGreaterThan(t0 + 0.2);
        await tap('wFlare');
        await expect.poll(() => a.evaluate(() => (window as any).__wings.rules.me.flaresT)).toBeGreaterThan(0);
        await a.evaluate(() => { (window as any).__fired = 0; const R = (window as any).__wings.rules, s = R.shoot.bind(R); R.shoot = (e: any) => { if (e.mine) (window as any).__fired++; return s(e); }; });
        await tap('wFire', 400);
        expect(await a.evaluate(() => (window as any).__fired)).toBeGreaterThan(2);
        await a.waitForTimeout(200);
        await shot(a, `phone-${name}`);
        await a.evaluate(() => (window as any).__wt.games.leave());
        await expect.poll(() => phase(a)).toBe('town');
        expect(errorsOf(a)).toEqual([]);
    });
}

async function onlinePair(browser: Browser, cfg: Record<string, unknown>, clockShiftA = 0) {
    // clockShiftA: A's page clock runs this far ahead of B's (see harness/clock.ts)
    const a = await open(browser, { clockShift: clockShiftA }), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string), idB = await b.evaluate(() => (window as any).__wt.net.id as string);
    await a.evaluate(() => (window as any).__wt.net.rooms.join('wings', 'new', {}));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'wings');
    const room = await a.evaluate(() => (window as any).__wt.net.rooms.current.id as string);
    await a.evaluate((c) => (window as any).__wt.net.rooms.setCfg(c), cfg as any);
    await b.evaluate((room) => (window as any).__wt.net.rooms.join('wings', room, {}), room);
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.members.length === 2);
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await b.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await a.evaluate(() => (window as any).__wt.games.startOnline());
    await expect.poll(() => phase(a), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => phase(b), { timeout: 20_000 }).toBe('playing');
    return { a, b, idA, idB, room };
}

/** on page p, put its own plane at (x, y, z) heading north at cruise speed */
const place = (p: Page, x: number, y: number, z: number) => p.evaluate(([x, y, z]) => {
    const m = (window as any).__wings.rules.me;
    m.pos.set(x, y, z); m.yaw = 0; m.pitch = 0; m.roll = 0; m.speed = 125; m.thr = 0.5; m.invT = 0; m.alive = true;
}, [x, y, z] as const);
/** park the bots far away so they don't get in the way (on the sim, which flies them) */
const parkBots = (p: Page) => p.evaluate(() => { const R = (window as any).__wings.rules; for (const e of R.planes) if (!e.human && e.local) { e.pos.set(-1500, 1400, -1500 + e.i * 80); e.bot.t = 99; e.bot.target = null; e.firing = false; } });

test('online: two browsers see each other fly, guns and a missile from one damage the other, scores agree, the end for both', async ({ browser }) => {
    test.setTimeout(150_000);
    const { a, b, idA, idB } = await onlinePair(browser, { mode: 'ffa', map: 'isles', n: 4, kills: 10 });
    expect(await a.evaluate(() => (window as any).__wings.rules.planes.map((e: any) => e.id + e.name))).toEqual(await b.evaluate(() => (window as any).__wings.rules.planes.map((e: any) => e.id + e.name)));
    expect(await a.evaluate(() => (window as any).__wings.mapId)).toBe(await b.evaluate(() => (window as any).__wings.mapId));
    await expect.poll(() => fightPhase(a), { timeout: 15_000 }).toBe('fight');
    await expect.poll(() => fightPhase(b), { timeout: 3000 }).toBe('fight');
    const ca = await a.evaluate(() => (window as any).__wings.rules.clock), cb = await b.evaluate(() => (window as any).__wings.rules.clock);
    expect(Math.abs(ca - cb)).toBeLessThan(1);
    // A flies with the keyboard; B sees A's plane go, close to where A really is
    await a.locator('canvas.wt-view').click({ position: { x: 640, y: 300 } });
    const seen0 = await planeOf(b, idA);
    await a.keyboard.down('KeyD'); await a.waitForTimeout(1500); await a.keyboard.up('KeyD');
    // drawn near where A really is: A's position just before and just after B's look, B's view between them
    const r0 = await planeOf(a, idA), seen1 = await planeOf(b, idA), r1 = await planeOf(a, idA);
    expect(Math.hypot(seen1.x - seen0.x, seen1.z - seen0.z)).toBeGreaterThan(100);
    const mid = { x: (r0.x + r1.x) / 2, y: (r0.y + r1.y) / 2, z: (r0.z + r1.z) / 2 }, span = Math.hypot(r1.x - r0.x, r1.y - r0.y, r1.z - r0.z) / 2;
    expect(Math.hypot(seen1.x - mid.x, seen1.y - mid.y, seen1.z - mid.z)).toBeLessThan(40 + span);
    expect(seen1.local).toBe(false);
    // and A sees B fly
    const o0 = await planeOf(a, idB); await b.waitForTimeout(1000); const o1 = await planeOf(a, idB);
    expect(Math.hypot(o1.x - o0.x, o1.z - o0.z)).toBeGreaterThan(60);
    // A behind B, both flying north: A's guns hit B, B's own screen applies the damage
    await parkBots(a); await parkBots(b);
    await place(b, 0, 1250, -1200); await place(a, 0, 1250, -1460);
    await a.waitForTimeout(400);
    await place(b, 0, 1250, -1200); await place(a, 0, 1250, -1460);
    await a.waitForTimeout(250);
    await a.keyboard.down('KeyF'); await a.waitForTimeout(500); await a.keyboard.up('KeyF');
    await expect.poll(() => planeOf(b, idB).then((p) => p.hp), { timeout: 5000 }).toBeLessThan(100);
    await shot(b, 'online-b-hit');
    // a missile: A locks on and fires; both screens have it in the air; B takes the hit
    await place(b, 0, 1250, -1200); await place(a, 0, 1250, -1460);
    await a.evaluate(() => { (window as any).__wings.rules.me.misCd = 0; });
    await b.evaluate(() => { const m = (window as any).__wings.rules.me; m.hp = 100; m.flareCd = 99; });
    await expect.poll(() => me(a).then((m) => m.lockT), { timeout: 4000 }).toBeGreaterThanOrEqual(1);
    await a.keyboard.press('KeyQ');
    await expect.poll(() => a.evaluate(() => (window as any).__wings.rules.missiles.length), { timeout: 3000 }).toBeGreaterThan(0);
    await expect.poll(() => b.evaluate(() => (window as any).__wings.rules.missiles.length), { timeout: 3000 }).toBeGreaterThan(0);
    await shot(b, 'online-b-missile');
    await expect.poll(() => planeOf(b, idB).then((p) => p.hp), { timeout: 8000 }).toBeLessThanOrEqual(52);
    // shot down: the kill counts on both screens
    await place(b, 0, 1250, -1200); await place(a, 0, 1250, -1460);
    await a.keyboard.down('KeyF');
    await expect.poll(() => planeOf(b, idB).then((p) => p.deaths), { timeout: 10_000 }).toBe(1);
    await a.keyboard.up('KeyF');
    await expect.poll(() => planeOf(a, idA).then((p) => p.kills), { timeout: 5000 }).toBe(1);
    await expect.poll(() => planeOf(b, idA).then((p) => p.kills), { timeout: 5000 }).toBe(1);
    expect((await planeOf(a, idB)).deaths).toBe(1);
    // the sim ends the match: results on both screens, then back to the lobby
    const simPage = (await a.evaluate(() => (window as any).__wt.net.rooms.current.sim)) === idA ? a : b;
    await simPage.evaluate(() => { const R = (window as any).__wings.rules; R.planes[0].kills = R.target; R.checkEnd(); });
    await expect(a.locator('.wings-res')).toBeVisible({ timeout: 5000 });
    await expect(b.locator('.wings-res')).toBeVisible({ timeout: 5000 });
    await expect(a.locator('.wings-back')).toContainText('Back to the lobby in');
    await a.waitForTimeout(500);
    await shot(a, 'online-results');
    const rowsA = await a.locator('.wings-res .wings-row:not(.wings-head)').allInnerTexts(), rowsB = await b.locator('.wings-res .wings-row:not(.wings-head)').allInnerTexts();
    expect(rowsA).toEqual(rowsB);
    await expect.poll(() => phase(a), { timeout: 30_000 }).toBe('town');
    await expect.poll(() => phase(b), { timeout: 5000 }).toBe('town');
    expect(await a.evaluate(() => (window as any).__wt.net.rooms.current?.state)).toBe('lobby');
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
});

test('online: a watcher sees it all; the sim leaves mid-match, the other player takes over the bots and they carry on', async ({ browser }) => {
    test.setTimeout(150_000);
    // A (the host, so the sim on a tie) opened the game ten minutes before B: after the handover the bots' states
    // come on a clock ten minutes behind the one they came on before
    const { a, b, idA, idB, room } = await onlinePair(browser, { mode: 'teams', map: 'canyon', n: 6, kills: 10 }, TEN_MINUTES);
    await expect.poll(() => fightPhase(a), { timeout: 15_000 }).toBe('fight');
    const c = await open(browser);
    await c.evaluate((room) => (window as any).__wt.net.rooms.watch('wings', room), room);
    await expect.poll(() => phase(c), { timeout: 20_000 }).toBe('playing');
    expect(await c.evaluate(() => (window as any).__wings.ctx.watching)).toBe(true);
    expect(await c.evaluate(() => (window as any).__wings.rules.me)).toBeNull();
    let sent = 0;
    await c.exposeFunction('__countSend', () => { sent++; });
    await c.evaluate(() => { const m = (window as any).__wt.net.rooms.mesh; const s = m.send.bind(m); m.send = (...x: unknown[]) => { (window as any).__countSend(); return s(...x); }; });
    // every plane in the air on the watcher's screen flies (some may be shot down at that moment)
    const airborne = (p: Page) => p.evaluate(() => (window as any).__wings.rules.planes.map((e: any) => [e.pos.x, e.pos.y, e.pos.z, e.alive ? 1 : 0]) as number[][]);
    const w0 = await airborne(c); await c.waitForTimeout(2000); const w1 = await airborne(c);
    const up = w0.map((p, i) => !!(p[3] && w1[i]![3]));
    expect(up.filter(Boolean).length).toBeGreaterThanOrEqual(3);
    expect(moved(w0, w1).filter((d, i) => up[i] && d > 100).length).toBe(up.filter(Boolean).length);
    await expect(c.locator('.wings-watch')).toContainText('WATCHING');
    await c.keyboard.press('ArrowRight');
    await c.waitForTimeout(600);
    await shot(c, 'watch');
    // the watcher sees a kill
    const simId = await a.evaluate(() => (window as any).__wt.net.rooms.current.sim as string);
    expect(simId, 'the sim (who leaves) is A, the browser with the shifted clock').toBe(idA);
    const simPage = simId === idA ? a : b;
    await simPage.evaluate(() => { const R = (window as any).__wings.rules, bot = R.planes.find((e: any) => !e.human && e.alive); R.die(bot, -1); });
    await expect.poll(() => c.evaluate(() => (window as any).__wings.rules.planes.reduce((s: number, e: any) => s + e.deaths, 0)), { timeout: 5000 }).toBeGreaterThan(0);
    // the sim walks away
    const [leaver, stayer, stayerId] = simId === idA ? [a, b, idB] : [b, a, idA];
    await leaver.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(leaver)).toBe('town');
    await expect.poll(() => stayer.evaluate(() => (window as any).__wt.net.rooms.current?.sim), { timeout: 10_000 }).toBe(stayerId);
    await expect.poll(() => stayer.evaluate(() => (window as any).__wings.rules.planes.filter((e: any) => !e.human).every((e: any) => e.local)), { timeout: 5000 }).toBe(true);
    await expect.poll(() => stayer.evaluate((id) => (window as any).__wings.rules.planes.find((e: any) => e.id === id).left, simId)).toBe(true);
    await expect.poll(() => c.evaluate((id) => (window as any).__wings.rules.planes.find((e: any) => e.id === id).left, simId)).toBe(true);
    // the bots carry on under the new sim, on its screen and the watcher's
    // (alive ones fly on; a bot that was down comes back under the new sim)
    const bots = (p: Page) => p.evaluate(() => (window as any).__wings.rules.planes.filter((e: any) => !e.human).map((e: any) => [e.pos.x, e.pos.y, e.pos.z, e.alive ? 1 : 0]) as number[][]);
    const flew = (a: number[][], b: number[][]) => a.filter((p, i) => p[3] && b[i]![3] && Math.hypot(p[0]! - b[i]![0]!, p[1]! - b[i]![1]!, p[2]! - b[i]![2]!) > 100).length;
    const live = (a: number[][], b: number[][]) => a.filter((p, i) => p[3] && b[i]![3]).length;
    // the bots meet head on and shoot each other down now and then: look until a window has at least two flying
    const flying = async (p: Page) => { const a = await bots(p); await p.waitForTimeout(1200); const b = await bots(p); return live(a, b) >= 2 && flew(a, b) === live(a, b); };
    await expect.poll(() => flying(stayer), { timeout: 20_000, intervals: [100] }).toBe(true);
    // the ones shot down come back under the new sim
    await expect.poll(() => stayer.evaluate(() => (window as any).__wings.rules.planes.filter((e: any) => !e.human && e.deaths > 0 && e.alive).length), { timeout: 20_000 }).toBeGreaterThan(0);
    const links = await c.evaluate(() => JSON.stringify([...(window as any).__wt.net.rooms.mesh.links]));
    await expect.poll(() => flying(c), { timeout: 20_000, intervals: [100], message: `watcher links: ${links}` }).toBe(true);
    await shot(c, 'watch-after-sim-left');
    // the new sim ends it: the watcher gets the results, everyone goes back
    await stayer.evaluate(() => { const R = (window as any).__wings.rules; R.score[1] = R.target; R.checkEnd(); });
    await expect(c.locator('.wings-res')).toBeVisible({ timeout: 8000 });
    await expect(c.locator('.wings-res h2')).toContainText('RED WINS');
    await c.waitForTimeout(500);
    await shot(c, 'watch-results');
    await expect.poll(() => phase(stayer), { timeout: 30_000 }).toBe('town');
    await expect.poll(() => phase(c), { timeout: 10_000 }).toBe('town');
    expect(sent).toBe(0);
    for (const p of [a, b, c]) expect(errorsOf(p)).toEqual([]);
});
