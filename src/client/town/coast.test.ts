import { describe, expect, it } from 'vitest';
import { RAD } from '../engine/constants';
import { COAST_N, EDGE, bandReach, edgeWall, insideCoast, islandCoast, islandGround, nearestOnCoast, shoreSpot } from './coast';
import { PLAZA, SPAWN_AT, SPOTS } from './layout';

const coast = islandCoast();
const wall = edgeWall(coast);
const inWall = (x: number, z: number) => wall.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);

/** points all the way round the coast, between the coast's own points too */
function* round(per = 8): Generator<{ x: number; z: number; nx: number; nz: number }> {
    for (let i = 0; i < coast.length; i++) {
        const a = coast[i]!, b = coast[(i + 1) % coast.length]!;
        for (let s = 0; s < per; s++) {
            const t = s / per;
            let nx = a.nx + (b.nx - a.nx) * t, nz = a.nz + (b.nz - a.nz) * t;
            const l = Math.hypot(nx, nz); nx /= l; nz /= l;
            yield { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, nx, nz };
        }
    }
}

describe('the coast', () => {
    it('is a closed loop of evenly spaced points with normals pointing out to sea', () => {
        expect(coast).toHaveLength(COAST_N);
        const gaps = coast.map((p, i) => { const q = coast[(i + 1) % coast.length]!; return Math.hypot(q.x - p.x, q.z - p.z); });
        expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.05);
        for (const p of coast) {
            expect(Math.hypot(p.nx, p.nz)).toBeCloseTo(1, 6);
            expect(insideCoast(coast, p.x - p.nx * 2, p.z - p.nz * 2)).toBe(true);
            expect(insideCoast(coast, p.x + p.nx * 2, p.z + p.nz * 2)).toBe(false);
        }
    });

    it('has the plaza, the spawn and every minigame spot on the island', () => {
        for (const p of [PLAZA, SPAWN_AT, ...Object.values(SPOTS)]) expect(insideCoast(coast, p.x, p.z)).toBe(true);
    });
});

describe('the edge wall', () => {
    it('leaves no gap anywhere round the island: the whole band from its inner to its outer face is covered', () => {
        let open = 0;
        for (const p of round()) {
            for (let o = EDGE.o0 + 0.05; o < EDGE.o1 - 0.05; o += 0.1) if (!inWall(p.x + p.nx * o, p.z + p.nz * o)) open++;
        }
        expect(open).toBe(0);
    });

    it('is thicker than anyone moves in one step, and stands from under the sea to over your head', () => {
        expect(EDGE.o1 - EDGE.o0).toBeGreaterThan(4);
        expect(EDGE.y0).toBeLessThan(-6 - 6);
        expect(EDGE.y1).toBeGreaterThanOrEqual(30);
    });

    it('hugs the coast: you can walk right to the edge, but your middle never leaves the grass', () => {
        // nothing of the wall reaches more than half a stretch inside the coast...
        for (const b of wall) for (const [x, z] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]] as const) {
            if (insideCoast(coast, x, z)) expect(nearestOnCoast(coast, x, z).d).toBeLessThan(EDGE.step / 2 + 0.05);
        }
        // ...so a body can stand within a couple of studs of the edge everywhere
        for (const p of round(2)) expect(inWall(p.x - p.nx * (EDGE.step / 2 + 0.1), p.z - p.nz * (EDGE.step / 2 + 0.1))).toBe(false);
        // and the inner face is less than a body's radius out, so a body stopped by it is centred on land
        expect(EDGE.o0).toBeLessThan(RAD);
    });
});

describe('the shallows', () => {
    const max = 42, reach = bandReach(coast, max);

    it('reach out the full way along straight and outward-bending coast', () => {
        expect(reach.filter((r) => r > max - 0.01).length).toBeGreaterThan(coast.length / 2);
    });

    it('never fold back over themselves where the coast bends in', () => {
        const n = coast.length;
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n, a = coast[i]!, b = coast[j]!;
            const ax = a.x + a.nx * reach[i]!, az = a.z + a.nz * reach[i]!, bx = b.x + b.nx * reach[j]!, bz = b.z + b.nz * reach[j]!;
            // the outer edge runs the same way as the coast (a fold runs it backwards)...
            expect((bx - ax) * (b.x - a.x) + (bz - az) * (b.z - a.z)).toBeGreaterThan(0);
            // ...and comes no nearer the coast anywhere than its reach there
            expect(nearestOnCoast(coast, ax, az).d).toBeGreaterThan(reach[i]! * 0.9);
        }
    });
});

describe('the ground', () => {
    it('is under you on the island and right up to the wall', () => {
        expect(islandGround(PLAZA.x, PLAZA.z)).toBe(0);
        for (const p of round(1)) {
            expect(islandGround(p.x - p.nx * 0.5, p.z - p.nz * 0.5)).toBe(0);
            // a body pressed against the wall's inner face: its middle is at most o0 - RAD out
            const o = Math.max(0, EDGE.o0 - RAD) + 0.01;
            expect(islandGround(p.x + p.nx * o, p.z + p.nz * o)).toBe(0);
        }
    });

    it('is not there over the sea, near or far', () => {
        for (const p of round(1)) expect(islandGround(p.x + p.nx * 4, p.z + p.nz * 4)).toBeNull();
        expect(islandGround(PLAZA.x + 2000, PLAZA.z)).toBeNull();
        expect(islandGround(-400, 150)).toBeNull();
    });

    it('puts someone in the sea back on the grass near where they went in, facing inland', () => {
        for (const p of [coast[0]!, coast[120]!, coast[333]!]) {
            const s = shoreSpot(p.x + p.nx * 15, p.z + p.nz * 15);
            expect(islandGround(s.x, s.z)).toBe(0);
            expect(nearestOnCoast(coast, s.x, s.z).d).toBeGreaterThan(5);
            expect(Math.hypot(s.x - p.x, s.z - p.z)).toBeLessThan(12);
            expect(Math.sin(s.yaw) * p.nx + Math.cos(s.yaw) * p.nz).toBeLessThan(-0.9);
        }
    });
});
