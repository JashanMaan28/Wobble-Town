// The Wobble Casino's front and collision, built into a real World and walked with the real Body: nothing on the
// façade stands in front of the WOBBLE CASINO sign; you walk in along the red carpet, or round the ropes and in at
// the side of the doors, but not through the ropes, the folded glass doors or the topiary; and every prompt the
// building adds (slots, Plinko, the cashier) and the spot the map hops to are standing room on the floor.
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
    const ctx = new Proxy({}, {
        get: (_t, k) => k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop() {} })
            : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => undefined,
        set: () => true,
    });
    (globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => ctx }) };
});
vi.mock('../../state/casino', () => ({ casinoStore: { getState: () => ({}), setState() {}, subscribe: () => () => {} }, openCasino() {} }));

import { World, type Solid } from '../../engine/world';
import { Body } from '../../engine/body';
import { HGT, RAD } from '../../engine/constants';
import type { Interactable, TownBuildContext } from '../build';
import type { TownScene } from '../town';
import { buildCasino } from './build';
import { CASINO, CASINO_SIGN, DOORS, ROPES } from './layout';

type Box = [number, number, number, number, number, number];
function build() {
    const world = new World(), its: Interactable[] = [], decos: Box[] = [];
    const deco = world.deco.bind(world);
    world.deco = (...a: Parameters<World['deco']>) => { decos.push(a.slice(0, 6) as Box); deco(...a); };
    const mat = () => Object.assign(new THREE.MeshStandardMaterial(), { userData: {} });
    const c = {
        world, root: new THREE.Group(), lib: { own: <T>(x: T) => x }, M: new Proxy({}, { get: () => mat() }), tex: {}, rng: Math.random,
        cmat: () => mat(), addSign: () => new THREE.Mesh(), signTex: () => new THREE.Texture(),
        addSeat: () => ({}), addInteractable: (i: Interactable) => { its.push(i); return () => {}; },
        addMesh: <T extends THREE.Object3D>(m: T) => m,
    } as unknown as TownBuildContext;
    // the pink promenade in front (build.ts), 0.5 high like the casino's floor
    world.solid(120, 0, -22, 240, 0.5, 10, null);
    buildCasino(c, { engine: { quality: 'low' } } as unknown as TownScene);
    world.buildGrid();
    return { world, its, decos };
}
const { world, its, decos } = build();
const F = CASINO.floor;

const inside = (b: { x: number; y: number; z: number }): Solid[] => world.solids.filter((s) =>
    b.x + RAD * 0.9 > s.x0 && b.x - RAD * 0.9 < s.x1 && b.z + RAD * 0.9 > s.z0 && b.z - RAD * 0.9 < s.z1 && b.y < s.y1 - 0.05 && b.y + HGT > s.y0 + 0.05);
function walk(x: number, z: number, wx: number, wz: number, secs: number): Body {
    const b = new Body(world);
    b.set(x, F, z);
    for (let i = 0; i < secs * 60; i++) b.step(1 / 60, wx, wz, false);
    return b;
}

describe('the Wobble Casino', () => {
    it('has nothing on the façade in front of the WOBBLE CASINO sign', () => {
        const S = CASINO_SIGN, sx0 = S.x - S.w / 2, sx1 = S.x + S.w / 2, sy0 = S.y - S.h / 2, sy1 = S.y + S.h / 2;
        const boxes: Box[] = [...decos, ...world.solids.map((s) => [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1] as Box)];
        const front = boxes.filter(([x0, y0, z0, x1, y1, z1]) => x1 > sx0 && x0 < sx1 && y1 > sy0 && y0 < sy1 && Math.max(z0, z1) > S.z && Math.min(z0, z1) < S.z + 30);
        expect(front).toEqual([]);
        // and it hangs clear of the canopy below and the cornice above (the frame is 0.8 round the face)
        expect(sy0 - 0.8).toBeGreaterThan(F + 19.6);
        expect(sy1 + 0.8).toBeLessThanOrEqual(CASINO.ceil - 0.6 + 1e-9);
    });

    it('lets you walk in from the promenade along the red carpet', () => {
        const b = walk(DOORS.x, 2, 0, -1, 2.5);
        expect(b.z).toBeLessThan(CASINO.z1 - 8);
        expect(b.y).toBe(F);
    });

    it('keeps you out of the velvet ropes, and in at the side of the doors round them', () => {
        const across = walk(DOORS.x - 9, -15, 1, 0, 1.5);
        expect(across.x).toBeLessThan(DOORS.x - ROPES.dx - 0.3 - RAD + 0.01);
        const side = walk(DOORS.x - 6.3, -16, 0, -1, 2);
        expect(side.z).toBeLessThan(CASINO.z1 - 5);
    });

    it('makes the folded-open glass doors and the topiary solid', () => {
        const glass = walk(DOORS.x - DOORS.half - 4, CASINO.z1 - 3, 1, 0, 1);
        expect(glass.x).toBeLessThan(DOORS.x - DOORS.half + 0.4 - 0.1 - RAD + 0.01);
        const bush = walk(DOORS.x - 25, -14, 1, 0, 1);
        expect(bush.x).toBeLessThan(DOORS.x - 18 - 1.7 - RAD + 0.01);
    });

    it('has standing room on the floor at every prompt it adds and where the map hops you to', () => {
        const spots = [{ x: DOORS.x, y: F, z: CASINO.z1 - 6 }, ...its];
        expect(its.length).toBeGreaterThan(28);
        for (const p of spots) {
            const b = new Body(world);
            b.set(p.x, Math.max(0.5, p.y + 0.2), p.z);
            for (let i = 0; i < 60; i++) b.step(1 / 60, 0, 0, false);
            expect({ at: [p.x, p.z], y: b.y, inside: inside(b) }).toEqual({ at: [p.x, p.z], y: F, inside: [] });
        }
    });
});
