// The Community Center's collision, built into a real World and walked with the real Body: in from the promenade,
// up the portico steps and down the aisle on the floor (never waist-deep in it), every prompt and hop point standing
// on the floor, the benches' seats on their benches facing the idea board, the rows passable, the planters not a
// step up into the bushes. No canvas in Node: the pictures are drawn on a canvas that ignores everything.
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
    const ctx = new Proxy({}, {
        get: (_t, k) => k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => undefined,
        set: () => true,
    });
    return { canvas: (w = 1, h = 1) => ({ width: w, height: h, getContext: () => ctx }) };
});
vi.mock('../engine', () => ({ makeCanvas: fake.canvas }));
vi.mock('./kit', async (original) => ({ ...await original<typeof import('./kit')>(), Kit: class { bench() {} bush() {} lampPost() {} flush() {} } }));

import { World, type Solid } from '../engine/world';
import { Body } from '../engine/body';
import { HGT, RAD } from '../engine/constants';
import type { Interactable, Seat, TownBuildContext } from './build';
import { buildCommunityCenter, COMMUNITY_ARRIVAL, COMMUNITY_HALL as L } from './community';

(globalThis as { Image?: unknown }).Image ??= class { onload: (() => void) | null = null; src = ''; };

function build() {
    const world = new World(), seats: Seat[] = [], its: Interactable[] = [];
    const mat = () => Object.assign(new THREE.MeshStandardMaterial(), { userData: {} });
    const M = new Proxy({}, { get: () => mat() }) as TownBuildContext['M'];
    const c = {
        world, root: new THREE.Group(), lib: { own: <T>(x: T) => x }, M, tex: {} as TownBuildContext['tex'], rng: Math.random,
        cmat: () => mat(), addSign: () => new THREE.Mesh(), signTex: () => new THREE.Texture(),
        addSeat: (x: number, y: number, z: number, yaw: number, label = 'Bench') => { const s = { x, y, z, yaw, label, by: null } as unknown as Seat; seats.push(s); return s; },
        addInteractable: (i: Interactable) => { its.push(i); return () => {}; },
        addMesh: <T extends THREE.Object3D>(m: T) => m,
    } as unknown as TownBuildContext;
    // the promenade the steps come down onto (build.ts lays it, 0.5 high)
    world.solid(-60, 0, -12, 60, 0.5, 20, null);
    buildCommunityCenter(c, { open() {}, play() {}, posters: [1, 2, 3].map((n) => ({ id: `g${n}`, name: `Game ${n}`, art: '', color: '#fff' })) });
    world.buildGrid();
    return { world, seats, its };
}
const { world, seats, its } = build();

/** the solids a body standing at (x, y, z) is inside of (feet below their top, head above their bottom) */
const inside = (b: { x: number; y: number; z: number }): Solid[] => world.solids.filter((s) =>
    b.x + RAD * 0.9 > s.x0 && b.x - RAD * 0.9 < s.x1 && b.z + RAD * 0.9 > s.z0 && b.z - RAD * 0.9 < s.z1 && b.y < s.y1 - 0.05 && b.y + HGT > s.y0 + 0.05);
/** put a body down the way a teleport does (at least 0.5, 0.2 over the spot) and let it settle */
function hop(x: number, y: number, z: number): Body {
    const b = new Body(world);
    b.set(x, Math.max(0.5, y + 0.2), z);
    for (let i = 0; i < 90; i++) b.step(1 / 60, 0, 0, false);
    return b;
}
const inHall = (x: number, z: number) => Math.abs(x - L.x) < L.half && z > L.back && z < L.front;

describe('the Community Center', () => {
    it('walks in from the promenade, up the steps, through the doors and down the aisle on the floor', () => {
        const b = new Body(world);
        b.set(L.x, 0.5, 8);
        let lowestInside = Infinity;
        for (let i = 0; i < 6 * 60; i++) {
            b.step(1 / 60, 0, -1, false);
            expect(inside(b)).toEqual([]);
            if (b.z < L.front) lowestInside = Math.min(lowestInside, b.y);
        }
        expect(lowestInside).toBeCloseTo(L.floor, 5);
        expect(b.z).toBeLessThan(L.back + 3);   // all the way to the idea board
    });

    it('lands a hop on the floor: the arrival spot and every prompt, and the spots the game list hops to beside them', () => {
        const spots = [COMMUNITY_ARRIVAL, ...its.flatMap((i) => [i, { ...i, z: i.z + 3 }, { ...i, z: i.z + 4 }])].filter((p) => inHall(p.x, p.z));
        expect(spots.length).toBeGreaterThan(10);
        for (const p of spots) {
            const b = hop(p.x, p.y, p.z);
            expect({ at: [p.x, p.z], y: b.y, inside: inside(b) }).toEqual({ at: [p.x, p.z], y: L.floor, inside: [] });
        }
        expect(COMMUNITY_ARRIVAL.y).toBe(L.floor);
    });

    it('puts every bench seat on top of its bench, facing the idea board', () => {
        const hall = seats.filter((s) => inHall(s.x, s.z));
        expect(hall).toHaveLength(6);
        for (const s of hall) {
            const under = world.solids.filter((o) => s.x > o.x0 && s.x < o.x1 && s.z > o.z0 && s.z < o.z1 && Math.abs(o.y1 + 0.5 - s.y) < 1e-6);
            expect(under).toHaveLength(1);
            expect(s.yaw).toBeCloseTo(Math.PI, 6);   // yaw π faces -z, the back wall
        }
    });

    it('keeps the rows of benches passable from side to side', () => {
        const b = new Body(world);
        b.set(L.x - 25, L.floor, L.z - 3.5);
        for (let i = 0; i < 4 * 60; i++) b.step(1 / 60, 1, 0, false);
        expect(b.x).toBeGreaterThan(L.x + 25);
        expect(b.y).toBeCloseTo(L.floor, 5);
    });

    it('does not let you step up onto a corner planter into its bush', () => {
        const b = new Body(world);
        b.set(L.x - L.half + 6, L.floor, L.back + 6);
        for (let i = 0; i < 3 * 60; i++) b.step(1 / 60, -0.7071, -0.7071, false);
        expect(b.y).toBeCloseTo(L.floor, 5);
    });
});
