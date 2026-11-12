// Wobbly Smash end to end: solo 1v1, 2v2 and 3v3, serving and returning with the keyboard and mouse, a charged smash,
// the power and the ultimate, bots rallying and scoring, a short match to the results and back to town; online with
// two browsers (moving, the same flight on both screens, the score, the end), the sim leaving mid-match, a third
// browser watching, low quality, a phone, and the court in town opening the lobby.
// Driven through window.__wt (and the match's own window.__smash). SMASH_SHOTS=<folder> saves screenshots.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { newPage, TEN_MINUTES, type PageOpts } from './harness/clock';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SHOTS = process.env.SMASH_SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
async function shot(p: Page, name: string): Promise<void> { if (SHOTS) await p.screenshot({ path: join(SHOTS, name + '.png') }); }

async function open(browser: Browser, ctxOpts: PageOpts = {}, query = ''): Promise<Page> {
    const page = await newPage(browser, ctxOpts);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as unknown as { errors: string[] }).errors = errors;
    // Vite's hot-reload socket goes nowhere: other people editing files mustn't reload a page in the middle of a match
    await page.routeWebSocket((url) => url.pathname === '/' && url.searchParams.has('token'), () => { /* never connected to the dev server */ });
    // other games are being written alongside this one: a game whose definition doesn't build yet is left out,
    // instead of taking the whole page down with it
    await page.route(/\/src\/client\/games\/[^/]+\/def\.ts/, async (route) => {
        const r = await route.fetch();
        if (r.ok()) await route.fulfill({ response: r });
        else await route.fulfill({ contentType: 'application/javascript', body: 'export const def = undefined;' });
    });
    await page.goto('/?autoplay' + query);
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 30_000 });
    await page.evaluate(async () => { (window as any).__game = (await import('/src/client/state/game.ts' as string)).gameStore; });
    return page;
}
const errorsOf = (p: Page) => (p as unknown as { errors: string[] }).errors;
const phase = (p: Page) => p.evaluate(() => (window as any).__game.getState().phase as string);
const inTown = (p: Page) => p.evaluate(() => { const w = (window as any).__wt; return w.engine.scene === w.town; });
const gphase = (p: Page) => p.evaluate(() => (window as any).__smash?.game.phase as string | undefined);
const score = (p: Page) => p.evaluate(() => (window as any).__smash.game.score as [number, number]);
const shuttle = (p: Page) => p.evaluate(() => { const s = (window as any).__smash.game.sh; return { x: s.px, y: s.py, z: s.pz, n: s.n, vx: s.vx, vy: s.vy, vz: s.vz }; });

async function solo(p: Page, cfg: Record<string, unknown>, pick: Record<string, unknown> = {}): Promise<void> {
    await p.evaluate(([c, k]) => (window as any).__wt.games.playSolo('smash', c, k), [cfg, pick] as const);
    await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => p.evaluate(() => !!(window as any).__smash), { timeout: 10_000 }).toBe(true);
}
/** skip the countdown */
const toServe = (p: Page) => expect.poll(() => gphase(p), { timeout: 8000 }).toBe('serve');

test.describe.configure({ mode: 'serial' });

test('solo: 1v1, 2v2 and 3v3 start in the stadium with the right teams; leave goes back to town', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser);
    for (const size of [1, 2, 3]) {
        await solo(a, { size, target: 7 });
        expect(await inTown(a)).toBe(false);
        const ents = await a.evaluate(() => (window as any).__smash.game.ents.map((e: any) => ({ team: e.team, human: e.human, mine: e.mine })));
        expect(ents).toHaveLength(size * 2);
        expect(ents.filter((e: any) => e.team === 0)).toHaveLength(size);
        expect(ents.filter((e: any) => e.mine)).toHaveLength(1);
        await expect(a.locator('.smash-score')).toBeVisible();
        await a.waitForTimeout(1200);
        await shot(a, `solo-${size}v${size}-countdown`);
        await toServe(a);
        await a.waitForTimeout(600);
        await shot(a, `solo-${size}v${size}`);
        await a.evaluate(() => (window as any).__wt.games.leave());
        await expect.poll(() => phase(a)).toBe('town');
        expect(await inTown(a)).toBe(true);
    }
    expect(errorsOf(a)).toEqual([]);
});

/** make me the server of the next point (alone), straight to the serve */
const myServe = (p: Page) => p.evaluate(() => { const g = (window as any).__smash.game; g.serveTeam = g.me.team; g.server = [0, 0]; g.resetPositions(); if (g.phase !== 'countdown') { g.phase = 'serve'; g.stateT = 0; } });
/** park the bots out of the way (they'd return everything while a test checks my shots) */
const benchBots = (p: Page) => p.evaluate(() => { const g = (window as any).__smash.game; for (const e of g.ents) if (!e.mine) e.frozenT = 999; });
/** a rally in progress with the shuttle floating down just in front of me */
const feed = (p: Page, y = 2.2) => p.evaluate((y) => {
    const g = (window as any).__smash.game, e = g.me;
    g.phase = 'rally'; g.stateT = 0; g.sh.held = null; g.sh.down = false; g.sh.netted = false; g.sh.curve = 0;
    g.lastHitTeam = 1 - e.team; g.touches = [0, 0]; g.touches[1 - e.team] = 1;
    Object.assign(g.sh, { px: e.p.x, py: y, pz: e.p.z - e.side * 0.6, vx: 0, vy: -0.5, vz: e.side * 0.3 });
    g.predict();
}, y);
const lastHit = (p: Page) => p.evaluate(() => { const g = (window as any).__smash.game; return { me: g.lastHitter === g.me, kind: g.lastKind, n: g.sh.n, speed: Math.hypot(g.sh.vx, g.sh.vy, g.sh.vz), side: Math.sign(g.pred.land.z) * g.me.side }; });

test('solo: serve and return with the keyboard and the mouse, a charged smash, the power and the ultimate', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser);
    await solo(a, { size: 2, target: 7 }, { power: 'freeze', ult: 'tremor' });
    expect(await a.evaluate(() => (window as any).__smash.game.me.team)).toBe(0);   // alone you're HOME
    await toServe(a);
    await benchBots(a);
    await a.locator('canvas.wt-view').click({ position: { x: 640, y: 300 } });   // focus (the click may swing)
    await a.waitForTimeout(300);
    await myServe(a);
    expect(await a.evaluate(() => { const g = (window as any).__smash.game; return g.sh.held === g.me; })).toBe(true);
    await expect(a.locator('.smash-msg')).toContainText('Your serve');
    await shot(a, 'serve');
    // serve with F
    await a.keyboard.down('KeyF'); await a.waitForTimeout(80); await a.keyboard.up('KeyF');
    await expect.poll(() => gphase(a)).toBe('rally');
    let h = await lastHit(a);
    expect(h.me).toBe(true); expect(h.kind).toBe('serve'); expect(h.side).toBe(-1);   // over the net
    await a.waitForTimeout(500);
    await shot(a, 'rally');
    // return one with F (a tap swings for a moment: the shuttle comes into reach)
    await a.waitForTimeout(400);
    await feed(a);
    const n0 = (await lastHit(a)).n;
    await a.keyboard.down('KeyF'); await a.waitForTimeout(60); await a.keyboard.up('KeyF');
    await expect.poll(() => lastHit(a).then((x) => x.n)).toBe(n0 + 1);
    h = await lastHit(a);
    expect(h.me).toBe(true); expect(['lob', 'drive']).toContain(h.kind);
    // and one with the mouse
    await a.waitForTimeout(700);
    await feed(a);
    await a.mouse.down(); await a.waitForTimeout(60); await a.mouse.up();
    await expect.poll(() => lastHit(a).then((x) => x.n)).toBe(n0 + 2);
    expect((await lastHit(a)).me).toBe(true);
    // a set with E pops it up
    await a.waitForTimeout(700);
    await feed(a);
    await a.keyboard.press('KeyE');
    await expect.poll(() => lastHit(a).then((x) => x.kind)).toBe('set');
    // a charged smash: hold F until it's full, the shuttle drops in high, let go
    await a.waitForTimeout(700);
    await a.evaluate(() => { const g = (window as any).__smash.game; g.sh.down = true; g.phase = 'rally'; });
    await a.keyboard.down('KeyF');
    await a.waitForTimeout(1000);
    expect(await a.evaluate(() => (window as any).__smash.game.me.charging)).toBe(true);
    await expect(a.locator('.smash-charge.full')).toHaveCount(1);
    await shot(a, 'charged');
    await feed(a, 3.4);
    await a.keyboard.up('KeyF');
    await expect.poll(() => lastHit(a).then((x) => x.kind)).toBe('smash');
    h = await lastHit(a);
    expect(h.speed).toBeGreaterThan(29);
    await a.waitForTimeout(120);
    await shot(a, 'smash');
    // the power (1): freeze everyone on the other side
    await a.evaluate(() => { const g = (window as any).__smash.game; for (const e of g.ents) e.frozenT = 0; g.me.powerCD = 0; g.phase = 'rally'; });
    await a.keyboard.press('Digit1');
    await expect.poll(() => a.evaluate(() => { const g = (window as any).__smash.game; return g.team(1).every((e: any) => e.frozenT > 0); })).toBe(true);
    expect(await a.evaluate(() => (window as any).__smash.game.me.powerCD)).toBeGreaterThan(15);
    await a.waitForTimeout(250);
    await shot(a, 'power-freeze');
    // the ultimate (2) when the meter is full: Tremor
    await a.evaluate(() => { const g = (window as any).__smash.game; g.me.meter = 100; g.phase = 'rally'; });
    await expect(a.locator('.smash-ult.ready')).toHaveCount(1);
    await a.keyboard.press('Digit2');
    await expect.poll(() => a.evaluate(() => (window as any).__smash.game.me.meter)).toBe(0);
    expect(await a.evaluate(() => (window as any).__smash.game.team(1).every((e: any) => e.slowT > 3))).toBe(true);
    await a.waitForTimeout(300);
    await shot(a, 'ult-tremor');
    // a dash (Q)
    await a.evaluate(() => { const g = (window as any).__smash.game; g.me.dashCD = 0; g.me.frozenT = 0; });
    await a.keyboard.press('KeyQ');
    await expect.poll(() => a.evaluate(() => (window as any).__smash.game.me.dashCD)).toBeGreaterThan(1);
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    expect(errorsOf(a)).toEqual([]);
});

test('solo: the bots rally and score, a short match finishes, results, rematch and back to town', async ({ browser }) => {
    test.setTimeout(300_000);
    const a = await open(browser);
    await solo(a, { size: 2, target: 7, diff: 'easy' }, { power: 'blink', ult: 'banner' });
    await toServe(a);
    await a.evaluate(() => { (window as any).__smash.game.auto = true; });   // a bot plays me too
    const n0 = (await shuttle(a)).n;
    // a point, after rallying: returns and sets (serves aside) and the score moving
    const hits = () => a.evaluate(() => (window as any).__smash.game.ents.reduce((t: number, e: any) => t + e.stats.hits + e.stats.sets, 0) as number);
    await expect.poll(async () => { const s = await score(a); return s[0] + s[1] >= 1 && (await hits()) >= 3 && (await shuttle(a)).n - n0 >= 4; }, { timeout: 120_000 }).toBe(true);
    await shot(a, 'bots-rally');
    // the HUD shows the score
    const sc = await score(a);
    await expect(a.locator('.smash-num.h')).toHaveText(String(sc[0]));
    // most of the way there: the next few points end it
    await a.evaluate(() => { const g = (window as any).__smash.game; g.score = [10, 10]; });   // target + 4 ends it whoever scores
    await expect(a.locator('.smash-res')).toBeVisible({ timeout: 90_000 });
    await expect(a.locator('.smash-res h2')).toHaveText(/VICTORY|DEFEAT/);
    await expect(a.locator('.smash-res .smash-row:not(.hd)')).toHaveCount(4);
    await expect(a.locator('.smash-res .smash-row.me')).toHaveCount(1);
    await shot(a, 'results');
    // Rematch (Enter): a fresh match
    await a.keyboard.press('Enter');
    await expect(a.locator('.smash-res')).toHaveCount(0);
    expect(await gphase(a)).toBe('countdown');
    expect(await score(a)).toEqual([0, 0]);
    await expect.poll(() => gphase(a), { timeout: 8000 }).not.toBe('countdown');   // a bot may serve at once
    await a.evaluate(() => { const g = (window as any).__smash.game; g.auto = true; g.score = [10, 10]; });
    await expect(a.locator('.smash-res')).toBeVisible({ timeout: 90_000 });
    await a.locator('.smash-res button', { hasText: 'Back to Town' }).click();
    await expect.poll(() => phase(a)).toBe('town');
    expect(await inTown(a)).toBe(true);
    expect(errorsOf(a)).toEqual([]);
});

test('low quality: the stadium still builds, with a smaller crowd', async ({ browser }) => {
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('low'));
    await solo(a, { size: 2 });
    await toServe(a);
    await a.evaluate(() => { (window as any).__smash.game.auto = true; });
    await a.waitForTimeout(2500);
    await shot(a, 'low');
    expect(await a.evaluate(() => (window as any).__wt.engine.quality)).toBe('low');
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('auto'));
    expect(errorsOf(a)).toEqual([]);
});

test('phone: the touch buttons serve, swing, set, dash and fire the power and ultimate', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, '&touch');
    await solo(a, { size: 1 });
    await a.touchscreen.tap(600, 120);
    for (const act of ['smSwing', 'smSet', 'smDash', 'smPower', 'smUlt']) await expect(a.locator(`.wt-btn[data-action="${act}"]`)).toBeVisible();
    await toServe(a);
    await benchBots(a);
    await myServe(a);
    await shot(a, 'phone-serve');
    const tap = (act: string, ms = 60) => a.evaluate(async ([act, ms]) => {
        const b = document.querySelector(`.wt-btn[data-action="${act}"]`)!;
        b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch', bubbles: true }));
        await new Promise((r) => setTimeout(r, ms as number));
        b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, pointerType: 'touch', bubbles: true }));
    }, [act, ms] as const);
    await tap('smSwing');
    await expect.poll(() => gphase(a)).toBe('rally');
    expect((await lastHit(a)).kind).toBe('serve');
    await a.waitForTimeout(600);
    await feed(a);
    const n0 = (await lastHit(a)).n;
    await tap('smSwing');
    await expect.poll(() => lastHit(a).then((x) => x.n)).toBe(n0 + 1);
    await a.waitForTimeout(700);
    await feed(a);
    await tap('smSet');
    await expect.poll(() => lastHit(a).then((x) => x.kind)).toBe('set');
    await a.evaluate(() => { const g = (window as any).__smash.game; g.me.powerCD = 0; g.me.meter = 100; g.me.dashCD = 0; g.phase = 'rally'; for (const e of g.ents) if (!e.mine) e.frozenT = 0; });
    await tap('smDash');
    await expect.poll(() => a.evaluate(() => (window as any).__smash.game.me.dashCD)).toBeGreaterThan(1);
    await tap('smPower');
    await expect.poll(() => a.evaluate(() => (window as any).__smash.game.me.powerCD)).toBeGreaterThan(10);
    await tap('smUlt');
    await expect.poll(() => a.evaluate(() => (window as any).__smash.game.me.meter)).toBe(0);
    await a.waitForTimeout(300);
    await shot(a, 'phone');
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    expect(errorsOf(a)).toEqual([]);
});

test('town: the court at the west end of Main Street opens the Wobbly Smash lobby', async ({ browser }) => {
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.town.teleport(-226, 0.5, -38, 0));
    await a.waitForTimeout(400);
    await expect(a.locator('.wt-prompt .obj')).toHaveText('Wobbly Smash');
    await a.keyboard.press('KeyE');
    await expect.poll(() => a.evaluate(() => (window as any).__game.getState().lobby)).toBe('smash');
    await a.evaluate(() => { const w = (window as any).__wt; w.town.teleport(-226, 0.5, -10, 0); w.town.rig.yaw = 0; w.town.rig.pitch = 0.35; w.town.rig.distT = 40; w.town.rig.snap?.(); (window as any).__game.setState({ lobby: null }); });
    await a.waitForTimeout(800);
    await shot(a, 'town-court');
    expect(errorsOf(a)).toEqual([]);
});

async function onlinePair(browser: Browser, cfg: Record<string, unknown>, clockShiftA = 0) {
    // clockShiftA: A's page clock runs this far ahead of B's (see harness/clock.ts)
    const a = await open(browser, { clockShift: clockShiftA }), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string), idB = await b.evaluate(() => (window as any).__wt.net.id as string);
    await a.evaluate(() => (window as any).__wt.net.rooms.join('smash', 'new', { power: 'freeze', ult: 'tremor' }));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'smash');
    const room = await a.evaluate(() => (window as any).__wt.net.rooms.current.id as string);
    await a.evaluate((c) => (window as any).__wt.net.rooms.setCfg(c), cfg as any);
    await b.evaluate((room) => (window as any).__wt.net.rooms.join('smash', room, { power: 'overdrive', ult: 'swerve' }), room);
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.members.length === 2);
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await b.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await a.evaluate(() => (window as any).__wt.games.startOnline());
    await expect.poll(() => phase(a), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => phase(b), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => b.evaluate(() => !!(window as any).__smash), { timeout: 10_000 }).toBe(true);
    return { a, b, idA, idB, room };
}
const entOf = (p: Page, id: string) => p.evaluate((id) => { const e = (window as any).__smash.game.ents.find((x: any) => x.id === id); return { x: e.body.x, z: e.body.z, local: e.local, human: e.human, left: e.left, i: e.i }; }, id);

test('online: two players see each other move, a hit flies the same on both screens, the score agrees, the match ends for both', async ({ browser }) => {
    test.setTimeout(180_000);
    const { a, b, idA, idB } = await onlinePair(browser, { size: 1, target: 7, diff: 'easy' });
    // the same roster on both screens, with their own picks, on opposite sides
    const rA = await a.evaluate(() => (window as any).__smash.game.ents.map((e: any) => [e.id, e.team, e.power, e.ult]));
    expect(await b.evaluate(() => (window as any).__smash.game.ents.map((e: any) => [e.id, e.team, e.power, e.ult]))).toEqual(rA);
    expect(rA.find((r: any) => r[0] === idB)[2]).toBe('overdrive');
    expect(new Set(rA.map((r: any) => r[1])).size).toBe(2);
    // the countdown is on the server's clock: both serve within a moment of each other
    await toServe(a);
    await expect.poll(() => gphase(b), { timeout: 2000 }).toBe('serve');
    // A walks sideways; B sees A move
    // no click to focus: a click is a swing, and whoever holds the shuttle would serve it before the test does
    await a.bringToFront();
    const seen0 = await entOf(b, idA);
    expect(seen0.local).toBe(false);
    await a.keyboard.down('KeyD'); await a.waitForTimeout(700); await a.keyboard.up('KeyD');
    await a.waitForTimeout(400);
    const seen1 = await entOf(b, idA), real = await entOf(a, idA);
    expect(Math.abs(seen1.x - seen0.x)).toBeGreaterThan(3);
    expect(Math.abs(seen1.x - real.x)).toBeLessThan(2);
    // and A sees B move
    await b.bringToFront();
    const o0 = await entOf(a, idB);
    await b.keyboard.down('KeyA'); await b.waitForTimeout(700); await b.keyboard.up('KeyA');
    await b.waitForTimeout(400);
    expect(Math.abs((await entOf(a, idB)).x - o0.x)).toBeGreaterThan(3);
    await shot(b, 'online-b');
    // whoever serves hits it: the shuttle takes the same flight on both screens
    expect(await gphase(a), 'nobody has served yet').toBe('serve');
    const serverIsA = await a.evaluate(() => { const g = (window as any).__smash.game; return g.sh.held === g.me; });
    const [srv, other] = serverIsA ? [a, b] : [b, a];
    // press: charge, release: hit. Hold the key until the game has seen it (on a busy machine a 60 ms tap can fall
    // between two of its steps: the release then comes before the press was ever seen, and nothing is served)
    await srv.keyboard.down('KeyF');
    await expect.poll(() => srv.evaluate(() => (window as any).__smash.game.me.charging), { timeout: 3000 }).toBe(true);
    await srv.keyboard.up('KeyF');
    await expect.poll(() => gphase(srv), { timeout: 3000 }).toBe('rally');
    await expect.poll(() => gphase(other), { timeout: 5000 }).toBe('rally');
    const fl = (p: Page) => p.evaluate(() => { const g = (window as any).__smash.game; return { n: g.sh.n, lx: g.pred.land.x, lz: g.pred.land.z, kind: g.lastKind }; });
    const f1 = await fl(srv), f2 = await fl(other);
    expect(f2.n).toBe(f1.n); expect(f2.kind).toBe('serve');
    expect(Math.hypot(f1.lx - f2.lx, f1.lz - f2.lz)).toBeLessThan(0.3);
    // the shuttle is in the same place on both screens at the same moment. The two pages can't be read at once (on a
    // busy machine their answers come 100 ms or more apart, a few metres of flight), so read the hitter's screen just
    // before and just after the other's and compare at the other's moment, on the shared server clock
    const at = (p: Page) => p.evaluate(() => { const s = (window as any).__smash.game.sh; return { x: s.px, y: s.py, z: s.pz, n: s.n, t: (window as any).__wt.net.serverNow() as number }; });
    let off = Infinity;
    for (let k = 0; k < 5 && off === Infinity; k++) {
        const s1 = await at(srv), o = await at(other), s2 = await at(srv);
        if (s1.n !== f1.n || s2.n !== f1.n || o.n !== f1.n || s2.t <= s1.t) continue;   // hit again or down: not this flight
        const q = (o.t - s1.t) / (s2.t - s1.t);
        off = Math.hypot(s1.x + (s2.x - s1.x) * q - o.x, s1.y + (s2.y - s1.y) * q - o.y, s1.z + (s2.z - s1.z) * q - o.z);
    }
    expect(off).toBeLessThan(1.5);
    await shot(other, 'online-flight');
    // nobody returns it: the sim scores it and both screens agree
    await expect.poll(async () => { const s = await score(a); return s[0] + s[1]; }, { timeout: 15_000 }).toBe(1);
    await expect.poll(() => score(b), { timeout: 3000 }).toEqual(await score(a));
    // both let a bot play for them now; near the end, the sim's score carries the match to its end
    await a.evaluate(() => { (window as any).__smash.game.auto = true; });
    await b.evaluate(() => { (window as any).__smash.game.auto = true; });
    const sim = await a.evaluate(() => (window as any).__wt.net.rooms.current.sim as string);
    const simPage = sim === idA ? a : b;
    await simPage.evaluate(() => { (window as any).__smash.game.score = [10, 10]; });
    await expect(a.locator('.smash-res')).toBeVisible({ timeout: 90_000 });
    await expect(b.locator('.smash-res')).toBeVisible({ timeout: 10_000 });
    expect(await a.locator('.smash-res-sc').textContent()).toBe(await b.locator('.smash-res-sc').textContent());
    await expect(a.locator('.smash-back')).toContainText('Back to the lobby in');
    await shot(a, 'online-results');
    // the sim closes the match after the results have been up a while: both back in town, the room in its lobby
    await expect.poll(() => phase(a), { timeout: 30_000 }).toBe('town');
    await expect.poll(() => phase(b), { timeout: 5000 }).toBe('town');
    expect(await a.evaluate(() => (window as any).__wt.net.rooms.current?.state)).toBe('lobby');
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
});

test('online: the sim leaves mid-match, the other player runs the bots and play carries on; a watcher sees it all', async ({ browser }) => {
    test.setTimeout(300_000);
    // A (the host, so the sim on a tie) opened the game ten minutes before B: after the handover the bots' states
    // come on a clock ten minutes behind the one they came on before
    const { a, b, idA, idB, room } = await onlinePair(browser, { size: 2, target: 21, diff: 'easy' }, TEN_MINUTES);
    expect(await a.evaluate(() => (window as any).__smash.game.ents.length)).toBe(4);
    await toServe(a);
    // a third browser starts watching
    const c = await open(browser);
    await c.evaluate((room) => (window as any).__wt.net.rooms.watch('smash', room), room);
    await expect.poll(() => phase(c), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => c.evaluate(() => !!(window as any).__smash), { timeout: 10_000 }).toBe(true);
    expect(await c.evaluate(() => (window as any).__smash.ctx.watching)).toBe(true);
    expect(await c.evaluate(() => (window as any).__smash.game.me)).toBeNull();
    let sent = 0;
    await c.exposeFunction('__countSend', () => { sent++; });
    await c.evaluate(() => { const m = (window as any).__wt.net.rooms.mesh; const s = m.send.bind(m); m.send = (...x: unknown[]) => { (window as any).__countSend(); return s(...x); }; });
    // everyone plays (a bot for each person too)
    await a.evaluate(() => { (window as any).__smash.game.auto = true; });
    await b.evaluate(() => { (window as any).__smash.game.auto = true; });
    await expect(c.locator('.smash-msg')).toContainText('WATCHING');
    await expect.poll(async () => { const s = await score(c); return s[0] + s[1]; }, { timeout: 60_000 }).toBeGreaterThanOrEqual(1);
    await c.keyboard.press('ArrowRight');
    await c.waitForTimeout(600);
    await shot(c, 'watch');
    // who's the sim? they walk away
    const sim = await a.evaluate(() => (window as any).__wt.net.rooms.current.sim as string);
    expect(sim, 'the sim (who leaves) is A, the browser with the shifted clock').toBe(idA);
    const [leaver, stayer, stayerId] = sim === idA ? [a, b, idB] : [b, a, idA];
    const leaverId = sim;
    const before = await score(stayer);
    await leaver.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(leaver)).toBe('town');
    await expect.poll(() => stayer.evaluate(() => (window as any).__wt.net.rooms.current?.sim), { timeout: 10_000 }).toBe(stayerId);
    // the bots (and the leaver's player, a bot now) are the stayer's to run
    await expect.poll(() => stayer.evaluate(() => (window as any).__smash.game.ents.filter((e: any) => !e.mine).every((e: any) => e.local && !e.human)), { timeout: 5000 }).toBe(true);
    await expect.poll(() => entOf(stayer, leaverId).then((e) => e.left)).toBe(true);
    await expect.poll(() => entOf(c, leaverId).then((e) => e.left), { timeout: 5000 }).toBe(true);
    // play carries on: another point, on the stayer's screen and the watcher's (the old bots lob sky-high, so a rally can take half a minute)
    await expect.poll(async () => { const s = await score(stayer); return s[0] + s[1]; }, { timeout: 90_000 }).toBeGreaterThanOrEqual(before[0] + before[1] + 1);
    await expect.poll(() => score(c), { timeout: 5000 }).toEqual(await score(stayer));
    // the players move on the watcher's screen (the stayer's frames carry the bots now); between points they stand still, so give it a few looks
    const w0 = await c.evaluate(() => (window as any).__smash.game.ents.map((e: any) => [e.body.x, e.body.z]));
    await expect.poll(async () => {
        const w1 = await c.evaluate(() => (window as any).__smash.game.ents.map((e: any) => [e.body.x, e.body.z]));
        return w0.filter((p: number[], i: number) => Math.hypot(p[0] - w1[i][0], p[1] - w1[i][1]) > 0.5).length;
    }, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
    await shot(c, 'watch-after-sim-left');
    // the end: the watcher sees the results too
    await stayer.evaluate(() => { (window as any).__smash.game.score = [24, 24]; });
    await expect(c.locator('.smash-res')).toBeVisible({ timeout: 90_000 });
    await expect(c.locator('.smash-res h2')).toContainText('WINS');
    await shot(c, 'watch-results');
    await expect.poll(() => phase(stayer), { timeout: 30_000 }).toBe('town');
    await expect.poll(() => phase(c), { timeout: 10_000 }).toBe('town');
    expect(sent).toBe(0);
    for (const p of [a, b, c]) expect(errorsOf(p)).toEqual([]);
});
