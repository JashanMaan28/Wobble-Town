// How the bots get about: a graph of the room centres and doorways (four nodes round the booth in the atrium),
// and the hiding spots: places a body fits, reachable in a straight line from a room node, sorted into
// against a wall, low (under something) and in the open. Needs the World and the ColorBoxes, no three.js meshes.

import type { Solid, World } from '../../engine/world';
import type { ColorBoxes } from './boxes';
import { S } from './constants';
import { roomAt, type Room } from './map';

export interface NavNode { x: number; z: number; n: number[]; room: number }
export interface Nav { N: NavNode[]; rn: number[][] }
export type SpotKind = 'wall' | 'low' | 'open';
export interface Spot { x: number; z: number; yaw: number; node: number; room: number; kind: SpotKind }

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export function buildNav(rooms: Room[]): Nav {
    const N: NavNode[] = [];
    const add = (x: number, z: number, room: number) => { N.push({ x: x * S, z: z * S, n: [], room }); return N.length - 1; };
    const link = (a: number, b: number) => { N[a]!.n.push(b); N[b]!.n.push(a); };
    const rn: number[][] = [];
    for (const m of rooms) rn[m.i] = m.i === 4 ? [add(0, -14, 4), add(18, 2.5, 4), add(0, 19, 4), add(-18, 2.5, 4)] : [add(m.cx, m.cz, m.i)];
    const a = rn[4]!;
    link(a[0]!, a[1]!); link(a[1]!, a[2]!); link(a[2]!, a[3]!); link(a[3]!, a[0]!);
    const toward = (room: number, side: 'N' | 'E' | 'S' | 'W') => room === 4 ? a[{ N: 0, E: 1, S: 2, W: 3 }[side]]! : rn[room]![0]!;
    for (const m of rooms) {
        if (m.c < 2) { const d = add(m.x1, m.cz, -1); link(d, toward(m.i, 'E')); link(d, toward(m.i + 1, 'W')); }
        if (m.r < 2) { const d = add(m.cx, m.z1, -1); link(d, toward(m.i, 'S')); link(d, toward(m.i + 3, 'N')); }
    }
    return { N, rn };
}

/** the nodes from `from` to `to` (breadth first), [] when there's no way */
export function navPath(nav: Nav, from: number, to: number): number[] {
    const prev = new Map<number, number>([[from, -1]]), q = [from];
    while (q.length) { const a = q.shift()!; if (a === to) break; for (const b of nav.N[a]!.n) if (!prev.has(b)) { prev.set(b, a); q.push(b); } }
    if (!prev.has(to)) return [];
    const out: number[] = [];
    for (let a = to; a !== -1; a = prev.get(a)!) out.unshift(a);
    return out;
}

const QL: Solid[] = [];
/** can a body stand here? (no solid from the ankles to the head) */
export function isFree(world: World, x: number, z: number, r = 1.1): boolean {
    world.query(x - r, z - r, x + r, z + r, QL);
    for (const s of QL) {
        if (s.y1 < 0.4 || s.y0 > 5.3) continue;
        const px = Math.max(s.x0, Math.min(s.x1, x)), pz = Math.max(s.z0, Math.min(s.z1, z));
        if (Math.hypot(x - px, z - pz) < r) return false;
    }
    return true;
}

/** a straight walk from a to b that doesn't bump into anything */
export function isClear(world: World, ax: number, az: number, bx: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 0.7));
    for (let i = 0; i <= n; i++) if (!isFree(world, lerp(ax, bx, i / n), lerp(az, bz, i / n), 1.15)) return false;
    return true;
}

/** the room node nearest to (x, z) that can be walked to in a straight line (else just the nearest) */
export function nearNode(world: World, nav: Nav, x: number, z: number): number {
    const room = roomAt(x, z), N = nav.N;
    let best = -1, bd = 1e9;
    for (const i of nav.rn[room] ?? []) { const d = Math.hypot(N[i]!.x - x, N[i]!.z - z); if (d < bd && isClear(world, x, z, N[i]!.x, N[i]!.z)) { bd = d; best = i; } }
    if (best < 0) for (const i of nav.rn[room] ?? []) { const d = Math.hypot(N[i]!.x - x, N[i]!.z - z); if (d < bd) { bd = d; best = i; } }
    return best;
}

/** hiding spots for the bots: places a body fits, reachable in a straight line from a room node */
export function makeSpots(world: World, boxes: ColorBoxes, rooms: Room[], nav: Nav, rnd: () => number = Math.random): Spot[] {
    const out: Spot[] = [], o = { x: 0, y: 0, z: 0 }, d = { x: 0, y: 0, z: 0 }, N = nav.N;
    for (const m of rooms) for (let x = m.x0 + 2; x <= m.x1 - 2; x += 2.5) for (let z = m.z0 + 2; z <= m.z1 - 2; z += 2.5) {
        if (m.i === 4 && x > -9 && x < 9 && z > -6 && z < 11) continue;      // not in or around the booth
        const ax = x * S, az = z * S;
        if (!isFree(world, ax, az, 1.1)) continue;
        const node = nav.rn[m.i]!.find((i) => isClear(world, N[i]!.x, N[i]!.z, ax, az));
        if (node === undefined) continue;
        let bt = 9, ba = 0;
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; o.x = ax; o.y = 2.6; o.z = az; d.x = Math.sin(a); d.y = 0; d.z = Math.cos(a); const h = boxes.ray(o, d, 4); if (h && h.t < bt) { bt = h.t; ba = a; } }
        if (bt <= 2.4) {
            const px = ax + Math.sin(ba) * (bt - 1.06), pz = az + Math.cos(ba) * (bt - 1.06);
            o.x = px; o.y = 4.9; o.z = pz; d.x = Math.sin(ba); d.y = 0; d.z = Math.cos(ba); const hi = boxes.ray(o, d, 2);
            if (!isFree(world, px, pz, 1.0)) continue;
            out.push({ x: px, z: pz, yaw: ba + Math.PI, node, room: m.i, kind: hi ? 'wall' : 'low' });
        } else out.push({ x: ax, z: az, yaw: Math.floor(rnd() * 4) * Math.PI / 2, node, room: m.i, kind: 'open' });
    }
    return out;
}
