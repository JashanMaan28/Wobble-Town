// Moving an upright box against the block grid, and rays through it (what you look at, what a bot can see).
// The old game's numbers and its step-up onto low things (a bed) and sneaking that won't walk off an edge.

import { BLOCKS, GRAV, JUMP, PH, PW, SNEAK_V, SPRINT, WALK } from './constants';
import { idx, type Grid } from './grid';

export interface Vec { x: number; y: number; z: number }
export interface Mover {
    pos: Vec; vel: Vec; grounded: boolean;
    kbT: number; slowT: number; drawT: number; eatT: number;
    /** the highest point since leaving the ground (fall damage) */
    fallTop: number;
}

export function boxFree(g: Grid, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    for (let j = Math.floor(y0); j <= Math.floor(y1 - 1e-6); j++) for (let k = Math.floor(z0); k <= Math.floor(z1 - 1e-6); k++) for (let i = Math.floor(x0); i <= Math.floor(x1 - 1e-6); i++) {
        const h = g.solidH(i, j, k); if (h && y0 < j + h - 1e-6 && y1 > j + 1e-6) return false;
    }
    return true;
}

/** is something under your feet? */
export function supported(g: Grid, p: Vec): boolean {
    const j = Math.floor(p.y - 0.05);
    for (let k = Math.floor(p.z - PW + 1e-4); k <= Math.floor(p.z + PW - 1e-4); k++) for (let i = Math.floor(p.x - PW + 1e-4); i <= Math.floor(p.x + PW - 1e-4); i++) {
        const h = g.solidH(i, j, k); if (h && j + h >= p.y - 0.06) return true;
    }
    return false;
}

/** move along one axis and stop at whatever's in the way (things you were already inside don't stop you) */
function sweep(g: Grid, e: Mover, ax: 0 | 1 | 2, d: number, canStep = false, edgeSafe = false): boolean {
    if (!d) return false;
    const p = e.pos, W = PW, Hh = PH;
    const old = ax === 0 ? p.x : ax === 1 ? p.y : p.z;
    if (ax === 0) p.x += d; else if (ax === 1) p.y += d; else p.z += d;
    const x0 = p.x - W, x1 = p.x + W, y0 = p.y, y1 = p.y + Hh, z0 = p.z - W, z1 = p.z + W;
    let lim: number | null = null, stepTop = -1;
    for (let j = Math.floor(y0); j <= Math.floor(y1 - 1e-6); j++) for (let k = Math.floor(z0); k <= Math.floor(z1 - 1e-6); k++) for (let i = Math.floor(x0); i <= Math.floor(x1 - 1e-6); i++) {
        const h = g.solidH(i, j, k); if (!h) continue;
        if (y0 >= j + h - 1e-6 || y1 <= j + 1e-6) continue;
        if (ax === 1) {
            if (d < 0) { if (y0 - d >= j + h - 1e-3) lim = Math.max(lim === null ? -1e9 : lim, j + h); }
            else if (y1 - d <= j + 1e-3) lim = Math.min(lim === null ? 1e9 : lim, j - Hh);
        } else {
            const lo = ax === 0 ? i : k, pre0 = (ax === 0 ? x0 : z0) - d, pre1 = (ax === 0 ? x1 : z1) - d;
            if (d > 0) { if (pre1 <= lo + 1e-3) { lim = Math.min(lim === null ? 1e9 : lim, lo - W); stepTop = Math.max(stepTop, j + h); } }
            else if (pre0 >= lo + 1 - 1e-3) { lim = Math.max(lim === null ? -1e9 : lim, lo + 1 + W); stepTop = Math.max(stepTop, j + h); }
        }
    }
    if (ax === 1) {
        if (lim === null) return false;
        p.y = lim + (d > 0 ? -1e-4 : 0); e.vel.y = 0; if (d < 0) e.grounded = true;
        return true;
    }
    if (lim !== null) {
        // little ledges (a bed) you just walk up onto
        if (canStep && stepTop > 0 && stepTop - p.y <= 0.6 && boxFree(g, x0, stepTop + 1e-3, z0, x1, stepTop + Hh, z1)) { p.y = stepTop; }
        else {
            if (ax === 0) { p.x = lim + (d > 0 ? -1e-5 : 1e-5); e.vel.x = 0; } else { p.z = lim + (d > 0 ? -1e-5 : 1e-5); e.vel.z = 0; }
            return true;
        }
    }
    // sneaking: don't step off the edge
    if (edgeSafe && !supported(g, p)) { if (ax === 0) { p.x = old; e.vel.x = 0; } else { p.z = old; e.vel.z = 0; } return true; }
    return false;
}

/** the fastest anything moves (blocks a second), and the most sub-steps one step takes */
export const MAX_V = 60, MAX_SUB = 16;
const clampV = (v: number): number => (Number.isFinite(v) ? Math.max(-MAX_V, Math.min(MAX_V, v)) : 0);

/** one step of walking, jumping and falling; returns how far you fell if you just landed hard (blocks over 3.4), else 0 */
export function phys(g: Grid, e: Mover, dt: number, wx: number, wz: number, jump: boolean, sneak: boolean, sprint: boolean): number {
    if (e.kbT > 0) e.kbT -= dt; if (e.slowT > 0) e.slowT -= dt;
    const spd = (sneak ? SNEAK_V : sprint ? SPRINT : WALK) * (e.slowT > 0 ? 0.6 : 1) * (e.drawT > 0 || e.eatT > 0 ? 0.55 : 1);
    const acc = e.grounded ? (e.kbT > 0 ? 2.5 : 15) : (e.kbT > 0 ? 0.5 : 3);
    const k = 1 - Math.exp(-acc * dt);
    e.vel.x += (wx * spd - e.vel.x) * k; e.vel.z += (wz * spd - e.vel.z) * k;
    if (jump && e.grounded) { e.vel.y = JUMP; e.grounded = false; }
    e.vel.y = Math.max(-48, e.vel.y - GRAV * dt);
    // nothing honest goes near these (a bonk-stick hit plus a TNT is ~30 a second); they keep a bad push from taking forever
    e.vel.x = clampV(e.vel.x); e.vel.y = clampV(e.vel.y); e.vel.z = clampV(e.vel.z);
    const wasG = e.grounded; e.grounded = false;
    const n = Math.min(MAX_SUB, Math.max(1, Math.ceil(Math.max(Math.abs(e.vel.x), Math.abs(e.vel.y), Math.abs(e.vel.z)) * dt / 0.4))), h = dt / n;
    for (let s = 0; s < n; s++) {
        sweep(g, e, 1, e.vel.y * h);
        const gr = e.grounded || (wasG && e.vel.y <= 0);
        sweep(g, e, 0, e.vel.x * h, gr, sneak && gr);
        sweep(g, e, 2, e.vel.z * h, gr, sneak && gr);
    }
    if (!e.grounded && wasG && e.vel.y <= 0 && supported(g, e.pos)) e.grounded = true;
    // falling: a long drop hurts
    let fell = 0;
    if (e.grounded) {
        if (!wasG) { const fall = e.fallTop - e.pos.y; if (fall > 3.4) fell = fall; }
        e.fallTop = e.pos.y;
    } else e.fallTop = Math.max(e.fallTop, e.pos.y);
    return fell;
}

// ---------- rays ----------
export const dirOf = (yaw: number, pitch: number, out: Vec = { x: 0, y: 0, z: 0 }): Vec => { out.x = Math.sin(yaw) * Math.cos(pitch); out.y = Math.sin(pitch); out.z = Math.cos(yaw) * Math.cos(pitch); return out; };

/** ray vs box; returns the distance or -1 */
export function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, maxD: number): number {
    let tmin = 0, tmax = maxD;
    const o = [ox, oy, oz], d = [dx, dy, dz], lo = [x0, y0, z0], hi = [x1, y1, z1];
    for (let a = 0; a < 3; a++) {
        if (Math.abs(d[a]!) < 1e-9) { if (o[a]! < lo[a]! || o[a]! > hi[a]!) return -1; continue; }
        let t1 = (lo[a]! - o[a]!) / d[a]!, t2 = (hi[a]! - o[a]!) / d[a]!; if (t1 > t2) { const q = t1; t1 = t2; t2 = q; }
        tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) return -1;
    }
    return tmin;
}

export interface RayHit { hit: true; i: number; j: number; k: number; c: number; id: number; n: [number, number, number]; t: number; pi: number; pj: number; pk: number }
export type RayResult = RayHit | { hit: false; t: number };

/** step through the grid cells along a ray: the first block hit, the air cell just before it, and the face */
export function ray(g: Grid, o: Vec, d: Vec, maxD: number): RayResult {
    let i = Math.floor(o.x), j = Math.floor(o.y), k = Math.floor(o.z);
    const si = d.x > 0 ? 1 : -1, sj = d.y > 0 ? 1 : -1, sk = d.z > 0 ? 1 : -1;
    const tdx = Math.abs(1 / (d.x || 1e-9)), tdy = Math.abs(1 / (d.y || 1e-9)), tdz = Math.abs(1 / (d.z || 1e-9));
    let tx = (d.x > 0 ? i + 1 - o.x : o.x - i) * tdx, ty = (d.y > 0 ? j + 1 - o.y : o.y - j) * tdy, tz = (d.z > 0 ? k + 1 - o.z : o.z - k) * tdz;
    let t = 0, n: [number, number, number] = [0, 0, 0], pi = i, pj = j, pk = k;
    for (let s = 0; s < 64 && t <= maxD; s++) {
        const id = g.get(i, j, k);
        if (id) {
            const Bh = BLOCKS[id]?.h ?? 1;
            const th = Bh < 1 ? rayBox(o.x, o.y, o.z, d.x, d.y, d.z, i, j, k, i + 1, j + Bh, k + 1, maxD) : t;
            if (th >= 0 && th <= maxD) return { hit: true, i, j, k, c: idx(i, j, k), id, n, t: th, pi, pj, pk };
        }
        pi = i; pj = j; pk = k;
        if (tx < ty && tx < tz) { t = tx; tx += tdx; i += si; n = [-si, 0, 0]; }
        else if (ty < tz) { t = ty; ty += tdy; j += sj; n = [0, -sj, 0]; }
        else { t = tz; tz += tdz; k += sk; n = [0, 0, -sk]; }
    }
    return { hit: false, t: maxD };
}

/** the nearest of `ents` along a ray (their boxes a little padded) */
export function rayEnt<T extends { pos: Vec; alive: boolean; gone: boolean }>(skip: T | null, ents: readonly T[], o: Vec, d: Vec, maxD: number, pad = 0.12): { ent: T; t: number } | null {
    let best: T | null = null, bt = maxD;
    for (const t of ents) {
        if (t === skip || !t.alive || t.gone) continue;
        const r = rayBox(o.x, o.y, o.z, d.x, d.y, d.z, t.pos.x - PW - pad, t.pos.y - 0.05, t.pos.z - PW - pad, t.pos.x + PW + pad, t.pos.y + PH + 0.1, t.pos.z + PW + pad, bt);
        if (r >= 0 && r < bt) { bt = r; best = t; }
    }
    return best ? { ent: best, t: bt } : null;
}
