// How the plane flies, ported number for number from the old game (plStep): throttle up to 110, take off past 48
// with Space, bank into turns, level out hands-off, stall below 42, turn back at the edge of town, land gently or
// crash. No three.js here, so it runs in the unit tests.

import { angLerp, clamp, lerp } from '../../engine/math';
import type { Solid, World } from '../../engine/world';

/** the airfield north of the shops: the runway from X0 to X1 along z = Z, the parked plane at PARK */
export const AIRFIELD = { x0: -230, x1: 210, z: -140, parkX: -205, parkZ: -140 } as const;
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
    p.x = AIRFIELD.parkX; p.y = PL_WHEEL; p.z = AIRFIELD.parkZ; p.yaw = Math.PI / 2; p.pitch = 0; p.roll = 0;
    p.speed = 0; p.thr = 0; p.ground = true; p.mx = 0; p.my = 0;
    return p;
}

/** the edge: past this the plane turns itself back; and the hard walls and the ceiling */
const EDGE = 265, WALL = 283, CEIL = 360;

/** a tall box the plane flies into */
export function planeHitSolid(world: World, x: number, y: number, z: number, scratch: Solid[]): Solid | null {
    world.query(x - 2, z - 2, x + 2, z + 2, scratch);
    for (const s of scratch) if (x > s.x0 - 1.5 && x < s.x1 + 1.5 && z > s.z0 - 1.5 && z < s.z1 + 1.5 && y - PL_WHEEL + 0.6 < s.y1 && y + 1 > s.y0 && s.y1 > 3.5) return s;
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
    if (Math.abs(P.x) > EDGE || Math.abs(P.z) > EDGE) { P.yaw = angLerp(P.yaw, Math.atan2(-P.x, -P.z), Math.min(1, dt * 1.5)); ev = 'edge'; }
    P.x = clamp(P.x, -WALL, WALL); P.z = clamp(P.z, -WALL, WALL); P.y = Math.min(P.y, CEIL);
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
