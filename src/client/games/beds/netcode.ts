// Characters over the mesh, and drawing other people's characters smoothly.
//
// Every game sends the characters it runs (its player, and the bots when it's the sim) 20 times a second,
// unreliable, as one small binary frame: 24 bytes a character. Receivers keep a short buffer per character and
// draw it a little in the past, blending between the two states either side; how far in the past follows how
// often states arrive (about 20 a second direct, 10 through the relay).

import { HOT, type Item } from './rules';

export interface NetState {
    i: number;
    x: number; y: number; z: number;
    vx: number; vy: number; vz: number;
    yaw: number; pitch: number;
    /** see FL */
    fl: number;
    held: Item;
    /** of the sword, pickaxe or axe in hand */
    tier: number;
    armor: number;
    hp: number; abs: number;
    /** counts swings (mod 256): a change = a swing */
    sw: number;
}

export const FL = { sneak: 1, draw: 2, eat: 4, spawn: 8, ground: 16, alive: 32, sprint: 64 } as const;

export const STATE_TAG = 0xbe;
const HEAD = 6, PER = 24, P = 200, VEL = 100, ANG = 32767 / Math.PI;
const i16 = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v)));
const u8 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** one frame: the sender's clock (ms) and the characters it runs */
export function encodeState(t: number, list: readonly NetState[]): Uint8Array {
    const n = Math.min(255, list.length), buf = new Uint8Array(HEAD + n * PER), d = new DataView(buf.buffer);
    d.setUint8(0, STATE_TAG); d.setUint32(1, Math.max(0, Math.floor(t)) >>> 0); d.setUint8(5, n);
    for (let q = 0; q < n; q++) {
        const s = list[q]!, o = HEAD + q * PER;
        d.setUint8(o, s.i);
        d.setInt16(o + 1, i16(s.x * P)); d.setInt16(o + 3, i16(s.y * P)); d.setInt16(o + 5, i16(s.z * P));
        d.setInt16(o + 7, i16(s.vx * VEL)); d.setInt16(o + 9, i16(s.vy * VEL)); d.setInt16(o + 11, i16(s.vz * VEL));
        d.setInt16(o + 13, i16(wrap(s.yaw) * ANG)); d.setInt16(o + 15, i16(Math.max(-1.6, Math.min(1.6, s.pitch)) * ANG));
        d.setUint8(o + 17, u8(s.fl)); d.setUint8(o + 18, u8(Math.max(0, HOT.indexOf(s.held))));
        d.setUint8(o + 19, u8(s.tier)); d.setUint8(o + 20, u8(s.armor));
        d.setUint8(o + 21, u8(s.hp * 10)); d.setUint8(o + 22, u8(s.abs * 10)); d.setUint8(o + 23, s.sw & 255);
    }
    return buf;
}

export const isState = (b: Uint8Array): boolean => b.length >= HEAD && b[0] === STATE_TAG;

export function decodeState(buf: Uint8Array): { t: number; list: NetState[] } | null {
    if (!isState(buf)) return null;
    const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), n = d.getUint8(5);
    if (buf.length < HEAD + n * PER) return null;
    const list: NetState[] = [];
    for (let q = 0; q < n; q++) {
        const o = HEAD + q * PER;
        list.push({
            i: d.getUint8(o),
            x: d.getInt16(o + 1) / P, y: d.getInt16(o + 3) / P, z: d.getInt16(o + 5) / P,
            vx: d.getInt16(o + 7) / VEL, vy: d.getInt16(o + 9) / VEL, vz: d.getInt16(o + 11) / VEL,
            yaw: d.getInt16(o + 13) / ANG, pitch: d.getInt16(o + 15) / ANG,
            fl: d.getUint8(o + 17), held: HOT[d.getUint8(o + 18)] ?? 'sword',
            tier: d.getUint8(o + 19), armor: d.getUint8(o + 20),
            hp: d.getUint8(o + 21) / 10, abs: d.getUint8(o + 22) / 10, sw: d.getUint8(o + 23),
        });
    }
    return { t: d.getUint32(1), list };
}

interface Sample { t: number; r: number; s: NetState }

/** farther than this (blocks) between two states: jump instead of sliding (respawns, warp pearls) */
export const SNAP_DIST = 4;
/** how far a late character is carried on along its last velocity (seconds) */
export const MAX_EXTRAP = 0.12;

/** a state this much older than the newest (ms) is on a clock that went back (a new sender), not just late */
export const RESTART_BEHIND = 1000;
/** a state this much newer than the newest (ms): the sender was away a while or their clock jumped */
export const RESTART_AHEAD = 5000;

/** the states of one remote character, drawn a little in the past */
export class InterpBuffer {
    private b: Sample[] = [];
    /** the average time between the sender's states (ms) */
    interval = 1000 / 20;
    private last = -Infinity;

    get size(): number { return this.b.length; }
    get newest(): NetState | null { return this.b.length ? this.b[this.b.length - 1]!.s : null; }
    /** how far behind the newest state we draw (ms) */
    get delay(): number { return Math.max(70, Math.min(320, this.interval * 1.6 + 20)); }

    clear(): void { this.b = []; this.last = -Infinity; }

    /** who the buffered states came from: times are on the sender's own clock, so they only line up with each other */
    private src: string | null = null;

    /**
     * a state `from` made at its time `t` (ms) that we got at our time `r`. When the states start coming from someone
     * else (the sim changed, so a bot runs on another screen with another clock) or the sender's clock jumps (they
     * reloaded, or were away), the old states can't be put next to the new ones: the buffer starts again from this one.
     */
    push(from: string, t: number, r: number, s: NetState): void {
        if (from !== this.src || (this.b.length && (t < this.last - RESTART_BEHIND || t > this.last + RESTART_AHEAD))) { this.clear(); this.src = from; }
        const b = this.b;
        if (b.length && t <= b[0]!.t) return;
        if (t > this.last) {
            if (this.last > -Infinity) { const gap = t - this.last; if (gap > 0 && gap < 1000) this.interval += (gap - this.interval) * 0.15; }
            this.last = t;
        }
        let i = b.length;
        while (i > 0 && b[i - 1]!.t > t) i--;
        if (i > 0 && b[i - 1]!.t === t) return;
        b.splice(i, 0, { t, r, s });
        if (b.length > 30) b.shift();
    }

    /** our clock minus theirs, from the state that arrived fastest */
    private offset(): number { let m = Infinity; for (const x of this.b) m = Math.min(m, x.r - x.t); return m; }

    /** the state to draw at our time `now`, written into `out`; false when there's nothing yet */
    sample(now: number, out: NetState): boolean {
        const b = this.b;
        if (!b.length) return false;
        const rt = now - this.offset() - this.delay;
        let a = b[0]!, c = b[b.length - 1]!;
        if (rt <= a.t) c = a;
        else if (rt >= c.t) a = c;
        else for (let i = 0; i < b.length - 1; i++) if (b[i]!.t <= rt && b[i + 1]!.t >= rt) { a = b[i]!; c = b[i + 1]!; break; }
        const k = c.t > a.t ? Math.max(0, Math.min(1, (rt - a.t) / (c.t - a.t))) : 1, A = a.s, S = c.s;
        const far = Math.hypot(S.x - A.x, S.y - A.y, S.z - A.z) > SNAP_DIST;
        const ext = rt > c.t ? Math.min(MAX_EXTRAP, (rt - c.t) / 1000) : 0;
        Object.assign(out, S);
        out.x = far ? S.x : A.x + (S.x - A.x) * k + S.vx * ext;
        out.y = far ? S.y : A.y + (S.y - A.y) * k + S.vy * ext;
        out.z = far ? S.z : A.z + (S.z - A.z) * k + S.vz * ext;
        out.yaw = A.yaw + Math.atan2(Math.sin(S.yaw - A.yaw), Math.cos(S.yaw - A.yaw)) * k;
        out.pitch = A.pitch + (S.pitch - A.pitch) * k;
        return true;
    }
}

export const emptyState = (): NetState => ({ i: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, fl: 0, held: 'sword', tier: 0, armor: 0, hp: 0, abs: 0, sw: 0 });
