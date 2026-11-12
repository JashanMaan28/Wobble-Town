// What goes over the mesh. Plane states are small binary frames sent unreliable up to 30 times a second; everything
// else is a little JSON event sent reliable. Planes are numbered by their roster index on every screen.
//
//   binary  [0x57][n][time ms u32] + n × 27 bytes: i, x y z (f32), yaw pitch roll (i16), speed (u16),
//           hp, flags, boost, heat, lock target, lock progress (u8)
//   h     { k: 'h', t, d, by }              plane `by` hit plane `t` for `d` damage (only t's owner applies it)
//   x     { k: 'x', i, by, p }              plane i was shot down by `by` (-1: crashed) at p (from i's owner)
//   r     { k: 'r', i }                     plane i is back in the air (from its owner)
//   m     { k: 'm', id, i, t, p, v }        plane i fired missile `id` at plane t from p with velocity v
//   md    { k: 'md', id }                   the target's owner: flares fooled missile `id`, it flies on dumb
//   mx    { k: 'mx', id, p }                the target's owner: missile `id` hit at p
//   fl    { k: 'fl', i }                    plane i dropped flares
//   rg    { k: 'rg', r }                    a ring was flown through (it's gone for a few seconds)
//   over  { k: 'over', rows, sc }           the sim: the match is over; rows = [i, kills, deaths]
//   snap  { k: 'snap', c, sc, e, rg, over } the sim to a new watcher: the clock, scores, [kills, deaths, alive, left]
//                                           per plane, the rings that are gone, the results if it's over

import type { Json } from '../../../shared/protocol';
import type { PlaneState } from './remote';

export const STATE_TAG = 0x57;
const HEAD = 6, PER = 27;
const ANG = 10000;

const i16 = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v)));
const u8 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** pack plane states into one frame; `tMs` = the sender's clock in ms */
export function encodeStates(list: readonly PlaneState[], tMs: number): Uint8Array {
    const n = Math.min(255, list.length), buf = new Uint8Array(HEAD + n * PER), dv = new DataView(buf.buffer);
    dv.setUint8(0, STATE_TAG); dv.setUint8(1, n); dv.setUint32(2, Math.max(0, Math.floor(tMs)) >>> 0);
    for (let k = 0; k < n; k++) {
        const s = list[k]!, o = HEAD + k * PER;
        dv.setUint8(o, s.i);
        dv.setFloat32(o + 1, s.x); dv.setFloat32(o + 5, s.y); dv.setFloat32(o + 9, s.z);
        dv.setInt16(o + 13, i16(wrap(s.yaw) * ANG)); dv.setInt16(o + 15, i16(s.pitch * ANG)); dv.setInt16(o + 17, i16(s.roll * ANG));
        dv.setUint16(o + 19, Math.max(0, Math.min(65535, Math.round(s.speed * 10))));
        dv.setUint8(o + 21, u8(s.hp)); dv.setUint8(o + 22, s.flags & 255);
        dv.setUint8(o + 23, u8(s.boost * 255)); dv.setUint8(o + 24, u8(s.heat * 255));
        dv.setUint8(o + 25, s.lock < 0 ? 255 : u8(s.lock)); dv.setUint8(o + 26, u8(s.lockT * 255));
    }
    return buf;
}

/** unpack a state frame (null if it isn't one); `t` comes back in seconds */
export function decodeStates(u: Uint8Array): PlaneState[] | null {
    if (u.byteLength < HEAD || u[0] !== STATE_TAG) return null;
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), n = dv.getUint8(1), t = dv.getUint32(2) / 1000;
    if (u.byteLength < HEAD + n * PER) return null;
    const out: PlaneState[] = [];
    for (let k = 0; k < n; k++) {
        const o = HEAD + k * PER;
        const s: PlaneState = {
            i: dv.getUint8(o), t,
            x: dv.getFloat32(o + 1), y: dv.getFloat32(o + 5), z: dv.getFloat32(o + 9),
            yaw: dv.getInt16(o + 13) / ANG, pitch: dv.getInt16(o + 15) / ANG, roll: dv.getInt16(o + 17) / ANG,
            speed: dv.getUint16(o + 19) / 10, hp: dv.getUint8(o + 21), flags: dv.getUint8(o + 22),
            boost: dv.getUint8(o + 23) / 255, heat: dv.getUint8(o + 24) / 255,
            lock: dv.getUint8(o + 25) === 255 ? -1 : dv.getUint8(o + 25), lockT: dv.getUint8(o + 26) / 255,
        };
        if (![s.x, s.y, s.z].every(Number.isFinite)) continue;
        out.push(s);
    }
    return out;
}

export type V3a = [number, number, number];
export type ResultRow = [number, number, number];
export type WingsMsg =
    | { k: 'h'; t: number; d: number; by: number }
    | { k: 'x'; i: number; by: number; p: V3a }
    | { k: 'r'; i: number }
    | { k: 'm'; id: string; i: number; t: number; p: V3a; v: V3a }
    | { k: 'md'; id: string }
    | { k: 'mx'; id: string; p: V3a }
    | { k: 'fl'; i: number }
    | { k: 'rg'; r: number }
    | { k: 'over'; rows: ResultRow[]; sc: [number, number] }
    | { k: 'snap'; c: number; sc: [number, number]; e: [number, number, number, number][]; rg: number[]; over: ResultRow[] | null };

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const int = (v: unknown): v is number => num(v) && Math.abs(v) < 1e6;
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 64;
const isV3 = (v: unknown): v is V3a => Array.isArray(v) && v.length === 3 && v.every(num);
const row = (v: unknown): v is ResultRow => Array.isArray(v) && v.length === 3 && v.every(int);
const pair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(int);

/** check a message from another screen (nothing in it is trusted) */
export function parseMsg(d: Json | Uint8Array): WingsMsg | null {
    if (!d || typeof d !== 'object' || Array.isArray(d) || d instanceof Uint8Array) return null;
    const m = d as Record<string, Json>;
    switch (m.k) {
        case 'h': return int(m.t) && num(m.d) && int(m.by) ? { k: 'h', t: m.t | 0, d: m.d, by: m.by | 0 } : null;
        case 'x': return int(m.i) && int(m.by) && isV3(m.p) ? { k: 'x', i: m.i | 0, by: m.by | 0, p: m.p } : null;
        case 'r': return int(m.i) ? { k: 'r', i: m.i | 0 } : null;
        case 'm': return str(m.id) && int(m.i) && int(m.t) && isV3(m.p) && isV3(m.v) ? { k: 'm', id: m.id, i: m.i | 0, t: m.t | 0, p: m.p, v: m.v } : null;
        case 'md': return str(m.id) ? { k: 'md', id: m.id } : null;
        case 'mx': return str(m.id) && isV3(m.p) ? { k: 'mx', id: m.id, p: m.p } : null;
        case 'fl': return int(m.i) ? { k: 'fl', i: m.i | 0 } : null;
        case 'rg': return int(m.r) ? { k: 'rg', r: m.r | 0 } : null;
        case 'over': return Array.isArray(m.rows) && m.rows.length <= 64 && m.rows.every(row) && pair(m.sc) ? { k: 'over', rows: m.rows as ResultRow[], sc: m.sc as [number, number] } : null;
        case 'snap': {
            if (!num(m.c) || !pair(m.sc) || !Array.isArray(m.e) || m.e.length > 64 || !Array.isArray(m.rg)) return null;
            const e = m.e.filter((x): x is [number, number, number, number] => Array.isArray(x) && x.length === 4 && x.every(int));
            const over = Array.isArray(m.over) && m.over.every(row) ? m.over as ResultRow[] : null;
            return { k: 'snap', c: m.c, sc: m.sc as [number, number], e, rg: m.rg.filter(int), over };
        }
        default: return null;
    }
}

export const r1 = (v: number): number => Math.round(v * 10) / 10;
export const v3 = (v: { x: number; y: number; z: number }): V3a => [r1(v.x), r1(v.y), r1(v.z)];
