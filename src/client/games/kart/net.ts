// What goes over the mesh. Kart states are small binary frames sent unreliable up to 30 times a second;
// everything else is a little JSON event sent reliable.
//
//   binary  [1][n][time ms u32] + n × 33 bytes: ridx, x y z (f32), heading, speed, vx, vz, vy (i16),
//           flags, drift dir (u8/i8), tier + car << 2 (u8), progress (f32), lap (i8), track point (u16)
//   oil     { k: 'oil', id, p: [x, y, z], i }         someone dropped an oil slick
//   orb     { k: 'orb', id, p, v, i, o }              someone fired an orb (o = their kart)
//   hz      { k: 'hz', id }                           an oil slick or orb hit a kart and is gone
//   box     { k: 'box', b }                           an item box was taken
//   fin     { k: 'fin', i, t }                        kart i finished at race time t
//   over    { k: 'over' }                             the sim: the race is over, results for everyone
//   snap    { k: 'snap', fin, left, box, oil, orb, over }   the sim to a new watcher: what isn't in the stream

import type { Json } from '../../../shared/protocol';
import type { KartState } from './remote';

export const STATE_FRAME = 1;
const PER = 33, HEAD = 6;

const wrapAng = (h: number) => Math.atan2(Math.sin(h), Math.cos(h));
const i16 = (v: number, s: number) => Math.max(-32768, Math.min(32767, Math.round(v * s)));

/** pack kart states into one binary frame; `tMs` = the sender's clock in ms */
export function encodeStates(list: KartState[], tMs: number): Uint8Array {
    const n = Math.min(255, list.length), buf = new ArrayBuffer(HEAD + n * PER), dv = new DataView(buf);
    dv.setUint8(0, STATE_FRAME); dv.setUint8(1, n); dv.setUint32(2, Math.floor(tMs) >>> 0);
    for (let i = 0; i < n; i++) {
        const s = list[i], o = HEAD + i * PER;
        dv.setUint8(o, s.ridx);
        dv.setFloat32(o + 1, s.x); dv.setFloat32(o + 5, s.y); dv.setFloat32(o + 9, s.z);
        dv.setInt16(o + 13, i16(wrapAng(s.h), 10000));
        dv.setInt16(o + 15, i16(s.speed, 100)); dv.setInt16(o + 17, i16(s.vx, 100)); dv.setInt16(o + 19, i16(s.vz, 100)); dv.setInt16(o + 21, i16(s.vy, 100));
        dv.setUint8(o + 23, s.flags & 255); dv.setInt8(o + 24, Math.sign(s.driftDir)); dv.setUint8(o + 25, (s.tier & 3) | (((s.car ?? 0) & 63) << 2));
        dv.setFloat32(o + 26, s.progress); dv.setInt8(o + 30, Math.max(-128, Math.min(127, s.lap))); dv.setUint16(o + 31, s.idx);
    }
    return new Uint8Array(buf);
}

/** unpack a state frame (null if it isn't one); `t` comes back in seconds */
export function decodeStates(u: Uint8Array): KartState[] | null {
    if (u.byteLength < HEAD || u[0] !== STATE_FRAME) return null;
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), n = dv.getUint8(1), t = dv.getUint32(2) / 1000;
    if (u.byteLength < HEAD + n * PER) return null;
    const out: KartState[] = [];
    for (let i = 0; i < n; i++) {
        const o = HEAD + i * PER;
        out.push({
            ridx: dv.getUint8(o), t,
            x: dv.getFloat32(o + 1), y: dv.getFloat32(o + 5), z: dv.getFloat32(o + 9),
            h: dv.getInt16(o + 13) / 10000, speed: dv.getInt16(o + 15) / 100, vx: dv.getInt16(o + 17) / 100, vz: dv.getInt16(o + 19) / 100, vy: dv.getInt16(o + 21) / 100,
            flags: dv.getUint8(o + 23), driftDir: dv.getInt8(o + 24), tier: dv.getUint8(o + 25) & 3, car: dv.getUint8(o + 25) >> 2,
            progress: dv.getFloat32(o + 26), lap: dv.getInt8(o + 30), idx: dv.getUint16(o + 31),
        });
    }
    return out;
}

export type V3a = [number, number, number];
export type KartMsg =
    | { k: 'oil'; id: string; p: V3a; i: number }
    | { k: 'orb'; id: string; p: V3a; v: V3a; i: number; o: number }
    | { k: 'hz'; id: string }
    | { k: 'box'; b: number }
    | { k: 'fin'; i: number; t: number }
    | { k: 'over' }
    | { k: 'snap'; fin: [number, number][]; left: number[]; box: number[]; oil: { id: string; p: V3a; i: number; life: number }[]; orb: { id: string; p: V3a; v: V3a; i: number; o: number }[]; over: boolean };

const isV3 = (v: unknown): v is V3a => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown): v is string => typeof v === 'string' && v.length < 64;

/** check a message from another screen (nothing in it is trusted) */
export function parseMsg(d: Json | Uint8Array): KartMsg | null {
    if (!d || typeof d !== 'object' || Array.isArray(d) || d instanceof Uint8Array) return null;
    const m = d as Record<string, Json>;
    switch (m.k) {
        case 'oil': return str(m.id) && isV3(m.p) && num(m.i) ? { k: 'oil', id: m.id, p: m.p, i: m.i | 0 } : null;
        case 'orb': return str(m.id) && isV3(m.p) && isV3(m.v) && num(m.i) && num(m.o) ? { k: 'orb', id: m.id, p: m.p, v: m.v, i: m.i | 0, o: m.o | 0 } : null;
        case 'hz': return str(m.id) ? { k: 'hz', id: m.id } : null;
        case 'box': return num(m.b) ? { k: 'box', b: m.b | 0 } : null;
        case 'fin': return num(m.i) && num(m.t) ? { k: 'fin', i: m.i | 0, t: m.t } : null;
        case 'over': return { k: 'over' };
        case 'snap': {
            const arr = (v: Json | undefined): Json[] => (Array.isArray(v) ? v.slice(0, 256) : []);   // no snapshot needs more; the rest is ignored
            return {
                k: 'snap',
                fin: arr(m.fin).filter((f): f is [number, number] => Array.isArray(f) && num(f[0]) && num(f[1])).map((f) => [f[0] | 0, f[1]]),
                left: arr(m.left).filter(num).map((x) => x | 0),
                box: arr(m.box).filter(num).map((x) => x | 0),
                oil: arr(m.oil).filter((o): o is { id: string; p: V3a; i: number; life: number } => !!o && typeof o === 'object' && !Array.isArray(o) && str(o.id) && isV3(o.p) && num(o.i) && num(o.life)),
                orb: arr(m.orb).filter((o): o is { id: string; p: V3a; v: V3a; i: number; o: number } => !!o && typeof o === 'object' && !Array.isArray(o) && str(o.id) && isV3(o.p) && isV3(o.v) && num(o.i) && num(o.o)),
                over: m.over === true,
            };
        }
        default: return null;
    }
}

export const r2 = (v: number): number => Math.round(v * 100) / 100;
export const v3 = (v: { x: number; y: number; z: number }): V3a => [r2(v.x), r2(v.y), r2(v.z)];
