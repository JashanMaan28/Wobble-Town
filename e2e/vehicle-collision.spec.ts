// Cars and the parked plane are solid in a real browser: walking into a town car's side stops you, you can hop onto
// its hood and roof and stand there, the Drive prompt still works from up there, getting out by a wall uses the other
// door, a car put down on top of you pushes you out, a spawned car is solid, someone else's car pushes you out of its
// way online, and the plane still takes off from its parking spot. A watcher in the page checks every frame that
// you're never inside a car. Screenshots go to SHOT_DIR.

import { expect, test, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = process.env.SHOT_DIR ?? 'test-results/vehicle-collision-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOT_DIR, name + '.png') });

async function open(browser: Browser, online: boolean): Promise<Page> {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    (page as unknown as { errors: string[] }).errors = errors;
    await page.goto('/?autoplay');
    await page.waitForFunction((online) => { const w = (window as any).__wt; return !!w && w.engine.frames > 10 && (!online || w.net.status === 'on'); }, online, { timeout: 30_000 });
    // every frame: am I (on foot) inside any car's collider? (more than a hair: 0.1 stud)
    await page.evaluate(() => {
        const w = (window as any).__wt;
        w.inside = 0; w.insideAt = null;
        const tick = () => {
            const v = w.town.vehicles, me = w.me, b = me.body;
            if (!v.active && !me.dead) for (const o of w.town.world.oriented) {
                if (!o.on || !(b.y < o.y1 - 0.1 && b.y + 5.3 > o.y0 + 0.1)) continue;
                const dx = b.x - o.x, dz = b.z - o.z, c = Math.cos(o.yaw), s = Math.sin(o.yaw), lx = c * dx - s * dz, lz = s * dx + c * dz;
                const ex = Math.max(0, Math.abs(lx) - o.hx), ez = Math.max(0, Math.abs(lz) - o.hz);
                if (Math.hypot(ex, ez) < 0.9) { w.inside++; w.insideAt = [b.x, b.y, b.z]; }
            }
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    });
    return page;
}
const errorsOf = (p: Page) => (p as unknown as { errors: string[] }).errors;
const insideCount = async (p: Page) => { const [n, at] = await p.evaluate(() => [(window as any).__wt.inside, (window as any).__wt.insideAt]); return n ? 'inside ' + n + ' frames, last at ' + JSON.stringify(at) : 0; };
type V = { x: number; y: number; z: number };
const me = (p: Page) => p.evaluate(() => { const m = (window as any).__wt.me; return { x: m.x, y: m.y, z: m.z, grounded: m.body.grounded } as V & { grounded: boolean }; });
const prompt = (p: Page) => p.evaluate(() => { const q = (window as any).__wt.town.prompt; return q ? [q.text, q.obj] as [string, string] : null; });
const kind = (p: Page) => p.evaluate(() => (window as any).__wt.town.vehicles.kind as string | null);
/** put town car i somewhere, still */
const placeCar = (p: Page, i: number, x: number, z: number, yaw: number) => p.evaluate(([i, x, z, yaw]) => {
    // the way Vehicles puts a car down (a park event, a newcomer's car list): it shoves me out of its way at once
    const v = (window as any).__wt.town.vehicles;
    v.put(v.townCars[i], { x, y: 0, z, yaw, speed: 0, steer: 0 });
}, [i, x, z, yaw] as const);

/** turn the camera so W walks toward (x, z), then hold W (and Space) for ms */
async function walkToward(p: Page, x: number, z: number, ms: number, jump = false): Promise<void> {
    await p.evaluate(([x, z]) => {
        const w = (window as any).__wt, r = w.town.rig, m = w.me;
        // the camera looks along its yaw + PI; W walks the way it looks
        r.yaw = Math.atan2(x - m.x, z - m.z) + Math.PI; r.user = 2;
    }, [x, z] as const);
    await p.keyboard.down('KeyW');
    if (jump) await p.keyboard.down('Space');
    await p.waitForTimeout(ms);
    if (jump) await p.keyboard.up('Space');
    await p.keyboard.up('KeyW');
}

test('town cars and the parked plane are solid; hop on, drive, get out safely', async ({ browser }) => {
    test.setTimeout(150_000);
    const page = await open(browser, false);
    // an open stretch of the airfield's grass to work on
    const X = 215, Z = 120;
    await placeCar(page, 0, X, Z, 0.6);
    await page.evaluate(([x, z]) => (window as any).__wt.town.teleport(x + 14, 0.5, z, 0), [X, Z] as const);
    await page.waitForTimeout(400);

    // walk straight at its side: stopped beside it, never inside
    await walkToward(page, X, Z, 2000);
    let m = await me(page);
    expect(Math.hypot(m.x - X, m.z - Z)).toBeGreaterThan(3.3 + 0.9);
    expect(m.y).toBeLessThan(0.6);
    expect(await insideCount(page)).toBe(0);
    await page.evaluate(() => { const r = (window as any).__wt.town.rig; r.distT = r.dist = 22; r.pitch = 0.45; });
    await page.waitForTimeout(300);
    await shot(page, 'against-the-side');

    // one short hop at it: up on the hood or roof, standing (no head through the roof); then up onto the roof
    for (let i = 0; i < 3 && Math.abs((await me(page)).y - 5.4) > 0.05; i++) {
        await walkToward(page, X, Z, 280, true);
        await page.waitForTimeout(800);
        m = await me(page);
        expect(m.grounded).toBe(true);
        expect([0, 3.2, 5.4].some((h) => Math.abs(m.y - h) < 0.05), `stood at y ${m.y}`).toBe(true);
    }
    m = await me(page);
    expect(m.y).toBeCloseTo(5.4, 1);
    expect(await page.evaluate(() => { const w = (window as any).__wt; return w.town.vehicles.townCars[0].cc.parts.includes(w.me.body.support); })).toBe(true);
    await shot(page, 'on-the-roof');
    expect(await insideCount(page)).toBe(0);

    // the Drive prompt works from up there; drive off and get out
    await expect.poll(() => prompt(page)).toEqual(['Drive', 'Car']);
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe('car');
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe(null);
    m = await me(page);
    expect(m.y).toBeLessThan(1);
    await page.waitForTimeout(300);
    expect(await insideCount(page)).toBe(0);

    // parked against a wall on the driver's side: out of the other door
    await page.evaluate(([x, z]) => (window as any).__wt.town.teleport(x - 12, 0.5, z, 0), [X, Z] as const);
    await page.evaluate(([x, z]) => { const w = (window as any).__wt.town.world; w.solid(x + 3.6, 0, z - 20, x + 5, 12, z + 20, null); }, [X, Z] as const);
    await placeCar(page, 0, X, Z, 0);
    await page.evaluate(([x, z]) => (window as any).__wt.town.teleport(x - 5, 0.5, z, 0), [X, Z] as const);
    await expect.poll(() => prompt(page)).toEqual(['Drive', 'Car']);
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe('car');
    await page.waitForTimeout(300);
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe(null);
    m = await me(page);
    expect(m.x).toBeLessThan(X - 4);
    expect(await insideCount(page)).toBe(0);

    // a car put down right on top of me pushes me out
    await page.evaluate(([x, z]) => (window as any).__wt.town.teleport(x - 30, 0.5, z, 0), [X, Z] as const);
    await page.waitForTimeout(300);
    m = await me(page);
    await placeCar(page, 1, m.x + 0.5, m.z - 1, 1.1);
    await page.waitForTimeout(300);
    expect(await insideCount(page)).toBe(0);

    // a car I spawn is solid too
    await page.evaluate(([x, z]) => (window as any).__wt.town.teleport(x - 30, 0.5, z + 40, 0), [X, Z] as const);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as any).__wt.town.spawnCar('#8e44ad'))).toBe(true);
    const own = await page.evaluate(() => { const c = (window as any).__wt.town.vehicles.ownCar; return { x: c.body.x, z: c.body.z }; });
    await walkToward(page, own.x, own.z, 1500);
    m = await me(page);
    expect(Math.hypot(m.x - own.x, m.z - own.z)).toBeGreaterThan(4);
    expect(await insideCount(page)).toBe(0);
    await page.evaluate(() => { const r = (window as any).__wt.town.rig; r.distT = r.dist = 20; r.pitch = 0.35; });
    await page.waitForTimeout(300);
    await shot(page, 'spawned-car');

    // the parked plane: its fuselage stops you; the plane still takes off from its spot
    const pl = await page.evaluate(() => { const b = (window as any).__wt.town.vehicles.planes.body; return { x: b.x, z: b.z }; });
    void pl;
    const park = await page.evaluate(async () => { const m = await import('/src/client/town/vehicles/planePhysics.ts'); return m.AIRFIELD; });
    await page.evaluate(([x, z]) => (window as any).__wt.town.teleport(x + 6, 0.5, z + 5, 0), [park.parkX, park.parkZ] as const);
    await page.waitForTimeout(300);
    await walkToward(page, park.parkX, park.parkZ + 5, 1500);
    m = await me(page);
    expect(m.x).toBeGreaterThan(park.parkX + 1.75 + 0.9);
    await page.evaluate(([x, z]) => (window as any).__wt.town.teleport(x - 6, 0.5, z, 0), [park.parkX, park.parkZ] as const);
    await expect.poll(() => prompt(page)).toEqual(['Fly', 'Plane']);
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe('plane');
    await page.keyboard.down('KeyW'); await page.waitForTimeout(3000); await page.keyboard.up('KeyW');
    expect(await kind(page)).toBe('plane');
    expect(await page.evaluate(() => (window as any).__wt.town.vehicles.planes.body.speed)).toBeGreaterThan(30);
    await page.keyboard.press('KeyE');
    await expect.poll(() => kind(page)).toBe(null);
    await page.waitForTimeout(300);
    expect(await insideCount(page)).toBe(0);

    expect(errorsOf(page)).toEqual([]);
});

test('the painted parked cars in the bays: hop on and you stand on the hood or roof, never in the cabin', async ({ browser }) => {
    test.setTimeout(90_000);
    const page = await open(browser, false);
    // the bay cars' cabins: boxes from 3.2 to 5.4 (they used to be one box to 4: you stood inside the cabin)
    const cabs = await page.evaluate(() => (window as any).__wt.town.world.solids
        .filter((s: any) => Math.abs(s.y0 - 3.2) < 1e-6 && Math.abs(s.y1 - 5.4) < 1e-6)
        .map((s: any) => [s.x0, s.z0, s.x1, s.z1]) as [number, number, number, number][]);
    expect(cabs.length).toBeGreaterThanOrEqual(9);
    const [x0, z0, x1, z1] = cabs[0]!, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    // watch for standing over a cabin lower than its roof
    await page.evaluate((cabs) => {
        const w = (window as any).__wt;
        w.inCab = 0;
        const tick = () => {
            const b = w.me.body;
            for (const [a, c, d, e] of cabs) if (b.grounded && b.x > a && b.x < d && b.z > c && b.z < e && b.y > 0.5 && b.y < 5.35) w.inCab++;
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }, cabs);
    for (const [ox, oz] of [[10, 0], [0, 12], [-10, 0], [0, -12]] as const) {
        await page.evaluate(([x, z]) => (window as any).__wt.town.teleport(x, 0.5, z, 0), [cx + ox, cz + oz] as const);
        await page.waitForTimeout(300);
        for (let i = 0; i < 3; i++) await walkToward(page, cx, cz, 700, true);
        await page.waitForTimeout(500);
        const m = await me(page);
        expect([0, 3.2, 5.4].some((h) => Math.abs(m.y - h) < 0.6)).toBe(true);
    }
    // the last one ends up on top: show it
    await page.evaluate(() => { const r = (window as any).__wt.town.rig; r.distT = r.dist = 20; r.pitch = 0.5; });
    await page.waitForTimeout(300);
    await shot(page, 'bay-car-roof');
    expect(await page.evaluate(() => (window as any).__wt.inCab)).toBe(0);
    expect(errorsOf(page)).toEqual([]);
});

test('someone else\'s car pushes me out of its way online', async ({ browser }) => {
    test.setTimeout(120_000);
    const a = await open(browser, true), b = await open(browser, true);
    const X = 215, Z = 160;
    // A gets in town car 2 a little way off; B stands in its path
    for (const p of [a, b]) await placeCar(p, 2, X, Z - 30, 0);
    await a.evaluate(([x, z]) => (window as any).__wt.town.teleport(x + 5, 0.5, z - 30, 0), [X, Z] as const);
    await expect.poll(() => prompt(a)).toEqual(['Drive', 'Car']);
    await a.keyboard.press('KeyE');
    await expect.poll(() => kind(a)).toBe('car');
    await b.evaluate(([x, z]) => (window as any).__wt.town.teleport(x, 0.5, z, 0), [X, Z] as const);
    await b.waitForTimeout(800);
    // A drives along +z through where B stands
    await a.evaluate(() => { const r = (window as any).__wt.town.rig; r.yaw = Math.PI; });
    await a.keyboard.down('KeyW'); await a.waitForTimeout(1800); await a.keyboard.up('KeyW');
    await a.keyboard.down('KeyS'); await a.waitForTimeout(800); await a.keyboard.up('KeyS');
    await b.waitForTimeout(1200);
    const carB = await b.evaluate(() => { const c = (window as any).__wt.town.vehicles.townCars[2]; return { z: c.body.z, driven: !!c.netDriver }; });
    expect(carB.z).toBeGreaterThan(Z - 10);   // B saw it come through
    expect(await insideCount(b)).toBe(0);
    await b.evaluate(() => { const r = (window as any).__wt.town.rig; r.distT = r.dist = 24; r.pitch = 0.5; });
    await b.waitForTimeout(300);
    await shot(b, 'pushed-aside-online');
    expect(errorsOf(a)).toEqual([]);
    expect(errorsOf(b)).toEqual([]);
});
