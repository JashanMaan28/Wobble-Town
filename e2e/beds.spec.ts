// Wobble Beds end to end: the bed in town opens the lobby; a match starts in every team size; solo with real
// keys and mouse (collecting at the generator, the shop, placing and breaking with the mouse, bridging out over
// the void, hitting a bot, breaking a bed, an elimination, the end and back to town); the bots playing by
// themselves; two browsers online on different teams (moving, blocks, the same cell at once, a hit, a bed, the
// end); a watcher who gets the block world; the sim leaving while the generators and bots carry on; low quality;
// a phone in landscape and portrait.
// Driven through window.__wt and the match's own window.__beds. BEDS_SHOTS=<folder> saves screenshots.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { newPage, TEN_MINUTES, type PageOpts } from './harness/clock';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SHOTS = process.env.BEDS_SHOTS ?? '';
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
const gstate = (p: Page) => p.evaluate(() => (window as any).__beds?.game.state as string | undefined);
const meOf = (p: Page) => p.evaluate(() => {
    const e = (window as any).__beds.game.me;
    return e && { i: e.i, team: e.team, x: e.pos.x, y: e.pos.y, z: e.pos.z, hp: e.hp, alive: e.alive, out: e.out, wool: e.inv.wool, iron: e.res.iron, gold: e.res.gold, kills: e.kills, beds: e.beds };
});
const entOf = (p: Page, id: string) => p.evaluate((id) => {
    const e = (window as any).__beds.game.ents.find((x: any) => x.id === id);
    return { i: e.i, team: e.team, x: e.pos.x, y: e.pos.y, z: e.pos.z, hp: e.hp, alive: e.alive, out: e.out, local: e.local, gone: e.gone };
}, id);
const cell = (p: Page, i: number, j: number, k: number) => p.evaluate(([i, j, k]) => (window as any).__beds.game.grid.get(i, j, k) as number, [i, j, k] as const);
/** a fingerprint of the whole block world */
const worldHash = (p: Page) => p.evaluate(() => { const v: Uint8Array = (window as any).__beds.game.grid.v; let h = 2166136261; for (let i = 0; i < v.length; i++) if (v[i]) h = Math.imul(h ^ (i * 31 + v[i]!), 16777619); return h >>> 0; });
const press = async (p: Page, key: string) => { await p.keyboard.down(key); await p.waitForTimeout(70); await p.keyboard.up(key); await p.waitForTimeout(60); };

async function solo(p: Page, cfg: Record<string, unknown>): Promise<void> {
    await p.evaluate((c) => (window as any).__wt.games.playSolo('beds', c, { fs: false }), cfg as any);
    await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => gstate(p), { timeout: 15_000 }).toBe('play');
}
/** the bots stop thinking (they stay put as targets) */
const still = (p: Page) => p.evaluate(() => { for (const e of (window as any).__beds.game.ents) if (!e.mine && e.local) { e.bot = null; e.vel.x = e.vel.z = 0; } });
/** put me somewhere, standing */
const put = (p: Page, x: number, y: number, z: number) => p.evaluate(([x, y, z]) => { const e = (window as any).__beds.game.me; e.pos.x = x; e.pos.y = y; e.pos.z = z; e.vel.x = e.vel.y = e.vel.z = 0; }, [x, y, z] as const);
/** turn my view toward a point (in cells) */
const aim = (p: Page, x: number, y: number, z: number) => p.evaluate(([x, y, z]) => {
    const m = (window as any).__beds, e = m.game.me, ex = e.pos.x, ey = e.pos.y + 1.62, ez = e.pos.z, dx = x - ex, dy = y - ey, dz = z - ez, d = Math.hypot(dx, dy, dz);
    m.yaw = Math.atan2(dx, dz); m.pitch = Math.asin(dy / d);
}, [x, y, z] as const);
async function lockMouse(p: Page): Promise<boolean> {
    if (await p.locator('.beds-click button').count()) await p.locator('.beds-click button').click({ timeout: 2000 }).catch(() => { /* not shown */ });
    else await p.locator('canvas.wt-view').click({ position: { x: 640, y: 360 } });
    await p.waitForTimeout(300);
    return p.evaluate(() => (window as any).__wt.engine.input.locked as boolean);
}
/** the hotbar key for an item */
const slotKey = (p: Page, k: string) => p.evaluate(async (k) => { const R = await import('/src/client/games/beds/rules.ts' as string); return 'Digit' + (R.hotbar((window as any).__beds.game.me).indexOf(k) + 1); }, k);
const team = (p: Page, t: number) => p.evaluate((t) => { const T = (window as any).__beds.game.teams[t]; return { t, bed: T.bed as number[], bedAlive: T.bedAlive as boolean, elim: T.elim as boolean, center: T.center, dir: T.dir, lat: T.lat, spawn: T.spawn, gen: T.gen, edge: T.edge, bedPos: T.bedPos }; }, t);
const Y0 = 30, N = 128;
const cellOf = (c: number): [number, number, number] => [c % N, Math.floor(c / (N * N)), Math.floor(c / N) % N];

test.describe.configure({ mode: 'serial' });

test('town: the bed in town opens the Wobble Beds lobby', async ({ browser }) => {
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.town.teleport(-186, 0.5, -62, -Math.PI / 2));
    await a.waitForTimeout(500);
    await expect(a.locator('.wt-prompt .obj')).toHaveText('Wobble Beds');
    await a.keyboard.press('KeyE');
    await expect.poll(() => a.evaluate(() => (window as any).__game.getState().lobby)).toBe('beds');
    await a.evaluate(() => { const w = (window as any).__wt; w.town.teleport(-172, 0.5, -62, Math.PI / 2); w.town.rig.yaw = Math.PI / 2; w.town.rig.pitch = 0.2; w.town.rig.distT = 26; w.town.rig.snap?.(); (window as any).__game.setState({ lobby: null }); });
    await a.waitForTimeout(800);
    await shot(a, 'town-entrance');
    expect(errorsOf(a)).toEqual([]);
});

test('solo: a match starts in every mode and team size', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser);
    for (const [teams, size, map] of [[2, 1, 'meadow'], [4, 1, 'frost'], [2, 2, 'mesa'], [4, 2, 'meadow'], [2, 3, 'frost'], [4, 3, 'mesa']] as const) {
        await solo(a, { teams, size, map, diff: 'normal' });
        const s = await a.evaluate(() => { const G = (window as any).__beds.game; return { n: G.ents.length, teams: G.teams.length, theme: G.theme, bots: G.ents.filter((e: any) => !e.human).length, sizes: G.teams.map((T: any) => G.ents.filter((e: any) => e.team === T.t).length) }; });
        expect(s).toEqual({ n: teams * size, teams, theme: map, bots: teams * size - 1, sizes: Array(teams).fill(size) });
        await expect(a.locator('.beds-team')).toHaveCount(teams);
        if (teams === 4 && size === 3) await shot(a, 'islands-trios');
        await a.evaluate(() => (window as any).__wt.games.leave());
        await expect.poll(() => phase(a)).toBe('town');
    }
    expect(errorsOf(a)).toEqual([]);
});

test('solo: collect, shop, place and break with the mouse, bridge, hit a bot, break a bed, eliminate, win and go back to town', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser);
    await solo(a, { teams: 4, size: 1, map: 'meadow', diff: 'normal' });
    await still(a);
    const T = await team(a, (await meOf(a)).team);
    await a.waitForTimeout(600);
    await shot(a, 'start');
    expect(await lockMouse(a)).toBe(true);
    // the generator: stand on it and the pile comes to me
    await put(a, T.gen.x, Y0, T.gen.z);
    await expect.poll(() => meOf(a).then((m) => m.iron), { timeout: 10_000 }).toBeGreaterThan(3);
    await put(a, T.spawn.x, Y0, T.spawn.z);
    await a.evaluate(() => { const e = (window as any).__beds.game.me; e.res.iron = 40; e.res.gold = 10; });
    // B opens the shop on my island; click a card to buy wool
    await press(a, 'KeyB');
    await expect(a.locator('.beds-shop')).toBeVisible();
    const w0 = (await meOf(a)).wool;
    await a.locator('.beds-card[data-id="wool"]').click();
    await expect.poll(() => meOf(a).then((m) => m.wool)).toBe(w0 + 16);
    expect((await meOf(a)).iron).toBe(36);
    await a.locator('.wk-tab', { hasText: 'Melee' }).click();
    await a.waitForTimeout(250);
    await shot(a, 'shop');
    await a.keyboard.press('Escape');
    await expect(a.locator('.beds-shop')).toHaveCount(0);
    expect(await lockMouse(a)).toBe(true);
    // place with a right click: on the ground three cells to the side of the spawn
    await press(a, await slotKey(a, 'wool'));
    const pi = Math.floor(T.spawn.x + T.lat.x * 3), pk = Math.floor(T.spawn.z + T.lat.z * 3);
    expect(await cell(a, pi, Y0, pk)).toBe(0);
    await aim(a, pi + 0.5, Y0, pk + 0.5);
    await a.waitForTimeout(100);
    await a.mouse.down({ button: 'right' }); await a.waitForTimeout(40); await a.mouse.up({ button: 'right' });
    await expect.poll(() => cell(a, pi, Y0, pk)).not.toBe(0);
    expect(await a.evaluate(() => (window as any).__beds.game.me.inv.wool)).toBeLessThan(w0 + 16);
    // break it with a held left click
    await press(a, await slotKey(a, 'sword'));
    await aim(a, pi + 0.5, Y0 + 0.9, pk + 0.5);
    await a.waitForTimeout(100);
    await a.mouse.down(); await expect.poll(() => cell(a, pi, Y0, pk), { timeout: 5000 }).toBe(0); await a.mouse.up();
    // bridging: at the edge facing the void, sneak forward, looking down, holding right click
    await a.evaluate(() => { (window as any).__beds.game.me.inv.wool = 64; });
    await press(a, await slotKey(a, 'wool'));
    await put(a, T.edge.x, Y0, T.edge.z);
    await a.evaluate(([dx, dz]) => { const m = (window as any).__beds; m.yaw = Math.atan2(-dx, -dz); m.pitch = -0.95; }, [T.dir.x, T.dir.z] as const);
    await a.waitForTimeout(150);
    await a.keyboard.down('ShiftLeft'); await a.keyboard.down('KeyW'); await a.mouse.down({ button: 'right' });
    await a.waitForTimeout(2600);
    await shot(a, 'bridging');
    await a.mouse.up({ button: 'right' }); await a.keyboard.up('KeyW'); await a.keyboard.up('ShiftLeft');
    const out = await meOf(a);
    const past = Math.hypot(out.x - T.center.x, out.z - T.center.z) - Math.hypot(T.edge.x - T.center.x, T.edge.z - T.center.z);
    expect(past).toBeGreaterThan(2);
    expect(out.alive).toBe(true);
    expect(Math.abs(out.y - Y0)).toBeLessThan(0.05);
    const laid = await a.evaluate(([cx, cz, dx, dz]) => { const g = (window as any).__beds.game.grid; let n = 0; for (let s = 8; s < 16; s++) { const v = g.get(Math.floor(cx - dx * s), 29, Math.floor(cz - dz * s)); if (v) n++; } return n; }, [T.center.x, T.center.z, T.dir.x, T.dir.z] as const);
    expect(laid).toBeGreaterThan(2);
    // a fight: a bot in front of me, one click
    await press(a, await slotKey(a, 'sword'));
    await put(a, T.spawn.x, Y0, T.spawn.z);
    const bot = await a.evaluate(([x, z, lx, lz]) => { const G = (window as any).__beds.game, b = G.ents.find((e: any) => e.team === 1); b.pos.x = x + lx * 2; b.pos.y = 30; b.pos.z = z + lz * 2; b.vel.x = b.vel.y = b.vel.z = 0; b.spawnT = 0; b.hurtT = 0; return { id: b.id, x: b.pos.x, z: b.pos.z }; }, [T.spawn.x, T.spawn.z, T.lat.x, T.lat.z] as const);
    await aim(a, bot.x, Y0 + 1.1, bot.z);
    await a.waitForTimeout(120);
    await a.mouse.down(); await a.waitForTimeout(60); await a.mouse.up();
    await expect.poll(() => entOf(a, bot.id).then((e) => e.hp)).toBeLessThan(20);
    await a.waitForTimeout(150);
    await shot(a, 'fight');
    // a bed: next to team 1's bed, hold the mouse until it breaks
    const T1 = await team(a, 1);
    await put(a, T1.bedPos.x + T1.lat.x * 2, Y0, T1.bedPos.z + T1.lat.z * 2);
    const [bi, bj, bk] = cellOf(T1.bed[0]!);
    await aim(a, bi + 0.5, bj + 0.35, bk + 0.5);
    await a.waitForTimeout(120);
    await a.mouse.down();
    await expect.poll(() => team(a, 1).then((x) => x.bedAlive), { timeout: 6000 }).toBe(false);
    await a.mouse.up();
    await expect(a.locator('.beds-big')).toContainText('BED DESTROYED');
    expect((await meOf(a)).beds).toBe(1);
    await a.waitForTimeout(200);
    await shot(a, 'bed-broken');
    // the elimination: that team's last player falls into the void
    await a.evaluate((id) => { const b = (window as any).__beds.game.ents.find((e: any) => e.id === id); b.pos.y = 2; }, bot.id);
    await expect.poll(() => team(a, 1).then((x) => x.elim)).toBe(true);
    expect((await entOf(a, bot.id)).out).toBe(true);
    await expect(a.locator('.beds-team.is-out')).toHaveCount(1);
    await a.keyboard.down('Tab'); await a.waitForTimeout(250);
    await expect(a.locator('.beds-scores')).toBeVisible();
    await shot(a, 'hud-scores');
    await a.keyboard.up('Tab');
    await shot(a, 'hud');
    // the other two go the same way: I win, the results, back to town
    await a.evaluate(() => { const G = (window as any).__beds.game; for (const t of [2, 3]) { G.bedBroken(t, G.me.i); for (const e of G.ents) if (e.team === t) e.pos.y = 2; } });
    await expect(a.locator('.beds-results')).toBeVisible({ timeout: 8000 });
    await expect(a.locator('.beds-results h2')).toContainText('VICTORY');
    await shot(a, 'results');
    await a.locator('.beds-results .wk-btn--paper').click();
    await expect.poll(() => phase(a)).toBe('town');
    expect(errorsOf(a)).toEqual([]);
});

test('solo: the bots play by themselves (collect, buy, bridge out, fight)', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser);
    await solo(a, { teams: 2, size: 2, map: 'mesa', diff: 'hard' });
    await a.evaluate(() => { const G = (window as any).__beds.game; for (const e of G.ents) if (e.bot) e.bot.rushAt = 4; G.me.pos.y = 40; });
    const p0 = await a.evaluate(() => (window as any).__beds.game.ents.filter((e: any) => e.bot).map((e: any) => [e.pos.x, e.pos.z]) as number[][]);
    let s: { moved: number; wool: number; bought: number; away: number } = { moved: 0, wool: 0, bought: 0, away: 0 };
    for (let n = 0; n < 50; n++) {
        await a.waitForTimeout(1000);
        s = await a.evaluate((p0) => {
            const G = (window as any).__beds.game, bots = G.ents.filter((e: any) => e.bot);
            let wool = 0; const v = G.grid.v; for (let c = 0; c < v.length; c++) if (v[c] >= 20 && v[c] < 24) wool++;
            return {
                moved: bots.filter((e: any, i: number) => Math.hypot(e.pos.x - p0[i]![0]!, e.pos.z - p0[i]![1]!) > 3).length,
                wool, bought: bots.filter((e: any) => e.inv.wool > 0 || e.inv.sword > 0 || e.armor > 0).length,
                away: bots.filter((e: any) => { const T = G.teams[e.team]; return Math.hypot(e.pos.x - T.center.x, e.pos.z - T.center.z) > 12 || e.deaths > 0; }).length,
            };
        }, p0);
        if (s.moved >= 2 && s.wool > 4 && s.bought >= 1 && s.away >= 1) break;
    }
    expect(s.moved).toBeGreaterThanOrEqual(2);
    expect(s.bought).toBeGreaterThanOrEqual(1);
    expect(s.wool).toBeGreaterThan(4);
    expect(s.away).toBeGreaterThanOrEqual(1);
    await a.evaluate(() => { const m = (window as any).__beds; m.third = true; });
    await shot(a, 'bots');
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    expect(errorsOf(a)).toEqual([]);
});

async function onlinePair(browser: Browser, cfg: Record<string, unknown>, clockShiftA = 0) {
    // clockShiftA: A's page clock runs this far ahead of B's (see harness/clock.ts)
    const a = await open(browser, { clockShift: clockShiftA }), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string), idB = await b.evaluate(() => (window as any).__wt.net.id as string);
    await a.evaluate(() => (window as any).__wt.net.rooms.join('beds', 'new', { fs: false }));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'beds');
    const room = await a.evaluate(() => (window as any).__wt.net.rooms.current.id as string);
    await a.evaluate((c) => (window as any).__wt.net.rooms.setCfg(c), cfg as any);
    await b.evaluate((room) => (window as any).__wt.net.rooms.join('beds', room, { fs: false }), room);
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.members.length === 2);
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await b.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await a.evaluate(() => (window as any).__wt.games.startOnline());
    for (const p of [a, b]) await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
    for (const p of [a, b]) await expect.poll(() => gstate(p), { timeout: 15_000 }).toBe('play');
    const simId = await a.evaluate(() => (window as any).__wt.net.rooms.current.sim as string);
    return { a, b, idA, idB, room, simId, sim: simId === idA ? a : b };
}

test('online: two players on different teams see each other, share blocks (the same cell too), a hit, a bed, the end', async ({ browser }) => {
    test.setTimeout(150_000);
    const { a, b, idA, idB, sim } = await onlinePair(browser, { teams: 4, size: 1, map: 'meadow', diff: 'easy' });
    const tA = (await meOf(a)).team, tB = (await meOf(b)).team;
    expect(tA).not.toBe(tB);
    expect(await b.evaluate(() => (window as any).__beds.game.ents.map((e: any) => e.id))).toEqual(await a.evaluate(() => (window as any).__beds.game.ents.map((e: any) => e.id)));
    await still(sim);
    // B walks forward: A sees it
    expect(await lockMouse(b)).toBe(true);
    const s0 = await entOf(a, idB);
    await b.keyboard.down('KeyW'); await b.waitForTimeout(900); await b.keyboard.up('KeyW');
    await b.waitForTimeout(400);
    const s1 = await entOf(a, idB), real = await meOf(b);
    expect(s1.local).toBe(false);
    expect(Math.hypot(s1.x - s0.x, s1.z - s0.z)).toBeGreaterThan(2);
    expect(Math.hypot(s1.x - real.x, s1.z - real.z)).toBeLessThan(2);
    // both meet in the middle
    const M = 64;
    await put(a, M + 0.5, Y0, M - 2.5); await put(b, M + 0.5, Y0, M + 2.5);
    await a.evaluate(() => { (window as any).__beds.game.me.inv.wool = 10; }); await b.evaluate(() => { (window as any).__beds.game.me.inv.wool = 10; });
    // a block placed by A shows up for B
    await a.evaluate(([i, k]) => { const G = (window as any).__beds.game; G.place(G.me, i, 30, k, 'wool'); }, [M + 4, M] as const);
    await expect.poll(() => cell(b, M + 4, Y0, M)).toBe(20 + tA);
    // both in the same cell at the same moment: the sim's order decides, the same on both screens, the loser gets the block back
    await Promise.all([a, b].map((p) => p.evaluate(([i, k]) => { const G = (window as any).__beds.game; G.place(G.me, i, 30, k, 'wool'); }, [M - 4, M] as const)));
    await expect.poll(async () => [await cell(a, M - 4, Y0, M), await cell(b, M - 4, Y0, M)].join()).toMatch(/^(2[0-3]),\1$/);
    await expect.poll(() => Promise.all([a, b].map((p) => p.evaluate(() => (window as any).__beds.game.pending.size)))).toEqual([0, 0]);
    const v = await cell(a, M - 4, Y0, M);
    const wools = await Promise.all([a, b].map((p) => p.evaluate(() => (window as any).__beds.game.me.inv.wool as number)));
    // A spent its first block; of the two in the same cell, only the winner's counts and the loser gets theirs back
    expect(wools).toEqual(v === 20 + tA ? [8, 10] : [9, 9]);
    expect([20 + tA, 20 + tB]).toContain(v);
    // B breaks A's first block: gone on both
    await b.evaluate(([i, k]) => { const G = (window as any).__beds.game; G.breakBlock(G.me, i, 30, k); }, [M + 4, M] as const);
    await expect.poll(() => cell(a, M + 4, Y0, M)).toBe(0);
    // A hits B: B's own game takes the hit
    await b.evaluate(() => { const e = (window as any).__beds.game.me; e.spawnT = 0; e.hurtT = 0; });
    await put(a, M + 0.5, Y0, M + 0.7);
    await a.waitForTimeout(500);
    await a.evaluate((id) => { const G = (window as any).__beds.game, t = G.ents.find((e: any) => e.id === id); G.me.swingCD = 0; G.attack(G.me, t); }, idB);
    await expect.poll(() => meOf(b).then((m) => m.hp), { timeout: 5000 }).toBeLessThan(20);
    await expect.poll(() => entOf(a, idB).then((e) => e.hp), { timeout: 5000 }).toBeLessThan(20);
    await shot(a, 'online-a');
    await shot(b, 'online-b');
    // A breaks B's bed: both see it
    await a.evaluate((t) => { const G = (window as any).__beds.game, c = G.teams[t].bed[0]; G.breakBlock(G.me, c % 128, Math.floor(c / 16384), Math.floor(c / 128) % 128); }, tB);
    // the banner first: it is only up for 3.2 s, and on a busy machine the two polls below can take most of that
    await expect(b.locator('.beds-big')).toContainText('YOUR BED IS GONE');
    await expect.poll(() => team(b, tB).then((x) => x.bedAlive)).toBe(false);
    await expect.poll(() => team(a, tB).then((x) => x.bedAlive)).toBe(false);
    // the sim calls the end: results on both, the same rows
    await sim.evaluate((w) => (window as any).__beds.game.finish(w), tA);
    for (const p of [a, b]) await expect(p.locator('.beds-results')).toBeVisible({ timeout: 10_000 });
    const rows = (p: Page) => p.locator('.beds-results .beds-tr:not(.beds-th)').allInnerTexts();
    expect(await rows(a)).toEqual(await rows(b));
    await expect(a.locator('.beds-results h2')).toContainText('VICTORY');
    await expect(b.locator('.beds-results h2')).toContainText('GAME OVER');
    await shot(b, 'online-results');
    await expect.poll(() => phase(a), { timeout: 35_000 }).toBe('town');
    await expect.poll(() => phase(b), { timeout: 8000 }).toBe('town');
    void idA;
    for (const p of [a, b]) expect(errorsOf(p)).toEqual([]);
});

test('online: a watcher gets the block world; the sim leaves, the generators and the bots carry on', async ({ browser }) => {
    test.setTimeout(150_000);
    // A (the host, so the sim on a tie) opened the game ten minutes before B: after the handover the bots' states
    // come on a clock ten minutes behind the one they came on before
    const { a, b, idA, idB, room, simId, sim } = await onlinePair(browser, { teams: 4, size: 1, map: 'frost', diff: 'hard' }, TEN_MINUTES);
    expect(simId, 'the sim (who leaves) is A, the browser with the shifted clock').toBe(idA);
    // the sim's bots hold still for now so the world stands still while it's compared (the new sim's bots move later)
    await still(sim);
    // some building before the watcher comes
    await a.evaluate(() => { const G = (window as any).__beds.game; G.me.inv.wool = 20; for (let n = 0; n < 6; n++) G.place(G.me, 60 + n, 30, 60, 'wool'); });
    await expect.poll(() => cell(b, 63, 30, 60)).not.toBe(0);
    // B builds too, standing on the end of A's row: the sim only takes blocks a person could reach from where they are
    await put(b, 65.5, 31, 60.5);
    await b.waitForTimeout(600);
    await b.evaluate(() => { const G = (window as any).__beds.game; G.me.inv.wool = 20; for (let n = 0; n < 4; n++) G.place(G.me, 60 + n, 31, 60, 'wool'); });
    await expect.poll(() => Promise.all([a, b].map((p) => p.evaluate(() => (window as any).__beds.game.pending.size)))).toEqual([0, 0]);
    const c = await open(browser);
    await c.evaluate((room) => (window as any).__wt.net.rooms.watch('beds', room), room);
    await expect.poll(() => phase(c), { timeout: 20_000 }).toBe('playing');
    expect(await c.evaluate(() => (window as any).__beds.watching)).toBe(true);
    expect(await c.evaluate(() => (window as any).__beds.game.me)).toBeNull();
    await expect.poll(async () => (await worldHash(c)) === (await worldHash(sim)), { timeout: 15_000 }).toBe(true);
    expect(await cell(c, 63, 31, 60)).not.toBe(0);
    let sent = 0;
    await c.exposeFunction('__countSend', () => { sent++; });
    await c.evaluate(() => { const m = (window as any).__wt.net.rooms.mesh; const s = m.send.bind(m); m.send = (...x: unknown[]) => { (window as any).__countSend(); return s(...x); }; });
    // a block placed now reaches the watcher too
    await sim.evaluate(() => { const G = (window as any).__beds.game; G.place(G.me, 66, 30, 60, 'wool'); });
    await expect.poll(() => cell(c, 66, 30, 60)).not.toBe(0);
    await expect(c.locator('.beds-hud.is-watching')).toBeVisible();
    await c.keyboard.press('ArrowRight'); await c.waitForTimeout(800);
    await shot(c, 'watch');
    // the sim leaves
    const [leaver, stayer, stayerId] = simId === idA ? [a, b, idB] : [b, a, idA];
    void sim;
    await leaver.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(leaver)).toBe('town');
    await expect.poll(() => stayer.evaluate(() => (window as any).__wt.net.rooms.current?.sim), { timeout: 10_000 }).toBe(stayerId);
    await expect.poll(() => stayer.evaluate(() => (window as any).__beds.game.ents.filter((e: any) => e.bot).every((e: any) => e.local)), { timeout: 5000 }).toBe(true);
    await expect.poll(() => entOf(stayer, simId).then((e) => e.gone)).toBe(true);
    // the generators keep making iron, the bots keep moving
    await stayer.evaluate(() => { const G = (window as any).__beds.game; G.me.pos.y = 45; for (const e of G.ents) if (e.bot) e.bot.rushAt = 0; });   // me out of the way of the piles; the bots head out
    // (the pile on the leaver's island: nobody is there to pick it up)
    const gens = () => stayer.evaluate((id) => { const G = (window as any).__beds.game, t = G.ents.find((e: any) => e.id === id).team; return G.gens.filter((g: any) => g.team === t).reduce((s: number, g: any) => s + g.r.iron + g.r.gold, 0) as number; }, simId);
    const bots = () => stayer.evaluate(() => (window as any).__beds.game.ents.filter((e: any) => e.bot && e.alive).map((e: any) => [e.pos.x, e.pos.z]) as number[][]);
    await stayer.evaluate((id) => { const G = (window as any).__beds.game, t = G.ents.find((e: any) => e.id === id).team; for (const g of G.gens) if (g.team === t) g.r.iron = g.r.gold = 0; }, simId);
    const g0 = await gens(), b0 = await bots();
    await stayer.waitForTimeout(5000);
    const g1 = await gens(), b1 = await bots();
    expect(g1).toBeGreaterThan(g0);
    expect(b1.filter((p, i) => b0[i] && Math.hypot(p[0]! - b0[i]![0]!, p[1]! - b0[i]![1]!) > 0.5).length).toBeGreaterThanOrEqual(1);
    // and the watcher takes the new sim's frames for them: its buffers fill again and it shows them where they are
    await c.evaluate(() => { for (const e of (window as any).__beds.game.ents) if (!e.human) e.buf.clear(); });
    await c.waitForTimeout(1000);
    expect(Math.min(...await c.evaluate(() => (window as any).__beds.game.ents.filter((e: any) => !e.human).map((e: any) => e.buf.size as number)))).toBeGreaterThan(5);
    await expect.poll(async () => {
        const [w, s] = await Promise.all([c, stayer].map((p) => p.evaluate(() => (window as any).__beds.game.ents.filter((e: any) => !e.human).map((e: any) => [e.pos.x, e.pos.z]) as number[][])));
        return Math.max(...w!.map((p, i) => Math.hypot(p[0]! - s![i]![0]!, p[1]! - s![i]![1]!)));
    }).toBeLessThan(2);
    // a block from the new sim still reaches the watcher
    await stayer.evaluate(() => { const G = (window as any).__beds.game; G.me.pos.y = 30; G.me.pos.x = 64.5; G.me.pos.z = 64.5; G.me.inv.wool = 5; G.place(G.me, 64, 30, 67, 'wool'); });
    await expect.poll(() => cell(c, 64, 30, 67)).not.toBe(0);
    await shot(c, 'watch-after-sim-left');
    await stayer.evaluate(() => (window as any).__beds.game.finish(-1));
    await expect(c.locator('.beds-results')).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => phase(c), { timeout: 35_000 }).toBe('town');
    expect(sent).toBe(0);
    for (const p of [a, b, c]) expect(errorsOf(p)).toEqual([]);
});

test('low quality: the islands still build and play', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('low'));
    await solo(a, { teams: 4, size: 1, map: 'mesa' });
    expect(await a.evaluate(() => (window as any).__wt.engine.quality)).toBe('low');
    expect(await a.evaluate(() => (window as any).__beds.chunks.shadows)).toBe(false);
    expect(await a.evaluate(() => (window as any).__beds.chunks.count)).toBeGreaterThan(20);
    await a.waitForTimeout(800);
    await shot(a, 'low');
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('auto'));
    expect(errorsOf(a)).toEqual([]);
});

for (const [w, h, name] of [[844, 390, 'landscape'], [390, 844, 'portrait']] as const) {
    test(`phone (${name}): move with the stick, look by dragging, place, break and buy with the buttons`, async ({ browser }) => {
        test.setTimeout(90_000);
        const a = await open(browser, { viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, '?autoplay&touch');
        await solo(a, { teams: 4, size: 1, map: 'meadow' });
        await still(a);
        for (const act of ['bHit', 'bUse', 'bShopT', 'bNextT', 'bSneakT', 'bViewT', 'jump']) await expect(a.locator(`.wt-btn[data-action="${act}"]`)).toBeVisible();
        await expect(a.locator('.beds-click')).toHaveCount(0);
        const hold = (act: string, ms: number) => a.evaluate(([act, ms]) => new Promise<void>((res) => {
            const b = document.querySelector(`.wt-btn[data-action="${act}"]`)!;
            b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 8, pointerType: 'touch', bubbles: true }));
            setTimeout(() => { b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8, pointerType: 'touch', bubbles: true })); res(); }, ms as number);
        }), [act, ms] as const);
        // the stick moves me
        const m0 = await meOf(a);
        await a.evaluate(([x, y]) => {
            const z = document.querySelector('.wt-stickzone')!;
            const ev = (t: string, yy: number) => z.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'touch', clientX: x, clientY: yy, bubbles: true }));
            ev('pointerdown', y); ev('pointermove', y - 40);
        }, [110, h - 110] as const);
        await a.waitForTimeout(700);
        await a.evaluate(() => { const z = document.querySelector('.wt-stickzone')!; z.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'touch', bubbles: true })); });
        const m1 = await meOf(a);
        expect(Math.hypot(m1.x - m0.x, m1.z - m0.z)).toBeGreaterThan(1.5);
        // dragging on the screen turns me
        const y0 = await a.evaluate(() => (window as any).__beds.yaw as number);
        await a.evaluate(([x, y]) => {
            const c = document.querySelector('canvas.wt-view')!;
            c.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 5, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
            for (let n = 1; n <= 6; n++) window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 5, pointerType: 'touch', clientX: x - n * 12, clientY: y, bubbles: true }));
            window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 5, pointerType: 'touch', clientX: x - 72, clientY: y, bubbles: true }));
        }, [w * 0.6, h * 0.35] as const);
        await a.waitForTimeout(200);
        expect(Math.abs((await a.evaluate(() => (window as any).__beds.yaw as number)) - y0)).toBeGreaterThan(0.05);
        // 🛒 opens the shop, a tap on a card buys
        const T = await team(a, (await meOf(a)).team);
        await put(a, T.spawn.x, Y0, T.spawn.z);
        await a.evaluate(() => { const e = (window as any).__beds.game.me; e.res.iron = 20; });
        await hold('bShopT', 80);
        await expect(a.locator('.beds-shop')).toBeVisible();
        await a.locator('.beds-card[data-id="wool"]').tap();
        await expect.poll(() => meOf(a).then((m) => m.wool)).toBe(16);
        await shot(a, `phone-shop-${name}`);
        await a.locator('.beds-x').tap();
        await expect(a.locator('.beds-shop')).toHaveCount(0);
        // pick wool on the hotbar, aim at the ground beside the spawn, hold 🧱
        await a.locator('.beds-slot[title="Wool"]').dispatchEvent('pointerdown');
        const pi = Math.floor(T.spawn.x + T.lat.x * 3), pk = Math.floor(T.spawn.z + T.lat.z * 3);
        await aim(a, pi + 0.5, Y0, pk + 0.5);
        await a.waitForTimeout(100);
        await hold('bUse', 60);
        await expect.poll(() => cell(a, pi, Y0, pk)).not.toBe(0);
        // ⚔️ held breaks it
        await aim(a, pi + 0.5, Y0 + 0.9, pk + 0.5);
        await a.waitForTimeout(100);
        await hold('bHit', 1500);
        await expect.poll(() => cell(a, pi, Y0, pk)).toBe(0);
        await shot(a, `phone-${name}`);
        await a.evaluate(() => (window as any).__wt.games.leave());
        await expect.poll(() => phase(a)).toBe('town');
        await expect(a.locator('.wt-btn[data-action="bHit"]')).toHaveCount(0);
        expect(errorsOf(a)).toEqual([]);
    });
}
