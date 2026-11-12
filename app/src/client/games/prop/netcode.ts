// Where everyone is, over the mesh. Each screen sends the players it runs (its own, and the bots when it's the sim)
// 20 times a second, unreliable, as one small binary frame: 15 bytes each (position, facing, prop and how it's
// turned, the rotation lock, the walk animation, the aim). Receivers keep a short buffer per player and draw it a
// little in the past, blending between the states either side; the sender's clock is mapped onto ours from the
// fastest-arriving state, so uneven arrival (or the relay's 10 a second) doesn't make anyone stutter.

import { clamp } from '../../engine/math';

export interface NetState {
    i: number;
    x: number; y: number; z: number;
    yaw: number;
    /** the prop type (-1 = none) and how it's turned */
    prop: number; pyaw: number;
    /** rotation locked */
    locked: boolean;
    /** 0 idle, 1 walk, 2 jump, 3 fall */
    anim: number;
    /** ground speed (for the walk animation) */
    sp: number;
    /** where a seeker aims, up or down (radians) */
    aim: number;
}

export const STATE_TAG = 0x9e;
const HEAD = 6, PER = 15, P = 64, YAW = 32767 / Math.PI;
const i16 = (v: number) => clamp(Math.round(v), -32768, 32767);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const ANIMS = ['idle', 'walk', 'jump', 'fall'] as const;

/** one frame: the sender's clock (ms) and the players it runs */
export function encodeStates(t: number, list: readonly NetState[]): Uint8Array {
    const n = Math.min(255, list.length), buf = new Uint8Array(HEAD + n * PER), d = new DataView(buf.buffer);
    d.setUint8(0, STATE_TAG); d.setUint32(1, Math.max(0, Math.floor(t)) >>> 0); d.setUint8(5, n);
    for (let k = 0; k < n; k++) {
        const s = list[k]!, o = HEAD + k * PER;
        d.setUint8(o, s.i & 255);
        d.setInt16(o + 1, i16(s.x * P)); d.setInt16(o + 3, i16(s.y * P)); d.setInt16(o + 5, i16(s.z * P));
        d.setInt16(o + 7, i16(wrap(s.yaw) * YAW)); d.setInt16(o + 9, i16(wrap(s.pyaw) * YAW));
        d.setInt8(o + 11, clamp(Math.round(s.prop), -1, 127));
        d.setUint8(o + 12, (s.locked ? 1 : 0) | ((s.anim & 3) << 1));
        d.setInt8(o + 13, clamp(Math.round(s.aim * 100), -127, 127));
        d.setUint8(o + 14, clamp(Math.round(s.sp * 4), 0, 255));
    }
    return buf;
}

export const isStates = (b: Uint8Array): boolean => b.length >= HEAD && b[0] === STATE_TAG;

export function decodeStates(buf: Uint8Array): { t: number; list: NetState[] } | null {
    if (!isStates(buf)) return null;
    const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), n = d.getUint8(5);
    if (buf.length < HEAD + n * PER) return null;
    const list: NetState[] = [];
    for (let k = 0; k < n; k++) {
        const o = HEAD + k * PER, fl = d.getUint8(o + 12);
        list.push({
            i: d.getUint8(o),
            x: d.getInt16(o + 1) / P, y: d.getInt16(o + 3) / P, z: d.getInt16(o + 5) / P,
            yaw: d.getInt16(o + 7) / YAW, pyaw: d.getInt16(o + 9) / YAW,
            prop: d.getInt8(o + 11), locked: !!(fl & 1), anim: (fl >> 1) & 3,
            aim: d.getInt8(o + 13) / 100, sp: d.getUint8(o + 14) / 4,
        });
    }
    return { t: d.getUint32(1), list };
}

export const emptyState = (): NetState => ({ i: 0, x: 0, y: 0, z: 0, yaw: 0, prop: -1, pyaw: 0, locked: false, anim: 0, sp: 0, aim: 0 });

interface Sample { t: number; r: number; s: NetState }

/** farther than this between two states: jump there instead of sliding (respawns, new rounds) */
export const SNAP_DIST = 12;

/** a state this much older than the newest (ms) is on a clock that went back (a new sender), not just late */
export const RESTART_BEHIND = 1000;
/** a state this much newer than the newest (ms): the sender was away a while or their clock jumped */
export const RESTART_AHEAD = 5000;

/** the states of one remote player, drawn a little in the past */
export class InterpBuffer {
    private b: Sample[] = [];
    /** the average time between the sender's states (ms) */
    interval = 50;
    private last = -Infinity;

    get size(): number { return this.b.length; }
    /** the newest state */
    get newest(): NetState | null { return this.b.length ? this.b[this.b.length - 1]!.s : null; }

    /** how far behind the newest state we draw (ms): one and a half gaps plus a little */
    get delay(): number { return clamp(this.interval * 1.6 + 25, 60, 320); }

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
        if (b.length > 40) b.shift();
    }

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
        const k = c.t > a.t ? clamp((rt - a.t) / (c.t - a.t), 0, 1) : 1, A = a.s, S = c.s;
        const far = Math.hypot(S.x - A.x, S.y - A.y, S.z - A.z) > SNAP_DIST;
        const ang = (p: number, q: number) => p + Math.atan2(Math.sin(q - p), Math.cos(q - p)) * k;
        out.i = S.i;
        out.x = far ? S.x : A.x + (S.x - A.x) * k;
        out.y = far ? S.y : A.y + (S.y - A.y) * k;
        out.z = far ? S.z : A.z + (S.z - A.z) * k;
        out.yaw = ang(A.yaw, S.yaw); out.pyaw = A.prop === S.prop ? ang(A.pyaw, S.pyaw) : S.pyaw;
        const late = k < 0.5 ? A : S;
        out.prop = late.prop; out.locked = late.locked; out.anim = late.anim; out.sp = late.sp; out.aim = A.aim + (S.aim - A.aim) * k;
        return true;
    }
}
