// How the wheel turns and the ball runs, as pure functions of the shared clock, so every screen plays the same spin
// from the few numbers in the public state. Angles are in radians round the wheel's middle, seen from above:
// positive = anticlockwise (as three.js turns things with rotation.y). The wheel turns anticlockwise, the ball is
// thrown the other way round the rim.
//
// The wheel: it always idles round slowly; the croupier gives it a push at each spin which dies away:
//   angle(T) = a + IDLE * s + e * TAU * (1 - exp(-s / TAU)),  s = seconds since t
//
// The ball, in three parts (seconds since the spin began):
//   0 .. td        round the rim, slowing evenly from v0 to vd; in its last second it slides down toward the frets
//   td .. td + tb  it drops among the pockets: bounces out and back, its speed against the wheel dying to nothing
//   after          it lies in the winning pocket and turns with the wheel
// Where the ball is thrown from (b0) is worked out so the last part ends exactly in the winning pocket.

import { POCKETS, pocketOf } from './rules';

/** how fast the wheel idles (rad/s) */
export const IDLE = 0.35;
/** how long the croupier's push takes to die away (s) */
export const PUSH_TAU = 5;
const TWO_PI = Math.PI * 2;

/** the wheel: its angle `a` at shared time `t` (ms), and the extra speed `e` (rad/s) it was pushed to then */
export interface WheelState { a: number; t: number; e: number }

export const IDLE_WHEEL: WheelState = { a: 0, t: 0, e: 0 };

export function wheelAt(w: WheelState, now: number): number {
    const s = (now - w.t) / 1000, sp = Math.max(0, s);
    return w.a + IDLE * s + w.e * PUSH_TAU * (1 - Math.exp(-sp / PUSH_TAU));
}

export function wheelSpeed(w: WheelState, now: number): number {
    const sp = Math.max(0, (now - w.t) / 1000);
    return IDLE + w.e * Math.exp(-sp / PUSH_TAU);
}

/** pocket i's angle on the wheel (the numbers run clockwise from zero, as on a real wheel) */
export const pocketAngle = (i: number): number => -i * TWO_PI / POCKETS;
/** number n's pocket angle on the wheel */
export const numberAngle = (n: number): number => pocketAngle(pocketOf(n));

/** one spin: when it began (shared ms), the number, and how the ball was thrown */
export interface Spin {
    t: number;
    n: number;
    /** the ball's speed round the rim when thrown, and when it drops (rad/s, both positive: it goes clockwise) */
    v0: number; vd: number;
    /** seconds on the rim, seconds bouncing in the pockets */
    td: number; tb: number;
    /** where it was thrown from (rad) */
    b0: number;
}

/** seconds from the throw until the ball lies still */
export const spinSecs = (sp: Spin): number => sp.td + sp.tb;

/** the ball's angle travelled on the rim after s seconds (negative: clockwise) */
function rimMove(sp: Spin, s: number): number {
    const dec = (sp.v0 - sp.vd) / sp.td;
    return -(sp.v0 * s - 0.5 * dec * s * s);
}

/**
 * The spin for `n`, started at `wheel.t` (the wheel just pushed). `rnd` gives the throw its own speed and timing
 * (any numbers in 0..1 make a fine-looking spin).
 */
export function makeSpin(n: number, wheel: WheelState, rnd: () => number): Spin {
    const sp: Spin = {
        t: wheel.t, n,
        v0: 12 + rnd() * 4, vd: 2.6 + rnd() * 0.8,
        td: 4.8 + rnd() * 1.4, tb: 2.1 + rnd() * 0.6,
        b0: 0,
    };
    // the angle against the wheel where the ball drops, and its speed against the wheel then
    const tD = sp.t + sp.td * 1000;
    const vr = -sp.vd - wheelSpeed(wheel, tD);
    // it must stop (speed dying evenly to 0 over tb: it covers vr * tb / 2 more) in the number's pocket
    const relDrop = numberAngle(n) - vr * sp.tb / 2;
    sp.b0 = norm(relDrop + wheelAt(wheel, tD) - rimMove(sp, sp.td));
    return sp;
}

/** an angle in -PI..PI */
export function norm(a: number): number {
    a = ((a + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
    return a;
}

export interface BallPose {
    /** the ball's angle round the wheel (world, like the wheel's own) */
    a: number;
    /** how far out: 1 = on the rim's track, 0 = in a pocket (it slides down to about 0.75 before it drops) */
    r: number;
    /** how high it hops (world units) */
    h: number;
    /** 0 on the rim, 1 bouncing in the pockets, 2 lying in its pocket */
    part: 0 | 1 | 2;
}

const smooth = (k: number): number => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };
/** how many hops it makes in the pockets */
export const HOPS = 4;

/** where the ball is at shared time `now` during (or after) spin `sp`, the wheel being `wheel` (pushed at sp.t) */
export function ballAt(sp: Spin, wheel: WheelState, now: number): BallPose {
    const s = Math.max(0, (now - sp.t) / 1000);
    if (s <= sp.td) {
        const r = 1 - 0.25 * smooth((s - (sp.td - 1.2)) / 1.2);
        return { a: sp.b0 + rimMove(sp, s), r, h: 0, part: 0 };
    }
    if (s < sp.td + sp.tb) {
        const tD = sp.t + sp.td * 1000;
        const relDrop = sp.b0 + rimMove(sp, sp.td) - wheelAt(wheel, tD);
        const vr = -sp.vd - wheelSpeed(wheel, tD);
        const u = s - sp.td, k = u / sp.tb, fade = (1 - k) * (1 - k);
        // the speed against the wheel dies evenly; a hop knocks it back and forth a little
        const rel = relDrop + vr * u - 0.5 * (vr / sp.tb) * u * u + 0.14 * Math.sin(Math.PI * k * (HOPS + 1)) * fade;
        // first it falls from the frets' edge into a pocket, then it hops out and back, lower each time
        const seg = Math.min(HOPS - 1e-9, k * HOPS), i = Math.floor(seg), f = seg - i;
        const g = i === 0 ? Math.cos(f * Math.PI / 2) : Math.sin(f * Math.PI) * Math.pow(0.6, i);
        const h = i === 0 ? 0 : 0.32 * Math.sin(f * Math.PI) * Math.pow(0.6, i - 1) * fade;
        return { a: wheelAt(wheel, now) + rel, r: fade * (0.12 + 0.63 * g), h, part: 1 };
    }
    return { a: wheelAt(wheel, now) + numberAngle(sp.n), r: 0, h: 0, part: 2 };
}

/** the seconds into the spin when the ball lands among the pockets (the drop, then each hop), for the clicks */
export function hitTimes(sp: Spin): number[] {
    const out: number[] = [];
    for (let i = 1; i <= HOPS; i++) out.push(sp.td + sp.tb * i / HOPS);
    return out;
}
