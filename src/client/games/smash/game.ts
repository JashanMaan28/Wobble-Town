// One Wobbly Smash match as numbers: the players (each a humanoid Body), the shuttle, serving, rallies, points, the
// powers and ultimates, and the bots. No scene and no DOM: what it wants shown or heard goes through `hooks`, so the
// match runs (and is tested) without a screen. match.ts draws it.
//
// Online (the old game's model, kept): every game runs its own player; the sim runs the bots and decides points. The
// shuttle is deterministic between hits, so a hit is one reliable message ('L': where it was hit from, its new
// velocity and a sequence number) and every screen flies the same flight itself. A newer number wins; a tie goes to
// the sim. The launch carries the shared clock, so a late screen flies it forward to where it is by now, and the sim
// waits a moment before scoring a landing on a side where a remote player might just have hit it.

import { Body } from '../../engine/body';
import { GRAV, JUMP } from '../../engine/constants';
import { angLerp, clamp, lerp } from '../../engine/math';
import { World } from '../../engine/world';
import type { Json } from '../../../shared/protocol';
import type { RosterEntry } from '../types';
import { POWERS, type PowerId, type UltId } from './info';
import { InterpBuffer, FL, type PState } from './net';
import {
    BIRDIE_R, CHARGE_T, COL, DASH_CD, DASH_T, DASH_V, DIFF, DT, ENDING_T, EV, FORM, HW, REACH, JUMP_APEX, JUMP_HANG, JUMP_K, JUMP_UP, L, POINT_T,
    SERVE_Z, SET_CD, SIDE, SMS, SPEED, SR, SWING_CD, SWING_WIN, chargeOf, contactRel, inReach, isOver, landingCall, lookShot,
    newShuttle, pointNote, pointWord, powerOf, racketPt, scorePoint, setLaunch, simLand, simStep, solveShot, ultOf, zc,
    type Shuttle, type ShotKind, type SmashCfg,
} from './rules';

export type Phase = 'countdown' | 'serve' | 'rally' | 'point' | 'ending' | 'over';
export type ActKind = 'smash' | 'over' | 'side' | 'low' | 'set' | 'serve';
export const ACT_DUR: Record<ActKind, number> = { smash: 0.5, over: 0.45, side: 0.42, low: 0.45, set: 0.5, serve: 0.5 };

export interface BotMind { thinkT: number; plan: Spot | null; serveT: number; decided: number; jumpCD: number; leaveId: number; leave: boolean }
export interface Spot { x: number; z: number; y: number; t: number; i: number }

export interface Ent {
    /** place in the roster (and on the wire) */
    i: number;
    id: string;
    team: number;
    idx: number;
    side: number;
    human: boolean;
    name: string;
    /** the one I play */
    mine: boolean;
    /** simulated by this game (mine, or a bot on the sim) */
    local: boolean;
    /** a person who left (a bot plays on for them) */
    left: boolean;
    gone: boolean;
    body: Body;
    yaw: number;
    /** the step before, for drawing in between (studs) */
    prev: { x: number; y: number; z: number; yaw: number };
    /** where the feet are, in metres */
    p: { x: number; y: number; z: number };
    home: { x: number; z: number };
    power: PowerId; ult: UltId;
    meter: number; powerCD: number; dashCD: number; dashT: number; dashDir: { x: number; z: number };
    frozenT: number; slowT: number; boostT: number; hitCD: number;
    charging: boolean; chargeT: number; swingT: number; swingCharge: number; swingDone: boolean; swingN: number;
    swingCD: number; setCD: number; setT: number;
    overdrive: boolean; curveShots: number;
    bot: BotMind;
    stats: { hits: number; smashes: number; sets: number; winners: number };
    /** a one-shot move playing (the view runs its clock) */
    act: { k: ActKind; t: number; dur: number } | null;
    /** another game runs it: its states arrive here */
    buf: InterpBuffer | null;
}

export interface Ball extends Shuttle { held: Ent | null; n: number; down: boolean }

export interface ResultRow { i: number; name: string; t: number; h: number; s: number; st: number; w: number; gone: number }
export interface Res { sc: [number, number]; rows: ResultRow[]; clock: number }

export type SndKind = 'whoosh' | 'hit' | 'set' | 'serve' | 'wall' | 'net' | 'land' | 'dash' | 'charged' | 'beep' | 'beepHi' | 'whistle' | 'cheer' | 'cheerBig' | 'groan'
    | 'freeze' | 'blink' | 'power' | 'tremor' | 'fanfare';

/** what the game wants seen and heard (all optional: tests leave them out) */
export interface Hooks {
    snd?(k: SndKind, p?: number): void;
    burst?(x: number, y: number, z: number, n: number, color: string, speed?: number, up?: number, life?: number, grav?: number): void;
    banner?(big: string, small: string, color: string, dur: number): void;
    /** a white flash over the screen (opacity) */
    flash?(a: number): void;
    /** a power or ultimate went off (the scene adds its own show: rocks, the flag) */
    fx?(e: Ent, kind: string): void;
    /** a point was scored (the score pops, the landing mark, confetti, the crowd) */
    point?(d: PointMsg, won: boolean): void;
    task?(id: string, n?: number): void;
    toast?(text: string): void;
    /** reliable to everyone in the match (missing alone and when watching) */
    send?(d: Json): void;
    /** the shared clock in ms (missing alone) */
    clock?(): number;
    /** the match is over: show the results */
    results?(res: Res): void;
}

export interface PointMsg { k: 'P'; w: number; rs: string | null; sub: string; sc: [number, number]; st: number; sv: [number, number]; over: number; lh: number; lk: string; wall: number; j: number; ra: number; lx: number; lz: number }

/** my controls for one step */
export interface MyInput {
    /** stick / keys: x right, y forward */
    x: number; y: number;
    jump: boolean;
    /** pressed this step */
    swing: boolean; set: boolean; dash: boolean; power: boolean; ult: boolean;
    /** the swing button is still down */
    swingHeld: boolean;
}

export interface GameOpts {
    roster: RosterEntry[];
    cfg: SmashCfg;
    /** my roster id ('' when watching) */
    me: string;
    watching: boolean;
    isSim: () => boolean;
    simId: () => string;
    serveTeam: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
const num = (v: Json | undefined, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const nums = (v: Json | undefined, n: number): number[] | null => Array.isArray(v) && v.length >= n && v.slice(0, n).every((x) => typeof x === 'number' && Number.isFinite(x)) ? (v as number[]).slice(0, n) : null;
const SHOTS: readonly string[] = ['smash', 'drive', 'lob', 'lift', 'set', 'serve'];

// ---------- limits on what other screens send (see gotLaunch and 'FX') ----------
/** a launch's number may be at most this far past ours (we may have missed a few) */
export const N_AHEAD = 8;
/** the fastest real shot: a full Overdrive smash is 36 × 1.22 ≈ 44 m/s; Swerve bends at 11 */
export const MAX_SHOT_V = 46, MAX_CURVE = 11;
/** where a remote player is drawn lags behind where they are: this much more than the reach (m) */
export const HIT_SLACK = 2.5;
/** a hit must be this close to the shuttle's flight as this screen flies it (m) */
export const ON_FLIGHT = 1.5;
/** a power may look this much early across the network (ms); an ultimate (a full meter) comes back no sooner than this */
export const FX_SLACK_MS = 1500, ULT_GAP_MS = 6000;

/**
 * Admin powers (the admin panel's Powers tab; the list is in cheats.ts). They change only my own player, except
 * `freeze`, which holds the other side's players this game runs (the bots, so only on the sim's game).
 */
export interface SmashCheats { noCd: boolean; fast: boolean; charge: boolean; immune: boolean; freeze: boolean }
export const noCheats = (): SmashCheats => ({ noCd: false, fast: false, charge: false, immune: false, freeze: false });

/** the prediction of the current flight, step by step */
export interface Pred { n: number; xs: Float32Array; ys: Float32Array; zs: Float32Array; t0: number; land: { x: number; z: number }; landN: number; claim: [Ent | null, Ent | null] }

export class SmashGame {
    readonly ents: Ent[] = [];
    me: Ent | null = null;
    readonly cfg: SmashCfg;
    /** players a side */
    readonly size: number;
    readonly world = new World();
    phase: Phase = 'countdown';
    stateT = 0;
    time = 0;
    /** match time on the clock (serves and rallies only) */
    clock = 0;
    score: [number, number] = [0, 0];
    serveTeam: number;
    server: [number, number] = [0, 0];
    touches: [number, number] = [0, 0];
    lastHitTeam = -1;
    lastHitter: Ent | null = null;
    lastKind = '';
    lastJump = false;
    wallAfterHit = false;
    rally = 0;
    ptWinner = 0;
    over = false;
    hitStop = 0;
    shake = 0;
    /** a bot plays me (tests, and a player who wants to watch the bots) */
    auto = false;
    /** admin powers that are switched on (the scene hands in its own, so they last through a rematch) */
    cheat: SmashCheats = noCheats();
    readonly sh: Ball = { ...newShuttle(), held: null, n: 0, down: false };
    readonly pred: Pred = { n: 0, xs: new Float32Array(600), ys: new Float32Array(600), zs: new Float32Array(600), t0: 0, land: { x: 0, z: 0 }, landN: 0, claim: [null, null] };
    /** where I look (camera angle `a`, 0 = toward -z on my side's view, and pitch) — set by the scene every step */
    look = { a: 0, pitch: 0.27 };
    /** where my swing faces (metres) */
    aim = { x: 0, z: 0 };
    /** a teammate under the reticle: a normal swing sets it up for them */
    aimMate: Ent | null = null;
    /** a landing the sim is waiting on (a remote player may have hit it just before) */
    private pendingLand: { t: number; z: number } | null = null;
    private cdN = 4;
    private syncT = 0;
    private res: Res | null = null;
    /** checking what other screens send: a launch that may come after one we haven't had yet, when each player last used a power or an ultimate, and where they blinked */
    private deferred: { from: string; d: Record<string, Json> } | null = null;
    private fxAt = new Map<string, number>();
    private blinkAt = new Map<number, { x: number; z: number; t: number }>();

    constructor(readonly o: GameOpts, readonly hooks: Hooks = {}) {
        this.cfg = o.cfg;
        this.serveTeam = o.serveTeam;
        let size = 1;
        o.roster.forEach((r, i) => {
            const team = r.team === 1 ? 1 : 0, idx = typeof r.idx === 'number' ? r.idx : 0;
            size = Math.max(size, idx + 1);
            const mine = !o.watching && r.id === o.me;
            const e: Ent = {
                i, id: r.id, team, idx, side: SIDE[team], human: !r.bot, name: String(r.name || 'Player').slice(0, 24), mine,
                local: mine || (!!r.bot && o.isSim() && !o.watching), left: false, gone: false,
                body: new Body(this.world), yaw: 0, prev: { x: 0, y: 0, z: 0, yaw: 0 }, p: { x: 0, y: 0, z: 0 }, home: { x: 0, z: 0 },
                power: powerOf(r), ult: ultOf(r), meter: 0, powerCD: 4, dashCD: 0, dashT: 0, dashDir: { x: 0, z: 0 },
                frozenT: 0, slowT: 0, boostT: 0, hitCD: 0,
                charging: false, chargeT: 0, swingT: 0, swingCharge: 0, swingDone: true, swingN: 0, swingCD: 0, setCD: 0, setT: 0,
                overdrive: false, curveShots: 0,
                bot: { thinkT: 0, plan: null, serveT: 0, decided: -1, jumpCD: 0, leaveId: -1, leave: false },
                stats: { hits: 0, smashes: 0, sets: 0, winners: 0 }, act: null, buf: null,
            };
            e.body.killY = -1e9;
            if (!e.local) e.buf = new InterpBuffer();
            if (mine) this.me = e;
            this.ents.push(e);
        });
        this.size = Math.min(3, size);
        for (const e of this.ents) {
            const f = FORM[this.size]?.[e.idx] ?? [0, 4];
            e.home.x = f[0] * e.side; e.home.z = f[1] * e.side;
            this.place(e, e.home.x, e.home.z);
        }
        this.resetPositions();
    }

    get isSim(): boolean { return this.o.isSim() && !this.o.watching; }
    team(t: number): Ent[] { return this.ents.filter((e) => e.team === t && !e.gone); }
    private get online(): boolean { return !!this.hooks.send; }
    private send(d: Json): void { this.hooks.send?.(d); }
    private snd(k: SndKind, p?: number): void { this.hooks.snd?.(k, p); }
    private burst(x: number, y: number, z: number, n: number, color: string, speed?: number, up?: number, life?: number, grav?: number): void { this.hooks.burst?.(x, y, z, n, color, speed, up, life, grav); }
    private banner(big: string, small = '', color = '#fff', dur = 1.6): void { this.hooks.banner?.(big, small, color, dur); }
    private task(id: string, n = 1): void { if (!this.o.watching) this.hooks.task?.(id, n); }

    // ---------- placing players ----------
    syncP(e: Ent): void { const b = e.body; e.p.x = b.x / SMS; e.p.y = b.y / SMS; e.p.z = b.z / SMS; }
    place(e: Ent, x: number, z: number): void {
        e.body.set(x * SMS, 0, z * SMS); e.body.grounded = true; e.yaw = e.side > 0 ? Math.PI : 0;
        e.prev.x = e.body.x; e.prev.y = 0; e.prev.z = e.body.z; e.prev.yaw = e.yaw;
        this.syncP(e);
    }
    racketOf(e: Ent): { x: number; y: number; z: number } { return racketPt(e.p.x, e.p.y, e.p.z, e.yaw); }
    faceTo(e: Ent, x: number, z: number): void { e.yaw = Math.atan2(x - e.p.x, z - e.p.z); }

    // ---------- the shuttle ----------
    server_(): Ent | null { const t = this.team(this.serveTeam); return t.length ? t[this.server[this.serveTeam] % t.length] : null; }

    resetPositions(): void {
        for (const e of this.ents) {
            e.charging = false; e.chargeT = 0; e.swingT = 0; e.swingDone = true; e.dashT = 0; e.frozenT = 0; e.slowT = 0; e.hitCD = 0; e.bot.plan = null;
            if (e.local) this.place(e, e.home.x, e.home.z);
        }
        const srv = this.server_(), S = this.sh;
        if (srv && srv.local) this.place(srv, srv.home.x * 0.6, srv.side * SERVE_Z);
        S.held = srv; S.vx = S.vy = S.vz = 0; S.curve = 0; S.netted = false; S.down = false;
        if (srv) { srv.bot.serveT = rand(0.9, 1.5); const rp = this.racketOf(srv); S.px = rp.x; S.py = rp.y; S.pz = rp.z; }
        this.touches = [0, 0]; this.lastHitTeam = -1; this.lastHitter = null; this.lastKind = ''; this.wallAfterHit = false; this.rally = 0;
        this.pred.n = 0; this.pred.landN = 0; this.pendingLand = null; this.deferred = null;
    }

    predict(): void {
        const P = this.pred, s: Shuttle = { px: this.sh.px, py: this.sh.py, pz: this.sh.pz, vx: this.sh.vx, vy: this.sh.vy, vz: this.sh.vz, curve: this.sh.curve, netted: this.sh.netted };
        let n = 0; P.xs[0] = s.px; P.ys[0] = s.py; P.zs[0] = s.pz;
        while (n < 599) { const ev = simStep(s, DT); n++; P.xs[n] = s.px; P.ys[n] = s.py; P.zs[n] = s.pz; if (ev === EV.ground) break; }
        P.n = n; P.landN = n; P.t0 = this.time; P.land.x = s.px; P.land.z = s.pz;
        for (let t = 0; t < 2; t++) {
            P.claim[t] = null;
            let k = -1;
            for (let i = 1; i <= n; i++) if (P.zs[i] * SIDE[t] > 0.2 && P.ys[i] < 1.7 && P.ys[i] < P.ys[i - 1]) { k = i; break; }
            if (k < 0) continue;
            let best = 1e9;
            for (const e of this.team(t)) { if (e.frozenT > 0.3) continue; const d = Math.hypot(e.p.x - P.xs[k], e.p.z - P.zs[k]); if (d < best) { best = d; P.claim[t] = e; } }
        }
    }

    canReach(e: Ent): boolean {
        const S = this.sh;
        if (S.held || S.down || e.frozenT > 0 || e.hitCD > 0 || e.gone) return false;
        return inReach(S, e.p.x, e.p.y, e.p.z, e.side);
    }

    private touch(e: Ent): void {
        if (this.lastHitTeam === e.team) this.touches[e.team]++; else { this.touches[e.team] = 1; this.touches[1 - e.team] = 0; }
        this.lastHitTeam = e.team; this.lastHitter = e; this.wallAfterHit = false; this.rally++;
    }

    /** a launch: applied here, then sent to everyone */
    private launch(e: Ent, v: readonly number[], kind: ShotKind, curve: number): void {
        const S = this.sh;
        S.vx = v[0]; S.vy = v[1]; S.vz = v[2]; S.curve = curve || 0; S.netted = false; S.held = null; S.down = false; S.n++;
        this.lastKind = kind; this.lastJump = !e.body.grounded;
        this.pendingLand = null;
        if (this.phase === 'serve') { this.phase = 'rally'; this.stateT = 0; }
        this.predict();
        this.send({
            k: 'L', n: S.n, s: [S.px, S.py, S.pz, S.vx, S.vy, S.vz, S.curve].map(r3), i: e.i, kd: kind, tm: [...this.touches], lt: this.lastHitTeam,
            j: this.lastJump ? 1 : 0, ra: this.rally, at: this.hooks.clock ? Math.round(this.hooks.clock()) : 0,
        });
        if (this.isSim && this.touches[e.team] > 3) this.award(1 - e.team, 'TOO MANY TOUCHES', 'Only 3 touches per side');
    }

    hit(e: Ent, kind: ShotKind, charge: number, tx: number, tz: number, look: boolean): void {
        const S = this.sh;
        if (e.overdrive) { kind = 'smash'; charge = 1; }
        if (kind === 'smash' && S.py < 1.6) kind = 'drive';
        const curve = e.curveShots > 0 ? (Math.random() < 0.5 ? -1 : 1) * 11 : 0;
        const rel = contactRel(S.py, e.p.y);
        const sol = look ? lookShot(this.look.a, this.look.pitch, charge, S.py, e.p.y, e.overdrive) : solveShot(S.px, S.py, S.pz, e.side, tx, tz, kind, charge, curve, e.overdrive ? 1.22 : 1, rel);
        if (curve) e.curveShots--;
        e.overdrive = false; e.hitCD = 0.3; e.swingN++;
        this.touch(e);
        e.stats.hits++; e.meter = Math.min(100, e.meter + (sol.kind === 'smash' ? 14 : 9));
        if (sol.kind === 'smash') e.stats.smashes++;
        this.hitFx(e, sol.kind); this.actForShot(e, sol.kind, rel);
        if (e.mine) { this.task('hits'); if (charge >= 0.5) this.task('charge'); }
        this.launch(e, sol.v, sol.kind, curve);
    }

    hitFx(e: Ent, kind: string): void {
        const S = this.sh, p = kind === 'smash' ? 1 : kind === 'drive' ? 0.6 : kind === 'set' ? 0 : 0.25;
        if (kind === 'set') this.snd('set'); else if (kind === 'serve') { this.snd('serve'); this.snd('whoosh'); } else this.snd('hit', p);
        this.burst(S.px, S.py, S.pz, kind === 'smash' ? 26 : 12, kind === 'smash' ? '#f1c40f' : kind === 'set' ? '#ffffff' : COL[e.team], kind === 'smash' ? 6 : 3.5, 2, 0.45, 2);
        if (kind === 'smash') { this.shake = Math.max(this.shake, 0.35); this.hitStop = 0.06; if (e.mine) this.hooks.flash?.(0.18); }
    }

    /** a set pops it high toward a teammate (the one nearest the net, or `to`), or up over yourself */
    set(e: Ent, to: Ent | null = null): void {
        const S = this.sh;
        let tgt = to || e;
        if (!to) for (const q of this.team(e.team)) if (q !== e && q.frozenT <= 0 && Math.abs(q.p.z) < Math.abs(tgt.p.z) - 0.4) tgt = q;
        const ahead = tgt === e ? 0.7 : 0.3;
        const tx = clamp(tgt.p.x, -HW + 0.6, HW - 0.6), tz = zc(tgt.p.z - tgt.side * ahead, tgt.side, 0.9, L);
        const v = setLaunch(S.px, S.py, S.pz, tx, tz);
        e.hitCD = 0.45; e.swingN++;
        this.touch(e);
        e.stats.sets++; e.meter = Math.min(100, e.meter + 6);
        this.hitFx(e, 'set'); this.act(e, 'set');
        if (e.mine && !to) this.task('set');
        this.launch(e, v, 'set', 0);
    }

    serve(e: Ent, tx: number, tz: number, lookCharge?: number): void {
        const S = this.sh, rp = this.racketOf(e);
        S.px = rp.x; S.py = Math.max(rp.y, 1.1); S.pz = rp.z;
        const sol = lookCharge !== undefined ? lookShot(this.look.a, this.look.pitch, Math.min(lookCharge, 0.9), S.py, e.p.y, false) : solveShot(S.px, S.py, S.pz, e.side, tx, tz, 'serve', 0, 0);
        this.touches = [0, 0]; this.touches[e.team] = 1; this.lastHitTeam = e.team; this.lastHitter = e; this.rally = 1; this.wallAfterHit = false;
        e.swingN++; e.hitCD = 0.4;
        this.hitFx(e, 'serve'); this.act(e, 'serve');
        this.launch(e, sol.v, 'serve', 0);
    }

    startSwing(e: Ent, charge: number): void { this.act(e, charge >= 0.95 ? 'over' : 'side'); e.swingT = SWING_WIN; e.swingCharge = charge; e.swingDone = false; e.swingN++; this.snd('whoosh'); }

    dash(e: Ent, dx: number, dz: number): void {
        if (e.dashCD > 0 || e.frozenT > 0) return;
        let l = Math.hypot(dx, dz); if (l < 0.1) { dx = 0; dz = -e.side; l = 1; }
        e.dashDir.x = dx / l; e.dashDir.z = dz / l; e.dashT = DASH_T; e.dashCD = e.boostT > 0 ? 0.5 : DASH_CD;
        if (e.mine) { this.snd('dash'); this.task('dash'); }
        this.burst(e.p.x, 0.2, e.p.z, 10, '#ffffff', 2, 1, 0.4);
    }

    act(e: Ent, k: ActKind): void { e.act = { k, t: 0, dur: ACT_DUR[k] }; }
    actForShot(e: Ent, kind: string, rel: number): void {
        this.act(e, kind === 'smash' ? 'smash' : kind === 'set' ? 'set' : kind === 'serve' ? 'serve' : kind === 'drive' ? 'side' : rel < 0.3 ? 'low' : rel < 0.7 ? 'side' : 'over');
    }

    /** where to run to meet the shuttle: the highest point of the flight you can get to in time */
    interceptSpot(e: Ent, speedMul: number, maxY = 3.4): Spot | null {
        const P = this.pred; if (this.sh.held || P.n === 0) return null;
        const elapsed = Math.round((this.time - P.t0) / DT);
        const sp = SPEED * speedMul * (e.slowT > 0 ? 0.55 : 1) * (e.boostT > 0 ? 1.4 : 1);
        let best: Spot | null = null, bs = -1e9;
        for (let i = Math.max(1, elapsed + 3); i <= P.n; i += 2) {
            const x = P.xs[i], y = P.ys[i], z = P.zs[i];
            if (z * e.side < 0.25 || y < 0.45 || y > maxY) continue;
            const t = (i - elapsed) * DT, sx = x, sz = z + e.side * 0.35;
            if (Math.hypot(sx - e.p.x, sz - e.p.z) / sp + 0.1 > t) continue;
            const sc = Math.min(y, 2.9) * 1.6 - t * 0.6;
            if (sc > bs) { bs = sc; best = { x: clamp(sx, -HW + 0.4, HW - 0.4), z: zc(sz, e.side, 0.4, L + 2.5), y, t, i }; }
        }
        if (!best && P.landN && P.land.z * e.side > 0) best = { x: clamp(P.land.x, -HW + 0.4, HW - 0.4), z: zc(P.land.z + e.side * 0.35, e.side, 0.4, L + 2.5), y: 0.5, t: (P.landN - elapsed) * DT, i: P.landN };
        return best;
    }

    // ---------- powers and ultimates: the effect on whoever this game runs, the show for everyone ----------
    usePower(e: Ent): boolean {
        if (e.powerCD > 0 || e.frozenT > 0 || (this.phase !== 'rally' && this.phase !== 'serve')) return false;
        if (e.power === 'blink') {
            const s = this.interceptSpot(e, 1);
            if (!s) { if (e.mine) this.hooks.toast?.('Nothing to blink to yet'); return false; }
            this.burst(e.p.x, 1, e.p.z, 16, '#c39bff', 3, 2, 0.5);
            e.body.set(s.x * SMS, 0, s.z * SMS); e.prev.x = e.body.x; e.prev.z = e.body.z; this.syncP(e);
        } else if (e.power === 'overdrive') e.overdrive = true;
        e.powerCD = POWERS[e.power].cd;
        if (e.mine) this.task('power');
        this.fx(e, e.power, true);
        return true;
    }

    useUlt(e: Ent): boolean {
        if (e.meter < 100 || e.frozenT > 0 || (this.phase !== 'rally' && this.phase !== 'serve')) return false;
        e.meter = 0;
        if (e.ult === 'swerve') e.curveShots = 3;
        if (e.mine) this.task('ult');
        this.fx(e, e.ult, true);
        return true;
    }

    fx(e: Ent, kind: string, send: boolean): void {
        if (send) this.send({ k: 'FX', i: e.i, kd: kind, x: r2(e.p.x), z: r2(e.p.z) });
        const opp = this.team(1 - e.team).filter((q) => !(q.mine && this.cheat.immune)), mates = this.team(e.team);
        if (kind === 'freeze') {
            for (const q of opp) {
                q.frozenT = 1.5;
                if (q.local) { q.charging = false; q.dashT = 0; q.body.vx = q.body.vz = 0; }
                this.burst(q.p.x, 1, q.p.z, 18, '#bfefff', 3, 3, 0.6, 3);
            }
            this.snd('freeze'); this.banner('FREEZE!', '', '#9fe8ff', 0.9);
        } else if (kind === 'blink') { this.burst(e.p.x, 1, e.p.z, 20, '#c39bff', 3, 2, 0.5); this.snd('blink'); }
        else if (kind === 'overdrive') { this.burst(e.p.x, 1, e.p.z, 20, '#ff9f43', 3, 3, 0.6); this.snd('power'); }
        else if (kind === 'tremor') {
            const side = SIDE[1 - e.team];
            for (const q of opp) { q.slowT = 4; if (q.local) { q.body.vz = side * 7 * SMS; q.body.vy = 5 * SMS * 0.5; q.body.grounded = false; q.charging = false; } }
            this.snd('tremor'); this.shake = Math.max(this.shake, 0.7); this.banner('TREMOR!', '', '#e0a96d', 0.9);
        } else if (kind === 'swerve') { this.snd('power'); this.banner('SWERVE!', '', '#c39bff', 0.9); }
        else if (kind === 'banner') {
            for (const q of mates) { q.boostT = 6; if (q.local) q.dashCD = 0; }
            this.snd('fanfare'); this.banner('RALLY BANNER!', '', '#f1c40f', 0.9);
        }
        this.hooks.fx?.(e, kind);
    }

    // ---------- bots ----------
    private botTarget(e: Ent, err: number): { x: number; z: number } {
        const opp = this.team(1 - e.team), s = -e.side;
        let best = { x: 0, z: s * 5 }, bs = -1e9;
        for (let xi = 0; xi < 5; xi++) for (let zi = 0; zi < 5; zi++) {
            const x = lerp(-HW + 0.7, HW - 0.7, xi / 4), z = s * lerp(1.6, L - 0.6, zi / 4);
            let md = 9; for (const q of opp) md = Math.min(md, Math.hypot(q.p.x - x, q.p.z - z) / (q.frozenT > 0 ? 3 : 1));
            const sc = md + Math.random() * 1.2; if (sc > bs) { bs = sc; best = { x, z }; }
        }
        best.x = clamp(best.x + gauss() * err, -HW + 0.2, HW - 0.2);
        best.z = clamp(best.z + gauss() * err, s > 0 ? 0.6 : -L - 1.2, s > 0 ? L + 1.2 : -0.6);
        return best;
    }

    botControl(e: Ent, dt: number): { mx: number; mz: number; jump: boolean } {
        const d = DIFF[this.cfg.diff], b = e.bot, ctl = { mx: 0, mz: 0, jump: false }, S = this.sh;
        if (e.frozenT > 0) return ctl;
        b.thinkT -= dt; b.jumpCD -= dt;
        let gx = e.home.x, gz = e.home.z;
        if (this.phase === 'serve') {
            if (S.held === e) { gx = e.p.x; gz = e.p.z; b.serveT -= dt; if (b.serveT <= 0) { const t = this.botTarget(e, d.err); this.serve(e, t.x, clamp(t.z, -L + 0.8, L - 0.8)); } }
        } else if (this.phase === 'rally') {
            const P = this.pred, here = !!P.landN && P.land.z * e.side > -0.3;
            if (b.thinkT <= 0) { b.thinkT = d.react * rand(0.7, 1.3); b.plan = here && P.claim[e.team] === e ? this.interceptSpot(e, d.speed, Math.random() < d.jump ? 3.4 + JUMP_APEX * 0.8 : 3.4) : null; }
            const outCall = here && this.lastHitTeam !== e.team && Math.abs(P.land.z) > L + 0.25;
            if (outCall && b.leaveId !== S.n) { b.leaveId = S.n; b.leave = Math.random() < d.leave; }
            const leaving = outCall && b.leave;
            if (b.plan && !leaving) { gx = b.plan.x; gz = b.plan.z; }
            else if (!here) gx = lerp(e.home.x, clamp(S.px, -HW, HW) * 0.5, 0.4);
            if (b.plan && b.plan.y > 3.3 && b.jumpCD <= 0 && e.body.grounded) {
                const dist = Math.hypot(gx - e.p.x, gz - e.p.z), tUntil = b.plan.i * DT - (this.time - P.t0);
                if (dist < 0.9 && tUntil < JUMP_UP * 1.2 && tUntil > JUMP_UP * 0.5) { ctl.jump = true; b.jumpCD = 1; }
            }
            if (this.canReach(e) && !leaving) {
                const own = this.lastHitTeam === e.team;
                if (own && S.vy > 0.5 && this.touches[e.team] < 3) { /* let our own set come down */ }
                else if (b.decided !== S.n) {
                    b.decided = S.n;
                    if (Math.random() < d.whiff) { this.startSwing(e, 0); e.swingDone = true; e.hitCD = 0.5; }
                    else {
                        const touches = own ? this.touches[e.team] : 0, speed = Math.hypot(S.vx, S.vy, S.vz);
                        if (touches === 0 && S.py < 3.2 && speed < 13 && Math.random() < d.set * (this.size > 1 ? 1 : 0.6)) this.set(e);
                        else {
                            const t = this.botTarget(e, d.err), high = S.py > 2.7 || (this.lastKind === 'set' && own && S.py > 2.2);
                            let kind: ShotKind = 'lob', charge = 0;
                            if (high && Math.random() < d.smash * (this.lastKind === 'set' && own ? 2.2 : 1)) { kind = 'smash'; charge = rand(0.6, 1); }
                            else if (Math.random() < 0.1) { kind = 'drive'; charge = rand(0.2, 0.8); }
                            if (kind !== 'drive' && Math.random() < 0.15) t.x = (t.x >= 0 ? 1 : -1) * 2 * HW - t.x;   // bank it off the wall
                            if (e.power === 'overdrive' && high && e.powerCD <= 0 && Math.random() < d.power * 2) this.usePower(e);
                            if (e.ult === 'swerve' && e.meter >= 100) this.useUlt(e);
                            this.faceTo(e, t.x, t.z); this.hit(e, kind, charge, t.x, t.z, false);
                            if (this.phase === 'rally' && e.power === 'freeze' && e.powerCD <= 0 && (kind === 'smash' || Math.random() < 0.3) && Math.random() < d.power) this.usePower(e);
                            if (this.phase === 'rally' && e.ult !== 'swerve' && e.meter >= 100 && Math.random() < 0.5) this.useUlt(e);
                        }
                    }
                }
            }
            if (e.power === 'blink' && e.powerCD <= 0 && b.plan && here && P.claim[e.team] === e) {
                const tUntil = b.plan.i * DT - (this.time - P.t0), dist = Math.hypot(b.plan.x - e.p.x, b.plan.z - e.p.z);
                if (dist > tUntil * SPEED * 1.05 && dist > 2.5 && Math.random() < d.power) this.usePower(e);
            }
        }
        const dx = gx - e.p.x, dz = gz - e.p.z, dist = Math.hypot(dx, dz);
        if (dist > 0.12) { const k = Math.min(1, dist / 0.8) * d.speed; ctl.mx = dx / dist * k; ctl.mz = dz / dist * k; }
        if (dist > 3.2 && e.dashCD <= 0 && this.phase === 'rally' && b.plan && Math.random() < d.speed * 0.05) this.dash(e, dx, dz);
        return ctl;
    }

    // ---------- my controls ----------
    myControl(e: Ent, dt: number, inp: MyInput, shiftFace: number | null): { mx: number; mz: number; jump: boolean } {
        const a = this.look.a, fx = Math.sin(a), fz = -Math.cos(a), rx = Math.cos(a), rz = Math.sin(a);
        let mx = fx * inp.y + rx * inp.x, mz = fz * inp.y + rz * inp.x; const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
        const ctl = { mx, mz, jump: inp.jump };
        // let go of the key / button / touch: release the swing
        const up = e.charging && !inp.swingHeld;
        let down = inp.swing;
        e.swingCD = Math.max(0, e.swingCD - dt); e.setCD = Math.max(0, e.setCD - dt);
        if (e.frozenT > 0 || this.phase === 'countdown' || this.over) { e.charging = false; return { mx: 0, mz: 0, jump: false }; }
        if (inp.dash) this.dash(e, mx, mz);
        if (inp.power) this.usePower(e);
        if (inp.ult && !this.useUlt(e) && e.meter < 100) this.hooks.toast?.(`Ultimate is at ${Math.floor(e.meter)}%`);
        const serving = this.phase === 'serve' && this.sh.held === e;
        if (down && (e.swingCD > 0 || e.charging) && !serving) down = false;   // still recovering from the last swing
        if (down) { e.charging = true; e.chargeT = 0; }   // press: charge · release: swing
        if (e.charging && this.cheat.charge) e.chargeT = Math.max(e.chargeT, CHARGE_T);
        if (e.charging) {
            const b = e.chargeT; e.chargeT += dt;
            if (b < CHARGE_T && e.chargeT >= CHARGE_T) { this.snd('charged'); this.burst(e.p.x, 1.2, e.p.z, 12, '#f1c40f', 2, 2, 0.4, 0); }
            this.faceTo(e, this.aim.x, this.aim.z);
        }
        if (up && e.charging) {
            e.charging = false;
            const c = chargeOf(e.chargeT);
            this.faceTo(e, this.aim.x, this.aim.z);
            if (serving) this.serve(e, 0, 0, c);
            else { this.startSwing(e, c); e.swingCD = SWING_CD; }
        }
        // set: stays ready for a moment, so pressing a little early still sets
        if (inp.set && this.phase === 'rally' && e.setCD <= 0) { e.setT = 0.35; e.setCD = SET_CD; }
        if (e.setT > 0) { e.setT -= dt; if (this.phase === 'rally' && this.canReach(e)) { e.setT = 0; this.set(e); } }
        this.swingCheck(e, dt);
        if (shiftFace !== null) e.yaw = angLerp(e.yaw, shiftFace, Math.min(1, dt * 20));
        return ctl;
    }

    private swingCheck(e: Ent, dt: number): void {
        if (e.swingT <= 0) return;
        e.swingT -= dt;
        if (!e.swingDone && this.phase === 'rally' && this.canReach(e)) {
            e.swingDone = true;
            const c = e.swingCharge;
            if (this.aimMate && c < 0.95 && !e.overdrive) this.set(e, this.aimMate);
            else this.hit(e, c >= 0.95 ? 'smash' : 'lob', c, 0, 0, true);
        }
    }

    // ---------- moving ----------
    move(e: Ent, dt: number, ctl: { mx: number; mz: number; jump: boolean }, shiftLock: boolean): void {
        e.hitCD = Math.max(0, e.hitCD - dt); e.dashCD = Math.max(0, e.dashCD - dt); e.powerCD = Math.max(0, e.powerCD - dt);
        e.slowT = Math.max(0, e.slowT - dt); e.boostT = Math.max(0, e.boostT - dt);
        if (e.mine && this.cheat.noCd) { e.dashCD = 0; e.powerCD = 0; e.swingCD = 0; e.setCD = 0; }
        const b = e.body;
        let spd = SPEED * SMS * (e.slowT > 0 ? 0.55 : 1) * (e.boostT > 0 ? 1.4 : 1) * (e.charging ? 0.6 : 1) * (e.mine && this.cheat.fast ? 1.6 : 1);
        let wx = 0, wz = 0;
        if (e.frozenT > 0) { e.frozenT -= dt; b.vx = b.vz = 0; }
        else if (e.dashT > 0) {
            e.dashT -= dt; wx = e.dashDir.x; wz = e.dashDir.z; spd = DASH_V * SMS; b.vx = wx * spd; b.vz = wz * spd;
            if (Math.random() < 0.6) this.burst(e.p.x, 0.5, e.p.z, 1, COL[e.team], 0.5, 0.5, 0.3, 0);
        } else { wx = ctl.mx; wz = ctl.mz; }
        const wasG = b.grounded;
        b.step(dt, wx, wz, !!ctl.jump && e.frozenT <= 0, spd);
        if (wasG && !b.grounded && b.vy > 0) {   // just jumped: slower take-off so the same height lasts longer
            b.vy = JUMP * Math.sqrt(JUMP_K) - GRAV * JUMP_K * dt;
            this.burst(e.p.x, 0.1, e.p.z, 6, '#bff7ef', 2, 1, 0.35);
        } else if (!b.grounded) {   // give back part of the gravity the step just applied
            const k = Math.abs(b.vy) < 10 ? JUMP_K * JUMP_HANG : JUMP_K;
            b.vy += GRAV * (1 - k) * dt;
        }
        // your own half, inside the walls
        const x = clamp(b.x / SMS, -HW + 0.4, HW - 0.4);
        let z = zc(b.z / SMS, e.side, 0.35, L + 3);
        if (this.phase === 'serve' && this.sh.held === e) { z = e.side * SERVE_Z; b.vz = 0; }   // serve from the back: you can only slide along it
        b.x = x * SMS; b.z = z * SMS;
        // facing: where you aim while swinging, where you go otherwise
        const hs = Math.hypot(b.vx, b.vz);
        if (!(e.mine && shiftLock) && !(e.charging || e.swingT > 0) && hs > 2) e.yaw = angLerp(e.yaw, Math.atan2(b.vx, b.vz), Math.min(1, dt * 12));
        this.syncP(e);
    }

    // ---------- the step ----------
    /**
     * One fixed step. `my` is my input (null: no control, e.g. watching); `shiftFace` the way shift lock faces me;
     * `paused` (alone, with a menu open) stops the match; `now` is this screen's clock in ms (for remote players).
     */
    step(dt: number, o: { my?: MyInput | null; shiftFace?: number | null; paused?: boolean; now?: number } = {}): void {
        const my = o.my ?? null, shiftFace = o.shiftFace ?? null, paused = !!o.paused;
        for (const e of this.ents) { e.prev.x = e.body.x; e.prev.y = e.body.y; e.prev.z = e.body.z; e.prev.yaw = e.yaw; }
        if (o.now !== undefined) this.followRemotes(o.now, dt);
        if (this.over || paused) { if (this.me) this.me.body.vx = this.me.body.vz = 0; return; }
        if (this.hitStop > 0) { this.hitStop -= dt; return; }
        this.time += dt; this.stateT += dt;
        const st = this.phase;
        if (st === 'countdown') {
            const n = 3 - Math.floor(this.stateT);
            if (n !== this.cdN && n >= 1) { this.cdN = n; this.banner(String(n), '', '#ffffff', 0.8); this.snd('beep'); }
            if (this.stateT >= 3) { this.phase = 'serve'; this.stateT = 0; this.banner('GO!', `FIRST TO ${this.cfg.target}`, '#f1c40f', 0.9); this.snd('beepHi'); this.snd('whistle'); }
        }
        if (st === 'serve' || st === 'rally') this.clock += dt;
        if (st === 'point' && this.stateT > POINT_T) { this.resetPositions(); this.phase = 'serve'; this.stateT = 0; }
        if (st === 'ending' && this.stateT > ENDING_T && this.isSim) this.simEnd();
        const me = this.me;
        if (this.cheat.freeze && me) for (const e of this.ents) if (e.local && !e.mine && e.team !== me.team) e.frozenT = Math.max(e.frozenT, 0.1);
        for (const e of this.ents) {
            if (!e.local || e.gone) continue;
            let ctl;
            if (e === this.me && !this.auto && my) ctl = this.myControl(e, dt, my, shiftFace);
            else if (e === this.me && !this.auto) ctl = { mx: 0, mz: 0, jump: false };
            else { ctl = (st === 'serve' || st === 'rally') ? this.botControl(e, dt) : { mx: 0, mz: 0, jump: false }; this.swingCheck(e, dt); }
            if (st === 'countdown') { ctl.mx = ctl.mz = 0; ctl.jump = false; }
            this.move(e, dt, ctl, shiftFace !== null);
        }
        // teammates don't stand inside each other
        for (const a of this.ents) for (const b of this.ents) {
            if (a === b || a.team !== b.team || !a.local || a.gone || b.gone) continue;
            const dx = a.p.x - b.p.x, dz = a.p.z - b.p.z, d = Math.hypot(dx, dz);
            if (d < 0.8 && d > 0.001) { const k = (0.8 - d) * (b.local ? 0.5 : 1) / d; a.body.x += dx * k * SMS; a.body.z += dz * k * SMS; this.syncP(a); }
        }
        for (const e of this.ents) if (!e.local) { if (e.frozenT > 0) e.frozenT -= dt; e.slowT = Math.max(0, e.slowT - dt); e.boostT = Math.max(0, e.boostT - dt); e.hitCD = Math.max(0, e.hitCD - dt); }
        // the shuttle
        const S = this.sh;
        if (S.held) { const rp = this.racketOf(S.held); S.px = rp.x; S.py = rp.y + 0.15 + Math.sin(this.time * 3) * 0.03; S.pz = rp.z; }
        else if ((st === 'rally' && !S.down) || ((st === 'point' || st === 'ending') && S.py > SR + 0.001)) this.fly(dt);
        if (this.pendingLand) { this.pendingLand.t -= dt; if (this.pendingLand.t <= 0) { const z = this.pendingLand.z; this.pendingLand = null; this.call(z); } }
        // the sim keeps everyone's score in line
        if (this.online && this.isSim) { this.syncT -= dt; if (this.syncT <= 0) { this.syncT = 1.5; this.send(this.syncMsg()); } }
    }

    /** one step of flight with its sounds, sparks and the landing */
    private fly(dt: number): void {
        const S = this.sh, ev = simStep(S, dt);
        if (this.phase !== 'rally') return;
        if (ev === EV.wall) { this.snd('wall'); this.burst(S.px, S.py, S.pz, 8, '#9fe8ff', 2, 1, 0.35, 2); if (this.lastHitTeam >= 0) this.wallAfterHit = true; }
        if (ev === EV.net) { this.snd('net'); this.burst(S.px, S.py, 0, 8, '#ffffff', 1.5, 1, 0.35, 2); }
        if (ev === EV.ground) { S.vx = S.vy = S.vz = 0; S.down = true; this.landed(); }
    }

    private landed(): void {
        const S = this.sh;
        this.snd('land'); this.burst(S.px, 0.05, S.pz, 14, '#ffffff', 2.5, 2, 0.5);
        if (!this.isSim) return;   // the sim's call comes over the network
        // online: someone on that side may have hit it a moment ago on their screen; their hit is on its way
        const sideTeam = S.pz > 0 ? 0 : 1;
        if (this.online && this.ents.some((e) => e.team === sideTeam && e.human && !e.local && !e.gone)) { this.pendingLand = { t: 0.25, z: S.pz }; return; }
        this.call(S.pz);
    }

    private call(z: number): void {
        const c = landingCall(z, this.lastHitTeam, this.sh.netted);
        this.award(c.winner, c.reason, c.sub);
    }

    /** the sim decides points; everyone shows them */
    award(winner: number, reason: string | null, sub = ''): void {
        if (this.phase !== 'rally' && this.phase !== 'serve') return;
        const lh = this.lastHitter;
        const r = scorePoint(this.score, this.serveTeam, this.server, winner, this.team(winner).length, this.cfg.target);
        const d: PointMsg = {
            k: 'P', w: winner, rs: reason, sub, sc: r.sc, st: r.st, sv: r.sv, over: r.over ? 1 : 0, lh: lh ? lh.i : -1, lk: this.lastKind,
            wall: this.wallAfterHit ? 1 : 0, j: this.lastJump ? 1 : 0, ra: this.rally, lx: r2(this.sh.px), lz: r2(this.sh.pz),
        };
        this.send(d as unknown as Json);
        this.applyPoint(d);
    }

    applyPoint(d: PointMsg): void {
        const winner = d.w, myTeam = this.me ? this.me.team : 0, won = !!this.me && winner === myTeam;
        this.score = [d.sc[0], d.sc[1]]; this.serveTeam = d.st; this.server = [d.sv[0], d.sv[1]]; this.ptWinner = winner;
        this.phase = d.over ? 'ending' : 'point'; this.stateT = 0; this.pendingLand = null;
        const lh = this.ents[d.lh];
        if (lh && lh.team === winner) {
            lh.stats.winners++; if (lh.local) lh.meter = Math.min(100, lh.meter + 8);
            if (lh.mine) { if (d.lk === 'smash') this.task('smash'); if (d.lk === 'smash' && d.j) this.task('jump'); if (d.wall) this.task('wall'); }
        }
        if (won) this.task('points');
        for (const e of this.team(winner)) if (e.local) e.meter = Math.min(100, e.meter + 4);
        const big = pointWord({ reason: d.rs, winner, myTeam, hitterTeam: lh ? lh.team : -1, lastKind: d.lk, rally: d.ra, wall: !!d.wall });
        let small = d.sub || '';
        if (!d.over) { const note = pointNote(d.sc, this.cfg.target); if (note) small = (small ? small + ' · ' : '') + note; }
        this.banner(big, small, COL[winner]);
        this.snd('whistle');
        if (won) this.snd(big !== 'POINT!' ? 'cheerBig' : 'cheer'); else this.snd('groan');
        this.hooks.flash?.(won ? 0.25 : 0.08);
        this.hooks.point?.(d, won);
    }

    // ---------- the end ----------
    resRows(): ResultRow[] { return this.ents.map((e) => ({ i: e.i, name: e.name, t: e.team, h: e.stats.hits, s: e.stats.smashes, st: e.stats.sets, w: e.stats.winners, gone: e.left ? 1 : 0 })); }

    private simEnd(): void {
        if (this.over) return;
        const res: Res = { sc: [this.score[0], this.score[1]], rows: this.resRows(), clock: Math.round(this.clock) };
        this.send({ k: 'E', res: res as unknown as Json });
        this.showResults(res);
    }

    showResults(res: Res): void {
        if (this.over) return;
        this.over = true; this.phase = 'over'; this.res = res;
        this.ptWinner = res.sc[0] > res.sc[1] ? 0 : 1;
        this.hooks.results?.(res);
    }

    get results(): Res | null { return this.res; }

    // ---------- network ----------
    syncMsg(): Json { return { k: 'sy', sc: this.score, st: this.serveTeam, sv: this.server, s: this.phase, c: Math.round(this.clock) }; }

    /** the states of the players this game runs */
    states(): PState[] {
        const out: PState[] = [];
        for (const e of this.ents) {
            if (!e.local || e.gone) continue;
            const b = e.body;
            out.push({ i: e.i, x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, yaw: e.yaw, fl: (e.charging ? FL.charging : 0) | (b.grounded ? FL.grounded : 0) | (e.overdrive ? FL.overdrive : 0) | (e.curveShots > 0 ? FL.curve : 0), sn: e.swingN & 255, meter: e.meter });
        }
        return out;
    }

    /** may `from` speak for this player? (a person for themselves, the sim for the bots) */
    private owns(from: string, e: Ent): boolean { return e.human ? e.id === from : from === this.o.simId(); }

    gotStates(from: string, t: number, now: number, list: readonly PState[]): void {
        for (const s of list) {
            const e = this.ents[s.i];
            if (!e || e.local || e.gone || !e.buf || !this.owns(from, e)) continue;
            e.buf.push(from, t, now, s);
        }
    }

    /** remote players: where to draw them now (called every step) */
    private tmp: PState = { i: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, fl: 0, sn: 0, meter: 0 };
    followRemotes(now: number, dt: number): void {
        for (const e of this.ents) {
            if (e.local || e.gone || !e.buf) continue;
            const s = this.tmp;
            if (!e.buf.sample(now, s)) continue;
            const b = e.body;
            b.x = s.x; b.y = s.y; b.z = s.z; b.vx = s.vx; b.vy = s.vy; b.vz = s.vz; b.grounded = !!(s.fl & FL.grounded);
            e.yaw = s.yaw; e.meter = s.meter; e.overdrive = !!(s.fl & FL.overdrive); e.curveShots = s.fl & FL.curve ? Math.max(1, e.curveShots) : 0;
            const ch = !!(s.fl & FL.charging);
            if (ch && !e.charging) e.chargeT = 0;
            e.charging = ch; if (ch) e.chargeT += dt;
            if (s.sn !== (e.swingN & 255)) { e.swingN = s.sn; if (!e.act || e.act.t > 0.15) this.act(e, 'side'); }
            this.syncP(e);
        }
    }

    /** a reliable event from `from` */
    got(from: string, d: Record<string, Json>): void {
        if (d.k === 'snap') { if (this.o.watching && from === this.o.simId()) this.applySnap(d); return; }
        if (this.over && d.k !== 'E') return;
        const fromSim = from === this.o.simId();
        switch (d.k) {
            case 'L': this.gotLaunch(from, d, fromSim); break;
            case 'P': if (fromSim && !this.isSim) { const p = readPoint(d); if (p) this.applyPoint(p); } break;
            case 'FX': {
                // only the player's own power or ultimate, and no more often than it comes back (Freeze holds this
                // screen's own player, so a flood of them would freeze it for good)
                const e = this.ents[num(d.i, -1)]; if (!e || e.local || !this.owns(from, e) || typeof d.kd !== 'string') break;
                const pw = d.kd === e.power, ul = d.kd === e.ult; if (!pw && !ul) break;
                const now = this.nowMs(), key = (pw ? 'p' : 'u') + e.i, last = this.fxAt.get(key);
                if (last !== undefined && now - last < (pw ? POWERS[e.power].cd * 1000 - FX_SLACK_MS : ULT_GAP_MS)) break;
                this.fxAt.set(key, now);
                e.p.x = clamp(num(d.x, e.p.x), -HW, HW); e.p.z = zc(num(d.z, e.p.z), e.side, 0, L + 3);
                if (d.kd === 'blink') this.blinkAt.set(e.i, { x: e.p.x, z: e.p.z, t: this.time });
                this.fx(e, d.kd, false);
                break;
            }
            case 'sy': if (fromSim && !this.isSim) this.applySync(d); break;
            case 'E': if (fromSim && !this.over && d.res && typeof d.res === 'object') { const r = readRes(d.res as Record<string, Json>, this); this.showResults(r); } break;
        }
    }

    /**
     * A hit from another screen. Anyone can run a modified client, so it's checked against this screen's match first:
     * the number only a little past ours (a huge one would lock everyone else out), from the player's owner, from
     * where the shuttle really is (on its flight, or on the server's racket) and within the hitter's reach, no faster
     * than any real shot. The team that hit it is the hitter's, and the touches can't be wound back or pinned on the
     * other side.
     */
    private gotLaunch(from: string, d: Record<string, Json>, fromSim: boolean): void {
        const S = this.sh, n = num(d.n, -1), s = nums(d.s, 7), tm = nums(d.tm, 2);
        if (!s || !tm || !Number.isInteger(n) || n < 0) return;
        const tie = n === S.n && fromSim && !this.isSim;
        if (!(n > S.n || tie) || n > S.n + N_AHEAD) return;
        if (this.phase === 'point' || this.phase === 'ending' || this.phase === 'over') return;
        const e = this.ents[num(d.i, -1)]; if (!e || e.gone || !this.owns(from, e)) return;
        const kd = typeof d.kd === 'string' && SHOTS.includes(d.kd) ? d.kd : 'lob';
        const px = clamp(s[0], -HW, HW), py = clamp(s[1], 0, 12), pz = clamp(s[2], -L - 8, L + 8);
        if (pz * e.side < -0.3 || !this.nearHitter(e, px, pz)) return;
        if (S.held ? S.held !== e : !tie && this.pred.n > 0 && !this.onFlight(px, py, pz)) {
            // maybe a hit we haven't had yet came first (it happens across several screens): try again after it
            if (!S.held && n > S.n + 1) this.deferred = { from, d };
            return;
        }
        const v = [s[3], s[4], s[5]], sp = Math.hypot(v[0], v[1], v[2]), k = sp > MAX_SHOT_V ? MAX_SHOT_V / sp : 1;
        [S.px, S.py, S.pz, S.vx, S.vy, S.vz, S.curve] = [px, py, pz, v[0] * k, v[1] * k, v[2] * k, clamp(s[6], -MAX_CURVE, MAX_CURVE)];
        S.n = n; S.netted = false; S.held = null; S.down = false;
        const mine = kd === 'serve' ? 1 : this.lastHitTeam === e.team ? this.touches[e.team] + 1 : 1;
        // touches: what the hitter says, but never fewer than this screen counted (one fewer when two hit at once)
        this.touches[e.team] = clamp(Math.max(Math.round(tm[e.team]), tie ? mine - 1 : mine), 1, 4); this.touches[1 - e.team] = 0;
        this.lastHitTeam = e.team; this.lastHitter = e; this.lastKind = kd; this.lastJump = !!d.j; this.wallAfterHit = false;
        this.rally = clamp(Math.round(num(d.ra, this.rally + 1)), 1, this.rally + N_AHEAD); this.pendingLand = null;
        if (this.phase === 'serve' || this.phase === 'countdown') { this.phase = 'rally'; this.stateT = 0; }
        if (kd === 'set') e.stats.sets++; else e.stats.hits++;
        if (kd === 'smash') e.stats.smashes++;
        this.hitFx(e, kd); this.actForShot(e, kd, contactRel(S.py, e.p.y));
        this.predict();
        // fly it on to where it is by now on the hitter's screen (the shared clock), at most a quarter second
        const at = num(d.at, 0);
        if (at && this.hooks.clock) {
            const lag = clamp((this.hooks.clock() - at) / 1000, 0, 0.25);
            for (let k = Math.round(lag / DT); k > 0 && this.phase === 'rally' && !S.down; k--) this.fly(DT);
            this.pred.t0 = this.time - Math.round(lag / DT) * DT;
        }
        if (this.isSim && this.touches[e.team] > 3) this.award(1 - e.team, 'TOO MANY TOUCHES', 'Only 3 touches per side');
        const q = this.deferred;
        if (q && num(q.d.n, -1) > S.n) { this.deferred = null; this.gotLaunch(q.from, q.d, q.from === this.o.simId()); }
    }

    /** this screen's clock in ms for timing what others send (the shared clock online, the match's alone) */
    private nowMs(): number { return this.hooks.clock ? this.hooks.clock() : this.time * 1000; }

    /** is (x, y, z) on the shuttle's current flight, as this screen flies it? */
    private onFlight(x: number, y: number, z: number): boolean {
        const P = this.pred;
        for (let i = 0; i <= P.n; i++) if (Math.hypot(P.xs[i] - x, P.ys[i] - y, P.zs[i] - z) < ON_FLIGHT) return true;
        return false;
    }

    /** could remote player e have hit the shuttle at (x, z)? Where it's drawn lags, so where its newest state or its last Blink put it count too */
    private nearHitter(e: Ent, x: number, z: number): boolean {
        const r = REACH + BIRDIE_R + HIT_SLACK, near = (px: number, pz: number) => Math.hypot(x - px, z - pz) <= r;
        if (near(e.p.x, e.p.z)) return true;
        const s = e.buf?.newest; if (s && near(s.x / SMS, s.z / SMS)) return true;
        const b = this.blinkAt.get(e.i);
        return !!b && this.time - b.t < 2 && near(b.x, b.z);
    }

    private applySync(d: Record<string, Json>): void {
        const sc = nums(d.sc, 2), sv = nums(d.sv, 2);
        if (sc) this.score = [sc[0], sc[1]];
        if (sv) this.server = [sv[0], sv[1]];
        if (d.st === 0 || d.st === 1) this.serveTeam = d.st;
        this.clock = num(d.c, this.clock);
        if (d.s === 'serve' && this.phase === 'point' && this.stateT > 1) { this.resetPositions(); this.phase = 'serve'; this.stateT = 0; }
        if (d.s !== 'countdown' && this.phase === 'countdown') { this.phase = d.s === 'rally' ? 'rally' : 'serve'; this.stateT = 0; this.cdN = 0; }
    }

    /** for a watcher who just arrived: everything needed to draw the match from here */
    snapshot(): Json {
        const S = this.sh;
        return {
            k: 'snap', sc: this.score, st: this.serveTeam, sv: this.server, s: this.phase, stT: r2(this.stateT), c: Math.round(this.clock),
            sh: [S.px, S.py, S.pz, S.vx, S.vy, S.vz, S.curve].map(r3), n: S.n, held: S.held ? S.held.i : -1, down: S.down ? 1 : 0,
            tm: [...this.touches], lt: this.lastHitTeam, ra: this.rally, lk: this.lastKind,
            rows: this.ents.map((e) => [e.stats.hits, e.stats.smashes, e.stats.sets, e.stats.winners, Math.round(e.meter), r2(e.frozenT), r2(e.slowT), r2(e.boostT), e.left ? 1 : 0]),
        };
    }

    private applySnap(d: Record<string, Json>): void {
        this.applySync(d);
        const S = this.sh, sh = nums(d.sh, 7), tm = nums(d.tm, 2);
        const ph = d.s;
        if (ph === 'serve' || ph === 'rally' || ph === 'point' || ph === 'ending') { this.phase = ph; this.stateT = num(d.stT, 0); this.cdN = 0; }
        if (sh) { [S.px, S.py, S.pz, S.vx, S.vy, S.vz, S.curve] = sh; S.n = num(d.n, S.n); S.down = !!d.down; S.netted = false; }
        const held = this.ents[num(d.held, -1)]; S.held = held ?? null;
        if (tm) this.touches = [tm[0], tm[1]];
        this.lastHitTeam = num(d.lt, -1); this.rally = num(d.ra, 0); this.lastKind = typeof d.lk === 'string' ? d.lk : '';
        const rows = Array.isArray(d.rows) ? d.rows.slice(0, this.ents.length) : [];
        rows.forEach((r, i) => {
            const e = this.ents[i], v = nums(r, 9); if (!e || !v) return;
            e.stats.hits = v[0]; e.stats.smashes = v[1]; e.stats.sets = v[2]; e.stats.winners = v[3]; e.meter = v[4]; e.frozenT = v[5]; e.slowT = v[6]; e.boostT = v[7];
            if (v[8] && !e.left) { e.left = true; e.human = false; e.name += ' (bot)'; }
        });
        if (!S.held && this.phase === 'rally') this.predict();
    }

    /** a person left: a bot plays on in their place, run by the sim */
    playerLeft(id: string): string | null {
        for (const e of this.ents) if (e.human && e.id === id && !e.gone) {
            e.human = false; e.left = true; e.name += ' (bot)';
            if (this.isSim) this.takeOver(e);
            return e.name;
        }
        return null;
    }

    /** the sim changed: if it's me now, the bots are mine */
    simChanged(mine: boolean): void {
        if (!mine || this.o.watching) return;
        for (const e of this.ents) if (!e.human && !e.local && !e.gone) this.takeOver(e);
    }

    private takeOver(e: Ent): void {
        e.local = true; e.buf = null;
        e.body.vx = e.body.vy = e.body.vz = 0; e.charging = false;
        e.bot.plan = null; e.bot.decided = -1; e.bot.thinkT = 0;
        if (this.phase === 'serve' && this.sh.held === e) e.bot.serveT = rand(0.9, 1.5);
    }
}

/** a point message from the network, checked */
export function readPoint(d: Record<string, Json>): PointMsg | null {
    const sc = nums(d.sc, 2), sv = nums(d.sv, 2), w = d.w, st = d.st;
    if (!sc || !sv || (w !== 0 && w !== 1) || (st !== 0 && st !== 1)) return null;
    return {
        k: 'P', w, rs: typeof d.rs === 'string' ? d.rs.slice(0, 24) : null, sub: typeof d.sub === 'string' ? d.sub.slice(0, 40) : '',
        sc: [sc[0], sc[1]], st, sv: [sv[0], sv[1]], over: d.over ? 1 : 0, lh: num(d.lh, -1), lk: typeof d.lk === 'string' ? d.lk : '',
        wall: d.wall ? 1 : 0, j: d.j ? 1 : 0, ra: num(d.ra, 0), lx: num(d.lx, 0), lz: num(d.lz, 0),
    };
}

/** the results from the network, checked (rows fall back to what this screen counted) */
export function readRes(d: Record<string, Json>, g: SmashGame): Res {
    const sc = nums(d.sc, 2) ?? g.score;
    const mine = g.resRows();
    const rows = Array.isArray(d.rows) ? d.rows.slice(0, mine.length).map((r): ResultRow | null => {
        if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
        const i = num(r.i, -1), base = mine[i]; if (!base) return null;
        return { i, name: base.name, t: base.t, h: num(r.h), s: num(r.s), st: num(r.st), w: num(r.w), gone: r.gone ? 1 : base.gone };
    }).filter((r): r is ResultRow => !!r) : mine;
    return { sc: [sc[0], sc[1]], rows: rows.length ? rows : mine, clock: num(d.clock, Math.round(g.clock)) };
}

/** did my team win? */
export const iWon = (res: Res, team: number): boolean => res.sc[team] > res.sc[1 - team];
export { isOver };
