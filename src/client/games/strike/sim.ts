// The match itself: fighters and their guns, damage and shields, kills, the rounds, the Core (plant, defuse,
// explosion), the score and the end. Ported from the old game with the same numbers. It draws nothing: effects,
// sounds and messages go through `hooks` (the scene on screen, nothing in the tests), and so do network messages.
//
// Who decides what (as in the old game):
//   - each game runs its own player (the sim's game also runs the bots): movement, shooting, credits, buying;
//   - a shot is traced on the shooter's screen; a hit on a fighter run elsewhere is sent to that fighter's game,
//     which applies it (shields first) and announces the kill;
//   - abilities are cast by their owner and rebuilt on every screen; each game applies their effects only to the
//     fighters it runs;
//   - the sim decides the rounds, the Core and the score. Every game keeps the round state, so whoever becomes
//     the sim when the old one leaves carries on from where it was.

import * as THREE from 'three';
import { Body } from '../../engine/body';
import { angLerp, clamp, pick } from '../../engine/math';
import type { World } from '../../engine/world';
import type { Json } from '../../../shared/protocol';
import type { RosterEntry } from '../types';
import { castAbility, castFx, clearEnts, entDamage, entsStep, devTrigger } from './abilities';
import { TacBot } from './bots';
import { MODES, type MapId, type ModeInfo } from './info';
import { setBarrier, type Barrier } from './mapbuild';
import { BOUNDS, buildRidgeNav, buildSandNav, cellWorld, HOLD_ORDER, siteAt, type NavNode } from './maps';
import type { Core, Ent, FeedEntry, Fighter, Round, Seg, Side, SndKind, V3, WS } from './model';
import { emptyState, FL, InterpBuffer, type NetState } from './netcode';
import {
    absorb, addCredits, agentOf, atkTeam, blastDamage, botBuy, coreBeepGap, curWid, damageFor, defTeam, DASH, ECON, fireGap, firstTo, give, halfRound, knifeDamage, mapOf, matchWinner,
    modeOf, moveSpeed, recoilKick, reloadMul, resetsLoadouts, roundByElim, roundCredits, roundEnd, roundStart, spreadOf, stripGuns, TIMES, useStep, type Sides, type StrikeCfg,
} from './rules';
import { canSee, chestOf, eyeOf, isEnemy, losClear, spreadDir, traceShot } from './trace';
import { AB_KEYS, AGENTS, killLabel as killLabelOf, QUICK_GUNS, SHIELDS, SLOTS, weaponAt, weaponIndex, WEAPONS, type AbKey, type Slot } from './weapons';
import {
    AB_FROM, AB_REACH, AB_REACH_ANY, ABIL_WINDOW, abLimit, Buckets, CLOSE, HIT_WINDOW, KILL_GAP, killCause, MAX_ENTS, maxHit, MINE_WINDOW, PEER_KNIFE, PLANT_SLACK, TRIG_SLACK, wpn,
} from './guard';

const V = THREE.Vector3;
export const r2 = (v: number): number => Math.round(v * 100) / 100;
export const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const P3 = (p: V3): number[] => [r2(p.x), r2(p.y), r2(p.z)];
const vecIn = (a: Json | undefined): V3 | null => Array.isArray(a) && a.length >= 3 ? new V(Number(a[0]) || 0, Number(a[1]) || 0, Number(a[2]) || 0) : null;
const num = (v: Json | undefined, d = -1): number => typeof v === 'number' && Number.isFinite(v) ? v : d;

/** what the match needs from the screen */
export interface Fx {
    beam(from: V3, to: V3, color: string, width: number): void;
    sparks(p: V3, color: string, n: number, speed: number): void;
    hole(p: V3, d: V3): void;
    boom(p: V3, r: number, color: string): void;
    flashLight(p: V3): void;
}

export interface SimHooks {
    fx: Fx;
    /** a sound; `vol` already includes how far away it is */
    snd(kind: SndKind, vol?: number, wid?: string): void;
    /** the big message in the middle */
    center(big: Seg[], sub: Seg[], dur: number): void;
    toast(text: string): void;
    shake(k: number): void;
    /** I got hit (the red edges, from which way) */
    hurt(amount: number, from: V3 | null): void;
    /** I hit someone (the hit marker) */
    hitMark(head: boolean, kill: boolean): void;
    /** my gun went off (the viewmodel kicks) */
    shot(wid: string): void;
    /** a bot says something */
    say(f: Fighter, text: string): void;
    /** a message to the other games (to one player, or everyone); null alone */
    send: ((d: Json, to?: string) => void) | null;
    /** do I decide the rounds right now (alone: always) */
    isSim(): boolean;
    /** a clock in ms (the remote fighters' buffers use it) */
    now(): number;
    /** the match is over (the scene shows the results) */
    ended?(w: number): void;
    /** a new round started (the scene resets its camera and closes the buy menu) */
    roundStarted?(): void;
}

export interface SimSetup {
    roster: RosterEntry[];
    cfg: StrikeCfg;
    world: World;
    barriers: Barrier[];
    /** my roster id */
    me: string;
    watching: boolean;
    /** null alone; else who runs the bots and the rounds */
    sim: string | null;
}

/** my controls for one step (the scene reads the keys, the mouse and the touch buttons) */
export interface PlayerInput {
    /** world-space wish direction, length 0..1 */
    wx: number; wz: number;
    jump: boolean; crouch: boolean; walk: boolean; use: boolean;
    /** trigger held, and a click this step */
    firing: boolean; click: boolean;
    ads: boolean;
}

/**
 * Admin powers (the admin panel's Powers tab; the list is in cheats.ts). They change only my own fighter, except
 * `freeze`, which stops the bots this game runs (so only the sim's game can use it).
 */
export interface StrikeCheats {
    god: boolean; oneHit: boolean; ammo: boolean; fast: boolean; jump: boolean; abil: boolean; wall: boolean; freeze: boolean;
}
export const noCheats = (): StrikeCheats => ({ god: false, oneHit: false, ammo: false, fast: false, jump: false, abil: false, wall: false, freeze: false });

const KILL_LINES = ['bruh', 'nice shot', 'lag!!', 'how', 'ok ok', 'gg', 'they\'re on me'];
const STATUS_T = ['tagT', 'slowT', 'stunT', 'blindT', 'nearT', 'revealT', 'lockT', 'buffT'] as const;

export function newWS(): WS {
    return { cur: 'secondary', last: 'melee', reloadT: 0, cool: 0, switchT: 0, ads: 0, adsHeld: false, firing: false, clicked: 0, shots: 0, rp: 0, ry: 0, sinceShot: 9, swingT: 0, swingHit: true, spin: 0, useT: 0, useAct: null, walk: false, rseed: Math.random() * 6, autoReload: 0 };
}

export class Strike {
    readonly cfg: StrikeCfg;
    readonly M: ModeInfo;
    readonly map: MapId;
    readonly world: World;
    readonly barriers: Barrier[];
    readonly nav: NavNode[];
    readonly fighters: Fighter[] = [];
    bots: TacBot[] = [];
    me: Fighter | null = null;
    ents: Ent[] = [];
    entSeq = 0;
    readonly idPfx = Math.random().toString(36).slice(2, 6);
    rd: Round | null = null;
    score: [number, number] = [0, 0];
    side: Sides = ['atk', 'def'];
    loss: [number, number] = [0, 0];
    core: Core | null = null;
    wasOt = false;
    timeLeft: number;
    over = false;
    winner = -1;
    feed: FeedEntry[] = [];
    plan: { site: 'A' | 'B'; lurk: boolean } | null = null;
    simT = 0;
    /** online (players and watchers): hits on fighters run elsewhere become messages */
    readonly net: boolean;
    readonly watching: boolean;
    /** my aim: camera yaw and pitch (pitch + = down), as the old camera had them */
    readonly aim = { yaw: Math.PI, pitch: 0.05 };
    /** I'm blinded by a flash (seconds left, and how long it was) */
    flashT = 0; flashMax = 1;
    hurtT = 0;
    /** where sounds are heard from (me, or the watcher's camera) */
    readonly listener = new V();
    /** what I bought this round (so I can sell it back) */
    bought: { id: string; cost: number; prev?: string | null; prevShield?: number }[] = [];
    /** my guns in the free modes: what I get every time I respawn */
    dmPick: { primary: string | null; secondary: string | null } = { primary: 'reaper', secondary: null };
    buyOpen = false;
    /** admin powers that are switched on (the scene hands in its own, so they last through a rematch) */
    cheat: StrikeCheats = noCheats();
    /** bots play my fighter too (screenshots and tests) */
    auto = false;
    playerInput: ((f: Fighter) => PlayerInput) | null = null;
    private spawnUsed = new Set<NavNode>();
    private syncT = 0;
    private tmp: NetState = emptyState();
    private simId: string | null;
    // ---------- what this game keeps to check other games' messages (limits in guard.ts) ----------
    /** who hurt whom lately (simT), as far as this game can tell: `${attacker}>${target}` */
    private hitEv = new Map<string, number>();
    /** when each fighter last cast each ability (simT): `${idx}:${agent}:${key}` */
    private castEv = new Map<string, number>();
    /** where the fighters I run were over the last second (a shot lands where the shooter saw you, a moment ago) */
    private hist = new Map<number, V3[]>();
    private histT = 0;
    /** when each fighter's death was last counted (simT, and in which round) */
    private deathAt = new Map<number, { t: number; n: number }>();
    /** damage a gadget or wall took from shots everyone saw (only the shooter's game applies it) */
    private entHit = new WeakMap<Ent, number>();
    /** casts per fighter and ability, and hits per attacker, target and weapon */
    private abTok = new Buckets();
    private dmgTok = new Buckets();

    constructor(setup: SimSetup, readonly hooks: SimHooks) {
        this.cfg = setup.cfg;
        this.M = modeOf(setup.cfg);
        this.map = mapOf(setup.cfg);
        this.world = setup.world;
        this.barriers = setup.barriers;
        this.net = setup.sim !== null;
        this.watching = setup.watching;
        this.simId = setup.sim;
        this.timeLeft = this.M.time ?? 0;
        this.nav = this.map === 'ridge' ? buildRidgeNav() : buildSandNav(this.world);
        const R = setup.roster;
        R.forEach((e, i) => {
            const human = !e.bot, isMe = !setup.watching && e.id === setup.me;
            const owner = human ? e.id : setup.sim ?? setup.me;
            const body = new Body(this.world);
            const f: Fighter = {
                idx: i, id: e.id, name: String(e.name || 'Player').slice(0, 24), human, team: Number(e.team ?? 0) | 0, agent: agentOf(e), owner,
                local: !setup.watching && (setup.sim === null || owner === setup.me), me: isMe,
                body, pos: new V(), vel: new V(), yaw: 0, elev: 0, crouch: false,
                hp: 100, shield: 0, credits: ECON.start, lo: { primary: null, secondary: 'pip' }, mag: { primary: 0, secondary: 12 }, res: { primary: 0, secondary: 36 },
                ab: { C: 0, Q: 0, E: 0 }, ult: 0, eCharge: 1, cTC: 0, cTQ: 0, ultT: 0,
                buffT: 0, slowT: 0, stunT: 0, blindT: 0, nearT: 0, revealT: 0, revealTeam: -1, tagT: 0, lockT: 0, dashT: 0, dashDir: new V(), healT: 0, healZ: false, ff: 0,
                akills: 0, adeaths: 0, aassists: 0, dmgBy: new Map(), lastDmgT: -99, dead: false, deadT: 0, gone: false,
                ws: newWS(), guardT: 0, spawnYaw: 0, stepT: 0, jumped: false, nbuf: new InterpBuffer(), netUsing: false, seen: false, last: null,
            };
            this.fighters.push(f);
            if (isMe) this.me = f;
        });
        for (const f of this.fighters) if (f.local && !f.human) this.bots.push(new TacBot(this, f));
    }

    // ---------- small helpers ----------
    get isSim(): boolean { return !this.net || this.hooks.isSim(); }
    send(d: Json, to?: string): void { if (this.net && !this.watching) this.hooks.send?.(d, to); }
    by(i: number): Fighter | null { return this.fighters[i] ?? null; }
    sideOf(f: Fighter): Side { return this.M.teams ? this.side[f.team] ?? 'atk' : 'ffa'; }
    alive(team: number): Fighter[] { return this.fighters.filter((f) => f.team === team && !f.dead && !f.gone); }
    teamKills(t: number): number { return this.fighters.filter((f) => f.team === t).reduce((s, f) => s + f.akills, 0); }
    siteAt(p: V3): 'A' | 'B' | null { return siteAt(this.map, p.x, p.z); }
    /** how loud something is from here */
    distVol(p: V3): number { return clamp(1 - p.distanceTo(this.listener) / 170, 0.06, 1) * 0.75; }
    snd(kind: SndKind, p?: V3 | null, wid?: string): void { this.hooks.snd(kind, p ? this.distVol(p) : 1, wid); }
    get fx(): Fx { return this.hooks.fx; }
    newId(f: Fighter): string { return `${f.idx}-${this.idPfx}${++this.entSeq}`; }
    rayCast(o: V3, d: V3, maxT: number): number { return this.world.rayCast(o.x, o.y, o.z, d.x, d.y, d.z, maxT); }
    canSee(a: V3, b: V3): boolean { return canSee(this.world, this.ents, a, b); }
    /** the direction I'm aiming */
    camDir(): V3 { const { yaw, pitch } = this.aim; return new V(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)); }
    /** my eye (the camera) */
    myEye(): V3 { const f = this.me!; return f.pos.clone().add(new V(0, f.crouch ? 3.1 : 4.55, 0)); }
    eyeOf(f: Fighter): V3 { return f.me ? this.myEye() : eyeOf(f); }

    // ---------- checking other games (see guard.ts) ----------
    /** a hurt b (or could have: a shot landed by them, a knife swung next to them) */
    private noteHit(a: Fighter, b: Fighter): void { if (a !== b) this.hitEv.set(a.idx + '>' + b.idx, this.simT); }
    /** f cast an ability (every game builds every cast, so every game knows) */
    noteCast(f: Fighter, ab: string): void { this.castEv.set(f.idx + ':' + ab, this.simT); }
    /** where we draw a fighter, where its newest state says it is, and a little further along that (lag) */
    private placesOf(f: Fighter): V3[] {
        const n = f.local ? null : f.nbuf.newest;
        return n ? [f.pos, new V(n.x, n.y, n.z), new V(n.x + n.vx * 0.25, n.y + n.vy * 0.25, n.z + n.vz * 0.25)] : [f.pos];
    }

    /**
     * Could `a` have hit `t` (a fighter I run) with `wid` from where we see them? Generous: any of where we see the shooter
     * (or their turret) to anywhere `t` was this last second, or a knife within reach of it. Walls block; smoke doesn't.
     */
    private plausibleHit(a: Fighter, t: Fighter, wid: string): boolean {
        const was = [t.pos, ...(this.hist.get(t.idx) ?? [])];
        if (wid === 'knife') return this.placesOf(a).some((p) => was.some((q) => Math.hypot(p.x - q.x, p.z - q.z) <= PEER_KNIFE && Math.abs(p.y - q.y) <= 8));
        const eyes: V3[] = [];
        if (wid === 'autogun') { for (const e of this.ents) if (e.type === 'dev' && e.kind === 'turret' && e.owner === a && !e.dead) eyes.push(e.p.clone().add(new V(0, 2.4, 0))); }
        else for (const p of this.placesOf(a)) for (const h of [3.1, 4.55]) eyes.push(p.clone().add(new V(0, h, 0)));
        const q = new V();
        for (const o of eyes) for (const w of was) for (const h of [1, 3, 4.6]) {
            q.set(w.x, w.y + h, w.z);
            if (o.distanceTo(q) <= CLOSE || losClear(this.world, o, q)) return true;
        }
        return false;
    }

    /**
     * Someone else's hit on a fighter I run: their own fighter, with a real weapon (the turret's for its owner), no more
     * than it does in one hit, no faster than it fires, from where they could have hit it. Friendly fire stays off (damage()).
     */
    private peerDamage(from: string, d: Record<string, Json>): void {
        const t = this.fighters[num(d.ti)]; if (!t || !t.local) return;
        const a = this.fighters[num(d.ai)]; if (!a || a.local || a.owner !== from) return;
        const wid = String(d.w ?? ''), w = wpn(wid); if (!w || (w.slot === 'none' && wid !== 'autogun')) return;
        const n = Math.min(num(d.n, 0), maxHit(w)); if (!(n > 0)) return;
        const k = w.pellets || 1;
        if (!this.dmgTok.take(a.idx + '>' + t.idx + ':' + wid, this.simT, k * 3 + 2, k * w.rate * 2 + 1)) return;
        if (!this.plausibleHit(a, t, wid)) return;
        this.damage(t, n, a, clamp(Math.round(num(d.p, 1)), 0, 2), wid);
    }

    /** a kill message names `a`: only if we know they hurt the victim lately (or cast the ability that did it) */
    private mayClaim(a: Fighter, t: Fighter, w: string): boolean {
        if (w.includes(':')) { const c = this.castEv.get(a.idx + ':' + w); if (c !== undefined && this.simT - c <= (w === 'grit:Q' ? MINE_WINDOW : ABIL_WINDOW)) return true; }
        const h = this.hitEv.get(a.idx + '>' + t.idx);
        return h !== undefined && this.simT - h <= HIT_WINDOW;
    }

    /** someone else's fighter died (its own game says so): once a life, and the killer only if they could have done it */
    private peerKill(t: Fighter, d: Record<string, Json>): void {
        const n = this.rd?.n ?? 0, last = this.deathAt.get(t.idx);
        if (last && (this.M.rounds ? last.n === n : this.simT - last.t < KILL_GAP)) return;
        this.deathAt.set(t.idx, { t: this.simT, n });
        const w = killCause(d.w), a = this.by(num(d.ai));
        this.kill(t, a && isEnemy(a, t) && this.mayClaim(a, t, w) ? a : null, clamp(Math.round(num(d.p, 1)), 0, 2), w, false);
    }

    /** someone else's ability: a real one of their agent's, cast from where they are, aimed within its reach, no more often than it comes back */
    private peerCast(f: Fighter, key: AbKey, eye: V3, dir: V3, x: Record<string, Json>): boolean {
        const A = AGENTS[f.agent]; if (!A || !this.M.abil) return false;
        const L = dir.length(); if (!(L > 0.9 && L < 1.1)) return false;
        if (!this.placesOf(f).some((p) => p.distanceTo(eye) <= AB_FROM)) return false;
        if (x.p !== undefined) { const p = vecIn(x.p); if (!p || p.distanceTo(eye) > (AB_REACH[f.agent + ':' + key] ?? AB_REACH_ANY)) return false; }
        if (this.ents.filter((e) => e.owner === f && !e.dead).length >= MAX_ENTS) return false;
        const [cap, per] = abLimit(A, key);
        return this.abTok.take(f.idx + ':' + key, this.simT, cap, per);
    }

    /** someone else's shot (drawn here): whoever it landed next to could have been hit, and gadgets it landed on were */
    private sawShot(sh: Fighter, w: { id: string; dmg: number[]; pellets?: number }, pts: V3[]): void {
        for (const o of this.fighters) if (!o.dead && !o.gone && isEnemy(sh, o) && this.placesOf(o).some((q) => pts.some((p) => Math.hypot(p.x - q.x, p.y - q.y - 3, p.z - q.z) <= 12))) this.noteHit(sh, o);
        const each = (w.dmg[1] ?? 0) * Math.max(1, (w.pellets ?? 1) / 8);
        for (const e of this.ents) {
            if (!e.hp || e.dead || !e.box || !isEnemy(sh, e.owner)) continue;
            const [lo, hi] = e.box;
            for (const p of pts) if (p.x > lo.x - 0.6 && p.x < hi.x + 0.6 && p.y > lo.y - 0.6 && p.y < hi.y + 0.6 && p.z > lo.z - 0.6 && p.z < hi.z + 0.6) this.entHit.set(e, (this.entHit.get(e) ?? 0) + each);
        }
    }

    private setBarriers(up: boolean): void { for (const b of this.barriers) setBarrier(b, up && this.map === 'ridge'); }

    // ---------- starting ----------
    start(): void {
        const M = this.M;
        if (M.rounds) {
            this.setBarriers(true);
            for (const f of this.fighters) { this.spawnAt(f); }
            this.core = { state: 'none', carrier: null, pos: null, site: '', half: null, defusing: null, beepT: 0 };
            if (this.isSim) this.startRound(1);
            else this.hooks.center([{ t: 'WOBBLE STRIKE' }], [{ t: 'Waiting for the host to start the round…' }], 3);
        } else {
            this.setBarriers(false);
            for (const f of this.fighters) if (f.local) this.respawn(f);
            this.hooks.center([{ t: 'FIGHT!' }], M.teams ? [{ t: `First team to ${M.goal} kills wins` }] : [{ t: `First to ${M.goal} kills wins · press ` }, { t: 'B', k: true }, { t: ' to pick your guns' }], 2.5);
        }
    }

    // ---------- spawning ----------
    /** where a fighter comes in, facing the way out of spawn (deathmatch: the spot farthest from enemies) */
    spawnPoint(f: Fighter): V3 {
        const M = this.M;
        if (this.map === 'ridge' && M.teams) {
            const side = M.rounds ? this.sideOf(f) : (f.team === 0 ? 'atk' : 'def'), c = side === 'atk' ? 'a' : 'd';
            const cells = this.nav.filter((n) => n.c === c && !this.spawnUsed.has(n));
            const n = pick(cells.length ? cells : this.nav.filter((x) => x.c === c));
            if (M.rounds) this.spawnUsed.add(n);
            const p = n.p.clone().add(new V((Math.random() - 0.5) * 3, 0.1, (Math.random() - 0.5) * 3)), look = cellWorld(15.5, side === 'atk' ? 20 : 3);
            const dx = look.x - p.x, dz = look.z - p.z;
            f.spawnYaw = Math.atan2(-dx, -dz); f.yaw = Math.atan2(dx, dz);
            return p;
        }
        const nodes = this.nav.filter((n) => n.ok);
        let best = nodes[0]!, bs = -1;
        for (let i = 0; i < 28; i++) {
            const n = pick(nodes);
            let md = 1e9; for (const o of this.fighters) if (o !== f && !o.dead && isEnemy(f, o)) md = Math.min(md, o.pos.distanceTo(n.p));
            if (md > bs) { bs = md; best = n; }
        }
        const B = BOUNDS[this.map], cx = (B.x0 + B.x1) / 2, cz = (B.z0 + B.z1) / 2;
        f.spawnYaw = Math.atan2(-(cx - best.p.x), -(cz - best.p.z));
        f.yaw = Math.atan2(cx - best.p.x, cz - best.p.z);
        return best.p.clone().add(new V((Math.random() - 0.5) * 2, 0.1, (Math.random() - 0.5) * 2));
    }

    private spawnAt(f: Fighter): void {
        const p = this.spawnPoint(f);
        f.pos.copy(p); f.vel.set(0, 0, 0); f.body.set(p.x, p.y, p.z);
        if (f.me) this.aim.yaw = f.spawnYaw;
    }

    /** back in the game at a spawn (the old Character.respawn + tOnRespawn) */
    respawn(f: Fighter): void {
        this.spawnAt(f);
        f.dead = false; f.deadT = 0; f.hp = 100; f.lastDmgT = -99; f.ff = 2.5;
        if (f.me) this.snd('spawn');
        this.onRespawn(f);
    }

    private onRespawn(f: Fighter): void {
        const M = this.M;
        for (const k of STATUS_T) f[k] = 0;
        f.dashT = 0; f.healT = 0;
        const ws = f.ws;
        ws.reloadT = 0; ws.useT = 0; ws.useAct = null; ws.ads = 0; ws.shots = 0; ws.rp = 0; ws.ry = 0; ws.swingT = 0; ws.autoReload = 0; f.dmgBy.clear();
        f.ff = M.rounds ? 0 : 1.5;
        if (!M.rounds) {
            f.shield = 50;
            if (f.me) { const d = this.dmPick; if (d.primary) give(f, d.primary); else stripGuns(f); if (d.secondary) give(f, d.secondary, !d.primary); }
            else if (f.local && !f.human) { give(f, pick(['reaper', 'reaper', 'halo', 'halo', 'viper', 'verdict', 'sentry', 'pike', 'mule', 'wasp'])); if (Math.random() < 0.4) give(f, pick(['magnum', 'hush', 'buzz']), false); f.ws.cur = 'primary'; }
            if (M.abil && f.ab.E < 1) f.ab.E = 1;
        }
        for (const s of ['primary', 'secondary'] as const) { const id = f.lo[s]; if (id) { f.mag[s] = WEAPONS[id]!.mag; f.res[s] = WEAPONS[id]!.res; } }
        f.ws.cur = f.lo.primary ? 'primary' : 'secondary';
        this.bots.find((b) => b.f === f)?.reset();
        if (f.me) { this.aim.pitch = 0.05; this.flashT = 0; }
    }

    // ---------- damage, kills, the feed ----------
    damage(target: Fighter, amount: number, attacker: Fighter | null, part: number, wid: string): void {
        if (this.over || target.dead || target.gone) return;
        if (attacker && attacker !== target && !isEnemy(attacker, target)) return;   // no friendly fire
        if (this.rd && this.rd.phase === 'buy') return;
        if (target.ff > 0 && attacker !== target) return;
        if (target.me && this.cheat.god && wid !== 'fall') return;   // falling out of the map (or the reset key) still respawns you
        if (attacker?.me && attacker !== target && this.cheat.oneHit) amount = Math.max(amount, 999);
        if (attacker) this.noteHit(attacker, target);
        if (this.net && !target.local) {
            if (this.watching) return;
            this.send({ k: 'dmg', ti: target.idx, ai: attacker ? attacker.idx : -1, n: Math.round(amount * 10) / 10, p: part, w: wid }, target.owner);
            if (attacker?.me) this.hooks.hitMark(part === 0, false), this.snd(part === 0 ? 'hitHead' : 'hitTick');
            return;
        }
        const r = absorb(target.hp, target.shield, amount);
        target.hp = r.hp; target.shield = r.shield; target.lastDmgT = this.simT;
        if (WEAPONS[wid]) target.tagT = 0.35;   // getting shot slows you down for a moment
        if (attacker && attacker !== target) target.dmgBy.set(attacker.idx, this.simT);
        if (target.me) { this.hurtT = Math.min(1, this.hurtT + amount / 60); this.snd('hurt'); this.hooks.hurt(amount, attacker && attacker !== target ? attacker.pos.clone() : null); }
        if (attacker?.me && target !== attacker) { this.hooks.hitMark(part === 0, false); this.snd(part === 0 ? 'hitHead' : 'hitTick'); }
        if (target.hp <= 0) { target.hp = 0; this.kill(target, attacker, part, wid, true); }
    }

    /** a fighter went down (`local` = this game decided it; remote kills arrive from the victim's game) */
    kill(target: Fighter, attacker: Fighter | null, part: number, wid: string, local: boolean): void {
        target.adeaths++; target.hp = 0;
        if (attacker && attacker !== target) {
            attacker.akills++;
            if (attacker.local) { this.addCredits(attacker, ECON.kill); this.addUlt(attacker, 1); if (attacker.buffT > 0) attacker.hp = Math.min(100, attacker.hp + 50); }
            if (attacker.local && this.cfg.mode === 'tdm') attacker.eCharge = Math.min(1, attacker.eCharge + 0.5);
        }
        if (target.local) this.addUlt(target, 1);
        // assists: anyone else who hurt them in the last 6 s
        for (const f of this.fighters) if (f !== attacker && f !== target && this.simT - (target.dmgBy.get(f.idx) ?? -99) < 6 && isEnemy(f, target)) f.aassists++;
        target.dmgBy.clear();
        const lbl = WEAPONS[wid] ? WEAPONS[wid]!.name : killLabelOf(wid);
        this.feed.unshift({ k: attacker && attacker !== target ? attacker.name : '', kt: attacker ? attacker.team : -1, v: target.name, vt: target.team, w: lbl, head: part === 0, t: this.simT, mine: !!(attacker?.me || target.me) });
        if (this.feed.length > 6) this.feed.length = 6;
        if (attacker?.me && target !== attacker) { this.hooks.hitMark(part === 0, true); this.snd('killDing'); this.hooks.center([{ t: 'ELIMINATED', c: '#ff5a3c' }, { t: ' ' + target.name }], part === 0 ? [{ t: 'Headshot!' }] : [], 1.4); }
        if (target.me) {
            const rs = this.M.rounds;
            this.hooks.center([{ t: attacker && attacker !== target ? `Eliminated by ${attacker.name}` : 'You were eliminated' }], [{ t: rs ? 'Spectating your team until the round ends' : 'Respawning…' }], 3);
        }
        if (!target.human && Math.random() < 0.12) this.hooks.say(target, pick(KILL_LINES));
        if (local && this.net) this.send({ k: 'kill', ti: target.idx, ai: attacker ? attacker.idx : -1, p: part, w: wid });
        if (!target.dead) this.die(target);
        this.dropCoreIfCarrier(target);
        this.checkRound();
    }

    private die(f: Fighter): void {
        f.dead = true; f.deadT = 0; f.ws.useT = 0; f.ws.useAct = null;
        if (f.me) this.snd('die');
    }

    addCredits(f: Fighter, n: number): void { if (this.M.econ) f.credits = addCredits(f.credits, n); }
    addUlt(f: Fighter, n: number): void { if (!this.M.abil) return; f.ult = Math.min(AGENTS[f.agent].ab.X.pts, f.ult + n); }

    // ---------- shooting (you, bots and turrets) ----------
    fireShot(sh: Fighter, wid: string, eye: V3, dir: V3, spread: number, from: V3): void {
        const w = WEAPONS[wid]!, pts: V3[] = [];
        for (let i = 0; i < (w.pellets || 1); i++) {
            const d = spreadDir(dir, spread);
            const hit = traceShot(this.world, this.fighters, this.ents, sh, eye, d, 600);
            if (!w.silent || i === 0 || w.pellets) this.fx.beam(from, hit.point, w.silent ? '#9fe8ff' : '#ffd27a', w.cls === 'snip' ? 0.09 : 0.045);
            pts.push(hit.point);
            if (hit.who) { this.damage(hit.who, damageFor(w, hit.part, hit.t), sh, hit.part, wid); this.fx.sparks(hit.point, hit.part === 0 ? '#ffffff' : '#ff5a5a', 3, 8); }
            else if (hit.ent) { entDamage(this, hit.ent, damageFor(w, 1, hit.t), sh); this.fx.sparks(hit.point, '#9fe8ff', 3, 8); }
            else if (hit.t < 600) { this.fx.sparks(hit.point, '#d8c8a8', 2, 6); this.fx.hole(hit.point, d); }
        }
        this.hooks.snd('gun', sh.me ? 1 : this.distVol(from) * (w.silent ? 0.6 : 1), wid);
        if (this.net && sh.local) this.send({ k: 'shot', i: sh.idx, w: wid, f: P3(from), p: pts.slice(0, 8).map(P3) });
    }

    meleeHit(sh: Fighter): void {
        const fx = Math.sin(sh.yaw), fz = Math.cos(sh.yaw), w = WEAPONS.knife!;
        for (const o of this.fighters) {
            if (o === sh || o.dead || !isEnemy(sh, o)) continue;
            const dx = o.pos.x - sh.pos.x, dy = o.pos.y - sh.pos.y, dz = o.pos.z - sh.pos.z, dist = Math.hypot(dx, dz);
            if (dist > (w.range ?? 7.5) || Math.abs(dy) > 4) continue;
            if (dist > 1.5 && (dx * fx + dz * fz) / dist < 0.5) continue;
            const back = (Math.sin(o.yaw) * fx + Math.cos(o.yaw) * fz) > 0.5;
            this.damage(o, knifeDamage(back), sh, 1, 'knife'); this.fx.sparks(o.pos.clone().add(new V(0, 3, 0)), '#ff5a5a', 8, 10);
        }
    }

    startReload(f: Fighter): void {
        const ws = f.ws, slot = ws.cur, w = WEAPONS[curWid(f)]!;
        if (w.melee || slot === 'melee' || ws.reloadT > 0 || f.mag[slot] >= w.mag || f.res[slot] <= 0) return;
        ws.reloadT = w.reload * reloadMul(f.buffT > 0); if (f.me) this.snd('reload');
    }

    private finishReload(f: Fighter): void {
        const slot = f.ws.cur; if (slot === 'melee') return;
        const w = WEAPONS[curWid(f)]!, take = Math.min(w.mag - f.mag[slot], f.res[slot]);
        f.mag[slot] += take; f.res[slot] -= take;
    }

    /** the gun ticking on: cooldowns, reload, the swing landing, the automatic reload when it runs dry */
    weaponTick(f: Fighter, dt: number): void {
        const ws = f.ws;
        ws.cool -= dt; ws.switchT = Math.max(0, ws.switchT - dt); ws.sinceShot += dt;
        if (ws.reloadT > 0) { ws.reloadT -= dt; if (ws.reloadT <= 0) { ws.reloadT = 0; this.finishReload(f); } }
        if (ws.autoReload > 0) { ws.autoReload -= dt; if (ws.autoReload <= 0 && ws.cur !== 'melee' && f.mag[ws.cur] <= 0) this.startReload(f); }
        if (ws.swingT > 0) { ws.swingT -= dt; if (!ws.swingHit && ws.swingT < 0.2) { ws.swingHit = true; this.meleeHit(f); } }
    }

    switchWeapon(f: Fighter, slot: Slot): void {
        const ws = f.ws;
        if (slot === 'primary' && !f.lo.primary) slot = ws.cur === 'secondary' ? 'melee' : 'secondary';
        if (f.dead || slot === ws.cur) return;
        if (slot !== 'melee' && !f.lo[slot]) return;
        ws.last = ws.cur; ws.cur = slot; ws.reloadT = 0; ws.switchT = slot === 'melee' ? 0.25 : 0.45; ws.swingT = 0; ws.shots = 0;
        if (f.me) this.snd('click');
    }

    /** one shot from a fighter's gun; false if it can't shoot right now */
    tryFire(f: Fighter, eye: V3, dir: V3 | null, from: V3 | null, spreadOverride?: number): boolean {
        const ws = f.ws, slot = ws.cur, wid = curWid(f), w = WEAPONS[wid]!;
        if (f.me && this.cheat.ammo && !w.melee && slot !== 'melee') { f.mag[slot] = w.mag; ws.reloadT = 0; ws.autoReload = 0; }
        if (ws.cool > 0 || ws.switchT > 0 || ws.reloadT > 0 || ws.useT) return false;
        if (w.melee) { ws.swingT = 0.32; ws.swingHit = false; ws.cool = 1 / w.rate; this.snd('swing', f.me ? null : f.pos); return true; }
        if (slot === 'melee') return false;
        if (f.mag[slot] <= 0) { if (f.me) this.snd('empty'); ws.cool = 0.25; this.startReload(f); return false; }
        f.mag[slot]--; ws.cool = fireGap(w, ws.spin, f.buffT > 0);
        const spread = spreadOverride !== undefined ? spreadOverride : spreadOf(this.shooter(f), w, ws);
        this.fireShot(f, wid, eye, dir!, spread, from!);
        ws.shots++; ws.sinceShot = 0;
        if (f.mag[slot] <= 0 && f.res[slot] > 0) ws.autoReload = 0.22;
        return true;
    }

    shooter(f: Fighter) { return { vel: f.vel, grounded: f.body.grounded, crouch: f.crouch, stunT: f.stunT, buffT: f.buffT, lockT: f.lockT, tagT: f.tagT, slowT: f.slowT }; }
    spreadNow(f: Fighter): number { const w = WEAPONS[curWid(f)]!; return w.melee ? 0.005 : spreadOf(this.shooter(f), w, f.ws); }
    speedOf(f: Fighter): number { return moveSpeed(this.shooter(f), WEAPONS[curWid(f)]!, f.ws, !!this.rd && this.rd.phase === 'end' && f.local && !f.me) * (f.me && this.cheat.fast ? 1.6 : 1); }

    /** move a fighter this game runs (the humanoid physics, with the gun's speed) */
    move(f: Fighter, dt: number, wx: number, wz: number, jump: boolean): void {
        const b = f.body;
        b.x = f.pos.x; b.y = f.pos.y; b.z = f.pos.z; b.vx = f.vel.x; b.vy = f.vel.y; b.vz = f.vel.z;
        b.jumped = f.jumped;
        let ev;
        if (f.dashT > 0) { f.dashT -= dt; ev = b.step(dt, f.dashDir.x, f.dashDir.z, false, DASH); }
        else ev = b.step(dt, wx, wz, jump, this.speedOf(f));
        if (ev.jumped && f.me && this.cheat.jump) b.vy *= 1.8;
        f.pos.set(b.x, b.y, b.z); f.vel.set(b.vx, b.vy, b.vz); f.jumped = b.jumped;
        if (f.me && ev.jumped) this.snd('jump');
        if (f.me && ev.landed > 40) this.snd('land');
        if (ev.killed && !f.dead) this.damage(f, 999, null, 1, 'fall');
    }

    /** running makes noise (walking and crouching are silent) */
    footsteps(f: Fighter, dt: number): void {
        const sp = Math.hypot(f.vel.x, f.vel.z), grounded = f.local ? f.body.grounded : f.vel.y === 0 || f.body.grounded;
        if (!grounded || sp < 12.5) { f.stepT = 0; return; }
        f.stepT += dt * sp / 18;
        if (f.stepT < 0.33) return; f.stepT = 0;
        if (f.me) this.snd('step');
        else { const d = f.pos.distanceTo(this.listener); if (d < 110) this.hooks.snd('fstep', clamp(1 - d / 110, 0.05, 1) * (this.me && isEnemy(f, this.me) ? 1 : 0.5)); }
    }

    /** timers on a fighter: slows, stuns, blinds, buffs, heals, abilities coming back */
    statusStep(f: Fighter, dt: number): void {
        for (const k of STATUS_T) if (f[k] > 0) f[k] = Math.max(0, f[k] - dt);
        if (f.ff > 0) f.ff -= dt;
        if (f.healT > 0) { const h = Math.min(f.healT, dt); f.healT -= h; f.hp = Math.min(100, f.hp + h * 20); }
        if (f.healZ) { f.hp = Math.min(100, f.hp + 25 * dt); f.shield = Math.min(50, f.shield + 12 * dt); f.healZ = false; }
        const A = AGENTS[f.agent], M = this.M;
        if (M.abil && A) {
            const E = A.ab.E;
            if (f.ab.E < E.free) { f.eCharge += dt / E.cd; if (f.eCharge >= 1) { f.eCharge = 0; f.ab.E++; } }
            if (!M.econ && !M.rounds) for (const key of ['C', 'Q'] as const) {
                if (f.ab[key] < A.ab[key].max) { const k = key === 'C' ? 'cTC' : 'cTQ'; f[k] += dt; if (f[k] > 35) { f[k] = 0; f.ab[key]++; } }
            }
            if (!M.rounds) { f.ultT += dt; if (f.ultT > 25) { f.ultT = 0; this.addUlt(f, 1); } }
        }
    }

    /** dead: in round modes you stay down until the next round, else you're back in 3 s */
    deadStep(f: Fighter, dt: number): void {
        f.deadT += dt;
        if (this.M.rounds) { if (f.deadT > 2.4) f.deadT = 2.4; return; }
        if (f.local && f.deadT > 3) this.respawn(f);
    }

    /** hold F: plant the Core (attacker carrying it, on a site) or defuse it (defender, next to it) */
    use(f: Fighter, dt: number, held: boolean): void {
        const C = this.core, R = this.rd;
        let can: 'plant' | 'defuse' | null = null;
        if (held && C && R && !f.dead && f.body.grounded) {
            if (C.state === 'carried' && C.carrier === f && R.phase === 'live' && this.siteAt(f.pos)) can = 'plant';
            else if (C.state === 'planted' && this.sideOf(f) === 'def' && C.pos && f.pos.distanceTo(C.pos) < TIMES.defuseR) can = 'defuse';
        }
        const halfMine = !!(C?.half && C.half.team === f.team);
        const ev = useStep(f.ws, can, dt, halfMine);
        if (ev === 'defuseStop') { if (C && C.defusing === f) C.defusing = null; this.send({ k: 'defx', i: f.idx }); }
        if (ev === 'defuseStart' && C) { C.defusing = f; this.send({ k: 'defs', i: f.idx }); }
        if (ev === 'half' && C) C.half = { team: f.team };
        if (can) { f.vel.x *= 0.5; f.vel.z *= 0.5; }
        if (ev === 'plantDone') this.requestPlant(f);
        if (ev === 'defuseDone') this.requestDefuse(f);
    }

    // ---------- you ----------
    private playerStep(f: Fighter, dt: number, I: PlayerInput): void {
        const ws = f.ws;
        if (f.dead) { this.deadStep(f, dt); ws.ads = 0; ws.useT = 0; return; }
        this.statusStep(f, dt);
        f.crouch = I.crouch && f.body.grounded && !f.dashT;
        ws.walk = I.walk;
        ws.firing = I.firing; ws.adsHeld = I.ads;
        if (I.click) ws.clicked = 6;
        this.use(f, dt, I.use);
        this.move(f, dt, I.wx, I.wz, I.jump && !this.over && !f.lockT && !ws.useT);
        f.yaw = Math.atan2(-Math.sin(this.aim.yaw), -Math.cos(this.aim.yaw));
        f.elev = -this.aim.pitch;
        this.footsteps(f, dt);
        const wid = curWid(f), w = WEAPONS[wid]!;
        this.weaponTick(f, dt);
        const canAds = ws.adsHeld && !w.melee && ws.reloadT <= 0 && ws.switchT <= 0 && !ws.useT && !!(w.zoom || w.scope);
        ws.ads = clamp(ws.ads + (canAds ? 1 : -1) * dt * (w.scope ? 6 : 9), 0, 1);
        if (w.spin) ws.spin = ws.firing ? ws.spin + dt : Math.max(0, ws.spin - dt * 2);
        const want = (w.auto ? ws.firing : ws.clicked > 0) && !this.over && !this.buyOpen && f.lockT <= 0;
        if (ws.clicked > 0) ws.clicked--;
        if (want && ws.cool <= 0) {
            const fired = this.tryFire(f, this.myEye(), this.camDir(), this.muzzle ? this.muzzle() : this.myEye());
            if (fired && !w.melee) {
                const k = recoilKick(w, ws.shots, ws.ads, f.crouch, ws.rseed);
                this.aim.pitch = clamp(this.aim.pitch - k.v, -1.45, 1.45); this.aim.yaw += k.h; ws.rp += k.v; ws.ry += k.h;
                this.hooks.shot(wid);
                if (w.scope) { ws.ads = 0; ws.adsHeld = false; this.scopeOut?.(); }   // bolt snipers come out of the scope after each shot
            }
            if (fired) ws.clicked = 0;
        }
        // recoil settles back when you stop shooting
        if (ws.sinceShot > (w.rate ? 1 / w.rate : 0.2) + 0.06) {
            const rec = Math.min(ws.rp, dt * (0.12 + ws.rp * 5)); this.aim.pitch += rec; ws.rp -= rec;
            const ry = ws.ry * Math.min(1, dt * 5); this.aim.yaw -= ry; ws.ry -= ry;
            ws.shots = Math.max(0, ws.shots - dt * 16);
        }
    }
    /** where my tracers start (the viewmodel's muzzle, in the world); set by the scene */
    muzzle: (() => V3) | null = null;
    /** the scene's ADS toggle (touch) is switched off by a sniper shot */
    scopeOut: (() => void) | null = null;

    /** cast one of my abilities */
    castMine(key: AbKey): boolean {
        const f = this.me; if (!f || f.dead || this.over || this.buyOpen) return false;
        const ok = castAbility(this, f, key, this.myEye(), this.camDir());
        if (ok && key === 'X') { const A = AGENTS[f.agent]; this.hooks.center([{ t: A.ab.X.name.toUpperCase(), c: A.color }], [], 1.2); }
        else if (!ok) this.snd('empty');
        return ok;
    }

    // ---------- one step ----------
    step(dt: number): void {
        this.simT += dt;
        const M = this.M;
        if (!this.over && !M.rounds) { this.timeLeft -= dt; if (this.timeLeft <= 0) { this.timeLeft = 0; if (this.isSim) this.timeUpEnd(); } }
        if (!this.over && M.rounds) this.roundStep(dt);
        const me = this.me;
        if (me && me.local) {
            if (this.auto) { if (!this.bots.some((x) => x.f === me)) this.bots.push(new TacBot(this, me)); }
            else if (this.playerInput) this.playerStep(me, dt, this.playerInput(me));
            else if (me.dead) this.deadStep(me, dt);
        }
        for (const b of this.bots) {
            const f = b.f;
            if (!f.local || (f.me && !this.auto)) continue;
            if (f.dead) { this.deadStep(f, dt); continue; }
            if (this.cheat.freeze && !f.me) { this.move(f, dt, 0, 0, false); continue; }   // frozen: they stand there and don't shoot
            const o = b.think(dt);
            this.move(f, dt, o.wx, o.wz, o.jump);
            this.footsteps(f, dt);
        }
        // nobody stands inside anybody
        for (const a of this.fighters) {
            if (a.dead || !a.local || a.gone) continue;
            for (const o of this.fighters) {
                if (o === a || o.dead || o.gone) continue;
                const dx = a.pos.x - o.pos.x, dz = a.pos.z - o.pos.z, d = Math.hypot(dx, dz);
                if (d < 2.1 && d > 0.001 && Math.abs(a.pos.y - o.pos.y) < 4) { a.pos.x += dx / d * (2.1 - d) * 0.5; a.pos.z += dz / d * (2.1 - d) * 0.5; }
            }
        }
        this.cheatStep();
        // where the fighters I run have been (hits from other games are checked against it)
        this.histT += dt;
        if (this.histT >= 0.1) {
            this.histT = 0;
            for (const f of this.fighters) if (f.local && !f.dead) { const h = this.hist.get(f.idx) ?? []; h.unshift(f.pos.clone()); if (h.length > 10) h.length = 10; this.hist.set(f.idx, h); }
        }
        entsStep(this, dt);
        if (this.net) for (const f of this.fighters) if (!f.local) this.remoteStep(f, dt);
        for (const f of this.fighters) if (!f.local && !f.dead && !f.gone) this.footsteps(f, dt);
        this.flashT = Math.max(0, this.flashT - dt);
        this.hurtT = Math.max(0, this.hurtT - dt * 0.9);
    }

    /** the admin powers that keep working every step */
    private cheatStep(): void {
        const me = this.me, C = this.cheat; if (!me || !me.local) return;
        if (C.abil && !me.dead) this.refillAbilities(me);
        if (C.wall) for (const f of this.fighters) if (isEnemy(me, f)) { f.revealT = Math.max(f.revealT, 0.3); f.revealTeam = me.team; }
    }

    /** every ability charge back, and the ultimate ready */
    refillAbilities(f: Fighter): void {
        const A = AGENTS[f.agent]; if (!A || !this.M.abil) return;
        f.ab.C = Math.max(f.ab.C, A.ab.C.max); f.ab.Q = Math.max(f.ab.Q, A.ab.Q.max); f.ab.E = Math.max(f.ab.E, A.ab.E.free, 1);
        f.ult = Math.max(f.ult, A.ab.X.pts);
    }

    private timeUpEnd(): void {
        if (this.M.teams) this.sendEnd(this.teamKills(0) >= this.teamKills(1) ? 0 : 1);
        else this.sendEnd([...this.fighters].sort((a, b) => b.akills - a.akills)[0]!.idx);
    }

    // ---------- rounds (the sim decides; everyone applies) ----------
    startRound(n: number): void {
        const s = roundStart(this.cfg, n, this.side, this.score);
        const atkT = s.sd[0] === 'atk' ? 0 : 1;
        const atk = this.fighters.filter((f) => f.team === atkT && !f.gone);
        const bots = atk.filter((f) => !f.human);
        const carrier = atk.length ? pick(bots.length && Math.random() < 0.6 ? bots : atk) : null;
        const m = { k: 'rs', n, sd: s.sd, sc: [...this.score], half: s.half ? 1 : 0, ot: s.ot ? 1 : 0, c: carrier ? carrier.idx : -1, gun: this.cfg.mode === 'quick' ? pick(QUICK_GUNS) : null, ls: [...this.loss] };
        this.send(m as unknown as Json); this.applyRoundStart(m);
    }

    applyRoundStart(m: { n: number; sd: string[]; sc: number[]; half: number; ot: number; c: number; gun: string | null; ls?: number[] }): void {
        const M = this.M;
        this.side = [m.sd[0] === 'def' ? 'def' : 'atk', m.sd[1] === 'atk' ? 'atk' : 'def'];
        this.score = [m.sc[0] ?? 0, m.sc[1] ?? 0]; if (m.ls) this.loss = [m.ls[0] ?? 0, m.ls[1] ?? 0];
        this.rd = { n: m.n, phase: 'buy', t: M.econ ? TIMES.buyEcon : TIMES.buyQuick, ot: !!m.ot };
        clearEnts(this); this.setBarriers(true); this.spawnUsed.clear(); this.abTok.reset();
        if (!this.core) this.core = { state: 'none', carrier: null, pos: null, site: '', half: null, defusing: null, beepT: 0 };
        const C = this.core;
        C.state = 'carried'; C.carrier = this.by(m.c); C.pos = null; C.half = null; C.defusing = null;
        const reset = resetsLoadouts(m.n, !!m.half, !!m.ot, this.wasOt);
        for (const f of this.fighters) {
            if (!f.local) {
                if (!f.gone) { f.dead = false; f.deadT = 0; f.hp = 100; f.nbuf.clear(); f.netUsing = false; f.guardT = 0.6; this.spawnAt(f); f.ws.useT = 0; }
                continue;
            }
            if (reset) { f.credits = m.ot ? ECON.ot : ECON.start; stripGuns(f); f.shield = 0; f.ab.C = 0; f.ab.Q = 0; }
            if (f.dead && !f.gone) { stripGuns(f); f.shield = 0; }
            if (f.gone) continue;
            if (f.dead) this.respawn(f);
            else { this.spawnAt(f); f.hp = 100; this.onRespawn(f); }
            f.hp = 100;
            const A = AGENTS[f.agent].ab;
            f.ab.E = A.E.free; f.eCharge = 0;
            if (!M.econ) { f.ab.C = A.C.max; f.ab.Q = A.Q.max; stripGuns(f); if (m.gun) give(f, m.gun); f.shield = 50; }
            const b = this.bots.find((x) => x.f === f);
            if (b) { b.reset(); this.botBuy(f); }
        }
        this.wasOt = !!m.ot;
        if (this.isSim) this.roundPlan();
        this.bought = [];
        this.buyOpen = false;
        this.hooks.roundStarted?.();
        const me = this.me, pre = m.half ? 'HALFTIME · SIDES SWAPPED · ' : m.ot ? 'DECIDER ROUND · ' : '';
        if (me) {
            const mySide = this.sideOf(me);
            this.hooks.center([{ t: `ROUND ${m.n} · ` }, { t: mySide === 'atk' ? 'ATTACK' : 'DEFEND', c: mySide === 'atk' ? '#ff7b6b' : '#6aa8ff' }],
                [{ t: pre + (mySide === 'atk' ? (C.carrier === me ? 'You carry the Core: plant it on A or B (hold F)' : 'Get the Core planted on site A or B') : 'Stop the plant, or defuse the Core (hold F)') }, ...(M.econ ? [{ t: ' · ' }, { t: 'B', k: true }, { t: ' buy' }] : [])], 4);
        } else {
            const atk = this.side[0] === 'atk' ? 0 : 1, car = C.carrier;
            this.hooks.center([{ t: `ROUND ${m.n}` }], [{ t: pre }, { t: TEAM_NAME[atk]!, c: TEAM_COL[atk] }, { t: ' attacks · ' }, { t: TEAM_NAME[1 - atk]!, c: TEAM_COL[1 - atk] }, { t: ' defends' + (car ? ` · ${car.name} carries the Core` : '') }], 4);
        }
        this.snd('spawn');
    }

    private botBuy(f: Fighter): void {
        const team = this.fighters.filter((o) => o.team === f.team), bank = team.reduce((s, o) => s + o.credits, 0) / Math.max(1, team.length);
        botBuy(f, { econ: this.M.econ, round: this.rd ? this.rd.n : 1, half: halfRound(this.cfg), teamBank: bank });
    }

    /** the team plan for a round, decided by whoever runs the bots */
    roundPlan(): void {
        const site = Math.random() < 0.5 ? 'A' : 'B';
        this.plan = { site, lurk: Math.random() < 0.5 };
        const atk = this.fighters.filter((f) => this.sideOf(f) === 'atk'), def = this.fighters.filter((f) => this.sideOf(f) === 'def');
        const holds = HOLD_ORDER;
        def.forEach((f, i) => { const b = this.bots.find((x) => x.f === f); if (b) b.hold = holds[i % holds.length]!; });
        atk.forEach((f, i) => { const b = this.bots.find((x) => x.f === f); if (b) b.site = this.plan!.lurk && i === atk.length - 1 && atk.length > 2 ? (site === 'A' ? 'B' : 'A') : site; });
    }

    setPhase(ph: Round['phase'], t: number): void {
        if (!this.rd) return;
        this.rd.phase = ph; this.rd.t = t;
        if (ph === 'live') { this.setBarriers(false); this.buyOpen = false; this.snd('hornWin'); }
    }

    endRound(win: number, why: string): void {
        if (!this.rd || this.rd.phase === 'end') return;
        const r = roundEnd(this.score, this.loss, win);
        const m = { k: 're', w: win, why, sc: r.sc, ls: r.ls };
        this.send(m); this.applyRoundEnd(m);
    }

    applyRoundEnd(m: { w: number; why: string; sc: number[]; ls: number[] }): void {
        const R = this.rd; if (!R || R.phase === 'end') return;
        R.phase = 'end'; R.t = TIMES.end; R.win = m.w;
        this.score = [m.sc[0] ?? 0, m.sc[1] ?? 0]; this.loss = [m.ls[0] ?? 0, m.ls[1] ?? 0];
        for (const f of this.fighters) if (f.local && !f.gone) this.addCredits(f, roundCredits(f.team === m.w, this.loss[f.team] ?? 0));
        const me = this.me;
        if (me) {
            const won = me.team === m.w, why = ({ elim: won ? 'Enemies eliminated' : 'Your team was eliminated', time: 'Time ran out', core: 'The Core went off', defuse: 'The Core was defused' } as Record<string, string>)[m.why] || '';
            this.hooks.center([{ t: won ? 'ROUND WON' : 'ROUND LOST', c: won ? '#3bd97a' : '#ff5a3c' }], [{ t: `${why} · ${this.score[me.team]} – ${this.score[1 - me.team]}` }], 4);
            this.snd(won ? 'hornWin' : 'hornLose');
        } else {
            const why = ({ elim: `${TEAM_NAME[1 - m.w]} was eliminated`, time: 'Time ran out', core: 'The Core went off', defuse: 'The Core was defused' } as Record<string, string>)[m.why] || '';
            this.hooks.center([{ t: TEAM_NAME[m.w]!, c: TEAM_COL[m.w] }, { t: ' WINS THE ROUND' }], [{ t: `${why} · ${this.score[0]} – ${this.score[1]}` }], 4);
            this.snd('hornWin');
        }
    }

    /** the sim checks how the round is going after every kill and tick */
    checkRound(): void {
        if (this.over || !this.isSim) return;
        const M = this.M;
        if (!M.rounds) {
            if (M.teams) { for (const t of [0, 1]) if (this.teamKills(t) >= (M.goal ?? 80)) { this.sendEnd(t); return; } }
            else { const top = [...this.fighters].sort((a, b) => b.akills - a.akills)[0]; if (top && top.akills >= (M.goal ?? 30)) this.sendEnd(top.idx); }
            return;
        }
        const R = this.rd; if (!R || (R.phase !== 'live' && R.phase !== 'planted')) return;
        const atkT = atkTeam(this.side);
        const w = roundByElim(R.phase, this.side, this.alive(atkT).length, this.alive(1 - atkT).length);
        if (w !== null) this.endRound(w, 'elim');
    }

    private roundStep(dt: number): void {
        const R = this.rd; if (!R) return;
        R.t -= dt;
        const host = this.isSim;
        if (host && this.net) { this.syncT += dt; if (this.syncT > 2) { this.syncT = 0; this.send({ k: 'sync', ph: R.phase, t: r2(R.t), n: R.n }); } }
        const C = this.core;
        if (R.phase === 'planted' && C && C.state === 'planted' && C.pos) {
            C.beepT -= dt;
            if (C.beepT <= 0) { C.beepT = coreBeepGap(R.t); if (this.listener.distanceTo(C.pos) < 140) this.snd(R.t < 10 ? 'coreBeepHi' : 'coreBeep'); }
        }
        if (!host) return;
        if (R.phase === 'buy' && R.t <= 0) { this.send({ k: 'ph', ph: 'live', t: TIMES.live }); this.setPhase('live', TIMES.live); }
        else if (R.phase === 'live' && R.t <= 0) this.endRound(defTeam(this.side), 'time');
        else if (R.phase === 'planted' && R.t <= 0) { this.send({ k: 'ex' }); this.explode(); this.endRound(atkTeam(this.side), 'core'); }
        else if (R.phase === 'end' && R.t <= 0) {
            const w = matchWinner(this.score, firstTo(this.cfg));
            if (w >= 0) this.sendEnd(w); else this.startRound(R.n + 1);
        }
        // somebody walks over a dropped Core
        if (C && C.state === 'dropped' && C.pos && R.phase === 'live') for (const f of this.fighters) if (!f.dead && !f.gone && this.sideOf(f) === 'atk' && f.pos.distanceTo(C.pos) < TIMES.pickR) { const m = { k: 'cp', i: f.idx }; this.send(m); this.applyCore(m); break; }
    }

    // ---------- the Core ----------
    dropCoreIfCarrier(f: Fighter): void {
        const C = this.core; if (!C || C.state !== 'carried' || C.carrier !== f || !this.isSim) return;
        const m = { k: 'cd', p: [r2(f.pos.x), r2(Math.max(0, f.pos.y)), r2(f.pos.z)] }; this.send(m); this.applyCore(m);
    }

    applyCore(m: { k: string; p?: number[]; i?: number }): void {
        const C = this.core; if (!C) return;
        if (m.k === 'cd' && m.p) { C.state = 'dropped'; C.carrier = null; C.pos = new V(m.p[0], m.p[1], m.p[2]); if (this.me && this.sideOf(this.me) === 'atk') this.hooks.toast('The Core was dropped'); }
        if (m.k === 'cp') { C.state = 'carried'; C.carrier = this.by(m.i ?? -1); C.pos = null; if (C.carrier?.me) { this.hooks.toast('You picked up the Core'); this.snd('pop'); } }
    }

    private requestPlant(f: Fighter): void {
        if (this.isSim) this.doPlant(f, f.pos.clone());
        else this.send({ k: 'plq', i: f.idx, p: P3(f.pos) });
    }

    doPlant(f: Fighter, p: V3): void {
        const R = this.rd, C = this.core;
        if (!R || R.phase !== 'live' || !C || C.state !== 'carried' || C.carrier !== f || f.dead) return;
        const m = { k: 'pl', i: f.idx, p: P3(p), s: this.siteAt(p) || '?' };
        this.send(m); this.applyPlant(m);
    }

    applyPlant(m: { i: number; p: number[]; s: string }): void {
        const C = this.core; if (!C) return;
        const f = this.by(m.i);
        C.state = 'planted'; C.carrier = null; C.pos = new V(m.p[0], m.p[1], m.p[2]); C.site = m.s; C.half = null; C.beepT = 0;
        this.setPhase('planted', TIMES.planted);
        for (const o of this.fighters) if (o.local && this.sideOf(o) === 'atk') this.addCredits(o, ECON.plant);
        if (f && f.local) this.addUlt(f, 1);
        const me = this.me;
        this.hooks.center([{ t: 'CORE PLANTED', c: '#ff3bd4' }], [{ t: me ? `Site ${m.s} · ${this.sideOf(me) === 'def' ? 'defuse it: hold F next to it' : 'defend it for 45 s'}` : `Site ${m.s}${f ? ' · ' + f.name : ''}` }], 3);
        this.hooks.snd('boom', 0.3);
        for (const b of this.bots) b.path = [];
    }

    private requestDefuse(f: Fighter): void {
        if (this.isSim) this.doDefuse(f); else this.send({ k: 'dfq', i: f.idx });
    }

    doDefuse(f: Fighter): void {
        const R = this.rd, C = this.core;
        if (!R || R.phase !== 'planted' || !C || C.state !== 'planted' || f.dead) return;
        const m = { k: 'df', i: f.idx }; this.send(m); this.applyDefuse(m);
        this.endRound(f.team, 'defuse');
    }

    applyDefuse(m: { i: number }): void {
        const C = this.core; if (!C) return;
        const f = this.by(m.i);
        C.state = 'defused'; C.defusing = null;
        if (f && f.local) this.addUlt(f, 1);
        this.hooks.center([{ t: 'CORE DEFUSED', c: '#6aa8ff' }], [{ t: f ? f.name : '' }], 2.5);
    }

    explode(): void {
        const C = this.core; if (!C || !C.pos) return;
        C.state = 'exploded';
        this.fx.boom(C.pos.clone().add(new V(0, 3, 0)), 60, '#ff3bd4'); this.hooks.snd('boom', 1.6); this.hooks.shake(2);
        for (const f of this.fighters) if (f.local && !f.dead) { const d = f.pos.distanceTo(C.pos); const n = blastDamage(d); if (n > 0) this.damage(f, n, null, 1, 'core'); }
    }

    // ---------- the end ----------
    sendEnd(w: number): void {
        if (this.over) return;
        this.send({ k: 'end', w }); this.endMatch(w);
    }

    endMatch(w: number): void {
        if (this.over) return;
        this.over = true; this.winner = w; this.buyOpen = false;
        this.hooks.ended?.(w);
    }

    // ---------- buying (my own credits and guns) ----------
    buy(id: string): void {
        const f = this.me; if (!f) return;
        const M = this.M, free = !M.econ;
        if (!free && this.rd && this.rd.phase !== 'buy') return;
        const sold = this.bought.findIndex((b) => b.id === id);
        if (id.startsWith('sh:')) {
            if (!M.rounds) return;
            const s = SHIELDS[id.slice(3) as keyof typeof SHIELDS]; if (!s) return;
            if (sold >= 0) { const b = this.bought.splice(sold, 1)[0]!; f.credits += b.cost; f.shield = b.prevShield ?? 0; }
            else if (f.shield < s.amt && f.credits >= s.cost) { this.bought.push({ id, cost: s.cost, prevShield: f.shield }); f.credits -= s.cost; f.shield = s.amt; this.snd('buy'); }
        } else if (id.startsWith('ab:')) {
            if (!M.econ) return;
            const k = id.slice(3) as 'C' | 'Q', a = AGENTS[f.agent].ab[k]; if (!a) return;
            if (f.ab[k] < a.max && f.credits >= a.cost) { this.bought.push({ id: id + '#' + this.bought.length, cost: a.cost }); f.credits -= a.cost; f.ab[k]++; this.snd('buy'); }
            else {
                let j = -1; for (let i = this.bought.length - 1; i >= 0; i--) if (this.bought[i]!.id.startsWith(id + '#')) { j = i; break; }
                if (j >= 0 && f.ab[k] > 0) { f.credits += this.bought.splice(j, 1)[0]!.cost; f.ab[k]--; }
            }
        } else {
            const w = WEAPONS[id]; if (!w || w.hidden || w.melee || w.slot === 'none' || w.slot === 'melee') return;
            const slot = w.slot;
            if (free) { this.dmPick[slot] = id; give(f, id); this.snd('buy'); }
            else if (sold >= 0) {
                const b = this.bought.splice(sold, 1)[0]!; f.credits += b.cost;
                if (b.prev) { f.lo[slot] = b.prev; f.mag[slot] = WEAPONS[b.prev]!.mag; f.res[slot] = WEAPONS[b.prev]!.res; }
                else if (slot === 'primary') { f.lo.primary = null; f.ws.cur = 'secondary'; }
                else give(f, 'pip');
            } else if (f.lo[slot] !== id && f.credits >= w.cost) {
                this.bought.push({ id, cost: w.cost, prev: f.lo[slot] }); f.credits -= w.cost; give(f, id); this.snd('buy');
            }
        }
    }

    /** can I open the buy menu now? null = yes, else why not */
    buyBlocked(): string | null {
        const f = this.me, M = this.M; if (!f) return 'watching';
        if (f.dead && M.rounds) return 'You\'re out until the next round';
        if (!M.econ && M.rounds) return 'No buying in Quick Plant: everyone gets the same gun';
        if (M.rounds && this.rd && this.rd.phase !== 'buy') return 'You can only buy during the buy phase';
        if (M.rounds && !this.rd) return 'Wait for the round to start';
        return null;
    }

    resetPressed(): void {
        const f = this.me; if (!f || f.dead) return;
        if (this.M.rounds) { this.hooks.toast('No resetting during a round'); return; }
        this.damage(f, 999, null, 1, 'fall');
    }

    // ---------- other people's fighters ----------
    private remoteStep(f: Fighter, dt: number): void {
        if (f.gone) return;
        if (f.dead) { f.deadT = Math.min(2.5, f.deadT + dt); }
        if (f.guardT > 0) f.guardT -= dt;
        const s = this.tmp;
        if (!f.nbuf.sample(this.hooks.now(), s)) return;
        const fl = s.fl;
        if (!(fl & FL.dead) && f.dead) { f.dead = false; f.deadT = 0; f.hp = 100; }
        if (fl & FL.dead && !f.dead && f.guardT <= 0) { f.hp = 0; this.die(f); this.dropCoreIfCarrier(f); }
        if (fl & FL.dead && f.guardT > 0) return;
        if (f.dead) return;
        f.seen = true;
        f.pos.set(s.x, s.y, s.z); f.vel.set(s.vx, s.vy, s.vz); f.yaw = s.yaw; f.elev = s.elev;
        f.hp = s.hp; f.shield = s.shield; f.crouch = !!(fl & FL.crouch); f.body.grounded = !!(fl & FL.ground);
        f.ws.swingT = fl & FL.swing ? 0.2 : 0; f.netUsing = !!(fl & FL.using); f.ws.ads = fl & FL.ads ? 1 : 0;
        f.credits = s.credits; f.ab.C = s.abC; f.ab.Q = s.abQ; f.ab.E = s.abE; f.ult = s.ult;
        const pri = weaponAt(s.pri), sec = weaponAt(s.sec), wid = weaponAt(s.wid);
        f.lo.primary = pri && WEAPONS[pri] ? pri : null; f.lo.secondary = sec && WEAPONS[sec] ? sec : null;
        if (wid && WEAPONS[wid]) { const w = WEAPONS[wid]!; if (w.melee) f.ws.cur = 'melee'; else if (w.slot === 'primary' || w.slot === 'secondary') { f.lo[w.slot] = wid; f.ws.cur = w.slot; } }
        f.last = { ...s };
    }

    /** a fighter as a state message */
    stateOf(f: Fighter): NetState {
        const fl = (f.dead ? FL.dead : 0) | (f.crouch ? FL.crouch : 0) | (f.ws.swingT > 0 ? FL.swing : 0) | (f.body.grounded ? FL.ground : 0) | (f.vel.y > 0 ? FL.rising : 0) | (f.ws.useT ? FL.using : 0) | (f.ws.ads > 0.5 ? FL.ads : 0);
        return {
            i: f.idx, x: f.pos.x, y: f.pos.y, z: f.pos.z, vx: f.vel.x, vy: f.vel.y, vz: f.vel.z, yaw: f.yaw, elev: f.elev,
            hp: Math.max(0, Math.round(f.hp)), shield: Math.round(f.shield), fl, wid: weaponIndex(curWid(f)), pri: weaponIndex(f.lo.primary), sec: weaponIndex(f.lo.secondary),
            credits: Math.round(f.credits), abC: f.ab.C, abQ: f.ab.Q, abE: f.ab.E, ult: f.ult,
        };
    }

    /** a state frame from another game (sender clock t, our clock r) */
    gotStates(from: string, t: number, r: number, list: readonly NetState[]): void {
        for (const s of list) {
            const f = this.fighters[s.i]; if (!f || f.local || f.owner !== from) continue;
            f.nbuf.push(from, t, r, s);
            // a knife swing: anyone in reach of it could have been cut (that's how this game knows who can claim a kill)
            if (s.fl & FL.swing && !(s.fl & FL.dead)) for (const o of this.fighters) if (!o.dead && isEnemy(f, o) && this.placesOf(o).some((q) => Math.hypot(q.x - s.x, q.z - s.z) <= PEER_KNIFE)) this.noteHit(f, o);
        }
    }

    /** an event from another game */
    got(from: string, d: Record<string, Json>): void {
        const F = this.fighters, host = this.isSim;
        const own = (i: number) => { const f = F[i]; return f && !f.local && f.owner === from ? f : null; };
        const fromSim = from === this.simId;
        switch (d.k) {
            case 'shot': {
                const sh = own(num(d.i)); if (!sh) break;
                const w = wpn(String(d.w)) ?? WEAPONS.pip!, fromP = vecIn(d.f); if (!fromP) break;
                const pts: V3[] = [];
                for (const p of Array.isArray(d.p) ? d.p.slice(0, 16) : []) { const to = vecIn(p); if (!to) continue; pts.push(to); this.fx.beam(fromP, to, w.silent ? '#9fe8ff' : '#ffd27a', w.cls === 'snip' ? 0.09 : 0.045); this.fx.sparks(to, '#d8c8a8', 2, 6); }
                this.sawShot(sh, w, pts);
                this.hooks.snd('gun', this.distVol(fromP) * (w.silent ? 0.6 : 1), w.id);
                this.remoteShot?.(sh, w.id);
                break;
            }
            case 'dmg': this.peerDamage(from, d); break;
            case 'kill': { const t = own(num(d.ti)); if (t) this.peerKill(t, d); break; }
            case 'ab': {
                const f = own(num(d.i)); if (!f) break;
                const key = String(d.key) as AbKey, e = vecIn(d.e), dir = vecIn(d.d); if (!e || !dir || !AB_KEYS.includes(key)) break;
                const x = (d.x && typeof d.x === 'object' && !Array.isArray(d.x) ? d.x : {}) as Record<string, Json>;
                if (this.peerCast(f, key, e, dir, x)) castFx(this, f, key, e, dir, x, String(d.id ?? '').slice(0, 48));
                break;
            }
            // a trap went off on the game of the one who walked into it: only that game says so, about its own fighter, next to the trap
            case 'trig': {
                const e = this.ents.find((x) => x.id === d.id), o = own(num(d.ti));
                if (e && o && e.type === 'dev' && (e.kind === 'alarm' || e.kind === 'mine') && isEnemy(e.owner, o) && this.placesOf(o).some((p) => p.distanceTo(e.p) <= (e.r ?? 0) + TRIG_SLACK)) devTrigger(this, e, o);
                break;
            }
            // a gadget or wall shot down: by its owner, or by someone whose shots we saw do (at least half) of it
            case 'entx': {
                const e = this.ents.find((x) => x.id === d.id); if (!e || e.dead) break;
                const full = e.maxHp ?? e.hp ?? 0, taken = full - (e.hp ?? full) + (this.entHit.get(e) ?? 0);
                if (e.owner.owner === from || (full > 0 && taken >= full * 0.5)) this.removeEnt(e);
                break;
            }
            case 'defs': if (this.core && own(num(d.i))) this.core.defusing = this.by(num(d.i)); break;
            case 'defx': if (this.core && own(num(d.i))) this.core.defusing = null; break;
            // to the sim: a plant on a site, where the carrier is
            case 'plq': if (host) {
                const f = own(num(d.i)), p = vecIn(d.p);
                if (f && p && !f.dead && this.siteAt(p) && this.placesOf(f).some((q) => q.distanceTo(p) <= PLANT_SLACK)) this.doPlant(f, p);
            } break;
            case 'dfq': if (host) { const f = own(num(d.i)), C = this.core; if (f && C && C.pos && f.pos.distanceTo(C.pos) < TIMES.defuseHostR) this.doDefuse(f); } break;
            // from the sim
            case 'rs': if (!host && fromSim && Array.isArray(d.sd) && Array.isArray(d.sc)) this.applyRoundStart({ n: num(d.n, 1), sd: d.sd.map(String), sc: d.sc.map((x) => num(x, 0)), half: num(d.half, 0), ot: num(d.ot, 0), c: num(d.c), gun: typeof d.gun === 'string' && WEAPONS[d.gun] ? d.gun : null, ls: Array.isArray(d.ls) ? d.ls.map((x) => num(x, 0)) : undefined }); break;
            case 'ph': if (!host && fromSim && (d.ph === 'live' || d.ph === 'buy' || d.ph === 'planted')) this.setPhase(d.ph, num(d.t, 0)); break;
            case 're': if (!host && fromSim && Array.isArray(d.sc) && Array.isArray(d.ls)) { if (!this.rd) this.rd = { n: 1, phase: 'live', t: 0, ot: false }; this.applyRoundEnd({ w: num(d.w, 0) ? 1 : 0, why: String(d.why ?? ''), sc: d.sc.map((x) => num(x, 0)), ls: d.ls.map((x) => num(x, 0)) }); } break;
            case 'pl': if (!host && fromSim && Array.isArray(d.p)) this.applyPlant({ i: num(d.i), p: d.p.map((x) => num(x, 0)), s: String(d.s ?? '?') }); break;
            case 'df': if (!host && fromSim) this.applyDefuse({ i: num(d.i) }); break;
            case 'ex': if (!host && fromSim) this.explode(); break;
            case 'cd': case 'cp': if (!host && fromSim) this.applyCore({ k: d.k, p: Array.isArray(d.p) ? d.p.map((x) => num(x, 0)) : undefined, i: num(d.i) }); break;
            case 'sync': {
                if (host || !fromSim || !this.M.rounds) break;
                const n = num(d.n, 0), ph = d.ph, t = num(d.t, 0), R = this.rd;
                if (ph !== 'buy' && ph !== 'live' && ph !== 'planted' && ph !== 'end') break;
                if (!R || R.n !== n) { this.rd = { n, phase: ph, t, ot: false }; this.setBarriers(ph === 'buy'); }   // missed the round start: catch up
                else if (R.phase === ph) R.t = t;
                else if (ph !== 'end') this.setPhase(ph, t);
                break;
            }
            case 'end': if (!this.over && (fromSim || !this.net)) this.endMatch(num(d.w, 0)); break;
        }
    }
    /** a shot from someone else (the watcher's viewmodel kicks when it's who they follow) */
    remoteShot: ((f: Fighter, wid: string) => void) | null = null;

    removeEnt(e: Ent): void {
        e.dead = true;
        if (e.solid) this.world.removeSolid(e.solid);
    }

    /** someone left mid-match: their fighter is gone */
    playerLeft(id: string): Fighter[] {
        const out: Fighter[] = [];
        for (const f of this.fighters) if (f.human && f.owner === id && !f.gone) {
            f.gone = true; if (!f.dead) this.die(f);
            this.feed.unshift({ k: '', kt: -1, v: f.name + ' left', vt: f.team, w: '', head: false, t: this.simT, mine: false });
            this.dropCoreIfCarrier(f);
            out.push(f);
        }
        this.checkRound();
        return out;
    }

    /** the sim changed: the bots now run on the new sim's game (if that's me, they carry on from where they were) */
    simChanged(sim: string, mine: boolean): void {
        const was = this.simId;
        this.simId = sim;
        if (!was || sim === was) return;
        for (const f of this.fighters) {
            if (f.human) continue;
            f.owner = sim;
            const local = mine && !this.watching;
            if (local && !f.local) {
                f.local = true; f.nbuf.clear(); f.body.set(f.pos.x, f.pos.y, f.pos.z); f.vel.set(0, 0, 0);
                if (f.dead && !this.M.rounds) f.deadT = Math.max(f.deadT, 2.9);
                for (const s of ['primary', 'secondary'] as const) { const id = f.lo[s]; if (id) { f.mag[s] = WEAPONS[id]!.mag; f.res[s] = WEAPONS[id]!.res; } }
                if (!this.bots.some((b) => b.f === f)) this.bots.push(new TacBot(this, f));
            } else if (!local && f.local) { f.local = false; f.nbuf.clear(); this.bots = this.bots.filter((b) => b.f !== f); }
        }
        if (mine && !this.watching) { if (this.rd && !this.plan) this.roundPlan(); this.hooks.toast('You\'re now running this match'); }
        this.checkRound();
    }

    // ---------- watchers: what isn't sent all the time ----------
    snapshot(): Json {
        const R = this.rd, C = this.core;
        return {
            k: 'wsnap', sc: [...this.score], sd: [...this.side], ls: [...this.loss], tl: r2(this.timeLeft),
            rd: R ? { n: R.n, ph: R.phase, t: r2(R.t), ot: R.ot ? 1 : 0, win: R.win === undefined ? -1 : R.win } : null,
            c: C ? { s: C.state, i: C.carrier ? C.carrier.idx : -1, p: C.pos ? P3(C.pos) : null, site: C.site || null, df: C.defusing ? C.defusing.idx : -1 } : null,
            f: this.fighters.map((f) => [f.idx, f.akills, f.adeaths, f.aassists, (f.dead ? 1 : 0) | (f.gone ? 2 : 0), Math.round(f.hp), Math.round(f.shield), weaponIndex(curWid(f)), r2(f.pos.x), r2(f.pos.y), r2(f.pos.z), r3(f.yaw)]),
            ov: this.over ? 1 : 0, w: this.winner,
        };
    }

    applySnap(d: Record<string, Json>): void {
        const nums = (a: Json | undefined) => Array.isArray(a) ? a.map((x) => num(x, 0)) : null;
        const sc = nums(d.sc), ls = nums(d.ls);
        if (sc) this.score = [sc[0] ?? 0, sc[1] ?? 0];
        if (Array.isArray(d.sd)) this.side = [d.sd[0] === 'def' ? 'def' : 'atk', d.sd[1] === 'atk' ? 'atk' : 'def'];
        if (ls) this.loss = [ls[0] ?? 0, ls[1] ?? 0];
        if (typeof d.tl === 'number' && !this.M.rounds) this.timeLeft = d.tl;
        const rd = d.rd as Record<string, Json> | null;
        if (rd && typeof rd === 'object' && this.M.rounds) {
            const ph = rd.ph === 'buy' || rd.ph === 'live' || rd.ph === 'planted' || rd.ph === 'end' ? rd.ph : 'live';
            this.rd = { n: num(rd.n, 1), phase: ph, t: num(rd.t, 0), ot: !!rd.ot };
            if (num(rd.win) >= 0) this.rd.win = num(rd.win);
            this.wasOt = !!rd.ot; this.setBarriers(ph === 'buy');
        }
        for (const r of Array.isArray(d.f) ? d.f : []) {
            if (!Array.isArray(r)) continue;
            const f = this.by(num(r[0])); if (!f) continue;
            f.akills = num(r[1], 0) | 0; f.adeaths = num(r[2], 0) | 0; f.aassists = num(r[3], 0) | 0;
            if (!f.seen) { f.seen = true; f.pos.set(num(r[8], 0), num(r[9], 0), num(r[10], 0)); f.yaw = num(r[11], 0); }
            const fl = num(r[4], 0);
            if (fl & 2) { f.gone = true; f.dead = true; continue; }
            if (fl & 1) { if (!f.dead) { f.hp = 0; this.die(f); } continue; }
            f.hp = num(r[5], 100); f.shield = num(r[6], 0);
        }
        const c = d.c as Record<string, Json> | null;
        if (c && typeof c === 'object') {
            if (!this.core) this.core = { state: 'none', carrier: null, pos: null, site: '', half: null, defusing: null, beepT: 0 };
            const C = this.core, st = String(c.s);
            C.state = (['none', 'carried', 'dropped', 'planted', 'defused', 'exploded'].includes(st) ? st : 'none') as Core['state'];
            C.carrier = num(c.i) >= 0 ? this.by(num(c.i)) : null; C.pos = vecIn(c.p); C.site = typeof c.site === 'string' ? c.site : C.site;
            C.defusing = num(c.df) >= 0 ? this.by(num(c.df)) : null; C.half = null;
        }
        if (d.ov === 1 && !this.over) this.endMatch(num(d.w, 0));
    }
}


/** the two teams' names and colours when you're not on either (watching) */
export const TEAM_NAME = ['Team 1', 'Team 2'];
export const TEAM_COL = ['#ff6b5a', '#5fb8ff'];

export { SLOTS };
