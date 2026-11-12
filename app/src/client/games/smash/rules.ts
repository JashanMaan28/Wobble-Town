// Wobbly Smash's rules as plain numbers and functions (no three.js, no DOM), so they can be tested: the hand-tuned
// constants, the shuttle's flight, the shot solver, where a shuttle landing scores, the score and who serves next,
// swing charge and smash strength, and who plays on which team.
//
// The game runs in metres in court space: the net is at z = 0, team 0 plays on +z (side +1), team 1 on -z.
// Characters move in studs: SMS studs to a metre.

import { GRAV, JUMP } from '../../engine/constants';
import { clamp, lerp, seededRng, type Rng } from '../../engine/math';
import { randomAvatar } from '../../engine/avatar/items';
import type { Json } from '../../../shared/protocol';
import type { LobbyPlayer, RosterEntry } from '../types';
import { isPower, isUlt, POWER_IDS, ULT_IDS, type DiffId, type PowerId, type UltId } from './info';

// ---------- the hand-tuned numbers ----------
/** studs to a metre */
export const SMS = 3;
/** half length, half width (the glass side walls sit on the sidelines), net height */
export const L = 10, HW = 5.2, NET = 1.55;
/** shuttle gravity, quadratic drag (floaty: about 12 m/s terminal), radius; the fixed step */
export const G = 7, K = 0.05, SR = 0.07, DT = 1 / 60;
/** wall bounciness, how high a set goes */
export const WALL_E = 0.85, SET_APEX = 6.0;
/** launch angles for normal hits: high and slow */
export const LOB = [1.0, 1.12, 1.25, 1.35] as const;
export const SPEED = 6.6, DASH_V = 18, DASH_T = 0.15, DASH_CD = 2.0;
/** after a swing or a set (hit or miss) you wait this long before the next */
export const SWING_CD = 0.5, SET_CD = 0.55;
/** generous: reach + the shuttle's own hit radius */
export const REACH = 3.0, RY = 1.45, REACH_UP = 3.0, BIRDIE_R = 0.6, SWING_WIN = 0.42, CHARGE_T = 0.75;
/** in a match you fall at 45% gravity (and 45% of that again near the top): same height, much more air time */
export const JUMP_K = 0.45, JUMP_HANG = 0.45;
/** jump height (m) and time to the top (s) */
export const JUMP_APEX = (JUMP * JUMP) / (2 * GRAV) / SMS * 1.1, JUMP_UP = JUMP / (GRAV * Math.sqrt(JUMP_K)) * 1.15;
export const COL = ['#00d2ff', '#ff3838'] as const;
export const SIDE = [1, -1] as const;
/** servers stand on the back line */
export const SERVE_Z = L - 0.6;
/** a shot this high or higher can be a smash */
export const SMASH_Y = 1.6;
/** how long the point banner stays before the next serve, and before the results */
export const POINT_T = 2.2, ENDING_T = 2.4;
/** online results stay up this long before everyone goes back to the lobby */
export const RESULTS_FOR = 20;

export interface Diff { react: number; err: number; speed: number; whiff: number; smash: number; set: number; power: number; jump: number; leave: number }
export const DIFF: Record<DiffId, Diff> = {
    easy: { react: 0.34, err: 1.6, speed: 0.74, whiff: 0.14, smash: 0.12, set: 0.25, power: 0.08, jump: 0.2, leave: 0.2 },
    normal: { react: 0.2, err: 0.9, speed: 0.88, whiff: 0.05, smash: 0.3, set: 0.45, power: 0.22, jump: 0.6, leave: 0.6 },
    hard: { react: 0.11, err: 0.45, speed: 0.98, whiff: 0.015, smash: 0.5, set: 0.6, power: 0.4, jump: 0.9, leave: 0.9 },
};
/** where each player stands, by team size and place in the team (x, distance from the net) */
export const FORM: Record<number, [number, number][]> = { 1: [[0, 5.8]], 2: [[-2.4, 5.6], [2.4, 5.6]], 3: [[0, 7.2], [-2.9, 4.0], [2.9, 4.0]] };
export const BOT_NAMES: readonly (readonly [string, string])[] = [['Shuttle Bug', 'shuttlebug'], ['Net Gain', 'netgain'], ['Drop Shot Dot', 'dropshotdot'], ['Smashley', 'smashley'], ['Birdie Sanders', 'birdie_s'],
    ['Lob Ster', 'lobster'], ['Feather Weight', 'featherwt'], ['Rally Ralph', 'rallyralph'], ['Clear Skies', 'clearskies'], ['Deuce Wayne', 'deucewayne']];
export const TARGETS = [7, 11, 15, 21] as const;

/** keep z on one side of the net: side * clamp(z * side, a, b) */
export const zc = (z: number, side: number, a: number, b: number): number => side * clamp(z * side, a, b);

// ---------- settings ----------
export interface SmashCfg { size: number; diff: DiffId; target: number }
export function normCfg(c: Record<string, Json>): SmashCfg {
    const size = Number(c.size), target = Number(c.target);
    return {
        size: [1, 2, 3].includes(size) ? size : 1,
        diff: c.diff === 'easy' || c.diff === 'hard' ? c.diff : 'normal',
        target: (TARGETS as readonly number[]).includes(target) ? target : 11,
    };
}

// ---------- the shuttle ----------
export interface Shuttle { px: number; py: number; pz: number; vx: number; vy: number; vz: number; curve: number; netted: boolean }
export const newShuttle = (): Shuttle => ({ px: 0, py: 1, pz: 0, vx: 0, vy: 0, vz: 0, curve: 0, netted: false });

/** what happened in one step of flight */
export const EV = { none: 0, wall: 1, net: 2, ground: 3 } as const;

/** one step of flight: gravity, drag, the Swerve bend, the side walls, the net, the floor */
export function simStep(s: Shuttle, dt: number): number {
    s.vy -= G * dt;
    const sp = Math.hypot(s.vx, s.vy, s.vz), f = 1 / (1 + K * sp * dt);
    s.vx *= f; s.vy *= f; s.vz *= f;
    if (s.curve) s.vx += s.curve * dt;
    const oz = s.pz;
    s.px += s.vx * dt; s.py += s.vy * dt; s.pz += s.vz * dt;
    let ev: number = EV.none;
    if (s.px > HW - SR) { s.px = HW - SR; s.vx = -Math.abs(s.vx) * WALL_E; s.curve = 0; ev = EV.wall; }
    else if (s.px < -HW + SR) { s.px = -HW + SR; s.vx = Math.abs(s.vx) * WALL_E; s.curve = 0; ev = EV.wall; }
    if ((oz > 0) !== (s.pz > 0) && s.py < NET && s.py > 0) { const sg = oz > 0 ? 1 : -1; s.pz = sg * 0.06; s.vz = -s.vz * 0.15; s.vx *= 0.4; s.vy = Math.min(s.vy, 0) * 0.3; s.curve = 0; s.netted = true; ev = EV.net; }
    if (s.py <= SR) { s.py = SR; ev = EV.ground; }
    return ev;
}

export interface Landing { x: number; z: number; t: number; netted: boolean; path: number; wall: { x: number; y: number; z: number } | null }
const SIM = newShuttle();
/** fly a shot to the floor (at most 9 s) */
export function simLand(px: number, py: number, pz: number, vx: number, vy: number, vz: number, curve: number): Landing {
    Object.assign(SIM, { px, py, pz, vx, vy, vz, curve, netted: false });
    let t = 0, path = 0, wall: Landing['wall'] = null;
    while (t < 9) {
        const x = SIM.px, z = SIM.pz; t += DT;
        const ev = simStep(SIM, DT);
        path += Math.hypot(SIM.px - x, SIM.pz - z);
        if (ev === EV.wall && !wall) wall = { x: SIM.px, y: SIM.py, z: SIM.pz };
        if (ev === EV.ground) break;
    }
    return { x: SIM.px, z: SIM.pz, t, netted: SIM.netted, path, wall };
}

export type ShotKind = 'smash' | 'drive' | 'lob' | 'lift' | 'set' | 'serve';
export interface Shot { v: [number, number, number]; kind: ShotKind }

/** the speed of a smash: 29 m/s tapped, 36 fully charged; Overdrive adds 22% */
export const smashSpeed = (charge: number, overdrive = false): number => lerp(29, 36, Math.min(1, charge)) * (overdrive ? 1.22 : 1);
/** how far through the charge a held swing is (0 for a tap, 1 when it's full) */
export const chargeOf = (heldFor: number): number => clamp((heldFor - 0.12) / (CHARGE_T - 0.12), 0, 1);

/**
 * The launch for a shot from (fx, fy, fz) that lands near (tx, tz) on the other side (bots and serves aim this way).
 * Smashes and drives fly flat and fast; everything else arcs. A target past a side wall is a bank shot.
 */
export function solveShot(fx: number, fy: number, fz: number, side: number, tx: number, tz: number, kind: ShotKind, charge: number, curve: number, mul = 1, rel = 0.6): Shot {
    let dx = tx - fx, dz = tz - fz; const D = Math.hypot(dx, dz) || 1; dx /= D; dz /= D;
    const fire = (sp: number, th: number) => simLand(fx, fy, fz, dx * sp * Math.cos(th), sp * Math.sin(th), dz * sp * Math.cos(th), curve);
    // a target past the side wall is a bank shot: measure the distance along the (bouncing) path instead
    const wall = Math.abs(tx) > HW - 0.05;
    const proj = wall ? (r: Landing) => r.path : (r: Landing) => (r.x - fx) * dx + (r.z - fz) * dz;
    const good = (r: Landing) => !r.netted && r.z * side < -0.3 && Math.abs(r.z) <= L + 0.6;
    const vel = (sp: number, th: number): [number, number, number] => [dx * sp * Math.cos(th), sp * Math.sin(th), dz * sp * Math.cos(th)];
    if (kind === 'smash' || kind === 'drive') {
        const sp = (kind === 'smash' ? lerp(29, 36, charge) : lerp(14, 22, charge)) * mul;
        let lo = -0.75, hi = 0.75;
        for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2, r = fire(sp, m); if (r.netted || proj(r) < D) lo = m; else hi = m; }
        if (good(fire(sp, hi))) return { v: vel(sp, hi), kind };
    }
    // a normal hit: low contact (rel 0, at your feet) goes almost straight at the target, high contact (rel 1) arcs up high
    let angles: readonly number[];
    if (kind === 'lift') angles = [1.15, 1.25, 1.35];
    else if (kind === 'lob') { const a: number[] = []; for (let th = lerp(0.3, 1.3, rel); th <= 1.42; th += 0.12) a.push(th); angles = a.length ? a : [1.35]; }
    else angles = LOB;
    for (const th of angles) {
        let lo = 2, hi = 40;
        for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2, r = fire(m, th); if (r.netted || proj(r) < D) lo = m; else hi = m; }
        if (good(fire(hi, th))) return { v: vel(hi, th), kind: kind === 'smash' || kind === 'drive' ? 'lob' : kind };
    }
    return { v: vel(15, 1.1), kind: 'lob' };
}

/**
 * The shot you hit by looking (a person's swing): `a` is the way the camera faces (0 = toward -z), `pitch` how far it
 * looks down (0.27 is the normal camera). Looking level-ish arcs it up; look down to hit down, up to hit high.
 * `fy` is the shuttle's height, `ey` your feet's.
 */
export function lookShot(a: number, pitch: number, charge: number, fy: number, ey: number, overdrive: boolean): Shot {
    const dx = Math.sin(a), dz = -Math.cos(a);
    const rel = clamp((fy - ey - 0.4) / 2.6, 0, 1), smash = charge >= 0.95 || overdrive;
    // a spike already points down, and turns less as you look around
    let th = smash ? -0.12 - (pitch - 0.27) * 0.8 + (rel - 0.4) * 0.3 : 0.72 - (pitch - 0.27) * 1.45 + (rel - 0.4) * 0.5;
    th = clamp(th, -1.25, 1.45);
    const sp = smash ? smashSpeed(charge, overdrive) : lerp(10, 15.5, charge);   // tap: mid-court · full: their back line
    const kind: ShotKind = smash && fy > SMASH_Y ? 'smash' : th < 0.3 || charge > 0.5 ? 'drive' : 'lob';
    return { v: [dx * sp * Math.cos(th), sp * Math.sin(th), dz * sp * Math.cos(th)], kind };
}

/** a set: straight up to SET_APEX, drifting over to land at (tx, tz) */
export function setLaunch(px: number, py: number, pz: number, tx: number, tz: number): [number, number, number] {
    const vy = Math.sqrt(2 * G * Math.max(0.5, SET_APEX - py)) * 1.12;
    const tFall = simLand(px, py, pz, 0, vy, 0, 0).t * 0.72;
    return [(tx - px) / tFall, vy, (tz - pz) / tFall];
}

/** where on your body you met the shuttle: feet 0 … overhead 1 */
export const contactRel = (sy: number, ey: number): number => clamp((sy - ey - 0.4) / 2.6, 0, 1);

/** can someone standing at (x, y, z) on `side` reach the shuttle? (the racket's reach plus the shuttle's own hit radius) */
export function inReach(s: { px: number; py: number; pz: number }, x: number, y: number, z: number, side: number): boolean {
    if (s.pz * side < -0.05) return false;
    const dx = s.px - x, dz = s.pz - z, dy = s.py - (y + RY);
    return Math.hypot(dx, dz) < REACH + BIRDIE_R && dy > -RY - 0.3 - BIRDIE_R && dy < REACH_UP + BIRDIE_R;
}

/** the racket's point in front of a player facing `yaw` (studs-free: metres) */
export function racketPt(x: number, y: number, z: number, yaw: number): { x: number; y: number; z: number } {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    return { x: x + fx * 0.35 - fz * 0.25, y: y + RY, z: z + fz * 0.35 + fx * 0.25 };
}

// ---------- points ----------
/** a shuttle down at z: who wins the point and why. `lastHitTeam` is -1 before anyone hit it. */
export function landingCall(z: number, lastHitTeam: number, netted: boolean): { winner: number; reason: string | null; sub: string } {
    const sideTeam = z > 0 ? 0 : 1;
    if (Math.abs(z) > L) { const hitter = lastHitTeam < 0 ? sideTeam : lastHitTeam; return { winner: 1 - hitter, reason: 'OUT!', sub: hitter === sideTeam ? '' : 'Long' }; }
    return { winner: 1 - sideTeam, reason: null, sub: netted && lastHitTeam === sideTeam ? 'Into the net' : '' };
}

/** the big word for a point */
export function pointWord(a: { reason: string | null; winner: number; myTeam: number; hitterTeam: number; lastKind: string; rally: number; wall: boolean }): string {
    let big = a.reason || (a.winner === a.myTeam ? 'POINT!' : 'POINT');
    if (!a.reason && a.hitterTeam === a.winner) {
        if (a.lastKind === 'smash') big = 'SMASH!';
        if (a.rally <= 1 && a.lastKind === 'serve') big = 'ACE!';
        if (a.wall) big = 'OFF THE WALL!';
    }
    return big;
}

/** first to `target`, win by 2, but the game always ends at target + 4 */
export const isOver = (sc: readonly number[], target: number): boolean => (Math.max(sc[0], sc[1]) >= target && Math.abs(sc[0] - sc[1]) >= 2) || Math.max(sc[0], sc[1]) >= target + 4;

/**
 * The score after `winner` takes a point: the winners serve next, and when the serve changes sides the team that
 * won it moves on to its next server (so everyone serves in turn).
 */
export function scorePoint(sc: readonly number[], serveTeam: number, server: readonly number[], winner: number, teamSize: number, target: number): { sc: [number, number]; st: number; sv: [number, number]; over: boolean } {
    const s: [number, number] = [sc[0], sc[1]]; s[winner]++;
    let st = serveTeam; const sv: [number, number] = [server[0], server[1]];
    if (st !== winner) { st = winner; sv[winner] = (sv[winner] + 1) % Math.max(1, teamSize); }
    return { sc: s, st, sv, over: isOver(s, target) };
}

/** MATCH POINT / DEUCE under the big word */
export function pointNote(sc: readonly number[], target: number): string {
    const [a, b] = sc;
    if ((a >= target - 1 || b >= target - 1) && a !== b) return 'MATCH POINT';
    if (a === b && a >= target - 1) return 'DEUCE';
    return '';
}

/** who serves: team `team`'s server number `n` of the players still in */
export const serverIndex = (n: number, count: number): number => count ? n % count : -1;

// ---------- teams: keep a party together ----------
/**
 * Sides for a match: everyone in a party plays on the same team (the match grows to fit the party, up to 3v3).
 * Biggest groups first, each onto the side with more room; a group too big for either side is split.
 */
export function pickTeams(humans: readonly string[], parties: Readonly<Record<string, string | null | undefined>>, want: number, rng: Rng): { size: number; teams: [string[], string[]] } {
    const groups = new Map<string, string[]>();
    for (const id of humans) { const g = parties[id] || 'solo:' + id; if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(id); }
    const list = [...groups.values()].sort((a, b) => b.length - a.length);
    const size = clamp(Math.max(want, Math.ceil(humans.length / 2), list.length ? list[0].length : 1), 1, 3);
    const teams: [string[], string[]] = [[], []];
    for (const g of list) {
        const t = teams[0].length <= teams[1].length ? 0 : 1;
        if (teams[t].length + g.length <= size) teams[t].push(...g);
        else for (const id of g) teams[teams[0].length <= teams[1].length ? 0 : 1].push(id);
    }
    // which end each side starts on (playing alone you're always HOME, as in the old game)
    if (humans.length > 1 && rng() < 0.5) teams.reverse();
    return { size, teams };
}

export function shuffle<T>(a: T[], rng: Rng): T[] {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
}

const rec = (v: Json | undefined): Record<string, Json> => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
export const powerOf = (e: { pick?: Json }): PowerId => { const p = rec(e.pick).power; return isPower(p) ? p : 'freeze'; };
export const ultOf = (e: { pick?: Json }): UltId => { const u = rec(e.pick).ult; return isUlt(u) ? u : 'tremor'; };

/**
 * Who plays: people first (at most six, parties together), bots fill the empty spots with random powers. Team 0 first,
 * then team 1, each in its order on court (idx). The same for everyone: it only uses its arguments.
 */
export function buildRoster(a: { cfg: Record<string, Json>; players: LobbyPlayer[]; seed: number }): RosterEntry[] {
    const cfg = normCfg(a.cfg), rng = seededRng(a.seed >>> 0 || 1), humans = a.players.slice(0, 6);
    const parties: Record<string, string | null> = {};
    for (const h of humans) parties[h.id] = h.party;
    const { size, teams } = pickTeams(humans.map((h) => h.id), parties, cfg.size, rng);
    const names = shuffle(BOT_NAMES.filter(([nm]) => !humans.some((h) => h.name === nm)).map((n) => [...n] as [string, string]), rng);
    const out: RosterEntry[] = [];
    let bi = 0;
    for (let t = 0; t < 2; t++) {
        for (let k = 0; k < size; k++) {
            const id = teams[t][k], h = id ? humans.find((x) => x.id === id) : undefined;
            if (h) { out.push({ id: h.id, name: h.name, bot: false, team: t, idx: k, pick: { power: powerOf(h), ult: ultOf(h) }, av: h.av as unknown as Json }); continue; }
            const [name, user] = names.pop() ?? ['Bot', 'bot'];
            const av = { ...randomAvatar(name, rng), user };
            out.push({ id: 'bot' + ++bi, name, bot: true, team: t, idx: k, pick: { power: POWER_IDS[Math.floor(rng() * POWER_IDS.length)], ult: ULT_IDS[Math.floor(rng() * ULT_IDS.length)] }, av: av as unknown as Json });
        }
    }
    return out;
}

/** which team serves first (from the seed, so everyone agrees) */
export const firstServe = (seed: number): number => seededRng((seed ^ 0x2545f491) >>> 0 || 7)() < 0.5 ? 0 : 1;
