// The town's vehicles in real browsers against the real Worker: driving a parked car (keys, horn, getting out),
// spawning a car, the plane (take off, fly, bail out, park), two players sharing a car online (B sees A drive,
// rides along, A gets out and it stays), a third player arriving later, two people grabbing one car at once, what
// A sends while driving compared with walking, and driving on a phone. Screenshots go to SHOT_DIR.

import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = process.env.SHOT_DIR ?? 'test-results/vehicle-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOT_DIR, name + '.png') });

/** count what the page sends over its WebSockets (everything but the keep-alive pings) */
const COUNT_SENDS = () => {
    const w = window as unknown as { __sent: number; __sendT: number[] };
    w.__sent = 0; w.__sendT = [];
    const orig = WebSocket.prototype.send;
    WebSocket.prototype.send = function (this: WebSocket, d: string | ArrayBufferLike | Blob | ArrayBufferView) {
        if (d !== 'ping') { w.__sent++; w.__sendT.push(performance.now()); }
        return orig.call(this, d);
    };
};

async function open(browser: Browser, opts: BrowserContextOptions = {}, online = true): Promise<Page> {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/WebGL|GPU|favicon/i.test(m.text())) errors.push('console: ' + m.text()); });
    (page as unknown as { errors: string[] }).errors = errors;
    await page.addInitScript(COUNT_SENDS);
    if (!online) await page.routeWebSocket('**/ws', socket => socket.close());
    await page.goto('/?autoplay');
    await page.waitForFunction((online) => { const w = (window as any).__wt; return !!w && w.engine.frames > 10 && (!online || w.net.status === 'on'); }, online, { timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    await page.waitForFunction((online) => { const w = (window as any).__wt; return !!w && w.engine.frames > 10 && (!online || w.net.status === 'on'); }, online, { timeout: 30_000 });
    return page;
}
const errorsOf = (p: Page) => (p as unknown as { errors: string[] }).errors;
/** the town's prompt ("Drive", "Car"): read from the game, not the HUD (the UI draws that) */
const prompt = (p: Page) => p.evaluate(() => { const q = (window as any).__wt.town.prompt; return q ? [q.text, q.obj] as [string, string] : null; });
const lastToast = (p: Page) => p.evaluate(async () => { const h = await import('/src/client/state/hud.ts'); const t = h.hudStore.getState().toasts; return t.length ? t[t.length - 1]!.text : ''; });

type V = { x: number; y: number; z: number };
const me = (p: Page) => p.evaluate(() => { const m = (window as any).__wt.me; return { x: m.x, y: m.y, z: m.z } as V; });
const carAt = (p: Page, i: number) => p.evaluate((i) => { const c = (window as any).__wt.town.vehicles.townCars[i]; return { x: c.body.x, y: c.body.y, z: c.body.z, yaw: c.body.yaw, speed: c.body.speed }; }, i);
const kind = (p: Page) => p.evaluate(() => (window as any).__wt.town.vehicles.kind as string | null);
const look = (p: Page, yaw: number, pitch: number, dist = 30) => p.evaluate(([yaw, pitch, dist]) => { const r = (window as any).__wt.town.rig; r.yaw = yaw; r.pitch = pitch; r.distT = r.dist = dist; r.user = 2; }, [yaw, pitch, dist]);
const hold = async (p: Page, keys: string[], ms: number) => { for (const k of keys) await p.keyboard.down(k); await p.waitForTimeout(ms); for (const k of keys) await p.keyboard.up(k); };

test('drive a parked car, honk, get out; spawn a car; fly the plane', async ({ browser }) => {
    test.setTimeout(120_000);
    const page = await open(browser, {}, false);
    await page.evaluate(() => { const w = (window as any).__wt; w.honks = 0; const s = w.engine.sound, h = s.horn.bind(s); s.horn = () => { w.honks++; h(); }; });

    const cars = await page.evaluate(() => (window as any).__wt.town.vehicles.townCars.map((c: any) => [c.color, c.body.x, c.body.z]));
    expect(cars).toEqual([['#e53935', 127, 35], ['#1e88e5', -63, 225], ['#fdd835', 127, 225]]);
    await page.evaluate(() => (window as any).__wt.town.teleport(130, 0.5, 66, 0));
    await look(page, Math.PI * 0.82, 0.42, 60);
    await page.waitForTimeout(900);
    await shot(page, 'parked-cars');

    // walk up to the red car: the prompt says Drive; E gets in
    await page.evaluate(() => (window as any).__wt.town.teleport(132, 0.5, 35, 0));
    await expect.poll(() => prompt(page)).toEqual(['Drive', 'Car']);
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe('car');
    expect(await page.evaluate(() => (window as any).__wt.me.netState)).toBe('drive');
    await expect.poll(() => prompt(page)).toEqual(['Get out', 'Car']);

    // W drives (the car faces -z: yaw PI), D steers right (toward +x, round the street light at the end of the lot)
    const c0 = await carAt(page, 0);
    await hold(page, ['KeyW'], 500);
    const c1 = await carAt(page, 0);
    expect(c1.z).toBeLessThan(c0.z - 3);
    expect(Math.abs(c1.speed)).toBeGreaterThan(10);
    const m1 = await me(page);
    expect(Math.hypot(m1.x - c1.x, m1.z - c1.z)).toBeLessThan(3);   // I'm in it
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyD');
    await page.waitForFunction(start => {
        const car = (window as any).__wt.town.vehicles.townCars[0].body;
        return car.yaw < start.yaw - 0.3 && car.x > start.x + 2;
    }, c1, { timeout: 5000 });
    await page.keyboard.up('KeyD');
    await page.keyboard.up('KeyW');
    const c2 = await carAt(page, 0);
    expect(c2.yaw - c1.yaw).toBeLessThan(-0.3);
    expect(c2.x).toBeGreaterThan(c1.x + 2);
    await page.evaluate(() => { const r = (window as any).__wt.town.rig; r.distT = r.dist = 18; r.pitch = 0.3; r.user = 0; });
    await page.keyboard.down('KeyW'); await page.waitForTimeout(700);
    await shot(page, 'driving');
    await page.keyboard.up('KeyW');
    // the horn
    await page.keyboard.press('KeyH');
    await expect.poll(() => page.evaluate(() => (window as any).__wt.honks)).toBe(1);
    // the HUD knows I'm driving
    expect(await page.evaluate(async () => { const h = await import('/src/client/state/hud.ts'); return h.hudStore.getState().vehicle?.kind; })).toBe('car');
    // brake to a stop, get out: I stand beside it, it stays
    await hold(page, ['KeyS'], 600);
    await page.waitForTimeout(1500);
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe(null);
    const left = await carAt(page, 0), out = await me(page);
    const d = Math.hypot(out.x - left.x, out.z - left.z);
    expect(d).toBeGreaterThan(4); expect(d).toBeLessThan(6);
    await page.waitForTimeout(800);
    const still = await carAt(page, 0);
    expect(Math.hypot(still.x - left.x, still.z - left.z)).toBeLessThan(1.5);
    expect(await page.evaluate(async () => { const h = await import('/src/client/state/hud.ts'); return h.hudStore.getState().vehicle; })).toBeNull();

    // spawn a car of my own in front of me
    await page.evaluate(() => { const w = (window as any).__wt; w.town.teleport(-20, 0.5, 30, 0); });
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as any).__wt.town.spawnCar('#43a047'))).toBe(true);
    const own = await page.evaluate(() => { const c = (window as any).__wt.town.vehicles.ownCar; return { x: c.body.x, z: c.body.z, color: c.color }; });
    expect(own.color).toBe('#43a047');
    expect(Math.hypot(own.x + 20, own.z - 39)).toBeLessThan(0.5);
    await page.evaluate(() => (window as any).__wt.town.teleport(-20, 0.5, 33, 0));
    await expect.poll(async () => (await prompt(page))?.[0]).toBe('Drive');
    await look(page, Math.PI * 1.2, 0.3, 24);
    await page.waitForTimeout(500);
    await shot(page, 'spawned-car');
    // spawning another replaces it
    await page.evaluate(() => (window as any).__wt.town.spawnCar('#fdd835'));
    expect(await page.evaluate(() => (window as any).__wt.town.vehicles.cars.length)).toBe(4);

    // the plane: walk up to it at the airfield, E to fly
    await page.evaluate(() => (window as any).__wt.town.teleport(244, 0.5, 246, Math.PI));
    await expect.poll(() => prompt(page)).toEqual(['Fly', 'Plane']);
    await look(page, -0.6, 0.3, 30);
    await page.waitForTimeout(500);
    await shot(page, 'plane-parked');
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe('plane');
    // park it again at once: back at the airfield
    await page.waitForTimeout(300);
    await shot(page, 'plane-ground');
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe(null);
    // fly: full throttle down the runway, Space to lift off, then up and away
    await page.evaluate(() => (window as any).__wt.town.teleport(244, 0.5, 246, Math.PI));
    await expect.poll(() => prompt(page)).toEqual(['Fly', 'Plane']);
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe('plane');
    await hold(page, ['KeyW'], 3500);
    await page.keyboard.down('KeyW'); await page.keyboard.down('Space');
    await page.waitForFunction(() => (window as any).__wt.town.vehicles.planes.body.y > 25, null, { timeout: 15_000 });
    await page.keyboard.up('Space');
    await page.waitForTimeout(1200);
    await page.keyboard.up('KeyW');
    const pl = await page.evaluate(() => { const b = (window as any).__wt.town.vehicles.planes.body; return { y: b.y, speed: b.speed, ground: b.ground }; });
    expect(pl.ground).toBe(false);
    expect(pl.speed).toBeGreaterThan(60);
    expect((await me(page)).y).toBeGreaterThan(20);
    await shot(page, 'plane-air');
    // bail out: I drop from the sky, the plane goes back to the airfield
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe(null);
    expect(await lastToast(page)).toContain('Bailed out');
    const y0 = (await me(page)).y;
    await page.waitForTimeout(400);
    expect((await me(page)).y).toBeLessThan(y0 - 3);
    expect(await page.evaluate(() => (window as any).__wt.town.vehicles.planes.park.root.visible)).toBe(true);

    // a minigame taking me out of town gets me out of the car first
    await page.evaluate(() => (window as any).__wt.town.teleport(100, 0.5, 32, 0));
    await page.waitForTimeout(3500);
    await page.evaluate(() => { const w = (window as any).__wt; w.town.vehicles.townCars[0].drivePrompt.act(); });
    expect(await kind(page)).toBe('car');
    await page.evaluate(() => { const w = (window as any).__wt; const off = w.town.takeOver({}); off(); });
    expect(await kind(page)).toBe(null);

    // night, and low quality, in the car
    await page.evaluate(() => { const w = (window as any).__wt; w.town.teleport(100, 0.5, 32, 0); w.town.day.clockMin = 23 * 60; });
    await page.waitForTimeout(300);
    await page.evaluate(() => (window as any).__wt.town.vehicles.townCars[0].drivePrompt.act());
    await look(page, -2.4, 0.3, 22);
    await page.waitForTimeout(700);
    await shot(page, 'night-car');
    await page.evaluate(() => { const w = (window as any).__wt; w.town.day.clockMin = 10 * 60; w.engine.commands.setQuality('low'); });
    await page.waitForTimeout(800);
    await shot(page, 'low-car');
    await page.evaluate(() => { const w = (window as any).__wt; w.engine.commands.setQuality('auto'); w.town.freeMe(); });
    expect(errorsOf(page)).toEqual([]);
    await page.context().close();
});

test('online: B sees A drive, rides along, A gets out and the car stays; C arrives later', async ({ browser }) => {
    test.setTimeout(150_000);
    const a = await open(browser), b = await open(browser);
    const idA = await a.evaluate(() => (window as any).__wt.net.id as string);
    const idB = await b.evaluate(() => (window as any).__wt.net.id as string);
    await a.waitForFunction((id) => (window as any).__wt.town.remotes.list.has(id), idB);
    await b.waitForFunction((id) => (window as any).__wt.town.remotes.list.has(id), idA);

    // what A sends walking for 5 seconds
    await a.evaluate(() => (window as any).__wt.town.teleport(-100, 0.5, 16, Math.PI / 2));
    await a.waitForTimeout(1500);
    await a.bringToFront();
    // messages sent in the 5 seconds from the first one after `from` (so both windows line up with the batching)
    const now = () => a.evaluate(() => performance.now());
    const sentIn5s = (from: number) => a.evaluate((from) => { const T = ((window as any).__sendT as number[]).filter((t) => t >= from); return T.length ? T.filter((t) => t < T[0]! + 5000).length : 0; }, from);
    let s0 = await now();
    await a.evaluate(() => { (window as any).__wt.town.rig.yaw = -Math.PI / 2; });
    await hold(a, ['KeyW'], 5000);
    await a.waitForTimeout(1500);
    const walking = await sentIn5s(s0);

    // A gets in the blue car and drives it for 5 seconds; B sees it go along the same path
    await a.evaluate(() => (window as any).__wt.town.teleport(140, 0.5, 86, 0));
    await a.waitForTimeout(600);
    await a.evaluate(() => (window as any).__wt.town.vehicles.townCars[1].drivePrompt.act());
    expect(await kind(a)).toBe('car');
    await a.waitForTimeout(800);
    const pathA: V[] = [], pathB: V[] = [];
    s0 = await now();
    const rec = setInterval(() => {
        void carAt(a, 1).then((c) => pathA.push(c)).catch(() => {});
        void carAt(b, 1).then((c) => pathB.push(c)).catch(() => {});
    }, 100);
    await a.keyboard.down('KeyW');
    await a.waitForTimeout(1200);
    await a.keyboard.down('KeyD');
    await a.waitForTimeout(900);
    await a.keyboard.up('KeyD');
    await a.waitForTimeout(1100);
    await a.keyboard.up('KeyW');
    await a.keyboard.down('KeyS');
    await a.waitForTimeout(1800);
    await a.keyboard.up('KeyS');
    await a.waitForTimeout(1500);
    clearInterval(rec);
    const driving = await sentIn5s(s0);
    console.log(`A sent ${walking} messages walking for 5 s, ${driving} driving for 5 s`);
    expect(driving).toBeLessThanOrEqual(walking);
    expect(driving).toBeGreaterThan(5);
    // B's car went where A's did, and ended where A's is
    const endA = await carAt(a, 1);
    await expect.poll(async () => { const c = await carAt(b, 1); return Math.hypot(c.x - endA.x, c.z - endA.z); }, { timeout: 5000 }).toBeLessThan(1);
    const moved = pathB.filter((p) => Math.hypot(p.x - 140, p.z - 93) > 3);
    expect(moved.length).toBeGreaterThan(10);
    // how far each point B drew is from the path A drove. A's path is a line through its samples, not the samples
    // themselves: they're read every 100 ms at best (much less often on a busy machine), metres apart at speed, so
    // the distance to the nearest sample measured how often the test could look, not where B drew the car
    const toPath = (p: V) => {
        let best = Infinity;
        for (let k = 0; k < pathA.length; k++) {
            const q = pathA[k]!, r = pathA[k + 1] ?? q, dx = r.x - q.x, dz = r.z - q.z, L = dx * dx + dz * dz;
            const u = L > 0 ? Math.max(0, Math.min(1, ((p.x - q.x) * dx + (p.z - q.z) * dz) / L)) : 0;
            best = Math.min(best, Math.hypot(q.x + dx * u - p.x, q.z + dz * u - p.z));
        }
        return best;
    };
    const off = moved.map(toPath);
    console.log(`B drew the car at most ${Math.max(...off).toFixed(2)} from A's path (${moved.length} points)`);
    expect(Math.max(...off)).toBeLessThan(1.5);
    // B sees A in the driver's seat
    expect(await b.evaluate((id) => (window as any).__wt.town.remotes.list.get(id).ch.netState, idA)).toBe('drive');

    // B walks up: the prompt says Ride (A's car); B gets in and rides along
    await b.evaluate(([x, z]) => (window as any).__wt.town.teleport(x - 6, 0.5, z, 0), [endA.x, endA.z]);
    await expect.poll(async () => (await prompt(b))?.[0]).toBe('Ride');
    expect((await prompt(b))![1]).toMatch(/'s car$/);
    await b.bringToFront();
    await b.keyboard.press('KeyE');
    await expect.poll(() => kind(b)).toBe('ride');
    // A sees B in a passenger seat
    await a.waitForFunction((id) => (window as any).__wt.town.remotes.list.get(id)?.ch.netState === 'ride', idB, { timeout: 5000 });
    await a.bringToFront();
    await hold(a, ['KeyW'], 1500);
    await hold(a, ['KeyS'], 1200);
    await a.waitForTimeout(1200);
    const endA2 = await carAt(a, 1);
    expect(Math.hypot(endA2.x - endA.x, endA2.z - endA.z)).toBeGreaterThan(8);
    // B rode along: B is in the car on B's screen, where A left it
    await expect.poll(async () => { const m = await me(b); return Math.hypot(m.x - endA2.x, m.z - endA2.z); }, { timeout: 5000 }).toBeLessThan(4);
    await b.evaluate(() => { const r = (window as any).__wt.town.rig; r.yaw = (window as any).__wt.town.vehicles.myRide.body.yaw + Math.PI; r.pitch = 0.3; });
    await b.waitForTimeout(400);
    await shot(b, 'passenger');
    // A gets out: the car stays where it is, B is still in it; B hops out with Space
    await a.keyboard.press('KeyE');
    await expect.poll(() => kind(a)).toBe(null);
    await a.waitForTimeout(1500);
    const leftA = await carAt(a, 1);
    const leftB = await carAt(b, 1);
    expect(Math.hypot(leftA.x - leftB.x, leftA.z - leftB.z)).toBeLessThan(1);
    expect(await kind(b)).toBe('ride');
    await b.bringToFront();
    await b.keyboard.press('Space');
    await expect.poll(() => kind(b)).toBe(null);

    // A spawns a car: B sees it
    await a.evaluate(() => (window as any).__wt.town.teleport(-30, 0.5, 30, 0));
    await a.waitForTimeout(300);
    await a.evaluate(() => (window as any).__wt.town.spawnCar('#8e44ad'));
    const ownA = await a.evaluate(() => { const c = (window as any).__wt.town.vehicles.ownCar; return { x: c.body.x, z: c.body.z }; });
    await b.waitForFunction((id) => (window as any).__wt.town.vehicles.spawned.has(id), idA, { timeout: 5000 });
    const sp = await b.evaluate((id) => { const c = (window as any).__wt.town.vehicles.spawned.get(id); return { x: c.body.x, z: c.body.z, color: c.color }; }, idA);
    expect(sp.color).toBe('#8e44ad');
    expect(Math.hypot(sp.x - ownA.x, sp.z - ownA.z)).toBeLessThan(0.1);

    // C arrives later: sees the blue car where A left it, and A's spawned car
    const c = await open(browser);
    await c.waitForFunction((id) => (window as any).__wt.town.vehicles.spawned.has(id), idA, { timeout: 10_000 });
    await expect.poll(async () => { const p = await carAt(c, 1); return Math.hypot(p.x - leftA.x, p.z - leftA.z); }, { timeout: 5000 }).toBeLessThan(1);
    const spC = await c.evaluate((id) => { const k = (window as any).__wt.town.vehicles.spawned.get(id); return { x: k.body.x, z: k.body.z, color: k.color }; }, idA);
    expect(spC.color).toBe('#8e44ad');
    expect(Math.hypot(spC.x - ownA.x, spC.z - ownA.z)).toBeLessThan(0.1);

    // A and B grab the yellow car at the same moment: the smaller id drives on every screen, the other is out
    await a.evaluate(() => (window as any).__wt.town.teleport(160, 0.5, 30, 0));
    await b.evaluate(() => (window as any).__wt.town.teleport(156, 0.5, 30, 0));
    await a.waitForTimeout(800);
    await Promise.all([a.evaluate(() => (window as any).__wt.town.vehicles.townCars[2].drivePrompt.act()), b.evaluate(() => (window as any).__wt.town.vehicles.townCars[2].drivePrompt.act())]);
    const winner = idA < idB ? idA : idB, aWins = winner === idA;
    await expect.poll(() => kind(aWins ? b : a), { timeout: 5000 }).toBe(null);
    expect(await kind(aWins ? a : b)).toBe('car');
    for (const p of [a, b, c]) await expect.poll(() => p.evaluate((w) => { const car = (window as any).__wt.town.vehicles.townCars[2]; return car.winner === w || (car.netDriver?.id === w); }, winner), { timeout: 5000 }).toBe(true);
    await (aWins ? a : b).evaluate(() => (window as any).__wt.town.freeMe());

    for (const p of [a, b, c]) expect(errorsOf(p)).toEqual([]);
    await c.context().close(); await b.context().close(); await a.context().close();
});

test.describe('on a phone', () => {
    test('the stick drives, the buttons honk and get you out', async ({ browser }) => {
        const page = await open(browser, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, false);
        await expect(page.locator('.wt-touch')).toHaveClass(/on/);
        // walk up to the red car wherever it is (someone online may have moved it; they tell newcomers where it is),
        // again while waiting: the dev server may reload the page once while other code changes
        await expect.poll(async () => {
            await page.evaluate(() => {
                const w = (window as any).__wt, c = w?.town.vehicles.townCars[0];
                if (c && Math.hypot(w.me.x - c.body.x, w.me.z - c.body.z) > 8.5) w.town.teleport(c.body.x - Math.cos(c.body.yaw) * 6, c.body.y + 0.5, c.body.z + Math.sin(c.body.yaw) * 6, 0);
            });
            return page.locator('.wt-btn[data-action="use"]').isVisible();
        }, { timeout: 15_000 }).toBe(true);
        // tap the use button: in the car; the horn and the door show, run and jump hide
        await page.evaluate(async () => {
            const btn = document.querySelector('.wt-btn[data-action="use"]')!;
            btn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 3, pointerType: 'touch', bubbles: true, cancelable: true }));
            await new Promise((r) => setTimeout(r, 80));
            btn.dispatchEvent(new PointerEvent('pointerup', { pointerId: 3, pointerType: 'touch', bubbles: true, cancelable: true }));
        });
        await expect.poll(() => kind(page)).toBe('car');
        await expect(page.locator('.wt-btn[data-action="horn"]')).toBeVisible();
        await expect(page.locator('.wt-btn[data-action="vehExit"]')).toBeVisible();
        await expect(page.locator('.wt-btn[data-action="sprint"]')).toBeHidden();
        await expect(page.locator('.wt-btn[data-action="jump"]')).toBeHidden();
        const c0 = await carAt(page, 0);
        // the stick forward and a little right: it drives and turns
        await page.evaluate(async () => {
            const zone = document.querySelector('.wt-stickzone')!;
            const ev = (type: string, x: number, y: number) => zone.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: true }));
            ev('pointerdown', 120, 300);
            ev('pointermove', 135, 240);
            await new Promise((r) => setTimeout(r, 1600));
            ev('pointerup', 135, 240);
        });
        const c1 = await carAt(page, 0);
        expect(Math.hypot(c1.x - c0.x, c1.z - c0.z)).toBeGreaterThan(12);
        expect(Math.abs(c1.yaw - c0.yaw)).toBeGreaterThan(0.1);
        await shot(page, 'phone-driving');
        // the door button gets you out; the buttons go away
        await page.evaluate(async () => {
            const btn = document.querySelector('.wt-btn[data-action="vehExit"]')!;
            btn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 4, pointerType: 'touch', bubbles: true, cancelable: true }));
            await new Promise((r) => setTimeout(r, 80));
            btn.dispatchEvent(new PointerEvent('pointerup', { pointerId: 4, pointerType: 'touch', bubbles: true, cancelable: true }));
        });
        await expect.poll(() => kind(page)).toBe(null);
        await expect(page.locator('.wt-btn[data-action="horn"]')).toBeHidden();
        await expect(page.locator('.wt-btn[data-action="jump"]')).toBeVisible();
        expect(errorsOf(page)).toEqual([]);
        await page.context().close();
    });
});

// Pictures of the old game's cars and plane to compare with (only when asked: WT_OLD=1)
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
    const place = (x: number, z: number, yaw: number, pitch: number, dist: number) => page.evaluate(([x, z, yaw, pitch, dist]) => {
        // eslint-disable-next-line no-eval
        const g = (0, eval)('({ me, cam })');
        g.me.pos.set(x, 0.5, z); g.me.vel.set(0, 0, 0); g.cam.yaw = yaw; g.cam.pitch = pitch; g.cam.distT = g.cam.dist = dist; g.cam.user = 2;
    }, [x, z, yaw, pitch, dist]);
    await place(130, 66, Math.PI * 0.82, 0.42, 60);
    await page.waitForTimeout(1200);
    await shot(page, 'old-parked-cars');
    await place(100, 30, 0, 0.3, 16);
    await page.waitForTimeout(500);
    await page.evaluate(() => { const g = (0, eval)('({ me, cars })'); g.cars[0].enter(g.me); });
    await page.keyboard.down('KeyW'); await page.waitForTimeout(1900); await page.keyboard.up('KeyW');
    await shot(page, 'old-driving');
    await place(-205, -132, -0.6, 0.3, 30);
    await page.waitForTimeout(800);
    await shot(page, 'old-plane-parked');
});
