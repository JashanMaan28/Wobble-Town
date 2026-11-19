// One plane and how it flies (the old wgFly): throttle eases the speed between slowest and fastest, Shift burns
// boost, A/D (or the mouse) turn, pitch holds where you put it and eases back to level when you let go, the ceiling
// pushes the nose down, past the edge of the battle area the plane turns itself back, and the ground kills.

import * as THREE from 'three';
import { angLerp, clamp, lerp } from '../../engine/math';
import { WG_BOOST, WG_CEIL, WG_HP, WG_MAX, WG_MIN, WG_R, WG_SPEED } from './constants';
import type { RemotePlane } from './remote';

/** a bot's memory: when it next picks a target, who, how long the burst lasts; `hold` = just fly straight on (tests) */
export interface BotMem { t: number; target: Plane | null; burst: number; hold?: boolean }

export interface Plane {
    /** the roster index: every screen numbers the planes the same */
    i: number;
    id: string;
    name: string;
    team: number;
    human: boolean;
    /** the player at this screen flies it */
    mine: boolean;
    /** this screen simulates it (mine, or a bot while I'm the sim) */
    local: boolean;
    /** the paint */
    color: string;
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    yaw: number; pitch: number; roll: number;
    speed: number;
    /** throttle 0..1 */
    thr: number;
    hp: number;
    alive: boolean;
    respawnT: number;
    /** spawn protection (s) */
    invT: number;
    /** boost tank 0..1 */
    boost: number;
    /** gun heat 0..1 */
    heat: number;
    overheat: boolean;
    fireCd: number;
    gunSide: number;
    misCd: number;
    flareCd: number;
    flaresT: number;
    firing: boolean;
    boosting: boolean;
    /** who the nose is on, and how far the lock has built (1 = locked) */
    lockC: Plane | null;
    lockT: number;
    kills: number;
    deaths: number;
    /** roster index of whoever hit it last (-1 = nobody), so flying into a mountain under fire is their kill */
    lastHitBy: number;
    /** the player left the match */
    left: boolean;
    bot: BotMem;
    /** other screens' planes: their updates */
    remote: RemotePlane | null;
}

export function makePlane(a: { i: number; id: string; name: string; team: number; human: boolean; mine: boolean; local: boolean; color: string }): Plane {
    return {
        ...a, pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, speed: WG_SPEED, thr: 0.5, hp: WG_HP, alive: true, respawnT: 0, invT: 0,
        boost: 1, heat: 0, overheat: false, fireCd: 0, gunSide: 1, misCd: 2, flareCd: 0, flaresT: 0, firing: false, boosting: false,
        lockC: null, lockT: 0, kills: 0, deaths: 0, lastHitBy: -1, left: false, bot: { t: 0, target: null, burst: 0 }, remote: null,
    };
}

/** the way a plane points: yaw about y (0 = +z), pitch up = + */
export function fwd(yaw: number, pitch: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
}

const _f = new THREE.Vector3();

/**
 * One step of flying. turn: + = right; pitchIn: + = nose up; thrIn: + = more throttle.
 * Returns 'crash' when it hit the ground (the caller decides what that means), 'edge' when it's past the edge and turning back.
 */
export function fly(e: Plane, dt: number, turn: number, pitchIn: number, thrIn: number, boost: boolean, height: (x: number, z: number) => number): 'crash' | 'edge' | null {
    e.thr = clamp(e.thr + thrIn * dt * 0.8, 0, 1);
    e.boosting = boost && e.boost > 0.02;
    e.boost = clamp(e.boost + (e.boosting ? -0.35 : 0.12) * dt, 0, 1);
    const target = e.boosting ? WG_BOOST : lerp(WG_MIN, WG_MAX, e.thr);
    e.speed += clamp(target - e.speed, -60 * dt, 90 * dt);
    const tk = e.boosting ? 0.7 : 1;
    e.yaw -= turn * 1.15 * tk * dt;
    if (Math.abs(pitchIn) > 0.03) e.pitch = clamp(e.pitch + pitchIn * 1.25 * tk * dt, -1.25, 1.25);
    else e.pitch = lerp(e.pitch, 0, Math.min(1, dt * 0.5));
    e.roll = lerp(e.roll, -turn * 0.9, Math.min(1, dt * 5));
    fwd(e.yaw, e.pitch, _f);
    e.vel.copy(_f).multiplyScalar(e.speed);
    e.pos.addScaledVector(e.vel, dt);
    if (e.pos.y > WG_CEIL) { e.pos.y = WG_CEIL; e.pitch = Math.min(e.pitch, -0.05); }
    // out past the edge: the plane turns itself back
    let ev: 'edge' | null = null;
    const dx = e.pos.x, dz = e.pos.z, d = Math.hypot(dx, dz);
    if (d > WG_R) { e.yaw = angLerp(e.yaw, Math.atan2(-dx, -dz), Math.min(1, dt * 1.6)); ev = 'edge'; }
    if (e.pos.y < height(e.pos.x, e.pos.z) + 2.5) return 'crash';
    return ev;
}

/** a fresh start for a plane: full health, boost, no lock, spawn protection */
export function resetPlane(e: Plane): void {
    e.speed = WG_SPEED; e.thr = 0.5; e.pitch = 0; e.roll = 0;
    e.hp = WG_HP; e.alive = true; e.invT = 2.5; e.boost = 1; e.heat = 0; e.overheat = false; e.lockC = null; e.lockT = 0; e.lastHitBy = -1;
}
