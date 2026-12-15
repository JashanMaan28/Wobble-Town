// Benches in the real town: sitting on each kind faces you away from its backrest (screenshots from in front and
// behind go to SHOT_DIR), getting up lands you clear, the backrest stops you walking through it from behind, and
// no bench's boxes run into the lamps, planters or other furniture round it.

import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { PLAZA } from '../src/client/town/layout';

const SHOT_DIR = process.env.SHOT_DIR ?? 'test-results/seating-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

async function boot(page: Page): Promise<void> {
    const ready = () => page.waitForFunction(() => { const w = (window as any).__wt; return !!w && w.engine.frames > 10; }, null, { timeout: 30_000 });
    await page.goto('/?autoplay');
    await ready();
    await page.waitForLoadState('networkidle');
    await ready();
    await page.waitForTimeout(1500);   // the town's models (street.glb) swap in for the simple shapes
}

type Seat = { x: number; y: number; z: number; yaw: number; label: string };
const seatNear = (page: Page, x: number, z: number) => page.evaluate(([x, z]) => {
    const w = (window as any).__wt;
    let best = null, bd = Infinity;
    for (const s of w.town.seats) { const d = Math.hypot(s.x - x, s.z - z); if (s.label === 'Bench' && d < bd) { bd = d; best = s; } }
    return best ? { x: best.x, y: best.y, z: best.z, yaw: best.yaw, label: best.label } : null;
}, [x, z] as const) as Promise<Seat | null>;

test('benches: sit facing away from the backrest, get up clear, can\'t walk through it', async ({ page }) => {
    test.setTimeout(120_000);
    const errs: string[] = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await boot(page);

    // the four ways the plaza benches face (toward the fountain), a promenade bench (facing the shops) and the park's
    const spots: [string, number, number][] = [
        ['plaza-south', PLAZA.x + 11, PLAZA.z + 25], ['plaza-north', PLAZA.x - 11, PLAZA.z - 25],
        ['plaza-east', PLAZA.x + 25, PLAZA.z + 11], ['plaza-west', PLAZA.x - 25, PLAZA.z - 11],
        ['promenade', -96, 5], ['park', 60, 262],
    ];
    for (const [name, x, z] of spots) {
        const s = (await seatNear(page, x, z))!;
        expect(s, name).toBeTruthy();
        // sit, and look from in front (a little to the side) and from behind
        await page.evaluate((s) => {
            const w = (window as any).__wt, seat = w.town.seats.find((q: Seat) => q.x === s.x && q.z === s.z);
            w.town.teleport(s.x + Math.sin(s.yaw) * 4, s.y, s.z + Math.cos(s.yaw) * 4); w.me.sit(seat);
        }, s);
        await page.waitForTimeout(400);
        const me = await page.evaluate(() => { const m = (window as any).__wt.me; return { seat: m.seat?.label, yaw: m.yaw, x: m.x, z: m.z, st: m.state }; });
        expect(me.seat, name).toBe('Bench');
        expect(me.yaw).toBeCloseTo(s.yaw, 5);
        for (const [view, dy] of [['front', 0.75], ['back', Math.PI - 0.6]] as const) {
            await page.evaluate(([yaw, dy]) => { const r = (window as any).__wt.town.rig; r.yaw = yaw + dy; r.pitch = 0.32; r.distT = 11; r.snap(); }, [s.yaw, dy] as const);
            await page.waitForTimeout(500);
            await page.screenshot({ path: path.join(SHOT_DIR, `${name}-${view}.png`) });
        }
        // get up: you land in front of the bench, out of every box
        await page.keyboard.press('Space');
        await page.waitForTimeout(900);
        const up = await page.evaluate(() => {
            const w = (window as any).__wt, m = w.me, R = 1;
            const hits = w.town.world.solids.filter((b: any) => m.x + R > b.x0 && m.x - R < b.x1 && m.z + R > b.z0 && m.z - R < b.z1 && m.y + 5 > b.y0 && m.y + 0.05 < b.y1).length;
            return { seat: m.seat, x: m.x, z: m.z, y: m.y, hits };
        });
        expect(up.seat, name).toBeNull();
        expect(up.hits, `${name}: standing inside a box after getting up`).toBe(0);
        const fwd = (up.x - s.x) * Math.sin(s.yaw) + (up.z - s.z) * Math.cos(s.yaw);
        expect(fwd, `${name}: got up in front`).toBeGreaterThan(1.5);
    }

    // walk at a plaza bench's back: the backrest stops you short of the seat
    {
        const s = (await seatNear(page, PLAZA.x + 11, PLAZA.z + 25))!;   // faces -z (the fountain), its back toward +z
        await page.evaluate((s) => { const w = (window as any).__wt; w.town.teleport(s.x, 0.1, s.z + 8); w.town.rig.yaw = 0; w.town.rig.pitch = 0.3; w.town.rig.snap(); }, s);
        await page.waitForTimeout(300);
        await page.keyboard.down('KeyW');
        await page.waitForTimeout(1600);
        await page.keyboard.up('KeyW');
        const p = await page.evaluate(() => { const m = (window as any).__wt.me; return { x: m.x, y: m.y, z: m.z }; });
        expect(p.y).toBeLessThan(1);                       // still on the ground, not up on the seat
        expect(p.z).toBeGreaterThan(s.z + 0.45 + 1.45 - 0.01);   // stopped at the backrest (bench centre + its back + you)
    }

    // every bench's boxes are clear of the other furniture's
    const clash = await page.evaluate(() => {
        const w = (window as any).__wt, out: string[] = [];
        const benches = w.town.seats.filter((s: Seat) => s.label === 'Bench');
        for (const s of benches) {
            // the boxes round this bench: within its reach of the seat point, from the ground
            const mine = w.town.world.solids.filter((b: any) => Math.max(Math.abs((b.x0 + b.x1) / 2 - s.x), Math.abs((b.z0 + b.z1) / 2 - s.z)) < 2.2 && b.y0 <= s.y - 1.5 && b.y1 - b.y0 < 4 && (b.x1 - b.x0) < 7 && (b.z1 - b.z0) < 7);
            const near = w.town.world.solids.filter((b: any) => !mine.includes(b) && b.y1 > s.y - 2.1 && b.y0 < s.y + 2 && b.y1 - b.y0 > 0.6 && Math.abs((b.x0 + b.x1) / 2 - s.x) < 10 && Math.abs((b.z0 + b.z1) / 2 - s.z) < 10);
            for (const a of mine) for (const b of near) if (a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0 && (b.x1 - b.x0) < 12 && (b.z1 - b.z0) < 12) out.push(`bench at ${s.x.toFixed(1)},${s.z.toFixed(1)} vs box ${[b.x0, b.y0, b.z0, b.x1, b.y1, b.z1].map((n: number) => n.toFixed(1)).join(',')}`);
        }
        return { n: benches.length, out };
    });
    expect(clash.n).toBeGreaterThan(10);
    expect(clash.out).toEqual([]);
    expect(errs).toEqual([]);
});
