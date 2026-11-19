// Wobbly Soccer end to end: the arcade cabinet opens the lobby; solo in every mode (the keys move and charge-jump the
// blob, a dig, a goal, a short match to full time and back to town); 2v2 with bots; same keyboard; online with two
// browsers (each sees the other move, the ball and score agree, a goal on both, the end for both); the sim leaving
// mid-match; a third browser watching; a phone in landscape; the stage at several window sizes.
// Driven through window.__wt and the match's own window.__soccer. SOCCER_SHOTS=<folder> saves screenshots.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { newPage, TEN_MINUTES, type PageOpts } from './harness/clock';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SHOTS = process.env.SOCCER_SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
async function shot(p: Page, name: string): Promise<void> { if (SHOTS) await p.screenshot({ path: join(SHOTS, name + '.png') }); }

async function open(browser: Browser, ctxOpts: PageOpts = {}, query = ''): Promise<Page> {
    const page = await newPage(browser, ctxOpts);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as unknown as { errors: string[] }).errors = errors;
    // Vite's hot-reload socket goes nowhere: other people editing files mustn't reload a page in the middle of a match
    await page.routeWebSocket((url) => url.pathname === '/' && url.searchParams.has('token'), () => { /* never connected to the dev server */ });
    // other games are being written alongside this one: a game whose definition doesn't build yet is left out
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
/** the match's phase (countdown, playing, goal, duel, over) */
const gphase = (p: Page) => p.evaluate(() => (window as any).__soccer?.game.s.phase as string | undefined);
const score = (p: Page) => p.evaluate(() => (window as any).__soccer.game.s.score as [number, number]);
const me = (p: Page) => p.evaluate(() => { const g = (window as any).__soccer.game, a = g.s.players[g.me]; return { x: a.x, y: a.y, vx: a.vx, vy: a.vy, charge: a.chargeAmount, charging: a.isCharging, angle: a.angle, dig: a.digCharge }; });
const ball = (p: Page, i = 0) => p.evaluate((i) => { const b = (window as any).__soccer.game.s.balls[i]; return { x: b.x, y: b.y, vx: b.vx, vy: b.vy }; }, i);

async function solo(p: Page, cfg: Record<string, unknown>, pick: Record<string, unknown> = {}): Promise<void> {
    await p.evaluate(([c, k]) => (window as any).__wt.games.playSolo('soccer', c, k), [cfg, pick] as const);
    await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => p.evaluate(() => !!(window as any).__soccer), { timeout: 10_000 }).toBe(true);
}
const toPlay = (p: Page) => expect.poll(() => gphase(p), { timeout: 8000 }).toBe('playing');
const leave = async (p: Page) => { await p.evaluate(() => (window as any).__wt.games.leave()); await expect.poll(() => phase(p)).toBe('town'); };
/** freeze the bots (they'd interfere with a test of my own keys) */
const benchBots = (p: Page) => p.evaluate(() => { const g = (window as any).__soccer.game; g.s.players.forEach((q: any, i: number) => { if (q.isBot) g.s.brains[i] = null; }); });
/** put ball 0 into a goal: 1 = the right goal (blue scores), 2 = the left */
const putBall = (p: Page, side: 1 | 2) => p.evaluate((side) => { const s = (window as any).__soccer.game.s, b = s.balls[0]; b.x = side === 1 ? s.fieldW - 40 : 40; b.y = 450; b.vx = 0; b.vy = 0; }, side);

test.describe.configure({ mode: 'serial' });

test('town: the Wobbly Soccer cabinet in the arcade opens the lobby', async ({ browser }) => {
    const a = await open(browser);
    const spot = await a.evaluate(() => { const i = (window as any).__wt.town.interactables.find((x: any) => x.obj === 'Wobbly Soccer'); return { x: i.x, z: i.z }; });
    await a.evaluate(({ x, z }) => (window as any).__wt.town.teleport(x, 0.5, z, 0), spot);
    // the prompt (read from the HUD store: the UI's own look is being redesigned)
    await expect.poll(() => a.evaluate(async () => (await import('/src/client/state/hud.ts' as string)).hudStore.getState().prompt?.obj), { timeout: 5000 }).toBe('Wobbly Soccer');
    await a.keyboard.press('KeyE');
    await expect.poll(() => a.evaluate(() => (window as any).__game.getState().lobby)).toBe('soccer');
    await a.waitForTimeout(800);
    await shot(a, 'lobby');
    // the look choices were filled in from the cosmetics list
    expect(await a.evaluate(async () => {
        const { def } = await import('/src/client/games/soccer/def.ts' as string);
        return def.picks.map((o: any) => o.choices.length);
    })).toEqual([138, 137, 56, 76]);
    expect(errorsOf(a)).toEqual([]);
});

test('solo: every mode starts with the right field, balls and gravity; leave goes back to town', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser);
    const want: Record<string, { balls: number; gravity: number; info: RegExp }> = {
        classic: { balls: 1, gravity: 0.45, info: /FIRST TO 3/ },
        timed: { balls: 1, gravity: 0.45, info: /1:00/ },
        golden: { balls: 1, gravity: 0.45, info: /GOLDEN GOAL/ },
        multi: { balls: 3, gravity: 0.45, info: /MULTI-BALL · FIRST TO 3/ },
        moon: { balls: 1, gravity: 0.3, info: /MOON BALL/ },
        infinite: { balls: 1, gravity: 0.45, info: /INFINITE/ },
    };
    for (const [mode, w] of Object.entries(want)) {
        await solo(a, { mode, target: 3, time: 60 });
        expect(await inTown(a)).toBe(false);
        const g = await a.evaluate(() => { const s = (window as any).__soccer.game.s; return { balls: s.balls.length, gravity: s.gravity, players: s.players.length }; });
        expect(g).toEqual({ balls: w.balls, gravity: w.gravity, players: 2 });
        await expect(a.locator('.soccer-score')).toBeVisible();
        await expect(a.locator('.soccer-info')).toHaveText(w.info);
        await expect(a.locator('canvas.soccer-stage')).toHaveCount(1);
        if (mode === 'classic') { await a.waitForTimeout(700); await shot(a, 'solo-countdown'); }
        await toPlay(a);
        await a.waitForTimeout(500);
        await shot(a, `mode-${mode}`);
        await leave(a);
        expect(await inTown(a)).toBe(true);
        await expect(a.locator('canvas.soccer-stage')).toHaveCount(0);
    }
    expect(errorsOf(a)).toEqual([]);
});

test('solo: the keys lean, charge-jump and dig the blob; a goal; a short match reaches full time and goes back to town', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser);
    await solo(a, { mode: 'classic', target: 3, couch: 'off' }, { skin: 'tiger', hat: 'crown', boots: 'cleats', acc: 'shades' });
    expect(await a.evaluate(() => (window as any).__soccer.game.s.players[0].look)).toEqual({ skin: 'tiger', hat: 'crown', boots: 'cleats', acc: 'shades' });
    await expect(a.locator('.soccer-hint')).toBeVisible();
    await toPlay(a);
    await benchBots(a);
    await expect(a.locator('.soccer-hint')).toHaveCount(0);
    await a.locator('canvas.wt-view').click({ position: { x: 20, y: 300 } });   // focus the page
    // lean right with D: the blob tips over and shuffles along the ground
    const m0 = await me(a);
    await a.keyboard.down('KeyD'); await a.waitForTimeout(700);
    const m1 = await me(a);
    await a.keyboard.up('KeyD');
    expect(m1.angle).toBeGreaterThan(0.3);
    expect(m1.x).toBeGreaterThan(m0.x + 10);
    await a.waitForTimeout(500);
    // hold W: it charges (60 frames is full) and squashes; let go: it launches
    await a.keyboard.down('KeyW');
    await a.waitForTimeout(1250);
    const c = await me(a);
    expect(c.charging).toBe(true);
    expect(c.charge).toBe(60);
    await shot(a, 'charged');
    await a.keyboard.up('KeyW');
    await expect.poll(async () => (await me(a)).y, { timeout: 3000 }).toBeLessThan(300);
    await a.waitForTimeout(150);
    await shot(a, 'jump');
    await expect.poll(async () => (await me(a)).y, { timeout: 5000 }).toBeGreaterThan(440);
    // the arrows work too when nobody else is on them
    await a.keyboard.down('ArrowLeft'); await a.waitForTimeout(300);
    expect((await me(a)).angle).toBeLessThan(-0.2);
    await a.keyboard.up('ArrowLeft');
    // a dig: the ball at my feet, tap S
    await a.evaluate(() => { const g = (window as any).__soccer.game, p = g.s.players[g.me], b = g.s.balls[0]; b.x = p.x + 55; b.y = 462; b.vx = 0; b.vy = 0; p.digCD = 0; });
    await a.keyboard.down('KeyS'); await a.waitForTimeout(250); await a.keyboard.up('KeyS');
    await expect.poll(async () => (await ball(a)).y, { timeout: 2000 }).toBeLessThan(400);
    // a goal: GOAL! on the stage, the score in the HUD
    await putBall(a, 1);
    await expect.poll(() => score(a)).toEqual([1, 0]);
    await expect(a.locator('.soccer-num.is-blue')).toHaveText('1');
    expect(await a.evaluate(() => (window as any).__soccer.game.disp.fx.banner?.text)).toBe('GOAL!');
    await a.waitForTimeout(350);
    await shot(a, 'goal');
    // two more and it's over
    await a.evaluate(() => { (window as any).__soccer.game.s.score = [2, 0]; });
    await expect.poll(() => gphase(a), { timeout: 8000 }).toBe('playing');
    await putBall(a, 1);
    await expect(a.locator('.soccer-card')).toBeVisible({ timeout: 8000 });
    await expect(a.locator('.soccer-winner')).toContainText('Wins!');
    await expect(a.locator('.soccer-final')).toHaveText('3–0');
    await a.waitForTimeout(600);
    await shot(a, 'fulltime');
    // Rematch (Enter): a fresh match
    await a.keyboard.press('Enter');
    await expect(a.locator('.soccer-card')).toHaveCount(0);
    expect(await score(a)).toEqual([0, 0]);
    expect(await gphase(a)).toBe('countdown');
    // and the same again, then Back to town
    await toPlay(a);
    await a.evaluate(() => { (window as any).__soccer.game.s.score = [2, 1]; });
    await putBall(a, 2);
    await expect.poll(() => score(a)).toEqual([2, 2]);
    await expect.poll(() => gphase(a), { timeout: 8000 }).toBe('playing');
    await putBall(a, 2);
    await expect(a.locator('.soccer-card')).toBeVisible({ timeout: 8000 });
    await a.locator('.soccer-card button', { hasText: 'Back to town' }).click();
    await expect.poll(() => phase(a)).toBe('town');
    expect(await inTown(a)).toBe(true);
    expect(errorsOf(a)).toEqual([]);
});

test('solo: 2v2 with bots plays, the bots kick and score; every arena draws; the long field', async ({ browser }) => {
    test.setTimeout(180_000);
    const a = await open(browser);
    await solo(a, { mode: 'infinite', size: 2, diff: 'hard' });
    const ents = await a.evaluate(() => { const g = (window as any).__soccer.game; return g.roster.map((r: any, i: number) => ({ team: r.team, bot: r.bot, mine: i === g.me })); });
    expect(ents).toHaveLength(4);
    expect(ents.filter((e: any) => e.team === 1)).toHaveLength(2);
    expect(ents.filter((e: any) => e.bot)).toHaveLength(3);
    expect(ents[0].mine).toBe(true);
    await toPlay(a);
    await a.evaluate(() => { (window as any).__soccer.game.auto = true; });   // a bot plays me too
    await expect.poll(async () => { const s = await score(a); return s[0] + s[1]; }, { timeout: 120_000 }).toBeGreaterThanOrEqual(1);
    await shot(a, '2v2');
    await leave(a);
    for (const arena of ['night', 'sunset', 'neon', 'beach', 'stadium_snow', 'wild_volcano']) {
        await solo(a, { arena, ball: arena === 'neon' ? 'fire' : 'classic' });
        await toPlay(a);
        await a.waitForTimeout(400);
        await shot(a, 'arena-' + arena);
        await leave(a);
    }
    // the long field: the camera follows the ball, the minimap shows
    await solo(a, { field: 'long' });
    await toPlay(a);
    await a.evaluate(() => { const b = (window as any).__soccer.game.s.balls[0]; b.x = 1700; b.vx = 0; });
    await expect.poll(() => a.evaluate(() => (window as any).__soccer.game.disp.fx.camX), { timeout: 3000 }).toBeGreaterThan(900);
    await shot(a, 'long-field');
    await leave(a);
    expect(errorsOf(a)).toEqual([]);
});

test('solo: same keyboard: a friend on the arrows plays the other side; four players in 2v2', async ({ browser }) => {
    const a = await open(browser);
    await solo(a, { couch: 'vs' });
    const r = await a.evaluate(() => (window as any).__soccer.game.roster.map((x: any) => [x.team, x.bot, x.keys ?? null]));
    expect(r).toEqual([[1, false, 'p1'], [2, false, 'arrows']]);
    await toPlay(a);
    await a.locator('canvas.wt-view').click({ position: { x: 20, y: 300 } });
    await a.keyboard.down('ArrowUp'); await a.keyboard.down('KeyW');
    await a.waitForTimeout(400);
    expect(await a.evaluate(() => (window as any).__soccer.game.s.players.map((p: any) => p.isCharging))).toEqual([true, true]);
    await a.keyboard.up('ArrowUp'); await a.keyboard.up('KeyW');
    await leave(a);
    await solo(a, { couch: 'four' });
    expect(await a.evaluate(() => (window as any).__soccer.game.roster.map((x: any) => x.keys))).toEqual(['p1', 'arrows', 'tfhg', 'ijkl']);
    await toPlay(a);
    await a.keyboard.down('KeyI'); await a.keyboard.down('KeyT');
    await a.waitForTimeout(300);
    expect(await a.evaluate(() => (window as any).__soccer.game.s.players.map((p: any) => p.isCharging))).toEqual([false, false, true, true]);
    await a.keyboard.up('KeyI'); await a.keyboard.up('KeyT');
    await shot(a, 'couch-four');
    await leave(a);
    expect(errorsOf(a)).toEqual([]);
});

test('phone: touch buttons lean, charge the jump and dig, in landscape', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, '&touch');
    await solo(a, { size: 1 });
    for (const act of ['soc_p1_l', 'soc_p1_r', 'soc_p1_j', 'soc_p1_d']) await expect(a.locator(`.wt-btn[data-action="${act}"]`)).toBeVisible();
    // the lean buttons sit on the left, the jump on the right
    const lb = await a.locator('.wt-btn[data-action="soc_p1_l"]').boundingBox(), jb = await a.locator('.wt-btn[data-action="soc_p1_j"]').boundingBox();
    expect(lb!.x).toBeLessThan(150); expect(jb!.x).toBeGreaterThan(844 - 150);
    // the town's own buttons (jump, run, zoom) are put away
    for (const act of ['jump', 'sprint', 'zoomInTap', 'zoomOutTap']) await expect(a.locator(`.wt-btn[data-action="${act}"]`)).toBeHidden();
    await toPlay(a);
    await benchBots(a);
    const press = (act: string, down: boolean) => a.evaluate(([act, down]) => {
        const b = document.querySelector(`.wt-btn[data-action="${act}"]`)!;
        b.dispatchEvent(new PointerEvent(down ? 'pointerdown' : 'pointerup', { pointerId: 9, pointerType: 'touch', bubbles: true }));
    }, [act, down] as const);
    await press('soc_p1_r', true); await a.waitForTimeout(400);
    expect((await me(a)).angle).toBeGreaterThan(0.3);
    await press('soc_p1_r', false);
    await press('soc_p1_j', true); await a.waitForTimeout(700);
    expect((await me(a)).charging).toBe(true);
    await shot(a, 'phone-charge');
    await press('soc_p1_j', false);
    await expect.poll(async () => (await me(a)).y, { timeout: 3000 }).toBeLessThan(380);
    await a.evaluate(() => { const g = (window as any).__soccer.game, p = g.s.players[g.me], b = g.s.balls[0]; p.x = 300; p.y = 448; p.vx = p.vy = 0; b.x = 355; b.y = 462; b.vx = 0; b.vy = 0; p.digCD = 0; });
    await a.waitForTimeout(50);
    await press('soc_p1_d', true); await a.waitForTimeout(120); await press('soc_p1_d', false);
    await expect.poll(async () => (await ball(a)).vy, { timeout: 2000 }).toBeLessThan(-5);
    await a.waitForTimeout(300);
    await shot(a, 'phone');
    // the stage canvas is the phone's size at its pixel ratio
    // (capped by the quality setting: 1.5 on low, which phones get)
    const fit = await a.evaluate(() => { const c = document.querySelector('canvas.soccer-stage') as HTMLCanvasElement, q = (window as any).__wt.engine.quality; return { w: c.width, h: c.height, k: Math.min(2, q === 'low' ? 1.5 : q === 'medium' ? 2 : 3) }; });
    expect(fit).toEqual({ w: Math.round(844 * fit.k), h: Math.round(390 * fit.k), k: fit.k });
    await leave(a);
    expect(errorsOf(a)).toEqual([]);
});

test('the stage scales to fit any window, letterboxed, crisp at the pixel ratio', async ({ browser }) => {
    const a = await open(browser);
    await solo(a, {});
    await toPlay(a);
    for (const [w, h] of [[1280, 720], [800, 800], [1600, 700], [600, 900]]) {
        await a.setViewportSize({ width: w, height: h });
        await a.waitForTimeout(300);
        const r = await a.evaluate(() => {
            const c = document.querySelector('canvas.soccer-stage') as HTMLCanvasElement, g = c.getContext('2d')!, k = c.width / innerWidth;
            const s = Math.min(innerWidth / 1024, innerHeight / 576), sw = 1024 * s, sh = 576 * s, x0 = (innerWidth - sw) / 2, y0 = (innerHeight - sh) / 2;
            const px = (x: number, y: number) => Array.from(g.getImageData(Math.floor(x * k), Math.floor(y * k), 1, 1).data.slice(0, 3));
            return {
                size: [c.width, c.height], dpr: devicePixelRatio,
                inside: px(x0 + sw / 2, y0 + sh * 0.95),                // the ground, inside the stage
                outside: x0 > 4 ? px(x0 / 2, innerHeight / 2) : y0 > 4 ? px(innerWidth / 2, y0 / 2) : null,
            };
        });
        expect(r.size).toEqual([Math.round(w * r.dpr), Math.round(h * r.dpr)]);
        if (r.outside) expect(r.outside).toEqual([18, 18, 20]);
        expect(r.inside).not.toEqual([18, 18, 20]);
        await shot(a, `scale-${w}x${h}`);
    }
    await a.setViewportSize({ width: 1280, height: 720 });
    await leave(a);
    expect(errorsOf(a)).toEqual([]);
});

async function onlinePair(browser: Browser, cfg: Record<string, unknown>, clockShiftA = 0) {
    // clockShiftA: A's page clock runs this far ahead of B's (see harness/clock.ts)
    const a = await open(browser, { clockShift: clockShiftA }), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string), idB = await b.evaluate(() => (window as any).__wt.net.id as string);
    await a.evaluate(() => (window as any).__wt.net.rooms.join('soccer', 'new', { skin: 'galaxy', hat: 'crown', boots: 'none', acc: 'none' }));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'soccer');
    const room = await a.evaluate(() => (window as any).__wt.net.rooms.current.id as string);
    await a.evaluate((c) => (window as any).__wt.net.rooms.setCfg(c), cfg as any);
    await b.evaluate((room) => (window as any).__wt.net.rooms.join('soccer', room, { skin: 'robot', hat: 'tophat', boots: 'rocket', acc: 'none' }), room);
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.members.length === 2);
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await b.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await a.evaluate(() => (window as any).__wt.games.startOnline());
    await expect.poll(() => phase(a), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => phase(b), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => b.evaluate(() => !!(window as any).__soccer), { timeout: 10_000 }).toBe(true);
    return { a, b, idA, idB, room };
}
/** where page `p` draws player `id` */
const seen = (p: Page, id: string) => p.evaluate((id) => { const g = (window as any).__soccer.game, i = g.roster.findIndex((r: any) => r.id === id), q = g.disp.players[i]; return { x: q.x, y: q.y, angle: q.angle, bot: q.isBot, i }; }, id);
const simOf = (p: Page) => p.evaluate(() => (window as any).__wt.net.rooms.current.sim as string);
const quietBots = (p: Page) => p.evaluate(() => { const g = (window as any).__soccer.game; g.s.players.forEach((q: any, i: number) => { if (q.isBot) g.s.brains[i] = null; }); });

test('online: two players see each other move, the ball and the score agree, a goal on both, the match ends for both', async ({ browser }) => {
    test.setTimeout(180_000);
    const { a, b, idA, idB } = await onlinePair(browser, { size: 1, target: 3, diff: 'easy', mode: 'classic' });
    // the same roster on both screens, with their own looks, on opposite teams
    const rA = await a.evaluate(() => (window as any).__soccer.game.roster.map((e: any) => [e.id, e.team, e.bot, e.pick.skin]));
    expect(await b.evaluate(() => (window as any).__soccer.game.roster.map((e: any) => [e.id, e.team, e.bot, e.pick.skin]))).toEqual(rA);
    expect(rA.map((r: any) => r[0]).sort()).toEqual([idA, idB].sort());
    expect(new Set(rA.map((r: any) => r[1])).size).toBe(2);
    expect(rA.find((r: any) => r[0] === idB)[3]).toBe('robot');
    await expect.poll(() => gphase(a), { timeout: 8000 }).toBe('playing');
    await expect.poll(() => gphase(b), { timeout: 3000 }).toBe('playing');
    const sim = await simOf(a);
    const [S, P, sId, pId] = sim === idA ? [a, b, idA, idB] : [b, a, idB, idA];
    // the player (not the sim) leans right: the sim sees it
    await P.locator('canvas.wt-view').click({ position: { x: 20, y: 300 } });
    const p0 = await seen(S, pId);
    await P.keyboard.down('KeyD'); await P.waitForTimeout(900); await P.keyboard.up('KeyD');
    await P.waitForTimeout(400);
    const p1 = await seen(S, pId);
    expect(Math.abs(p1.x - p0.x)).toBeGreaterThan(8);
    // and its own screen agrees (drawn ahead, but close)
    expect(Math.abs((await seen(P, pId)).x - p1.x)).toBeLessThan(30);
    // the sim's player charges and jumps: the player sees it fly
    await S.locator('canvas.wt-view').click({ position: { x: 20, y: 300 } });
    await S.keyboard.down('KeyW'); await S.waitForTimeout(800); await S.keyboard.up('KeyW');
    await expect.poll(async () => (await seen(P, sId)).y, { timeout: 3000 }).toBeLessThan(380);
    await shot(P, 'online-player');
    // the player charges and jumps too: the buttons go to the sim, which runs the jump
    await P.keyboard.down('KeyW'); await P.waitForTimeout(700); await P.keyboard.up('KeyW');
    await expect.poll(async () => (await seen(S, pId)).y, { timeout: 3000 }).toBeLessThan(380);
    // the ball is in the same place on both screens (the player draws ~100 ms behind)
    await S.evaluate(() => { const b = (window as any).__soccer.game.s.balls[0]; b.x = 512; b.y = 200; b.vx = 3; b.vy = 0; });
    await S.waitForTimeout(700);
    const [bs, bp] = await Promise.all([S.evaluate(() => (window as any).__soccer.game.disp.balls[0].x), P.evaluate(() => (window as any).__soccer.game.disp.balls[0].x)]);
    expect(Math.abs(bs - bp)).toBeLessThan(40);
    // a goal: both screens show it and agree on the score
    await putBall(S, 1);
    await expect.poll(() => score(S)).toEqual([1, 0]);
    await expect.poll(() => score(P), { timeout: 3000 }).toEqual([1, 0]);
    await expect.poll(() => P.evaluate(() => (window as any).__soccer.game.disp.fx.banner?.text), { timeout: 3000 }).toBe('GOAL!');
    await expect(P.locator('.soccer-num.is-blue')).toHaveText('1');
    await P.waitForTimeout(200);
    await shot(P, 'online-goal');
    // near the end: the sim's goal ends it for both
    await expect.poll(() => gphase(S), { timeout: 8000 }).toBe('playing');
    await S.evaluate(() => { (window as any).__soccer.game.s.score = [2, 1]; });
    await putBall(S, 1);
    await expect(S.locator('.soccer-card')).toBeVisible({ timeout: 8000 });
    await expect(P.locator('.soccer-card')).toBeVisible({ timeout: 8000 });
    expect(await P.locator('.soccer-final').textContent()).toBe(await S.locator('.soccer-final').textContent());
    await expect(P.locator('.soccer-back')).toContainText('Back to the lobby in');
    await shot(P, 'online-fulltime');
    // the sim closes the match after the results have been up a while: both back in town, the room in its lobby
    await expect.poll(() => phase(S), { timeout: 30_000 }).toBe('town');
    await expect.poll(() => phase(P), { timeout: 5000 }).toBe('town');
    expect(await a.evaluate(() => (window as any).__wt.net.rooms.current?.state)).toBe('lobby');
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
});

test('online: the sim leaves mid-match, the other player carries on with the bots; a watcher sees it all', async ({ browser }) => {
    test.setTimeout(240_000);
    // A (the host, so the sim on a tie) opened the game ten minutes before B: after the handover its frames are
    // numbered by the match's tick, so this must make no difference

    const { a, b, idA, idB, room } = await onlinePair(browser, { size: 2, target: 7, diff: 'easy', mode: 'classic' }, TEN_MINUTES);
    expect(await a.evaluate(() => (window as any).__soccer.game.roster.length)).toBe(4);
    await expect.poll(() => gphase(a), { timeout: 8000 }).toBe('playing');
    // a third browser watches
    const c = await open(browser);
    await c.evaluate((room) => (window as any).__wt.net.rooms.watch('soccer', room), room);
    await expect.poll(() => phase(c), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => c.evaluate(() => !!(window as any).__soccer), { timeout: 10_000 }).toBe(true);
    expect(await c.evaluate(() => (window as any).__soccer.ctx.watching)).toBe(true);
    expect(await c.evaluate(() => (window as any).__soccer.game.me)).toBe(-1);
    let sent = 0;
    await c.exposeFunction('__countSend', () => { sent++; });
    await c.evaluate(() => { const m = (window as any).__wt.net.rooms.mesh; const s = m.send.bind(m); m.send = (...x: unknown[]) => { (window as any).__countSend(); return s(...x); }; });
    await expect(c.locator('.soccer-watch')).toBeVisible();
    // the watcher sees the bots move
    const w0 = await c.evaluate(() => (window as any).__soccer.game.disp.players.map((p: any) => p.x));
    await expect.poll(async () => {
        const w1 = await c.evaluate(() => (window as any).__soccer.game.disp.players.map((p: any) => p.x));
        return w0.filter((x: number, i: number) => Math.abs(x - w1[i]) > 3).length;
    }, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
    await shot(c, 'watch');
    // the sim walks away
    const sim = await simOf(a);
    expect(sim, 'the sim (who leaves) is A, the browser with the shifted clock').toBe(idA);
    const [leaver, stayer, stayerId] = sim === idA ? [a, b, idB] : [b, a, idA];
    await leaver.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(leaver)).toBe('town');
    await expect.poll(() => stayer.evaluate(() => (window as any).__wt.net.rooms.current?.sim), { timeout: 10_000 }).toBe(stayerId);
    // the leaver's player is a bot now, and the stayer runs every bot
    await expect.poll(() => seen(stayer, sim).then((e) => e.bot), { timeout: 5000 }).toBe(true);
    expect(await stayer.evaluate(() => (window as any).__soccer.game.s.brains.filter(Boolean).length)).toBe(3);
    // play carries on: the stayer's goal shows on the watcher
    await expect.poll(() => gphase(stayer), { timeout: 10_000 }).toBe('playing');
    const before = await score(stayer);
    await putBall(stayer, 2);
    await expect.poll(async () => { const s = await score(stayer); return s[0] + s[1]; }, { timeout: 5000 }).toBe(before[0] + before[1] + 1);
    await expect.poll(() => score(c), { timeout: 5000 }).toEqual(await score(stayer));
    // the bots still move on the watcher's screen
    await expect.poll(() => c.evaluate(() => (window as any).__soccer.game.disp.phase), { timeout: 10_000 }).toBe('playing');
    const v0 = await c.evaluate(() => (window as any).__soccer.game.disp.players.map((p: any) => p.x));
    await expect.poll(async () => {
        const v1 = await c.evaluate(() => (window as any).__soccer.game.disp.players.map((p: any) => p.x));
        return v0.filter((x: number, i: number) => Math.abs(x - v1[i]) > 3).length;
    }, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
    await shot(c, 'watch-after-sim-left');
    // the end: the watcher sees full time too
    await expect.poll(() => gphase(stayer), { timeout: 10_000 }).toBe('playing');
    await stayer.evaluate(() => { (window as any).__soccer.game.s.score = [6, 6]; });
    await putBall(stayer, 1);
    await expect.poll(() => gphase(stayer), { timeout: 10_000 }).toBe('over');
    await expect(stayer.locator('.soccer-card')).toBeVisible({ timeout: 10_000 });
    await expect(c.locator('.soccer-card')).toBeVisible({ timeout: 10_000 });
    await expect(c.locator('.soccer-card button')).toHaveText(/Stop watching/);
    await shot(c, 'watch-fulltime');
    await expect.poll(() => phase(stayer), { timeout: 30_000 }).toBe('town');
    await expect.poll(() => phase(c), { timeout: 10_000 }).toBe('town');
    expect(sent).toBe(0);
    void quietBots;
    for (const p of [a, b, c]) expect(errorsOf(p)).toEqual([]);
});
