// Wobbly Soccer over the mesh, the old game's model: one game (the sim) runs the whole match from everyone's
// buttons; the others send their buttons and draw the sim's snapshots a little in the past, their own blob drawn
// ahead (visual only).
//
//   input  (player → everyone, unreliable, on every change and 20 times a second): 5 bytes, see encodeInput
//   frame  (sim → everyone, unreliable, 20 a second): the whole match, about 200 bytes, plus the small events of
//          the last 12 steps (kicks, bounces, jumps, digs, beeps), so a dropped frame loses no sound
//   events (sim → everyone, reliable JSON): banners, goals, the duel, the end ({ t: 'ev', at, e })
//
// Every client keeps the whole state from the frames, so any of them can take over as the sim.

import type { Actor } from './physics';
import type { Phase, SimEvent, SoccerState } from './sim';

export const FRAME_TAG = 0x53, INPUT_TAG = 0x49;
const PHASES: Phase[] = ['countdown', 'playing', 'goal', 'duel', 'over'];

/** the events that ride in frames (the rest are sent reliably) */
const SMALL = ['kick', 'bounce', 'land', 'jump', 'bump', 'dig', 'digMiss', 'beep', 'tap'] as const;
type SmallEvent = Extract<SimEvent, { k: (typeof SMALL)[number] }>;
export const isSmall = (e: SimEvent): e is SmallEvent => (SMALL as readonly string[]).includes(e.k);
export interface TimedEvent { at: number; e: SimEvent }
/** how many steps of small events each frame repeats */
export const EVENT_WINDOW = 12;

const PER_PLAYER = 33, PER_BALL = 20, PER_EVENT = 8, DUEL_BYTES = 22, HEAD = 38;

export interface PlayerSnap {
    x: number; y: number; vx: number; vy: number; angle: number; angularVelocity: number; targetAngle: number;
    chargeAmount: number; isCharging: boolean; digCharging: boolean; left: boolean; right: boolean; isBot: boolean; wasFull: boolean;
    digCharge: number; digAnim: number; digCD: number;
}
export interface BallSnap { x: number; y: number; vx: number; vy: number; spin: number }
export interface Snap {
    tick: number; phase: Phase; short: boolean; matchOver: boolean; overtime: boolean;
    countdown: number; goalTimer: number; matchFrames: number; elapsed: number;
    score: [number, number]; streak: number; lastScorer: 0 | 1 | 2; winner: 0 | 1 | 2;
    lockFrames: number; lockBall: number; lockPair: [number, number] | null; lastLockSec: number; seed: number;
    duel: SoccerState['duel'];
    players: PlayerSnap[]; balls: BallSnap[]; events: TimedEvent[];
}

const u8 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const u16 = (v: number) => Math.max(0, Math.min(65535, Math.round(v)));
const i8 = (v: number) => Math.max(-128, Math.min(127, Math.round(v)));

export function encodeFrame(s: SoccerState, events: readonly TimedEvent[] = []): Uint8Array {
    const ev = events.filter((x) => isSmall(x.e) && s.tick - x.at < EVENT_WINDOW && s.tick >= x.at).slice(-255);
    const size = HEAD + (s.duel ? DUEL_BYTES : 0) + s.players.length * PER_PLAYER + s.balls.length * PER_BALL + ev.length * PER_EVENT;
    const buf = new Uint8Array(size), d = new DataView(buf.buffer);
    d.setUint8(0, FRAME_TAG);
    d.setUint32(1, s.tick >>> 0);
    d.setUint8(5, PHASES.indexOf(s.phase));
    d.setUint8(6, (s.short ? 1 : 0) | (s.matchOver ? 2 : 0) | (s.overtime ? 4 : 0) | (s.duel ? 8 : 0) | (s.lockPair ? 16 : 0));
    d.setUint16(7, u16(s.countdown)); d.setUint16(9, u16(s.goalTimer)); d.setUint16(11, u16(s.matchFrames));
    d.setUint32(13, s.elapsed >>> 0);
    d.setUint16(17, u16(s.score[0])); d.setUint16(19, u16(s.score[1])); d.setUint16(21, u16(s.streak));
    d.setUint8(23, s.lastScorer); d.setUint8(24, s.winner);
    d.setUint16(25, u16(s.lockFrames)); d.setInt8(27, i8(s.lockBall));
    d.setInt8(28, i8(s.lockPair?.[0] ?? -1)); d.setInt8(29, i8(s.lockPair?.[1] ?? -1)); d.setInt8(30, i8(s.lastLockSec));
    d.setInt32(31, s.seed | 0);
    d.setUint8(35, s.players.length); d.setUint8(36, s.balls.length); d.setUint8(37, ev.length);
    let o = HEAD;
    if (s.duel) {
        const D = s.duel;
        d.setFloat32(o, D.v); d.setInt16(o + 4, Math.max(-32768, Math.min(32767, D.frames))); d.setUint8(o + 6, u8(D.intro));
        d.setUint16(o + 7, u16(D.taps[0])); d.setUint16(o + 9, u16(D.taps[1]));
        d.setUint8(o + 11, u8(D.ball)); d.setUint8(o + 12, u8(D.pair[0])); d.setUint8(o + 13, u8(D.pair[1]));
        d.setFloat32(o + 14, D.cpuAcc[0]); d.setFloat32(o + 18, D.cpuAcc[1]);
        o += DUEL_BYTES;
    }
    for (const p of s.players) {
        for (const v of [p.x, p.y, p.vx, p.vy, p.angle, p.angularVelocity, p.targetAngle]) { d.setFloat32(o, v); o += 4; }
        d.setUint8(o++, u8(p.chargeAmount));
        d.setUint8(o++, (p.isCharging ? 1 : 0) | (p.digCharging ? 2 : 0) | (p.input.left ? 4 : 0) | (p.input.right ? 8 : 0) | (p.isBot ? 16 : 0) | (p.wasFull ? 32 : 0));
        d.setUint8(o++, u8(p.digCharge)); d.setUint8(o++, u8(p.digAnim)); d.setUint8(o++, u8(p.digCD));
    }
    for (const b of s.balls) for (const v of [b.x, b.y, b.vx, b.vy, b.spin]) { d.setFloat32(o, v); o += 4; }
    for (const { at, e } of ev) {
        const E = e as SmallEvent;
        d.setUint8(o, SMALL.indexOf(E.k)); d.setUint8(o + 1, s.tick - at);
        let a = 0, b = 0, v = 0;
        switch (E.k) {
            case 'kick': a = E.p; b = E.b; v = E.v; break;
            case 'bounce': b = E.b; v = E.v; break;
            case 'land': a = E.p; v = E.v; break;
            case 'jump': a = E.p; v = E.c; break;
            case 'dig': a = E.p; b = E.b; v = E.r; break;
            case 'digMiss': a = E.p; break;
            case 'beep': a = E.hi ? 1 : 0; break;
            case 'tap': a = E.team; break;
            case 'bump': break;
        }
        d.setUint8(o + 2, u8(a)); d.setUint8(o + 3, u8(b)); d.setFloat32(o + 4, v);
        o += PER_EVENT;
    }
    return buf;
}

export const isFrame = (b: Uint8Array): boolean => b.length >= HEAD && b[0] === FRAME_TAG;

export function decodeFrame(buf: Uint8Array): Snap | null {
    if (!isFrame(buf)) return null;
    const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const ph = PHASES[d.getUint8(5)], fl = d.getUint8(6);
    if (!ph) return null;
    const np = d.getUint8(35), nb = d.getUint8(36), ne = d.getUint8(37), hasDuel = !!(fl & 8);
    if (buf.length < HEAD + (hasDuel ? DUEL_BYTES : 0) + np * PER_PLAYER + nb * PER_BALL + ne * PER_EVENT) return null;
    const tick = d.getUint32(1);
    const snap: Snap = {
        tick, phase: ph, short: !!(fl & 1), matchOver: !!(fl & 2), overtime: !!(fl & 4),
        countdown: d.getUint16(7), goalTimer: d.getUint16(9), matchFrames: d.getUint16(11), elapsed: d.getUint32(13),
        score: [d.getUint16(17), d.getUint16(19)], streak: d.getUint16(21),
        lastScorer: (d.getUint8(23) % 3) as 0 | 1 | 2, winner: (d.getUint8(24) % 3) as 0 | 1 | 2,
        lockFrames: d.getUint16(25), lockBall: d.getInt8(27), lockPair: fl & 16 ? [d.getInt8(28), d.getInt8(29)] : null, lastLockSec: d.getInt8(30),
        seed: d.getInt32(31), duel: null, players: [], balls: [], events: [],
    };
    let o = HEAD;
    if (hasDuel) {
        snap.duel = {
            v: d.getFloat32(o), frames: d.getInt16(o + 4), intro: d.getUint8(o + 6), taps: [d.getUint16(o + 7), d.getUint16(o + 9)],
            ball: d.getUint8(o + 11), pair: [d.getUint8(o + 12), d.getUint8(o + 13)], cpuAcc: [d.getFloat32(o + 14), d.getFloat32(o + 18)],
        };
        o += DUEL_BYTES;
    }
    for (let i = 0; i < np; i++) {
        const f = (k: number) => d.getFloat32(o + k * 4), b = d.getUint8(o + 29);
        snap.players.push({
            x: f(0), y: f(1), vx: f(2), vy: f(3), angle: f(4), angularVelocity: f(5), targetAngle: f(6),
            chargeAmount: d.getUint8(o + 28), isCharging: !!(b & 1), digCharging: !!(b & 2), left: !!(b & 4), right: !!(b & 8), isBot: !!(b & 16), wasFull: !!(b & 32),
            digCharge: d.getUint8(o + 30), digAnim: d.getUint8(o + 31), digCD: d.getUint8(o + 32),
        });
        o += PER_PLAYER;
    }
    for (let i = 0; i < nb; i++) { snap.balls.push({ x: d.getFloat32(o), y: d.getFloat32(o + 4), vx: d.getFloat32(o + 8), vy: d.getFloat32(o + 12), spin: d.getFloat32(o + 16) }); o += PER_BALL; }
    for (let i = 0; i < ne; i++) {
        const k = SMALL[d.getUint8(o)], at = tick - d.getUint8(o + 1), a = d.getUint8(o + 2), b = d.getUint8(o + 3), v = d.getFloat32(o + 4);
        o += PER_EVENT;
        let e: SimEvent | null = null;
        switch (k) {
            case 'kick': e = { k, p: a, b, v }; break;
            case 'bounce': e = { k, b, v }; break;
            case 'land': e = { k, p: a, v }; break;
            case 'jump': e = { k, p: a, c: v }; break;
            case 'dig': e = { k, p: a, b, r: v }; break;
            case 'digMiss': e = { k, p: a }; break;
            case 'beep': e = { k, hi: a === 1 }; break;
            case 'tap': e = { k, team: a === 2 ? 2 : 1 }; break;
            case 'bump': e = { k }; break;
        }
        if (e && Number.isFinite(v)) snap.events.push({ at, e });
    }
    return snap;
}

const fin = (v: number, d = 0) => (Number.isFinite(v) ? v : d);

/** copy a frame into a state (positions and all the match's numbers; the look, names and fx stay) */
export function applySnap(s: SoccerState, f: Snap): void {
    s.tick = f.tick; s.phase = f.phase; s.short = f.short; s.matchOver = f.matchOver; s.overtime = f.overtime;
    s.countdown = f.countdown; s.goalTimer = f.goalTimer; s.matchFrames = f.matchFrames; s.elapsed = f.elapsed;
    s.score = [f.score[0], f.score[1]]; s.streak = f.streak; s.lastScorer = f.lastScorer; s.winner = f.winner;
    s.lockFrames = f.lockFrames; s.lockBall = f.lockBall < s.balls.length ? f.lockBall : -1; s.lastLockSec = f.lastLockSec;
    s.lockPair = f.lockPair && f.lockPair.every((i) => i >= 0 && i < s.players.length) ? [f.lockPair[0], f.lockPair[1]] : null;
    s.seed = f.seed;
    const D = f.duel;
    s.duel = D && D.ball < s.balls.length && D.pair.every((i) => i < s.players.length) ? { ...D, taps: [D.taps[0], D.taps[1]], pair: [D.pair[0], D.pair[1]], cpuAcc: [fin(D.cpuAcc[0]), fin(D.cpuAcc[1])], v: fin(D.v) } : null;
    f.players.forEach((q, i) => {
        const p = s.players[i]; if (!p) return;
        p.x = fin(q.x, p.x); p.y = fin(q.y, p.y); p.vx = fin(q.vx); p.vy = fin(q.vy);
        p.angle = fin(q.angle); p.angularVelocity = fin(q.angularVelocity); p.targetAngle = fin(q.targetAngle);
        p.chargeAmount = Math.min(p.maxCharge, q.chargeAmount); p.isCharging = q.isCharging; p.digCharging = q.digCharging;
        p.input.left = q.left; p.input.right = q.right; p.isBot = q.isBot; p.wasFull = q.wasFull;
        p.digCharge = q.digCharge; p.digAnim = q.digAnim; p.digCD = q.digCD;
    });
    f.balls.forEach((q, i) => { const b = s.balls[i]; if (!b) return; b.x = fin(q.x, b.x); b.y = fin(q.y, b.y); b.vx = fin(q.vx); b.vy = fin(q.vy); b.spin = fin(q.spin); });
}

// ---------- a player's buttons ----------
export interface InputFrame { i: number; l: boolean; r: boolean; j: boolean; d: boolean; jc: number; dc: number }

/** my buttons: held flags plus how many times jump and dig were pressed (so a quick tap survives a dropped frame) */
export function encodeInput(f: InputFrame): Uint8Array {
    return new Uint8Array([INPUT_TAG, f.i & 255, (f.l ? 1 : 0) | (f.r ? 2 : 0) | (f.j ? 4 : 0) | (f.d ? 8 : 0), f.jc & 255, f.dc & 255]);
}

export function decodeInput(b: Uint8Array): InputFrame | null {
    if (b.length < 5 || b[0] !== INPUT_TAG) return null;
    return { i: b[1], l: !!(b[2] & 1), r: !!(b[2] & 2), j: !!(b[2] & 4), d: !!(b[2] & 8), jc: b[3], dc: b[4] };
}

// ---------- reliable events ----------
const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);
const str = (v: unknown, max = 60): string | null => (typeof v === 'string' ? v.slice(0, max) : null);

/** a reliable event from the wire, checked; null when it doesn't make sense */
export function checkEvent(raw: unknown, s: SoccerState): SimEvent | null {
    if (!raw || typeof raw !== 'object') return null;
    const e = raw as Record<string, unknown>;
    const team = e.side === 1 || e.side === 2 ? e.side : e.w === 1 || e.w === 2 ? e.w : null;
    switch (e.k) {
        case 'whistle': return { k: 'whistle' };
        case 'banner': {
            const text = str(e.text, 24), sub = str(e.sub ?? '', 80), color = str(e.color, 24), dur = num(e.dur, 1, 300);
            if (text === null || sub === null || !color || !/^#[0-9a-f]{3,8}$/i.test(color) || dur === null) return null;
            return { k: 'banner', text, sub, color, dur, small: !!e.small };
        }
        case 'goal': {
            const b = num(e.b, 0, s.balls.length - 1), x = num(e.x, -4096, 4096), y = num(e.y, -4096, 4096), streak = num(e.streak, 0, 999);
            const sc = Array.isArray(e.sc) ? e.sc.map((v) => num(v, 0, 65535)) : [];
            if (!team || b === null || x === null || y === null || streak === null || sc.length !== 2 || sc.some((v) => v === null)) return null;
            return { k: 'goal', side: team, b, x, y, sc: [sc[0]!, sc[1]!], streak };
        }
        case 'duel': { const b = num(e.b, 0, s.balls.length - 1); return b === null ? null : { k: 'duel', b }; }
        case 'duelEnd': { const p = num(e.p, 0, s.players.length - 1); return !team || p === null ? null : { k: 'duelEnd', w: team, p }; }
        case 'over': {
            const sc = Array.isArray(e.sc) ? e.sc.map((v) => num(v, 0, 65535)) : [];
            if (!team || sc.length !== 2 || sc.some((v) => v === null)) return null;
            return { k: 'over', w: team, sc: [sc[0]!, sc[1]!] };
        }
    }
    return null;
}

/** what the bodies are doing, for tests and the TV: a plain copy */
export const posOf = (a: Actor) => ({ x: a.x, y: a.y, vx: a.vx, vy: a.vy, angle: a.angle });
