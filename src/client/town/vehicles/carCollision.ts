// What makes a car solid to people on foot: a few boxes in the car's own frame (the town car is a body you can hop
// onto and a cabin with a roof on top), turned and moved with the car every step as the engine's oriented solids
// (engine/oriented.ts). Someone standing on a car rides along with it; a car that moves into someone pushes them
// to the nearest free spot (or up onto it when they're pinned); getting out looks for a free spot round the car.
// The parked cars painted into the town (build.ts) never move: they get the same shape as plain boxes.
// No three.js here, so it runs in the unit tests.

import { RAD } from '../../engine/constants';
import { pathClear, spotFree, type OrientedSolid } from '../../engine/oriented';
import type { Solid, World } from '../../engine/world';
import { stepOutHeight } from './carPhysics';

/** one box of a car, in its own frame: centre (cx right, cz forward), half sizes, bottom and top above the car */
export interface CarBox { cx: number; cz: number; hx: number; hz: number; y0: number; y1: number }

/**
 * The town car (models.ts: a 6.2 x 12.5 body to 3.2 with bumpers and wheels sticking out a little, a cabin and roof
 * from there to 5.4, set 0.6 back). The body is solid from the ground: nobody fits under it.
 */
export const TOWN_CAR_SHAPE: readonly CarBox[] = [
    { cx: 0, cz: 0, hx: 3.3, hz: 6.6, y0: 0, y1: 3.2 },
    { cx: 0, cz: -0.6, hx: 2.85, hz: 3.2, y0: 3.2, y1: 5.4 },
];

/** a Wobble Kart car from its model's size in the car's frame: one box, no taller than a little over the seat */
export function boundsShape(minX: number, maxX: number, minZ: number, maxZ: number, maxY: number, seatY: number): CarBox[] {
    const top = Math.max(1.5, Math.min(maxY, seatY + 1.2));
    return [{ cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, hx: Math.max(0.5, (maxX - minX) / 2), hz: Math.max(0.5, (maxZ - minZ) / 2), y0: 0, y1: top }];
}

/** where a car is (its body: x, y, z, yaw) */
export interface CarAt { x: number; y: number; z: number; yaw: number }

/** a car's oriented solids, one per box, and the pose they were last moved to */
export interface CarColliders {
    readonly parts: OrientedSolid[];
    shape: readonly CarBox[];
    at: CarAt;
    owner: unknown;
}

/** make a car's colliders (in `world`) and put them where the car is */
export function makeColliders(world: World, owner: unknown, shape: readonly CarBox[], at: CarAt): CarColliders {
    const cc: CarColliders = { parts: [], shape, at: { x: at.x, y: at.y, z: at.z, yaw: at.yaw }, owner };
    setShape(world, cc, shape);
    placeColliders(cc, at);
    return cc;
}

/** a new shape (a kart model arrived) */
export function setShape(world: World, cc: CarColliders, shape: readonly CarBox[]): void {
    for (const o of cc.parts) world.removeOriented(o);
    cc.parts.length = 0;
    cc.shape = shape;
    for (let i = 0; i < shape.length; i++) cc.parts.push(world.addOriented({ x: 0, z: 0, yaw: 0, hx: 0, hz: 0, y0: 0, y1: 0, on: true, owner: cc.owner }));
    placeColliders(cc, cc.at);
}

export function removeColliders(world: World, cc: CarColliders): void {
    for (const o of cc.parts) world.removeOriented(o);
    cc.parts.length = 0;
}

/** move a car's colliders to where the car is now */
export function placeColliders(cc: CarColliders, at: CarAt): void {
    const c = Math.cos(at.yaw), s = Math.sin(at.yaw);
    cc.shape.forEach((b, i) => {
        const o = cc.parts[i];
        if (!o) return;
        o.x = at.x + c * b.cx + s * b.cz; o.z = at.z - s * b.cx + c * b.cz; o.yaw = at.yaw;
        o.hx = b.hx; o.hz = b.hz; o.y0 = at.y + b.y0; o.y1 = at.y + b.y1;
    });
    cc.at.x = at.x; cc.at.y = at.y; cc.at.z = at.z; cc.at.yaw = at.yaw;
}

/** on or off (a car someone sits in is still solid to everyone else; this is for a car being taken away) */
export function enableColliders(cc: CarColliders, on: boolean): void { for (const o of cc.parts) o.on = on; }

/** someone standing on a car (their body's support is one of its parts) */
export function standsOn(cc: CarColliders, support: OrientedSolid | null): boolean { return !!support && cc.parts.includes(support); }

/**
 * The car moved from where its colliders are to `to`: move a rider standing on it the same way (turned with it,
 * and up or down a curb with it). Returns how much the car turned, for the rider's facing.
 */
export function carry(cc: CarColliders, to: CarAt, p: { x: number; y: number; z: number }): number {
    const from = cc.at, dyaw = to.yaw - from.yaw, c = Math.cos(dyaw), s = Math.sin(dyaw);
    const rx = p.x - from.x, rz = p.z - from.z;
    p.x = to.x + c * rx + s * rz; p.z = to.z - s * rx + c * rz; p.y += to.y - from.y;
    return dyaw;
}

/** spots round a car to step out at, in its own frame (sideways sx, forward fz), the seat's own door first */
export function exitSpots(sx: number, fz: number, halfLen = 6.6): [number, number][] {
    const out = halfLen + RAD + 1;
    return [[sx, fz], [-sx, fz], [sx, fz < 0 ? 2.2 : -2.2], [-sx, fz < 0 ? 2.2 : -2.2], [0, -out], [0, out], [sx * 1.6, fz], [-sx * 1.6, fz]];
}

/**
 * Where to put someone getting out of a car at (x, z, yaw) on the ground at height `y`: the first free spot of
 * exitSpots that can be walked to from the car without crossing a wall. Null when there's none (then they go on the
 * roof). `self` is the car (its own colliders don't count).
 */
export function findExit(world: World, x: number, y: number, z: number, yaw: number, sx: number, fz: number, scratch: Solid[], self?: unknown, halfLen?: number): { x: number; y: number; z: number } | null {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const [ax, az] of exitSpots(sx, fz, halfLen)) {
        const px = x + c * ax + s * az, pz = z - s * ax + c * az;
        const py = Math.max(y, stepOutHeight(world, px, pz, scratch));
        if (py - y > 2) continue;
        if (!spotFree(world, px, py, pz, scratch, self)) continue;
        // walkable from the car: start from just inside its side, at the car's height
        if (!pathClear(world, x + c * ax * 0.35 + s * az * 0.35, z - s * ax * 0.35 + c * az * 0.35, px, pz, y, scratch)) continue;
        return { x: px, y: py, z: pz };
    }
    return null;
}

/** is there room for a car at (x, z, yaw)? Its three circles clear of tall boxes and of other cars' colliders */
export function carRoom(world: World, x: number, z: number, yaw: number, scratch: Solid[], circles: readonly number[], r: number): boolean {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const off of circles) {
        const cx = x + fx * off, cz = z + fz * off;
        world.query(cx - r, cz - r, cx + r, cz + r, scratch);
        for (const s of scratch) {
            if (s.y1 < 1.2 || s.y0 > 4) continue;
            const px = Math.max(s.x0, Math.min(s.x1, cx)), pz = Math.max(s.z0, Math.min(s.z1, cz));
            if (Math.hypot(cx - px, cz - pz) < r) return false;
        }
        for (const o of world.oriented) {
            if (!o.on || o.y0 > 4) continue;
            const dx = cx - o.x, dz = cz - o.z, cc = Math.cos(o.yaw), ss = Math.sin(o.yaw), lx = cc * dx - ss * dz, lz = ss * dx + cc * dz;
            const px = Math.max(-o.hx, Math.min(o.hx, lx)), pz = Math.max(-o.hz, Math.min(o.hz, lz));
            if (Math.hypot(lx - px, lz - pz) < r) return false;
        }
    }
    return true;
}

/**
 * The boxes for a car that never moves (the ones painted into the town), turned a quarter turn at a time: the same
 * shape as a town car's colliders, as plain world solids. Give it the world's solid(); yaw is rounded to a quarter turn.
 */
export function addParkedCarSolids(solid: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: null) => unknown, x: number, y: number, z: number, yaw: number): void {
    const q = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2), c = Math.round(Math.cos(q)), s = Math.round(Math.sin(q));
    for (const b of TOWN_CAR_SHAPE) {
        const wx = x + c * b.cx + s * b.cz, wz = z - s * b.cx + c * b.cz;
        const ex = Math.abs(c) * b.hx + Math.abs(s) * b.hz, ez = Math.abs(s) * b.hx + Math.abs(c) * b.hz;
        solid(wx - ex, y + b.y0, wz - ez, wx + ex, y + b.y1, wz + ez, null);
    }
}
