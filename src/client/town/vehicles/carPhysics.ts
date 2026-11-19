// How a town car drives, ported number for number from the old game (Car.update): throttle and brakes, coasting,
// steering that needs speed, three circles along the car pushed out of tall boxes, riding up curbs, and pushing
// people out of the way. No three.js here, so it runs in the unit tests.

import { clamp, lerp } from '../../engine/math';
import type { Solid, World } from '../../engine/world';

/** where a car is and how it's moving */
export interface CarBody {
    x: number; y: number; z: number; yaw: number;
    /** studs a second along its nose (negative = reversing) */
    speed: number;
    /** -1..1, eased toward the stick (positive = left) */
    steer: number;
    /** the ground height under it after the last step (stepCar sets it) */
    gy?: number;
}

export const CAR = {
    /** throttle and brake (studs/s²) */
    accel: 32, brake: 70,
    /** slowing down with no throttle */
    coast: 14,
    /** air drag, a fraction of the speed a second */
    drag: 0.25,
    maxSpeed: 72, maxReverse: 22,
    /** steering eases toward the stick this fast, and turns this many radians a second at full speed */
    steerRate: 7, turn: 1.35,
    /** the collision circles: centres along the car and their radius */
    circles: [-3.8, 0, 3.8] as const, radius: 3.1,
    /** boxes lower than this are driven over (curbs), the ground follows them */
    curb: 1.2,
    /** people closer than this to a circle are pushed away */
    personR: 4,
    /** a hit faster than this rattles the camera */
    hardHit: 18,
    /** the wheel radius (for spinning them) */
    wheelR: 1.15,
} as const;

/** a body at rest is left alone until something moves it (saves the box queries for parked cars) */
export function carSettled(c: CarBody): boolean { return c.speed === 0 && c.steer === 0 && c.gy === c.y; }

/**
 * One fixed step. `th` is the throttle (-1..1, forward), `st` the steering (-1..1, positive = left).
 * Returns true when it hit something hard (faster than CAR.hardHit).
 */
export function stepCar(c: CarBody, dt: number, th: number, st: number, world: World, scratch: Solid[]): boolean {
    if (th) { const braking = th * c.speed < 0; c.speed += th * (braking ? CAR.brake : CAR.accel) * dt; }
    else c.speed = Math.abs(c.speed) < 0.5 ? 0 : c.speed - Math.sign(c.speed) * CAR.coast * dt;
    c.speed = clamp(c.speed * (1 - CAR.drag * dt), -CAR.maxReverse, CAR.maxSpeed);
    c.steer = lerp(c.steer, st, Math.min(1, dt * CAR.steerRate));
    if (!st && Math.abs(c.steer) < 1e-3) c.steer = 0;
    c.yaw += c.steer * clamp(c.speed / 14, -1, 1) * CAR.turn * dt;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    c.x += fx * c.speed * dt; c.z += fz * c.speed * dt;
    // collisions: three circles along the car against tall boxes
    let hard = false;
    const r = CAR.radius;
    for (const off of CAR.circles) {
        const cx = c.x + fx * off, cz = c.z + fz * off;
        world.query(cx - r, cz - r, cx + r, cz + r, scratch);
        for (const s of scratch) {
            if (s.y1 < CAR.curb || s.y0 > 4) continue;
            const px = clamp(cx, s.x0, s.x1), pz = clamp(cz, s.z0, s.z1), dx = cx - px, dz = cz - pz, d = Math.hypot(dx, dz);
            if (d < r) {
                const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0, push = r - d;
                c.x += nx * push; c.z += nz * push;
                if (Math.abs(c.speed) > CAR.hardHit) hard = true;
                c.speed *= -0.25;
            }
        }
    }
    // ride up curbs smoothly
    const gy = curbUnder(world, c.x, c.z, scratch);
    c.y = Math.abs(gy - c.y) < 1e-3 ? gy : lerp(c.y, gy, 0.3);
    c.gy = gy;
    return hard;
}

/** the top of the highest low box (a curb, a sidewalk) right under a point */
export function curbUnder(world: World, x: number, z: number, scratch: Solid[]): number {
    world.query(x - 1, z - 1, x + 1, z + 1, scratch);
    let gy = 0;
    for (const s of scratch) if (x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1 && s.y1 <= CAR.curb) gy = Math.max(gy, s.y1);
    return gy;
}

/** where someone stepping out at (x, z) stands: on top of anything low there (a curb), else the ground */
export function stepOutHeight(world: World, x: number, z: number, scratch: Solid[]): number {
    world.query(x - 1, z - 1, x + 1, z + 1, scratch);
    let top = 0;
    for (const s of scratch) if (x > s.x0 - 1 && x < s.x1 + 1 && z > s.z0 - 1 && z < s.z1 + 1 && s.y1 < 3) top = Math.max(top, s.y1);
    return top;
}

/** something a car pushes out of its way */
export interface Pushable { x: number; y: number; z: number }

/** push a person (a body with x, y, z) out of the car's three circles; true when it moved them */
export function pushPerson(c: CarBody, p: Pushable): boolean {
    if (p.y >= 4) return false;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    let moved = false;
    for (const off of CAR.circles) {
        const cx = c.x + fx * off, cz = c.z + fz * off, dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
        if (d < CAR.personR) { p.x += dx / (d || 1) * (CAR.personR - d); p.z += dz / (d || 1) * (CAR.personR - d); moved = true; }
    }
    return moved;
}
