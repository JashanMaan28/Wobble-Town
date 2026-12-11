import { describe, expect, it } from 'vitest';
import { B, BLOCKS, I, RECIPES, breakTime, canHarvest, dropsOf, toolId, toolOf } from './blocks';
import { Inventory } from './inventory';
import { applyDiff, diffWorld, fromB64, generate, H, SEA, toB64 } from './world';
import { newBody, ray, step } from './physics';
import { decodeM, decodeP, encodeM, encodeP } from './net';
import { hitMob, lootOf, newMob } from './mobs';

/** byte-for-byte (vitest's deep equal is slow on a million cells) */
const same = (x: Uint8Array, y: Uint8Array): boolean => x.length === y.length && x.every((v, i) => v === y[i]);

describe('the island', { timeout: 30000 }, () => {
    const a = generate(1234, 128);
    it('grows the same island from the same seed', () => {
        const b = generate(1234, 128);
        expect(same(b.grid.v, a.grid.v)).toBe(true);
        expect(same(generate(99, 128).grid.v, a.grid.v)).toBe(false);
    });
    it('has a floor of corestone, sea round the edge and dry land to spawn on', () => {
        const g = a.grid;
        for (let k = 0; k < g.W; k += 17) for (let i = 0; i < g.W; i += 17) expect(g.get(i, 0, k)).toBe(B.CORE);
        expect(g.get(1, SEA, 1)).toBe(B.WATER);
        const s = a.spawn;
        expect(s.y).toBeGreaterThan(SEA);
        expect(g.get(Math.floor(s.x), Math.floor(s.y) - 1, Math.floor(s.z))).toBe(B.GRASS);
        expect(BLOCKS[g.get(Math.floor(s.x), Math.floor(s.y), Math.floor(s.z))]?.solid ?? false).toBe(false);
    });
    it('has trees, caves and ore', () => {
        const count = (id: number) => { let n = 0; for (const v of a.grid.v) if (v === id) n++; return n; };
        expect(count(B.LOG) + count(B.PINE_LOG)).toBeGreaterThan(20);
        expect(count(B.COAL_ORE)).toBeGreaterThan(50);
        expect(count(B.COPPER_ORE)).toBeGreaterThan(20);
        expect(count(B.GEM_ORE)).toBeGreaterThan(0);
    });
    it('keeps the height map in step with edits', () => {
        const g = generate(5, 128).grid, i = 40, k = 40;
        const top = g.top[i + g.W * k]!;
        g.set(i, top + 5, k, B.STONE);
        expect(g.top[i + g.W * k]).toBe(top + 5);
        expect(g.sky(i, top + 3, k)).toBe(false);
        g.set(i, top + 5, k, B.AIR);
        expect(g.top[i + g.W * k]).toBe(top);
    });
    it('saves edits as a diff and puts them back', () => {
        const g = generate(77, 128);
        g.grid.set(10, 40, 10, B.BRICK); g.grid.set(20, 2, 20, B.AIR);
        const d = diffWorld(g.grid.v, g.base);
        const back = fromB64(toB64(d))!;
        const h = generate(77, 128);
        expect(applyDiff(back, h.grid, true)).toBe(true);
        expect(same(h.grid.v, g.grid.v)).toBe(true);
        expect(applyDiff(new Uint8Array([0, 0, 0, 9]), h.grid)).toBe(false);
    });
});

describe('the backpack', () => {
    it('stacks, fills the hotbar first and says what did not fit', () => {
        const inv = new Inventory();
        expect(inv.add(B.DIRT, 100)).toBe(0);
        expect(inv.s[0]).toEqual({ id: B.DIRT, n: 64 });
        expect(inv.s[1]).toEqual({ id: B.DIRT, n: 36 });
        expect(inv.count(B.DIRT)).toBe(100);
        for (let n = 0; n < 40; n++) inv.add(toolId('pick', 0), 1);
        expect(inv.s.filter(Boolean).length).toBe(36);
        expect(inv.add(B.STONE, 5)).toBe(5);
    });
    it('crafts only with everything there, and gives the right things', () => {
        const inv = new Inventory();
        const planks = RECIPES.find((r) => r.out[0] === B.PLANKS && r.need[0]![0] === B.LOG)!;
        expect(inv.craft(planks)).toBe(false);
        inv.add(B.LOG, 2);
        expect(inv.craft(planks)).toBe(true);
        expect(inv.count(B.PLANKS)).toBe(4);
        expect(inv.count(B.LOG)).toBe(1);
        const pick = RECIPES.find((r) => r.out[0] === toolId('pick', 0))!;
        expect(pick.at).toBe('bench');
        inv.add(I.STICK, 2);
        expect(inv.craft(pick)).toBe(true);
        expect(inv.count(toolId('pick', 0))).toBe(1);
    });
    it('wears tools out', () => {
        const inv = new Inventory(); inv.add(toolId('axe', 0), 1);
        let broke = false; for (let n = 0; n < 1000 && !broke; n++) broke = inv.wear(0);
        expect(broke).toBe(true);
        expect(inv.s[0]).toBeNull();
    });
    it('moves, merges and saves', () => {
        const inv = new Inventory(); inv.add(B.SAND, 10); inv.s[5] = { id: B.SAND, n: 60 };
        inv.move(0, 5);
        expect(inv.s[5]!.n).toBe(64); expect(inv.s[0]!.n).toBe(6);
        inv.quickMove(0);
        expect(inv.s[0]).toBeNull(); expect(inv.s[9]).toEqual({ id: B.SAND, n: 6 });
        const t = inv.save(), back = new Inventory(); back.load(t);
        expect(back.s).toEqual(inv.s);
        back.load('9999:4,abc,3:0');
        expect(back.s.every((x) => x === null)).toBe(true);
    });
});

describe('digging', () => {
    it('is faster with the right tool, and ore needs a good enough pick', () => {
        expect(breakTime(B.STONE, toolId('pick', 0))).toBeLessThan(breakTime(B.STONE, 0));
        expect(breakTime(B.LOG, toolId('axe', 3))).toBeLessThan(breakTime(B.LOG, toolId('axe', 0)));
        expect(breakTime(B.CORE, toolId('pick', 3))).toBe(Infinity);
        expect(canHarvest(B.COPPER_ORE, toolId('pick', 0))).toBe(false);
        expect(canHarvest(B.COPPER_ORE, toolId('pick', 1))).toBe(true);
        expect(dropsOf(B.STONE, 0, 0.5)).toEqual([]);
        expect(dropsOf(B.STONE, toolId('pick', 0), 0.5)).toEqual([[B.RUBBLE, 1]]);
        expect(dropsOf(B.GRASS, 0, 0.5)).toEqual([[B.DIRT, 1]]);
        expect(toolOf(toolId('sword', 2))).toEqual({ kind: 'sword', tier: 2 });
    });
});

describe('moving', { timeout: 30000 }, () => {
    it('lands on the ground and stops at walls', () => {
        const isl = generate(42, 128), g = isl.grid, s = isl.spawn;
        const b = newBody(s.x, s.y + 3, s.z);
        for (let n = 0; n < 120; n++) step(g, b, 1 / 60, { wx: 0, wz: 0, jump: false, sneak: false, sprint: false, fly: false, down: false });
        expect(b.grounded).toBe(true);
        expect(Math.abs(b.pos.y - s.y)).toBeLessThan(0.01);
        // build a wall and walk into it
        for (let y = 0; y < 3; y++) g.set(Math.floor(s.x) + 2, Math.floor(s.y) + y, Math.floor(s.z), B.STONE);
        for (let n = 0; n < 120; n++) step(g, b, 1 / 60, { wx: 1, wz: 0, jump: false, sneak: false, sprint: false, fly: false, down: false });
        expect(b.pos.x).toBeLessThan(Math.floor(s.x) + 2);
    });
    it('bounces on jelly and points at blocks', () => {
        const isl = generate(42, 128), g = isl.grid;
        for (let x = 60; x < 63; x++) for (let z = 60; z < 63; z++) { g.set(x, 50, z, B.JELLY); for (let y = 51; y < H; y++) g.set(x, y, z, B.AIR); }
        const b = newBody(61.5, 58, 61.5);
        let up = false;
        for (let n = 0; n < 120; n++) { step(g, b, 1 / 60, { wx: 0, wz: 0, jump: false, sneak: false, sprint: false, fly: false, down: false }); if (b.vel.y > 4 && b.pos.y < 55) up = true; }
        expect(up).toBe(true);
        const r = ray(g, { x: 61.5, y: 53, z: 61.5 }, { x: 0, y: -1, z: 0 }, 5);
        expect(r?.id).toBe(B.JELLY);
        expect(r?.pj).toBe(51);
    });
});

describe('the net frames', () => {
    it('round-trip', () => {
        const p = { x: 1.5, y: 30, z: -2, yaw: 1, pitch: -0.5, held: toolId('pick', 2), sneak: true, swing: false, fly: true };
        const q = decodeP(encodeP(p))!;
        expect(q.held).toBe(p.held); expect(q.sneak).toBe(true); expect(q.fly).toBe(true); expect(q.x).toBeCloseTo(1.5);
        const m = decodeM(encodeM([{ id: 7, kind: 1, col: 2, hurt: true, x: 3, y: 4, z: 5, yaw: 2, melt: 1.5, air: true }]))!;
        expect(m[0]).toMatchObject({ id: 7, kind: 1, col: 2, hurt: true, air: true });
        expect(m[0]!.yaw).toBeCloseTo(2, 2);
        expect(decodeP(new Uint8Array(3))).toBeNull();
    });
});

describe('creatures', () => {
    it('drop their own things and get knocked back', () => {
        const f = newMob(1, 'fluff', 0, 30, 0, 1);
        expect(lootOf(f, 0.1)).toEqual([[B.WOOL_P, 1]]);
        expect(lootOf(newMob(2, 'gloomy', 0, 30, 0), 0.9)).toEqual([[I.GOO, 2]]);
        hitMob(f, 3, -1, 0);
        expect(f.hp).toBe(5); expect(f.body.vel.x).toBeGreaterThan(0); expect(f.flee).toBeGreaterThan(0);
    });
});

describe('what other players may ask', () => {
    it('only edits within reach, never corestone, and only builds into open cells', async () => {
        const { editOk, Buckets } = await import('./guard');
        const at = { x: 10, y: 30, z: 10 };
        expect(editOk(at, 11, 31, 10, B.STONE, B.AIR)).toBe(true);
        expect(editOk(at, 11, 31, 10, B.AIR, B.PLANKS)).toBe(true);
        expect(editOk(at, 40, 31, 10, B.STONE, B.AIR)).toBe(false);
        expect(editOk(null, 11, 31, 10, B.STONE, B.AIR)).toBe(false);
        expect(editOk(at, 10, 0, 10, B.CORE, B.AIR)).toBe(false);
        expect(editOk(at, 11, 31, 10, B.AIR, B.CORE)).toBe(false);
        expect(editOk(at, 11, 31, 10, B.AIR, B.WATER)).toBe(false);
        expect(editOk(at, 11, 31, 10, B.STONE, B.GOLD_BLOCK)).toBe(false);
        expect(editOk(at, 11, 31, 10, B.TALLGRASS, B.GLASS)).toBe(true);
        const b = new Buckets(3, 1);
        expect([0, 0, 0, 0].map(() => b.take('a', 0))).toEqual([true, true, true, false]);
        expect(b.take('a', 1000)).toBe(true);
        expect(b.take('b', 0)).toBe(true);
    });

    it('refuses edits for a moment after a move nobody could make', async () => {
        const { MoveGuard, JUMP_BAN } = await import('./guard');
        const g = new MoveGuard();
        expect(g.settled('a', 0)).toBe(false);
        g.seen('a', 0, 10, 30, 10);
        g.seen('a', 100, 11, 30, 10);
        g.seen('a', 300, 15, 20, 10);
        expect(g.settled('a', 300)).toBe(true);
        g.seen('a', 1200, 120, 30, 120);
        expect(g.settled('a', 1300)).toBe(false);
        expect(g.settled('a', 1200 + JUMP_BAN)).toBe(true);
        g.drop('a');
        expect(g.settled('a', 5000)).toBe(false);
        // many small steps sent at once add up: no creeping across the island a packet at a time
        g.seen('b', 0, 10, 30, 10);
        for (let n = 1; n <= 30; n++) g.seen('b', 3000 + n, 10 + n, 30, 10);
        expect(g.settled('b', 3100)).toBe(false);
        // an honest sprint-flyer sending 20 a second is never stopped
        g.seen('c', 0, 10, 30, 10);
        for (let n = 1; n <= 100; n++) g.seen('c', n * 50, 10 + n * 0.99, 30, 10);
        expect(g.settled('c', 5000)).toBe(true);
    });
});
