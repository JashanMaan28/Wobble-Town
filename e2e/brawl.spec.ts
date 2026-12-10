// Wobble Brawl end to end: solo on every stage with every champion, keyboard and touch fighting, bots fighting,
// a short match ending and going back to town, a team mode, two browsers fighting online, the sim leaving
// mid-match (the bots carry on), a third browser watching, and the dome in town opening the lobby.
// Driven through window.__wt (and the match's own window.__brawl), not through menus.
// BRAWL_SHOTS=<folder> saves screenshots along the way.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { newPage, TEN_MINUTES, type PageOpts } from './harness/clock';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Wobble Brawl is shelved (src/shared/games.ts): it isn't in the menus, the town or the server, so its tests are off until it comes back.
test.skip(true, 'Wobble Brawl is shelved');

const SHOTS = process.env.BRAWL_SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
async function shot(p: Page, name: string): Promise<void> { if (SHOTS) await p.screenshot({ path: join(SHOTS, name + '.png') }); }

async function open(browser: Browser, ctxOpts: PageOpts = {}): Promise<Page> {
    const page = await newPage(browser, ctxOpts);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as unknown as { errors: string[] }).errors = errors;
    // Vite's hot-reload socket goes nowhere: other people editing files mustn't reload a page in the middle of a fight
    await page.routeWebSocket((url) => url.pathname === '/' && url.searchParams.has('token'), () => { /* never connected to the dev server */ });
    await page.goto('/?autoplay');
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 30_000 });
    await page.evaluate(async () => { (window as any).__game = (await import('/src/client/state/game.ts' as string)).gameStore; });
    return page;
}
const errorsOf = (p: Page) => (p as unknown as { errors: string[] }).errors;
const phase = (p: Page) => p.evaluate(() => (window as any).__game.getState().phase as string);
const inTown = (p: Page) => p.evaluate(() => { const w = (window as any).__wt; return w.engine.scene === w.town; });
const fightPhase = (p: Page) => p.evaluate(() => (window as any).__brawl?.sim.phase as string | undefined);
/** every fighter's [x, y, z] */
const positions = (p: Page) => p.evaluate(() => (window as any).__brawl.sim.fighters.map((f: any) => [f.pos.x, f.pos.y, f.pos.z]) as number[][]);
const moved = (a: number[][], b: number[][]) => a.map((p, i) => Math.hypot(p[0] - b[i][0], p[2] - b[i][2]));

/**
 * Within `timeout`, some window of `ms` in which at least `n` of the fighters picked by `which` move more than `d`.
 * Bots play at random (they stand still while dead, blocking or waiting), so one fixed window proves little either way;
 * a frozen bot fails every window.
 */
async function keepsMoving(p: Page, which: (i: number) => boolean, d: number, n = 1, ms = 1500, timeout = 15_000): Promise<void> {
    await expect.poll(async () => { const p0 = await positions(p); await p.waitForTimeout(ms); const p1 = await positions(p); return moved(p0, p1).filter((x, i) => which(i) && x > d).length; }, { timeout, intervals: [0] }).toBeGreaterThanOrEqual(n);
}
const me = (p: Page) => p.evaluate(() => { const f = (window as any).__brawl.sim.me; return { x: f.pos.x, y: f.pos.y, z: f.pos.z, pct: f.pct, champ: f.C.name, cds: [...f.cds], ult: f.ult, dash: f.dashT, act: f.act ? f.act.anim : null, m1: f.m1CD, combo: f.combo, stocks: f.stocks, dead: f.dead }; });
const fighterOf = (p: Page, id: string) => p.evaluate((id) => { const f = (window as any).__brawl.sim.fighters.find((x: any) => x.id === id); return { x: f.pos.x, y: f.pos.y, z: f.pos.z, pct: f.pct, local: f.local, dead: f.dead, out: f.out, stocks: f.stocks }; }, id);

async function solo(p: Page, cfg: Record<string, unknown>, pick: Record<string, unknown> = {}): Promise<void> {
    await p.evaluate(([c, k]) => (window as any).__wt.games.playSolo('brawl', c, k), [cfg, pick] as const);
    await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => fightPhase(p), { timeout: 15_000 }).toBe('fight');
}
/** keep my fighter safe in the middle of the stage (bots would otherwise knock it about while a test checks it) */
const calm = (p: Page) => p.evaluate(() => { const B = (window as any).__brawl.sim; for (const f of B.fighters) if (!f.me) { f.pos.set(f.pos.x * 0 + 200, -200, 0); f.dead = true; f.respawnT = 999; } const m = B.me; m.pos.set(0, B.platTop(m.pos.clone().setY(30)) ?? 0, 0); m.vel.set(0, 0, 0); m.stun = 0; m.act = null; m.inv = 0; m.dead = false; m.out = false; m.respawnT = 0; m.stocks = Math.max(1, m.stocks); m.freezeT = 0; m.slowT = 0; m.block = false; m.dashT = 0; m.tumble = 0; m.ground = true; B.hitstop = 0; });
const press = async (p: Page, key: string) => { await p.keyboard.down(key); await p.waitForTimeout(60); await p.keyboard.up(key); await p.waitForTimeout(40); };

test.describe.configure({ mode: 'serial' });

test('town: the Brawl Dome opens the Brawl lobby', async ({ browser }) => {
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.town.teleport(178, 0.5, 72, 0));
    await a.waitForTimeout(400);
    await expect(a.locator('.wt-prompt .obj')).toHaveText('Wobble Brawl');
    await shot(a, 'town-dome-prompt');
    await a.keyboard.press('KeyE');
    await expect.poll(() => a.evaluate(() => (window as any).__game.getState().lobby)).toBe('brawl');
    await a.evaluate(() => { const w = (window as any).__wt; w.town.teleport(186, 0.5, 92, 0); w.town.rig.yaw = -2.4; w.town.rig.pitch = 0.2; w.town.rig.distT = 30; w.town.rig.snap?.(); (window as any).__game.setState({ lobby: null }); });
    await a.waitForTimeout(600);
    await shot(a, 'town-dome');
    expect(errorsOf(a)).toEqual([]);
});

test('solo: every stage and every champion — powers, ultimate, the HUD, leave goes back to town', async ({ browser }) => {
    test.setTimeout(240_000);
    const a = await open(browser);
    const plan: [string, string, string][] = [['temple', 'small', 'blaze'], ['temple', 'big', 'frost'], ['twin', 'small', 'volt'], ['twin', 'big', 'gale'], ['roof', 'small', 'shade'], ['roof', 'big', 'titan']];
    for (const [stage, size, champ] of plan) {
        await solo(a, { mode: 'solo', count: 4, stage, size }, { champ });
        expect(await inTown(a)).toBe(false);
        expect(await a.evaluate(() => (window as any).__brawl.sim.fighters.length)).toBe(4);
        expect((await me(a)).champ.toLowerCase()).toBe(champ);
        await expect(a.locator('.brawl-hud .brawl-card')).toHaveCount(4);
        await expect(a.locator('.brawl-ab')).toHaveCount(5);
        await shot(a, `solo-${stage}-${size}-${champ}`);
        await a.locator('canvas.wt-view').click({ position: { x: 640, y: 360 } });
        // the bots stand still as targets (so their hits don't stun me while the powers are tried)
        await a.evaluate(() => { const B = (window as any).__brawl.sim; B.fighters.forEach((f: any, i: number) => { if (!f.me) { f.local = false; f.vel.set(0, 0, 0); const m = B.me; f.pos.set(m.pos.x + Math.sin(m.yaw) * (8 + i * 4), m.pos.y, m.pos.z + Math.cos(m.yaw) * (8 + i * 4)); } }); });
        // every power goes on cooldown when used; the ultimate empties the meter
        for (let i = 0; i < 4; i++) {
            await a.evaluate(() => { const m = (window as any).__brawl.sim.me; m.act = null; m.stun = 0; m.freezeT = 0; m.dead = false; if (m.pos.y < -20) m.pos.set(0, 5, 0); });
            await press(a, 'Digit' + (i + 1));
            await expect.poll(async () => (await me(a)).cds[i], { timeout: 3000, message: `${champ} power ${i + 1}` }).toBeGreaterThan(0);
            await a.waitForTimeout(i === 1 ? 350 : 900);
            if (i === 1) await shot(a, `power-${champ}`);
        }
        await a.evaluate(() => { const m = (window as any).__brawl.sim.me; m.ult = 100; m.act = null; m.stun = 0; m.freezeT = 0; });
        await expect(a.locator('.brawl-ab.ult.ready')).toHaveCount(1);
        await press(a, 'KeyG');
        await expect.poll(async () => (await me(a)).ult, { timeout: 3000, message: `${champ} ultimate` }).toBeLessThan(100);
        await a.waitForTimeout(700);
        await shot(a, `ult-${champ}`);
        await a.evaluate(() => (window as any).__wt.games.leave());
        await expect.poll(() => phase(a)).toBe('town');
        expect(await inTown(a)).toBe(true);
        await expect(a.locator('.brawl-hud')).toHaveCount(0);
    }
    expect(errorsOf(a)).toEqual([]);
});

test('solo: keyboard moves, jumps, dashes and punches; the bots fight; a short match ends; rematch; back to town', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser);
    await solo(a, { mode: 'solo', count: 3, stage: 'temple', diff: 'hard' }, { champ: 'volt' });
    // the bots fight each other (and me) by themselves
    await keepsMoving(a, (i) => i > 0, 3, 1, 4000, 20_000);
    await expect.poll(() => a.evaluate(() => (window as any).__brawl.sim.fighters.filter((f: any) => !f.me).reduce((s: number, f: any) => s + f.dealt, 0)), { timeout: 20_000 }).toBeGreaterThan(5);
    await shot(a, 'bots-fighting');
    // now just me, in the middle
    await calm(a);
    await a.locator('canvas.wt-view').click({ position: { x: 640, y: 360 } });
    const s0 = await me(a);
    await a.keyboard.down('KeyW'); await a.waitForTimeout(700); await a.keyboard.up('KeyW');
    const s1 = await me(a);
    expect(Math.hypot(s1.x - s0.x, s1.z - s0.z)).toBeGreaterThan(5);
    await a.keyboard.down('KeyD'); await a.waitForTimeout(400); await a.keyboard.up('KeyD');
    const s2 = await me(a);
    expect(Math.hypot(s2.x - s1.x, s2.z - s1.z)).toBeGreaterThan(2);
    await calm(a);
    const y0 = (await me(a)).y;
    await a.keyboard.down('Space'); await a.waitForTimeout(250);
    expect((await me(a)).y).toBeGreaterThan(y0 + 2);
    await a.keyboard.up('Space');
    await a.waitForTimeout(900);
    await press(a, 'KeyQ');
    await expect.poll(async () => (await me(a)).dash, { timeout: 1000 }).toBeGreaterThan(0);
    await a.waitForTimeout(600);
    await calm(a);
    await press(a, 'KeyJ');
    await expect.poll(async () => { const m = await me(a); return m.act !== null || m.combo > 0 || m.m1 > 0; }, { timeout: 1000 }).toBe(true);
    // a punch lands on a bot right in front of me
    await a.evaluate(() => { const M = (window as any).__brawl, B = M.sim, m = B.me, f = B.fighters[1], y = M.cam.yaw + Math.PI; f.local = false; f.dead = false; f.respawnT = 0; f.inv = 0; f.block = false; f.pos.set(m.pos.x + Math.sin(y) * 2.6, m.pos.y, m.pos.z + Math.cos(y) * 2.6); f.prev.copy(f.pos); f.vel.set(0, 0, 0); });
    const before = await a.evaluate(() => (window as any).__brawl.sim.fighters[1].pct);
    await a.mouse.down(); await a.waitForTimeout(500); await a.mouse.up();
    await expect.poll(() => a.evaluate(() => (window as any).__brawl.sim.fighters[1].pct), { timeout: 2000 }).toBeGreaterThan(before);
    await shot(a, 'punch');
    // end it: both bots lose their last life
    await a.evaluate(() => { const B = (window as any).__brawl.sim; for (const f of B.fighters) if (!f.me) { f.local = true; f.dead = false; f.stocks = 1; f.pos.set(0, -90, 0); } });
    await expect.poll(() => fightPhase(a), { timeout: 3000 }).toBe('over');
    await a.waitForTimeout(400);
    await shot(a, 'game');
    await expect(a.locator('.brawl-res')).toBeVisible({ timeout: 8000 });
    await expect(a.locator('.brawl-res h2')).toContainText('VICTORY');
    await expect(a.locator('.brawl-res .brawl-row:not(.h)')).toHaveCount(3);
    await expect(a.locator('.brawl-res .brawl-row.me')).toHaveCount(1);
    await shot(a, 'results');
    // Rematch: a fresh match, same settings
    await a.locator('.brawl-res button', { hasText: 'Rematch' }).click();
    await expect(a.locator('.brawl-res')).toHaveCount(0);
    expect(await fightPhase(a)).toBe('countdown');
    await a.waitForTimeout(1000);
    await shot(a, 'countdown');
    await expect.poll(() => fightPhase(a), { timeout: 8000 }).toBe('fight');
    // this time I lose
    await a.evaluate(() => { const m = (window as any).__brawl.sim.me; m.stocks = 1; m.inv = 0; m.pos.set(0, -90, 0); });
    await expect(a.locator('.brawl-res')).toBeVisible({ timeout: 60_000 }).catch(async () => {
        // the bots take a while to finish each other: end it for them
        await a.evaluate(() => { const B = (window as any).__brawl.sim; for (const f of B.fighters.slice(2)) { f.stocks = 1; f.dead = false; f.pos.set(0, -90, 0); } });
        await expect(a.locator('.brawl-res')).toBeVisible({ timeout: 8000 });
    });
    await a.locator('.brawl-res button', { hasText: 'Back to Town' }).click();
    await expect.poll(() => phase(a)).toBe('town');
    expect(await inTown(a)).toBe(true);
    expect(errorsOf(a)).toEqual([]);
});

test('team mode: 2v2 and 3v3 split the teams, the HUD shows both sides, teammates are blue', async ({ browser }) => {
    const a = await open(browser);
    for (const mode of ['2v2', '3v3']) {
        await solo(a, { mode, stage: 'twin' }, { champ: 'titan' });
        const r = await a.evaluate(() => (window as any).__brawl.sim.fighters.map((f: any) => ({ team: f.team, ally: f.ally, me: f.me, color: f.color })));
        const n = mode === '2v2' ? 4 : 6;
        expect(r.length).toBe(n);
        const mine = r.find((x: any) => x.me).team;
        expect(r.filter((x: any) => x.team === mine).length).toBe(n / 2);
        for (const x of r) if (!x.me) expect(x.ally).toBe(x.team === mine);
        for (const x of r) expect(x.color).toBe(x.team === mine ? '#3b8cff' : '#ff4b4b');
        await expect(a.locator('.brawl-side.ally .brawl-card')).toHaveCount(n / 2);
        await expect(a.locator('.brawl-side.enemy .brawl-card')).toHaveCount(n / 2);
        await expect(a.locator('.brawl-vs')).toHaveText('VS');
        await a.waitForTimeout(1500);
        await shot(a, `team-${mode}`);
        // my team wins when the other side is out
        await a.evaluate(() => { const B = (window as any).__brawl.sim; for (const f of B.fighters) if (f.team !== B.me.team) { f.stocks = 1; f.dead = false; f.inv = 0; f.pos.set(0, -90, 0); } });
        await expect(a.locator('.brawl-res h2')).toContainText('VICTORY', { timeout: 8000 });
        await expect(a.locator('.brawl-res p')).toHaveText('Your team wins!');
        await a.locator('.brawl-res button', { hasText: 'Back to Town' }).click();
        await expect.poll(() => phase(a)).toBe('town');
    }
    expect(errorsOf(a)).toEqual([]);
});

test('low quality: the stages still build and fight', async ({ browser }) => {
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('low'));
    for (const stage of ['temple', 'roof']) {
        await solo(a, { stage, count: 4 });
        await a.waitForTimeout(1500);
        await shot(a, `low-${stage}`);
        expect(await a.evaluate(() => (window as any).__wt.engine.quality)).toBe('low');
        await a.evaluate(() => (window as any).__wt.games.leave());
        await expect.poll(() => phase(a)).toBe('town');
    }
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('auto'));
    expect(errorsOf(a)).toEqual([]);
});

test('phone: touch buttons punch, block, dash and use powers; the stick moves', async ({ browser }) => {
    const a = await open(browser, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await solo(a, { count: 2, stage: 'temple' }, { champ: 'blaze' });
    await a.touchscreen.tap(420, 120);
    for (const act of ['bPunch', 'bBlock', 'bDash', 'bAb0', 'bAb1', 'bAb2', 'bAb3', 'bUlt', 'jump']) await expect(a.locator(`.wt-btn[data-action="${act}"]`)).toBeVisible();
    await expect(a.locator('.brawl-hint')).toHaveCount(0);
    await calm(a);
    const s0 = await me(a);
    await a.evaluate(() => {
        const z = document.querySelector('.wt-stickzone')!;
        const ev = (t: string, y: number) => z.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'touch', clientX: 150, clientY: y, bubbles: true }));
        ev('pointerdown', 300); ev('pointermove', 240);
    });
    await a.waitForTimeout(700);
    await a.evaluate(() => { const z = document.querySelector('.wt-stickzone')!; z.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'touch', bubbles: true })); });
    const s1 = await me(a);
    expect(Math.hypot(s1.x - s0.x, s1.z - s0.z)).toBeGreaterThan(4);
    const tap = (act: string, ms = 80) => a.evaluate(([act, ms]) => new Promise<void>((res) => {
        const b = document.querySelector(`.wt-btn[data-action="${act}"]`)!;
        b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 8, pointerType: 'touch', bubbles: true }));
        setTimeout(() => { b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8, pointerType: 'touch', bubbles: true })); res(); }, ms as number);
    }), [act, ms] as const);
    await calm(a);
    await tap('bPunch');
    await expect.poll(async () => { const m = await me(a); return m.act !== null || m.combo > 0 || m.m1 > 0; }, { timeout: 1000 }).toBe(true);
    await a.waitForTimeout(500);
    await tap('bAb0');
    await expect.poll(async () => (await me(a)).cds[0], { timeout: 2000 }).toBeGreaterThan(0);
    await a.waitForTimeout(300);
    await shot(a, 'phone');
    await a.waitForTimeout(700);
    await calm(a);
    await tap('bDash');
    await expect.poll(async () => (await me(a)).dash, { timeout: 1000 }).toBeGreaterThan(0);
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    await expect(a.locator('.wt-btn[data-action="bPunch"]')).toHaveCount(0);
    expect(errorsOf(a)).toEqual([]);
});

async function onlinePair(browser: Browser, cfg: Record<string, unknown>, clockShiftA = 0) {
    // clockShiftA: A's page clock runs this far ahead of B's (see harness/clock.ts)
    const a = await open(browser, { clockShift: clockShiftA }), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string), idB = await b.evaluate(() => (window as any).__wt.net.id as string);
    await a.evaluate(() => (window as any).__wt.net.rooms.join('brawl', 'new', { champ: 'blaze' }));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'brawl');
    const room = await a.evaluate(() => (window as any).__wt.net.rooms.current.id as string);
    await a.evaluate((c) => (window as any).__wt.net.rooms.setCfg(c), cfg as any);
    await b.evaluate((room) => (window as any).__wt.net.rooms.join('brawl', room, { champ: 'titan' }), room);
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.members.length === 2);
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await b.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await a.evaluate(() => (window as any).__wt.games.startOnline());
    await expect.poll(() => phase(a), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => phase(b), { timeout: 20_000 }).toBe('playing');
    return { a, b, idA, idB, room };
}

test('online: two browsers fight — each sees the other move, a hit lands, the match ends for both', async ({ browser }) => {
    test.setTimeout(150_000);
    const { a, b, idA, idB } = await onlinePair(browser, { mode: 'solo', count: 2, stage: 'temple' });
    // the same fighters on both screens, with their own champions
    const rA = await a.evaluate(() => (window as any).__brawl.sim.fighters.map((f: any) => f.id + ':' + f.C.name));
    expect(await b.evaluate(() => (window as any).__brawl.sim.fighters.map((f: any) => f.id + ':' + f.C.name))).toEqual(rA);
    expect(rA).toEqual([`${idA}:Blaze`, `${idB}:Titan`]);
    await expect.poll(() => fightPhase(a), { timeout: 15_000 }).toBe('fight');
    await expect.poll(() => fightPhase(b), { timeout: 3000 }).toBe('fight');
    // A walks with the keyboard; B sees A move, near where A really is
    await a.locator('canvas.wt-view').click({ position: { x: 640, y: 360 } });
    const seen0 = await fighterOf(b, idA);
    await a.keyboard.down('KeyW'); await a.waitForTimeout(900); await a.keyboard.up('KeyW');
    await a.waitForTimeout(400);
    const seen1 = await fighterOf(b, idA), real = await fighterOf(a, idA);
    expect(Math.hypot(seen1.x - seen0.x, seen1.z - seen0.z)).toBeGreaterThan(5);
    expect(Math.hypot(seen1.x - real.x, seen1.z - real.z)).toBeLessThan(3);
    expect(seen1.local).toBe(false);
    // B walks too; A sees it
    await b.locator('canvas.wt-view').click({ position: { x: 640, y: 360 } });
    const o0 = await fighterOf(a, idB);
    await b.keyboard.down('KeyS'); await b.waitForTimeout(700); await b.keyboard.up('KeyS');
    await b.waitForTimeout(400);
    const o1 = await fighterOf(a, idB);
    expect(Math.hypot(o1.x - o0.x, o1.z - o0.z)).toBeGreaterThan(4);
    // A goes up to B and punches: the hit is sent to B's game, which applies it to B's fighter
    const bReal = await fighterOf(b, idB);
    await a.evaluate((t) => { const m = (window as any).__brawl.sim.me; m.pos.set(t.x - 2.6, t.y, t.z); m.vel.set(0, 0, 0); m.yaw = Math.PI / 2; (window as any).__brawl.cam ??= null; }, bReal);
    await a.evaluate(() => { const M = (window as any).__brawl; M.lock = M.sim.fighters[1]; });
    for (let i = 0; i < 6 && (await fighterOf(b, idB)).pct === 0; i++) {
        const t = await fighterOf(b, idB);
        await a.evaluate((t) => { const m = (window as any).__brawl.sim.me; m.pos.set(t.x - 2.6, t.y, t.z); m.vel.set(0, 0, 0); m.yaw = Math.PI / 2; }, t);
        await press(a, 'KeyJ');
        await a.waitForTimeout(300);
    }
    await expect.poll(() => fighterOf(b, idB).then((f) => f.pct), { timeout: 3000 }).toBeGreaterThan(0);
    await expect.poll(() => fighterOf(a, idB).then((f) => f.pct), { timeout: 3000 }).toBeGreaterThan(0);   // and A sees B's damage come back
    await shot(a, 'online-a');
    await shot(b, 'online-b');
    // B falls off with the last life: B's game tells everyone, the sim ends the match
    await b.evaluate(() => { const m = (window as any).__brawl.sim.me; m.stocks = 1; m.inv = 0; m.pos.set(0, -90, 0); });
    await expect.poll(() => fightPhase(a), { timeout: 5000 }).toBe('over');
    await expect.poll(() => fightPhase(b), { timeout: 5000 }).toBe('over');
    await expect(a.locator('.brawl-res h2')).toContainText('VICTORY', { timeout: 8000 });
    await expect(b.locator('.brawl-res h2')).toContainText('DEFEAT', { timeout: 8000 });
    await shot(a, 'online-results');
    // the sim closes the match after the results have been up a while: both back in town, the room in its lobby
    await expect.poll(() => phase(a), { timeout: 35_000 }).toBe('town');
    await expect.poll(() => phase(b), { timeout: 5000 }).toBe('town');
    expect(await a.evaluate(() => (window as any).__wt.net.rooms.current?.state)).toBe('lobby');
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
});

test('online: a watcher sees it all; the sim leaves, the bots carry on under the other player', async ({ browser }) => {
    test.setTimeout(150_000);
    // A (the host, so the sim on a tie) opened the game ten minutes before B: after the handover the bots' states
    // come on a clock ten minutes behind the one they came on before
    const { a, b, idA, idB, room } = await onlinePair(browser, { mode: '2v2', stage: 'roof', diff: 'hard' }, TEN_MINUTES);
    await expect.poll(() => fightPhase(a), { timeout: 15_000 }).toBe('fight');
    // a third browser starts watching
    const c = await open(browser);
    await c.evaluate((room) => (window as any).__wt.net.rooms.watch('brawl', room), room);
    await expect.poll(() => phase(c), { timeout: 20_000 }).toBe('playing');
    expect(await c.evaluate(() => (window as any).__brawl.ctx.watching)).toBe(true);
    expect(await c.evaluate(() => (window as any).__brawl.sim.me)).toBeNull();
    await expect.poll(() => fightPhase(c), { timeout: 5000 }).toBe('fight');
    let sent = 0;
    await c.exposeFunction('__countSend', () => { sent++; });
    await c.evaluate(() => { const m = (window as any).__wt.net.rooms.mesh; const s = m.send.bind(m); m.send = (...x: unknown[]) => { (window as any).__countSend(); return s(...x); }; });
    // the bots (run by the sim) move on the watcher's screen
    const bots = await c.evaluate(() => (window as any).__brawl.sim.fighters.map((f: any) => !f.human)) as boolean[];
    await keepsMoving(c, (i) => bots[i]!, 1);
    await expect(c.locator('.brawl-watch')).toContainText('WATCHING');
    await expect(c.locator('.brawl-card')).toHaveCount(4);
    await c.keyboard.press('ArrowRight'); await c.keyboard.press('KeyV');
    await c.waitForTimeout(900);
    await shot(c, 'watch-over');
    await c.keyboard.press('KeyV');
    await c.waitForTimeout(900);
    await shot(c, 'watch-follow');
    // the watcher's view of a player matches the player's own
    const realB = await fighterOf(b, idB), seenB = await fighterOf(c, idB);
    expect(Math.hypot(realB.x - seenB.x, realB.z - seenB.z)).toBeLessThan(6);
    // the sim walks away
    const sim = await a.evaluate(() => (window as any).__wt.net.rooms.current.sim as string);
    expect(sim, 'the sim (who leaves) is A, the browser with the shifted clock').toBe(idA);
    const [leaver, stayer, stayerId] = sim === idA ? [a, b, idB] : [b, a, idA];
    await leaver.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(leaver)).toBe('town');
    await expect.poll(() => stayer.evaluate(() => (window as any).__wt.net.rooms.current?.sim), { timeout: 10_000 }).toBe(stayerId);
    await expect.poll(() => stayer.evaluate(() => (window as any).__brawl.sim.fighters.filter((f: any) => !f.human).every((f: any) => f.local)), { timeout: 5000 }).toBe(true);
    // the leaver is out on both screens
    await expect.poll(() => fighterOf(stayer, sim).then((f) => f.out)).toBe(true);
    await expect.poll(() => fighterOf(c, sim).then((f) => f.out)).toBe(true);
    // the bots carry on under the new sim: they move on its screen and on the watcher's
    await keepsMoving(stayer, (i) => bots[i]!, 1);
    await keepsMoving(c, (i) => bots[i]!, 1);
    await shot(c, 'watch-after-sim-left');
    // the stayer's team wins: the other side's fighters (bots, run by the stayer now) fall
    await stayer.evaluate(() => { const B = (window as any).__brawl.sim; for (const f of B.fighters) if (f.team !== B.me.team && !f.out) { f.stocks = 1; f.dead = false; f.inv = 0; f.pos.set(0, -90, 0); } });
    await expect(c.locator('.brawl-res')).toBeVisible({ timeout: 10_000 });
    await expect(c.locator('.brawl-res h2')).toContainText('WINS');
    await shot(c, 'watch-results');
    await expect.poll(() => phase(stayer), { timeout: 35_000 }).toBe('town');
    await expect.poll(() => phase(c), { timeout: 10_000 }).toBe('town');
    expect(sent).toBe(0);
    for (const p of [a, b, c]) expect(errorsOf(p)).toEqual([]);
});



