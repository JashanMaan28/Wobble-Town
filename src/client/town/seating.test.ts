// Benches against the model they draw (public/town/street.glb) and the avatar that sits on them: you face away
// from the backrest, sit on the slats with your back against it, the boxes hold the whole bench at any angle,
// getting up lands you clear of it, and the lamp post's boxes hold its base and post.

import { describe, expect, it } from 'vitest';
import { BENCH, LAMP, benchLayout, lampBoxes, type PropBox } from './kit';
import { RAD } from '../engine/constants';

type V = [number, number, number];
interface Gltf { nodes: { name: string; mesh?: number; rotation?: number[] }[]; meshes: { primitives: { attributes: { POSITION: number } }[] }[]; accessors: { bufferView: number; byteOffset?: number; count: number }[]; bufferViews: { byteOffset?: number; byteStride?: number }[] }

// (node's fs, out of sight of the browser build's types, as the other GLB tests do)
const fs = await import(/* @vite-ignore */ 'node:' + 'fs') as { readFileSync(p: URL): Uint8Array };
const street = fs.readFileSync(new URL('../../../public/town/street.glb', import.meta.url));

/** every vertex of the named nodes in a GLB (positions only) */
function glbVerts(b: Uint8Array, names: string[]): V[] {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const len = dv.getUint32(12, true), j = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + len))) as Gltf;
    const bin = 20 + len + 8, out: V[] = [];
    for (const name of names) {
        const n = j.nodes.find((n) => n.name === name);
        expect(n?.mesh, name).toBeTypeOf('number');
        expect(n!.rotation ?? null, `${name} is not turned in the file`).toBeNull();
        for (const p of j.meshes[n!.mesh!]!.primitives) {
            const a = j.accessors[p.attributes.POSITION]!, bv = j.bufferViews[a.bufferView]!;
            const off = bin + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0), st = bv.byteStride ?? 12;
            for (let i = 0; i < a.count; i++) out.push([dv.getFloat32(off + i * st, true), dv.getFloat32(off + i * st + 4, true), dv.getFloat32(off + i * st + 8, true)]);
        }
    }
    return out;
}

const bench = glbVerts(street, ['bench_wood', 'bench_iron']);
const wood = glbVerts(street, ['bench_wood']);
const lampIron = glbVerts(street, ['lamp_iron']);

/** a model vertex placed the way Kit draws it (Object3D rotation.y = yaw + the model's turn) at (x, y, z) */
function placed([vx, vy, vz]: V, x: number, y: number, z: number, yaw: number): V {
    const r = yaw + BENCH.modelTurn, c = Math.cos(r), s = Math.sin(r);
    return [x + vx * c + vz * s, y + vy, z - vx * s + vz * c];
}
/** a world point in the bench's own frame (lx along it, lz toward where the sitter faces) */
function local([wx, wy, wz]: V, x: number, z: number, yaw: number): V {
    const dx = wx - x, dz = wz - z, c = Math.cos(yaw), s = Math.sin(yaw);
    return [dx * c - dz * s, wy, dx * s + dz * c];
}
const inBox = ([x, y, z]: V, b: PropBox, e: number) => x >= b.x0 - e && x <= b.x1 + e && y >= b.y0 - e && y <= b.y1 + e && z >= b.z0 - e && z <= b.z1 + e;

const YAWS = [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.atan2(-1, -1), 0.6, -2.3];
const QUARTERS = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

describe('benches', () => {
    it('yaw 0 faces +z with the backrest toward -z, in the model and in the layout', () => {
        const back = wood.filter((v) => v[1] > BENCH.seatTop + 0.3);
        expect(back.length).toBeGreaterThan(20);
        for (const v of back) expect(placed(v, 0, 0, 0, 0)[2]).toBeLessThan(-0.9);
        const b = benchLayout(10, 20, 0, 0.5);
        expect(b.seat).toEqual({ x: 10, y: 0.5 + BENCH.seatTop + BENCH.thigh, z: 20 - BENCH.sitBack, yaw: 0 });
        expect(b.boxes).toEqual([
            { x0: 6.9, y0: 0.5, z0: 20 - BENCH.backFront, x1: 13.1, y1: 0.5 + BENCH.seatTop, z1: 20 + BENCH.front },
            { x0: 6.9, y0: 0.5, z0: 20 - BENCH.back, x1: 13.1, y1: 0.5 + BENCH.backTop, z1: 20 - BENCH.backFront, cam: false },
        ]);
    });

    it('at every angle the way you face points away from the backrest', () => {
        for (const yaw of YAWS) {
            const { seat } = benchLayout(0, 0, yaw);
            const fx = Math.sin(yaw), fz = Math.cos(yaw);   // the avatar faces (sin yaw, cos yaw), as Character.faceMove
            for (const v of wood.filter((v) => v[1] > BENCH.seatTop + 0.3)) {
                const [wx, , wz] = placed(v, 0, 0, 0, yaw);
                expect((wx - seat.x) * fx + (wz - seat.z) * fz, `yaw ${yaw}`).toBeLessThan(-0.4);
            }
        }
    });

    it('you sit on the slats, not in them, with your back against the backrest', () => {
        const slats = wood.filter((v) => v[1] < BENCH.seatTop + 0.1);
        const slatTop = Math.max(...slats.map((v) => v[1]));
        const { seat } = benchLayout(0, 0, 0);
        // the sit pose: hips at the seat point, thighs straight out half a leg thick either side, the torso from the
        // hips up 2 and 1 deep (0.5 behind the hips), 2 wide (engine/avatar build.ts and the 'sit' pose in animate.ts)
        const thighBottom = seat.y - 0.5, torsoBack = seat.z - 0.5;
        expect(thighBottom).toBeGreaterThanOrEqual(slatTop - 0.01);
        expect(thighBottom).toBeLessThan(slatTop + 0.05);
        // (the slats run the bench's whole length, so their ends give their profile)
        const behind = wood.filter((v) => v[1] > seat.y && v[1] < seat.y + 2).map((v) => placed(v, 0, 0, 0, 0)[2]);
        expect(behind.length).toBeGreaterThan(0);
        const front = Math.max(...behind);
        expect(torsoBack).toBeGreaterThan(front);          // not through it
        expect(torsoBack - front).toBeLessThan(0.15);      // but leaning on it, not floating in front of it
        // and the thighs stay on the seat: the hips are over the slats
        expect(seat.z).toBeGreaterThan(Math.min(...slats.map((v) => placed(v, 0, 0, 0, 0)[2])));
    });

    it('the boxes hold every part of the bench, at any angle', () => {
        for (const yaw of YAWS) {
            const x = 30, y = 0.5, z = -12, { boxes } = benchLayout(x, z, yaw, y);
            for (const v of bench) {
                const p = placed(v, x, y, z, yaw);
                expect(boxes.some((b) => inBox(p, b, 0.05)), `yaw ${yaw}: (${v.map((n) => n.toFixed(2))}) sticks out`).toBe(true);
            }
        }
    });

    it('slanted benches get boxes that hug them, not the square round them', () => {
        for (const yaw of [0.6, Math.atan2(-1, -1), -2.3]) {
            const x = 5, z = 7, { boxes } = benchLayout(x, z, yaw);
            const area = boxes.reduce((a, b) => a + (b.x1 - b.x0) * (b.z1 - b.z0), 0);
            const real = 2 * BENCH.halfLen * (BENCH.front + BENCH.back);
            expect(area).toBeLessThan(real * 2.25);
            for (const b of boxes) {
                // no corner of any box reaches more than half a stud past the bench
                for (const [cx, cz] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]] as const) {
                    const [lx, , lz] = local([cx, 0, cz], x, z, yaw);
                    expect(Math.abs(lx)).toBeLessThanOrEqual(BENCH.halfLen + 0.5);
                    expect(lz).toBeGreaterThanOrEqual(-BENCH.back - 0.5);
                    expect(lz).toBeLessThanOrEqual(BENCH.front + 0.5);
                }
            }
        }
    });

    it('getting up puts you clear of the bench, in front of it', () => {
        for (const yaw of QUARTERS) {
            const x = -40, y = 0.5, z = 9, { seat, boxes } = benchLayout(x, z, yaw, y);
            // Character.standUp: 2.6 forward from the seat point
            const px = seat.x + Math.sin(yaw) * 2.6, pz = seat.z + Math.cos(yaw) * 2.6;
            for (const b of boxes) expect(px + RAD <= b.x0 || px - RAD >= b.x1 || pz + RAD <= b.z0 || pz - RAD >= b.z1, `yaw ${yaw}`).toBe(true);
            const [, , lz] = local([px, 0, pz], x, z, yaw);
            expect(lz).toBeGreaterThan(BENCH.front);
        }
    });

    it('the sit prompt still finds the seat from in front of the bench', () => {
        const { seat } = benchLayout(0, 0, Math.PI, 0.5);
        // town.ts offers Sit within 5 of the seat point; standing at the bench's front edge you're well inside that
        const stand: V = [0, 0.5, -(BENCH.front + RAD)];
        expect(Math.hypot(stand[0] - seat.x, stand[1] - seat.y, stand[2] - seat.z)).toBeLessThan(4);
    });
});

describe('lamp posts', () => {
    it('the boxes hold the flared base and the post up to the lantern', () => {
        const [base, post] = lampBoxes(0, 0, 0);
        for (const v of lampIron) {
            if (v[1] <= LAMP.baseTop) expect(Math.max(Math.abs(v[0]), Math.abs(v[2]))).toBeLessThanOrEqual(LAMP.base + 0.1);
            // (above 8.85 the lantern's collar flares out, far over your head)
            else if (v[1] < 8.85) expect(inBox(v, post!, 0.001), `(${v.map((n) => n.toFixed(2))})`).toBe(true);
        }
        expect(base!.y1 - base!.y0).toBeGreaterThan(1.2);   // taller than a step (STEP), so you don't walk up onto it
        expect(post!.y0).toBe(base!.y1);
    });
});
