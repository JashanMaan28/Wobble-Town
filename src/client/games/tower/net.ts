// Where a climber is, over the mesh: one small binary frame, sent unreliably about 15 times a second. Positions are
// floats (the tower is hundreds of studs tall); the counter lets a receiver drop a frame that arrives after a newer one.

export interface ClimbState {
    x: number; y: number; z: number;
    yaw: number;
    /** 0 idle, 1 walk, 2 jump, 3 fall, 4 climb, 5 dead */
    anim: number;
    /** ground speed (for the walk) */
    sp: number;
    /** the round this is from (old rounds' frames are ignored) */
    round: number;
}

export const STATE_TAG = 0xb7;
const SIZE = 22;
export const ANIMS = ['idle', 'walk', 'jump', 'fall', 'climb', 'dead'] as const;

export function encodeState(seq: number, s: ClimbState): Uint8Array {
    const buf = new Uint8Array(SIZE), d = new DataView(buf.buffer);
    d.setUint8(0, STATE_TAG);
    d.setUint16(1, seq & 0xffff);
    d.setFloat32(3, s.x); d.setFloat32(7, s.y); d.setFloat32(11, s.z);
    d.setInt16(15, Math.round(Math.atan2(Math.sin(s.yaw), Math.cos(s.yaw)) * 10000));
    d.setUint8(17, Math.max(0, Math.min(5, s.anim | 0)));
    d.setUint8(18, Math.max(0, Math.min(255, Math.round(s.sp * 8))));
    d.setUint16(19, s.round & 0xffff);
    d.setUint8(21, 0);
    return buf;
}

export function decodeState(buf: Uint8Array): { seq: number; s: ClimbState } | null {
    if (buf.length < SIZE || buf[0] !== STATE_TAG) return null;
    const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const s: ClimbState = {
        x: d.getFloat32(3), y: d.getFloat32(7), z: d.getFloat32(11),
        yaw: d.getInt16(15) / 10000, anim: d.getUint8(17), sp: d.getUint8(18) / 8, round: d.getUint16(19),
    };
    if (![s.x, s.y, s.z].every(Number.isFinite) || Math.abs(s.x) > 500 || Math.abs(s.z) > 500 || s.y < -50 || s.y > 5000) return null;
    return { seq: d.getUint16(1), s };
}

/** seq a is newer than b (the counter wraps) */
export const newer = (a: number, b: number): boolean => ((a - b) & 0xffff) !== 0 && ((a - b) & 0xffff) < 0x8000;
