import { expect, test, type Browser, type Page } from '@playwright/test';
import { newPage, TEN_MINUTES, type PageOpts } from './harness/clock';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Wobble Strike is shelved (src/shared/games.ts): it isn't in the menus, the town or the server, so its tests are off until it comes back.
test.skip(true, 'Wobble Strike is shelved');

// Wobble Strike in the browser: every map and mode alone, every agent's abilities, buying, shooting, rounds, the
// Core, a match ending, two players online, the sim leaving, a watcher, low quality and a phone.
// STRIKE_SHOTS=<dir> saves screenshots along the way.

const SHOTS = process.env.STRIKE_SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
async function shot(p: Page, name: string): Promise<void> { if (SHOTS) await p.screenshot({ path: join(SHOTS, name + '.png') }); }

async function open(browser: Browser, ctxOpts: PageOpts = {}): Promise<Page> {
    const page = await newPage(browser, ctxOpts);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    (page as unknown as { errors: string[] }).errors = errors;
    await page.goto('/?autoplay');
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 30_000 });
    await page.evaluate(async () => {
        const w = window as any;
        w.__game = (await import('/src/client/state/game.ts' as string)).gameStore;
        w.__maps = await import('/src/client/games/strike/maps.ts' as string);
        w.__trace = await import('/src/client/games/strike/trace.ts' as string);
    });
    return page;
}
const errorsOf = (p: Page) => (p as unknown as { errors: string[] }).errors;
const phase = (p: Page) => p.evaluate(() => (window as any).__game.getState().phase as string);
const inTown = (p: Page) => p.evaluate(() => { const w = (window as any).__wt; return w.engine.scene === w.town; });
const press = async (p: Page, key: string) => { await p.keyboard.down(key); await p.waitForTimeout(80); await p.keyboard.up(key); await p.waitForTimeout(60); };

async function solo(p: Page, cfg: Record<string, unknown>, pick: Record<string, unknown> = { agent: 'jolt' }): Promise<void> {
    await p.evaluate(([c, k]) => (window as any).__wt.games.playSolo('strike', c, k), [cfg, pick] as const);
    await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => p.evaluate(() => !!(window as any).__strike?.sim?.fighters?.length)).toBe(true);
}
async function leave(p: Page): Promise<void> {
    await p.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(p), { timeout: 10_000 }).toBe('town');
    expect(await inTown(p)).toBe(true);
}
const round = (p: Page) => p.evaluate(() => { const S = (window as any).__strike.sim; return S.rd ? { n: S.rd.n as number, phase: S.rd.phase as string, win: S.rd.win as number, score: [...S.score] as number[] } : null; });
/** skip the buy phase (the sim's own clock runs out) */
const goLive = (p: Page) => p.evaluate(() => { const S = (window as any).__strike.sim; if (S.rd && S.rd.phase === 'buy') S.rd.t = 0.02; });
/** the bots stand still where they are */
const freezeBots = (p: Page) => p.evaluate(() => { const S = (window as any).__strike.sim; for (const f of S.fighters) if (!f.me) f.lockT = 1e6; });
const me = (p: Page) => p.evaluate(() => { const f = (window as any).__strike.sim.me; return { x: f.pos.x, y: f.pos.y, z: f.pos.z, hp: f.hp, shield: f.shield, dead: f.dead, credits: f.credits, primary: f.lo.primary, ab: { ...f.ab }, ult: f.ult, team: f.team, idx: f.idx }; });
const fighterOf = (p: Page, id: string) => p.evaluate((id) => { const f = (window as any).__strike.sim.fighters.find((x: any) => x.id === id); return { x: f.pos.x, y: f.pos.y, z: f.pos.z, hp: f.hp, dead: f.dead, local: f.local, gone: f.gone, team: f.team, idx: f.idx }; }, id);
const positions = (p: Page) => p.evaluate(() => (window as any).__strike.sim.fighters.map((f: any) => [f.pos.x, f.pos.z]) as number[][]);
const moved = (a: number[][], b: number[][]) => a.map((p, i) => Math.hypot(p[0]! - b[i]![0]!, p[1]! - b[i]![1]!));

/**
 * Within `timeout`, some window of `ms` in which at least `n` of the fighters picked by `which` move more than `d`.
 * Bots play at random (they stand still while dead, blocking or waiting), so one fixed window proves little either way;
 * a frozen bot fails every window.
 */
async function keepsMoving(p: Page, which: (i: number) => boolean, d: number, n = 1, ms = 1500, timeout = 15_000): Promise<void> {
    await expect.poll(async () => { const p0 = await positions(p); await p.waitForTimeout(ms); const p1 = await positions(p); return moved(p0, p1).filter((x, i) => which(i) && x > d).length; }, { timeout, intervals: [0] }).toBeGreaterThanOrEqual(n);
}
/** stand somewhere and look a way (the camera's yaw and pitch, + pitch = down) */
const stand = (p: Page, x: number, z: number, yaw: number, pitch: number) => p.evaluate(([x, z, yaw, pitch]) => {
    const S = (window as any).__strike.sim, f = S.me;
    f.pos.set(x, 0.5, z); f.body.set(x, 0.5, z); f.vel.set(0, 0, 0); S.aim.yaw = yaw; S.aim.pitch = pitch;
}, [x, z, yaw, pitch] as const);
/** put fighter i a few steps in front of me, in the open, and aim straight at its chest */
const lineUp = (p: Page, idx: number, dist = 9) => p.evaluate(([idx, dist]) => {
    const w = window as any, S = w.__strike.sim, m = S.me, o = S.fighters[idx], T = w.__trace;
    const V = m.pos.constructor;
    for (let a = 0; a < 16; a++) {
        const yaw = a / 16 * Math.PI * 2, dx = -Math.sin(yaw), dz = -Math.cos(yaw);
        const eye = new V(m.pos.x, m.pos.y + 4.55, m.pos.z), to = new V(m.pos.x + dx * dist, m.pos.y + 3, m.pos.z + dz * dist);
        if (!T.losClear(S.world, eye, to) || !T.losClear(S.world, eye, to.clone().setY(m.pos.y + 4.5))) continue;
        o.pos.set(to.x, m.pos.y, to.z); if (o.body) o.body.set(to.x, m.pos.y, to.z); o.vel.set(0, 0, 0); o.prevX = to.x;
        S.aim.yaw = yaw; S.aim.pitch = Math.atan2(1.55, dist);
        return true;
    }
    return false;
}, [idx, dist] as const);

test.describe.configure({ mode: 'serial' });

test('solo: every map and mode builds, plays and leaves', async ({ browser }) => {
    test.setTimeout(240_000);
    const a = await open(browser);
    const runs: [Record<string, unknown>, string][] = [
        [{ mode: 'std', first: 5, size: 3, diff: 'normal' }, 'ridge-std'],
        [{ mode: 'quick', size: 5, diff: 'easy' }, 'ridge-quick'],
        [{ mode: 'tdm', size: 5, diff: 'hard' }, 'ridge-tdm'],
        [{ mode: 'dm', dmN: 6, dmMap: 'ridge' }, 'ridge-dm'],
        [{ mode: 'dm', dmN: 10, dmMap: 'sand' }, 'sand-dm'],
    ];
    for (const [cfg, name] of runs) {
        await solo(a, cfg);
        const n = await a.evaluate(() => (window as any).__strike.sim.fighters.length);
        expect(n).toBe(cfg.mode === 'dm' ? cfg.dmN : (cfg.size as number) * 2);
        if (cfg.mode === 'std' || cfg.mode === 'quick') expect((await round(a))!.phase).toBe('buy');
        // the HUD's there: health, ammo, the score and the minimap
        await expect(a.locator('.strike-health')).toBeVisible();
        await expect(a.locator('.strike-ammo')).toBeVisible();
        await expect(a.locator('.strike-top')).toBeVisible();
        await expect(a.locator('.strike-mini')).toBeVisible();
        await goLive(a);
        // the bots get going
        await keepsMoving(a, () => true, 2, 2, 2500);
        await shot(a, 'map-' + name);
        await leave(a);
    }
    // the old references: the spawn, the A site and mid on Ridgepoint, mid on Sandstone
    await solo(a, { mode: 'std', first: 5, size: 3, diff: 'normal' });
    await a.waitForTimeout(1200);
    await shot(a, 'ridge-spawn');
    await goLive(a); await freezeBots(a);
    await stand(a, -70, -55, 0.6, 0.1); await a.waitForTimeout(700); await shot(a, 'ridge-asite');
    await stand(a, 0, 0, 0, 0.05); await a.waitForTimeout(700); await shot(a, 'ridge-mid');
    await leave(a);
    await solo(a, { mode: 'dm', dmN: 6, dmMap: 'sand' }, { agent: 'ember' });
    await a.waitForTimeout(1000);
    await shot(a, 'sand');
    await freezeBots(a);
    await stand(a, 0, 0, 0.8, 0.05); await a.waitForTimeout(700); await shot(a, 'sand-mid');
    await leave(a);
    expect(errorsOf(a)).toEqual([]);
});

test('solo: every agent\'s abilities cast from the keys', async ({ browser }) => {
    test.setTimeout(180_000);
    const a = await open(browser);
    for (const agent of ['jolt', 'nyx', 'mira', 'hawk', 'ember', 'grit']) {
        await solo(a, { mode: 'tdm', size: 3, diff: 'normal' }, { agent });
        await a.locator('canvas.wt-view').click({ position: { x: 900, y: 500 } });
        await freezeBots(a);
        await a.evaluate(() => { const S = (window as any).__strike.sim; S.aim.pitch = 0.25; });
        for (const key of ['C', 'Q', 'E', 'X']) {
            await a.evaluate(() => { const f = (window as any).__strike.sim.me; f.ab.C = 2; f.ab.Q = 2; f.ab.E = 1; f.eCharge = 0; f.ult = 9; f.lockT = 0; f.dashT = 0; });
            const before = await me(a);
            await press(a, 'Key' + key);
            await expect.poll(async () => { const m = await me(a); return key === 'X' ? m.ult : (m.ab as any)[key]; }, { timeout: 2000, message: agent + ' ' + key }).toBeLessThan(key === 'X' ? before.ult : (before.ab as any)[key]);
            if (agent === 'jolt' && key === 'Q' || agent === 'ember' && key === 'C' || agent === 'nyx' && key === 'E') { await a.waitForTimeout(key === 'Q' ? 200 : 700); await shot(a, `ability-${agent}-${key}`); }
            await a.waitForTimeout(500);
        }
        await a.waitForTimeout(1500);
        await leave(a);
    }
    expect(errorsOf(a)).toEqual([]);
});

test('solo: buying in the buy phase, the scoreboard, shooting a bot, bots fighting each other', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser);
    await solo(a, { mode: 'std', first: 5, size: 3, diff: 'normal' }, { agent: 'jolt' });
    await a.locator('canvas.wt-view').click({ position: { x: 900, y: 500 } });
    // B opens the buy menu; clicking a rifle buys it, clicking it again sells it back
    await a.evaluate(() => { (window as any).__strike.sim.me.credits = 4000; });
    await press(a, 'KeyB');
    await expect(a.locator('.strike-buy')).toBeVisible();
    await expect(a.locator('.strike-bitem[data-buy="reaper"]')).toBeVisible();
    await shot(a, 'buy');
    await a.locator('.strike-bitem[data-buy="reaper"]').click();
    await expect.poll(() => me(a).then((m) => m.primary)).toBe('reaper');
    expect((await me(a)).credits).toBe(4000 - 2900);
    await a.locator('.strike-bitem[data-buy="sh:heavy"]').click();
    await expect.poll(() => me(a).then((m) => m.shield)).toBe(50);
    await a.locator('.strike-bitem[data-buy="reaper"]').click();
    await expect.poll(() => me(a).then((m) => m.primary)).toBeNull();
    await a.locator('.strike-bitem[data-buy="reaper"]').click();
    await expect(a.locator('.strike-bitem[data-buy="reaper"]')).toHaveClass(/own/);
    await press(a, 'KeyB');
    await expect(a.locator('.strike-buy')).toHaveCount(0);
    // Tab shows the scores
    await a.keyboard.down('Tab'); await expect(a.locator('.strike-table')).toBeVisible(); await a.waitForTimeout(200);
    await shot(a, 'scores');
    await a.keyboard.up('Tab'); await expect(a.locator('.strike-table')).toHaveCount(0);
    // the round goes live; a bot in front of me gets shot
    await goLive(a);
    await expect.poll(() => round(a).then((r) => r?.phase)).toBe('live');
    await freezeBots(a);
    const foe = await a.evaluate(() => { const S = (window as any).__strike.sim; return S.fighters.find((f: any) => f.team !== S.me.team).idx as number; });
    await a.evaluate((i) => { const f = (window as any).__strike.sim.fighters[i]; f.hp = 100; f.shield = 0; f.ff = 0; }, foe);
    expect(await lineUp(a, foe, 10)).toBe(true);
    const hp0 = await a.evaluate((i) => (window as any).__strike.sim.fighters[i].hp, foe);
    for (let i = 0; i < 8; i++) {
        await lineUp(a, foe, 10);
        await a.mouse.move(900, 500); await a.mouse.down(); await a.waitForTimeout(120); await a.mouse.up(); await a.waitForTimeout(250);
        const f = await a.evaluate((i) => { const f = (window as any).__strike.sim.fighters[i]; return { hp: f.hp, dead: f.dead }; }, foe);
        if (f.dead || f.hp < hp0) break;
    }
    await expect.poll(() => a.evaluate((i) => { const f = (window as any).__strike.sim.fighters[i]; return f.dead || f.hp < 100; }, foe)).toBe(true);
    // keep shooting until it falls: the kill shows in the feed
    for (let i = 0; i < 20 && !(await a.evaluate((i) => (window as any).__strike.sim.fighters[i].dead, foe)); i++) {
        await lineUp(a, foe, 10);
        await a.mouse.down(); await a.waitForTimeout(150); await a.mouse.up(); await a.waitForTimeout(200);
    }
    await expect.poll(() => a.evaluate((i) => (window as any).__strike.sim.fighters[i].dead, foe)).toBe(true);
    await expect(a.locator('.strike-feed div')).not.toHaveCount(0);
    await shot(a, 'shot-a-bot');
    // the bots fight each other: bring them together and let them go
    await a.evaluate(() => {
        const S = (window as any).__strike.sim, m = S.me;
        m.pos.set(0, -50, 400); m.body.set(0, -50, 400);   // out of the way
        const live = S.fighters.filter((f: any) => !f.me && !f.dead);
        live.forEach((f: any, i: number) => { const a = i / live.length * Math.PI * 2; f.lockT = 0; f.pos.set(Math.sin(a) * 14, 0.5, Math.cos(a) * 14); if (f.body) f.body.set(f.pos.x, 0.5, f.pos.z); f.hp = 100; });
        (window as any).__ring = live.map((f: any) => f.idx);
    });
    await expect.poll(() => a.evaluate(() => { const S = (window as any).__strike.sim; return (window as any).__ring.some((i: number) => S.fighters[i].dead || S.fighters[i].hp < 100); }), { timeout: 25_000 }).toBe(true);
    await shot(a, 'bots-fight');
    await leave(a);
    expect(errorsOf(a)).toEqual([]);
});

test('solo: a round ends and the next starts; plant and defuse with F; a short match ends, results, back to town', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser);
    await solo(a, { mode: 'std', first: 5, size: 3, diff: 'normal' }, { agent: 'jolt' });
    await a.locator('canvas.wt-view').click({ position: { x: 900, y: 500 } });
    await goLive(a);
    await expect.poll(() => round(a).then((r) => r?.phase)).toBe('live');
    // my team wipes out the other: the round ends, the score goes up, the next round's buy phase starts
    await a.evaluate(() => { const S = (window as any).__strike.sim; for (const f of S.fighters) { f.ff = 0; if (f.team !== S.me.team) S.damage(f, 999, S.me, 1, 'pip'); } });
    await expect.poll(() => round(a).then((r) => r?.phase)).toBe('end');
    const r1 = (await round(a))!;
    expect(r1.score[(await me(a)).team]).toBe(1);
    await expect(a.locator('.strike-center')).toBeVisible();
    await shot(a, 'round-won');
    await expect.poll(() => round(a).then((r) => r?.n), { timeout: 10_000 }).toBe(2);
    expect((await round(a))!.phase).toBe('buy');
    expect((await me(a)).credits).toBeGreaterThanOrEqual(3000);
    // round 2: I carry the Core to site A and hold F
    await goLive(a);
    await expect.poll(() => round(a).then((r) => r?.phase)).toBe('live');
    await freezeBots(a);
    await a.evaluate(() => {
        const w = window as any, S = w.__strike.sim, C = S.core, m = S.me, spot = w.__maps.cellWorld(...w.__maps.PLANT.A[0]);
        if (S.sideOf(m) !== 'atk') S.side.reverse();
        C.carrier = m; C.state = 'carried'; m.pos.set(spot.x, 0.5, spot.z); m.body.set(spot.x, 0.5, spot.z); m.vel.set(0, 0, 0); S.aim.pitch = 0.4;
        for (const f of S.fighters) if (!f.me) { f.pos.set(f.pos.x, -60, f.pos.z); }
    });
    await a.keyboard.down('KeyF');
    await expect.poll(() => a.evaluate(() => (window as any).__strike.sim.me.ws.useT), { timeout: 2000 }).toBeGreaterThan(0);
    await shot(a, 'planting');
    await expect.poll(() => a.evaluate(() => (window as any).__strike.sim.core.state), { timeout: 6000 }).toBe('planted');
    await a.keyboard.up('KeyF');
    expect((await round(a))!.phase).toBe('planted');
    await a.evaluate(() => { const S = (window as any).__strike.sim, m = S.me; m.pos.x += 8; m.body.set(m.pos.x, 0.5, m.pos.z); S.aim.yaw = Math.PI / 2; S.aim.pitch = 0.3; });
    await a.waitForTimeout(900);
    await shot(a, 'planted');
    // now I'm a defender next to it: hold F for 7 s
    await a.evaluate(() => { const S = (window as any).__strike.sim, m = S.me, C = S.core; S.side.reverse(); m.pos.set(C.pos.x + 2.5, 0.5, C.pos.z); m.body.set(m.pos.x, 0.5, m.pos.z); m.vel.set(0, 0, 0); S.aim.yaw = -Math.PI / 2; S.aim.pitch = 0.5; });
    await a.keyboard.down('KeyF');
    await expect.poll(() => a.evaluate(() => (window as any).__strike.sim.core.defusing?.me ?? false), { timeout: 2000 }).toBe(true);
    await a.waitForTimeout(1500);
    await shot(a, 'defusing');
    await expect.poll(() => a.evaluate(() => (window as any).__strike.sim.core.state), { timeout: 9000 }).toBe('defused');
    await a.keyboard.up('KeyF');
    await expect.poll(() => round(a).then((r) => r?.phase)).toBe('end');
    // the next one plants and the Core goes off: 45 s later the attackers win (the clock's sped up here)
    await expect.poll(() => round(a).then((r) => r?.n), { timeout: 10_000 }).toBe(3);
    await goLive(a);
    await expect.poll(() => round(a).then((r) => r?.phase)).toBe('live');
    await a.evaluate(() => { const S = (window as any).__strike.sim, att = S.fighters.find((f: any) => S.sideOf(f) === 'atk' && !f.dead); const C = S.core; C.carrier = att; C.state = 'carried'; S.doPlant(att, att.pos.clone()); });
    await expect.poll(() => round(a).then((r) => r?.phase)).toBe('planted');
    await a.evaluate(() => { const S = (window as any).__strike.sim; S.rd.t = 0.3; });
    await expect.poll(() => a.evaluate(() => (window as any).__strike.sim.core.state), { timeout: 3000 }).toBe('exploded');
    await expect.poll(() => round(a).then((r) => r?.phase)).toBe('end');
    // the match: my team needs one more round
    await expect.poll(() => round(a).then((r) => r?.n), { timeout: 10_000 }).toBe(4);
    await a.evaluate(() => { const S = (window as any).__strike.sim; S.score[S.me.team] = 4; });
    await goLive(a);
    await expect.poll(() => round(a).then((r) => r?.phase)).toBe('live');
    await a.evaluate(() => { const S = (window as any).__strike.sim; for (const f of S.fighters) { f.ff = 0; if (f.team !== S.me.team) S.damage(f, 999, S.me, 1, 'pip'); } });
    await expect(a.locator('.strike-res')).toBeVisible({ timeout: 10_000 });
    await expect(a.locator('.strike-res h2')).toContainText('VICTORY');
    await a.waitForTimeout(500);
    await shot(a, 'results');
    await a.locator('.strike-obtn', { hasText: 'Back to Town' }).click();
    await expect.poll(() => phase(a), { timeout: 10_000 }).toBe('town');
    expect(await inTown(a)).toBe(true);
    await expect(a.locator('.strike-health')).toHaveCount(0);
    expect(errorsOf(a)).toEqual([]);
});

test('solo: Deathmatch picks guns, respawns, the match ends at the kill goal; Play Again', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser);
    await solo(a, { mode: 'dm', dmN: 6, dmMap: 'sand' }, { agent: 'ember' });
    await a.locator('canvas.wt-view').click({ position: { x: 900, y: 500 } });
    await press(a, 'KeyB');
    await expect(a.locator('.strike-buy h3')).toHaveText('PICK YOUR GUNS');
    await shot(a, 'dm-pick');
    await a.locator('.strike-bitem[data-buy="pike"]').click();
    await expect.poll(() => me(a).then((m) => m.primary)).toBe('pike');
    await press(a, 'KeyB');
    // I die and come back with my pick
    await a.evaluate(() => { const S = (window as any).__strike.sim; S.me.ff = 0; S.damage(S.me, 999, S.fighters[1], 1, 'pip'); });
    expect((await me(a)).dead).toBe(true);
    await expect.poll(() => me(a).then((m) => m.dead), { timeout: 6000 }).toBe(false);
    expect((await me(a)).primary).toBe('pike');
    // I reach the goal
    await a.evaluate(() => { const S = (window as any).__strike.sim, o = S.fighters[2]; S.me.akills = 29; o.ff = 0; S.damage(o, 999, S.me, 1, 'pike'); });
    await expect(a.locator('.strike-res')).toBeVisible({ timeout: 6000 });
    await expect(a.locator('.strike-res h2')).toContainText('VICTORY');
    await a.locator('.strike-obtn', { hasText: 'Play Again' }).click();
    await expect(a.locator('.strike-res')).toHaveCount(0);
    expect(await a.evaluate(() => (window as any).__strike.sim.over)).toBe(false);
    expect((await me(a)).primary).toBe('reaper');   // a new match starts with the Reaper again, as it always did
    await leave(a);
    expect(errorsOf(a)).toEqual([]);
});

test('low quality: both maps still build and play', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('low'));
    for (const cfg of [{ mode: 'std', size: 5, first: 5 }, { mode: 'dm', dmN: 8, dmMap: 'sand' }]) {
        await solo(a, cfg);
        expect(await a.evaluate(() => (window as any).__wt.engine.quality)).toBe('low');
        await goLive(a);
        await a.waitForTimeout(2000);
        await shot(a, 'low-' + cfg.mode);
        await leave(a);
    }
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('auto'));
    expect(errorsOf(a)).toEqual([]);
});

test('phone: the stick moves, dragging looks, FIRE shoots, BUY buys, the ability buttons cast', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await solo(a, { mode: 'std', size: 3, first: 5 }, { agent: 'jolt' });
    await a.touchscreen.tap(600, 120);
    for (const act of ['sFire', 'sAds', 'sReload', 'jump', 'sCrouchT', 'sUse', 'sBuy', 'sAbC', 'sAbQ', 'sAbE', 'sAbX']) await expect(a.locator(`.wt-btn[data-action="${act}"]`), act).toBeVisible();
    await expect(a.locator('.strike-click')).toHaveCount(0);
    const tap = (act: string, ms = 100) => a.evaluate(([act, ms]) => new Promise<void>((res) => {
        const b = document.querySelector(`.wt-btn[data-action="${act}"]`)!;
        b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 8, pointerType: 'touch', bubbles: true }));
        setTimeout(() => { b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8, pointerType: 'touch', bubbles: true })); res(); }, ms as number);
    }), [act, ms] as const);
    // BUY opens the menu; a tap buys
    await a.evaluate(() => { (window as any).__strike.sim.me.credits = 3000; });
    await tap('sBuy');
    await expect(a.locator('.strike-buy')).toBeVisible();
    await a.locator('.strike-bitem[data-buy="wasp"]').tap();
    await expect.poll(() => me(a).then((m) => m.primary)).toBe('wasp');
    await shot(a, 'phone-buy');
    await tap('sBuy');
    await expect(a.locator('.strike-buy')).toHaveCount(0);
    await goLive(a);
    await expect.poll(() => round(a).then((r) => r?.phase)).toBe('live');
    await freezeBots(a);
    // the stick walks
    const s0 = await me(a);
    await a.evaluate(() => {
        const z = document.querySelector('.wt-stickzone')!;
        const ev = (t: string, y: number) => z.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'touch', clientX: 120, clientY: y, bubbles: true }));
        ev('pointerdown', 300); ev('pointermove', 240);
    });
    await a.waitForTimeout(900);
    await a.evaluate(() => { const z = document.querySelector('.wt-stickzone')!; z.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'touch', bubbles: true })); });
    const s1 = await me(a);
    expect(Math.hypot(s1.x - s0.x, s1.z - s0.z)).toBeGreaterThan(4);
    // dragging on the right side turns me
    const y0 = await a.evaluate(() => (window as any).__strike.sim.aim.yaw as number);
    await a.evaluate(() => {
        const c = document.querySelector('canvas.wt-view')!;
        c.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch', clientX: 600, clientY: 200, bubbles: true }));
        for (let i = 1; i <= 10; i++) window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, pointerType: 'touch', clientX: 600 - i * 12, clientY: 200 + i * 2, bubbles: true }));
        window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, pointerType: 'touch', clientX: 480, clientY: 220, bubbles: true }));
    });
    await a.waitForTimeout(200);
    expect(Math.abs(await a.evaluate(() => (window as any).__strike.sim.aim.yaw as number) - y0)).toBeGreaterThan(0.2);
    // FIRE shoots
    const mag0 = await a.evaluate(() => { const f = (window as any).__strike.sim.me; return f.mag[f.ws.cur]; });
    await tap('sFire', 200);
    await expect.poll(() => a.evaluate(() => { const f = (window as any).__strike.sim.me; return f.mag[f.ws.cur]; })).toBeLessThan(mag0);
    // and an ability
    await a.evaluate(() => { const f = (window as any).__strike.sim.me; f.ab.E = 1; });
    await tap('sAbE');
    await expect.poll(() => me(a).then((m) => m.ab.E)).toBe(0);
    await a.waitForTimeout(300);
    await shot(a, 'phone');
    await leave(a);
    await expect(a.locator('.wt-btn[data-action="sFire"]')).toHaveCount(0);
    expect(errorsOf(a)).toEqual([]);
});

async function onlinePair(browser: Browser, cfg: Record<string, unknown>, clockShiftA = 0) {
    // clockShiftA: A's page clock runs this far ahead of B's (see harness/clock.ts)
    const a = await open(browser, { clockShift: clockShiftA }), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string), idB = await b.evaluate(() => (window as any).__wt.net.id as string);
    await a.evaluate(() => (window as any).__wt.net.rooms.join('strike', 'new', { agent: 'jolt' }));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'strike');
    const room = await a.evaluate(() => (window as any).__wt.net.rooms.current.id as string);
    await a.evaluate((c) => (window as any).__wt.net.rooms.setCfg(c), cfg as any);
    await b.evaluate((room) => (window as any).__wt.net.rooms.join('strike', room, { agent: 'nyx' }), room);
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.members.length === 2);
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await b.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await a.evaluate(() => (window as any).__wt.games.startOnline());
    await expect.poll(() => phase(a), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => phase(b), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => a.evaluate(() => !!(window as any).__strike?.sim)).toBe(true);
    await expect.poll(() => b.evaluate(() => !!(window as any).__strike?.sim)).toBe(true);
    return { a, b, idA, idB, room };
}

test('online: two browsers on opposite teams — each sees the other move, a shot hurts, the rounds agree, the match ends for both', async ({ browser }) => {
    test.setTimeout(180_000);
    const { a, b, idA, idB } = await onlinePair(browser, { mode: 'quick', size: 3, diff: 'easy' });
    const rA = await a.evaluate(() => (window as any).__strike.sim.fighters.map((f: any) => f.id + ':' + f.agent + ':' + f.team));
    expect(await b.evaluate(() => (window as any).__strike.sim.fighters.map((f: any) => f.id + ':' + f.agent + ':' + f.team))).toEqual(rA);
    const fa = await fighterOf(a, idA), fb = await fighterOf(a, idB);
    expect(fa.team).not.toBe(fb.team);
    const sim = await a.evaluate(() => (window as any).__wt.net.rooms.current.sim as string);
    const [S, O] = sim === idA ? [a, b] : [b, a];
    // the sim ends the buy phase; both go live
    await goLive(S);
    await expect.poll(() => round(a).then((r) => r?.phase), { timeout: 5000 }).toBe('live');
    await expect.poll(() => round(b).then((r) => r?.phase), { timeout: 5000 }).toBe('live');
    // the bots stay put (on the sim's screen, where they're run) so they don't get in the way
    await S.evaluate(() => { const S = (window as any).__strike.sim; for (const f of S.fighters) if (!f.human) { f.lockT = 1e6; } });
    // A walks; B sees it
    await a.locator('canvas.wt-view').click({ position: { x: 900, y: 500 } });
    await b.locator('canvas.wt-view').click({ position: { x: 900, y: 500 } });
    const seen0 = await fighterOf(b, idA);
    await a.keyboard.down('KeyW'); await a.waitForTimeout(1000); await a.keyboard.up('KeyW');
    await a.waitForTimeout(500);
    const seen1 = await fighterOf(b, idA), real = await fighterOf(a, idA);
    expect(Math.hypot(real.x - seen0.x, real.z - seen0.z)).toBeGreaterThan(5);
    expect(Math.hypot(seen1.x - real.x, seen1.z - real.z)).toBeLessThan(3);
    expect(seen1.local).toBe(false);
    const o0 = await fighterOf(a, idB);
    await b.keyboard.down('KeyW'); await b.waitForTimeout(800); await b.keyboard.up('KeyW');
    await b.waitForTimeout(500);
    const o1 = await fighterOf(a, idB), oReal = await fighterOf(b, idB);
    expect(Math.hypot(o1.x - o0.x, o1.z - o0.z)).toBeGreaterThan(4);
    expect(Math.hypot(o1.x - oReal.x, o1.z - oReal.z)).toBeLessThan(3);
    // B stands in the open in front of A; A shoots; the hit goes to B's game
    await a.evaluate(() => { const S = (window as any).__strike.sim; S.me.lo.primary = 'reaper'; S.me.mag.primary = 30; S.switchWeapon(S.me, 'primary'); });
    await a.waitForTimeout(800);
    const bIdx = (await fighterOf(a, idB)).idx;
    let spot: { x: number; z: number; yaw: number; pitch: number } | null = null;
    for (let tries = 0; tries < 10; tries++) {
        // put B where A's line-up wants it (on A's screen), and move B's own fighter there
        await a.evaluate((i) => (window as any).__strike.sim.fighters[i].ff = 0, bIdx);
        expect(await lineUp(a, bIdx, 10)).toBe(true);
        spot = await a.evaluate((i) => { const S = (window as any).__strike.sim, f = S.fighters[i]; return { x: f.pos.x, z: f.pos.z, yaw: S.aim.yaw, pitch: S.aim.pitch }; }, bIdx);
        await b.evaluate((s) => { const S = (window as any).__strike.sim, m = S.me; m.pos.set(s.x, 0.5, s.z); m.body.set(s.x, 0.5, s.z); m.vel.set(0, 0, 0); m.ff = 0; m.shield = 0; }, spot!);
        await a.waitForTimeout(500);
        await a.evaluate((s) => { const S = (window as any).__strike.sim; S.aim.yaw = s.yaw; S.aim.pitch = s.pitch; }, spot!);
        await a.mouse.down(); await a.waitForTimeout(100); await a.mouse.up(); await a.waitForTimeout(400);
        if ((await fighterOf(b, idB)).hp < 100) break;
    }
    await expect.poll(() => fighterOf(b, idB).then((f) => f.hp), { timeout: 3000 }).toBeLessThan(100);
    await expect.poll(() => fighterOf(a, idB).then((f) => f.hp), { timeout: 3000 }).toBeLessThan(100);
    await shot(a, 'online-a');
    await shot(b, 'online-b');
    // B is wiped out with B's team: the sim ends the round; both screens agree on who won and the score
    await S.evaluate((idB) => { const S = (window as any).__strike.sim; for (const f of S.fighters) if (!f.human && f.team === S.fighters.find((x: any) => x.id === idB).team) { f.ff = 0; S.damage(f, 999, null, 1, 'pip'); } }, idB);
    await b.evaluate(() => { const S = (window as any).__strike.sim; S.me.ff = 0; S.damage(S.me, 999, null, 1, 'pip'); });
    await expect.poll(() => round(a).then((r) => r?.phase), { timeout: 5000 }).toBe('end');
    await expect.poll(() => round(b).then((r) => r?.phase), { timeout: 5000 }).toBe('end');
    const ra = (await round(a))!, rb = (await round(b))!;
    expect(rb.win).toBe(ra.win); expect(rb.score).toEqual(ra.score);
    expect(ra.win).toBe(fa.team);
    await expect.poll(() => round(O).then((r) => r?.n), { timeout: 10_000 }).toBe(2);
    expect((await round(S))!.n).toBe(2);
    // B is alive again on both screens
    await expect.poll(() => fighterOf(a, idB).then((f) => f.dead), { timeout: 5000 }).toBe(false);
    // A's team takes the match
    await S.evaluate((t) => { (window as any).__strike.sim.score[t] = 3; }, fa.team);
    await goLive(S);
    await expect.poll(() => round(O).then((r) => r?.phase), { timeout: 5000 }).toBe('live');
    await S.evaluate((idB) => { const S = (window as any).__strike.sim; const t = S.fighters.find((x: any) => x.id === idB).team; for (const f of S.fighters) if (!f.human && f.team === t) { f.ff = 0; S.damage(f, 999, null, 1, 'pip'); } }, idB);
    await b.evaluate(() => { const S = (window as any).__strike.sim; S.me.ff = 0; S.damage(S.me, 999, null, 1, 'pip'); });
    await expect(a.locator('.strike-res h2')).toContainText('VICTORY', { timeout: 10_000 });
    await expect(b.locator('.strike-res h2')).toContainText('DEFEAT', { timeout: 10_000 });
    await shot(b, 'online-results');
    await expect.poll(() => phase(a), { timeout: 35_000 }).toBe('town');
    await expect.poll(() => phase(b), { timeout: 8000 }).toBe('town');
    expect(await a.evaluate(() => (window as any).__wt.net.rooms.current?.state)).toBe('lobby');
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
});

test('online: a watcher follows along; the sim leaves and the bots and rounds carry on', async ({ browser }) => {
    test.setTimeout(180_000);
    // A (the host, so the sim on a tie) opened the game ten minutes before B: after the handover the bots' states
    // come on a clock ten minutes behind the one they came on before
    const { a, b, idA, idB, room } = await onlinePair(browser, { mode: 'std', size: 3, first: 5, diff: 'normal' }, TEN_MINUTES);
    const sim = await a.evaluate(() => (window as any).__wt.net.rooms.current.sim as string);
    expect(sim, 'the sim (who leaves) is A, the browser with the shifted clock').toBe(idA);
    const [S0, O0, stayerId] = sim === idA ? [a, b, idB] : [b, a, idA];
    await goLive(S0);
    await expect.poll(() => round(O0).then((r) => r?.phase), { timeout: 5000 }).toBe('live');
    // a third browser watches
    const c = await open(browser);
    await c.evaluate((room) => (window as any).__wt.net.rooms.watch('strike', room), room);
    await expect.poll(() => phase(c), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => c.evaluate(() => !!(window as any).__strike?.sim)).toBe(true);
    expect(await c.evaluate(() => (window as any).__strike.ctx.watching)).toBe(true);
    expect(await c.evaluate(() => (window as any).__strike.sim.me)).toBeNull();
    await expect(c.locator('.strike-wsbar')).toContainText('WATCHING');
    await expect.poll(() => round(c).then((r) => r?.phase), { timeout: 8000 }).toBe('live');
    let sent = 0;
    await c.exposeFunction('__countSend', () => { sent++; });
    await c.evaluate(() => { const m = (window as any).__wt.net.rooms.mesh; const s = m.send.bind(m); m.send = (...x: unknown[]) => { (window as any).__countSend(); return s(...x); }; });
    // the bots move on the watcher's screen
    const human = await c.evaluate(() => (window as any).__strike.sim.fighters.map((f: any) => f.human));
    await keepsMoving(c, (i) => !human[i], 1);
    // the follow camera, third person, the overview and the free camera
    await shot(c, 'watch-fp');
    await c.keyboard.press('ArrowRight'); await press(c, 'KeyV'); await c.waitForTimeout(700);
    await shot(c, 'watch-tp');
    await press(c, 'KeyO'); await c.waitForTimeout(700);
    await shot(c, 'watch-over');
    // the overview is the free camera put up high (F now would leave it, and the camera would follow a player again,
    // which moves it only when that player happens to move): fly it from here with W
    expect(await c.evaluate(() => (window as any).__strike.w.mode)).toBe('free');
    const cam0 = await c.evaluate(() => (window as any).__strike.camera.position.toArray());
    await c.keyboard.down('KeyW'); await c.waitForTimeout(600); await c.keyboard.up('KeyW');
    const cam1 = await c.evaluate(() => (window as any).__strike.camera.position.toArray());
    expect(Math.hypot(cam1[0] - cam0[0], cam1[2] - cam0[2])).toBeGreaterThan(3);
    await shot(c, 'watch-free');
    await press(c, 'KeyF');
    // the watcher sees a player where they really are
    const realS = await fighterOf(O0, stayerId), seenS = await fighterOf(c, stayerId);
    expect(Math.hypot(realS.x - seenS.x, realS.z - seenS.z)).toBeLessThan(6);
    // the sim leaves
    await S0.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(S0)).toBe('town');
    const stayer = O0;
    await expect.poll(() => stayer.evaluate(() => (window as any).__wt.net.rooms.current?.sim), { timeout: 10_000 }).toBe(stayerId);
    await expect.poll(() => stayer.evaluate(() => (window as any).__strike.sim.fighters.filter((f: any) => !f.human).every((f: any) => f.local)), { timeout: 5000 }).toBe(true);
    await expect.poll(() => fighterOf(stayer, sim).then((f) => f.gone)).toBe(true);
    await expect.poll(() => fighterOf(c, sim).then((f) => f.gone), { timeout: 5000 }).toBe(true);
    // the bots carry on under the new sim, on its screen and on the watcher's
    await keepsMoving(stayer, (i) => !human[i], 1);
    await keepsMoving(c, (i) => !human[i], 1);
    // and the rounds: time runs out, the round ends, the next one starts on both screens
    const n0 = (await round(stayer))!.n;
    await stayer.evaluate(() => { const S = (window as any).__strike.sim; if (S.rd.phase === 'buy') S.rd.t = 0.02; });
    await stayer.waitForTimeout(300);
    await stayer.evaluate(() => { const S = (window as any).__strike.sim; if (S.rd.phase === 'live') S.rd.t = 0.05; });
    await expect.poll(() => round(stayer).then((r) => r?.n), { timeout: 12_000 }).toBeGreaterThan(n0);
    await expect.poll(() => round(c).then((r) => r?.n), { timeout: 5000 }).toBe((await round(stayer))!.n);
    await shot(c, 'watch-after-sim-left');
    // the stayer's team wins: the watcher sees the result and goes back to town with everyone
    await stayer.evaluate(() => { const S = (window as any).__strike.sim; S.sendEnd(S.me.team); });
    await expect(c.locator('.strike-res')).toBeVisible({ timeout: 10_000 });
    await expect(c.locator('.strike-res h2')).toContainText('WINS');
    await shot(c, 'watch-results');
    await expect.poll(() => phase(stayer), { timeout: 35_000 }).toBe('town');
    await expect.poll(() => phase(c), { timeout: 10_000 }).toBe('town');
    expect(sent).toBe(0);
    for (const p of [a, b, c]) expect(errorsOf(p)).toEqual([]);
});
