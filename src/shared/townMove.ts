// What's inside a town movement payload (the server passes it on unread).
//
//   [count: u8] then count samples of 16 bytes:
//       [dt: u8, in 4 ms steps since the previous sample (0 for the first)]
//       [x: f32][y: f32][z: f32][yaw: i16, -32767..32767 = -PI..PI][st: u8, index into MOVE_STATES, +128 = holding the phone]
//   then the vehicle tail (7 bytes), which goes with the newest sample:
//       [veh: i16, -1 = on foot][seat: u8][spd: i16][pitch: i8][roll: i8]
//   pitch and roll are in hundredths of a radian (a plane's tilt; 0 for everything else).
//   (A 5-byte tail without pitch and roll is still read.)
//
// The samples are positions over the last quarter second, oldest first, so the other side can draw
// the real path and not a straight line between two points.

/** append only: the index is what goes over the wire */
export const MOVE_STATES = ['idle', 'walk', 'jump', 'fall', 'sit', 'drive', 'ride', 'dead', 'wave', 'dance', 'cheer', 'point', 'laugh', 'fly', 'swim', 'climb'] as const;
export type MoveState = (typeof MOVE_STATES)[number];

/** held: what's in their hand (0 nothing, 1 the phone), in the st byte's top bit */
export interface MoveSample { dt: number; x: number; y: number; z: number; yaw: number; st: MoveState; held?: number }
export interface MoveBatch { samples: MoveSample[]; veh: number; seat: number; spd: number; pitch?: number; roll?: number }

export const MAX_MOVE_SAMPLES = 5;
const SAMPLE = 16, TAIL = 7, OLD_TAIL = 5;
const tilt = (v: number | undefined) => Math.max(-127, Math.min(127, Math.round((v ?? 0) * 100)));

export function encodeMove(b: MoveBatch): Uint8Array {
    const n = Math.min(b.samples.length, MAX_MOVE_SAMPLES), samples = b.samples.slice(-n);
    const out = new Uint8Array(1 + n * SAMPLE + TAIL), v = new DataView(out.buffer);
    out[0] = n;
    let o = 1;
    for (let i = 0; i < n; i++) {
        const s = samples[i]!;
        out[o] = i === 0 ? 0 : Math.max(0, Math.min(255, Math.round(s.dt / 4)));
        v.setFloat32(o + 1, s.x, true); v.setFloat32(o + 5, s.y, true); v.setFloat32(o + 9, s.z, true);
        const yaw = Math.atan2(Math.sin(s.yaw), Math.cos(s.yaw));
        v.setInt16(o + 13, Math.round(yaw / Math.PI * 32767), true);
        out[o + 15] = Math.max(0, MOVE_STATES.indexOf(s.st)) | (s.held ? 128 : 0);
        o += SAMPLE;
    }
    v.setInt16(o, Math.max(-1, Math.min(32767, Math.round(b.veh))), true);
    out[o + 2] = b.seat & 255;
    v.setInt16(o + 3, Math.max(-32768, Math.min(32767, Math.round(b.spd))), true);
    v.setInt8(o + 5, tilt(b.pitch)); v.setInt8(o + 6, tilt(b.roll));
    return out;
}

/** null when the payload is malformed */
export function decodeMove(buf: Uint8Array): MoveBatch | null {
    const n = buf[0] ?? 0;
    const tail = buf.length - 1 - n * SAMPLE;
    if (n < 1 || n > MAX_MOVE_SAMPLES || (tail !== TAIL && tail !== OLD_TAIL)) return null;
    const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), samples: MoveSample[] = [];
    let o = 1;
    for (let i = 0; i < n; i++) {
        const x = v.getFloat32(o + 1, true), y = v.getFloat32(o + 5, true), z = v.getFloat32(o + 9, true);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
        const sb = buf[o + 15]!;
        samples.push({ dt: buf[o]! * 4, x, y, z, yaw: v.getInt16(o + 13, true) / 32767 * Math.PI, st: MOVE_STATES[sb & 127] ?? 'idle', held: sb >> 7 });
        o += SAMPLE;
    }
    const pitch = tail === TAIL ? v.getInt8(o + 5) / 100 : 0, roll = tail === TAIL ? v.getInt8(o + 6) / 100 : 0;
    return { samples, veh: v.getInt16(o, true), seat: buf[o + 2]!, spd: v.getInt16(o + 3, true), pitch, roll };
}
