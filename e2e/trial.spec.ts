// The Festival Dash in a real browser: nothing about it shows at spawn; by its arch a start card and a Race prompt;
// E starts a countdown that holds you on the line; a bot then runs the real course on the keyboard (W, Shift and
// Space taps timed to its landings, so it skip-chains), gate by gate, through to the finish card and a saved best;
// R races again at once; teleporting, a minigame taking over, resetting and Quit all call a run off; the best is
// still there after a reload. Screenshots go to SHOT_DIR.

import { test, expect, type Page, type ConsoleMessage } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { FESTIVAL_DASH } from '../src/client/town/trial/course';

const SHOT_DIR = process.env.SHOT_DIR ?? 'test-results/trial-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOT_DIR, name + '.png') });

function watchErrors(page: Page): string[] {
    const errs: string[] = [];
    page.on('console', (m: ConsoleMessage) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
    page.on('pageerror', (e) => errs.push('page: ' + e.message));
    return errs;
}

async function boot(page: Page): Promise<void> {
    const ready = () => page.waitForFunction(() => {
        const w = (window as unknown as { __wt?: { engine: { frames: number } } }).__wt;
        return !!w && w.engine.frames > 10;
    }, null, { timeout: 60_000 });
    await page.goto('/?autoplay');
    await ready();
    await page.waitForLoadState('networkidle');
    await ready();
    await page.mouse.move(640, 360);
}

const phase = (page: Page) => page.evaluate(() => (window as any).__wt.town.trial.run.phase as string);
const S = FESTIVAL_DASH.gates[0]!;
/** stand by the arch, a few studs before its line, facing it */
const byArch = (page: Page) => page.evaluate((s) => { const w = (window as any).__wt; w.town.teleport(s.x - s.nx * 6, 0.5, s.z - s.nz * 6); w.town.rig.yaw = Math.atan2(-s.nx, -s.nz); w.town.rig.pitch = 0.25; w.town.rig.snap(); }, S);

/**
 * A bot in the page: every frame it turns the camera toward a point just past the gate it needs next (so W runs
 * there), and taps Space a moment after each landing (in rhythm, so the hops chain). The test holds W and Shift.
 */
async function startBot(page: Page): Promise<void> {
    await page.evaluate(() => {
        const w = (window as any).__wt, town = w.town, trial = town.trial;
        const key = (type: string) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ' }));
        let wasGrounded = true, landAt = -1, down = false;
        const tick = () => {
            if (!w.bot) return;
            const run = trial.run, me = town.me;
            if (run.phase === 'running' || run.phase === 'countdown') {
                const g = trial.course.gates[run.target];
                const tx = g.x + g.nx * 4, tz = g.z + g.nz * 4;
                town.rig.yaw = Math.atan2(-(tx - me.x), -(tz - me.z));
                // a tap 40 ms after landing (inside the chain window), released soon after
                const now = performance.now(), grounded = me.body.grounded;
                if (grounded && !wasGrounded) landAt = now;
                if (down && now - landAt > 120) { key('keyup'); down = false; }
                if (run.phase === 'running' && grounded && landAt >= 0 && now - landAt > 40 && now - landAt < 140 && !down) { key('keydown'); down = true; landAt = -1; }
                // start the first hop
                if (run.phase === 'running' && grounded && wasGrounded && !down && landAt < 0 && me.speed > 10 && Math.random() < 0.05) { key('keydown'); down = true; landAt = now; }
                wasGrounded = grounded;
            }
            requestAnimationFrame(tick);
        };
        w.bot = true;
        requestAnimationFrame(tick);
    });
}
const stopBot = (page: Page) => page.evaluate(() => { (window as any).__wt.bot = false; window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ' })); });

test('the Festival Dash: start at the arch, run the real course, finish, retry, cancel', async ({ page }) => {
    test.setTimeout(240_000);
    const errs = watchErrors(page);
    // a fresh browser: no best yet (only on the first load, so the reload at the end keeps it)
    await page.addInitScript(() => { try { if (!sessionStorage.getItem('trialFresh')) { localStorage.removeItem('wt.trial.festival-dash.v1'); sessionStorage.setItem('trialFresh', '1'); } } catch { /* none */ } });
    await boot(page);

    // nothing at spawn: no card, no prompt about the race, no guidance
    await page.waitForTimeout(600);
    await expect(page.locator('.wt-trial')).toHaveCount(0);
    expect(await phase(page)).toBe('idle');
    await shot(page, 'spawn');

    // the racing line through the gates clears every collider on the plaza (posts, planters, benches, the fountain)
    const blocked = await page.evaluate(() => {
        const w = (window as any).__wt, c = w.town.trial.course, g = c.gates;
        const pts = [c.start, ...g.slice(1), { x: g[0].x + g[0].nx * 3, z: g[0].z + g[0].nz * 3 }];
        const out: string[] = [];
        for (let i = 0; i + 1 < pts.length; i++) {
            const a = pts[i], b = pts[i + 1];
            for (const s of w.town.world.solids) {
                if (s.y0 > 2.5 || s.y1 < 0.3) continue;
                for (let k = 0; k <= 100; k++) {
                    const x = a.x + (b.x - a.x) * k / 100, z = a.z + (b.z - a.z) * k / 100;
                    const d = Math.hypot(Math.max(s.x0 - x, 0, x - s.x1), Math.max(s.z0 - z, 0, z - s.z1));
                    if (d < 1.05) { out.push(`leg ${i}: box ${[s.x0, s.z0, s.x1, s.z1].map((v: number) => v.toFixed(1))}`); break; }
                }
            }
        }
        return out;
    });
    expect(blocked).toEqual([]);

    // the arch has loaded its model; by it, the start card and the Race prompt
    await page.waitForFunction(() => (window as any).__wt.town.trial.view.archLoaded, null, { timeout: 20_000 });
    await byArch(page);
    await expect(page.locator('.wt-trial--near .wt-trial__card')).toBeVisible();
    await expect(page.locator('.wt-trial--near')).toContainText('No best yet');
    await expect(page.locator('.wt-prompt .obj')).toHaveText('Festival Dash');
    await expect(page.locator('.wt-prompt .act')).toHaveText('Race');
    await page.waitForTimeout(400);
    await shot(page, 'arch');

    // E: on the line, counting down, held still
    await page.keyboard.press('KeyE');
    await expect(page.locator('.wt-trial__count')).toBeVisible();
    expect(await phase(page)).toBe('countdown');
    const p0 = await page.evaluate(() => { const me = (window as any).__wt.me; return { x: me.x, z: me.z }; });
    expect(Math.hypot(p0.x - FESTIVAL_DASH.start.x, p0.z - FESTIVAL_DASH.start.z)).toBeLessThan(1);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(500);
    const p1 = await page.evaluate(() => { const me = (window as any).__wt.me; return { x: me.x, z: me.z }; });
    expect(Math.hypot(p1.x - p0.x, p1.z - p0.z)).toBeLessThan(0.05);
    await shot(page, 'countdown');

    // go: the bot runs the course
    await page.keyboard.down('ShiftLeft');
    await startBot(page);
    await page.waitForFunction(() => (window as any).__wt.town.trial.run.phase === 'running', null, { timeout: 10_000 });
    await expect(page.locator('.wt-trial__ticket')).toBeVisible();
    await expect(page.locator('.wt-trial-mark')).toBeVisible();
    // the guidance: the next gate, the one after it, the beam and the chevrons are drawn; the rest aren't
    const guide = await page.evaluate(() => { const v = (window as any).__wt.town.trial.view; return { gates: v.gates.map((g: any) => g.root.visible), beam: v.beacon.visible, chev: v.chev.count }; });
    expect(guide.gates.filter(Boolean)).toHaveLength(2);
    expect(guide.gates[1]).toBe(true);
    expect(guide.beam).toBe(true);
    expect(guide.chev).toBeGreaterThan(5);
    await page.waitForTimeout(1500);
    await shot(page, 'racing');
    await page.waitForFunction(() => (window as any).__wt.town.trial.run.next >= 4, null, { timeout: 60_000 });
    await shot(page, 'fountain');
    await expect(page.locator('.wt-trial__ticket')).toContainText('/10');
    await page.waitForFunction(() => (window as any).__wt.town.trial.run.phase === 'finished', null, { timeout: 120_000 });
    await stopBot(page);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');

    // the finish card, a first best kept in this browser, splits at every gate
    const res = await page.evaluate(() => (window as any).__wt.town.trial.run.result);
    expect(res.splits).toHaveLength(10);
    expect(res.newBest).toBe(true);
    expect(res.time).toBeGreaterThan(15);
    expect(res.time).toBeLessThan(80);
    expect(res.skips).toBeGreaterThan(0);
    await expect(page.locator('.wt-trial__result')).toBeVisible();
    await expect(page.locator('.wt-trial__result')).toContainText('First finish');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('wt.trial.festival-dash.v1') ?? 'null'));
    expect(saved.time).toBeCloseTo(res.time, 6);
    await page.waitForTimeout(300);
    await shot(page, 'finish');
    console.log(`lap ${res.time.toFixed(2)} s, ${res.skips} chained hops`);

    // R: straight back on the line, counting down (from wherever you are)
    // (a teleport only calls off a run that's going; the result stays while you're near the arch)
    await page.evaluate((s) => (window as any).__wt.town.teleport(s.x + s.nx * 20, 0.5, s.z + s.nz * 20), S);
    await page.waitForTimeout(100);
    expect(await phase(page)).toBe('finished');
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(100);
    expect(await phase(page)).toBe('countdown');
    const p2 = await page.evaluate(() => { const me = (window as any).__wt.me; return { x: me.x, z: me.z }; });
    expect(Math.hypot(p2.x - FESTIVAL_DASH.start.x, p2.z - FESTIVAL_DASH.start.z)).toBeLessThan(1);
    // the second go shows a split against the best at the first gate
    await page.keyboard.down('KeyW');
    await startBot(page);
    await page.waitForFunction(() => (window as any).__wt.town.trial.run.next >= 2, null, { timeout: 30_000 });
    await expect(page.locator('.wt-trial__split')).toHaveText(/^[+-]\d+\.\d\d$/);
    await shot(page, 'split');
    await stopBot(page);
    await page.keyboard.up('KeyW');

    // calling a run off: a teleport, a minigame taking over, a reset, Quit (X) and the Quit button
    await page.evaluate(() => (window as any).__wt.town.teleport(0, 0.5, 8));
    expect(await phase(page)).toBe('idle');
    await expect(page.locator('.wt-toast')).toContainText('Race cancelled');
    await expect(page.locator('.wt-trial')).toHaveCount(0);

    const restart = async () => { await page.evaluate(() => (window as any).__wt.town.trial.begin()); await page.waitForTimeout(50); expect(await phase(page)).toBe('countdown'); };
    await restart();
    await page.evaluate(() => { const off = (window as any).__wt.town.takeOver({}); off(); });
    expect(await phase(page)).toBe('idle');

    await restart();
    await page.evaluate(() => (window as any).__wt.engine.commands.resetCharacter());
    expect(await phase(page)).toBe('idle');
    await page.waitForTimeout(3300);

    await restart();
    await page.keyboard.press('KeyX');
    await page.waitForTimeout(100);
    expect(await phase(page)).toBe('idle');

    await restart();
    await page.locator('#trialQuit').dispatchEvent('pointerdown');
    expect(await phase(page)).toBe('idle');
    // R does nothing once the race is put away (its key is only bound while racing)
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(100);
    expect(await phase(page)).toBe('idle');

    // in a vehicle: no race (climbing into the plane calls it off)
    await restart();
    await page.evaluate(() => (window as any).__wt.town.boardPlane());
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => (window as any).__wt.town.vehicles.active)).toBe(true);
    expect(await phase(page)).toBe('idle');
    await page.evaluate(() => (window as any).__wt.town.vehicles.freeMe(true));

    // touch-style start: tapping the prompt by the arch
    await byArch(page);
    await page.waitForTimeout(300);
    await page.locator('.wt-prompt').dispatchEvent('pointerdown');
    await page.waitForTimeout(100);
    expect(await phase(page)).toBe('countdown');
    await page.locator('#trialQuit').dispatchEvent('pointerdown');

    // the best is still there after a reload
    await page.reload();
    await page.waitForFunction(() => { const w = (window as any).__wt; return !!w && w.engine.frames > 10; }, null, { timeout: 60_000 });
    await byArch(page);
    await expect(page.locator('.wt-trial--near')).toContainText('Best');
    await expect(page.locator('.wt-trial--near b').last()).toHaveText(/\d+\.\d\d/);

    expect(errs.filter((e) => !/WebGL|GPU|favicon|net::|WebSocket|ERR_/i.test(e))).toEqual([]);
});
