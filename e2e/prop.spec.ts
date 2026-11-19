// Prop Hunt end to end: the stall in town opens the lobby; solo as a hider (turning into every kind of prop, with E
// and the touch button) and as a seeker (finding a hider with the blaster, the penalty for hitting a real prop);
// the phases moving on and a short match finishing and going back to town; low quality; a phone; two browsers
// online (a seeker and a hider who see each other, a hit landing on the other screen, the same results on both);
// the sim leaving mid-match while the bots and the clock carry on; a third browser watching.
// Driven through window.__wt (and the match's own window.__prop), with real keys, clicks and taps where it matters.
// PROP_SHOTS=<folder> saves screenshots along the way.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { newPage, TEN_MINUTES, type PageOpts } from './harness/clock';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SHOTS = process.env.PROP_SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
async function shot(p: Page, name: string): Promise<void> { if (SHOTS) await p.screenshot({ path: join(SHOTS, name + '.png') }); }

async function open(browser: Browser, ctxOpts: PageOpts = {}, query = '?autoplay'): Promise<Page> {
    const page = await newPage(browser, ctxOpts);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as unknown as { errors: string[] }).errors = errors;
    // Vite's hot-reload socket goes nowhere: other people editing files mustn't reload a page in the middle of a match
    await page.routeWebSocket((url) => url.pathname === '/' && url.searchParams.has('token'), () => { /* never connected to the dev server */ });
    // games still being written elsewhere can't break the app for this test: a def.ts that doesn't compile yet is left out
    await page.route(/\/src\/client\/games\/[a-z]+\/def\.ts/, async (r) => {
        const res = await r.fetch();
        if (res.status() >= 400) await r.fulfill({ contentType: 'text/javascript', body: 'export const def = undefined;' }); else await r.fulfill({ response: res });
    });
    await page.goto('/' + query);
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 30_000 });
    await page.evaluate(async () => { (window as any).__game = (await import('/src/client/state/game.ts' as string)).gameStore; });
    return page;
}
const errorsOf = (p: Page) => (p as unknown as { errors: string[] }).errors;
const phase = (p: Page) => p.evaluate(() => (window as any).__game.getState().phase as string);
const round = (p: Page) => p.evaluate(() => { const m = (window as any).__prop; return m ? { ph: m.rules.phase as string, n: m.rules.round as number, t: m.rules.t as number } : null; });
const roundPhase = (p: Page) => round(p).then((r) => r?.ph);
const meOf = (p: Page) => p.evaluate(() => { const e = (window as any).__prop.me; return e && { i: e.i, role: e.role as string, prop: e.prop as number, hp: e.hp as number, score: e.score as number, finds: e.finds as number, x: e.ch.body.x, z: e.ch.body.z, locked: e.locked }; });
const entOf = (p: Page, id: string) => p.evaluate((id) => { const e = (window as any).__prop.ents.find((x: any) => x.id === id); return { i: e.i, role: e.role as string, prop: e.prop as number, hp: e.hp as number, x: e.ch.body.x, z: e.ch.body.z, local: e.local as boolean, gone: e.gone as boolean, caught: e.caught as boolean }; }, id);
const botPositions = (p: Page) => p.evaluate(() => (window as any).__prop.ents.filter((e: any) => !e.human).map((e: any) => [e.ch.body.x, e.ch.body.z, e.gone ? 1 : 0]) as number[][]);
const moved = (a: number[][], b: number[][]) => a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]));

/**
 * Within `timeout`, some window of `ms` in which at least `n` of the fighters picked by `which` move more than `d`.
 * Bots play at random (they stand still while dead, blocking or waiting), so one fixed window proves little either way;
 * a frozen bot fails every window.
 */
async function keepsMoving(p: Page, which: (i: number) => boolean, d: number, n = 1, ms = 1500, timeout = 15_000): Promise<void> {
    await expect.poll(async () => { const p0 = await botPositions(p); await p.waitForTimeout(ms); const p1 = await botPositions(p); return moved(p0, p1).filter((x, i) => which(i) && x > d).length; }, { timeout, intervals: [0] }).toBeGreaterThanOrEqual(n);
}
const press = async (p: Page, key: string) => { await p.keyboard.down(key); await p.waitForTimeout(70); await p.keyboard.up(key); await p.waitForTimeout(50); };

async function solo(p: Page, cfg: Record<string, unknown>): Promise<void> {
    await p.evaluate((c) => (window as any).__wt.games.playSolo('prop', c), cfg as any);
    await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => roundPhase(p), { timeout: 15_000 }).toBe('hide');
}
/** start the round again with these seats seeking (the sim's own call, so it goes through the rules as a real round would) */
const seekers = (p: Page, list: 'me' | 'notme') => p.evaluate((list) => {
    const m = (window as any).__prop, me = m.me.i;
    const s = list === 'me' ? [me] : [m.ents.find((e: any) => !e.mine).i];
    m.rules.startRound(1, new Set(s));
}, list);
/** the bots stop thinking (they stay put as targets) */
const still = (p: Page) => p.evaluate(() => { for (const e of (window as any).__prop.ents) if (!e.mine && e.local) { e.brain = null; e.ch.body.vx = e.ch.body.vz = 0; } });
const skip = (p: Page) => p.evaluate(() => { (window as any).__prop.rules.t = 0.05; });
/** turn my camera toward a point (first person for seekers) */
const lookAt = (p: Page, x: number, y: number, z: number) => p.evaluate(([x, y, z]) => {
    const m = (window as any).__prop, c = m.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z, d = Math.hypot(dx, dy, dz);
    m.cam.yaw = Math.atan2(-dx, -dz); m.cam.pitch = -Math.asin(dy / d);
}, [x, y, z] as const);
async function lockMouse(p: Page): Promise<boolean> {
    if (await p.locator('.prop-click').count()) await p.locator('.prop-click').click({ timeout: 2000 }).catch(() => { /* not shown */ });
    await p.waitForTimeout(250);
    return p.evaluate(() => (window as any).__wt.engine.input.locked as boolean);
}

test.describe.configure({ mode: 'serial' });

test('town: the Prop Hunt stall opens the Prop Hunt lobby', async ({ browser }) => {
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.town.teleport(-170, 0.5, -36, 0));
    await a.waitForTimeout(500);
    await expect(a.locator('.wt-prompt .obj')).toHaveText('Prop Hunt');
    await a.keyboard.press('KeyE');
    await expect.poll(() => a.evaluate(() => (window as any).__game.getState().lobby)).toBe('prop');
    await a.evaluate(() => { const w = (window as any).__wt; w.town.teleport(-170, 0.5, -14, 0); w.town.rig.yaw = 0; w.town.rig.pitch = 0.15; w.town.rig.distT = 22; w.town.rig.snap?.(); (window as any).__game.setState({ lobby: null }); });
    await a.waitForTimeout(800);
    await shot(a, 'town-stall');
    expect(errorsOf(a)).toEqual([]);
});

test('solo hider: every kind of prop, E and the mouse, rotation lock, taunt, the phases move on', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser);
    await solo(a, { rounds: 2, n: 6, hide: 30, hunt: 60, auto: 30 });
    await seekers(a, 'notme');
    expect((await meOf(a)).role).toBe('hider');
    await expect(a.locator('.prop-badge.hider')).toBeVisible();
    await expect(a.locator('.prop-time')).toContainText('HIDING');
    expect(await a.evaluate(() => (window as any).__prop.map.props.length)).toBeGreaterThan(300);
    await shot(a, 'hider-start');
    // real input: aim at a crate near the start and press E
    const target = await a.evaluate(() => {
        const m = (window as any).__prop, b = m.me.ch.body;
        let best = -1, bd = 1e9;
        m.map.props.forEach((p: any, i: number) => { const d = Math.hypot(p.x - b.x, p.z - b.z); if (d > 6 && d < 16 && p.y < 1 && d < bd) { bd = d; best = i; } });
        const p = m.map.props[best], T = m.types[p.t];
        return { i: best, x: p.x, y: p.y + T.h / 2, z: p.z, t: p.t };
    });
    await lockMouse(a);
    let aimed = false;
    for (let k = 0; k < 8 && !aimed; k++) {
        await lookAt(a, target.x, target.y, target.z);
        await a.waitForTimeout(120);
        aimed = await a.evaluate(() => (window as any).__prop.aim >= 0);
    }
    expect(aimed).toBe(true);
    await expect(a.locator('.prop-aim')).toContainText('Become');
    await press(a, 'KeyE');
    await expect.poll(async () => (await meOf(a)).prop).toBeGreaterThanOrEqual(0);
    await expect(a.locator('.prop-as')).not.toContainText('not a prop');
    await a.waitForTimeout(400);
    await shot(a, 'hider-became');
    // R unlocks the rotation, R locks it again
    expect((await meOf(a)).locked).toBe(true);
    await press(a, 'KeyR'); expect((await meOf(a)).locked).toBe(false);
    await press(a, 'KeyR'); expect((await meOf(a)).locked).toBe(true);
    // every kind of prop
    const n = await a.evaluate(() => (window as any).__prop.types.length);
    expect(n).toBe(19);
    for (let t = 0; t < n; t++) {
        const ok = await a.evaluate((t) => { const m = (window as any).__prop; m.me.changeCd = 0; m.me.ch.body.set(-10, 0, 20); return m.become(m.me, t, 0.4); }, t);
        expect(ok, 'prop ' + t).toBe(true);
        expect((await meOf(a)).prop).toBe(t);
        expect(await a.evaluate(() => !!(window as any).__prop.me.mesh?.parent)).toBe(true);
    }
    // walking as a prop: W moves me (the prop moves with me)
    const m0 = await meOf(a);
    await a.keyboard.down('KeyW'); await a.waitForTimeout(700); await a.keyboard.up('KeyW');
    const m1 = await meOf(a);
    expect(Math.hypot(m1.x - m0.x, m1.z - m0.z)).toBeGreaterThan(2);
    // the hunt: a taunt scores, health drops on hits
    await skip(a);
    await expect.poll(() => roundPhase(a)).toBe('hunt');
    await expect(a.locator('.prop-time')).toContainText('HUNT');
    const s0 = (await meOf(a)).score;
    await a.evaluate(() => { (window as any).__prop.me.tauntCd = 0; });
    await press(a, 'KeyT');
    await expect.poll(async () => (await meOf(a)).score).toBe(s0 + 3);
    await shot(a, 'hider-hunt');
    // Tab shows the board
    await a.keyboard.down('Tab'); await a.waitForTimeout(250);
    await expect(a.locator('.prop-board .prop-brow')).toHaveCount(7);
    await shot(a, 'hider-board');
    await a.keyboard.up('Tab');
    // V watches the others (I stay where I am)
    await press(a, 'KeyV');
    await expect(a.locator('.prop-hint')).toContainText('Watching');
    await press(a, 'KeyV');
    // time runs out: the hiders win the round; the next round starts with new seekers
    await skip(a);
    await expect.poll(() => roundPhase(a)).toBe('post');
    await expect(a.locator('.prop-time')).toContainText('ROUND OVER');
    await shot(a, 'round-over');
    expect((await meOf(a)).score).toBeGreaterThanOrEqual(s0 + 3 + 30);
    await skip(a);
    await expect.poll(() => round(a).then((r) => r && r.n + r.ph)).toBe('2hide');
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    expect(errorsOf(a)).toEqual([]);
});

test('solo seeker: blind while they hide, finds a hider with the blaster, a real prop costs health; the match ends and goes back to town', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser);
    await solo(a, { rounds: 1, n: 4, hide: 30, hunt: 120 });
    await seekers(a, 'me');
    expect((await meOf(a)).role).toBe('seeker');
    await expect(a.locator('.prop-blind')).toBeVisible();
    await a.waitForTimeout(2500);   // the bots run off and turn into props
    await shot(a, 'seeker-blind');
    // frozen while blind
    const b0 = await meOf(a);
    await lockMouse(a);
    await a.keyboard.down('KeyW'); await a.waitForTimeout(400); await a.keyboard.up('KeyW');
    expect(Math.hypot((await meOf(a)).x - b0.x, (await meOf(a)).z - b0.z)).toBeLessThan(0.1);
    await skip(a);
    await expect.poll(() => roundPhase(a)).toBe('hunt');
    await expect(a.locator('.prop-blind')).toHaveCount(0);
    await still(a);
    // I'm out in the hall now, with one hider (a crate) in front of me and nothing else in the way
    const setup = await a.evaluate(() => {
        const m = (window as any).__prop, me = m.me, b = me.ch.body;
        b.set(20, 0, 0); b.vx = b.vz = 0; me.ch.snap?.();
        const h = m.ents.filter((e: any) => e.role === 'hider');
        h.forEach((e: any, k: number) => { e.ch.body.set(-60 + k * 6, 0, -60); });
        const t = h[0]; t.changeCd = 0; t.ch.body.set(20, 0, -14); m.become(t, m.types.findIndex((x: any) => x.id === 'crate'), 0); t.ch.body.set(20, 0, -14);
        return { i: t.i, x: 20, y: m.types[t.prop].h / 2, z: -14, hp: t.hp };
    });
    expect(await lockMouse(a)).toBe(true);
    await a.waitForTimeout(300);
    await lookAt(a, setup.x, setup.y, setup.z);
    await shot(a, 'seeker-aim');
    // hold the mouse: hits land, the aim locks on, the hider is found
    await a.mouse.down();
    await expect.poll(() => a.evaluate((i) => (window as any).__prop.ents[i].role, setup.i), { timeout: 15_000 }).not.toBe('hider');
    await a.mouse.up();
    const me1 = await meOf(a);
    expect(me1.finds).toBe(1);
    expect(me1.score).toBeGreaterThanOrEqual(20);
    expect(await a.evaluate((i) => (window as any).__prop.ents[i].caught, setup.i)).toBe(true);
    await expect(a.locator('.prop-feed')).toContainText('found');
    await shot(a, 'seeker-found');
    // a real prop: costs 6 health
    const prop = await a.evaluate(() => {
        const m = (window as any).__prop, b = m.me.ch.body;
        let best = -1, bd = 1e9;
        m.map.props.forEach((p: any, i: number) => { const d = Math.hypot(p.x - b.x, p.z - b.z); if (d > 5 && d < 25 && d < bd) { bd = d; best = i; } });
        const p = m.map.props[best]; return { x: p.x, y: p.y + m.types[p.t].h / 2, z: p.z };
    });
    await a.evaluate(() => { const m = (window as any).__prop; m.me.hp = 100; m.me.fireCd = 0; });
    let hp = 100;
    for (let k = 0; k < 6 && hp === 100; k++) {
        await lookAt(a, prop.x, prop.y, prop.z);
        await a.mouse.down(); await a.waitForTimeout(60); await a.mouse.up();
        await a.waitForTimeout(250);
        hp = (await meOf(a)).hp;
    }
    expect(hp).toBe(94);
    await shot(a, 'seeker-miss');
    // too many: dizzy for a while
    await a.evaluate(() => { const m = (window as any).__prop; m.me.hp = 6; m.me.fireCd = 0; });
    await lookAt(a, prop.x, prop.y, prop.z);
    await a.mouse.down(); await a.waitForTimeout(60); await a.mouse.up();
    await expect.poll(() => a.evaluate(() => (window as any).__prop.me.stunT)).toBeGreaterThan(0);
    await expect(a.locator('.prop-as.warn')).toContainText('dizzy');
    await shot(a, 'seeker-dizzy');
    // find the rest the quick way: the round, then the game, is over
    await a.evaluate(() => { const m = (window as any).__prop; for (const e of m.ents) if (e.role === 'hider') m.rules.found(e, m.me); });
    await expect.poll(() => roundPhase(a)).toBe('post');
    await skip(a);
    await expect.poll(() => roundPhase(a)).toBe('over');
    await expect(a.locator('.prop-res')).toBeVisible();
    await expect(a.locator('.prop-res .prop-row:not(.h)')).toHaveCount(4);
    await expect(a.locator('.prop-res h2')).toContainText('YOU WIN');
    await shot(a, 'results');
    // Rematch (Enter) starts again, Back to Town leaves
    await a.keyboard.press('Enter');
    await expect.poll(() => roundPhase(a)).toBe('hide');
    await expect(a.locator('.prop-res')).toHaveCount(0);
    await a.evaluate(() => { const m = (window as any).__prop; m.rules.endGame(); });
    await a.locator('.prop-res button', { hasText: 'Back to Town' }).click();
    await expect.poll(() => phase(a)).toBe('town');
    await expect(a.locator('.prop-hud')).toHaveCount(0);
    expect(errorsOf(a)).toEqual([]);
});

test('low quality: the depot still builds and plays', async ({ browser }) => {
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('low'));
    await solo(a, { rounds: 1, n: 6 });
    expect(await a.evaluate(() => (window as any).__wt.engine.quality)).toBe('low');
    await a.waitForTimeout(2000);
    await shot(a, 'low');
    await skip(a);
    await expect.poll(() => roundPhase(a)).toBe('hunt');
    await a.waitForTimeout(1500);
    await shot(a, 'low-hunt');
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('auto'));
    expect(errorsOf(a)).toEqual([]);
});

test('phone: the touch buttons become a prop, taunt, and fire', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, '?autoplay&touch');
    await solo(a, { rounds: 1, n: 4, hide: 30, hunt: 60 });
    await seekers(a, 'notme');
    for (const act of ['pBecome', 'pTaunt', 'pPeek', 'pBoard', 'jump']) await expect(a.locator(`.wt-btn[data-action="${act}"]`)).toBeVisible();
    await expect(a.locator(`.wt-btn[data-action="pFire"]`)).toBeHidden();
    const tap = (act: string, ms = 90) => a.evaluate(([act, ms]) => new Promise<void>((res) => {
        const b = document.querySelector(`.wt-btn[data-action="${act}"]`)!;
        b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 8, pointerType: 'touch', bubbles: true }));
        setTimeout(() => { b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8, pointerType: 'touch', bubbles: true })); res(); }, ms as number);
    }), [act, ms] as const);
    // aim at a prop and tap 🎭
    const target = await a.evaluate(() => {
        const m = (window as any).__prop, b = m.me.ch.body;
        let best = -1, bd = 1e9;
        m.map.props.forEach((p: any, i: number) => { const d = Math.hypot(p.x - b.x, p.z - b.z); if (d > 6 && d < 16 && p.y < 1 && d < bd) { bd = d; best = i; } });
        const p = m.map.props[best]; return { x: p.x, y: p.y + m.types[p.t].h / 2, z: p.z };
    });
    for (let k = 0; k < 8 && !(await a.evaluate(() => (window as any).__prop.aim >= 0)); k++) { await lookAt(a, target.x, target.y, target.z); await a.waitForTimeout(120); }
    await tap('pBecome');
    await expect.poll(async () => (await meOf(a)).prop).toBeGreaterThanOrEqual(0);
    await expect(a.locator(`.wt-btn[data-action="pLock"]`)).toBeVisible();
    // the stick moves me
    const s0 = await meOf(a);
    await a.evaluate(() => {
        const z = document.querySelector('.wt-stickzone')!;
        const ev = (t: string, y: number) => z.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'touch', clientX: 150, clientY: y, bubbles: true }));
        ev('pointerdown', 300); ev('pointermove', 240);
    });
    await a.waitForTimeout(700);
    await a.evaluate(() => { const z = document.querySelector('.wt-stickzone')!; z.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'touch', bubbles: true })); });
    const s1 = await meOf(a);
    expect(Math.hypot(s1.x - s0.x, s1.z - s0.z)).toBeGreaterThan(2);
    await shot(a, 'phone-hider');
    await skip(a);
    await expect.poll(() => roundPhase(a)).toBe('hunt');
    const sc = (await meOf(a)).score;
    await tap('pTaunt');
    await expect.poll(async () => (await meOf(a)).score).toBe(sc + 3);
    // now as a seeker: the 🎯 button fires
    await a.evaluate(() => { const m = (window as any).__prop; m.rules.startRound(1, new Set([m.me.i])); });
    await expect(a.locator(`.wt-btn[data-action="pFire"]`)).toBeHidden();
    await skip(a);
    await expect.poll(() => roundPhase(a)).toBe('hunt');
    await expect(a.locator(`.wt-btn[data-action="pFire"]`)).toBeVisible();
    await expect(a.locator(`.wt-btn[data-action="pBecome"]`)).toBeHidden();
    await a.evaluate(() => { const m = (window as any).__prop; m.cam.pitch = 0.6; });
    // hold 🎯: the blaster fires (its cooldown starts) while the finger is down
    const cd = await a.evaluate(() => new Promise<number>((res) => {
        const b = document.querySelector('.wt-btn[data-action="pFire"]')!;
        b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch', bubbles: true }));
        setTimeout(() => { const v = (window as any).__prop.me.fireCd; b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, pointerType: 'touch', bubbles: true })); res(v); }, 150);
    }));
    expect(cd).toBeGreaterThan(0);
    await shot(a, 'phone-seeker');
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    await expect(a.locator('.wt-btn[data-action="pFire"]')).toHaveCount(0);
    expect(errorsOf(a)).toEqual([]);
});

async function onlinePair(browser: Browser, cfg: Record<string, unknown>, clockShiftA = 0) {
    // clockShiftA: A's page clock runs this far ahead of B's (see harness/clock.ts)
    const a = await open(browser, { clockShift: clockShiftA }), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string), idB = await b.evaluate(() => (window as any).__wt.net.id as string);
    await a.evaluate(() => (window as any).__wt.net.rooms.join('prop', 'new', {}));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'prop');
    const room = await a.evaluate(() => (window as any).__wt.net.rooms.current.id as string);
    await a.evaluate((c) => (window as any).__wt.net.rooms.setCfg(c), cfg as any);
    await b.evaluate((room) => (window as any).__wt.net.rooms.join('prop', room, {}), room);
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.members.length === 2);
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await b.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await a.evaluate(() => (window as any).__wt.games.startOnline());
    await expect.poll(() => phase(a), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => phase(b), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => roundPhase(a), { timeout: 15_000 }).toBe('hide');
    await expect.poll(() => roundPhase(b), { timeout: 15_000 }).toBe('hide');
    return { a, b, idA, idB, room };
}
/** the sim (which is it?) restarts round 1 with this seat seeking */
async function simSeeks(a: Page, b: Page, idA: string, idB: string, seeker: string): Promise<Page> {
    const simId = await a.evaluate(() => (window as any).__wt.net.rooms.current.sim as string);
    const sim = simId === idA ? a : b;
    await sim.evaluate((id) => { const m = (window as any).__prop; m.rules.startRound(1, new Set([m.ents.find((e: any) => e.id === id).i])); }, seeker);
    void idB;
    return sim;
}

test('online: a seeker and a hider see each other, a hit lands, the results agree and the match ends for both', async ({ browser }) => {
    test.setTimeout(150_000);
    const { a, b, idA, idB } = await onlinePair(browser, { rounds: 1, n: 2, hide: 30, hunt: 120 });
    // the same players on both screens
    const rA = await a.evaluate(() => (window as any).__prop.ents.map((e: any) => e.id));
    expect(await b.evaluate(() => (window as any).__prop.ents.map((e: any) => e.id))).toEqual(rA);
    expect([...rA].sort()).toEqual([idA, idB].sort());
    // A seeks, B hides
    const sim = await simSeeks(a, b, idA, idB, idA);
    await expect.poll(() => meOf(a).then((m) => m.role)).toBe('seeker');
    await expect.poll(() => meOf(b).then((m) => m.role)).toBe('hider');
    await expect(a.locator('.prop-blind')).toBeVisible();
    // B turns into a crate and walks; A sees the crate move there
    await b.evaluate(() => { const m = (window as any).__prop; m.me.ch.body.set(0, 0, 0); m.become(m.me, m.types.findIndex((x: any) => x.id === 'crate'), 0); });
    await lockMouse(b);
    const seen0 = await entOf(a, idB);
    await b.keyboard.down('KeyW'); await b.waitForTimeout(900); await b.keyboard.up('KeyW');
    await b.waitForTimeout(500);
    const seen1 = await entOf(a, idB), real = await entOf(b, idB);
    expect(seen1.prop).toBe(real.prop);
    expect(seen1.prop).toBeGreaterThanOrEqual(0);
    expect(Math.hypot(seen1.x - seen0.x, seen1.z - seen0.z)).toBeGreaterThan(3);
    expect(Math.hypot(seen1.x - real.x, seen1.z - real.z)).toBeLessThan(3);
    expect(seen1.local).toBe(false);
    // the hunt: A walks out and B sees A move
    await (sim === a ? skip(a) : skip(b));
    await expect.poll(() => roundPhase(a)).toBe('hunt');
    await expect.poll(() => roundPhase(b)).toBe('hunt');
    expect(await lockMouse(a)).toBe(true);
    const o0 = await entOf(b, idA);
    await a.keyboard.down('KeyD'); await a.waitForTimeout(800); await a.keyboard.up('KeyD');
    await a.waitForTimeout(500);
    const o1 = await entOf(b, idA);
    expect(Math.hypot(o1.x - o0.x, o1.z - o0.z)).toBeGreaterThan(3);
    // B stands still somewhere open; A stands in front and shoots: B's health drops on both screens
    await b.evaluate(() => { const m = (window as any).__prop; m.me.ch.body.set(20, 0, -14); m.me.ch.body.vx = m.me.ch.body.vz = 0; });
    await b.waitForTimeout(600);
    await a.evaluate(() => { const m = (window as any).__prop; m.me.ch.body.set(20, 0, 0); m.me.ch.body.vx = m.me.ch.body.vz = 0; });
    await a.waitForTimeout(300);
    const t = await entOf(a, idB);
    const crateH = await a.evaluate(() => { const m = (window as any).__prop; return m.types[m.types.findIndex((x: any) => x.id === 'crate')].h; });
    await lookAt(a, t.x, crateH / 2, t.z);
    await a.mouse.down(); await a.waitForTimeout(450); await a.mouse.up();
    await expect.poll(() => entOf(b, idB).then((e) => e.hp), { timeout: 5000 }).toBeLessThan(await b.evaluate(() => (window as any).__prop.rules.maxHp((window as any).__prop.me)));
    await expect.poll(() => entOf(a, idB).then((e) => e.hp), { timeout: 5000 }).toBeLessThan(await a.evaluate((id) => { const m = (window as any).__prop; return m.rules.maxHp(m.ents.find((e: any) => e.id === id)); }, idB));
    await shot(a, 'online-seeker');
    await shot(b, 'online-hider');
    // keep shooting: B is found, on both screens; the round (and the match) is over
    await a.mouse.down();
    await expect.poll(() => entOf(b, idB).then((e) => e.role), { timeout: 15_000 }).not.toBe('hider');
    await a.mouse.up();
    await expect.poll(() => roundPhase(a)).toBe('post');
    await expect.poll(() => roundPhase(b)).toBe('post');
    await (sim === a ? skip(a) : skip(b));
    await expect(a.locator('.prop-res')).toBeVisible({ timeout: 10_000 });
    await expect(b.locator('.prop-res')).toBeVisible({ timeout: 10_000 });
    const rows = (p: Page) => p.locator('.prop-res .prop-row:not(.h)').allInnerTexts();
    expect(await rows(a)).toEqual(await rows(b));
    await expect(a.locator('.prop-res h2')).toContainText('YOU WIN');
    await expect(b.locator('.prop-res h2')).toContainText('WINS');
    await shot(a, 'online-results');
    // the sim closes the match after the results have been up a while: both back in town, the room in its lobby
    await expect.poll(() => phase(a), { timeout: 35_000 }).toBe('town');
    await expect.poll(() => phase(b), { timeout: 5000 }).toBe('town');
    expect(await a.evaluate(() => (window as any).__wt.net.rooms.current?.state)).toBe('lobby');
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
});

test('online: a watcher sees it all; the sim leaves, the bots and the clock carry on under the other player', async ({ browser }) => {
    test.setTimeout(150_000);
    // A (the host, so the sim on a tie) opened the game ten minutes before B: after the handover the bots' states
    // come on a clock ten minutes behind the one they came on before
    const { a, b, idA, idB, room } = await onlinePair(browser, { rounds: 1, n: 6, hide: 20, hunt: 120, diff: 'hard' }, TEN_MINUTES);
    // a third browser starts watching
    const c = await open(browser);
    await c.evaluate((room) => (window as any).__wt.net.rooms.watch('prop', room), room);
    await expect.poll(() => phase(c), { timeout: 20_000 }).toBe('playing');
    expect(await c.evaluate(() => (window as any).__prop.ctx.watching)).toBe(true);
    expect(await c.evaluate(() => (window as any).__prop.me)).toBeNull();
    await expect.poll(() => c.evaluate(() => (window as any).__prop.rules.round), { timeout: 5000 }).toBe(1);
    let sent = 0;
    await c.exposeFunction('__countSend', () => { sent++; });
    await c.evaluate(() => { const m = (window as any).__wt.net.rooms.mesh; const s = m.send.bind(m); m.send = (...x: unknown[]) => { (window as any).__countSend(); return s(...x); }; });
    // the bots (run by the sim) move on the watcher's screen
    await keepsMoving(c, () => true, 1);
    await expect(c.locator('.prop-badge.spec')).toContainText('WATCHING');
    await c.keyboard.press('ArrowRight');
    await c.waitForTimeout(900);
    await shot(c, 'watch-follow');
    await c.keyboard.press('KeyF');
    await c.waitForTimeout(600);
    await shot(c, 'watch-free');
    // the hunt starts on all three
    const simId = await a.evaluate(() => (window as any).__wt.net.rooms.current.sim as string);
    expect(simId, 'the sim (who leaves) is A, the browser with the shifted clock').toBe(idA);
    const [leaver, stayer, stayerId] = simId === idA ? [a, b, idB] : [b, a, idA];
    await skip(leaver);
    for (const p of [a, b, c]) await expect.poll(() => roundPhase(p)).toBe('hunt');
    // the sim walks away
    await leaver.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(leaver)).toBe('town');
    await expect.poll(() => stayer.evaluate(() => (window as any).__wt.net.rooms.current?.sim), { timeout: 10_000 }).toBe(stayerId);
    await expect.poll(() => stayer.evaluate(() => (window as any).__prop.ents.filter((e: any) => !e.human).every((e: any) => e.local)), { timeout: 5000 }).toBe(true);
    // the leaver is gone on both screens
    await expect.poll(() => entOf(stayer, simId).then((e) => e.gone)).toBe(true);
    await expect.poll(() => entOf(c, simId).then((e) => e.gone)).toBe(true);
    // the clock carries on (the new sim's sync reaches the watcher), the bots move on both screens
    const t0 = (await round(c))!.t;
    await keepsMoving(stayer, () => true, 0.5);
    await expect.poll(async () => (await round(c))!.t, { timeout: 10_000 }).toBeLessThan(t0 - 1.5);
    await keepsMoving(c, () => true, 0.5);
    await shot(c, 'watch-after-sim-left');
    // time runs out under the new sim: results on the watcher too
    await stayer.evaluate(() => { (window as any).__prop.rules.t = 0.05; });
    await expect.poll(() => roundPhase(stayer)).toBe('post');
    await stayer.evaluate(() => { (window as any).__prop.rules.t = 0.05; });
    await expect(c.locator('.prop-res')).toBeVisible({ timeout: 10_000 });
    await expect(c.locator('.prop-res button.solid')).toContainText('Back to town');
    await shot(c, 'watch-results');
    await expect.poll(() => phase(stayer), { timeout: 35_000 }).toBe('town');
    await expect.poll(() => phase(c), { timeout: 10_000 }).toBe('town');
    expect(sent).toBe(0);
    void idB;
    for (const p of [a, b, c]) expect(errorsOf(p)).toEqual([]);
});
