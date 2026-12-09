// The Function Teacher's attack: a bolt that travels along a graph. Pure maths, shared by the rules (who the
// curve touches) and the view (how it is drawn), so what you see is exactly what hits.
//
// The graph lives in the unit's own frame: x runs out from the unit, y is sideways. A curve of `reach` studs
// is y = amp × g(x / reach) for x in 0..reach. The whole graph is then turned so it passes through the
// target: a function never misses the enemy it was aimed at, it just gets there by its own road.

import type { CurveFn, Shape } from './defs';

/** g(t) for t in 0..1: the shape of each function, scaled to about -1..1 (see `amp` for studs) */
export const CURVES: Record<CurveFn, { name: string; formula: string; g: (t: number) => number }> = {
    linear: { name: 'Linear', formula: 'y = mx', g: () => 0 },
    quadratic: { name: 'Quadratic', formula: 'y = x²', g: (t) => t * t },
    cubic: { name: 'Cubic', formula: 'y = x³ − x', g: (t) => 10.4 * t * (2 * t - 1) * (t - 1) },
    quartic: { name: 'Quartic', formula: 'y = x⁴ − x', g: (t) => 81.0 * t * (t - 1 / 3) * (t - 2 / 3) * (t - 1) },
    sine: { name: 'Sine', formula: 'y = sin x', g: (t) => Math.sin(t * Math.PI * 2) },
    xsine: { name: 'Growing sine', formula: 'y = x sin x', g: (t) => t * Math.sin(t * Math.PI * 3) * 1.4 },
    chirp: { name: 'Chirp', formula: 'y = sin x²', g: (t) => Math.sin(t * t * Math.PI * 5) },
};

/** how wiggly a function is, 0 (a line) to 6: more of it crosses the road, so more enemies */
export const CURVE_ORDER: readonly CurveFn[] = ['linear', 'quadratic', 'cubic', 'quartic', 'sine', 'xsine', 'chirp'];

export type CurveShape = Extract<Shape, { kind: 'curve' }>;
export const isCurve = (s: Shape): s is CurveShape => s.kind === 'curve';

export const CURVE_SAMPLES = 40;

/** the graph in its own frame as [x, y] points (x from 0 to `reach`) */
export function curveLocal(shape: CurveShape, reach: number, n = CURVE_SAMPLES): [number, number][] {
    const g = CURVES[shape.fn].g, out: [number, number][] = [];
    for (let i = 0; i <= n; i++) { const t = i / n; out.push([t * reach, shape.amp * g(t)]); }
    return out;
}

/**
 * The graph in the world, from the unit at (ux, uz) with `reach` studs of range, turned so it passes through
 * (tx, tz). Points are [x, z]; the first is the unit.
 */
export function curveWorld(shape: CurveShape, reach: number, ux: number, uz: number, tx: number, tz: number, n = CURVE_SAMPLES): [number, number][] {
    const loc = curveLocal(shape, reach, n);
    const dx = tx - ux, dz = tz - uz, dist = Math.hypot(dx, dz);
    // the sample where the graph is as far from the unit as the target is: turn that one onto the target
    let alpha = 0;
    for (let i = 1; i < loc.length; i++) {
        const r0 = Math.hypot(loc[i - 1]![0], loc[i - 1]![1]), r1 = Math.hypot(loc[i]![0], loc[i]![1]);
        if (r1 >= dist || i === loc.length - 1) {
            const k = r1 > r0 ? Math.min(1, Math.max(0, (dist - r0) / (r1 - r0))) : 1;
            const x = loc[i - 1]![0] + (loc[i]![0] - loc[i - 1]![0]) * k, y = loc[i - 1]![1] + (loc[i]![1] - loc[i - 1]![1]) * k;
            alpha = Math.atan2(y, x);
            break;
        }
    }
    // a world heading is atan2(x, z); the graph's forward axis F = (sin φ, cos φ), its sideways axis L = (cos φ, -sin φ)
    const phi = Math.atan2(dx, dz) - alpha, fx = Math.sin(phi), fz = Math.cos(phi), lx = Math.cos(phi), lz = -Math.sin(phi);
    return loc.map(([x, y]) => [ux + fx * x + lx * y, uz + fz * x + lz * y] as [number, number]);
}

/** distance from (px, pz) to the nearest bit of the polyline */
export function distToCurve(pts: readonly [number, number][], px: number, pz: number): number {
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1]!, [bx, bz] = pts[i]!;
        const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
        const k = l2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * vx + (pz - az) * vz) / l2)) : 0;
        best = Math.min(best, Math.hypot(px - (ax + vx * k), pz - (az + vz * k)));
    }
    return best;
}
