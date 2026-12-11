// Moving an upright box through the block world (players and critters), and rays through the grid (what you
// look at). Swimming, the jelly bounce, sneaking that won't walk off an edge, and flying in creative.

import { B, BLOCKS } from './blocks';
import type { Grid } from './world';

export const GRAV = 30, JUMP = 8.6, WALK = 4.4, SPRINT = 5.8, SNEAK_V = 1.6, FLY = 11;
export const PW = 0.3, PH = 1.8, EYE = 1.62, REACH = 5;

export interface Vec { x: number; y: number; z: number }
export interface Body {
    pos: Vec; vel: Vec; grounded: boolean;
    /** half its width, and its height */
    w: number; h: number;
    /** the highest point since leaving the ground (fall damage) */
    fallTop: number;
    inWater: boolean;
}

export const newBody = (x: number, y: number, z: number, w = PW, h = PH): Body => ({ pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, grounded: false, w, h, fallTop: y, inWater: false });

const solidAt = (g: Grid, i: number, j: number, k: number): boolean => {
    if (i < 0 || k < 0 || i >= g.W || k >= g.W) return true;   // the edge of the world is a wall
    const id = g.get(i, j, k); return !!id && !!BLOCKS[id]?.solid;
};

export function boxFree(g: Grid, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    for (let j = Math.floor(y0); j <= Math.floor(y1 - 1e-6); j++) for (let k = Math.floor(z0); k <= Math.floor(z1 - 1e-6); k++) for (let i = Math.floor(x0); i <= Math.floor(x1 - 1e-6); i++) if (solidAt(g, i, j, k)) return false;
    return true;
}

/** what's under the feet: the block id, or 0 */
export function under(g: Grid, e: Body): number {
    const j = Math.floor(e.pos.y - 0.05);
    for (let k = Math.floor(e.pos.z - e.w + 1e-4); k <= Math.floor(e.pos.z + e.w - 1e-4); k++) for (let i = Math.floor(e.pos.x - e.w + 1e-4); i <= Math.floor(e.pos.x + e.w - 1e-4); i++) {
        const id = g.get(i, j, k); if (id && BLOCKS[id]?.solid) return id;
    }
    return 0;
}

/** move along one axis and stop at whatever's in the way */
function sweep(g: Grid, e: Body, ax: 0 | 1 | 2, d: number, edgeSafe: boolean): boolean {
    if (!d) return false;
    const p = e.pos, W = e.w;
    const old = ax === 0 ? p.x : ax === 1 ? p.y : p.z;
    if (ax === 0) p.x += d; else if (ax === 1) p.y += d; else p.z += d;
    const x0 = p.x - W, x1 = p.x + W, y0 = p.y, y1 = p.y + e.h, z0 = p.z - W, z1 = p.z + W;
    let lim: number | null = null;
    for (let j = Math.floor(y0); j <= Math.floor(y1 - 1e-6); j++) for (let k = Math.floor(z0); k <= Math.floor(z1 - 1e-6); k++) for (let i = Math.floor(x0); i <= Math.floor(x1 - 1e-6); i++) {
        if (!solidAt(g, i, j, k)) continue;
        if (ax === 1) {
            if (d < 0) { if (y0 - d >= j + 1 - 1e-3) lim = Math.max(lim ?? -1e9, j + 1); }
            else if (y1 - d <= j + 1e-3) lim = Math.min(lim ?? 1e9, j - e.h);
        } else {
            const lo = ax === 0 ? i : k, pre0 = (ax === 0 ? x0 : z0) - d, pre1 = (ax === 0 ? x1 : z1) - d;
            if (d > 0) { if (pre1 <= lo + 1e-3) lim = Math.min(lim ?? 1e9, lo - W); }
            else if (pre0 >= lo + 1 - 1e-3) lim = Math.max(lim ?? -1e9, lo + 1 + W);
        }
    }
    if (lim !== null) {
        if (ax === 1) { p.y = lim + (d > 0 ? -1e-4 : 0); if (d < 0) e.grounded = true; e.vel.y = 0; }
        else if (ax === 0) { p.x = lim + (d > 0 ? -1e-5 : 1e-5); e.vel.x = 0; }
        else { p.z = lim + (d > 0 ? -1e-5 : 1e-5); e.vel.z = 0; }
        return true;
    }
    // sneaking: don't step off the edge
    if (edgeSafe && !under(g, e)) { if (ax === 0) { p.x = old; e.vel.x = 0; } else { p.z = old; e.vel.z = 0; } return true; }
    return false;
}

const waterAt = (g: Grid, e: Body): boolean => g.get(Math.floor(e.pos.x), Math.floor(e.pos.y + 0.4), Math.floor(e.pos.z)) === B.WATER;

export interface MoveIn { wx: number; wz: number; jump: boolean; sneak: boolean; sprint: boolean; fly: boolean; down: boolean; speed?: number }

/** one step of walking, swimming, jumping and falling. Returns how far you fell if you just landed hard, else 0. */
export function step(g: Grid, e: Body, dt: number, m: MoveIn): number {
    e.inWater = waterAt(g, e);
    const base = m.fly ? FLY * (m.sprint ? 1.8 : 1) : m.sneak ? SNEAK_V : m.sprint ? SPRINT : WALK;
    const spd = base * (m.speed ?? 1) * (e.inWater && !m.fly ? 0.55 : 1);
    const acc = m.fly ? 10 : e.grounded ? 15 : e.inWater ? 6 : 3.2;
    const k = 1 - Math.exp(-acc * dt);
    e.vel.x += (m.wx * spd - e.vel.x) * k; e.vel.z += (m.wz * spd - e.vel.z) * k;
    if (m.fly) {
        const vy = (m.jump ? 1 : 0) - (m.down ? 1 : 0);
        e.vel.y += (vy * spd * 0.8 - e.vel.y) * k;
    } else if (e.inWater) {
        e.vel.y = Math.max(-3, e.vel.y - GRAV * 0.25 * dt);
        if (m.jump) e.vel.y = Math.min(3.2, e.vel.y + 22 * dt);
        e.fallTop = e.pos.y;
    } else {
        if (m.jump && e.grounded) { e.vel.y = JUMP; e.grounded = false; }
        e.vel.y = Math.max(-50, e.vel.y - GRAV * dt);
    }
    const vyBefore = e.vel.y;
    const wasG = e.grounded; e.grounded = false;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(e.vel.x), Math.abs(e.vel.y), Math.abs(e.vel.z)) * dt / 0.4)), h = dt / n;
    for (let s = 0; s < n; s++) {
        sweep(g, e, 1, e.vel.y * h, false);
        const gr = e.grounded || (wasG && e.vel.y <= 0);
        sweep(g, e, 0, e.vel.x * h, m.sneak && gr && !m.fly);
        sweep(g, e, 2, e.vel.z * h, m.sneak && gr && !m.fly);
    }
    if (!e.grounded && wasG && e.vel.y <= 0 && !m.fly && under(g, e)) e.grounded = true;
    let fell = 0;
    if (e.grounded) {
        // jelly throws you back up (unless you're sneaking)
        if (!wasG && under(g, e) === B.JELLY && vyBefore < -4 && !m.sneak) { e.vel.y = Math.min(16, -vyBefore * 0.82); e.grounded = false; e.fallTop = e.pos.y; return 0; }
        if (!wasG && !m.fly) { const fall = e.fallTop - e.pos.y; if (fall > 3.5) fell = fall; }
        e.fallTop = e.pos.y;
    } else if (m.fly || e.inWater) e.fallTop = e.pos.y;
    else e.fallTop = Math.max(e.fallTop, e.pos.y);
    return fell;
}

/** is a cactus touching the box */
export function touchesPrickly(g: Grid, e: Body): boolean {
    const x0 = Math.floor(e.pos.x - e.w - 0.05), x1 = Math.floor(e.pos.x + e.w + 0.05), z0 = Math.floor(e.pos.z - e.w - 0.05), z1 = Math.floor(e.pos.z + e.w + 0.05);
    for (let j = Math.floor(e.pos.y - 0.05); j <= Math.floor(e.pos.y + e.h); j++) for (let k = z0; k <= z1; k++) for (let i = x0; i <= x1; i++) if (BLOCKS[g.get(i, j, k)]?.prickly) return true;
    return false;
}

// ---------- rays ----------
export const dirOf = (yaw: number, pitch: number, out: Vec = { x: 0, y: 0, z: 0 }): Vec => { out.x = Math.sin(yaw) * Math.cos(pitch); out.y = Math.sin(pitch); out.z = Math.cos(yaw) * Math.cos(pitch); return out; };

export interface RayHit { i: number; j: number; k: number; id: number; t: number; /** the cell in front of the face you hit */ pi: number; pj: number; pk: number }

/** the first block along a ray that you can point at (water doesn't count) */
export function ray(g: Grid, o: Vec, d: Vec, maxD: number): RayHit | null {
    let i = Math.floor(o.x), j = Math.floor(o.y), k = Math.floor(o.z);
    const si = d.x > 0 ? 1 : -1, sj = d.y > 0 ? 1 : -1, sk = d.z > 0 ? 1 : -1;
    const tdx = Math.abs(1 / (d.x || 1e-9)), tdy = Math.abs(1 / (d.y || 1e-9)), tdz = Math.abs(1 / (d.z || 1e-9));
    let tx = (d.x > 0 ? i + 1 - o.x : o.x - i) * tdx, ty = (d.y > 0 ? j + 1 - o.y : o.y - j) * tdy, tz = (d.z > 0 ? k + 1 - o.z : o.z - k) * tdz;
    let t = 0, pi = i, pj = j, pk = k;
    for (let s = 0; s < 64 && t <= maxD; s++) {
        const id = g.get(i, j, k);
        if (id && id !== B.WATER) return { i, j, k, id, t, pi, pj, pk };
        pi = i; pj = j; pk = k;
        if (tx < ty && tx < tz) { t = tx; tx += tdx; i += si; }
        else if (ty < tz) { t = ty; ty += tdy; j += sj; }
        else { t = tz; tz += tdz; k += sk; }
    }
    return null;
}

/** ray vs box; the distance or -1 */
export function rayBox(o: Vec, d: Vec, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, maxD: number): number {
    let tmin = 0, tmax = maxD;
    const oo = [o.x, o.y, o.z], dd = [d.x, d.y, d.z], lo = [x0, y0, z0], hi = [x1, y1, z1];
    for (let a = 0; a < 3; a++) {
        if (Math.abs(dd[a]!) < 1e-9) { if (oo[a]! < lo[a]! || oo[a]! > hi[a]!) return -1; continue; }
        let t1 = (lo[a]! - oo[a]!) / dd[a]!, t2 = (hi[a]! - oo[a]!) / dd[a]!; if (t1 > t2) { const q = t1; t1 = t2; t2 = q; }
        tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) return -1;
    }
    return tmin;
}
