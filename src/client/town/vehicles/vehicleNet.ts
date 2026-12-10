// What vehicles send online. Nothing here is sent per frame: positions ride in the normal batched movement
// payload (shared/townMove.ts), whose vehicle tail says which vehicle and seat the player is in.
//
// The vehicle number in the payload (veh):
//   -1          on foot
//   0, 1, 2     the town's parked cars
//   50          a plane (everyone flies their own)
//   99          the car the sender spawned
//   100 + n     the car spawned by the player whose binary-frame number is n (a passenger in someone's car)
//
// One-off town events (net.townEvent, to everyone):
//   { k: 'car', a: 'spawn', c: '#rrggbb', p: [x, y, z, yaw], m?: model }      I spawned a car (it replaces my old one);
//                                                                             m: a Wobble Kart car's id, else the town car
//   { k: 'car', a: 'park', v: veh, p: [x, y, z, yaw, speed, steer] }          I got out of car v: it rolls on from here
// And for a newcomer, from one player already in town:
//   { k: 'cars', t: [[x, y, z, yaw, speed, steer] x3], s: [[ownerId, '#rrggbb', x, y, z, yaw, model?], ...] }
// sent with net.dm by the smallest id among players with an account (the server drops a guest's DMs), or, when
// everyone is a guest, by the smallest id as a town event with `to: newcomerId` (everyone else ignores it).
// The server caps a DM at 1000 bytes, so a long list of spawned cars goes in several messages (only the first has t).

import type { Json } from '../../../shared/protocol';

export const VEH_NONE = -1;
export const TOWN_CARS = 3;
export const VEH_PLANE = 50;
export const VEH_OWN = 99;
export const VEH_SPAWNED = 100;

/** the colours you can spawn a car in (the old game's list) */
export const CAR_COLORS: readonly (readonly [string, string])[] = [['Red', '#e53935'], ['Blue', '#1e88e5'], ['Black', '#212121'], ['White', '#f5f5f5'], ['Yellow', '#fdd835'], ['Green', '#43a047']];

/** the town's parked cars: colour, x, z, yaw (one in each of three corner bays by the ring road) */
export const TOWN_CAR_SPOTS: readonly (readonly [string, number, number, number])[] = [['#e53935', 127, 35, Math.PI], ['#1e88e5', -63, 225, 0], ['#fdd835', 127, 225, 0]];

/** what a vehicle number points at */
export type VehRef =
    | { kind: 'none' }
    | { kind: 'town'; i: number }
    | { kind: 'plane' }
    /** the sender's own spawned car */
    | { kind: 'own' }
    /** the car spawned by the player with this frame number */
    | { kind: 'spawned'; n: number };

const NONE: VehRef = { kind: 'none' }, PLANE: VehRef = { kind: 'plane' }, OWN: VehRef = { kind: 'own' };
const TOWN: VehRef[] = Array.from({ length: TOWN_CARS }, (_, i) => ({ kind: 'town', i }));

/** read a vehicle number (no allocation for the common ones) */
export function parseVeh(v: number): VehRef {
    if (v >= 0 && v < TOWN_CARS) return TOWN[v]!;
    if (v === VEH_PLANE) return PLANE;
    if (v === VEH_OWN) return OWN;
    if (v >= VEH_SPAWNED && v < VEH_SPAWNED + 30000) return { kind: 'spawned', n: v - VEH_SPAWNED };
    return NONE;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
/** a kart car's id, as sent (cars.ts says which ones exist; an unknown one is drawn as the town car) */
const isModel = (v: unknown): v is string => typeof v === 'string' && /^[a-z]{2,16}$/.test(v);
const nums = (v: unknown, n: number): number[] | null => Array.isArray(v) && v.length === n && v.every(isNum) ? v as number[] : null;
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface CarPose { x: number; y: number; z: number; yaw: number; speed: number; steer: number }

export type VehEvent =
    | { a: 'spawn'; color: string; x: number; y: number; z: number; yaw: number; model?: string }
    | { a: 'park'; veh: number; pose: CarPose };

export function spawnEvent(color: string, x: number, y: number, z: number, yaw: number, model?: string | null): Json {
    const e: { [k: string]: Json } = { k: 'car', a: 'spawn', c: color, p: [r2(x), r2(y), r2(z), r3(yaw)] };
    if (model) e.m = model;
    return e;
}

export function parkEvent(veh: number, p: CarPose): Json {
    return { k: 'car', a: 'park', v: veh, p: [r2(p.x), r2(p.y), r2(p.z), r3(p.yaw), r2(p.speed), r3(p.steer)] };
}

/** a town event about cars, checked (null when it isn't one or it's malformed) */
export function readVehEvent(d: Json): VehEvent | null {
    if (!d || typeof d !== 'object' || Array.isArray(d) || d.k !== 'car') return null;
    if (d.a === 'spawn') {
        const p = nums(d.p, 4);
        if (!p || !isColor(d.c)) return null;
        const e: VehEvent = { a: 'spawn', color: d.c, x: p[0]!, y: p[1]!, z: p[2]!, yaw: p[3]! };
        if (isModel(d.m)) e.model = d.m;
        return e;
    }
    if (d.a === 'park') {
        const p = nums(d.p, 6);
        if (!p || !isNum(d.v)) return null;
        return { a: 'park', veh: d.v, pose: { x: p[0]!, y: p[1]!, z: p[2]!, yaw: p[3]!, speed: p[4]!, steer: p[5]! } };
    }
    return null;
}

export interface SpawnedCarState { owner: string; color: string; x: number; y: number; z: number; yaw: number; model?: string | null }
export interface CarsState { town: CarPose[]; spawned: SpawnedCarState[] }

const spawnedEntry = (c: SpawnedCarState): Json[] => {
    const e: Json[] = [c.owner, c.color, r2(c.x), r2(c.y), r2(c.z), r3(c.yaw)];
    if (c.model) e.push(c.model);
    return e;
};

export function carsMessage(s: CarsState): Json {
    return {
        k: 'cars',
        t: s.town.map((p) => [r2(p.x), r2(p.y), r2(p.z), r3(p.yaw), r2(p.speed), r3(p.steer)]),
        s: s.spawned.map(spawnedEntry),
    };
}

/** the same as carsMessage, split so each message's JSON stays under maxBytes (the server's DM cap is 1000) */
export function carsMessages(s: CarsState, maxBytes = 950, to?: string): Json[] {
    const out: Json[] = [];
    const head = carsMessage({ town: s.town, spawned: [] }) as { k: string; t: Json[]; s: Json[]; to?: string };
    if (to) head.to = to;
    let cur = head;
    for (const c of s.spawned) {
        const e = spawnedEntry(c);
        if (cur.s.length && JSON.stringify(cur).length + JSON.stringify(e).length + 1 > maxBytes) {
            out.push(cur);
            cur = { k: 'cars', t: [], s: [] };
            if (to) cur.to = to;
        }
        cur.s.push(e);
    }
    out.push(cur);
    return out;
}

/** the state a newcomer is sent, checked (null when it isn't one); bad entries are dropped */
export function readCarsMessage(d: Json, myId?: string): CarsState | null {
    if (!d || typeof d !== 'object' || Array.isArray(d) || d.k !== 'cars' || !Array.isArray(d.t) || !Array.isArray(d.s)) return null;
    if (d.to !== undefined && d.to !== myId) return null;
    const town: CarPose[] = [];
    for (const e of d.t.slice(0, TOWN_CARS)) {
        const p = nums(e, 6);
        if (!p) return null;
        town.push({ x: p[0]!, y: p[1]!, z: p[2]!, yaw: p[3]!, speed: p[4]!, steer: p[5]! });
    }
    const spawned: SpawnedCarState[] = [];
    for (const e of d.s.slice(0, 100)) {
        if (!Array.isArray(e) || (e.length !== 6 && e.length !== 7) || typeof e[0] !== 'string' || !isColor(e[1])) continue;
        const p = nums(e.slice(2, 6), 4);
        if (!p) continue;
        const sc: SpawnedCarState = { owner: e[0], color: e[1], x: p[0]!, y: p[1]!, z: p[2]!, yaw: p[3]! };
        if (isModel(e[6])) sc.model = e[6];
        spawned.push(sc);
    }
    return { town, spawned };
}

/**
 * Who tells a newcomer about the cars, worked out the same way by everyone already here: the smallest id among
 * players with an account sends a DM; when everyone is a guest (guests can't DM), the smallest id sends a town
 * event addressed to the newcomer. Returns how I should send it, or null when it isn't my job.
 */
export function stateSender(me: { id: string; guest: boolean }, others: Iterable<{ id: string; guest: boolean }>, newcomer: string): 'dm' | 'tev' | null {
    if (me.id === newcomer) return null;
    let minAll = me.id, minAcct = me.guest ? null : me.id;
    for (const p of others) {
        if (p.id === newcomer) continue;
        if (p.id < minAll) minAll = p.id;
        if (!p.guest && (minAcct === null || p.id < minAcct)) minAcct = p.id;
    }
    if (minAcct !== null) return minAcct === me.id ? 'dm' : null;
    return minAll === me.id ? 'tev' : null;
}
