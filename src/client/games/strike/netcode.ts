// Fighter state over the mesh, and drawing other people's fighters smoothly.
//
// Every game sends the fighters it runs (its player, and the bots when it's the sim) about 20 times a second,
// unreliable, as one small binary frame: 32 bytes a fighter. It carries everything another game needs to draw
// them and, for bots, to take them over if the sim leaves: guns, credits, ability charges and ult points.
// Receivers keep a short buffer per fighter and draw it a little in the past, blending between the two states
// either side; how far in the past follows how often states arrive (about 20 a second direct, 10 through the relay).

import { clamp } from '../../engine/math';

export interface NetState {
    i: number;
    x: number; y: number; z: number;
    vx: number; vy: number; vz: number;
    yaw: number;
    /** aim, radians up */
    elev: number;
    hp: number; shield: number;
    /** see FL */
    fl: number;
    /** weapon indices (weapons.ts WEAPON_IDS), -1 = none */
    wid: number; pri: number; sec: number;
    credits: number;
    /** charges of C, Q and E */
    abC: number; abQ: number; abE: number;
    ult: number;
}

export const FL = { dead: 1, crouch: 2, swing: 4, ground: 8, rising: 16, using: 32, ads: 64 } as const;

export const STATE_TAG = 0x5c;
const HEAD = 6, PER = 32;
const P = 64, VEL = 32, ANG = 32767 / Math.PI;

const i16 = (v: number) => clamp(Math.round(v), -32768, 32767);
const u16 = (v: number) => clamp(Math.round(v), 0, 65535);
const u8 = (v: number) => clamp(Math.round(v), 0, 255);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** one frame: the sender's clock (ms) and the fighters it runs */
export function encodeState(t: number, list: readonly NetState[]): Uint8Array {
    const n = Math.min(255, list.length), buf = new Uint8Array(HEAD + n * PER), d = new DataView(buf.buffer);
    d.setUint8(0, STATE_TAG); d.setUint32(1, Math.max(0, Math.floor(t)) >>> 0); d.setUint8(5, n);
    for (let k = 0; k < n; k++) {
        const s = list[k]!, o = HEAD + k * PER;
        d.setUint8(o, s.i);
        d.setInt16(o + 1, i16(s.x * P)); d.setInt16(o + 3, i16(s.y * P)); d.setInt16(o + 5, i16(s.z * P));
        d.setInt16(o + 7, i16(s.vx * VEL)); d.setInt16(o + 9, i16(s.vy * VEL)); d.setInt16(o + 11, i16(s.vz * VEL));
        d.setInt16(o + 13, i16(wrap(s.yaw) * ANG)); d.setInt16(o + 15, i16(clamp(s.elev, -Math.PI / 2, Math.PI / 2) * ANG));
        d.setUint8(o + 17, u8(s.hp)); d.setUint8(o + 18, u8(s.shield));
        d.setUint16(o + 19, u16(s.fl));
        d.setUint8(o + 21, u8(s.wid + 1)); d.setUint8(o + 22, u8(s.pri + 1)); d.setUint8(o + 23, u8(s.sec + 1));
        d.setUint16(o + 24, u16(s.credits));
        d.setUint8(o + 26, u8(s.abC)); d.setUint8(o + 27, u8(s.abQ)); d.setUint8(o + 28, u8(s.abE)); d.setUint8(o + 29, u8(s.ult));
    }
    return buf;
}

export const isState = (b: Uint8Array): boolean => b.length >= HEAD && b[0] === STATE_TAG;

export function decodeState(buf: Uint8Array): { t: number; list: NetState[] } | null {
    if (!isState(buf)) return null;
    const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), n = d.getUint8(5);
    if (buf.length < HEAD + n * PER) return null;
    const list: NetState[] = [];
    for (let k = 0; k < n; k++) {
        const o = HEAD + k * PER;
        list.push({
            i: d.getUint8(o),
            x: d.getInt16(o + 1) / P, y: d.getInt16(o + 3) / P, z: d.getInt16(o + 5) / P,
            vx: d.getInt16(o + 7) / VEL, vy: d.getInt16(o + 9) / VEL, vz: d.getInt16(o + 11) / VEL,
            yaw: d.getInt16(o + 13) / ANG, elev: d.getInt16(o + 15) / ANG,
            hp: d.getUint8(o + 17), shield: d.getUint8(o + 18), fl: d.getUint16(o + 19),
            wid: d.getUint8(o + 21) - 1, pri: d.getUint8(o + 22) - 1, sec: d.getUint8(o + 23) - 1,
            credits: d.getUint16(o + 24),
            abC: d.getUint8(o + 26), abQ: d.getUint8(o + 27), abE: d.getUint8(o + 28), ult: d.getUint8(o + 29),
        });
    }
    return { t: d.getUint32(1), list };
}

interface Sample { t: number; r: number; s: NetState }

/** teleports and respawns: farther than this between two states, jump instead of sliding */
export const SNAP_DIST = 10;
/** how far a late fighter is carried on along its last velocity (seconds) */
export const MAX_EXTRAP = 0.12;

/** a state this much older than the newest (ms) is on a clock that went back (a new sender), not just late */
export const RESTART_BEHIND = 1000;
/** a state this much newer than the newest (ms): the sender was away a while or their clock jumped */
export const RESTART_AHEAD = 5000;

/** the states of one remote fighter, drawn a little in the past */
export class InterpBuffer {
    private b: Sample[] = [];
    /** the average time between the sender's states (ms) */
    interval = 1000 / 20;
    private last = -Infinity;

    get size(): number { return this.b.length; }
    /** the newest state (what the sender says right now) */
    get newest(): NetState | null { return this.b.length ? this.b[this.b.length - 1]!.s : null; }

    /** how far behind the newest state we draw (ms): one and a half gaps plus a little, more over a slow link */
    get delay(): number { return clamp(this.interval * 1.6 + 20, 70, 320); }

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
    private offset(): number {
        let m = Infinity;
        for (const x of this.b) m = Math.min(m, x.r - x.t);
        return m;
    }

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
        const ext = rt > c.t ? Math.min(MAX_EXTRAP, (rt - c.t) / 1000) : 0;
        Object.assign(out, S);
        out.x = far ? S.x : A.x + (S.x - A.x) * k + S.vx * ext;
        out.y = far ? S.y : A.y + (S.y - A.y) * k + S.vy * ext;
        out.z = far ? S.z : A.z + (S.z - A.z) * k + S.vz * ext;
        out.yaw = A.yaw + Math.atan2(Math.sin(S.yaw - A.yaw), Math.cos(S.yaw - A.yaw)) * k;
        out.elev = A.elev + (S.elev - A.elev) * k;
        return true;
    }
}

export const emptyState = (): NetState => ({ i: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, elev: 0, hp: 0, shield: 0, fl: 0, wid: -1, pri: -1, sec: -1, credits: 0, abC: 0, abQ: 0, abE: 0, ult: 0 });
