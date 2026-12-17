// The shapes of World 2's islands turned into boxes to walk on. An island's pads are polygons (data.ts); the world
// only knows boxes, so each pad is cut into strips that lie wholly inside it, and strips that match are joined. A
// strip never reaches past the edge you see, so there is no invisible floor; the edge loses at most a sliver.

import { ZONES, frameOf, isleAt, zonePos, type Pad } from './data';

type Pt = readonly [number, number];
/** a box on an island, in its own frame: u along the way up, v across */
export interface Strip { u0: number; v0: number; u1: number; v1: number }

/** where the edges of a ring of points cross the line v = `v`, as u values */
function crossings(pts: readonly Pt[], v: number, out: number[]): void {
    for (let k = 0; k < pts.length; k++) {
        const [u0, v0] = pts[k]!, [u1, v1] = pts[(k + 1) % pts.length]!;
        if ((v0 <= v && v1 > v) || (v1 <= v && v0 > v)) out.push(u0 + (v - v0) / (v1 - v0) * (u1 - u0));
    }
}

/** the stretches of the line v = `v` that are inside the pad (and not in its hole) */
function spans(pad: Pad, v: number): [number, number][] {
    const xs: number[] = [];
    crossings(pad.pts, v, xs);
    if (pad.hole) crossings(pad.hole, v, xs);
    xs.sort((a, b) => a - b);
    const out: [number, number][] = [];
    for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1]! - xs[k]! > 1e-6) out.push([xs[k]!, xs[k + 1]!]);
    return out;
}

/** the parts of `a` that are also in `b` */
function meet(a: [number, number][], b: [number, number][]): [number, number][] {
    const out: [number, number][] = [];
    for (const [a0, a1] of a) for (const [b0, b1] of b) { const lo = Math.max(a0, b0), hi = Math.min(a1, b1); if (hi - lo > 1e-6) out.push([lo, hi]); }
    return out;
}

/** is (u, v) inside the pad? */
export function onPad(pad: Pad, u: number, v: number): boolean {
    return spans(pad, v).some(([a, b]) => u >= a && u <= b);
}

/** the pad as strips `band` deep (across the way; thinner for small pads), each wholly inside it, and strips that match joined */
export function padStrips(pad: Pad, band?: number): Strip[] {
    const all = [...pad.pts, ...(pad.hole ?? [])];
    let lo = Infinity, hi = -Infinity;
    for (const [, v] of pad.pts) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    // small pads in thinner strips, so their round edges aren't cut off
    band ??= hi - lo < 10 ? 0.5 : hi - lo < 20 ? 1 : 2;
    const out: Strip[] = [];
    let open: Strip[] = [];
    const e = 1e-4;
    for (let v0 = lo; v0 < hi - e; v0 += band) {
        const v1 = Math.min(hi, v0 + band);
        // the stretches inside at both edges of the band and at every corner within it: inside all of them is inside throughout
        let s = spans(pad, v0 + e);
        s = meet(s, spans(pad, v1 - e));
        for (const [, v] of all) if (v > v0 && v < v1) { s = meet(s, spans(pad, v - e)); s = meet(s, spans(pad, v + e)); }
        const next: Strip[] = [];
        for (const [u0, u1] of s) {
            if (u1 - u0 < 0.8) continue;
            const r = (n: number): number => Math.round(n * 1000) / 1000;
            const same = open.find((o) => Math.abs(o.u0 - r(u0)) < 1e-3 && Math.abs(o.u1 - r(u1)) < 1e-3);
            if (same) { same.v1 = r(v1); next.push(same); } else { const st = { u0: r(u0), v0: r(v0), u1: r(u1), v1: r(v1) }; out.push(st); next.push(st); }
        }
        open = next;
    }
    return out;
}

/** a strip of island i as a box in the world: x0, z0, x1, z1 */
export function stripBox(i: number, st: Strip): [number, number, number, number] {
    const a = isleAt(i, st.u0, st.v0), b = isleAt(i, st.u1, st.v1);
    return [Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z)];
}

/** a collider from island i's model (a box in the model's frame: x along the way up, y up from the lawn, z across) as
 *  a box in the world: x0, y0, z0, x1, y1, z1. The island only turns by quarter turns, so a box stays a box. */
export function colBox(i: number, b: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }): [number, number, number, number, number, number] {
    const a = isleAt(i, b.min.x, b.min.z), q = isleAt(i, b.max.x, b.max.z), y = ZONES[i]!.y;
    return [Math.min(a.x, q.x), y + b.min.y, Math.min(a.z, q.z), Math.max(a.x, q.x), y + b.max.y, Math.max(a.z, q.z)];
}

/** is this part of a model a collider? ("col" and a number, "col_3" or "col3"; never "coral" or "collar") */
export const isCollider = (part: string): boolean => /^col_?\d+$/.test(part);

/** an island's model id: its name, lower case, without "the" (Coral Lagoon: coral_lagoon; The Gum Core: gum_core) */
export const isleId = (i: number): string => ZONES[i]!.name.toLowerCase().replace(/^the /, '').replace(/[^a-z]+/g, '_');

/** the island's yaw: the model is made facing +x along the way up */
export function isleYaw(i: number): number {
    const f = frameOf(i);
    return Math.atan2(-f.uz, f.ux);
}

/** a pad's area, for the tests */
export function padArea(pad: Pad): number {
    const ring = (p: readonly Pt[]): number => Math.abs(p.reduce((a, [u, v], k) => { const [u2, v2] = p[(k + 1) % p.length]!; return a + u * v2 - u2 * v; }, 0)) / 2;
    return ring(pad.pts) - (pad.hole ? ring(pad.hole) : 0);
}

export { zonePos };
