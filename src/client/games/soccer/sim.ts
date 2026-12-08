// One Wobbly Soccer match as data: the bodies, the score, the phase and its timers, the deadlock and the duel.
// `stepSim` is the old tickSim: COUNTDOWN (3 s) → PLAYING → GOAL (2 s) → a short READY → … → over. Pure: it
// reads and writes the state and pushes what happened into `s.ev` (sounds, dust, banners) for fx.ts to show.
// Visual-only things (particles, the banner on screen, shake, flash, the camera) live in `s.fx`, which the
// network never touches.

import { newBrain, resetBrain, scoredFor, think, type Brain } from './bots';
import { newFx, type FxState } from './fx';
import { DIG_COOLDOWN, DIG_MAX, applyDig, canDig, digAim, grounded, makeActor, releaseJump, resetActor, resolveCollision, updateActor, type Actor } from './physics';
import {
    BALL_R, BASE_GRAVITY, GOAL_H, GOAL_W, GOLD, GROUND, PLAYER_R, TEAM, fieldWidth, modeOf, mulberry32, targetGoals,
    type Diff, type Look, type SoccerCfg, type Team,
} from './rules';

export type Phase = 'countdown' | 'playing' | 'goal' | 'duel' | 'over';

/** deadlock → duel: 1 s of a pinned ball before the timer shows, then 3 s more; 4 s of mashing */
export const LOCK_WARN = 60;
export const LOCK_DUEL = 240;
export const DUEL_FRAMES = 240;
export const DUEL_STEP = 0.07;
/** a bot's taps a second in a duel */
export const DUEL_CPU_RATE: Record<Diff, number> = { easy: 5, normal: 7, hard: 9 };

export interface Duel {
    /** the tug of war: -1 red wins … 1 blue wins */
    v: number;
    frames: number;
    intro: number;
    taps: [number, number];
    ball: number;
    /** the blue and red players pinning the ball */
    pair: [number, number];
    cpuAcc: [number, number];
}

export type SimEvent =
    | { k: 'kick'; p: number; b: number; v: number }
    | { k: 'bounce'; b: number; v: number }
    | { k: 'land'; p: number; v: number }
    | { k: 'jump'; p: number; c: number }
    | { k: 'bump' }
    | { k: 'dig'; p: number; b: number; r: number }
    | { k: 'digMiss'; p: number }
    | { k: 'beep'; hi: boolean }
    | { k: 'whistle' }
    | { k: 'banner'; text: string; sub: string; color: string; dur: number; small: boolean }
    | { k: 'goal'; side: Team; b: number; x: number; y: number; sc: [number, number]; streak: number }
    | { k: 'duel'; b: number }
    | { k: 'tap'; team: Team }
    | { k: 'duelEnd'; w: Team; p: number }
    | { k: 'over'; w: Team; sc: [number, number] };

/** a player's buttons this step */
export interface Held { l: boolean; r: boolean; j: boolean; d: boolean }
export const NO_HELD: Held = { l: false, r: false, j: false, d: false };

export interface SimPlayer { team: Team; bot: boolean; lvl?: Diff; look: Look; name: string }

export interface SoccerState {
    cfg: SoccerCfg;
    fieldW: number;
    gravity: number;
    players: Actor[];
    balls: Actor[];
    phase: Phase;
    /** steps since the match began (the old tickCount): the network's clock */
    tick: number;
    countdown: number;
    short: boolean;
    lastBeep: number;
    goalTimer: number;
    matchOver: boolean;
    /** timed mode: frames left */
    matchFrames: number;
    /** frames played */
    elapsed: number;
    overtime: boolean;
    /** [blue, red] */
    score: [number, number];
    streak: number;
    lastScorer: 0 | Team;
    winner: 0 | Team;
    lockFrames: number;
    /** the pinned ball (-1 = none) */
    lockBall: number;
    lastLockSec: number;
    lockPair: [number, number] | null;
    duel: Duel | null;
    /** the bots' random numbers */
    seed: number;
    /** each player's buttons last step (to see presses and releases) */
    held: Held[];
    /** the bots' plans (index = player); null = a person */
    brains: (Brain | null)[];
    /** what happened this step (fx.ts shows it; the network sends it) */
    ev: SimEvent[];
    fx: FxState;
}

export const tmsOf = (s: SoccerState): number => s.tick * (1000 / 60);
export const controlsLive = (s: SoccerState): boolean => s.phase === 'playing' || s.phase === 'goal';

export function rand(s: SoccerState): number {
    s.seed = (s.seed + 0x6d2b79f5) | 0;
    let t = Math.imul(s.seed ^ (s.seed >>> 15), 1 | s.seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function banner(s: SoccerState, text: string, sub: string, color: string, dur: number, small = false): void {
    s.ev.push({ k: 'banner', text, sub, color, dur, small });
}

/** a new match: the field, the balls, everyone in their place, and the 3-2-1 */
export function createSim(cfg: SoccerCfg, roster: readonly SimPlayer[], seed = 1): SoccerState {
    const m = modeOf(cfg), FW = fieldWidth(cfg), c = FW / 2;
    const spots = (m.balls ?? 1) === 1 ? [[c, 150]] : [[c, 150], [c - 82, 80], [c + 82, 80]];
    const balls = spots.slice(0, m.balls ?? 1).map(([x, y]) => makeActor(x, y, BALL_R, false));
    // the old layoutTeams: standard 1v1 keeps the original 250 / 774 spawns
    const off = cfg.field === 'long' ? 524 : 262, two = roster.length > 2;
    const xs = two ? [c - off * 0.6, c + off * 0.6, c - off * 1.35, c + off * 1.35] : [c - off, c + off];
    const players = roster.map((r, i) => {
        const a = makeActor(xs[i] ?? c, GROUND - 40, PLAYER_R, true, r.team);
        a.isBot = r.bot; a.look = r.look;
        return a;
    });
    const s: SoccerState = {
        cfg, fieldW: FW, gravity: m.gravity ?? BASE_GRAVITY, players, balls,
        phase: 'countdown', tick: 0, countdown: 0, short: false, lastBeep: -1, goalTimer: 0, matchOver: false,
        matchFrames: cfg.time * 60, elapsed: 0, overtime: false, score: [0, 0], streak: 0, lastScorer: 0, winner: 0,
        lockFrames: 0, lockBall: -1, lastLockSec: -1, lockPair: null, duel: null,
        seed: (seed | 0) || 1, held: roster.map(() => ({ ...NO_HELD })), brains: roster.map((r) => (r.bot ? newBrain(r.lvl ?? 'normal') : null)),
        ev: [], fx: newFx(),
    };
    beginKickoff(s, false);
    return s;
}

export function resetPositions(s: SoccerState): void {
    for (const p of s.players) resetActor(p);
    for (const b of s.balls) resetActor(b);
    for (const b of s.brains) if (b) resetBrain(b);
    s.lockFrames = 0; s.lockBall = -1; s.lastLockSec = -1; s.duel = null; s.lockPair = null;
}

export function beginKickoff(s: SoccerState, short: boolean): void {
    resetPositions(s);
    s.phase = 'countdown';
    s.short = short;
    s.countdown = short ? 70 : 180;
    s.lastBeep = -1;
    if (!short) return;
    // a team one goal from winning: MATCH POINT instead of READY
    const goals = modeOf(s.cfg).kind === 'goals', t = targetGoals(s.cfg);
    if (goals && (s.score[0] === t - 1 || s.score[1] === t - 1)) banner(s, 'MATCH POINT', '', GOLD, 70, true);
    else banner(s, 'READY', '', '#ffffff', 70, true);
}

// ---------- buttons (people and bots press the same ones) ----------
export function pressJump(s: SoccerState, i: number): void {
    const p = s.players[i]; if (!p) return;
    if (s.phase === 'duel') { duelTap(s, p.playerNum); return; }
    if (controlsLive(s) || s.phase === 'countdown') p.isCharging = true;
}

export function releaseFor(s: SoccerState, i: number): void {
    const p = s.players[i]; if (!p) return;
    if (controlsLive(s)) {
        const willJump = p.y + p.radius >= GROUND - 5 && p.isCharging;
        const c = p.chargeAmount / p.maxCharge;
        releaseJump(p);
        if (willJump) s.ev.push({ k: 'jump', p: i, c });
    } else { p.isCharging = false; p.chargeAmount = 0; }
}

export function startDig(s: SoccerState, i: number): void {
    const p = s.players[i]; if (!p) return;
    if (!controlsLive(s) && s.phase !== 'countdown') return;
    p.digCharging = true;
    p.digCharge = 0;
}

export function releaseDig(s: SoccerState, i: number): void {
    const p = s.players[i]; if (!p || !p.digCharging) return;
    const ratio = p.digCharge / DIG_MAX;
    p.digCharging = false;
    p.digCharge = 0;
    doDig(s, i, ratio);
}

function doDig(s: SoccerState, i: number, ratio: number): void {
    const p = s.players[i];
    if (!controlsLive(s) || p.digCD > 0) return;
    let target = -1, best = Infinity;
    s.balls.forEach((b, k) => { if (canDig(p, b)) { const d = Math.abs(b.x - p.x); if (d < best) { best = d; target = k; } } });
    p.digAnim = 12;
    if (target >= 0) {
        applyDig(s.balls[target], digAim(p), ratio);
        p.digCD = DIG_COOLDOWN;
        s.ev.push({ k: 'dig', p: i, b: target, r: ratio });
    } else {
        p.digCD = 15;
        if (grounded(p)) s.ev.push({ k: 'digMiss', p: i });
    }
}

/**
 * A person's buttons for this step: presses and releases since the last step happen now (in the order the old
 * key handlers ran them: dig, then jump), and the lean is held.
 */
export function applyHeld(s: SoccerState, i: number, h: Held): void {
    const p = s.players[i], prev = s.held[i];
    if (!p || !prev) return;
    if (s.phase === 'duel') {
        if (h.j && !prev.j) duelTap(s, p.playerNum);
    } else {
        if (h.d && !prev.d) startDig(s, i);
        if (h.j && !prev.j) pressJump(s, i);
        if (!h.d && prev.d) releaseDig(s, i);
        if (!h.j && prev.j) releaseFor(s, i);
    }
    p.input.left = h.l; p.input.right = h.r;
    prev.l = h.l; prev.r = h.r; prev.j = h.j; prev.d = h.d;
}

/** a bot takes over a player (they left, or the match is a demo) */
export function makeBot(s: SoccerState, i: number, level: Diff): void {
    const p = s.players[i]; if (!p) return;
    p.input.left = p.input.right = false;
    p.isCharging = false; p.chargeAmount = 0; p.digCharging = false; p.digCharge = 0;
    p.isBot = true;
    s.brains[i] = newBrain(level);
    s.held[i] = { ...NO_HELD };
}

// ---------- one step ----------
function physicsStep(s: SoccerState): void {
    const tms = tmsOf(s);
    // the bots think (the people pressed their buttons before the step)
    s.players.forEach((p, i) => {
        const B = s.brains[i];
        if (!B || !p.isBot) return;
        think(B, p, s, tms, s.players, s.balls, {
            press: () => pressJump(s, i), release: () => releaseFor(s, i), digStart: () => startDig(s, i), digRelease: () => releaseDig(s, i),
            live: () => controlsLive(s), rand: () => rand(s),
        });
    });
    const land = (a: Actor, v: number) => {
        if (a.isPlayer) { if (v > 7) s.ev.push({ k: 'land', p: s.players.indexOf(a), v }); }
        else if (v > 2.5) s.ev.push({ k: 'bounce', b: s.balls.indexOf(a), v });
    };
    for (const p of s.players) updateActor(p, s, tms, land);
    for (const b of s.balls) updateActor(b, s, tms, land);
    s.balls.forEach((b, bi) => s.players.forEach((p, pi) => {
        const h = resolveCollision(p, b);
        if (h >= 1.5) s.ev.push({ k: 'kick', p: pi, b: bi, v: h });
    }));
    for (let i = 0; i < s.players.length; i++) for (let j = i + 1; j < s.players.length; j++) {
        if (resolveCollision(s.players[i], s.players[j]) > 5) s.ev.push({ k: 'bump' });
    }
    for (let i = 0; i < s.balls.length; i++) for (let j = i + 1; j < s.balls.length; j++) resolveCollision(s.balls[i], s.balls[j]);
    for (const p of s.players) {
        if (p.digCD > 0) p.digCD--;
        if (p.digAnim > 0) p.digAnim--;
        if (p.digCharging && p.digCharge < DIG_MAX && grounded(p)) p.digCharge++;
        p.wasFull = p.chargeAmount === p.maxCharge;
    }
    for (const b of s.balls) b.spin += b.vx / b.radius;
}

function checkGoals(s: SoccerState): boolean {
    for (let i = 0; i < s.balls.length; i++) {
        const side = scoredFor(s.balls[i], s.fieldW);
        if (side) { goalScored(s, side, i); return true; }
    }
    return false;
}

function goalScored(s: SoccerState, side: Team, bi: number): void {
    s.score[side - 1]++;
    const kind = modeOf(s.cfg).kind;
    s.matchOver = kind === 'endless' ? false : kind === 'time' ? s.overtime : s.score[side - 1] >= targetGoals(s.cfg);
    s.streak = side === s.lastScorer ? s.streak + 1 : 1;
    s.lastScorer = side;
    s.phase = 'goal';
    s.goalTimer = 120;
    const b = s.balls[bi];
    s.ev.push({ k: 'goal', side, b: bi, x: b.x, y: b.y, sc: [s.score[0], s.score[1]], streak: s.streak });
}

/** admin power: a goal for `side` right now, as if the first ball went in (the sim only) */
export function forceGoal(s: SoccerState, side: Team): void {
    if (s.phase === 'over' || s.phase === 'goal' || !s.balls.length) return;
    s.duel = null; s.lockFrames = 0; s.lockBall = -1; s.lockPair = null;
    const b = s.balls[0];
    b.x = side === 1 ? s.fieldW - GOAL_W / 2 : GOAL_W / 2; b.y = GROUND - b.radius; b.vx = 0; b.vy = 0;
    goalScored(s, side, 0);
}

export function endMatch(s: SoccerState): void {
    s.phase = 'over';
    s.winner = s.score[0] > s.score[1] ? 1 : 2;
    s.ev.push({ k: 'over', w: s.winner, sc: [s.score[0], s.score[1]] });
}

// ---------- deadlock → duel ----------
function findLockedBall(s: SoccerState): number {
    for (let bi = 0; bi < s.balls.length; bi++) {
        const b = s.balls[bi];
        if (b.y < GROUND - 90) continue;                   // the ball must be low
        if (Math.hypot(b.vx, b.vy) > 2.5) continue;        // and barely moving
        const near = s.players.map((p, i) => i).filter((i) => { const p = s.players[i]; return grounded(p) && Math.hypot(b.x - p.x, b.y - p.y) < p.radius + b.radius + 16; });
        for (const a of near) {
            if (s.players[a].playerNum !== 1) continue;
            for (const c of near) {
                if (s.players[c].playerNum !== 2) continue;
                const A = s.players[a], C = s.players[c];
                // squeezed between a blue and a red player
                if (b.x > Math.min(A.x, C.x) && b.x < Math.max(A.x, C.x)) { s.lockPair = [a, c]; return bi; }
            }
        }
    }
    return -1;
}

function updateDeadlock(s: SoccerState): void {
    const b = findLockedBall(s);
    if (b >= 0) { s.lockFrames++; s.lockBall = b; }
    else { s.lockFrames = Math.max(0, s.lockFrames - 3); if (s.lockFrames === 0) s.lockBall = -1; }
    if (s.lockFrames >= LOCK_WARN && b >= 0) {
        const sec = Math.ceil((LOCK_DUEL - s.lockFrames) / 60);
        if (sec > 0 && sec !== s.lastLockSec) { s.lastLockSec = sec; s.ev.push({ k: 'beep', hi: false }); }
    } else if (s.lockFrames < LOCK_WARN) s.lastLockSec = -1;
    if (s.lockFrames >= LOCK_DUEL && s.lockBall >= 0) startDuel(s, s.lockBall);
}

function startDuel(s: SoccerState, b: number): void {
    s.phase = 'duel';
    s.duel = { v: 0, frames: DUEL_FRAMES, intro: 45, taps: [0, 0], ball: b, cpuAcc: [0, 0], pair: s.lockPair ?? [0, 1] };
    s.lockFrames = 0; s.lockBall = -1; s.lastLockSec = -1;
    for (const p of s.players) { p.isCharging = false; p.chargeAmount = 0; p.input.left = p.input.right = false; }
    for (const B of s.brains) if (B) resetBrain(B);
    s.ev.push({ k: 'duel', b });
}

export function duelTap(s: SoccerState, team: Team): void {
    const d = s.duel;
    if (s.phase !== 'duel' || !d || d.intro > 0) return;
    d.taps[team - 1]++;
    d.v = Math.max(-1, Math.min(1, d.v + (team === 1 ? DUEL_STEP : -DUEL_STEP)));
    s.ev.push({ k: 'tap', team });
    if (Math.abs(d.v) >= 1) endDuel(s, d.v > 0 ? 1 : 2);
}

function endDuel(s: SoccerState, w: Team): void {
    const d = s.duel!;
    const win = s.players[d.pair[w - 1]], lose = s.players[d.pair[w === 1 ? 1 : 0]];
    const dir = w === 1 ? 1 : -1;   // the winner's attacking direction
    const b = s.balls[d.ball];
    // the ball pops out in front of the winner
    b.x = Math.max(b.radius + 1, Math.min(s.fieldW - b.radius - 1, win.x + dir * (win.radius + b.radius + 4)));
    b.y = GROUND - b.radius - 4;
    b.vx = dir * 4; b.vy = -5;
    // the loser gets knocked back out of the way
    if (dir * (lose.x - win.x) > 0) {
        lose.x = Math.max(lose.radius, Math.min(s.fieldW - lose.radius, b.x + dir * (lose.radius + b.radius + 24)));
        lose.vx = dir * 7;
    } else lose.vx = -dir * 7;
    lose.vy = -11;
    lose.angularVelocity += dir * 0.5;
    win.vx = 0;
    s.duel = null;
    s.phase = 'playing';
    s.ev.push({ k: 'duelEnd', w, p: d.pair[w - 1] });
}

/** one 60 Hz step of the match (the old tickSim, without its drawing) */
export function stepSim(s: SoccerState): void {
    s.tick++;
    switch (s.phase) {
        case 'countdown':
            s.countdown--;
            if (!s.short) {
                const sec = Math.ceil(s.countdown / 60);
                if (sec > 0 && sec !== s.lastBeep) { s.lastBeep = sec; s.ev.push({ k: 'beep', hi: false }); banner(s, String(sec), '', '#ffffff', 60); }
            }
            if (s.countdown <= 0) { s.phase = 'playing'; s.ev.push({ k: 'whistle' }); banner(s, 'GO!', '', GOLD, 45); }
            break;
        case 'playing': {
            physicsStep(s);
            s.elapsed++;
            if (checkGoals(s)) break;
            updateDeadlock(s);
            if (s.phase !== 'playing') break;   // a duel began
            if (modeOf(s.cfg).kind === 'time' && !s.overtime) {
                s.matchFrames--;
                const sec = Math.ceil(s.matchFrames / 60);
                if (s.matchFrames % 60 === 0 && sec > 0 && sec <= 5) s.ev.push({ k: 'beep', hi: true });
                if (s.matchFrames <= 0) {
                    s.matchFrames = 0;
                    s.ev.push({ k: 'whistle' });
                    if (s.score[0] !== s.score[1]) { endMatch(s); break; }
                    s.overtime = true;
                    banner(s, 'OVERTIME', 'Next goal wins', GOLD, 120);
                }
            }
            break;
        }
        case 'duel': {
            const d = s.duel!;
            if (d.intro > 0) { d.intro--; break; }
            d.frames--;
            // a bot on either side of the duel mashes at its own speed
            for (const team of [1, 2] as const) {
                const pi = d.pair[team - 1], B = s.brains[pi];
                if (!B || !s.players[pi]?.isBot) continue;
                d.cpuAcc[team - 1] += (DUEL_CPU_RATE[B.level] ?? 7) / 60 * (0.6 + rand(s) * 0.8);
                while (s.phase === 'duel' && d.cpuAcc[team - 1] >= 1) { d.cpuAcc[team - 1]--; duelTap(s, team); }
            }
            if (s.phase === 'duel' && d.frames <= 0) endDuel(s, d.v > 0 ? 1 : d.v < 0 ? 2 : rand(s) < 0.5 ? 1 : 2);
            break;
        }
        case 'goal':
            physicsStep(s);   // players keep wobbling; goals aren't counted
            s.goalTimer--;
            if (s.goalTimer <= 0) { if (s.matchOver) endMatch(s); else beginKickoff(s, true); }
            break;
        case 'over':
            break;
    }
}

/** the team colours, for whoever needs them with the state */
export { TEAM, GOAL_W, GOAL_H };

/** a quick roster for tests and demos: `n` a side, all bots */
export function botRoster(n: 1 | 2, level: Diff = 'normal'): SimPlayer[] {
    const r = mulberry32(n * 31);
    const hats = ['none', 'crown', 'cap', 'party', 'viking', 'tophat'];
    const out: SimPlayer[] = [];
    for (let i = 0; i < n * 2; i++) out.push({ team: (i % 2 ? 2 : 1) as Team, bot: true, lvl: level, name: 'Bot', look: { skin: 'classic', hat: hats[Math.floor(r() * hats.length)], boots: 'none', acc: 'none' } });
    return out;
}
