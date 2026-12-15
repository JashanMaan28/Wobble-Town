// The town in a real browser: it loads cleanly, renders, walking, jumping and the touch stick move you,
// and other players fed through a fake NetClient appear and move. Screenshots go to SHOT_DIR.

import { test, expect, type Page, type ConsoleMessage } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { PLAZA, SPAWN_AT, SPOTS } from '../src/client/town/layout';

const SHOT_DIR = process.env.SHOT_DIR ?? 'test-results/town-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOT_DIR, name + '.png') });

/** collect console errors and page errors (warnings from the GPU driver aren't ours) */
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
    }, null, { timeout: 30_000 });
    await page.goto('/?autoplay');
    await ready();
    // the dev server may reload the page once while it bundles dependencies on a first run
    await page.waitForLoadState('networkidle');
    await ready();
}

type P = { x: number; y: number; z: number };
const myPos = (page: Page) => page.evaluate(() => { const me = (window as any).__wt.me; return { x: me.x, y: me.y, z: me.z } as P; });

test('the town loads, renders, and you can walk and jump', async ({ page }) => {
    const errs = watchErrors(page);
    await boot(page);
    const f0 = await page.evaluate(() => (window as any).__wt.engine.frames);
    await page.waitForTimeout(500);
    const f1 = await page.evaluate(() => (window as any).__wt.engine.frames);
    expect(f1).toBeGreaterThan(f0);
    await page.waitForTimeout(800);
    await shot(page, 'spawn');

    await page.keyboard.press('Digit1');
    await expect.poll(() => page.evaluate(() => (window as any).__wt.me.emote)).toBe('wave');

    // hold W: you walk away from the camera
    const a = await myPos(page);
    await page.mouse.move(640, 360);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(900);
    await page.keyboard.up('KeyW');
    const b = await myPos(page);
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(5);
    expect(await page.evaluate(() => (window as any).__wt.me.emote)).toBeNull();

    // jump
    await page.waitForTimeout(300);
    const y0 = (await myPos(page)).y;
    await page.keyboard.down('Space');
    await page.waitForTimeout(250);
    const y1 = (await myPos(page)).y;
    await page.keyboard.up('Space');
    expect(y1).toBeGreaterThan(y0 + 2);

    // sit on a bench with E, get up with Space
    await page.evaluate((plaza) => { const w = (window as any).__wt; w.town.teleport(plaza.x + 22, 0.5, plaza.z + 11, 0); w.spots = []; w.town.events.on('gameSpot', (id: string) => w.spots.push(id)); }, PLAZA);
    await page.waitForTimeout(300);
    await expect(page.locator('.wt-prompt .act')).toHaveText('Sit');
    await page.keyboard.press('KeyE');
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as any).__wt.me.seat?.label)).toBe('Bench');
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as any).__wt.me.seat)).toBeNull();
    // a minigame spot in town (the kart arch) calls back with its game
    await page.evaluate((kart) => (window as any).__wt.town.teleport(kart.x, 0.5, kart.z, 0), SPOTS.kart);
    await page.waitForTimeout(300);
    await expect(page.locator('.wt-prompt .obj')).toHaveText('Wobble Kart');
    await page.keyboard.press('KeyE');
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as any).__wt.spots)).toEqual(['kart']);
    await expect(page.locator('#lbSolo')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.lobby')).toBeHidden();
    // reset: fall apart, come back at the spawn
    await page.evaluate(() => (window as any).__wt.engine.commands.resetCharacter());
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as any).__wt.me.dead)).toBe(true);
    await page.waitForTimeout(3200);
    const back = await page.evaluate(() => { const me = (window as any).__wt.me; return { dead: me.dead, x: me.x, z: me.z }; });
    expect(back.dead).toBe(false);
    expect(Math.hypot(back.x - SPAWN_AT.x, back.z - SPAWN_AT.z)).toBeLessThan(6);

    // a few other spots
    const spots: [string, number, number, number, number, number][] = [
        ['shops', -15, 0.5, 4, 0, 0.12],            // Main Street looking at the shop row
        ['obby', -174, 0.8, 38, Math.PI, 0.35],     // the obby start, looking up the course
        ['avenue', 60, 0.5, 120, Math.PI * 0.5, 0.3],
        ['arcade', 15, 0.5, -30, Math.PI, 0.2],     // inside the arcade
    ];
    for (const [name, x, y, z, yaw, pitch] of spots) {
        await page.evaluate(([x, y, z, yaw, pitch]) => { const w = (window as any).__wt; w.town.teleport(x, y, z); w.town.rig.yaw = yaw; w.town.rig.pitch = pitch; w.town.rig.snap(); }, [x, y, z, yaw, pitch]);
        await page.waitForTimeout(700);
        await shot(page, name);
    }

    // night
    await page.evaluate(() => { const w = (window as any).__wt; w.town.teleport(75, 0.5, 25); w.town.rig.yaw = 0; w.town.rig.pitch = -0.14; w.town.rig.snap(); w.town.day.clockMin = 23 * 60; });
    await page.waitForTimeout(800);
    await shot(page, 'night');
    const clock = await page.locator('.wt-clock b').textContent();
    expect(clock).toMatch(/PM|AM/);

    // low quality
    await page.evaluate(() => { const w = (window as any).__wt; w.town.day.clockMin = 10 * 60; w.engine.commands.setQuality('low'); w.town.teleport(-44, 0.4, 62); w.town.rig.yaw = Math.PI; w.town.rig.pitch = 0.35; });
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => (window as any).__wt.engine.quality)).toBe('low');
    await shot(page, 'low');
    await page.evaluate(() => (window as any).__wt.engine.commands.setQuality('auto'));

    // pictures for the UI: a headshot and a full-length picture, and a live preview in a canvas
    const pics = await page.evaluate(() => { const w = (window as any).__wt; return [w.engine.thumbnails.avatar(w.me.cfg, 'head'), w.engine.thumbnails.avatar(w.me.cfg, 'body'), w.engine.thumbnails.item('hat', 'crown')] as string[]; });
    pics.forEach((u, i) => {
        expect(u.startsWith('data:image/png;base64,')).toBe(true);
        fs.writeFileSync(path.join(SHOT_DIR, ['thumb-head', 'thumb-body', 'thumb-crown'][i] + '.png'), Buffer.from(u.split(',')[1]!, 'base64'));
    });
    await page.evaluate(async () => {
        const w = (window as any).__wt;
        const m = await import('/src/client/engine/avatar/thumbnails.ts');
        const c = document.createElement('canvas');
        c.id = 'pv'; c.style.cssText = 'position:fixed;left:20px;top:80px;width:240px;height:320px;z-index:50;background:#1b1d22;border-radius:12px';
        document.body.appendChild(c);
        const p = m.createAvatarPreview(c, w.me.cfg);
        p.emote('wave');
        w.pvOff = w.engine.onFrame((dt: number) => p.tick(dt));
        w.pv = p;
    });
    await page.waitForTimeout(800);
    await page.locator('#pv').screenshot({ path: path.join(SHOT_DIR, 'preview.png') });
    await page.evaluate(() => { const w = (window as any).__wt; w.pvOff(); w.pv.dispose(); document.getElementById('pv')!.remove(); });

    expect(errs).toEqual([]);
});

test('map arrival clears the hall floor and a fall into the sea returns to land', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('KeyM');
    await page.getByRole('button', { name: 'Go to Community Center', exact: true }).click();
    await expect.poll(async () => {
        const position = await myPos(page);
        return Math.abs(position.x) < 2 && Math.abs(position.z - (SPOTS.community.z + 14)) < 2 && Math.abs(position.y - 1.7) < 0.02;
    }).toBe(true);
    await page.evaluate(() => (window as any).__wt.town.teleport(350, 1, 150));
    await expect.poll(async () => (await myPos(page)).x).toBeLessThan(302);
    await expect.poll(() => page.evaluate(() => {
        const { me } = (window as any).__wt;
        return me.grounded && me.y >= 0 && !me.dead;
    })).toBe(true);
});

test('town props support the player at their visible heights', async ({ page }) => {
    await boot(page);
    const surfaces = [
        [111, 35, 8, 5.4], [111, 30, 8, 3.2],
        [-208, 252, 3, 2.4], [-200, 252, 3, 2.4], [-192, 252, 3, 2.4],
        [-195, 60, 30, 26.8], [-203, 60, 30, 22.8],
        [217, 76, 8, 4.4], [217, 85, 8, 5.4], [217, 66, 8, 0],
        [58, 332, 8, 4.8], [55.8, 332, 8, 4.3],
    ] as const;
    const heights = await page.evaluate(points => {
        const { me, town } = (window as any).__wt;
        return points.map(([x, z, y]) => {
            const body = new me.body.constructor(town.world);
            Object.assign(body, { x, y, z, grounded: false });
            for (let tick = 0; tick < 60; tick++) body.step(1 / 60, 0, 0, false);
            return body.y;
        });
    }, surfaces);
    expect(heights).toEqual(surfaces.map(point => point[3]));
});

test('other players from a NetClient appear, move and talk; my movement is sent', async ({ page }) => {
    const errs = watchErrors(page);
    await boot(page);
    const ok = await page.evaluate(async () => {
        const tm = await import('/src/shared/townMove.ts');
        const listeners = new Map<string, Set<(...a: unknown[]) => void>>();
        const players = new Map<string, unknown>();
        const sent: { len: number; rest: boolean; t: number }[] = [];
        const fake = {
            status: 'on', id: 'me000001', you: null, players, motd: '', iceServers: [], ping: 20,
            serverNow: () => Date.now(),
            on(ev: string, fn: (...a: unknown[]) => void) { let s = listeners.get(ev); if (!s) listeners.set(ev, s = new Set()); s.add(fn); return () => s!.delete(fn); },
            emit(ev: string, ...a: unknown[]) { for (const fn of listeners.get(ev) ?? []) fn(...a); },
            connect() {}, disconnect() {}, nameOf: () => '', avatarOf: () => null,
            sendMove(p: Uint8Array, rest: boolean) { sent.push({ len: p.length, rest, t: performance.now() }); },
            chat() {}, partyChat() {}, emote() {}, setAvatar() {}, setZone() {}, setAfk() {}, townEvent() {}, dm() {},
            rooms: {}, party: {}, accounts: {}, adminLogin() {}, adminAct() {},
        };
        const w = (window as any).__wt;
        w.fake = fake; w.sent = sent; w.tm = tm;
        w.town.attachNet(fake);
        const p = { id: 'ab12cd34', n: 1, name: 'Remote Rita', user: 'rita', av: null, zone: 'town', afk: false, guest: false, tier: 2 };
        players.set(p.id, p);
        fake.emit('join', p);
        return w.town.remotes.list.size;
    });
    expect(ok).toBe(1);

    // feed batches: walking along +x from the spawn, 3 samples per batch, every 250 ms
    await page.evaluate(() => {
        const w = (window as any).__wt;
        let x = -40, k = 0;
        w.feed = setInterval(() => {
            const samples = [];
            for (let i = 0; i < 3; i++) { x += 16 * 0.083; samples.push({ dt: i === 0 ? 0 : 83, x, y: 0.4, z: 70, yaw: Math.PI / 2, st: 'walk' }); }
            w.fake.emit('move', 'ab12cd34', w.tm.encodeMove({ samples, veh: -1, seat: 0, spd: 0 }));
            if (++k > 12) clearInterval(w.feed);
        }, 250);
    });
    await page.waitForTimeout(900);
    const r1 = await page.evaluate(() => { const r = (window as any).__wt.town.remotes.list.get('ab12cd34'); return { x: r.ch.x, hidden: r.ch.hidden, visible: r.ch.av.root.visible }; });
    expect(r1.hidden).toBe(false);
    expect(r1.visible).toBe(true);
    await page.waitForTimeout(700);
    const r2 = await page.evaluate(() => (window as any).__wt.town.remotes.list.get('ab12cd34').ch.x);
    expect(r2).toBeGreaterThan(r1.x + 3);
    // chat shows a bubble
    await page.evaluate(() => (window as any).__wt.fake.emit('chat', 'ab12cd34', 'hello town', false));
    expect(await page.evaluate(() => !!(window as any).__wt.town.remotes.list.get('ab12cd34').ch.bubble)).toBe(true);
    // look at them
    await page.evaluate(() => { const w = (window as any).__wt; const r = w.town.remotes.list.get('ab12cd34').ch; w.town.teleport(r.x + 14, 0.4, 76); w.town.rig.yaw = 0.25; w.town.rig.pitch = 0.15; w.town.rig.distT = 22; w.town.rig.snap(); });
    await page.waitForTimeout(400);
    await shot(page, 'remote');

    // my own movement: nothing while standing, batches while walking, one rest frame when I stop
    await page.waitForTimeout(1200);
    const quiet0 = await page.evaluate(() => (window as any).__wt.sent.length);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => (window as any).__wt.sent.length)).toBe(quiet0);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1000);
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(1200);
    const sent = await page.evaluate(() => (window as any).__wt.sent.slice((window as any).__wt.quiet0 ?? 0)) as { len: number; rest: boolean }[];
    const after = sent.slice(quiet0);
    expect(after.filter((s) => !s.rest).length).toBeGreaterThanOrEqual(3);
    expect(after[after.length - 1]!.rest).toBe(true);
    // leaving removes them
    await page.evaluate(() => { const w = (window as any).__wt; const p = w.fake.players.get('ab12cd34'); w.fake.players.delete('ab12cd34'); w.fake.emit('leave', p); });
    expect(await page.evaluate(() => (window as any).__wt.town.remotes.list.size)).toBe(0);
    expect(errs).toEqual([]);
});

test.describe('on a phone', () => {
    test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

    test('touch controls show and the stick moves you', async ({ page }) => {
        const errs = watchErrors(page);
        await boot(page);
        await expect(page.locator('.wt-touch')).toHaveClass(/on/);
        await expect(page.locator('.wt-btn[data-action="jump"]')).toBeVisible();
        await page.waitForTimeout(500);
        await shot(page, 'phone-landscape');
        const a = await myPos(page);
        // push the stick up (forward) for a second
        await page.evaluate(async () => {
            const zone = document.querySelector('.wt-stickzone')!;
            const ev = (type: string, x: number, y: number) => zone.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: true }));
            ev('pointerdown', 120, 300);
            ev('pointermove', 120, 230);
            await new Promise((r) => setTimeout(r, 1000));
            ev('pointerup', 120, 230);
        });
        const b = await myPos(page);
        expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(5);
        // the jump button jumps
        const y0 = (await myPos(page)).y;
        await page.evaluate(async () => {
            const btn = document.querySelector('.wt-btn[data-action="jump"]')!;
            btn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 8, pointerType: 'touch', bubbles: true, cancelable: true }));
            await new Promise((r) => setTimeout(r, 200));
            btn.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8, pointerType: 'touch', bubbles: true, cancelable: true }));
        });
        const y1 = (await myPos(page)).y;
        expect(y1).toBeGreaterThan(y0 + 1);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(700);
        await shot(page, 'phone-portrait');
        expect(errs).toEqual([]);
    });
});

// A picture of the old game to compare with (only when asked: WT_OLD=1)
test('old game reference', async ({ page }) => {
    test.skip(!process.env.WT_OLD, 'set WT_OLD=1 to take the old game screenshots');
    test.setTimeout(120_000);
    await page.addInitScript(() => { try { localStorage.setItem('wobbleTown.tour.v1', '1'); } catch { /* file page */ } });
    await page.goto('file:///E:/Beau-Games/wobble-town.html');
    await page.waitForTimeout(4000);
    await page.locator('#tGuest').click({ timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(1000);
    await page.locator('#tPlay').click({ timeout: 5_000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await page.locator('#tourSkip').click({ timeout: 3_000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await shot(page, 'old-spawn');
    // walk forward a bit, then the shop row and night (through the old game's test hook if it has one)
    await page.keyboard.down('KeyW'); await page.waitForTimeout(800); await page.keyboard.up('KeyW');
    await page.waitForTimeout(800);
    await shot(page, 'old-walk');
});
