// One Wobble Beds match as rules and state, with no three.js scene and no DOM: the grid, the teams and their
// beds, everyone's character, the generators, arrows, fireballs, pearls and TNT, and the network messages.
// The scene (scene.ts) feeds it input and draws what it holds; the tests drive it directly.
//
// Who decides what, online:
//   - every game moves its own player (and the sim its bots) and applies hits sent to them;
//   - block changes go through the sim: a player puts the block in (or takes it out) at once on its own
//     screen and asks the sim ('bq'); the sim checks each change against its grid in the order they arrive,
//     applies the good ones and sends them to everyone in one ordered stream ('b'); the ones it turns down go
//     back to the asker ('bn'), who puts the cell back and gets the block refunded. So when two players put
//     a block in the same cell at once, the first to reach the sim wins and every screen shows that one;
//   - the sim runs the generators, breaks beds, the events, the bots, eliminations and the end;
//   - every game keeps the whole world (grid, beds, upgrades, bots' gear via 'bi'), so it can take over.

import * as THREE from 'three';
import type { Json } from '../../../shared/protocol';
import {
    B, BLOCKS, DIFF, EYE, FIREBALL_BREAKS, GRAV, H, HIT_REACH, HP, HURT_T, INTRO, MAXB, MINB, N, PH, PLACE_CD, PW, REACH, RES, RES_KEYS, RESPAWN, SNEAK_DY,
    SWING_CD, TEAMS, TNT_BREAKS, VOID_Y, WALK, Y0, blockFor, isBlockItem, itemOf, type Diff, type Res,
} from './constants';
import { CELLS, cellOf, encodeWorld, Grid, idx, inside } from './grid';
import { genMap, type Layout, type TeamLayout, type ThemeId } from './map';
import { FL, InterpBuffer, emptyState, type NetState } from './netcode';
import { boxFree, dirOf, phys, ray, rayEnt, type Mover, type RayHit, type Vec } from './physics';
import {
    EVENTS, GEN_CAP, HOT, INV_KEYS, UPG, afterDeath, upgPrice, breakTime, buy, buyUpg, eventIndex, genRate, has, isItem, meleeDmg, meleeHit,
    newInv, newRes, newUps, newlyOut, regenRate, takeDamage, winnerAtTime, winnerNow, armorRed, type GenKind, type Holder, type Inv, type Item, type Ups, type Wallet,
} from './rules';
import { newBrain, botStep, type Brain } from './bots';
import {
    BLAST_WINDOW, BQ_BURST, BQ_RATE, BQ_REACH, Buckets, clampNum, HIT_WINDOW, MAX_PROJ, MAX_TNT, PEER_ARROW, PEER_FROM, PEER_HIT, PEER_MELEE, PROJ_V, RESPAWN_GATE,
} from './guard';

export type V3 = THREE.Vector3;
const V = THREE.Vector3;

/** a piece of a HUD line: text, coloured (c) or bold (b); `i` puts an icon (a name from ./icons) before it, `k` draws it as a key */
export interface Seg { t: string; c?: string; b?: boolean; i?: string; k?: boolean }

export interface Ent extends Mover, Holder {
    i: number;
    /** connection id for people, 'botN' for bots */
    id: string;
    team: number; human: boolean; name: string;
    /** me */
    mine: boolean;
    /** this game runs it (me, or a bot while I'm the sim) */
    local: boolean;
    pos: V3; vel: V3;
    yaw: number; pitch: number; sneak: boolean; sprint: boolean;
    hp: number; abs: number;
    out: boolean; gone: boolean;
    respawnT: number; hurtT: number; regenT: number; spawnT: number;
    lastHit: number; lastHitT: number;
    swingT: number; swingN: number; swingCD: number; useCD: number; placeCD: number;
    mineC: number; mineT: number; mineNeed: number;
    kills: number; finals: number; beds: number; deaths: number;
    flashT: number;
    bot: Brain | null;
    /** other people's states */
    buf: InterpBuffer;
    remSw: number;
}

export interface Team extends TeamLayout { n: string; col: string; dark: string; bedAlive: boolean; elim: boolean; up: Ups }
export interface Gen { id: number; kind: GenKind; team: number; x: number; y: number; z: number; kinds: Res[]; r: Wallet; t: Wallet; reqT: number }
export interface Proj { id: number; kind: 'arrow' | 'fire' | 'pearl'; by: number; team: number; p: V3; v: V3; t: number; charge: number; local: boolean; stuck: number; dead: boolean }
export interface Tnt { id: number; x: number; y: number; z: number; t: number; by: number; local: boolean }
export interface Row { i: number; name: string; t: number; k: number; f: number; b: number; d: number }

/** what one step of control asks for */
export interface Ctl { wx: number; wz: number; jump: boolean; sneak: boolean; sprint: boolean }
/** my keys and mouse for one step */
export interface MyInput {
    /** right, forward (the stick or WASD) */
    mx: number; my: number;
    jump: boolean; sneak: boolean;
    /** Ctrl held, W double-tapped, or the stick pushed all the way */
    sprintKey: boolean;
    lmb: boolean; lclick: boolean; rmb: boolean; rclick: boolean;
    /** a menu is open: nothing happens */
    busy: boolean;
    yaw: number; pitch: number;
}
export const noInput = (): MyInput => ({ mx: 0, my: 0, jump: false, sneak: false, sprintKey: false, lmb: false, lclick: false, rmb: false, rclick: false, busy: false, yaw: 0, pitch: 0 });

export interface Look { o: Vec; d: Vec; ent: Ent | null; block: RayHit | null; place: [number, number, number] | null; std: [number, number, number] | null }

export interface Hooks {
    /** reliable to everyone (or one); null alone and when watching */
    send: ((d: Record<string, Json>, to?: string) => void) | null;
    isSim(): boolean;
    simId(): string;
    tone(f: number, dur: number, type?: OscillatorType, vol?: number, f2?: number | null, delay?: number): void;
    noise(dur: number, vol?: number, freq?: number, q?: number, delay?: number): void;
    sfx(name: 'die' | 'spawn' | 'pop' | 'click' | 'win' | 'door'): void;
    /** block bits flying off a broken block */
    bits(i: number, j: number, k: number, id: number): void;
    burst(x: number, y: number, z: number, n: number, col: string | string[], spd?: number, life?: number, size?: number, grav?: number): void;
    part(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, col: string, grav?: number, glow?: number): void;
    boom(x: number, y: number, z: number, r: number): void;
    feed(s: Seg[]): void;
    msg(big: string, small: string, t: number, col: string): void;
    toast(text: string): void;
    shake(k: number): void;
    hurt(): void;
    /** my player died (close the shop) */
    myDeath(final: boolean): void;
    ended(w: number, rows: Row[]): void;
    now(): number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const num = (v: Json | undefined, d = 0): number => typeof v === 'number' && isFinite(v) ? v : d;
const arr = (v: Json | undefined): Json[] => Array.isArray(v) ? v : [];

/** admin cheats for my own player (cheats.ts flips them; the match keeps them, so they last through a rematch) */
export interface CheatFlags {
    /** no damage, and the void puts you back on your island */
    god: boolean;
    /** Space goes up, Shift goes down, no gravity and no fall damage */
    fly: boolean;
    /** twice as fast */
    fast: boolean;
    /** anything you can break breaks at once */
    quick: boolean;
}
export const noCheats = (): CheatFlags => ({ god: false, fly: false, fast: false, quick: false });

export interface GameOpts {
    theme: ThemeId; nTeams: number; diff: Diff;
    roster: { id: string; name: string; bot: boolean; team: number }[];
    me: string; watching: boolean;
}

export class BedsGame {
    readonly grid = new Grid();
    readonly layout: Layout;
    readonly teams: Team[];
    readonly ents: Ent[];
    readonly gens: Gen[] = [];
    projs: Proj[] = [];
    tnts: Tnt[] = [];
    readonly me: Ent | null;
    readonly theme: ThemeId;
    readonly diff: Diff;
    readonly online: boolean;
    /** seconds since the match was made (the countdown is the first INTRO of it) */
    clock = 0;
    /** alone: the game counts its own clock (online it comes from the server) */
    selfClock = true;
    state: 'intro' | 'play' = 'intro';
    over = false;
    winner = -1;
    evI = 0;
    look: Look | null = null;
    sprinting = false;
    /** where sounds are heard from (the camera) */
    listener: Vec = { x: 64, y: 40, z: 64 };
    /** admin cheats for my own player */
    cheat: CheatFlags = noCheats();
    private pid = 0;
    // the block stream
    private outOps: [number, number, number][] = [];
    seq = 0;
    readonly pending = new Map<number, { base: number; id: number; t: number; by: number }>();
    private reqs = new Map<number, [number, number][]>();
    private genKey = ''; private genSendT = 0; private biT = 0;
    // ---------- what this game keeps to check other games' messages (limits in guard.ts) ----------
    /** the most each character can be carrying: what they picked up or took from kills, less known spending (everyone sees the same) */
    private carry: Wallet[] = [];
    /** when (h.now()) each character last died */
    private deadAt: number[] = [];
    /** who hurt whom, when (h.now()), as far as this game can tell: `${attacker}>${target}` */
    private hitEv = new Map<string, number>();
    /** each remote character's swing counter, as their newest state said */
    private swSeen: number[] = [];
    /** recent explosions: the sim lets the blocks they break through, wherever the exploder stands */
    private blasts: { by: number; x: number; y: number; z: number; tnt: boolean; t: number }[] = [];
    /** fireballs that just ended on this screen (theirs can still be flying, and blow up a moment later) */
    private fireGone: { by: number; x: number; y: number; z: number; t: number }[] = [];
    /** the sim: block changes each person can ask for */
    private bqTok = new Buckets(BQ_BURST, BQ_RATE);

    constructor(o: GameOpts, readonly h: Hooks) {
        this.theme = o.theme; this.diff = o.diff;
        this.online = !!h.send || o.watching;
        this.layout = genMap(this.grid, o.theme, o.nTeams);
        this.grid.dirtyAll();
        this.teams = this.layout.teams.map((T) => ({ ...T, n: TEAMS[T.t]!.n, col: TEAMS[T.t]!.col, dark: TEAMS[T.t]!.dark, bedAlive: true, elim: false, up: newUps() }));
        for (const T of this.teams) this.gens.push(this.makeGen('team', T.t, T.gen.x, T.gen.y, T.gen.z, ['iron', 'gold']));
        for (const G of this.layout.gens) this.gens.push(this.makeGen(G.kind, -1, G.x, G.y, G.z, [G.kind]));
        const sim = !o.watching && h.isSim();
        this.ents = o.roster.filter((r) => r.team < o.nTeams).map((r, i) => {
            const mine = !o.watching && !r.bot && r.id === o.me;
            const e = this.makeEnt(i, r, mine, mine || (r.bot && sim));
            if (r.bot) e.bot = newBrain();
            return e;
        });
        this.me = this.ents.find((e) => e.mine) ?? null;
        this.carry = this.ents.map(() => newRes());
        // bot roles: in a team of two or more the first bot defends
        for (const T of this.teams) {
            const bots = this.ents.filter((e) => e.team === T.t && e.bot), size = this.ents.filter((e) => e.team === T.t).length;
            bots.forEach((e, n) => {
                const b = e.bot!; b.role = size >= 2 && n === 0 ? 'defender' : size >= 2 ? 'rusher' : 'solo';
                b.rushAt = b.role === 'defender' ? 0 : DIFF[this.diff].rush + Math.random() * 20 + (b.role === 'solo' ? 12 : 0);
            });
        }
        for (const e of this.ents) { this.respawn(e, true); e.spawnT = 0; }
    }

    private makeGen(kind: GenKind, team: number, x: number, y: number, z: number, kinds: Res[]): Gen {
        return { id: this.gens.length, kind, team, x, y, z, kinds, r: newRes(), t: newRes(), reqT: 0 };
    }

    private makeEnt(i: number, r: { id: string; name: string; bot: boolean; team: number }, mine: boolean, local: boolean): Ent {
        return {
            i, id: r.id, team: r.team, human: !r.bot, name: String(r.name || 'Player').slice(0, 24), mine, local,
            pos: new V(), vel: new V(), yaw: 0, pitch: 0, grounded: true, sneak: false, sprint: false, kbT: 0, fallTop: 0, slowT: 0, drawT: 0, eatT: 0,
            hp: HP, abs: 0, alive: false, out: false, gone: false, respawnT: 0, hurtT: 0, regenT: 0, spawnT: 0,
            lastHit: -1, lastHitT: -99, inv: newInv(), armor: 0, res: newRes(), held: 'sword',
            swingT: 0, swingN: 0, swingCD: 0, useCD: 0, placeCD: 0, mineC: -1, mineT: 0, mineNeed: 1,
            kills: 0, finals: 0, beds: 0, deaths: 0, flashT: 0, bot: null, buf: new InterpBuffer(), remSw: 0,
        };
    }

    // ---------- small helpers ----------
    get time(): number { return this.clock - INTRO; }
    /** do I decide shared things (alone, or the sim) */
    get authority(): boolean { return !this.online || (!!this.h.send && this.h.isSim()); }
    get watching(): boolean { return this.online && !this.h.send; }
    enemy = (a: Ent, b: Ent): boolean => a !== b && a.team !== b.team;
    ups = (e: Ent): Ups => this.teams[e.team]!.up;
    private near(x: number, y: number, z: number, r = 24): boolean { const L = this.listener; return Math.hypot(L.x - x, L.y - y, L.z - z) < r; }
    eye(e: Ent, out: Vec = { x: 0, y: 0, z: 0 }): Vec { out.x = e.pos.x; out.y = e.pos.y + EYE - (e.sneak ? SNEAK_DY : 0); out.z = e.pos.z; return out; }
    teamName = (t: number): Seg => ({ t: TEAMS[t]!.n, c: TEAMS[t]!.col, b: true });
    private who = (e: Ent): Seg => ({ t: e.name, c: TEAMS[e.team]!.col, b: true });

    // ---------- checking other games (see guard.ts) ----------
    /** where a character is as we draw it, and (someone else's) where their newest state says */
    private placesOf(e: Ent): Vec[] { const n = e.local ? null : e.buf.newest; return n ? [e.pos, { x: n.x, y: n.y, z: n.z }] : [e.pos]; }
    private nearAny(e: Ent, p: Vec, r: number): boolean { return this.placesOf(e).some((q) => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) <= r); }
    /** a hurt b (or as good as: swung right by them, blew up next to them) */
    private noteHit(a: number, b: number): void { if (a >= 0 && a !== b) this.hitEv.set(a + '>' + b, this.h.now()); }
    private hitLately(a: number, b: number): boolean { const w = this.hitEv.get(a + '>' + b); return w !== undefined && this.h.now() - w <= HIT_WINDOW; }
    /** a character dead on this screen may be back: they died a respawn ago */
    private canComeBack(e: Ent): boolean { return this.h.now() - (this.deadAt[e.i] ?? -Infinity) >= RESPAWN_GATE; }

    /** is a cell kept clear (generators and spawns)? */
    protectedCell(i: number, j: number, k: number): boolean {
        for (const G of this.gens) if (Math.abs(i + 0.5 - G.x) < 1.6 && Math.abs(k + 0.5 - G.z) < 1.6 && j >= Y0 && j <= Y0 + 3) return true;
        for (const T of this.teams) if (Math.abs(i + 0.5 - T.spawn.x) < 1 && Math.abs(k + 0.5 - T.spawn.z) < 1 && j >= Y0 && j <= Y0 + 2) return true;
        return false;
    }

    /** is a cell free to put a block in? */
    canPlace(i: number, j: number, k: number): boolean {
        const g = this.grid;
        if (!inside(i, j, k) || j < MINB || j >= MAXB || g.get(i, j, k) || this.protectedCell(i, j, k) || !g.hasNeighbor(i, j, k)) return false;
        for (const t of this.ents) if (t.alive && !t.gone && t.pos.x + PW > i + 0.001 && t.pos.x - PW < i + 0.999 && t.pos.z + PW > k + 0.001 && t.pos.z - PW < k + 0.999 && t.pos.y + PH > j + 0.001 && t.pos.y < j + 0.999) return false;
        for (const T of this.tnts) if (Math.floor(T.x) === i && Math.floor(T.y) === j && Math.floor(T.z) === k) return false;
        return true;
    }

    /** what e is looking at: a person in reach, a block (to mine) and where a block would go */
    lookOf(e: Ent): Look {
        const o = this.eye(e), d = dirOf(e.yaw, e.pitch);
        const r = ray(this.grid, o, d, REACH), en = rayEnt(e, this.ents, o, d, Math.min(HIT_REACH, r.hit ? r.t : HIT_REACH));
        const L: Look = { o, d, ent: en ? en.ent : null, block: r.hit ? r : null, place: null, std: null };
        const jj = Math.ceil(e.pos.y - 0.6) - 1;
        // looking down at the floor you stand on (but not straight down, that's for building up): bridge.
        // The block goes at floor level just past the edge in front of you, never onto the floor itself.
        const bridging = e.pitch < -0.5 && e.pitch > -1.3 && (!r.hit || (r.n[1] === 1 && r.j === jj) || r.t > 2.2);
        if (bridging) {
            const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
            for (const reach of [0, 0.4, 0.8, 1.2, 1.6]) {
                const i = Math.floor(e.pos.x + fx * reach), k = Math.floor(e.pos.z + fz * reach);
                if (this.canPlace(i, jj, k)) { L.place = [i, jj, k]; break; }
            }
            if (!L.place && r.hit && !(r.n[1] === 1 && r.j === jj) && this.canPlace(r.pi, r.pj, r.pk)) L.place = [r.pi, r.pj, r.pk];
        } else if (r.hit && this.canPlace(r.pi, r.pj, r.pk)) L.place = [r.pi, r.pj, r.pk];
        L.std = r.hit && this.canPlace(r.pi, r.pj, r.pk) ? [r.pi, r.pj, r.pk] : null;   // TNT just goes where you point
        return L;
    }

    // =====================================================================
    //  BLOCKS: changed here, confirmed by the sim
    // =====================================================================
    /** e changes cell c to id: straight away when I decide, otherwise shown at once and asked of the sim */
    private change(e: Ent, c: number, id: number): void {
        if (this.authority) { this.commit(c, id, e.i); return; }
        if (this.watching) return;
        const p = this.pending.get(c);
        this.pending.set(c, { base: p ? p.base : this.grid.v[c]!, id, t: this.h.now(), by: e.i });
        this.grid.setCell(c, id);
        const l = this.reqs.get(e.i) ?? []; l.push([c, id]); this.reqs.set(e.i, l);
    }

    /** the sim (or alone): the change is final; everyone gets it in order */
    private commit(c: number, id: number, by: number): void {
        this.grid.setCell(c, id);
        if (this.h.send) this.outOps.push([c, id, by]);
    }

    /** the sim checks a change someone asked for against its own grid */
    validOp(e: Ent, c: number, id: number): boolean {
        if (!(c >= 0 && c < CELLS)) return false;
        const [i, j, k] = cellOf(c), cur = this.grid.v[c]!;
        if (id) {
            const d = BLOCKS[id];
            if (cur || !d || itemOf(id) === null) return false;
            if (d.kind === 'wool' && d.team !== e.team) return false;
            return j >= MINB && j < MAXB && !this.protectedCell(i, j, k) && this.grid.hasNeighbor(i, j, k);
        }
        const d = BLOCKS[cur];
        return !!cur && !!d && d.kind !== 'map' && d.kind !== 'bed';
    }

    place(e: Ent, i: number, j: number, k: number, key: Item): boolean {
        if (!isBlockItem(key) || e.inv[key] <= 0 || !this.canPlace(i, j, k)) return false;
        e.inv[key]--;
        this.change(e, idx(i, j, k), blockFor(key, e.team));
        e.swingT = 0.2; e.swingN++;
        if (e.mine || this.near(i, j, k)) this.h.tone(e.mine ? 300 : 260, 0.05, 'square', e.mine ? 0.035 : 0.02, 200);
        return true;
    }

    breakBlock(e: Ent, i: number, j: number, k: number): void {
        const id = this.grid.get(i, j, k); if (!id) return;
        const Bd = BLOCKS[id]!;
        if (Bd.kind === 'bed') {
            if (this.authority) this.bedBroken(Bd.team!, e.i);
            else if (!this.watching) { const c = idx(i, j, k), l = this.reqs.get(e.i) ?? []; l.push([c, 0]); this.reqs.set(e.i, l); }
            return;
        }
        this.change(e, idx(i, j, k), 0);
        this.h.bits(i, j, k, id);
        if (this.near(i, j, k)) this.h.noise(0.09, 0.08, 700 + Math.random() * 300, 1.4);
    }

    /** seconds to break a block with what e is holding (Infinity = can't) */
    breakTimeOf(e: Ent, id: number): number { return breakTime(e, id, this.ups(e)); }

    /** mining step: keep hitting the same block until it gives */
    mineStep(e: Ent, dt: number, r: { i: number; j: number; k: number; c: number; id: number } | null): void {
        if (!r) { e.mineC = -1; e.mineT = 0; return; }
        let tm = this.breakTimeOf(e, r.id);
        if (!isFinite(tm)) { e.mineC = -1; e.mineT = 0; return; }
        if (e.mine && this.cheat.quick) tm = 0.05;
        if (e.mineC !== r.c) { e.mineC = r.c; e.mineT = 0; }
        e.mineT += dt; e.mineNeed = tm;
        if (e.swingT <= 0) { e.swingT = 0.25; e.swingN++; if (e.mine || this.near(r.i, r.j, r.k)) this.h.noise(0.04, 0.03, 500 + Math.random() * 300, 2); }
        if (e.mineT >= tm) { this.breakBlock(e, r.i, r.j, r.k); e.mineC = -1; e.mineT = 0; }
    }

    // =====================================================================
    //  FIGHTING
    // =====================================================================
    attack(e: Ent, t: Ent | null): boolean {
        if (e.swingCD > 0 || !t || !t.alive || !this.enemy(e, t)) { if (e.swingCD <= 0) { e.swingT = 0.25; e.swingN++; e.swingCD = SWING_CD; } return false; }
        e.swingT = 0.25; e.swingN++; e.swingCD = SWING_CD;
        const m = meleeHit({ held: e.held, sprint: e.sprint, grounded: e.grounded, vy: e.vel.y }, meleeDmg(e, this.ups(e)), t.pos.x - e.pos.x, t.pos.z - e.pos.z);
        this.hit(t, m.dmg, e.i, 'melee', m.kx, m.ky, m.kz, m.crit);
        return true;
    }

    /** damage someone: whoever controls them applies it */
    hit(t: Ent, dmg: number, by: number, kind: string, kx: number, ky: number, kz: number, crit = false): void {
        if (crit) this.h.burst(t.pos.x, t.pos.y + 1.4, t.pos.z, 8, '#bfe9ff', 3, 0.4, 0.08, 4);
        this.noteHit(by, t.i);
        if (t.local) this.hurt(t, dmg, by, kind, kx, ky, kz);
        else this.h.send?.({ k: 'h', t: t.i, d: r2(dmg), by, kd: kind, kx: r2(kx), ky: r2(ky), kz: r2(kz) });
        if (t.alive) { t.flashT = 0.25; this.h.burst(t.pos.x, t.pos.y + 1.2, t.pos.z, 5, '#ff4d4d', 2.5, 0.35, 0.09, 6); }
        if (by >= 0 && by === this.me?.i) this.h.tone(crit ? 520 : 380, 0.06, 'square', 0.05, crit ? 260 : 180);
    }

    hurt(t: Ent, dmg: number, by: number, kind: string, kx: number, ky: number, kz: number): void {
        if (!t.alive || !t.local) return;
        if (t.spawnT > 0 && kind !== 'void') return;
        if (t.mine && this.cheat.god) return;
        if (kind === 'melee' && t.hurtT > 0) return;
        takeDamage(t, dmg, kind, this.ups(t));
        t.hurtT = HURT_T; t.regenT = 0; t.flashT = 0.25;
        if (kx || ky || kz) { t.vel.x = t.vel.x * 0.2 + kx; t.vel.z = t.vel.z * 0.2 + kz; t.vel.y = Math.max(t.vel.y, ky); t.kbT = 0.42; t.grounded = false; }
        if (by >= 0 && by !== t.i) { t.lastHit = by; t.lastHitT = this.time; this.noteHit(by, t.i); }
        if (t.mine) { this.h.noise(0.1, 0.12, 380, 1); this.h.hurt(); if (kind !== 'fall') this.h.shake(0.25); }
        if (t.bot) t.bot.hurtBy = by;
        if (t.hp <= 0.01) this.kill(t, kind);
    }

    /** e died: tell everyone (only whoever controls e calls this) */
    kill(e: Ent, cause: string): void {
        if (!e.alive || !e.local) return;
        let by = -1;
        if (e.lastHit >= 0 && this.time - e.lastHitT < 12) by = e.lastHit;
        if (cause === 'void' && by >= 0) cause = 'knock';
        const final = !this.teams[e.team]!.bedAlive;
        const d: Record<string, Json> = { k: 'x', i: e.i, by, c: cause, f: final ? 1 : 0, res: [e.res.iron, e.res.gold, e.res.dia, e.res.em], x: Math.round(e.pos.x * 10) / 10, y: Math.round(Math.max(e.pos.y, 0) * 10) / 10, z: Math.round(e.pos.z * 10) / 10 };
        this.h.send?.(d);
        this.onDeath(d);
    }

    deathPos: Vec | null = null;
    spec: Vec | null = null;

    /** e died (`peer`: another game says so about a character it runs, so its claims are checked) */
    private onDeath(d: Record<string, Json>, peer = false): void {
        const e = this.ents[num(d.i, -1)]; if (!e || !e.alive) return;
        const by = num(d.by, -1), final = !!d.f, x = num(d.x), y = num(d.y), z = num(d.z);
        let cause = String(d.c ?? '');
        e.alive = false; e.deaths++; e.mineC = -1; e.drawT = 0; e.eatT = 0;
        this.deadAt[e.i] = this.h.now();
        if (y > VOID_Y) this.h.burst(x, y + 1, z, 26, ['#ffffff', '#dddddd', TEAMS[e.team]!.col], 4, 0.8, 0.14, 6);
        // who they say did it: an enemy, and (when someone else says so) only one we know hurt them lately
        const named = by >= 0 && by !== e.i ? this.ents[by] ?? null : null;
        const claimed = named && (!peer || named.team !== e.team) ? named : null;
        const k = claimed && (!peer || this.hitLately(claimed.i, e.i)) ? claimed : null;
        if (peer && !k && cause === 'knock') cause = 'void';
        if (k && k !== e) { if (final) k.finals++; else k.kills++; }
        // the killer takes everything you were carrying (someone else's word is held to what everyone saw them pick up)
        const res = RES_KEYS.map((_, q) => Math.max(0, Math.floor(num(arr(d.res)[q]))));
        if (!e.local) RES_KEYS.forEach((r, q) => { res[q] = Math.min(res[q]!, this.carry[e.i]?.[r] ?? 0); });
        const to = claimed ? this.carry[claimed.i] : undefined;
        if (to) RES_KEYS.forEach((r, q) => { to[r] += res[q]!; });
        this.carry[e.i] = newRes();
        if (k && k.local && k !== e) {
            RES_KEYS.forEach((r, q) => { k.res[r] += res[q] ?? 0; });
            if (k.mine && res.some((n) => n > 0)) this.h.feed([{ t: '+ ' + res.map((n, q) => n ? n + ' ' + ['iron', 'gold', 'diamonds', 'emeralds'][q] : '').filter(Boolean).join(', ') }]);
        }
        const K: Seg[] = k ? [this.who(k)] : [];
        const how: Record<string, Seg[]> = {
            melee: [{ t: ' was slain by ' }, ...K], knock: [{ t: ' was knocked into the void by ' }, ...K], void: [{ t: ' fell into the void' }],
            fall: k ? [{ t: ' was knocked off a ledge by ' }, ...K] : [{ t: ' hit the ground too hard' }], arrow: [{ t: ' was shot by ' }, ...K],
            boom: k ? [{ t: ' was blown up by ' }, ...K] : [{ t: ' blew up' }], reset: [{ t: ' gave up' }],
        };
        this.h.feed([this.who(e), ...(Object.hasOwn(how, cause) ? how[cause]! : (k ? [{ t: ' was killed by ' }, ...K] : [{ t: ' died' }])), ...(final ? [{ t: ' FINAL KILL!', c: '#ffcf33', b: true }] : [])]);
        if (k && k.mine && k !== e) { this.h.tone(final ? 990 : 760, 0.14, 'triangle', 0.08, final ? 1480 : 1140); if (final) this.h.msg('FINAL KILL!', e.name, 1.6, '#ffd23f'); }
        if (final) { e.out = true; e.respawnT = 0; } else e.respawnT = RESPAWN;
        if (e.mine) {
            this.h.sfx('die');
            if (final) this.spec = { x, y: Math.max(y, Y0) + 8, z };
            this.deathPos = { x, y: Math.max(y, Y0), z };
            if (final) this.h.msg('ELIMINATED', 'Your bed is gone, so you\'re out. You can watch the rest.', 4, '#ff6b6b');
            this.h.myDeath(final);
        }
        if (e.local) {
            e.inv = afterDeath(e.inv); e.res = newRes(); e.held = 'sword'; e.abs = 0;
        }
        if (this.authority) this.checkTeams();
    }

    respawn(e: Ent, quiet = false): void {
        const T = this.teams[e.team]!, s = T.spawn;
        e.pos.set(s.x, s.y, s.z); e.vel.set(0, 0, 0); e.yaw = s.yaw; e.pitch = 0; e.grounded = true; e.fallTop = s.y;
        e.hp = HP; e.abs = 0; e.alive = true; e.spawnT = 1.5; e.hurtT = 0; e.lastHit = -1; e.kbT = 0; e.slowT = 0; e.respawnT = 0;
        e.buf.clear();
        if (e.mine && !quiet) this.h.sfx('spawn');
        if (e.bot) Object.assign(e.bot, { path: [], pi: 0, mode: 'idle', think: 0, wander: 0, foe: null, stuckT: 0, chaseT: 0 });
        if (e.local && !quiet) this.h.send?.({ k: 'r', i: e.i });
    }

    // ---------- beds ----------
    bedBroken(t: number, by: number): void {
        const T = this.teams[t]; if (!T || !T.bedAlive) return;
        T.bedAlive = false;
        for (const c of T.bed) { const id = this.grid.v[c]!; if (BLOCKS[id]?.kind === 'bed') this.grid.setCell(c, 0); }
        this.h.burst(T.bedPos.x, T.bedPos.y + 0.4, T.bedPos.z, 40, [T.col, '#ffffff', T.dark], 5, 0.9, 0.14, 8);
        const e = by >= 0 ? this.ents[by] ?? null : null;
        if (e) e.beds++;
        if (this.authority) this.h.send?.({ k: 'bed', t, by });
        this.h.feed([{ t: '', i: 'bed' }, { t: T.n + '\'s bed', c: T.col, b: true }, { t: ' was destroyed' }, ...(e ? [{ t: ' by ' }, this.who(e)] : [])]);
        if (this.me && this.me.team === t) { this.h.msg('YOUR BED IS GONE!', 'You won\'t come back if you die now', 3.2, '#ff6b6b'); [880, 660, 880, 660].forEach((f, q) => this.h.tone(f, 0.18, 'square', 0.06, null, q * 0.2)); }
        else if (e && e.mine) { this.h.msg('BED DESTROYED!', `You broke ${T.n}'s bed`, 2.4, T.col); this.h.tone(523, 0.2, 'triangle', 0.09, 1046); }
        else this.h.tone(300, 0.25, 'sawtooth', 0.04, 150);
        if (this.authority) this.checkTeams();
    }

    // =====================================================================
    //  ITEMS YOU USE
    // =====================================================================
    use(e: Ent, L: Look | null): void {
        const h = e.held;
        if (isBlockItem(h)) {
            if (e.placeCD <= 0 && L?.place && this.place(e, L.place[0], L.place[1], L.place[2], h)) e.placeCD = e.bot ? DIFF[this.diff].place : PLACE_CD;
            return;
        }
        if (e.useCD > 0) return;
        if (h === 'fireball' && e.inv.fireball > 0) {
            e.inv.fireball--; e.useCD = 0.5; e.swingT = 0.3; e.swingN++;
            const o = this.eye(e), d = dirOf(e.yaw, e.pitch);
            this.shoot(e, 'fire', new V(o.x + d.x * 0.6, o.y + d.y * 0.6, o.z + d.z * 0.6), new V(d.x * 17, d.y * 17, d.z * 17));
            this.h.noise(0.25, 0.08, 400, 0.8);
        } else if (h === 'pearl' && e.inv.pearl > 0) {
            e.inv.pearl--; e.useCD = 1; e.swingT = 0.3; e.swingN++;
            const o = this.eye(e), d = dirOf(e.yaw, e.pitch);
            this.shoot(e, 'pearl', new V(o.x + d.x * 0.5, o.y + d.y * 0.5, o.z + d.z * 0.5), new V(d.x * 26, d.y * 26, d.z * 26));
            this.h.tone(500, 0.12, 'sine', 0.05, 900);
        } else if (h === 'tnt' && e.inv.tnt > 0 && L && (L.std || L.place)) {
            const c = (L.std || L.place)!; e.inv.tnt--; e.useCD = 0.35; e.swingT = 0.2; e.swingN++;
            this.addTnt(e, c[0] + 0.5, c[1], c[2] + 0.5, 0);
        } else if (h === 'apple' && e.inv.apple > 0 && e.eatT <= 0) { e.eatT = 0.9; e.useCD = 1.2; }
    }

    private eatDone(e: Ent): void {
        if (e.inv.apple <= 0 || !e.alive) return;
        e.inv.apple--; e.hp = Math.min(HP, e.hp + 8); e.abs = 4;
        if (e.mine) this.h.tone(660, 0.15, 'triangle', 0.07, 990);
        this.h.burst(e.pos.x, e.pos.y + 1.5, e.pos.z, 10, '#ffd23f', 2, 0.6, 0.08, -2);
    }

    shootArrow(e: Ent, charge: number): void {
        if (e.inv.arrows <= 0) return;
        e.inv.arrows--;
        const o = this.eye(e), d = dirOf(e.yaw, e.pitch), s = 18 + 34 * charge;
        this.shoot(e, 'arrow', new V(o.x + d.x * 0.5, o.y + d.y * 0.5, o.z + d.z * 0.5), new V(d.x * s, d.y * s, d.z * s), charge);
        this.h.noise(0.12, 0.08, 2200, 1.5);
    }

    /** projectiles: everyone draws them, whoever threw it decides what it hits */
    shoot(e: Ent, kind: Proj['kind'], p: V3, v: V3, charge = 1, id = 0): Proj {
        const P: Proj = { id: id || (e.i * 100000 + (++this.pid)), kind, by: e.i, team: e.team, p: p.clone(), v: v.clone(), t: 0, charge, local: e.local, stuck: -1, dead: false };
        this.projs.push(P);
        if (e.local && !id) this.h.send?.({ k: 'p', id: P.id, kd: kind, i: e.i, p: [r2(p.x), r2(p.y), r2(p.z)], v: [r2(v.x), r2(v.y), r2(v.z)], c: r2(charge) });
        return P;
    }

    private projStep(dt: number): void {
        for (let n = this.projs.length - 1; n >= 0; n--) {
            const P = this.projs[n]!;
            P.t += dt;
            if (P.stuck >= 0) { P.v.set(0, 0, 0); P.stuck -= dt; if (P.stuck <= 0) { P.dead = true; this.projs.splice(n, 1); } continue; }
            const g = P.kind === 'arrow' ? 18 : P.kind === 'pearl' ? 22 : 0;
            P.v.y -= g * dt;
            // (the sub-steps are capped too: no speed anyone sends makes a frame take forever)
            const steps = Math.min(16, Math.max(1, Math.ceil(P.v.length() * dt / 0.25))), h = dt / steps;
            let done = false;
            for (let s = 0; s < steps && !done; s++) {
                const np = P.p.clone().addScaledVector(P.v, h);
                // people
                if (P.local) {
                    for (const t of this.ents) {
                        if (!t.alive || t.gone || (t.i === P.by && P.t < 0.3) || (t.team === P.team && t.i !== P.by)) continue;
                        if (np.x > t.pos.x - PW - 0.15 && np.x < t.pos.x + PW + 0.15 && np.z > t.pos.z - PW - 0.15 && np.z < t.pos.z + PW + 0.15 && np.y > t.pos.y - 0.1 && np.y < t.pos.y + PH + 0.1) {
                            this.projHit(P, np, t, null); done = true; break;
                        }
                    }
                }
                if (done) break;
                const ci = Math.floor(np.x), cj = Math.floor(np.y), ck = Math.floor(np.z), id = this.grid.get(ci, cj, ck);
                if (id && np.y < cj + (BLOCKS[id]?.h ?? 1)) {
                    if (P.local) this.projHit(P, P.p.clone(), null, [ci, cj, ck]);
                    else if (P.kind === 'arrow') P.stuck = 4; else P.dead = true;
                    done = true; break;
                }
                P.p.copy(np);
            }
            if (P.dead) { this.dropProj(n, P); continue; }
            if (P.stuck >= 0) continue;
            if (done && P.kind !== 'arrow') { P.dead = true; this.dropProj(n, P); continue; }
            if (P.p.y < -20 || P.t > (P.kind === 'fire' ? 4 : 8)) {
                if (P.kind === 'fire' && P.local && P.p.y > 0) this.explode(P.p.x, P.p.y, P.p.z, 'fire', P.by, 0);
                P.dead = true; this.dropProj(n, P); continue;
            }
            if (P.kind === 'fire' && Math.random() < 0.6) this.h.part(P.p.x, P.p.y, P.p.z, 0, 0.5, 0, 0.5, 0.18, Math.random() < 0.5 ? '#ff9a3c' : '#777777', -1);
            if (P.kind === 'pearl' && Math.random() < 0.4) this.h.part(P.p.x, P.p.y, P.p.z, 0, 0, 0, 0.35, 0.07, '#7ff5dc', 0, 1);
        }
    }

    /** a projectile is done; someone else's fireball is remembered a moment (theirs runs ahead of ours and may blow up yet) */
    private dropProj(n: number, P: Proj): void {
        this.projs.splice(n, 1);
        if (P.kind === 'fire' && !P.local) {
            const now = this.h.now();
            this.fireGone = this.fireGone.filter((f) => now - f.t < 2000);
            this.fireGone.push({ by: P.by, x: P.p.x, y: P.p.y, z: P.p.z, t: now });
        }
    }

    private projHit(P: Proj, at: V3, t: Ent | null, cell: [number, number, number] | null): void {
        const by = this.ents[P.by];
        if (P.kind === 'arrow') {
            if (t) { const sp = Math.hypot(P.v.x, P.v.z) || 1; this.hit(t, Math.round(2 + 5 * P.charge), P.by, 'arrow', P.v.x / sp * 3, 3.5, P.v.z / sp * 3); if (by?.mine) this.h.tone(1200, 0.05, 'sine', 0.06); }
            if (t) P.dead = true; else { P.stuck = 4; P.p.copy(at); }
            this.h.send?.({ k: 'pd', id: P.id, s: t ? 0 : 1, p: [r2(at.x), r2(at.y), r2(at.z)] });
            return;
        }
        if (P.kind === 'fire') { this.explode(at.x, at.y, at.z, 'fire', P.by, 0); P.dead = true; this.h.send?.({ k: 'pd', id: P.id }); return; }
        // the pearl: you land where it hit
        if (by && by.alive && by.local) {
            let x = at.x, y = at.y, z = at.z;
            const free = (x: number, y: number, z: number) => boxFree(this.grid, x - PW, y, z - PW, x + PW, y + PH, z + PW);
            if (cell) { y = Math.max(y, cell[1] + 1); if (!free(x, y, z)) { x = cell[0] + 0.5; z = cell[2] + 0.5; y = cell[1] + 1; } }
            if (free(x, y, z)) { by.pos.set(x, y, z); by.vel.set(0, 0, 0); by.fallTop = y; this.hurt(by, 2, -1, 'fall', 0, 0, 0); }
            this.h.burst(x, y + 1, z, 16, '#7ff5dc', 3, 0.5, 0.08, 0);
            if (by.mine) this.h.tone(900, 0.15, 'sine', 0.06, 400);
        }
        P.dead = true; this.h.send?.({ k: 'pd', id: P.id });
    }

    /** TNT: lit as soon as it's down */
    addTnt(e: Ent, x: number, y: number, z: number, id: number): Tnt {
        const T: Tnt = { id: id || (e.i * 100000 + (++this.pid)), x, y, z, t: 3, by: e.i, local: e.local };
        this.tnts.push(T);
        if (e.local && !id) this.h.send?.({ k: 't', id: T.id, i: e.i, p: [r2(x), r2(y), r2(z)] });
        this.h.noise(0.6, 0.05, 2500, 3);
        return T;
    }

    private tntStep(dt: number): void {
        for (let n = this.tnts.length - 1; n >= 0; n--) {
            const T = this.tnts[n]!; T.t -= dt;
            if (Math.random() < 0.3) this.h.part(T.x, T.y + 1.05, T.z, (Math.random() - 0.5) * 0.4, 1.2, (Math.random() - 0.5) * 0.4, 0.4, 0.06, '#dddddd', -1);
            if (T.t <= 0 && (T.local || T.t < -3)) { if (T.local) this.explode(T.x, T.y + 0.5, T.z, 'tnt', T.by, T.id); this.tnts.splice(n, 1); }
        }
    }

    /** the cells an explosion takes out: blast glass, obsidian and the map itself shield what's behind them */
    blastCells(x: number, y: number, z: number, kind: 'tnt' | 'fire'): number[] {
        const R = kind === 'tnt' ? 3.4 : 2.3, breaks = kind === 'tnt' ? TNT_BREAKS : FIREBALL_BREAKS, cells: number[] = [], g = this.grid;
        for (let j = Math.floor(y - R); j <= Math.floor(y + R); j++) for (let k = Math.floor(z - R); k <= Math.floor(z + R); k++) for (let i = Math.floor(x - R); i <= Math.floor(x + R); i++) {
            const id = g.get(i, j, k); if (!id || !breaks[BLOCKS[id]!.kind]) continue;
            const cx = i + 0.5, cy = j + 0.5, cz = k + 0.5, d = Math.hypot(cx - x, cy - y, cz - z); if (d > R) continue;
            let shielded = false;
            const n = Math.ceil(d / 0.3);
            for (let s = 1; s < n; s++) {
                const f = s / n, a = Math.floor(x + (cx - x) * f), b = Math.floor(y + (cy - y) * f), c = Math.floor(z + (cz - z) * f);
                if (a === i && b === j && c === k) continue;
                const q = g.get(a, b, c); if (q && !breaks[BLOCKS[q]!.kind]) { shielded = true; break; }
            }
            if (!shielded) cells.push(idx(i, j, k));
        }
        return cells;
    }

    /** an explosion: whoever caused it breaks the blocks (through the sim) and tells everyone; everyone works out the damage and the push for who they control */
    explode(x: number, y: number, z: number, kind: 'tnt' | 'fire', by: number, tid: number): void {
        const e = this.ents[by];
        if (e) for (const c of this.blastCells(x, y, z, kind)) { const [i, j, k] = cellOf(c), id = this.grid.v[c]!; this.change(e, c, 0); if (Math.random() < 0.5) this.h.bits(i, j, k, id); }
        const d: Record<string, Json> = { k: 'ex', x: r2(x), y: r2(y), z: r2(z), kd: kind, by, tid };
        this.h.send?.(d);
        this.onExplode(d);
    }

    /** an explosion everyone works out for themselves (`peer`: someone else's, already checked: it can't take away spawn protection) */
    private onExplode(d: Record<string, Json>, peer = false): void {
        const x = num(d.x), y = num(d.y), z = num(d.z), tnt = d.kd === 'tnt', by = num(d.by, -1), tid = num(d.tid);
        if (tid) { const n = this.tnts.findIndex((T) => T.id === tid); if (n >= 0) this.tnts.splice(n, 1); }
        const R = tnt ? 4.2 : 3.2, maxD = tnt ? 9 : 3, kb = tnt ? 17 : 13, up = tnt ? 11 : 10;
        const now = this.h.now();
        this.blasts = this.blasts.filter((b) => now - b.t < BLAST_WINDOW);
        this.blasts.push({ by, x, y, z, tnt, t: now });
        for (const e of this.ents) if (e.alive && Math.hypot(e.pos.x - x, e.pos.y + 0.9 - y, e.pos.z - z) < R + 3) this.noteHit(by, e.i);
        this.h.boom(x, y, z, tnt ? 2.6 : 1.8);
        for (const e of this.ents) {
            if (!e.local || !e.alive) continue;
            const dx = e.pos.x - x, dy = e.pos.y + 0.9 - y, dz = e.pos.z - z, dist = Math.hypot(dx, dy, dz); if (dist > R) continue;
            const f = 1 - dist / R, own = e.i === by, hl = Math.hypot(dx, dz) || 1;
            if (!own && this.ents[by] && this.ents[by]!.team === e.team) continue;   // no hurting your own team
            if (!peer) e.spawnT = 0;
            this.hurt(e, maxD * f * (own ? 0.3 : 1), own ? -1 : by, 'boom', dx / hl * kb * f, up * Math.max(0.45, f), dz / hl * kb * f);
            if (own) e.hurtT = 0;
        }
        const L = this.listener, near = Math.hypot(L.x - x, L.y - y, L.z - z), k = Math.max(0, Math.min(1, 1 - near / 40));
        if (k > 0) { this.h.noise(tnt ? 1.1 : 0.7, 0.4 * k, 120, 0.6); this.h.tone(70, 0.6, 'sawtooth', 0.15 * k, 35); this.h.shake((tnt ? 0.9 : 0.6) * k); }
    }

    // =====================================================================
    //  GENERATORS (the sim runs them)
    // =====================================================================
    private genStep(dt: number): void {
        const sim = this.authority;
        for (const G of this.gens) {
            if (sim && this.state === 'play') for (const r of G.kinds) {
                G.t[r] += dt;
                const every = genRate(G.kind, r, this.time, G.team >= 0 ? this.teams[G.team]!.up.forge : 0);
                if (G.t[r] >= every) { G.t[r] -= every; if (G.r[r] < GEN_CAP[r]) G.r[r]++; }
            }
            // pick up: walk onto the pad
            for (const e of this.ents) {
                if (!e.local || !e.alive) continue;
                if (Math.abs(e.pos.x - G.x) > 1.6 || Math.abs(e.pos.z - G.z) > 1.6 || Math.abs(e.pos.y - G.y) > 1.8) continue;
                if (!G.kinds.some((r) => G.r[r] > 0)) continue;
                if (sim) this.genTake(G, e);
                else if (!this.watching && this.h.now() - G.reqT > 300) { G.reqT = this.h.now(); this.h.send?.({ k: 'pk', g: G.id, i: e.i }, this.h.simId()); }
            }
        }
        if (sim && this.h.send) {
            const key = this.gens.map((G) => G.kinds.map((r) => G.r[r]).join('.')).join(',');
            if (key !== this.genKey && this.h.now() - this.genSendT > 250) { this.genKey = key; this.genSendT = this.h.now(); this.h.send({ k: 'gc', a: this.gens.map((G) => G.kinds.map((r) => G.r[r])) }); }
        }
    }

    /** the sim hands out a pile: on a team's island everyone of that team standing on the pad gets it */
    genTake(G: Gen, e: Ent): void {
        const got: Partial<Wallet> = {};
        for (const r of G.kinds) if (G.r[r] > 0) { got[r] = G.r[r]; G.r[r] = 0; }
        if (!Object.keys(got).length) return;
        const to = G.kind === 'team' ? this.ents.filter((t) => t.alive && !t.gone && t.team === e.team && Math.abs(t.pos.x - G.x) < 2.2 && Math.abs(t.pos.z - G.z) < 2.2 && Math.abs(t.pos.y - G.y) < 2) : [e];
        if (!to.includes(e)) to.push(e);
        for (const t of to) { this.addCarry(t.i, got); if (t.local) this.gotRes(t, got); }
        this.h.send?.({ k: 'pg', g: G.id, to: to.map((t) => t.i), r: got as Record<string, number> });
    }

    /** everyone sees every pick-up, so everyone knows the most each character can be carrying */
    private addCarry(i: number, got: Partial<Wallet>): void {
        const c = this.carry[i]; if (!c) return;
        for (const r of RES_KEYS) c[r] += Math.max(0, Math.floor(got[r] ?? 0));
    }

    private gotRes(e: Ent, got: Partial<Wallet>): void {
        for (const r of RES_KEYS) e.res[r] += Math.max(0, Math.floor(got[r] ?? 0));
        if (e.mine) { const big = got.dia || got.em; this.h.tone(big ? 1320 : got.gold ? 1046 : 880, 0.06, 'sine', big ? 0.08 : 0.04, big ? 1760 : null); }
    }

    // =====================================================================
    //  SHOP AND UPGRADES
    // =====================================================================
    buyItem(e: Ent, id: string): string {
        const had = e.armor;
        const err = buy(e, id);
        if (!err && e.armor !== had) { /* the scene dresses the new armour when it sees it */ }
        return err;
    }

    buyUpgrade(e: Ent, k: string): string {
        const T = this.teams[e.team]!, u = UPG.find((x) => x.k === k), cost = u ? upgPrice(T.up, u) ?? 0 : 0;
        const err = buyUpg(e, T.up, k);
        if (err) return err;
        this.spend(e.i, cost);
        this.h.send?.({ k: 'up', t: e.team, u: k, l: T.up[k as keyof Ups], by: e.i });
        this.upgFeed(e.team, k, e.name);
        return '';
    }

    /** diamonds everyone saw spent (an upgrade) */
    private spend(i: number, dia: number): void { const c = this.carry[i]; if (c) c.dia = Math.max(0, c.dia - dia); }

    /** another game says its player (or the sim's bot) bought team upgrade u: one level up, for their own team, with diamonds they can have */
    private peerUpgrade(from: string, d: Record<string, Json>): void {
        const T = this.teams[num(d.t, -1)], u = UPG.find((x) => x.k === d.u), e = this.ents[num(d.by, -1)];
        if (!T || !u || !e || e.local || !this.owns(e, from) || e.team !== T.t) return;
        const cur = T.up[u.k], cost = upgPrice(T.up, u);
        if (num(d.l) !== cur + 1 || cost === null || (this.carry[e.i]?.dia ?? 0) < cost) return;
        T.up[u.k] = cur + 1;
        this.spend(e.i, cost);
        this.upgFeed(T.t, u.k, e.name);
    }

    private upgFeed(t: number, k: string, who: string): void {
        if (!this.me || this.me.team !== t) return;
        const u = UPG.find((x) => x.k === k); if (!u) return;
        this.h.feed([{ t: '⬆ ' + who + ' bought ' }, { t: u.n + (u.max > 1 ? ' ' + this.teams[t]!.up[u.k] : ''), b: true }]);
        this.h.tone(880, 0.12, 'triangle', 0.06, 1320);
    }

    nearNpc(e: Ent | null): 'shop' | 'upg' | null {
        if (!e || !e.alive) return null;
        const T = this.teams[e.team]!;
        if (Math.hypot(e.pos.x - T.shop.x, e.pos.z - T.shop.z) < 3 && Math.abs(e.pos.y - T.shop.y) < 2.5) return 'shop';
        if (Math.hypot(e.pos.x - T.upg.x, e.pos.z - T.upg.z) < 3 && Math.abs(e.pos.y - T.upg.y) < 2.5) return 'upg';
        return null;
    }
    /** B opens the shop anywhere on your own island */
    onOwnIsland(e: Ent | null): boolean { if (!e || !e.alive) return false; const T = this.teams[e.team]!; return Math.hypot(e.pos.x - T.center.x, e.pos.z - T.center.z) < 10; }

    // =====================================================================
    //  TEAMS, EVENTS, THE END
    // =====================================================================
    checkTeams(): void {
        if (this.over || this.state !== 'play' || !this.authority) return;
        for (const t of newlyOut(this.teams, this.ents)) {
            const T = this.teams[t]!; T.elim = true;
            this.h.feed([{ t: '', i: 'skull' }, { t: 'Team ' + T.n, c: T.col, b: true }, { t: ' has been eliminated!' }]);
            this.h.send?.({ k: 'el', t });
        }
        const w = winnerNow(this.teams);
        if (w !== null) this.finish(w);
    }

    rows(): Row[] { return this.ents.map((e) => ({ i: e.i, name: e.name, t: e.team, k: e.kills, f: e.finals, b: e.beds, d: e.deaths })); }

    /** the sim (or alone): the match is over */
    finish(w: number): void {
        if (this.over || !this.authority) return;
        const rows = this.rows();
        this.h.send?.({ k: 'end', w, rows: rows as unknown as Json });
        this.ended(w, rows);
    }

    private ended(w: number, rows: Row[]): void {
        if (this.over) return;
        this.over = true; this.winner = w;
        this.h.ended(w, rows);
    }

    private events(): void {
        const ev = EVENTS[this.evI]; if (!ev || this.time < ev.t) return;
        this.evI++;
        if (ev.k === 'beds') {
            this.h.msg('BEDS ARE GONE', 'Sudden death: nobody comes back from here', 3, '#ff6b6b');
            if (this.authority) for (const T of this.teams) if (T.bedAlive) this.bedBroken(T.t, -1);
        } else if (ev.k === 'end') {
            if (this.authority) this.finish(winnerAtTime(this.teams, this.ents));
        } else { this.h.feed([{ t: '', i: 'sparkle' }, { t: ev.n, b: true }, { t: ' · generators speed up' }]); this.h.tone(660, 0.2, 'triangle', 0.05, 990); }
    }

    // =====================================================================
    //  EVERY STEP
    // =====================================================================
    private entTick(e: Ent, dt: number, ctl: Ctl): void {
        e.swingCD -= dt; e.swingT -= dt; e.hurtT -= dt; e.spawnT -= dt; e.placeCD -= dt; e.useCD -= dt; e.flashT -= dt;
        if (e.eatT > 0) { e.eatT -= dt; if (e.eatT <= 0) this.eatDone(e); }
        e.sneak = !!ctl.sneak; e.sprint = !!ctl.sprint && !ctl.sneak;
        // cheats: faster, and flying (Space up, Shift down; counted as on the ground, so it steers well and never falls)
        const C = e.mine && e.alive ? this.cheat : null;
        if (C?.fast) { ctl.wx *= 2; ctl.wz *= 2; }
        if (C?.fly) { e.vel.y = ((ctl.jump ? 1 : 0) - (ctl.sneak ? 1 : 0)) * 9 + GRAV * dt; e.sneak = false; e.grounded = true; e.kbT = 0; e.fallTop = e.pos.y; }
        const fell = phys(this.grid, e, dt, ctl.wx, ctl.wz, !!ctl.jump && !C?.fly, e.sneak, e.sprint);
        if (C?.fly) e.fallTop = e.pos.y;
        else if (fell > 0 && e.alive) this.hurt(e, Math.floor(fell - 3), -1, 'fall', 0, 0, 0);
        if (!e.alive) return;
        if (e.pos.y < VOID_Y) {
            if (C?.god) { const s = this.teams[e.team]!.spawn; e.pos.set(s.x, s.y, s.z); e.vel.set(0, 0, 0); e.fallTop = s.y; return; }
            this.kill(e, 'void'); return;
        }
        const T = this.teams[e.team]!;
        e.regenT += dt;
        const rate = regenRate(e.regenT, !!T.up.heal && Math.hypot(e.pos.x - T.center.x, e.pos.z - T.center.z) < 11);
        if (rate && e.hp < HP) e.hp = Math.min(HP, e.hp + rate * dt);
        // walking onto an island with an alarm trap
        for (const U of this.teams) {
            if (U.t === e.team || !U.up.trap || Math.hypot(e.pos.x - U.center.x, e.pos.z - U.center.z) > 9 || Math.abs(e.pos.y - Y0) > 4) continue;
            const d = { k: 'tr', t: U.t, i: e.i };
            this.h.send?.(d);
            this.onTrap(d);
        }
    }

    private onTrap(d: Record<string, Json>): void {
        const U = this.teams[num(d.t, -1)], e = this.ents[num(d.i, -1)]; if (!U || !e) return;
        U.up.trap = 0;
        if (e.local) e.slowT = 6;
        if (this.me && this.me.team === U.t) { this.h.msg('ALARM TRAP!', `${e.name} is on your island!`, 2.6, '#ff6b6b'); [988, 740, 988].forEach((f, q) => this.h.tone(f, 0.15, 'square', 0.06, null, q * 0.17)); }
        if (e.mine) this.h.msg('IT\'S A TRAP', 'You\'re slowed for a few seconds', 2, '#ffd23f');
    }

    private lholdT = 0;
    /** my player's controls for one step */
    controlMine(e: Ent, dt: number, inp: MyInput, sel: Item): Ctl {
        const ctl: Ctl = { wx: 0, wz: 0, jump: false, sneak: false, sprint: false };
        if (this.state !== 'play' || this.over) return ctl;
        const yaw = inp.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -Math.cos(yaw), rz = Math.sin(yaw);
        let wx = fx * inp.my + rx * inp.mx, wz = fz * inp.my + rz * inp.mx; const wl = Math.hypot(wx, wz); if (wl > 1) { wx /= wl; wz /= wl; }
        ctl.wx = wx; ctl.wz = wz; ctl.jump = inp.jump;
        ctl.sneak = inp.sneak && !inp.busy;
        // sprint: hold Ctrl (or double-tap W) while going forward; it lasts until you stop going forward
        if (inp.my <= 0.3 || ctl.sneak) this.sprinting = false;
        else if (inp.sprintKey) this.sprinting = true;
        ctl.sprint = this.sprinting;
        e.yaw = inp.yaw; e.pitch = inp.pitch;
        if (e.drawT <= 0 && e.eatT <= 0) e.held = has(e, sel) ? sel : 'sword';
        const L = this.lookOf(e); this.look = L;
        const busy = inp.busy;
        // left: hit whoever's in front of you, or dig
        if (inp.lclick && !busy) { if (L.ent && this.enemy(e, L.ent)) this.attack(e, L.ent); else if (e.swingCD <= 0) { e.swingT = 0.25; e.swingN++; } this.lholdT = 0; }
        if (inp.lmb && !busy) {
            this.lholdT += dt;
            if (L.ent && this.enemy(e, L.ent)) { e.mineC = -1; if (this.lholdT > 0.3 && e.swingCD <= 0) this.attack(e, L.ent); }
            else if (L.block && e.eatT <= 0 && e.drawT <= 0) this.mineStep(e, dt, L.block);
            else { e.mineC = -1; e.mineT = 0; }
        } else { e.mineC = -1; e.mineT = 0; }
        // right: place, throw, draw, eat
        const h = e.held;
        if (h === 'bow') {
            if (inp.rmb && !busy && e.inv.arrows > 0) e.drawT = Math.min(1.2, e.drawT + dt);
            else if (e.drawT > 0) { if (e.drawT > 0.15 && !busy) this.shootArrow(e, Math.min(1, e.drawT)); e.drawT = 0; }
            if (inp.rclick && e.inv.arrows <= 0) this.h.toast('No arrows · buy some in the shop');
        } else { e.drawT = 0; if (inp.rmb && !busy && (inp.rclick || isBlockItem(h))) this.use(e, L); }
        return ctl;
    }

    /** one fixed step; `inp` is my input (ignored when watching) */
    step(dt: number, inp: MyInput | null, sel: Item = 'sword'): void {
        if (this.selfClock && !this.over) this.clock += dt;
        if (this.state === 'intro' && this.time >= 0) { this.state = 'play'; this.evI = eventIndex(this.time); if (this.me) { this.h.msg('GO!', 'Protect your bed · break theirs', 1.4, '#ffd23f'); this.h.tone(880, 0.25, 'triangle', 0.08, 1320); } }
        if (this.state === 'play' && !this.over) this.events();
        for (const e of this.ents) {
            if (!e.local) continue;
            if (!e.alive) { if (!e.out && !e.gone && this.state === 'play') { e.respawnT -= dt; if (e.respawnT <= 0) this.respawn(e); } continue; }
            const play = this.state === 'play' && !this.over;
            const ctl = e.mine ? (inp ? this.controlMine(e, dt, inp, sel) : { wx: 0, wz: 0, jump: false, sneak: false, sprint: false }) : (play && e.bot ? botStep(this, e, dt) : { wx: 0, wz: 0, jump: false, sneak: false, sprint: false });
            if (!play) { ctl.wx = ctl.wz = 0; ctl.jump = false; }
            this.entTick(e, dt, ctl);
        }
        this.projStep(dt); this.tntStep(dt); this.genStep(dt);
        this.netStep(dt);
    }

    /** remote characters: placed from their buffers (every frame) */
    private st = emptyState();
    remoteStep(now: number): void {
        for (const e of this.ents) {
            if (e.local || !e.buf.size) continue;
            const s = this.st;
            if (!e.buf.sample(now, s)) continue;
            e.pos.set(s.x, s.y, s.z); e.vel.set(s.vx, s.vy, s.vz); e.yaw = s.yaw; e.pitch = s.pitch;
            e.sneak = !!(s.fl & FL.sneak); e.drawT = s.fl & FL.draw ? 0.5 : 0; e.eatT = s.fl & FL.eat ? 0.5 : 0; e.spawnT = s.fl & FL.spawn ? 1 : 0;
            e.grounded = !!(s.fl & FL.ground); e.sprint = !!(s.fl & FL.sprint);
            e.held = s.held;
            if (s.held === 'sword') e.inv.sword = Math.min(3, s.tier); else if (s.held === 'pick') e.inv.pick = Math.min(4, s.tier); else if (s.held === 'axe') e.inv.axe = Math.min(4, s.tier);
            e.armor = Math.min(3, s.armor); e.hp = s.hp; e.abs = s.abs;
            if (s.sw !== e.remSw) { e.remSw = s.sw; e.swingT = 0.25; }
        }
    }

    stateOf(e: Ent): NetState {
        const fl = (e.sneak ? FL.sneak : 0) | (e.drawT > 0 ? FL.draw : 0) | (e.eatT > 0 ? FL.eat : 0) | (e.spawnT > 0 ? FL.spawn : 0) | (e.grounded ? FL.ground : 0) | (e.alive ? FL.alive : 0) | (e.sprint ? FL.sprint : 0);
        const tier = e.held === 'sword' ? e.inv.sword : e.held === 'pick' ? e.inv.pick : e.held === 'axe' ? e.inv.axe : 0;
        return { i: e.i, x: e.pos.x, y: e.pos.y, z: e.pos.z, vx: e.vel.x, vy: e.vel.y, vz: e.vel.z, yaw: e.yaw, pitch: e.pitch, fl, held: e.held, tier, armor: e.armor, hp: e.hp, abs: e.abs, sw: e.swingN };
    }

    // =====================================================================
    //  ONLINE
    // =====================================================================
    private netStep(dt: number): void {
        const send = this.h.send; if (!send) return;
        if (this.outOps.length) { send({ k: 'b', s: ++this.seq, a: this.outOps }); this.outOps = []; }
        if (this.reqs.size) {
            const sim = this.h.simId();
            for (const [i, a] of this.reqs) send({ k: 'bq', i, a }, sim);
            this.reqs.clear();
        }
        // changes the sim never answered (it left): put them back
        const now = this.h.now();
        for (const [c, p] of this.pending) if (now - p.t > 4000) this.unpredict(c, p.id, p.by);
        // the sim keeps everyone up to date on the bots' gear, so anyone can take them over
        if (this.authority) {
            this.biT -= dt;
            if (this.biT <= 0) {
                this.biT = 2;
                const a = this.ents.filter((e) => e.bot).map((e) => [e.i, ...RES_KEYS.map((r) => e.res[r]), ...INV_KEYS.map((k) => e.inv[k]), e.armor]);
                if (a.length) send({ k: 'bi', a });
            }
        }
    }

    /** a change the sim turned down (or never answered): the cell goes back, the block comes back */
    private unpredict(c: number, id: number, by: number): void {
        const p = this.pending.get(c);
        if (p) { this.grid.setCell(c, p.base); this.pending.delete(c); }
        const e = this.ents[by];
        const it = id ? itemOf(id) : null;
        if (e && e.local && it) e.inv[it]++;
    }

    /** a state frame from `from` */
    gotStates(from: string, t: number, recv: number, list: NetState[]): void {
        for (const s of list) {
            const e = this.ents[s.i]; if (!e || e.local || !this.owns(e, from)) continue;
            e.buf.push(from, t, recv, s);
            // back after dying: the first states after a respawn carry the spawn flag (older ones still in flight don't),
            // and nobody is back sooner than a respawn takes (past that, an alive flag is enough: nothing that old is in flight)
            if (!e.alive && !e.out && !e.gone && s.fl & FL.alive && this.canComeBack(e) && (s.fl & FL.spawn || this.h.now() - (this.deadAt[e.i] ?? 0) > RESPAWN * 1000 + 1500)) { e.alive = true; e.hp = s.hp; e.pos.set(s.x, s.y, s.z); }
            // a swing: anyone in reach of it may have been hit (that's how this game knows who can claim a kill)
            if (s.sw !== (this.swSeen[e.i] ?? s.sw)) for (const o of this.ents) if (o.alive && o.team !== e.team && this.nearAny(o, s, PEER_MELEE)) this.noteHit(e.i, o.i);
            this.swSeen[e.i] = s.sw;
        }
    }

    /** does `from` run this character? */
    owns(e: Ent, from: string): boolean { return e.human ? e.id === from : from === this.h.simId(); }

    // ---------- what other games may do here (the limits are in guard.ts) ----------
    /**
     * Someone else's hit on a character I run: their own character, an enemy, a melee hit from about where we see them or
     * an arrow of theirs we saw fly (used up by the hit), and never more damage or push than that hit can have. Falls,
     * the void and explosions are only ever worked out by the game that runs you.
     */
    private peerHit(from: string, t: Ent, d: Record<string, Json>): { d: number; by: number; kd: 'melee' | 'arrow'; kx: number; ky: number; kz: number } | null {
        const kd = d.kd === undefined || d.kd === 'melee' ? 'melee' : d.kd === 'arrow' ? 'arrow' : null;
        const a = this.ents[num(d.by, -1)];
        if (!kd || !a || a === t || a.local || !this.owns(a, from) || a.team === t.team) return null;
        const cap = PEER_HIT[kd];
        let dmg = clampNum(num(d.d), 0, cap.d);
        if (kd === 'melee') { if (!this.nearAny(a, t.pos, PEER_MELEE)) return null; }
        else {
            let n = -1, bd = PEER_ARROW;
            this.projs.forEach((P, q) => { if (P.kind === 'arrow' && P.by === a.i && !P.dead) { const r = Math.hypot(P.p.x - t.pos.x, P.p.y - t.pos.y - 0.9, P.p.z - t.pos.z); if (r <= bd) { bd = r; n = q; } } });
            if (n < 0) return null;
            const P = this.projs[n]!;
            dmg = Math.min(dmg, Math.round(2 + 5 * P.charge));
            P.dead = true; this.projs.splice(n, 1);
        }
        let kx = num(d.kx), kz = num(d.kz);
        const hl = Math.hypot(kx, kz); if (hl > cap.kb) { kx *= cap.kb / hl; kz *= cap.kb / hl; }
        return { d: dmg, by: a.i, kd, kx, ky: clampNum(num(d.ky), 0, cap.up), kz };
    }

    /** someone else's explosion: set off by their own character, from a TNT of theirs we saw lit or a fireball of theirs we saw thrown */
    private peerBlast(from: string, d: Record<string, Json>): boolean {
        const a = this.ents[num(d.by, -1)]; if (!a || a.local || !this.owns(a, from)) return false;
        const x = num(d.x), y = num(d.y), z = num(d.z), near = (p: Vec, r: number) => Math.hypot(p.x - x, p.y - y, p.z - z) <= r;
        if (d.kd === 'tnt') {
            const tid = num(d.tid), T = this.tnts.find((q) => q.id === tid && q.by === a.i);
            // lit a while ago here (the fuse is 3 s) and going off where it sits
            return !!T && T.t <= 2 && near({ x: T.x, y: T.y + 0.5, z: T.z }, 1.5);
        }
        if (d.kd !== 'fire') return false;
        const n = this.projs.findIndex((P) => P.kind === 'fire' && P.by === a.i && near(P.p, 12));
        if (n >= 0) { this.projs[n]!.dead = true; this.projs.splice(n, 1); return true; }
        const now = this.h.now(), g = this.fireGone.findIndex((f) => f.by === a.i && near(f, 12) && now - f.t < 2000);
        if (g >= 0) { this.fireGone.splice(g, 1); return true; }
        return false;
    }

    /** the sim: cell c is within e's reach (from where we see them, or their newest state) */
    private inReach(e: Ent, c: number): boolean {
        if (!(c >= 0 && c < CELLS)) return false;
        const [i, j, k] = cellOf(c);
        return this.placesOf(e).some((p) => Math.hypot(i + 0.5 - p.x, j + 0.5 - (p.y + EYE), k + 0.5 - p.z) <= BQ_REACH);
    }

    /** the sim: an explosion of e's just now takes out cell c */
    private blastBroke(e: Ent, c: number): boolean {
        if (!(c >= 0 && c < CELLS)) return false;
        const [i, j, k] = cellOf(c), kind = BLOCKS[this.grid.v[c]!]?.kind, now = this.h.now();
        return !!kind && this.blasts.some((b) => b.by === e.i && now - b.t < BLAST_WINDOW && !!(b.tnt ? TNT_BREAKS : FIREBALL_BREAKS)[kind]
            && Math.hypot(i + 0.5 - b.x, j + 0.5 - b.y, k + 0.5 - b.z) <= (b.tnt ? 3.4 : 2.3) + 0.2);
    }

    /** a reliable message */
    got(from: string, d: Record<string, Json>): void {
        if (this.over && d.k !== 'end') return;
        const E = this.ents, fromSim = from === this.h.simId();
        switch (d.k) {
            case 'b': if (fromSim) for (const op of arr(d.a)) {
                const [c, id] = arr(op).map((v) => num(v, -1));
                if (c === undefined || id === undefined || !(c >= 0 && c < CELLS) || id < 0 || (id && !BLOCKS[id])) continue;
                this.pending.delete(c);
                const old = this.grid.v[c]!;
                if (old === id) continue;
                if (old && BLOCKS[old]?.kind === 'bed') continue;
                if (!id && old) { const [i, j, k] = cellOf(c); this.h.bits(i, j, k, old); }
                this.grid.setCell(c, id);
            } break;
            // only the sim turns my block changes down
            case 'bn': if (fromSim) for (const op of arr(d.a)) { const [c, id] = arr(op).map((v) => num(v, -1)); if (c !== undefined && id !== undefined && c >= 0) this.unpredict(c, id, num(d.i, -1)); } break;
            case 'bq': if (this.authority) {
                const e = E[num(d.i, -1)]; if (!e || !e.human || e.id !== from) break;
                const no: [number, number][] = [];
                for (const op of arr(d.a)) {
                    const [c, id] = arr(op).map((v) => num(v, -1));
                    if (c === undefined || id === undefined) continue;
                    const bed = c >= 0 && c < CELLS ? BLOCKS[this.grid.v[c]!] : undefined;
                    // what an explosion of theirs broke can be anywhere; anything else is in their reach, at a person's pace
                    const ok = (!id && this.blastBroke(e, c)) || (this.inReach(e, c) && this.bqTok.take(e.i, this.h.now()));
                    if (!id && bed?.kind === 'bed') { if (ok && bed.team !== e.team && e.alive) this.bedBroken(bed.team!, e.i); continue; }
                    if (ok && this.validOp(e, c, id)) { const old = this.grid.v[c]!; this.commit(c, id, e.i); if (!id && old) { const [i, j, k] = cellOf(c); this.h.bits(i, j, k, old); } }
                    else no.push([c, id]);
                }
                if (no.length) this.h.send?.({ k: 'bn', i: e.i, a: no }, from);
            } break;
            case 'h': {
                const t = E[num(d.t, -1)]; if (!t) break;
                if (!t.local) { t.flashT = 0.25; break; }
                const ph = this.peerHit(from, t, d);
                if (ph) this.hurt(t, ph.d, ph.by, ph.kd, ph.kx, ph.ky, ph.kz);
                break;
            }
            case 'x': { const e = E[num(d.i, -1)]; if (e && !e.local && this.owns(e, from)) this.onDeath(d, true); break; }
            case 'r': { const e = E[num(d.i, -1)]; if (e && !e.local && this.owns(e, from) && !e.out && !e.alive && this.canComeBack(e)) this.respawn(e, true); break; }
            case 'bed': if (fromSim) this.bedBroken(num(d.t, -1), num(d.by, -1)); break;
            case 'p': {
                const e = E[num(d.i, -1)], p = arr(d.p).map((v) => num(v)), v = arr(d.v).map((v) => num(v)), kd = d.kd;
                if (!e || e.local || !this.owns(e, from) || p.length !== 3 || v.length !== 3 || (kd !== 'arrow' && kd !== 'fire' && kd !== 'pearl')) break;
                // from about where they stand, inside the map, no faster than it can be thrown, and not a flood of them
                const at = new V(clampNum(p[0]!, 0, N), clampNum(p[1]!, -20, H + 16), clampNum(p[2]!, 0, N));
                if (!this.nearAny(e, at, PEER_FROM) || this.projs.filter((q) => q.by === e.i).length >= MAX_PROJ) break;
                const vel = new V(v[0], v[1], v[2]), top = PROJ_V[kd];
                if (vel.length() > top) vel.setLength(top);
                this.shoot(e, kd, at, vel, clampNum(num(d.c, 1), 0, 1), num(d.id));
                break;
            }
            case 'pd': {
                const P = this.projs.find((q) => q.id === num(d.id)); if (!P) break;
                const a = E[P.by]; if (!a || a.local || !this.owns(a, from)) break;   // only whoever threw it says where it ended
                const p = arr(d.p).map((v) => num(v));
                if (d.s && p.length === 3) { P.p.set(clampNum(p[0]!, 0, N), clampNum(p[1]!, -20, H + 16), clampNum(p[2]!, 0, N)); P.stuck = 4; }
                else {
                    P.dead = true; this.projs.splice(this.projs.indexOf(P), 1);
                    // an arrow that hit someone: that's who it could have been
                    if (P.kind === 'arrow' && p.length === 3) for (const o of E) if (o.alive && o.team !== P.team && Math.hypot(o.pos.x - p[0]!, o.pos.y + 0.9 - p[1]!, o.pos.z - p[2]!) < 6) this.noteHit(P.by, o.i);
                }
                break;
            }
            case 't': {
                const e = E[num(d.i, -1)], p = arr(d.p).map((v) => num(v));
                if (!e || e.local || !this.owns(e, from) || p.length !== 3) break;
                const at = { x: clampNum(p[0]!, 0, N), y: clampNum(p[1]!, 0, H), z: clampNum(p[2]!, 0, N) };
                if (this.nearAny(e, at, PEER_FROM) && this.tnts.filter((T) => T.by === e.i).length < MAX_TNT) this.addTnt(e, at.x, at.y, at.z, num(d.id));
                break;
            }
            case 'ex': if (this.peerBlast(from, d)) this.onExplode(d, true); break;
            case 'gc': if (fromSim && !this.authority) arr(d.a).forEach((v, n) => { const G = this.gens[n]; if (G) G.kinds.forEach((r, q) => { G.r[r] = Math.max(0, num(arr(v)[q])); }); }); break;
            case 'pk': if (this.authority) { const G = this.gens[num(d.g, -1)], e = E[num(d.i, -1)]; if (G && e && e.alive && this.owns(e, from) && Math.abs(e.pos.x - G.x) < 3 && Math.abs(e.pos.z - G.z) < 3) this.genTake(G, e); } break;
            case 'pg': if (fromSim) {
                const G = this.gens[num(d.g, -1)], r = (d.r && typeof d.r === 'object' && !Array.isArray(d.r) ? d.r : {}) as Record<string, Json>;
                const got: Partial<Wallet> = {}; for (const k of RES_KEYS) if (r[k] !== undefined) got[k] = num(r[k]);
                if (G) for (const k of Object.keys(got) as Res[]) G.r[k] = 0;
                for (const i of arr(d.to)) { const e = E[num(i, -1)]; if (!e) continue; this.addCarry(e.i, got); if (e.local) this.gotRes(e, got); }
            } break;
            case 'up': this.peerUpgrade(from, d); break;
            case 'tr': {
                // the trap goes off on the intruder's own game; it's their island visit, so they say so
                const U = this.teams[num(d.t, -1)], e = E[num(d.i, -1)];
                if (U && e && !e.local && this.owns(e, from) && e.team !== U.t && U.up.trap && this.placesOf(e).some((q) => Math.hypot(q.x - U.center.x, q.z - U.center.z) < 9 + 8)) this.onTrap(d);
                break;
            }
            case 'el': if (fromSim) { const T = this.teams[num(d.t, -1)]; if (T && !T.elim) { T.elim = true; this.h.feed([{ t: '', i: 'skull' }, { t: 'Team ' + T.n, c: T.col, b: true }, { t: ' has been eliminated!' }]); } } break;
            case 'end': if (fromSim && !this.over) this.ended(num(d.w, -1), arr(d.rows) as unknown as Row[]); break;
            case 'bi': if (fromSim && !this.authority) for (const v of arr(d.a)) {
                const a = arr(v).map((x) => Math.max(0, Math.floor(num(x)))), e = E[a[0] ?? -1];
                if (!e || e.human) continue;
                RES_KEYS.forEach((r, q) => { e.res[r] = a[1 + q] ?? 0; });
                INV_KEYS.forEach((k, q) => { e.inv[k] = a[5 + q] ?? 0; });
                e.armor = Math.min(3, a[5 + INV_KEYS.length] ?? 0);
            } break;
            case 'snap': if (this.watching && fromSim) this.applySnap(d); break;
        }
    }

    /** someone left: they're out for good */
    playerLeft(id: string): void {
        for (const e of this.ents) if (e.human && e.id === id && !e.gone) { e.gone = true; e.alive = false; e.out = true; this.h.feed([this.who(e), { t: ' left' }]); }
        if (this.authority) this.checkTeams();
    }

    /** the sim changed; `mine` = it's me now: take over the bots, and decide the changes I was waiting on */
    simChanged(mine: boolean): void {
        // the bots' states come from someone else now, on another clock: start their buffers again
        for (const e of this.ents) if (!e.human && !e.local) e.buf.clear();
        if (this.watching) return;
        if (mine) {
            for (const e of this.ents) if (!e.human && !e.local) { e.local = true; e.buf.clear(); e.bot = e.bot ?? newBrain(); e.bot.think = 0; e.vel.set(0, 0, 0); }
            const waiting = [...this.pending];
            this.pending.clear();
            for (const [c, p] of waiting) {
                const cur = this.grid.v[c]!; this.grid.setCell(c, p.base);
                const e = this.ents[p.by];
                if (e && this.validOp(e, c, p.id)) this.commit(c, p.id, e.i);
                else { const it = p.id ? itemOf(p.id) : null; if (e && it) e.inv[it]++; }
                void cur;
            }
            this.h.toast('You run the match now');
            this.checkTeams();
        } else {
            // ask the new sim again
            for (const [c, p] of this.pending) { p.t = this.h.now(); const l = this.reqs.get(p.by) ?? []; l.push([c, p.id]); this.reqs.set(p.by, l); }
        }
    }

    // ---------- watchers ----------
    /** what a watcher needs besides the world: time, beds, upgrades, scores, piles */
    snapshot(): Record<string, Json> {
        return {
            k: 'snap', s: this.seq, ev: this.evI,
            teams: this.teams.map((T) => [T.bedAlive ? 1 : 0, T.elim ? 1 : 0, ...Object.values(T.up)]),
            ents: this.ents.map((e) => [e.kills, e.finals, e.beds, e.deaths, e.alive ? 1 : 0, e.out ? 1 : 0, e.gone ? 1 : 0, e.armor, e.inv.sword]),
            gens: this.gens.map((G) => G.kinds.map((r) => G.r[r])),
        };
    }

    /** the generated map, before anyone built on it */
    private baseMap: Uint8Array | null = null;
    base(): Uint8Array {
        if (!this.baseMap) { const g = new Grid(); genMap(g, this.theme, this.teams.length); this.baseMap = g.v; }
        return this.baseMap;
    }
    /** the world as a watcher needs it: every cell that differs from the generated map */
    worldSnapshot(): Uint8Array {
        return encodeWorld(this.grid.v, this.base());
    }

    applySnap(d: Record<string, Json>): void {
        this.seq = num(d.s); this.evI = num(d.ev);
        arr(d.teams).forEach((v, n) => {
            const T = this.teams[n], a = arr(v).map((x) => num(x)); if (!T) return;
            if (!a[0] && T.bedAlive) { T.bedAlive = false; for (const c of T.bed) if (BLOCKS[this.grid.v[c]!]?.kind === 'bed') this.grid.setCell(c, 0); }
            T.elim = !!a[1];
            (Object.keys(T.up) as (keyof Ups)[]).forEach((k, q) => { T.up[k] = a[2 + q] ?? 0; });
        });
        arr(d.ents).forEach((v, n) => {
            const e = this.ents[n], a = arr(v).map((x) => num(x)); if (!e) return;
            [e.kills, e.finals, e.beds, e.deaths] = [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 0];
            if (!a[4]) e.alive = false;
            e.out = !!a[5]; if (a[6]) { e.gone = true; e.alive = false; e.out = true; }
            e.armor = a[7] ?? 0; e.inv.sword = a[8] ?? 0;
        });
        arr(d.gens).forEach((v, n) => { const G = this.gens[n]; if (G) G.kinds.forEach((r, q) => { G.r[r] = num(arr(v)[q]); }); });
    }

    /** a cheap check used by the HUD: is anyone of team t still standing */
    standing(t: number): number { return this.ents.filter((x) => x.team === t && x.alive).length; }
    left(t: number): number { return this.ents.filter((x) => x.team === t && !x.out && !x.gone).length; }

    /** the damage that would get through (the HUD's armour line) */
    armorPct(e: Ent): number { return Math.round(armorRed(e.armor, this.ups(e)) * 100); }
    /** for the HUD: hotbar keys that have something in them */
    hasItem(e: Ent, k: Item): boolean { return has(e, k); }
}

export { HOT, isItem, WALK };
export const RES_INFO = RES;
