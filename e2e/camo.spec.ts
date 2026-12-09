// Paint & Seek end to end: the pavilion in town opens the lobby; alone, a hider paints themselves (mouse and
// eyedropper) and the bots paint themselves too; a seeker tags a hider and misses; the phases run through to the
// results and back to town; low quality; a phone paints by touch; two browsers online (the seeker sees the
// hider's paint, the tag lands, the results agree, it ends for both); the sim leaving mid-match (the bots and the
// clock carry on); a third browser watching sees the paint.
// Driven through window.__wt and the match's own window.__camo. CAMO_SHOTS=<folder> saves screenshots.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { newPage, TEN_MINUTES, type PageOpts } from './harness/clock';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SHOTS = process.env.CAMO_SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
async function shot(p: Page, name: string): Promise<void> { if (SHOTS) await p.screenshot({ path: join(SHOTS, name + '.png') }); }

async function open(browser: Browser, ctxOpts: PageOpts = {}, query = ''): Promise<Page> {
    const page = await newPage(browser, ctxOpts);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as unknown as { errors: string[] }).errors = errors;
    // Vite's hot-reload socket goes nowhere: other people editing files mustn't reload a page mid-match
    await page.routeWebSocket((url) => url.pathname === '/' && url.searchParams.has('token'), () => { /* never connected to the dev server */ });
    await page.goto('/?autoplay' + query);
    await page.waitForFunction(() => (window as any).__wt?.net.status === 'on' && (window as any).__wt.engine.frames > 5, null, { timeout: 30_000 });
    await page.evaluate(async () => { (window as any).__game = (await import('/src/client/state/game.ts' as string)).gameStore; });
    return page;
}
const errorsOf = (p: Page) => (p as unknown as { errors: string[] }).errors;
const phase = (p: Page) => p.evaluate(() => (window as any).__game.getState().phase as string);
const inTown = (p: Page) => p.evaluate(() => { const w = (window as any).__wt; return w.engine.scene === w.town; });
const camoPhase = (p: Page) => p.evaluate(() => (window as any).__camo?.rules.phase as string | undefined);
const myRole = (p: Page) => p.evaluate(() => (window as any).__camo.me?.p.role as string);
/** how many cells of player i's coat (as this browser sees it) are colour c */
const cells = (p: Page, i: number | 'me', c: string) => p.evaluate(([i, c]) => { const m = (window as any).__camo, e = i === 'me' ? m.me : m.ents[i]; return e.paint.filter((x: string) => x === c).length as number; }, [i, c] as const);
/** the sim skips to the end of the current phase */
const skip = (p: Page) => p.evaluate(() => { (window as any).__camo.rules.t = 0.05; });
async function untilPhase(p: Page, ph: string, timeout = 15_000): Promise<void> { await expect.poll(() => camoPhase(p), { timeout }).toBe(ph); }

async function solo(p: Page, cfg: Record<string, unknown>, pick: Record<string, unknown> = {}): Promise<void> {
    await p.evaluate(([c, k]) => (window as any).__wt.games.playSolo('camo', c, k), [cfg, pick] as const);
    await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
    await untilPhase(p, 'intro');
}

/** in the hide phase, as a hider: mirror mode, pick a colour, drag the mouse over myself */
async function paintMe(p: Page, col: string): Promise<number> {
    await p.keyboard.press('KeyQ');
    await expect.poll(() => p.evaluate(() => (window as any).__camo.paintMode)).toBe(true);
    await p.waitForTimeout(500);   // the mirror camera settles
    await p.evaluate((c) => (window as any).__camo.pickColor(c), col);
    // the middle of the screen is my torso
    await p.mouse.move(640, 360); await p.mouse.down();
    for (let k = 0; k <= 10; k++) await p.mouse.move(610 + k * 6, 300 + k * 12);
    await p.mouse.up();
    return cells(p, 'me', col);
}

/** a seeker stands a few steps from hider h, looking at their middle; then the next frame's camera is set up */
async function faceHider(p: Page, h: number): Promise<void> {
    await p.evaluate((h) => {
        const m = (window as any).__camo, H = m.ents[h].ch, me = m.me.ch, B = m.map.boxes;
        // the direction from the hider with the most room
        let best = 0, bd = -1;
        for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2, r = B.ray({ x: H.x, y: H.y + 2, z: H.z }, { x: Math.sin(a), y: 0, z: Math.cos(a) }, 12); const d = r ? r.t : 99; if (d > bd) { bd = d; best = a; } }
        const dist = Math.min(6, bd - 1.5), x = H.x + Math.sin(best) * dist, z = H.z + Math.cos(best) * dist;
        me.place(x, H.y, z, best + Math.PI);
        m.cy = best;   // the camera looks along -(sin cy, cos cy): back at the hider
        const hy = H.y + 3.0 * H.av.root.scale.y; m.cp = Math.atan2(H.y + 4.7 - hy, dist);
    }, h);
    await p.waitForTimeout(150);
    // then look straight at their torso as it's drawn (a pose can shift it off their feet)
    await p.evaluate((h) => {
        const m = (window as any).__camo, t = m.ents[h].skin.M.main[1], me = m.me.ch.av.root.position;
        t.updateMatrixWorld(true); const e = t.matrixWorld.elements, tx = e[12], ty = e[13], tz = e[14];
        const ex = me.x, ey = me.y + 4.7, ez = me.z;
        m.cy = Math.atan2(-(tx - ex), -(tz - ez)); m.cp = Math.atan2(ey - ty, Math.hypot(tx - ex, tz - ez));
    }, h);
    await p.waitForTimeout(150);
}

test.describe.configure({ mode: 'serial' });

test('town: the paint pavilion opens the Paint & Seek lobby', async ({ browser }) => {
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.town.teleport(249, 0.5, -24, 0));
    await a.waitForTimeout(500);
    await expect(a.locator('.wt-prompt .obj')).toHaveText('Paint & Seek');
    await a.keyboard.press('KeyE');
    await expect.poll(() => a.evaluate(() => (window as any).__game.getState().lobby)).toBe('camo');
    await a.evaluate(() => { const w = (window as any).__wt; w.town.teleport(226, 0.5, -24, 0); w.town.rig.yaw = 0.35; w.town.rig.pitch = 0.1; w.town.rig.distT = 9; w.town.rig.snap?.(); (window as any).__game.setState({ lobby: null }); });
    await a.waitForTimeout(1500);
    await shot(a, 'town-pavilion');
    expect(errorsOf(a)).toEqual([]);
});

test('solo: hide and paint, the bots paint too, then seek: a find and a miss; the phases run to the results and back to town', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser);
    await solo(a, { players: 4, rounds: 2, hide: 45, hunt: 120, diff: 'normal' }, { body: 'small' });
    expect(await inTown(a)).toBe(false);
    expect(await a.evaluate(() => (window as any).__camo.ents.length)).toBe(4);
    // round 1: a bot seeks first, so I hide
    expect(await myRole(a)).toBe('hider');
    await expect(a.locator('.camo-role b')).toContainText('HIDER');
    await shot(a, 'intro');
    await untilPhase(a, 'hide');
    await expect(a.locator('.camo-top')).toContainText('Paint & hide');
    await expect(a.locator('.camo-paint')).toBeVisible();
    await a.locator('canvas.wt-view').click({ position: { x: 640, y: 360 } });
    await a.waitForTimeout(300);
    await shot(a, 'hide-hider');
    // the eyedropper: the colour at the crosshair
    const aim = await a.evaluate(() => (window as any).__camo.aimSample() as string | null);
    expect(aim).toMatch(/^#[0-9a-f]{6}$/);
    const n = await paintMe(a, '#ff0000');
    expect(n).toBeGreaterThan(10);
    await expect(a.locator('.camo-paint.on')).toBeVisible();
    await a.mouse.move(900, 200);
    await shot(a, 'paintmode');
    // a click on the scenery in mirror mode picks its colour up
    const picked = await a.evaluate(() => { const m = (window as any).__camo, e = (window as any).__wt.engine; for (const [x, y] of [[100, 100], [1180, 120], [100, 600], [1180, 600], [640, 80]]) { const r = m.pointAt(x, y); if (r && !r.body) return [x, y, r.hex]; } return null; });
    expect(picked).not.toBeNull();
    await a.mouse.click(picked![0] as number, picked![1] as number);
    expect(await a.evaluate(() => (window as any).__camo.col)).toBe(picked![2]);
    // the picker and brushes in the panel
    await a.locator('.camo-paint .cachips').nth(0).locator('button', { hasText: 'Big' }).click();
    expect(await a.evaluate(() => (window as any).__camo.bsize)).toBe(2);
    await a.locator('.camo-paint .cachips').nth(2).locator('button', { hasText: 'Arms up' }).click();
    expect(await a.evaluate(() => (window as any).__camo.myPose)).toBe('up');
    await a.locator('.camo-paint .cachips').nth(1).locator('button', { hasText: 'Tiny' }).click();
    expect(await a.evaluate(() => (window as any).__camo.myBody)).toBe('tiny');
    await a.locator('.camo-paint .cachips').nth(1).locator('button', { hasText: 'Small' }).click();
    const box = await a.locator('.camo-pick canvas').first().boundingBox();
    await a.mouse.click(box!.x + box!.width * 0.9, box!.y + box!.height * 0.2);
    const pc = await a.evaluate(() => (window as any).__camo.col as string);
    expect(pc).not.toBe(picked![2]);
    expect(await a.evaluate(() => (window as any).__camo.sw.length)).toBeGreaterThan(0);
    await shot(a, 'tools');
    await a.keyboard.press('KeyQ');
    expect(await a.evaluate(() => (window as any).__camo.paintMode)).toBe(false);
    await a.waitForTimeout(400);
    await shot(a, 'painted');
    // the bot hiders paint themselves over the hiding time
    await a.evaluate(() => { (window as any).__camo.rules.t = 3; });
    await untilPhase(a, 'hunt');
    const botPaint = await a.evaluate(() => (window as any).__camo.ents.filter((e: any) => e.p.bot && e.p.role === 'hider').map((e: any) => e.paint.filter((c: string) => c !== '#ffffff').length) as number[]);
    expect(botPaint.length).toBe(2);
    expect(Math.min(...botPaint)).toBeGreaterThan(500);
    await expect(a.locator('.camo-top')).toContainText('Keep still');
    await a.waitForTimeout(1500);
    await shot(a, 'hunt-hider');
    // let the bot seeker hunt for a bit, then the round ends
    await a.waitForTimeout(3000);
    await skip(a);
    await untilPhase(a, 'reveal');
    await shot(a, 'reveal');
    await skip(a);
    await untilPhase(a, 'intro');
    // round 2: I seek
    expect(await myRole(a)).toBe('seeker');
    await expect(a.locator('.camo-role b')).toContainText('SEEKER');
    await skip(a);
    await untilPhase(a, 'hide');
    await expect(a.locator('.camo-blind')).toBeVisible();
    await shot(a, 'hide-seeker');
    await skip(a);
    await untilPhase(a, 'hunt');
    await expect(a.locator('.camo-blind')).toHaveCount(0);
    expect(await a.evaluate(() => (window as any).__camo.firstPerson())).toBe(true);
    await a.waitForTimeout(500);
    await shot(a, 'hunt-seeker');
    // a miss: looking at the floor
    const me = await a.evaluate(() => (window as any).__camo.me.i as number);
    const s0 = await a.evaluate(() => (window as any).__camo.me.p.score as number);
    await a.evaluate(() => { const m = (window as any).__camo; m.me.p.score = 50; m.cp = 1.3; });
    await a.waitForTimeout(150);
    await a.evaluate(() => (window as any).__camo.tryTag());
    expect(await a.evaluate(() => (window as any).__camo.me.p.misses)).toBe(1);
    expect(await a.evaluate(() => (window as any).__camo.me.p.score)).toBe(40);
    expect(await a.evaluate(() => (window as any).__camo.tagCd)).toBeGreaterThan(1.5);
    await expect(a.locator('.camo-cd')).toBeVisible();
    await shot(a, 'miss');
    void s0; void me;
    // a find: a hider right in front of me
    await a.evaluate(() => { (window as any).__camo.tagCd = 0; });
    const h = await a.evaluate(() => (window as any).__camo.ents.find((e: any) => e.p.role === 'hider' && !e.p.found).i as number);
    await faceHider(a, h);
    await shot(a, 'aim-at-hider');
    await a.evaluate(() => (window as any).__camo.tryTag());
    await expect.poll(() => a.evaluate((h) => (window as any).__camo.ents[h].p.found, h)).toBe(true);
    expect(await a.evaluate(() => (window as any).__camo.me.p.finds)).toBe(1);
    expect(await a.evaluate(() => (window as any).__camo.me.p.score)).toBe(140);
    expect(await a.evaluate((h) => (window as any).__camo.ents[h].p.role, h)).toBe('seeker');   // found hiders join the seekers
    await a.waitForTimeout(300);
    await shot(a, 'found');
    // to the end: the results, then Back to Town
    await skip(a); await untilPhase(a, 'reveal');
    await skip(a); await untilPhase(a, 'over');
    await expect(a.locator('.camo-res')).toBeVisible();
    await expect(a.locator('.camo-res .atrow')).toHaveCount(5);
    await expect(a.locator('.camo-res button.solid')).toContainText('Rematch');
    await shot(a, 'results');
    await a.locator('.camo-res button', { hasText: 'Back to Town' }).click();
    await expect.poll(() => phase(a)).toBe('town');
    expect(await inTown(a)).toBe(true);
    expect(errorsOf(a)).toEqual([]);
});

test('solo: Rematch starts again; everyone-seeks rounds; Leave in the middle goes back to town', async ({ browser }) => {
    test.setTimeout(90_000);
    const a = await open(browser);
    await solo(a, { players: 6, rounds: 0, hide: 45, hunt: 120, found: 'spec' });
    expect(await a.evaluate(() => (window as any).__camo.rules.rounds)).toBe(6);
    await a.evaluate(() => { const m = (window as any).__camo; m.rules.round = 4; });
    for (let k = 0; k < 4; k++) await skip(a), await a.waitForTimeout(150);
    await untilPhase(a, 'intro');
    await skip(a); await a.waitForTimeout(200); await skip(a); await a.waitForTimeout(200); await skip(a); await a.waitForTimeout(200); await skip(a);
    await untilPhase(a, 'over');
    await a.locator('.camo-res button.solid').click();
    await untilPhase(a, 'intro');
    await expect(a.locator('.camo-res')).toHaveCount(0);
    await a.waitForTimeout(500);
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    expect(errorsOf(a)).toEqual([]);
});

test('low quality: the paint works builds and painting works', async ({ browser }) => {
    test.setTimeout(60_000);
    const a = await open(browser);
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('low'));
    await solo(a, { players: 6, rounds: 2 });
    await untilPhase(a, 'hide');
    expect(await a.evaluate(() => (window as any).__wt.engine.quality)).toBe('low');
    await a.locator('canvas.wt-view').click({ position: { x: 640, y: 360 } });
    expect(await paintMe(a, '#3a6bff')).toBeGreaterThan(5);
    await a.keyboard.press('KeyQ');
    await a.waitForTimeout(600);
    await shot(a, 'low');
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    await a.evaluate(() => (window as any).__wt.engine.commands.setQuality('auto'));
    expect(errorsOf(a)).toEqual([]);
});

test('phone: touch buttons, painting with a finger, the picker', async ({ browser }) => {
    test.setTimeout(60_000);
    const a = await open(browser, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, '&touch');
    await a.touchscreen.tap(600, 120);
    await solo(a, { players: 4, rounds: 2 });
    await untilPhase(a, 'hide');
    const btn = (action: string) => a.locator(`.wt-btn[data-action="${action}"]`);
    await expect(btn('caPaint')).toBeVisible();
    await expect(btn('caTag')).toBeHidden();
    await shot(a, 'phone-hide');
    await btn('caPaint').tap();
    await expect.poll(() => a.evaluate(() => (window as any).__camo.paintMode)).toBe(true);
    await a.locator('.camo-pre button[title="#ff4b4b"]').tap();
    expect(await a.evaluate(() => (window as any).__camo.col)).toBe('#ff4b4b');
    await a.waitForTimeout(500);
    // a finger on my middle (the middle of the screen) paints; a drag paints along
    await a.evaluate(() => {
        const cv = (window as any).__wt.engine.canvas, ev = (t: string, x: number, y: number) => (t === 'pointerdown' ? cv : window).dispatchEvent(new PointerEvent(t, { pointerId: 5, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, isPrimary: true }));
        ev('pointerdown', 422, 195); for (let k = 0; k < 8; k++) ev('pointermove', 412 + k * 3, 170 + k * 8); ev('pointerup', 436, 234);
    });
    expect(await cells(a, 'me', '#ff4b4b')).toBeGreaterThan(5);
    await shot(a, 'phone-paint');
    await btn('caPaint').tap();
    expect(await a.evaluate(() => (window as any).__camo.paintMode)).toBe(false);
    // the eyedropper button copies the colour at the crosshair
    await btn('caPick').tap();
    expect(await a.evaluate(() => (window as any).__camo.sw.length)).toBeGreaterThan(1);
    await a.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(a)).toBe('town');
    expect(errorsOf(a)).toEqual([]);
});

async function onlinePair(browser: Browser, cfg: Record<string, unknown>, clockShiftA = 0) {
    // clockShiftA: A's page clock runs this far ahead of B's (see harness/clock.ts)
    const a = await open(browser, { clockShift: clockShiftA }), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string), idB = await b.evaluate(() => (window as any).__wt.net.id as string);
    await a.evaluate(() => (window as any).__wt.net.rooms.join('camo', 'new', { body: 'small' }));
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.g === 'camo');
    const room = await a.evaluate(() => (window as any).__wt.net.rooms.current.id as string);
    await a.evaluate((c) => (window as any).__wt.net.rooms.setCfg(c), cfg as any);
    await b.evaluate((room) => (window as any).__wt.net.rooms.join('camo', room, { body: 'normal' }), room);
    await a.waitForFunction(() => (window as any).__wt.net.rooms.current?.members.length === 2);
    await a.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await b.evaluate(() => (window as any).__wt.net.rooms.mesh.ready());
    await a.evaluate(() => (window as any).__wt.games.startOnline());
    await expect.poll(() => phase(a), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => phase(b), { timeout: 20_000 }).toBe('playing');
    return { a, b, idA, idB, room };
}
const simOf = (p: Page) => p.evaluate(() => (window as any).__wt.net.rooms.current.sim as string);
const idx = (p: Page, id: string) => p.evaluate((id) => (window as any).__camo.ents.find((e: any) => !e.p.bot && e.e.id === id).i as number, id);

test('online: two browsers; the seeker sees the hider\'s paint, the tag lands, the results agree and it ends for both', async ({ browser }) => {
    test.setTimeout(150_000);
    const { a, b, idA, idB } = await onlinePair(browser, { players: 4, rounds: 2, hide: 45, hunt: 120 });
    const [sim, other] = (await simOf(a)) === idA ? [a, b] : [b, a];
    await untilPhase(a, 'intro'); await untilPhase(b, 'intro');
    const iA = await idx(a, idA), iB = await idx(a, idB);
    expect(await idx(b, idB)).toBe(iB);
    // round 1: a bot seeks, we both hide
    expect(await myRole(a)).toBe('hider'); expect(await myRole(b)).toBe('hider');
    await skip(sim);
    await untilPhase(a, 'hide'); await untilPhase(b, 'hide');
    // B paints; A sees it
    await b.locator('canvas.wt-view').click({ position: { x: 640, y: 360 } });
    const nb = await paintMe(b, '#00ff00');
    expect(nb).toBeGreaterThan(10);
    await expect.poll(() => cells(a, iB, '#00ff00'), { timeout: 5000 }).toBe(nb);
    await shot(b, 'online-b-paint');
    // A's position reaches B
    await a.evaluate(() => (window as any).__camo.me.ch.place(10, 0, 40, 0));
    await expect.poll(() => b.evaluate((i) => { const c = (window as any).__camo.ents[i].ch; return Math.hypot(c.x - 10, c.z - 40); }, iA), { timeout: 5000 }).toBeLessThan(1);
    await b.keyboard.press('KeyQ');
    // to round 2: the host (first person in the roster) seeks, the other hides
    await skip(sim); await untilPhase(a, 'hunt');
    await skip(sim); await untilPhase(a, 'reveal');
    await skip(sim); await untilPhase(a, 'intro'); await untilPhase(b, 'intro');
    const seeker = (await myRole(a)) === 'seeker' ? a : b, hider = seeker === a ? b : a, hId = seeker === a ? idB : idA, hI = seeker === a ? iB : iA;
    expect(await myRole(hider)).toBe('hider');
    await skip(sim); await untilPhase(a, 'hide'); await untilPhase(b, 'hide');
    // a new round starts white; the hider paints again and the seeker gets it
    await hider.locator('canvas.wt-view').click({ position: { x: 640, y: 360 } });
    const nh = await paintMe(hider, '#ff00ff');
    expect(nh).toBeGreaterThan(10);
    await expect.poll(() => cells(seeker, hI, '#ff00ff'), { timeout: 5000 }).toBe(nh);
    await hider.keyboard.press('KeyQ');
    await skip(sim); await untilPhase(seeker, 'hunt'); await untilPhase(hider, 'hunt');
    await hider.evaluate(() => { const m = (window as any).__camo; m.me.ch.place(-16.2, 0, -16.2, 0); });
    await expect.poll(() => seeker.evaluate((i) => { const c = (window as any).__camo.ents[i].ch; return Math.hypot(c.x + 16.2, c.z + 16.2); }, hI), { timeout: 5000 }).toBeLessThan(1);
    await seeker.waitForTimeout(300);
    await faceHider(seeker, hI);
    await shot(seeker, 'online-seeker-aim');
    await seeker.evaluate(() => (window as any).__camo.tryTag());
    await expect.poll(() => hider.evaluate(() => (window as any).__camo.me.p.found), { timeout: 5000 }).toBe(true);
    await expect.poll(() => seeker.evaluate((i) => (window as any).__camo.ents[i].p.found, hI)).toBe(true);
    await expect(hider.locator('.camo-msg')).toContainText('YOU WERE FOUND');
    await shot(hider, 'online-hider-found');
    void hId; void other;
    // to the end: the same results on both
    await skip(sim); await untilPhase(a, 'reveal'); await untilPhase(b, 'reveal');
    await skip(sim); await untilPhase(a, 'over'); await untilPhase(b, 'over');
    await expect(a.locator('.camo-res')).toBeVisible(); await expect(b.locator('.camo-res')).toBeVisible();
    const rows = (p: Page) => p.evaluate(() => [...document.querySelectorAll('.camo-res .atrow:not(.h)')].map((r) => [...r.children].filter((c) => c.tagName !== 'IMG').map((c) => (c.textContent ?? '').trim()).join('|')));
    await expect.poll(async () => JSON.stringify(await rows(b))).toBe(JSON.stringify(await rows(a)));
    await shot(a, 'online-results');
    expect(await seeker.evaluate(() => (window as any).__camo.me.p.finds)).toBe(1);
    // the countdown runs out (shortened here): everyone goes back
    await sim.evaluate(() => { (window as any).__camo.resultsLeft = 0.5; });
    await expect.poll(() => phase(a), { timeout: 20_000 }).not.toBe('playing');
    await expect.poll(() => phase(b), { timeout: 20_000 }).not.toBe('playing');
    for (const p of [a, b]) expect(errorsOf(p)).toEqual([]);
});

test('online: a watcher sees the paint; the sim leaves mid-match and the bots and the clock carry on', async ({ browser }) => {
    test.setTimeout(150_000);
    // A (the host, so the sim on a tie) opened the game ten minutes before B: after the handover the bots' states
    // come on a clock ten minutes behind the one they came on before
    const { a, b, idA, idB, room } = await onlinePair(browser, { players: 6, rounds: 2, hide: 45, hunt: 120 }, TEN_MINUTES);
    const simId = await simOf(a);
    expect(simId, 'the sim (who leaves) is A, the browser with the shifted clock').toBe(idA);
    const [sim, stayer, stayerId] = simId === idA ? [a, b, idB] : [b, a, idA];
    await untilPhase(a, 'intro');
    await skip(sim); await untilPhase(stayer, 'hide');
    const c = await open(browser);
    await c.evaluate(async () => {
        let n = 0; (window as any).__sent = () => n;
        (window as any).__countSend = () => { n++; };
    });
    await c.evaluate((room) => (window as any).__wt.net.rooms.watch('camo', room), room);
    await expect.poll(() => phase(c), { timeout: 20_000 }).toBe('playing');
    await expect.poll(() => c.evaluate(() => (window as any).__camo?.ctx.watching)).toBe(true);
    await c.evaluate(() => { const m = (window as any).__wt.net.rooms.mesh; const s = m.send.bind(m); m.send = (...x: unknown[]) => { (window as any).__countSend(); return s(...x); }; });
    await untilPhase(c, 'hide');
    // the stayer paints; the watcher sees it
    const iS = await idx(stayer, stayerId);
    await stayer.locator('canvas.wt-view').click({ position: { x: 640, y: 360 } });
    const n = await paintMe(stayer, '#ffd60a');
    await expect.poll(() => cells(c, iS, '#ffd60a'), { timeout: 6000 }).toBe(n);
    await stayer.keyboard.press('KeyQ');
    await expect(c.locator('.camo-role b')).toContainText('WATCHING');
    await c.waitForTimeout(800);
    await shot(c, 'watch');
    // the bots paint themselves on the sim, and the watcher gets that too
    await expect.poll(() => c.evaluate(() => Math.min(...(window as any).__camo.ents.filter((e: any) => e.p.bot && e.p.role === 'hider').map((e: any) => e.paint.filter((x: string) => x !== '#ffffff').length))), { timeout: 20_000 }).toBeGreaterThan(50);
    // the sim walks away
    await sim.evaluate(() => (window as any).__wt.games.leave());
    await expect.poll(() => phase(sim)).toBe('town');
    await expect.poll(() => stayer.evaluate(() => (window as any).__wt.net.rooms.current?.sim), { timeout: 10_000 }).toBe(stayerId);
    await expect.poll(() => stayer.evaluate(() => (window as any).__camo.ents.filter((e: any) => e.p.bot).every((e: any) => e.ctl === 'bot')), { timeout: 5000 }).toBe(true);
    const leaverI = await stayer.evaluate((id) => (window as any).__camo.ents.find((e: any) => !e.p.bot && e.e.id === id).i, simId);
    await expect.poll(() => stayer.evaluate((i) => (window as any).__camo.ents[i].p.gone, leaverI)).toBe(true);
    // the clock carries on, and the phases move on under the new sim
    const t0 = await stayer.evaluate(() => (window as any).__camo.rules.t as number);
    await stayer.waitForTimeout(1500);
    expect(await stayer.evaluate(() => (window as any).__camo.rules.t as number)).toBeLessThan(t0 - 1);
    await skip(stayer);
    await untilPhase(stayer, 'hunt'); await untilPhase(c, 'hunt');
    // the bot seekers walk about, on the stayer's screen and the watcher's
    const pos = (p: Page) => p.evaluate(() => (window as any).__camo.ents.filter((e: any) => e.p.bot && e.p.role === 'seeker').map((e: any) => [e.ch.x, e.ch.z]) as [number, number][]);
    await stayer.waitForTimeout(1500);
    const v0 = await pos(c); await c.waitForTimeout(2500); const v1 = await pos(c);
    expect(v0.some((p, i) => Math.hypot(p[0] - v1[i]![0], p[1] - v1[i]![1]) > 3)).toBe(true);
    await shot(c, 'watch-after-sim-left');
    // to the end
    await skip(stayer); await untilPhase(c, 'reveal');
    await skip(stayer); await untilPhase(c, 'intro');
    await stayer.evaluate(() => { (window as any).__camo.rules.round = 1; });
    await skip(stayer); await untilPhase(c, 'hide');
    // the last round's hunt: when its seeker is the player who left, there is nobody to seek and it ends at once
    // (the watcher may never see it), so from here: on through whatever is left to the end
    await skip(stayer); await expect.poll(() => camoPhase(c), { timeout: 15_000 }).toMatch(/^(hunt|reveal|over)$/);
    for (let k = 0; k < 6 && (await camoPhase(c)) !== 'over'; k++) { await skip(stayer); await c.waitForTimeout(700); }
    await untilPhase(c, 'over');
    await expect(c.locator('.camo-res')).toBeVisible();
    await shot(c, 'watch-results');
    await stayer.evaluate(() => { (window as any).__camo.resultsLeft = 0.5; });
    await expect.poll(() => phase(stayer), { timeout: 20_000 }).not.toBe('playing');
    await expect.poll(() => phase(c), { timeout: 20_000 }).toBe('town');
    expect(await c.evaluate(() => (window as any).__sent())).toBe(0);
    for (const p of [a, b, c]) expect(errorsOf(p)).toEqual([]);
});
