import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Body } from '../../engine/body';
import { HGT, RAD, STEP, STEP_DT } from '../../engine/constants';
import { World, type Solid } from '../../engine/world';
import { inside, passable, pushOut, sweep, type Query } from './collide';
import { W2, W3, ZONES, isleAt, zonePos } from './data';
import { colBox, isCollider, isleId, isleYaw, onPad } from './isles';

const worldOf = (...boxes: [number, number, number, number, number, number][]): { w: World; q: Query; s: Solid[] } => {
    const w = new World();
    w.groundY = null;
    const s = boxes.map(([a, b, c, d, e, f]) => w.solid(a, b, c, d, e, f, null));
    w.buildGrid();
    return { w, q: (x0, z0, x1, z1, out) => w.query(x0, z0, x1, z1, out), s };
};
const mover = (x: number, y: number, z: number) => ({ x, y, z, vx: 0, vy: 0, vz: 0, grounded: true });

describe('sweeping a push through the world', () => {
    it('stops a fast push at a thin wall instead of jumping it', () => {
        const { q } = worldOf([5, 0, -10, 5.3, 10, 10]);
        const b = mover(0, 0, 0);
        sweep(b, q, 40, 0);
        expect(b.x).toBeLessThan(5 - RAD + 0.01);
        expect(b.x).toBeGreaterThan(5 - RAD - 0.05);
    });

    it('stops a push at a pole thinner than a sub-step', () => {
        const { q } = worldOf([3, 0, -0.1, 3.1, 10, 0.1]);
        const b = mover(0, 0, 0);
        sweep(b, q, 0.9 * 60, 0);
        expect(b.x).toBeLessThan(3 - RAD + 0.01);
    });

    it('slides along a wall: the blocked axis stops, the other goes on', () => {
        const { q } = worldOf([2, 0, -50, 3, 10, 50]);
        const b = mover(0, 0, 0);
        sweep(b, q, 5, 5);
        expect(b.x).toBeLessThan(2 - RAD + 0.01);
        expect(b.z).toBeCloseTo(5);
    });

    it('ignores the platform carrying it, and steps up onto a curb', () => {
        const { q, s } = worldOf([-2, -1, -2, 2, 0, 2], [3, 0, -2, 6, 0.8, 2]);
        const b = mover(0, 0, 0);
        sweep(b, q, 4, 0, s[0]!);
        expect(b.x).toBeCloseTo(4);
        expect(b.y).toBeCloseTo(0.8);
    });

    it('passes over things below the feet and under things above the head', () => {
        const { q } = worldOf([2, -3, -2, 4, -0.01, 2], [2, HGT + 0.1, -2, 4, HGT + 2, 2]);
        const b = mover(0, 0, 0);
        sweep(b, q, 6, 0);
        expect(b.x).toBeCloseTo(6);
    });
});

describe('pushing a body out of what it is inside', () => {
    it('leaves a body that is not inside anything where it is', () => {
        const { q } = worldOf([2, 0, -2, 4, 4, 2]);
        const b = mover(0.9, 0, 0);
        expect(pushOut(b, q)).toBeNull();
        expect(b.x).toBe(0.9);
    });

    it('pushes out through the nearest face', () => {
        const { q, s } = worldOf([0, 0, 0, 10, 10, 10]);
        const b = mover(1.5, 2, 5);
        pushOut(b, q);
        expect(inside(b.x, b.y, b.z, s[0]!)).toBe(false);
        expect(b.x).toBeCloseTo(-RAD, 1);
        expect(b.z).toBe(5);
    });

    it('gets out of a row of touching boxes (an island cut into strips) as one', () => {
        const strips: [number, number, number, number, number, number][] = [];
        for (let k = 0; k < 10; k++) strips.push([0, -6, k * 2, 20, 0, k * 2 + 2]);
        const { q } = worldOf(...strips);
        // deep in the side of a 6-deep island, 4 in from its edge
        const b = mover(4, -3, 10);
        pushOut(b, q);
        const { s } = worldOf(...strips);
        expect(s.some((x) => inside(b.x, b.y, b.z, x))).toBe(false);
        // out of the side it came in by (not along the strips, which are all joined)
        expect(b.x).toBeCloseTo(-RAD, 1);
    });

    it('lifts onto a ledge it is within a step of, and says what it stands on', () => {
        const { q, s } = worldOf([0, -5, -5, 10, 0, 5]);
        const b = mover(5, -0.8, 0);
        b.grounded = false; b.vy = -3;
        const on = pushOut(b, q);
        expect(on).toBe(s[0]);
        expect(b.y).toBeCloseTo(0, 2);
        expect(b.vy).toBe(0);
        expect(b.grounded).toBe(true);
    });

    it('never climbs more than a step: a jump that falls short of a ledge does not get up it', () => {
        const { q } = worldOf([0, -5, -5, 10, 0, 5]);
        const b = mover(1.2, -STEP - 1, 0);
        pushOut(b, q);
        expect(b.y).toBeLessThan(-STEP);
    });
});

describe('a pad lets you through only on the way up from below', () => {
    it('is solid to a walker, a stander and a faller, and open to a riser', () => {
        expect(passable(-1, 0, 0)).toBe(false);
        expect(passable(-1, -30, 0)).toBe(false);
        expect(passable(0, 0, 0)).toBe(false);
        expect(passable(-10, 40, 0)).toBe(true);
        expect(passable(0.5, 40, 0)).toBe(false);
    });
});

/** a few seconds of a body in a world, the way the match steps it: the Body's own step, then pushOut */
function play(w: World, b: Body, secs: number, wx: number, wz: number, spd: number, jump = false, each?: (t: number) => void): number {
    let maxX = -Infinity;
    const q: Query = (x0, z0, x1, z1, out) => w.query(x0, z0, x1, z1, out);
    for (let t = 0; t < secs; t += STEP_DT) {
        b.step(STEP_DT, wx, wz, jump, spd);
        pushOut(b, q);
        each?.(t);
        maxX = Math.max(maxX, b.x);
    }
    return maxX;
}

describe('a player against a wall', () => {
    const wall = (): World => {
        const w = new World();
        w.groundY = 0;
        w.solid(10, 0, -20, 11, 12, 20, null);
        w.buildGrid();
        return w;
    };

    it('walking or running at it never gets through', () => {
        for (const spd of [16, 24, 60]) {
            const w = wall(), b = new Body(w);
            b.set(0, 0, 0);
            expect(play(w, b, 3, 1, 0, spd)).toBeLessThan(10 - RAD + 0.01);
        }
    });

    it('jumping into its side never gets through', () => {
        const w = wall(), b = new Body(w);
        b.set(7, 0, 0);
        expect(play(w, b, 3, 1, 0, 24, true)).toBeLessThan(10 - RAD + 0.01);
    });

    it('once inside it (a model that loaded round you), you come out and cannot walk through', () => {
        const w = wall(), b = new Body(w);
        b.set(10.3, 0, 0);
        play(w, b, 0.1, 0, 0, 16);
        expect(b.x < 10 - RAD + 0.01 || b.x > 11 + RAD - 0.01).toBe(true);
        const side = Math.sign(b.x - 10.5);
        play(w, b, 3, -side, 0, 16);
        expect(Math.sign(b.x - 10.5)).toBe(side);
    });

    it('a gust pushing into it, step after step, never gets through', () => {
        const w = wall(), b = new Body(w);
        b.set(8, 4, 0);
        const q: Query = (x0, z0, x1, z1, out) => w.query(x0, z0, x1, z1, out);
        play(w, b, 3, 0, 0, 16, false, () => { sweep(b, q, 9 * 3 * STEP_DT, 0); });
        expect(b.x).toBeLessThan(10 - RAD + 0.01);
    });
});

describe('a sunken pool in an island (Coral Lagoon, Lunar Crater)', () => {
    /** the lawn round a pit 10 across, 3 deep, as pads that are solid only from above (the way the match flips them) */
    const pool = () => {
        const w = new World();
        w.groundY = null;
        const lawn = [w.solid(-30, -6, -30, -5, 0, 30, null), w.solid(5, -6, -30, 30, 0, 30, null), w.solid(-5, -6, -30, 5, 0, -5, null), w.solid(-5, -6, 5, 5, 0, 30, null)];
        const floor = w.solid(-5, -5, -5, 5, -3, 5, null);
        w.buildGrid();
        const pads = [...lawn.map((s) => ({ s, y: 0, th: 6 })), { s: floor, y: -3, th: 2 }];
        const flip = (b: Body): void => { for (const p of pads) { p.s.y1 = passable(b.y, b.vy, p.y) ? -1e6 : p.y; p.s.y0 = p.s.y1 - p.th; } };
        return { w, flip };
    };
    const run = (secs: number, wx: number, jump: boolean) => {
        const { w, flip } = pool(), b = new Body(w), q: Query = (x0, z0, x1, z1, out) => w.query(x0, z0, x1, z1, out);
        b.set(0, -3, 0);
        let lowest = Infinity;
        // walk at the side, jump once there, and stop walking once well up on the lawn
        for (let t = 0; t < secs; t += STEP_DT) { flip(b); b.step(STEP_DT, b.x > 8 ? 0 : wx, 0, jump && t > 0.5 && t < 0.6); pushOut(b, q); lowest = Math.min(lowest, b.y); }
        return { b, lowest };
    };

    it('walking at its side does not go through it and under the island', () => {
        const { b, lowest } = run(3, 1, false);
        expect(lowest).toBeGreaterThan(-3.01);
        expect(b.x).toBeLessThan(5 - RAD + 0.01);
    });

    it('a jump at its side gets you out, onto the lawn', () => {
        const { b } = run(3, 1, true);
        expect(b.y).toBeCloseTo(0);
        expect(b.x).toBeGreaterThan(5);
        expect(b.grounded).toBe(true);
    });
});

describe('World 2 colliders line up with the islands as drawn', () => {
    it('a box in a model\'s frame lands where three.js draws that part of the model', () => {
        for (let i = W2; i < ZONES.length; i++) {
            // the model is placed at the island's middle, turned by its yaw (as the match does)
            const c = zonePos(i), o = new THREE.Object3D();
            o.position.set(c.x, c.y, c.z); o.rotation.y = isleYaw(i); o.updateMatrixWorld(true);
            const box = new THREE.Box3(new THREE.Vector3(3, 0.5, -7), new THREE.Vector3(6, 4, -2));
            const drawn = box.clone().applyMatrix4(o.matrixWorld);
            const [x0, y0, z0, x1, y1, z1] = colBox(i, box);
            expect([x0, y0, z0, x1, y1, z1].map((v) => Math.round(v * 1000) / 1000))
                .toEqual([drawn.min.x, drawn.min.y, drawn.min.z, drawn.max.x, drawn.max.y, drawn.max.z].map((v) => Math.round(v * 1000) / 1000));
            // and a pad point (u, v) is the model's (u, 0, v)
            const p = new THREE.Vector3(5, 0, 9).applyMatrix4(o.matrixWorld), q = isleAt(i, 5, 9);
            expect(p.x).toBeCloseTo(q.x); expect(p.z).toBeCloseTo(q.z);
        }
    });

    it('names colliders "col" and a number, and nothing else', () => {
        for (const n of ['col_1', 'col12', 'col_30']) expect(isCollider(n)).toBe(true);
        for (const n of ['collar', 'coral', 'columns', 'cliff', 'col_a']) expect(isCollider(n)).toBe(false);
    });
});

/** World 2's islands as served (World 3's from isles3.glb): each collider's box, in its island's frame */
async function glbCols(file = 'isles'): Promise<Map<string, { min: number[]; max: number[] }[]>> {
    // node's fs, without node's types in this project's client build
    const fs = await import(/* @vite-ignore */ 'node:' + 'fs') as { readFileSync(p: URL): Uint8Array };
    const raw = fs.readFileSync(new URL(`../../../../public/gum/${file}.glb`, import.meta.url));
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    let o = 12, json: { nodes: { name?: string; mesh?: number; translation?: number[]; scale?: number[]; rotation?: number[] }[]; meshes: { primitives: { attributes: { POSITION: number } }[] }[]; accessors: { min: number[]; max: number[] }[] } | null = null;
    while (o < raw.length) {
        const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true);
        if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(raw.subarray(o + 8, o + 8 + len)));
        o += 8 + len;
    }
    const out = new Map<string, { min: number[]; max: number[] }[]>();
    for (const n of json!.nodes) {
        const name = n.name ?? '', cut = name.indexOf('__');
        if (n.mesh === undefined || cut <= 0 || !isCollider(name.slice(cut + 2))) continue;
        // colliders are boxes moved and stretched, never turned
        expect(n.rotation ?? [0, 0, 0, 1]).toEqual([0, 0, 0, 1]);
        const t = n.translation ?? [0, 0, 0], s = n.scale ?? [1, 1, 1], a = json!.accessors[json!.meshes[n.mesh]!.primitives[0]!.attributes.POSITION]!;
        const ends = [0, 1, 2].map((k) => [a.min[k]! * s[k]! + t[k]!, a.max[k]! * s[k]! + t[k]!].sort((p, q) => p - q));
        const id = name.slice(0, cut);
        if (!out.has(id)) out.set(id, []);
        out.get(id)!.push({ min: ends.map((e) => e[0]!), max: ends.map((e) => e[1]!) });
    }
    return out;
}

describe('the World 2 and 3 island models', () => {
    it('every island has colliders, on the island and in its frame', async () => {
        const two = await glbCols(), three = await glbCols('isles3');
        for (let i = W2; i < ZONES.length; i++) {
            const cols = i >= W3 ? three : two;
            const list = cols.get(isleId(i)) ?? [];
            expect(list.length, ZONES[i]!.name).toBeGreaterThan(4);
            for (const c of list) {
                // each stands on the island (over one of its pads, its foot no lower than that pad's underside)
                const u = (c.min[0]! + c.max[0]!) / 2, v = (c.min[2]! + c.max[2]!) / 2;
                const pads = ZONES[i]!.pads.filter((p) => onPad(p, u, v) || onPad(p, Math.max(-40, Math.min(40, u * 0.9)), Math.max(-40, Math.min(40, v * 0.9))));
                expect(pads.length, `${ZONES[i]!.name} collider at ${u.toFixed(1)}, ${v.toFixed(1)}`).toBeGreaterThan(0);
                expect(c.min[1]!).toBeGreaterThanOrEqual(Math.min(...pads.map((p) => p.y - p.depth)) - 0.01);
            }
        }
    });

    it('puts Thunder Mesa\'s lightning rod on the top terrace, where the pads say it is', async () => {
        const rod = (await glbCols()).get('thunder_mesa')!.find((c) => c.min[1]! > 5.9 && c.min[1]! < 6.1)!;
        // pad 2 is u 9..14, v 11..16, its top 6 up: the rod stands on it at (13.2, 15.2)
        expect((rod.min[0]! + rod.max[0]!) / 2).toBeCloseTo(13.2, 1);
        expect((rod.min[2]! + rod.max[2]!) / 2).toBeCloseTo(15.2, 1);
        expect(onPad(ZONES[W2 + 1]!.pads[2]!, 13.2, 15.2)).toBe(true);
    });
});
