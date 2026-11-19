// Over the mesh: where everyone is (a small binary frame, unreliable, about 12 a second), drawing other people a
// little in the past, and checking the JSON messages (reliable) before they're used. No three.js.
//
//   binary  states        each game sends the people it runs: itself, and the bots when it's the sim
//   'ph'    phase         sim: round, phase, clock, seekers, scores (on every change and once a second)
//   'f'     found         sim: hider h was tagged by seeker by
//   'tag'   tag           a seeker to the sim: I tagged h (the sim checks it's plausible)
//   'miss'  miss          a seeker to everyone: I clicked scenery at p (effects; the sim takes the points)
//   'p'     paint         a whole coat: round, cell index i, version, palette + cells (to newcomers, watchers, on request)
//   'pd'    paint changes the cells that changed since the last version (reliable, in order)
//   'pq'    paint request "send me i's whole coat" (a gap in the versions)
//   'hi'    hello         I just started: send me what you own (coats, and the sim the phase)
//   'snap'  snapshot      sim to a watcher: the phase message plus every coat

import { clamp } from '../../engine/math';

export interface NetState {
    i: number;
    x: number; y: number; z: number;
    yaw: number;
    /** animation: 0 idle, 1 walk, 2 jump, 3 fall */
    st: number;
    /** pose index (POSES), climbing (0 no, 1 wall, 2 ceiling), body type index (BODIES) */
    pose: number; cl: number; body: number;
}

export const STATE_TAG = 0xc4;
const HEAD = 6, PER = 13, P = 64, YAW = 32767 / Math.PI;
const i16 = (v: number) => clamp(Math.round(v), -32768, 32767);
const u8 = (v: number) => clamp(Math.round(v), 0, 255);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function encodeStates(t: number, list: readonly NetState[]): Uint8Array {
    const n = Math.min(255, list.length), buf = new Uint8Array(HEAD + n * PER), d = new DataView(buf.buffer);
    d.setUint8(0, STATE_TAG); d.setUint32(1, Math.max(0, Math.floor(t)) >>> 0); d.setUint8(5, n);
    for (let k = 0; k < n; k++) {
        const s = list[k]!, o = HEAD + k * PER;
        d.setUint8(o, u8(s.i));
        d.setInt16(o + 1, i16(s.x * P)); d.setInt16(o + 3, i16(s.y * P)); d.setInt16(o + 5, i16(s.z * P));
        d.setInt16(o + 7, i16(wrap(s.yaw) * YAW));
        d.setUint8(o + 9, u8(s.st)); d.setUint8(o + 10, u8(s.pose)); d.setUint8(o + 11, u8(s.cl)); d.setUint8(o + 12, u8(s.body));
    }
    return buf;
}

export function decodeStates(buf: Uint8Array): { t: number; list: NetState[] } | null {
    if (buf.length < HEAD || buf[0] !== STATE_TAG) return null;
    const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), n = d.getUint8(5);
    if (buf.length < HEAD + n * PER) return null;
    const list: NetState[] = [];
    for (let k = 0; k < n; k++) {
        const o = HEAD + k * PER;
        list.push({
            i: d.getUint8(o), x: d.getInt16(o + 1) / P, y: d.getInt16(o + 3) / P, z: d.getInt16(o + 5) / P, yaw: d.getInt16(o + 7) / YAW,
            st: d.getUint8(o + 9), pose: d.getUint8(o + 10), cl: d.getUint8(o + 11), body: d.getUint8(o + 12),
        });
    }
    return { t: d.getUint32(1), list };
}

interface Sample { t: number; r: number; s: NetState }
/** farther than this between two states: jump instead of sliding (a new round's start, a teleport) */
export const SNAP_DIST = 12;

/** a state this much older than the newest (ms) is on a clock that went back (a new sender), not just late */
export const RESTART_BEHIND = 1000;
/** a state this much newer than the newest (ms): the sender was away a while or their clock jumped */
export const RESTART_AHEAD = 5000;

/** one remote person's states, drawn a little in the past (more over a slow link) */
export class InterpBuffer {
    private b: Sample[] = [];
    interval = 80;
    private last = -Infinity;
    get size(): number { return this.b.length; }
    get delay(): number { return clamp(this.interval * 1.5 + 25, 100, 360); }
    /** the newest state */
    get latest(): NetState | null { return this.b.length ? this.b[this.b.length - 1]!.s : null; }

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

    /** the state to draw at our time `now` into `out`; false when there's nothing yet */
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
        out.i = S.i;
        out.x = far ? S.x : A.x + (S.x - A.x) * k;
        out.y = far ? S.y : A.y + (S.y - A.y) * k;
        out.z = far ? S.z : A.z + (S.z - A.z) * k;
        out.yaw = A.yaw + Math.atan2(Math.sin(S.yaw - A.yaw), Math.cos(S.yaw - A.yaw)) * k;
        const D = k < 0.5 ? A : S;
        out.st = D.st; out.pose = S.pose; out.cl = D.cl; out.body = S.body;
        return true;
    }
}

export const emptyState = (): NetState => ({ i: 0, x: 0, y: 0, z: 0, yaw: 0, st: 0, pose: 0, cl: 0, body: 0 });
