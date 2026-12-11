// What goes over the mesh, besides JSON events: each player's own state 15 times a second (unreliable), and
// the creatures from whoever simulates the match 10 times a second (unreliable). Small binary frames.

export const P_TAG = 0xd1, M_TAG = 0xd2, W_TAG = 0xd3;

export interface PState { x: number; y: number; z: number; yaw: number; pitch: number; held: number; sneak: boolean; swing: boolean; fly: boolean }

export function encodeP(s: PState): Uint8Array {
    const b = new Uint8Array(24), d = new DataView(b.buffer);
    d.setUint8(0, P_TAG);
    d.setFloat32(1, s.x); d.setFloat32(5, s.y); d.setFloat32(9, s.z); d.setFloat32(13, s.yaw); d.setFloat32(17, s.pitch);
    d.setUint16(21, s.held);
    d.setUint8(23, (s.sneak ? 1 : 0) | (s.swing ? 2 : 0) | (s.fly ? 4 : 0));
    return b;
}

export function decodeP(b: Uint8Array): PState | null {
    if (b.length < 24 || b[0] !== P_TAG) return null;
    const d = new DataView(b.buffer, b.byteOffset, b.byteLength), f = d.getUint8(23);
    const s = { x: d.getFloat32(1), y: d.getFloat32(5), z: d.getFloat32(9), yaw: d.getFloat32(13), pitch: d.getFloat32(17), held: d.getUint16(21), sneak: !!(f & 1), swing: !!(f & 2), fly: !!(f & 4) };
    return [s.x, s.y, s.z, s.yaw, s.pitch].every(Number.isFinite) ? s : null;
}

export interface MState { id: number; kind: 0 | 1; col: number; hurt: boolean; x: number; y: number; z: number; yaw: number; melt: number; air: boolean }
const M_SIZE = 19;

export function encodeM(list: readonly MState[]): Uint8Array {
    const n = Math.min(255, list.length), b = new Uint8Array(2 + n * M_SIZE), d = new DataView(b.buffer);
    d.setUint8(0, M_TAG); d.setUint8(1, n);
    for (let q = 0; q < n; q++) {
        const m = list[q]!, o = 2 + q * M_SIZE;
        d.setUint16(o, m.id);
        d.setUint8(o + 2, m.kind | ((m.col & 3) << 1) | (m.hurt ? 8 : 0) | (m.air ? 16 : 0));
        d.setFloat32(o + 3, m.x); d.setFloat32(o + 7, m.y); d.setFloat32(o + 11, m.z);
        d.setInt16(o + 15, Math.round(((m.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) * 1000));
        d.setUint16(o + 17, Math.min(65535, Math.round(m.melt * 100)));
    }
    return b;
}

export function decodeM(b: Uint8Array): MState[] | null {
    if (b.length < 2 || b[0] !== M_TAG) return null;
    const d = new DataView(b.buffer, b.byteOffset, b.byteLength), n = d.getUint8(1);
    if (b.length < 2 + n * M_SIZE) return null;
    const out: MState[] = [];
    for (let q = 0; q < n; q++) {
        const o = 2 + q * M_SIZE, f = d.getUint8(o + 2);
        const s: MState = { id: d.getUint16(o), kind: (f & 1) as 0 | 1, col: (f >> 1) & 3, hurt: !!(f & 8), air: !!(f & 16), x: d.getFloat32(o + 3), y: d.getFloat32(o + 7), z: d.getFloat32(o + 11), yaw: d.getInt16(o + 15) / 1000, melt: d.getUint16(o + 17) / 100 };
        if ([s.x, s.y, s.z].every(Number.isFinite)) out.push(s);
    }
    return out;
}

/** the world's edits, for someone who just arrived: the tag, then a diff (world.ts) */
export function encodeW(diff: Uint8Array): Uint8Array { const b = new Uint8Array(diff.length + 1); b[0] = W_TAG; b.set(diff, 1); return b; }
export const isW = (b: Uint8Array): boolean => b.length >= 5 && b[0] === W_TAG;
