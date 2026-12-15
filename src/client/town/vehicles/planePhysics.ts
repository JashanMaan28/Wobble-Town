// How the plane flies, ported number for number from the old game (plStep): throttle up to 110, take off past 48
// with Space, bank into turns, level out hands-off, stall below 42, turn back at the edge of town, land gently or
// crash. No three.js here, so it runs in the unit tests.

import { angLerp, clamp, lerp } from '../../engine/math';
import type { Solid, World } from '../../engine/world';
import { ISLAND_BOX, RUNWAY } from '../layout';

/** the airfield on the east of the island: the plane waits at the south end of the runway, facing north (-z) */
export const AIRFIELD = { parkX: RUNWAY.parkX, parkZ: RUNWAY.parkZ, yaw: Math.PI } as const;
/** the plane's seat (its origin) is this high above the ground when it stands on its wheels */
export const PL_WHEEL = 3.1;

export interface PlaneBody {
    x: number; y: number; z: number;
    yaw: number; pitch: number; roll: number;
    speed: number;
    /** throttle 0..1 */
    thr: number;
    ground: boolean;
    /** mouse steering, decays every step */
    mx: number; my: number;
}

export interface PlaneInput {
    /** throttle up (+) or down (-), -1..1 */
    thr: number;
    /** turn right (+) or left (-), -1..1 */
    turn: number;
    /** Space */
    climb: boolean;
    /** Shift */
    dive: boolean;
}

export type PlaneEvent = 'crash' | 'landed' | 'edge' | null;

export function parkedPlane(p: PlaneBody): PlaneBody {
    p.x = AIRFIELD.parkX; p.y = PL_WHEEL; p.z = AIRFIELD.parkZ; p.yaw = AIRFIELD.yaw; p.pitch = 0; p.roll = 0;
    p.speed = 0; p.thr = 0; p.ground = true; p.mx = 0; p.my = 0;
    return p;
}

/** past the island's box by EDGE the plane turns itself back; WALL and the ceiling are hard */
const EDGE = 30, WALL = 48, CEIL = 360;
const B = ISLAND_BOX;

/** the parked plane's boxes carry this tag: the plane you take out of that spot flies through them */
export const PLANE_TAG = 'parkedPlane';

/** a tall box the plane flies into */
export function planeHitSolid(world: World, x: number, y: number, z: number, scratch: Solid[]): Solid | null {
    world.query(x - 2, z - 2, x + 2, z + 2, scratch);
    for (const s of scratch) if (s.tag !== 'edge' && s.tag !== PLANE_TAG && x > s.x0 - 1.5 && x < s.x1 + 1.5 && z > s.z0 - 1.5 && z < s.z1 + 1.5 && y - PL_WHEEL + 0.6 < s.y1 && y + 1 > s.y0 && s.y1 > 3.5) return s;
    return null;
}

/** one fixed step; returns what happened ('crash' = you're out of the plane) */
export function stepPlane(P: PlaneBody, dt: number, inp: PlaneInput, world: World, scratch: Solid[]): PlaneEvent {
    const turn = clamp(inp.turn + P.mx * 0.04, -1.4, 1.4);
    const climb = (inp.climb ? 1 : 0) - (inp.dive ? 1 : 0) - clamp(P.my * 0.04, -1.2, 1.2);
    P.mx *= 0.8; P.my *= 0.8;
    P.thr = clamp(P.thr + inp.thr * dt * 0.7, 0, 1);
    const target = P.thr * 110;
    P.speed += clamp(target - P.speed, -30 * dt, (P.ground ? 22 : 30) * dt);
    if (P.ground) {
        P.yaw -= turn * 1.1 * dt * clamp(P.speed / 25, 0.3, 1);
        P.pitch = P.speed > 48 ? clamp(P.pitch + climb * 0.6 * dt, 0, 0.35) : Math.max(0, P.pitch - dt);
        P.roll = lerp(P.roll, 0, Math.min(1, dt * 6));
    } else {
        P.yaw -= turn * 0.95 * dt;
        if (Math.abs(climb) > 0.05) P.pitch = clamp(P.pitch + climb * 0.75 * dt, -0.75, 0.7);
        else P.pitch = lerp(P.pitch, 0, Math.min(1, dt * 0.9));   // hands off: it levels out
        P.roll = lerp(P.roll, -turn * 0.75, Math.min(1, dt * 4));
        if (P.speed < 42) P.pitch = lerp(P.pitch, -0.6, Math.min(1, dt * (42 - P.speed) * 0.05));   // stalling: the nose drops
    }
    const cp = Math.cos(P.pitch);
    const prevY = P.y;
    P.x += Math.sin(P.yaw) * cp * P.speed * dt; P.y += Math.sin(P.pitch) * P.speed * dt; P.z += Math.cos(P.yaw) * cp * P.speed * dt;
    if (!P.ground && P.speed < 42) P.y -= (42 - P.speed) * 0.45 * dt;   // not enough lift
    // keep to the town: turn back at the edge, and a ceiling
    let ev: PlaneEvent = null;
    if (P.x < B.x0 - EDGE || P.x > B.x1 + EDGE || P.z < B.z0 - EDGE || P.z > B.z1 + EDGE) { P.yaw = angLerp(P.yaw, Math.atan2(B.cx - P.x, B.cz - P.z), Math.min(1, dt * 1.5)); ev = 'edge'; }
    P.x = clamp(P.x, B.x0 - WALL, B.x1 + WALL); P.z = clamp(P.z, B.z0 - WALL, B.z1 + WALL); P.y = Math.min(P.y, CEIL);
    // the ground: land gently, crash if you dive into it
    if (P.y <= PL_WHEEL) {
        const vy = (P.y - prevY) / dt;
        if (!P.ground && (P.pitch < -0.4 || vy < -38)) return 'crash';
        P.y = PL_WHEEL;
        if (!P.ground) ev = 'landed';
        P.ground = true; P.pitch = Math.max(0, P.pitch);
    } else if (P.ground && P.y > PL_WHEEL + 0.3) P.ground = false;
    if (P.speed > 20 && planeHitSolid(world, P.x, P.y, P.z, scratch)) return 'crash';
    return ev;
}

/** a bright colour for a player's plane, the same for them every time */
export const PLANE_COLORS = ['#e63946', '#3a86ff', '#ffbe0b', '#06d6a0', '#ff5fb4', '#8338ec', '#fb5607'];
export function planeColor(name: string): string {
    let h = 0;
    for (const c of String(name || '')) h = (h * 31 + c.charCodeAt(0)) | 0;
    return PLANE_COLORS[Math.abs(h) % PLANE_COLORS.length]!;
}
