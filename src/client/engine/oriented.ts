// Boxes turned about y that move (cars): the humanoid body walks into their sides, lands on their tops, is carried by
// whoever moves them (Body.support says which one it stands on), and is pushed out of them to the nearest free spot
// when one moves into it. A scene's World keeps them in world.oriented and their owner moves them every step.
// Nothing here runs while that list is empty, so scenes without any behave exactly as before.

import { HGT, RAD, STEP } from './constants';
import type { Solid, World } from './world';

export interface OrientedSolid {
    /** the centre on the ground plane, and the turn: its own +z points along (sin yaw, cos yaw), its own +x along (cos yaw, -sin yaw) */
    x: number; z: number; yaw: number;
    /** half sizes along its own x and z */
    hx: number; hz: number;
    y0: number; y1: number;
    /** false: ignored (kept in the list so its owner can switch it back on) */
    on: boolean;
    /** whoever moves it (a car); the parts of one thing share it */
    owner?: unknown;
}

/** something with a humanoid body's position and speed */
export interface BodyLike { x: number; y: number; z: number; vx: number; vy: number; vz: number }

/** a world point in o's own frame */
export function toLocal(o: OrientedSolid, x: number, z: number, out: { x: number; z: number }): { x: number; z: number } {
    const dx = x - o.x, dz = z - o.z, c = Math.cos(o.yaw), s = Math.sin(o.yaw);
    out.x = c * dx - s * dz; out.z = s * dx + c * dz;
    return out;
}

/** a point in o's own frame in the world */
export function toWorld(o: OrientedSolid, lx: number, lz: number, out: { x: number; z: number }): { x: number; z: number } {
    const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
    out.x = o.x + c * lx + s * lz; out.z = o.z - s * lx + c * lz;
    return out;
}

const L = { x: 0, z: 0 };

/** does a circle of radius r at (x, z) overlap o's footprint? */
export function circleHits(o: OrientedSolid, x: number, z: number, r: number): boolean {
    toLocal(o, x, z, L);
    const px = Math.max(-o.hx, Math.min(o.hx, L.x)), pz = Math.max(-o.hz, Math.min(o.hz, L.z));
    const dx = L.x - px, dz = L.z - pz;
    return dx * dx + dz * dz < r * r;
}

/** does a body standing at height y reach into o's height? */
export function spansY(o: OrientedSolid, y: number): boolean { return y < o.y1 - 0.02 && y + HGT > o.y0 + 0.02; }

/** the first switched-on oriented solid a body at (x, y, z) is inside, or null */
export function orientedAt(world: World, x: number, y: number, z: number, skip?: unknown): OrientedSolid | null {
    for (const o of world.oriented) if (o.on && (skip === undefined || o.owner !== skip) && spansY(o, y) && circleHits(o, x, z, RAD)) return o;
    return null;
}

/**
 * Can a body stand at (x, y, z)? Nothing tall there (a box you could step up onto is fine), no kill brick under or
 * around it, and no oriented solid. `skip` leaves out one owner's oriented solids.
 */
export function spotFree(world: World, x: number, y: number, z: number, scratch: Solid[], skip?: unknown): boolean {
    world.query(x - RAD, z - RAD, x + RAD, z + RAD, scratch);
    for (const s of scratch) {
        if (x + RAD <= s.x0 || x - RAD >= s.x1 || z + RAD <= s.z0 || z - RAD >= s.z1) continue;
        if (s.kill) { if (s.y1 >= y - 0.5 && s.y0 < y + HGT) return false; continue; }
        if (s.y1 > y + STEP && s.y0 < y + HGT - 0.02) return false;
    }
    return !orientedAt(world, x, y, z, skip);
}

/** no wall between two spots at height y (a thin fence or a shop front): sampled every half stud along the way */
export function pathClear(world: World, x0: number, z0: number, x1: number, z1: number, y: number, scratch: Solid[]): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.5));
    for (let i = 1; i < n; i++) {
        const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
        world.query(x - 0.3, z - 0.3, x + 0.3, z + 0.3, scratch);
        for (const s of scratch) if (x + 0.3 > s.x0 && x - 0.3 < s.x1 && z + 0.3 > s.z0 && z - 0.3 < s.z1 && s.y1 > y + STEP && s.y0 < y + HGT - 0.02) return false;
    }
    return true;
}

/** the moves out of o for a body at local (lx, lz), nearest first: off the closest side or corner, then each side */
const cand: { x: number; z: number; d: number }[] = Array.from({ length: 5 }, () => ({ x: 0, z: 0, d: 0 }));
const W = { x: 0, z: 0 };
const EPS = 0.02;

function escape(world: World, o: OrientedSolid, b: BodyLike, scratch: Solid[]): boolean {
    toLocal(o, b.x, b.z, L);
    const lx = L.x, lz = L.z, ex = o.hx + RAD + EPS, ez = o.hz + RAD + EPS;
    let n = 0;
    const add = (x: number, z: number) => { const c = cand[n++]!; c.x = x; c.z = z; c.d = Math.hypot(x - lx, z - lz); };
    // outside the box (only a shoulder is in): straight out from the closest point
    const px = Math.max(-o.hx, Math.min(o.hx, lx)), pz = Math.max(-o.hz, Math.min(o.hz, lz)), dx = lx - px, dz = lz - pz, d = Math.hypot(dx, dz);
    if (d > 1e-4) add(px + dx / d * (RAD + EPS), pz + dz / d * (RAD + EPS));
    add(ex, lz); add(-ex, lz); add(lx, ez); add(lx, -ez);
    const list = cand.slice(0, n).sort((a, b2) => a.d - b2.d);
    for (const c of list) {
        toWorld(o, c.x, c.z, W);
        if (!spotFree(world, W.x, b.y, W.z, scratch) || !pathClear(world, b.x, b.z, W.x, W.z, b.y, scratch)) continue;
        const mx = W.x - b.x, mz = W.z - b.z, ml = Math.hypot(mx, mz);
        b.x = W.x; b.z = W.z;
        // stop moving into it
        if (ml > 1e-6) { const nx = mx / ml, nz = mz / ml, vn = b.vx * nx + b.vz * nz; if (vn < 0) { b.vx -= vn * nx; b.vz -= vn * nz; } }
        return true;
    }
    return false;
}

/**
 * Push a body out of every oriented solid it's inside: to the nearest free spot beside it, or (nowhere free: it's
 * pinned against a wall or between two cars) up onto its top. True when it moved the body.
 */
export function pushOutOriented(world: World, b: BodyLike, scratch: Solid[]): boolean {
    if (!world.oriented.length) return false;
    let moved = false;
    for (let i = 0; i < 6; i++) {
        const o = orientedAt(world, b.x, b.y, b.z);
        if (!o) break;
        moved = true;
        if (!escape(world, o, b, scratch)) { b.y = o.y1; if (b.vy < 0) b.vy = 0; }
    }
    return moved;
}
