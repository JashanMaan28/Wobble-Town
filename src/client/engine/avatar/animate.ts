// R6-style animation: a bouncy run with planted feet, a living idle, airborne poses, sitting, and the emotes.
//
// Each frame works out the whole pose for the state as a function of time (the run as a function of the walk
// phase), then adds a transition offset that dies away smoothly: when the state changes, the gap between the
// pose that was showing and the new one (and how fast the joints were moving) fades out like a critically damped
// spring, so nothing snaps and nothing lags behind the step cycle once it has blended in.
//
// Other code may bend the same joints after this runs (a minigame's punch, the phone in the hand, the hide-and-seek
// poses): what they add is kept and eases away at the rate the old animation used, so they work as they did.

import { WALK } from '../constants';
import { clamp, ease, smooth } from '../math';
import type { AvatarMesh } from './build';

/** the emotes anyone can play (chat "/e wave", the number keys) */
export const EMOTES = ['wave', 'dance', 'cheer', 'point', 'laugh'] as const;
export type Emote = (typeof EMOTES)[number];
export const isEmote = (s: string): s is Emote => (EMOTES as readonly string[]).includes(s);

/** what a character is doing, for the animation (the same names go over the network, see shared/townMove.ts) */
export type AnimState = 'idle' | 'walk' | 'jump' | 'fall' | 'sit' | 'drive' | 'ride' | 'dead' | 'fly' | 'swim' | 'climb' | Emote;

/** the walk phase advances this many radians per stud of ground covered (Character.animate) */
export const STRIDE_RATE = 0.62;
/** hip to sole, in studs (the leg pivots 2 above the feet) */
const LEG = 2;
const TAU = Math.PI * 2;

// the joints, in the order they're kept
const AX = 0, ARX = 1, ALZ = 2, ARZ = 3, LLX = 4, LRX = 5, BY = 6, BRX = 7, BRY = 8, BRZ = 9, HX = 10, HY = 11, HZ = 12, N = 13;

interface Mem {
    st: string;
    /** seconds in this state */
    since: number;
    /** this avatar's own clock, and a per-avatar offset so a crowd doesn't breathe in step */
    clock: number; seed: number;
    /** smoothed ground speed (the run's shape follows it; the stride itself follows the real phase) */
    spd: number;
    /** which leg leads a jump (swaps every jump) */
    flip: number;
    /** what was written last frame, and how fast it was moving */
    w: Float64Array; v: Float64Array;
    /** the transition offset at the change, its velocity then, and how long it takes to fade */
    o: Float64Array; ov: Float64Array; tau: number;
}
const mem = new WeakMap<AvatarMesh, Mem>();
const P = new Float64Array(N);

function read(av: AvatarMesh, out: Float64Array): void {
    out[AX] = av.armL.rotation.x; out[ARX] = av.armR.rotation.x; out[ALZ] = av.armL.rotation.z; out[ARZ] = av.armR.rotation.z;
    out[LLX] = av.legL.rotation.x; out[LRX] = av.legR.rotation.x;
    out[BY] = av.body.position.y; out[BRX] = av.body.rotation.x; out[BRY] = av.body.rotation.y; out[BRZ] = av.body.rotation.z;
    out[HX] = av.headPivot.rotation.x; out[HY] = av.headPivot.rotation.y; out[HZ] = av.headPivot.rotation.z;
}

/** how quickly a joint goes back to this animation after other code moved it (the old per-state easing) */
function extK(st: string): number {
    switch (st) {
        case 'walk': case 'swim': case 'climb': return 0.45;
        case 'jump': return 0.35;
        case 'fall': case 'fly': return 0.2;
        case 'sit': case 'ride': case 'drive': return 0.4;
        case 'dance': case 'cheer': return 0.5;
        case 'wave': case 'point': case 'laugh': return 0.3;
        default: return 0.15;
    }
}

/** how long a change into this state takes to blend (seconds; the offset is mostly gone after about 4 of these) */
function blendTau(st: string): number {
    switch (st) {
        case 'walk': return 0.06;
        case 'jump': return 0.055;
        case 'fall': return 0.09;
        case 'fly': case 'swim': return 0.11;
        case 'sit': case 'ride': case 'drive': return 0.08;
        case 'idle': return 0.09;
        default: return 0.07;
    }
}

/** 0 at rest, 1 at the top: one quick hop between a and b seconds */
const hop = (t: number, a: number, b: number): number => { const x = (t - a) / (b - a); return x <= 0 || x >= 1 ? 0 : 4 * x * (1 - x); };
const frac = (x: number): number => x - Math.floor(x);

/**
 * The angle of a leg (radians, + = foot back) at `u` of its cycle (0 = foot down in front). While the foot is down
 * (u < s) its sole moves back at exactly the ground speed; in the air it follows through behind, then reaches forward.
 */
export function legAngle(u: number, A: number, s: number, kick: number): number {
    const sA = Math.sin(A);
    if (u < s) return Math.asin(sA * (2 * u / s - 1));
    const v = (u - s) / (1 - s), v2 = v * v, v3 = v2 * v;
    // Hermite from +A back to -A; the end slopes match the planted stretch (times `kick`), so there's no hitch
    const m = kick * 2 * Math.tan(A) * (1 - s) / s;
    return A * (4 * v3 - 6 * v2 + 1) + m * (2 * v3 - 3 * v2 + v);
}

/**
 * The run's shape at ground speed `spd`: how far the planted leg sweeps each side of straight down (A) and the share of
 * a leg's cycle its foot is down (s), so the foot covers exactly what the body does while it's planted.
 */
export function gaitShape(spd: number): { A: number; s: number } {
    const slow = clamp(spd / WALK, 0, 1), run = smooth(WALK, WALK * 1.6, spd);
    const A = 0.26 + 0.24 * slow + 0.08 * run;
    return { A, s: (2 * LEG * Math.sin(A) * STRIDE_RATE) / TAU };
}

function pose(st: string, m: Mem, ph: number): void {
    P.fill(0);
    const c = m.clock + m.seed, e = m.since;
    switch (st) {
        case 'walk': {
            const spd = m.spd, slow = clamp(spd / WALK, 0, 1), run = smooth(WALK, WALK * 1.6, spd);
            const { A, s } = gaitShape(spd);
            const uL = frac(ph / TAU), uR = frac(ph / TAU + 0.5);
            const lean = 0.04 + 0.05 * slow + 0.07 * run;
            const kick = 0.55 + 0.45 * slow;
            P[LLX] = legAngle(uL, A, s, kick) - lean;
            P[LRX] = legAngle(uR, A, s, kick) - lean;
            // lowest with the planted leg straight down, highest between footfalls (a touch below and above the
            // ground line, so the foot sinks no further than the rounded sole and lifts only a little at its ends)
            const drop = LEG * (1 - Math.cos(A));
            const bob = (0.1 + 0.12 * slow + 0.1 * run) * (1 + 0.5 * run);
            const b = (1 - Math.cos(2 * TAU * (uL - s / 2))) / 2;
            P[BY] = -drop * 0.22 + (bob + drop * 0.22) * b;
            P[BRX] = lean;
            // the arms swing against the legs (left arm with the right leg), a moment behind them
            const swing = (0.5 + 0.3 * slow + 0.22 * run), lag = 0.36;
            const armL = Math.cos(TAU * (uR - lag)), armR = Math.cos(TAU * (uL - lag));
            P[AX] = swing * armL - 0.06 - 0.14 * run - lean;
            P[ARX] = swing * armR - 0.06 - 0.14 * run - lean;
            P[ALZ] = 0.06 + 0.07 * run; P[ARZ] = -P[ALZ]!;
            // the shoulders turn with the arms, the weight rolls over the planted foot, the head stays level
            P[BRY] = -0.07 * slow * armR;
            P[BRZ] = -0.03 * slow * Math.cos(TAU * (uL - s / 2));
            P[HX] = -lean * 0.7 + 0.03 * slow * b;
            P[HY] = -P[BRY]! * 0.8;
            P[HZ] = -P[BRZ]! * 0.6;
            break;
        }
        case 'swim': {
            // a crawl: the arms reach over in turn, the legs flutter
            const sw = Math.sin(ph);
            P[AX] = -1.3 + 1.45 * sw; P[ARX] = -1.3 - 1.45 * sw;
            P[ALZ] = 0.15; P[ARZ] = -0.15;
            P[LLX] = 0.3 * Math.sin(ph * 2); P[LRX] = -P[LLX]!;
            P[BRY] = 0.12 * sw; P[HY] = -0.1 * sw;
            break;
        }
        case 'climb': {
            const sw = Math.sin(ph);
            P[LLX] = sw * 0.6; P[LRX] = -sw * 0.6;
            P[AX] = -2.6 + sw * 0.4; P[ARX] = -2.6 - sw * 0.4;
            P[BRZ] = 0.04 * sw; P[HX] = -0.15;
            break;
        }
        case 'jump': {
            // arms thrown up and out, one knee driven up, chin up
            const f = m.flip;
            P[AX] = -2.7; P[ARX] = -2.7; P[ALZ] = 0.28; P[ARZ] = -0.28;
            P[LLX] = f > 0 ? -0.6 : 0.35; P[LRX] = f > 0 ? 0.35 : -0.6;
            P[BRX] = -0.04; P[HX] = -0.14;
            break;
        }
        case 'fall': {
            // arms up and wide with a little flail, legs dangling and paddling, looking down for the landing
            const fl = Math.sin(c * 9);
            P[AX] = -2.45 + 0.1 * fl; P[ARX] = -2.45 - 0.1 * fl;
            P[ALZ] = 0.55 + 0.08 * fl; P[ARZ] = -0.55 + 0.08 * fl;
            P[LLX] = 0.3 + 0.14 * Math.sin(c * 6); P[LRX] = 0.12 - 0.14 * Math.sin(c * 6);
            P[BRX] = 0.04; P[HX] = 0.12;
            break;
        }
        case 'fly': {
            // arms out like wings, slowly riding the air, legs trailing
            const g = Math.sin(c * 2.2);
            P[ALZ] = 1.35 + 0.08 * g; P[ARZ] = -1.35 - 0.08 * g;
            P[AX] = -0.1; P[ARX] = -0.1;
            P[LLX] = 0.22 + 0.06 * Math.sin(c * 1.7); P[LRX] = 0.12 - 0.06 * Math.sin(c * 1.7);
            P[BRX] = 0.1; P[BRZ] = 0.04 * g; P[HX] = -0.12;
            break;
        }
        case 'sit': case 'ride': {
            const br = Math.sin(c * 2.1);
            P[LLX] = -1.57; P[LRX] = -1.57; P[AX] = -0.6; P[ARX] = -0.6;
            P[ALZ] = 0.05 + 0.015 * br; P[ARZ] = -P[ALZ]!;
            P[BY] = -2; P[HX] = 0.015 * br; P[HY] = 0.22 * Math.tanh(1.6 * (Math.sin(c * 0.29) + 0.5 * Math.sin(c * 0.71 + 1)));
            break;
        }
        case 'drive':
            // still: the kart models are posed once with it
            P[LLX] = -1.57; P[LRX] = -1.57; P[AX] = -1.25; P[ARX] = -1.25; P[BY] = -2;
            break;
        case 'wave': {
            // a little hop of hello, then the arm up and waving, the head tipped toward it
            // (the arm goes up in front and tips out, rather than swinging out sideways: the shoulder joint is at the
            // top of the arm, so a sideways arm floats clear of the body)
            const on = smooth(0.1, 0.35, e), wag = Math.sin((e - 0.1) * 10.5) * on;
            P[ARX] = -2.6; P[ARZ] = -0.42 + 0.36 * wag;
            P[ALZ] = 0.2; P[AX] = 0.1;
            P[BY] = 0.32 * hop(e, 0.02, 0.32);
            P[BRZ] = -0.04 + 0.025 * wag; P[BRY] = 0.08;
            P[HZ] = 0.16 + 0.03 * wag; P[HX] = -0.08 + 0.03 * Math.sin((e - 0.1) * 21) * on; P[HY] = -0.06;
            break;
        }
        case 'dance': {
            const b = e * 7, sb = Math.sin(b);
            P[BY] = 0.22 * Math.abs(sb);
            P[AX] = -2.4 + 0.35 * sb; P[ARX] = -2.4 - 0.35 * sb;
            P[ALZ] = 0.45 + 0.4 * sb; P[ARZ] = -0.45 + 0.4 * sb;
            P[LLX] = 0.35 * sb; P[LRX] = -0.35 * sb;
            P[BRY] = 0.5 * Math.sin(b / 2); P[BRZ] = 0.06 * sb;
            P[HZ] = 0.12 * sb; P[HX] = -0.08 * Math.abs(Math.cos(b));
            break;
        }
        case 'cheer': {
            const p = Math.sin(e * 13);
            P[AX] = -2.75 + 0.18 * p; P[ARX] = -2.75 + 0.18 * p; P[ALZ] = 0.5; P[ARZ] = -0.5;
            P[BY] = 0.26 * Math.abs(Math.sin(e * 6.5));
            P[LLX] = -0.12 * Math.abs(Math.sin(e * 6.5)); P[LRX] = P[LLX]!;
            P[HX] = -0.22;
            break;
        }
        case 'point': {
            // a firm point with a little push, the shoulder turned into it
            P[ARX] = -1.6 - 0.14 * hop(e, 0.05, 0.3); P[ARZ] = -0.04;
            P[ALZ] = 0.12; P[AX] = 0.06;
            P[BRY] = 0.14; P[HY] = -0.08; P[HX] = -0.04;
            break;
        }
        case 'laugh': {
            const k = Math.sin(e * 18);
            P[HX] = -0.3 + 0.09 * k; P[BY] = 0.06 * Math.abs(k);
            P[AX] = -0.5; P[ARX] = -0.5; P[ALZ] = -0.22; P[ARZ] = 0.22;
            P[BRX] = -0.05 + 0.05 * Math.sin(e * 3); P[BRZ] = 0.02 * k;
            break;
        }
        default: {
            // idle: breathing, the weight drifting from foot to foot, now and then a look around
            const br = Math.sin(c * 2.1), ws = Math.sin(c * 0.45);
            P[ALZ] = 0.07 + 0.025 * br; P[ARZ] = -P[ALZ]!;
            P[AX] = 0.035 * Math.sin(c * 0.9); P[ARX] = 0.035 * Math.sin(c * 0.9 + 1.3);
            P[BRZ] = 0.018 * ws; P[HZ] = -0.03 * ws;
            P[HX] = 0.02 * br;
            P[HY] = 0.3 * Math.tanh(2 * (Math.sin(c * 0.31) + 0.5 * Math.sin(c * 0.73 + 1.1)));
        }
    }
}

/**
 * Pose the avatar for `st`. `ph` is the walk cycle phase, `speed` the ground speed, `t` a running clock (unused: each
 * avatar keeps its own), `dt` this frame's time.
 */
export function animateAvatar(av: AvatarMesh, st: AnimState | string, dt: number, ph: number, speed: number, _t: number): void {
    if (st === 'dead') return;
    dt = clamp(dt, 0, 0.1);
    let m = mem.get(av);
    const fresh = !m;
    if (!m) {
        const w = new Float64Array(N); read(av, w);
        m = { st, since: 0, clock: 0, seed: Math.random() * 100, spd: speed, flip: 1, w, v: new Float64Array(N), o: new Float64Array(N), ov: new Float64Array(N), tau: blendTau(st) };
        mem.set(av, m);
    }
    m.clock += dt;
    m.spd += (speed - m.spd) * ease(0.2, dt);
    const changed = fresh || st !== m.st;
    if (changed) {
        if (st === 'jump') m.flip = -m.flip;
        m.st = st; m.since = 0; m.tau = blendTau(st);
    } else m.since += dt;
    pose(st, m, ph);
    if (changed) for (let j = 0; j < N; j++) { m.o[j] = m.w[j]! - P[j]!; m.ov[j] = fresh ? 0 : clamp(m.v[j]!, -14, 14); }
    // the transition offset: x(s) = (o + (ov + o/τ)s)·e^(-s/τ)
    const tau = m.tau, s = m.since, decay = Math.exp(-s / tau), live = s < tau * 12;
    const fx = ease(extK(st), dt), f4 = ease(0.4, dt), f3 = ease(0.3, dt);
    const r = av, wv = m.w, vv = m.v;
    const out = (j: number): number => live ? P[j]! + (m!.o[j]! + (m!.ov[j]! + m!.o[j]! / tau) * s) * decay : P[j]!;
    // joints others may also bend: what they added eases out at the old rate
    const put = (o: { [k in 'x' | 'y' | 'z']: number }, ax: 'x' | 'y' | 'z', j: number, k: number) => {
        const x = out(j), ext = o[ax] - wv[j]!;
        o[ax] = x + ext * (1 - k);
        if (dt > 0) vv[j] = (x - wv[j]!) / dt;
        wv[j] = x;
    };
    // the body's lean and roll are new: only ever add the change, so a minigame's own tumble or crouch is left alone
    const add = (o: { [k in 'x' | 'y' | 'z']: number }, ax: 'x' | 'y' | 'z', j: number) => {
        const x = out(j);
        o[ax] += x - wv[j]!;
        if (dt > 0) vv[j] = (x - wv[j]!) / dt;
        wv[j] = x;
    };
    put(r.armL.rotation, 'x', AX, fx); put(r.armR.rotation, 'x', ARX, fx);
    put(r.armL.rotation, 'z', ALZ, fx); put(r.armR.rotation, 'z', ARZ, fx);
    put(r.legL.rotation, 'x', LLX, fx); put(r.legR.rotation, 'x', LRX, fx);
    put(r.body.position, 'y', BY, f4);
    add(r.body.rotation, 'x', BRX);
    put(r.body.rotation, 'y', BRY, f3);
    add(r.body.rotation, 'z', BRZ);
    put(r.headPivot.rotation, 'x', HX, f3); put(r.headPivot.rotation, 'y', HY, f3); put(r.headPivot.rotation, 'z', HZ, f3);
}
