// Keeping a player out of solid things, on top of what the engine's Body already does. Pure maths on boxes (no
// three.js), so collide.test.ts can check it.
//
// The Body moves a little each step and pushes back only what that step pushed in: it never pulls you out of a box
// you were already inside. Wobble Gum also moves you in ways the Body never sees (a gust, the platform you ride), and
// its islands are solid from the side only some of the time (a bubble carries you up through them). So:
//   - sweep() moves you by such a push in small steps, stopping at whatever is in the way;
//   - pushOut() runs after every step and moves you out of anything you ended up inside, the shortest way;
//   - passable() says when a pad lets you through (only on the way up from below).

import { HGT, RAD, STEP } from '../../engine/constants';
import type { Solid } from '../../engine';

/** what we move: the Body's position and speed */
export interface Mover { x: number; y: number; z: number; vx: number; vy: number; vz: number; grounded: boolean }
/** the solids whose footprint may touch a rectangle (World.query) */
export type Query = (x0: number, z0: number, x1: number, z1: number, out: Solid[]) => Solid[];

/** how far one bit of a sweep goes: well under a body's width, so nothing thin is skipped */
export const SUB = 0.25;
/** how far pushOut will move you to get you out (further, and you stay put: better than a long teleport) */
export const MAX_PUSH = 12;
const EPS = 0.02;

/** is a body standing at (x, y, z) inside the box (its feet below the top, its head above the bottom)? */
export function inside(x: number, y: number, z: number, s: Solid): boolean {
    return y < s.y1 - EPS && y + HGT > s.y0 + EPS && x + RAD > s.x0 && x - RAD < s.x1 && z + RAD > s.z0 && z - RAD < s.z1;
}

/** an island's pad (solid only from above) lets you through while you rise into it from below, and never otherwise:
 *  walking, standing or falling, its sides are as solid as a wall */
export const passable = (feet: number, vy: number, top: number): boolean => feet < top - 0.05 && vy > 0;

const list: Solid[] = [];
/** a box I could step up onto from `y` (low, with room for my head above it) */
function stepOnto(q: Query, x: number, y: number, z: number, s: Solid, skip: Solid | null): boolean {
    if (s.y1 - y > STEP || s.kill) return false;
    for (const o of q(x - RAD, z - RAD, x + RAD, z + RAD, [])) {
        if (o === skip || o === s) continue;
        if (x + RAD > o.x0 && x - RAD < o.x1 && z + RAD > o.z0 && z - RAD < o.z1 && o.y0 < s.y1 + HGT && o.y1 > s.y1 + 0.05) return false;
    }
    return true;
}

/** move along one axis by d, stopping at the first thing in the way; false if it stopped */
function along(b: Mover, q: Query, axis: 'x' | 'z', d: number, skip: Solid | null): boolean {
    const was = axis === 'x' ? b.x : b.z;
    if (axis === 'x') b.x += d; else b.z += d;
    for (const s of q(b.x - RAD, b.z - RAD, b.x + RAD, b.z + RAD, list)) {
        if (s === skip || !inside(b.x, b.y, b.z, s)) continue;
        // inside it already before this bit of the move: pushOut deals with that
        const lo = axis === 'x' ? s.x0 : s.z0, hi = axis === 'x' ? s.x1 : s.z1;
        if (was + RAD > lo && was - RAD < hi) continue;
        if (b.vy <= 0.5 && stepOnto(q, b.x, b.y, b.z, s, skip)) { b.y = s.y1; continue; }
        const at = d > 0 ? lo - RAD - 0.001 : hi + RAD + 0.001;
        if (axis === 'x') b.x = at; else b.z = at;
        return false;
    }
    return true;
}

/** push a body sideways by (dx, dz) (a gust, the platform under it) in small steps, stopping at whatever is in the
 *  way. `skip` is a box to ignore (the platform carrying it). Returns how far it really went. */
export function sweep(b: Mover, q: Query, dx: number, dz: number, skip: Solid | null = null): { x: number; z: number } {
    const x0 = b.x, z0 = b.z, n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / SUB));
    let gx = dx !== 0, gz = dz !== 0;
    for (let k = 0; k < n && (gx || gz); k++) {
        if (gx) gx = along(b, q, 'x', dx / n, skip);
        if (gz) gz = along(b, q, 'z', dz / n, skip);
    }
    return { x: b.x - x0, z: b.z - z0 };
}

type Dir = 0 | 1 | 2 | 3 | 4 | 5;
const near: Solid[] = [];
/** how far along a direction (+x, -x, +z, -z, up, down) a body at (x, y, z) must go to be inside nothing */
function escape(q: Query, x: number, y: number, z: number, dir: Dir, most: number): number {
    let d = 0;
    for (let tries = 0; tries < 16; tries++) {
        const px = x + (dir === 0 ? d : dir === 1 ? -d : 0), py = y + (dir === 4 ? d : dir === 5 ? -d : 0), pz = z + (dir === 2 ? d : dir === 3 ? -d : 0);
        let hit: Solid | null = null;
        for (const s of q(px - RAD, pz - RAD, px + RAD, pz + RAD, near)) if (inside(px, py, pz, s)) { hit = s; break; }
        if (!hit) return d;
        d += dir === 0 ? hit.x1 + RAD - px : dir === 1 ? px - (hit.x0 - RAD) : dir === 2 ? hit.z1 + RAD - pz : dir === 3 ? pz - (hit.z0 - RAD) : dir === 4 ? hit.y1 - py : py + HGT - hit.y0;
        d += 0.002;
        if (d > most) return Infinity;
    }
    return Infinity;
}

/** if the body is inside something, move it out the shortest way (up only as far as a step, so a jump that falls
 *  short of a ledge doesn't climb it). Returns the box it was lifted onto, if it was lifted onto one. */
export function pushOut(b: Mover, q: Query): Solid | null {
    let first: Solid | null = null;
    for (const s of q(b.x - RAD, b.z - RAD, b.x + RAD, b.z + RAD, near)) if (inside(b.x, b.y, b.z, s)) { first = s; break; }
    if (!first) return null;
    let best = Infinity, dir: Dir = 0;
    for (const d of [0, 1, 2, 3, 4, 5] as const) {
        const t = escape(q, b.x, b.y, b.z, d, d === 4 ? STEP + 0.3 : MAX_PUSH);
        if (t < best) { best = t; dir = d; }
    }
    if (!isFinite(best)) return null;
    if (dir === 0) { b.x += best; b.vx = Math.max(0, b.vx); }
    else if (dir === 1) { b.x -= best; b.vx = Math.min(0, b.vx); }
    else if (dir === 2) { b.z += best; b.vz = Math.max(0, b.vz); }
    else if (dir === 3) { b.z -= best; b.vz = Math.min(0, b.vz); }
    else if (dir === 5) { b.y -= best; b.vy = Math.min(0, b.vy); }
    else {
        b.y += best; b.vy = 0; b.grounded = true;
        // what it now stands on
        let top: Solid | null = null;
        for (const s of q(b.x - RAD, b.z - RAD, b.x + RAD, b.z + RAD, near)) {
            if (b.x + RAD * 0.9 <= s.x0 || b.x - RAD * 0.9 >= s.x1 || b.z + RAD * 0.9 <= s.z0 || b.z - RAD * 0.9 >= s.z1) continue;
            if (Math.abs(s.y1 - b.y) < 0.01 && (!top || s.y1 > top.y1)) top = s;
        }
        return top;
    }
    return null;
}
