// The island's coast as numbers: the smoothed coast line the builder draws the grass, cliffs and shallows from,
// which side of it a point is on, the invisible wall that keeps you on the island, how far the shallows can reach
// without folding over themselves, and where the ground is (the island has ground, the sea has none). No meshes.

import * as THREE from 'three';
import { COAST, ISLAND_BOX } from './layout';

/** a point on the coast with the outward normal there */
export interface CoastPoint { x: number; z: number; nx: number; nz: number }

/** an axis-aligned box on the ground plan (x0 < x1, z0 < z1) */
export interface PlanBox { x0: number; z0: number; x1: number; z1: number }

/** how many points the island's coast is drawn and tested with */
export const COAST_N = 480;

/** the invisible wall round the island: from EDGE.o0 to EDGE.o1 outside the coast, EDGE.y0 (under the sea) to EDGE.y1 */
export const EDGE = {
    /** its inner face: less than a body's radius out, so your middle never leaves the grass on foot */
    o0: 0.8,
    /** its outer face: thick enough that nothing walks or drives through it in one step */
    o1: 6,
    /** under the sea, so nobody in the water slips under the cliff into the island */
    y0: -18,
    /** a hop off the highest roof by the coast doesn't clear it; fliers (admin fly, the plane) go over */
    y1: 30,
    /** the longest stretch of coast one box covers (its inner corner pokes in at most half this past o0) */
    step: 2,
} as const;

/** the coast as a closed, evenly spaced line of n points (with the outward normal at each) */
export function coastLine(n: number): CoastPoint[] {
    const curve = new THREE.CatmullRomCurve3(COAST.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
    const P = curve.getSpacedPoints(n).slice(0, n);
    return P.map((p, i) => {
        const a = P[(i + n - 1) % n]!, b = P[(i + 1) % n]!;
        let nx = b.z - a.z, nz = -(b.x - a.x);
        const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
        if (nx * (p.x - ISLAND_BOX.cx) + nz * (p.z - ISLAND_BOX.cz) < 0) { nx = -nx; nz = -nz; }
        return { x: p.x, z: p.z, nx, nz };
    });
}

/** inside a closed polygon (even-odd) */
export function insideCoast(poly: readonly { x: number; z: number }[], x: number, z: number): boolean {
    let r = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i]!, b = poly[j]!;
        if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) r = !r;
    }
    return r;
}

/** the nearest point on a closed polyline to (x, z): its distance, and the segment it's on (i to i + 1) */
export function nearestOnCoast(poly: readonly { x: number; z: number }[], x: number, z: number): { d: number; i: number; t: number } {
    let best = Infinity, bi = 0, bt = 0;
    for (let i = 0, n = poly.length; i < n; i++) {
        const a = poly[i]!, b = poly[(i + 1) % n]!, dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
        const ex = a.x + dx * t - x, ez = a.z + dz * t - z, d2 = ex * ex + ez * ez;
        if (d2 < best) { best = d2; bi = i; bt = t; }
    }
    return { d: Math.sqrt(best), i: bi, t: bt };
}

/**
 * The invisible wall: boxes along the coast, each the bounding box of the band from o0 to o1 outside one short
 * stretch of it (at most `step` long). Each stretch's band starts where the last one's ends, so the boxes always
 * overlap at the joins: there's no gap anywhere round the island, however the coast turns.
 */
export function edgeWall(poly: readonly CoastPoint[], o0: number = EDGE.o0, o1: number = EDGE.o1, step: number = EDGE.step): PlanBox[] {
    const out: PlanBox[] = [], n = poly.length;
    for (let i = 0; i < n; i++) {
        const a = poly[i]!, b = poly[(i + 1) % n]!;
        const k = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
        // the normal turns smoothly from a's to b's along the stretch
        const at = (t: number, o: number) => {
            let nx = a.nx + (b.nx - a.nx) * t, nz = a.nz + (b.nz - a.nz) * t;
            const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
            return [a.x + (b.x - a.x) * t + nx * o, a.z + (b.z - a.z) * t + nz * o] as const;
        };
        for (let s = 0; s < k; s++) {
            const c = [at(s / k, o0), at(s / k, o1), at((s + 1) / k, o0), at((s + 1) / k, o1)];
            out.push({ x0: Math.min(...c.map((p) => p[0])), z0: Math.min(...c.map((p) => p[1])), x1: Math.max(...c.map((p) => p[0])), z1: Math.max(...c.map((p) => p[1])) });
        }
    }
    return out;
}

/**
 * How far out a band round the coast (the shallows, the foam) can reach at each coast point, up to `max`: less
 * where the coast bends in, so its outer edge never comes back nearer the coast than it should and the band never
 * folds over itself (a fold draws as jagged, doubled stripes on the water).
 */
export function bandReach(poly: readonly CoastPoint[], max: number): number[] {
    const n = poly.length;
    const reach = poly.map((p) => {
        let o = max;
        while (o > 0.5 && nearestOnCoast(poly, p.x + p.nx * o, p.z + p.nz * o).d < o * 0.94) o *= 0.92;
        return o;
    });
    // ease the cuts in and out, so the edge stays a smooth curve
    for (let pass = 0; pass < 6; pass++) {
        const prev = reach.slice();
        for (let i = 0; i < n; i++) reach[i] = Math.min(prev[i]!, (prev[(i + n - 1) % n]! + prev[(i + 1) % n]!) / 2 + 0.6);
    }
    return reach;
}

let island: CoastPoint[] | null = null;
/** the island's coast (COAST_N points), made once */
export function islandCoast(): readonly CoastPoint[] { return island ??= coastLine(COAST_N); }

/** how far outside the coast still counts as ground: the grass rim under the wall's inner face */
const RIM = 1;

/**
 * The ground under (x, z): 0 on the island (and its rim), null over the sea, where you fall in.
 * World.groundY is one height everywhere; set it from this before each step on foot.
 */
export function islandGround(x: number, z: number): number | null {
    const c = islandCoast();
    if (x < ISLAND_BOX.x0 - RIM - 20 || x > ISLAND_BOX.x1 + RIM + 20 || z < ISLAND_BOX.z0 - RIM - 20 || z > ISLAND_BOX.z1 + RIM + 20) return null;
    if (insideCoast(c, x, z)) return 0;
    return nearestOnCoast(c, x, z).d <= RIM ? 0 : null;
}

/** where to put someone back on land from (x, z) in the sea: `back` inland from the nearest bit of coast, facing inland */
export function shoreSpot(x: number, z: number, back = 8): { x: number; z: number; yaw: number } {
    const c = islandCoast(), { i, t } = nearestOnCoast(c, x, z), a = c[i]!, b = c[(i + 1) % c.length]!;
    let nx = a.nx + (b.nx - a.nx) * t, nz = a.nz + (b.nz - a.nz) * t;
    const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const px = a.x + (b.x - a.x) * t, pz = a.z + (b.z - a.z) * t;
    return { x: px - nx * back, z: pz - nz * back, yaw: Math.atan2(-nx, -nz) };
}
