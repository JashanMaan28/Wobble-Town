// A path enemies walk along: a polyline from where they come in to the gate. An enemy's position is just
// how far along it is, which is also how "first" and "last" are measured and what the network sends.

import type { Pt } from './defs';

export class Path {
    /** distance from the start to each point */
    readonly at: number[] = [0];
    readonly length: number;

    constructor(readonly pts: readonly Pt[]) {
        let d = 0;
        for (let i = 1; i < pts.length; i++) {
            d += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
            this.at.push(d);
        }
        this.length = d;
    }

    /** where `dist` along the path is, written into `out` ([x, z]) */
    pos(dist: number, out: [number, number]): [number, number] {
        const p = this.pts, a = this.at;
        if (dist <= 0) { out[0] = p[0]![0]; out[1] = p[0]![1]; return out; }
        if (dist >= this.length) { const q = p[p.length - 1]!; out[0] = q[0]; out[1] = q[1]; return out; }
        let lo = 0, hi = a.length - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m]! <= dist) lo = m; else hi = m; }
        const f = (dist - a[lo]!) / (a[hi]! - a[lo]! || 1);
        out[0] = p[lo]![0] + (p[hi]![0] - p[lo]![0]) * f;
        out[1] = p[lo]![1] + (p[hi]![1] - p[lo]![1]) * f;
        return out;
    }

    /** the direction of travel at `dist`, as an angle (for drawing enemies facing the way they walk) */
    heading(dist: number): number {
        const a = this.at, p = this.pts;
        let i = 1;
        while (i < a.length - 1 && a[i]! < dist) i++;
        return Math.atan2(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]);
    }

    /** the shortest distance from (x, z) to the path */
    distTo(x: number, z: number): number {
        let best = Infinity;
        const p = this.pts;
        for (let i = 1; i < p.length; i++) best = Math.min(best, segDist(x, z, p[i - 1]!, p[i]!));
        return best;
    }
}

/** distance from a point to a segment */
export function segDist(x: number, z: number, a: Pt, b: Pt): number {
    const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
    let t = l2 > 0 ? ((x - a[0]) * dx + (z - a[1]) * dz) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t));
}
