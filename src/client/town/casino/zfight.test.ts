// No z-fighting in the Wobble Casino: no two boxes of different materials put a face on the same plane, facing the
// same way, over the same patch, where you could see it (the gold cornice once lay across the whole roof with its
// underside on the ceiling's, and the two flickered through each other in stripes).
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

import { World } from '../../engine/world';
import type { TownBuildContext } from '../build';
import type { TownScene } from '../town';
import { buildCasino } from './build';
import { CASINO } from './layout';

interface Box { lo: number[]; hi: number[]; mat: number; src: string }

/** every box the casino draws, with which material it's drawn in */
function drawnBoxes(): Box[] {
    const world = new World(), boxes: Box[] = [], ids = new Map<unknown, number>();
    const mat = () => { const m = Object.assign(new THREE.MeshStandardMaterial(), { userData: {} }); ids.set(m, ids.size); return m; };
    const rec = (kind: string, a: readonly unknown[]) => {
        const m = a[6];
        if (!m) return;
        const [x0, y0, z0, x1, y1, z1] = a as number[] as [number, number, number, number, number, number];
        boxes.push({
            lo: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], hi: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
            mat: ids.get(m) ?? -1, src: `${kind}(${[x0, y0, z0, x1, y1, z1].map((v) => +v.toFixed(2)).join(', ')})`,
        });
    };
    const solid = world.solid.bind(world), deco = world.deco.bind(world);
    world.solid = ((...a: Parameters<World['solid']>) => { rec('solid', a); return solid(...a); }) as World['solid'];
    world.deco = ((...a: Parameters<World['deco']>) => { rec('deco', a); deco(...a); }) as World['deco'];
    const c = {
        world, root: new THREE.Group(), lib: { own: <T>(x: T) => x }, M: new Proxy({}, { get: () => mat() }), tex: {}, rng: Math.random,
        cmat: () => mat(), addSign: () => new THREE.Mesh(), signTex: () => new THREE.Texture(),
        addSeat: () => ({}), addInteractable: () => () => {}, addMesh: <T extends THREE.Object3D>(m: T) => m,
    } as unknown as TownBuildContext;
    buildCasino(c, { engine: { quality: 'high' } } as unknown as TownScene);
    return boxes;
}

/** faces closer than this, facing the same way, fight in the depth buffer at the distances you see the casino from */
const EPS = 0.03;

function fights(boxes: Box[]): string[] {
    // a point is out of sight when it's inside some box
    const hidden = (p: number[]) => boxes.some((b) => p.every((v, i) => v > b.lo[i]! + 1e-4 && v < b.hi[i]! - 1e-4));
    const out: string[] = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const A = boxes[i]!, B = boxes[j]!;
        // the same material on the same plane draws the same pixels (its texture is laid out in world space)
        if (A.mat === B.mat) continue;
        for (let ax = 0; ax < 3; ax++) for (const side of [-1, 1]) {
            const pa = side < 0 ? A.lo[ax]! : A.hi[ax]!, pb = side < 0 ? B.lo[ax]! : B.hi[ax]!;
            if (Math.abs(pa - pb) > EPS) continue;
            // nobody sees the underside of something standing on the floor or the promenade
            if (ax === 1 && side < 0 && Math.max(pa, pb) <= CASINO.floor + 1e-6) continue;
            const [u, v] = [0, 1, 2].filter((k) => k !== ax) as [number, number];
            const u0 = Math.max(A.lo[u]!, B.lo[u]!), u1 = Math.min(A.hi[u]!, B.hi[u]!), v0 = Math.max(A.lo[v]!, B.lo[v]!), v1 = Math.min(A.hi[v]!, B.hi[v]!);
            if (u1 - u0 < 0.01 || v1 - v0 < 0.01) continue;
            // sample the shared patch just outside each face: it fights where both faces can be seen at once
            let seen = 0;
            for (const fu of [0.1, 0.5, 0.9]) for (const fv of [0.1, 0.5, 0.9]) {
                const at = (plane: number) => { const p = [0, 0, 0]; p[ax] = plane + side * 0.005; p[u] = u0 + (u1 - u0) * fu; p[v] = v0 + (v1 - v0) * fv; return p; };
                if (!hidden(at(pa)) && !hidden(at(pb))) seen++;
            }
            if (seen) out.push(`${'xyz'[ax]}${side > 0 ? '+' : '-'} face: ${A.src} vs ${B.src}`);
        }
    }
    return out;
}

describe('the Wobble Casino', () => {
    it('has no z-fighting between its boxes', () => {
        const boxes = drawnBoxes();
        expect(boxes.length).toBeGreaterThan(300);
        expect(fights(boxes)).toEqual([]);
    });

    it('would catch the old cornice across the ceiling', () => {
        const boxes = drawnBoxes(), H = CASINO.ceil;
        boxes.push({ lo: [CASINO.x0 - 0.7, H - 0.6, CASINO.z0 - 0.7], hi: [CASINO.x1 + 0.7, H + 0.2, CASINO.z1 + 0.7], mat: -2, src: 'old cornice' });
        expect(fights(boxes).some((f) => f.startsWith('y- face') && f.includes('old cornice'))).toBe(true);
    });
});
