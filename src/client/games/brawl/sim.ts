// The match itself: fighters, moves, hits, projectiles, the stage edges, KOs and stocks, the countdown and the end.
// Ported from the old game's brawl module with the same numbers. It draws nothing: effects and sounds go through
// `hooks` (fx.ts and sound.ts on screen, nothing in the tests), and so do the messages for other players.
//
// Who simulates what (as in the old game): each player's game runs its own fighter, the sim's game also runs the
// bots. A hit on a fighter that runs somewhere else is sent to that game, which applies the damage and knockback.
// Fighters that run elsewhere are drawn from their state messages (netcode.ts) and replay their moves as visuals.

import * as THREE from 'three';
import { angLerp, clamp } from '../../engine/math';
import type { Json } from '../../../shared/protocol';
import { CHAMPS } from './champs';
import { chest, faceAim, flat, fwdOf } from './geom';
import { botInput } from './bots';
import { EL_COL, type Mode } from './info';
import type { Act, Aim, Anim, BrawlApi, Fighter, Fx, HitSpec, Inp, Proj, ProjSpec, Seg, SndKind, V3 } from './model';
import { emptyState, FL, InterpBuffer, type NetState } from './netcode';
import { angIn, BrawlGate, dirIn, fin, finiteVec, NET_REACH, PUSH_MAX_STUN, PUSH_MAX_V, specIn, vecIn } from './guard';
import {
    airDashCost, airJumpCost, BFALL, BG, BIG_HIT, damageOf, decideEnd, EN, FFA_COL, hitStop, hitStun, KILL_WINDOW, knockback, launch, STOCKS, TEAM_COL, TUMBLE_KB, champOf,
} from './rules';
import { inPlat, platUnder, teamSpawn, type StageData } from './stagedata';
import type { RosterEntry } from '../types';
/** the KO mark in the feed (a raw SVG icon; the HUD draws a segment holding an <svg> as an icon) */
import i_ko from '@phosphor-icons/core/fill/skull-fill.svg?raw';

const V = THREE.Vector3;

const r2 = (v: number) => Math.round(v * 100) / 100, r3 = (v: number) => Math.round(v * 1000) / 1000;

export type Phase = 'countdown' | 'fight' | 'over';

/** what the simulation needs from the screen and the network */
export interface SimHooks {
    fx: Fx;
    snd(kind: SndKind, pos?: V3): void;
    /** the big message in the middle (GET READY, 3, 2, 1, KO!) */
    msg(text: string, sub?: Seg[], dur?: number): void;
    feed(segs: Seg[]): void;
    /** my fighter got hit (the red flash at the edges) */
    hurt(big: boolean): void;
    /** a message to the other games (to one player, or everyone); null when offline */
    send: ((d: Json, to?: string) => void) | null;
    /** do I decide the end (alone: always) */
    isSim(): boolean;
    /** a clock in ms (the remote fighters' buffers use it) */
    now(): number;
    /** my power or ultimate went off (the queued key press is used up) */
    used?(): void;
}

export interface SimSetup {
    roster: RosterEntry[];
    mode: Mode;
    stage: StageData;
    /** my roster id */
    me: string;
    watching: boolean;
    /** null alone; else who runs the bots */
    sim: string | null;
    /** the spawn order (shuffled the same way for everyone) */
    order: [number, number][];
}

interface Timer { f: Fighter | null; t: number; fn: () => void; keep: boolean }

/**
 * Admin powers (the admin panel's Powers tab; the list is in cheats.ts). They change only my own fighter, except
 * `freeze`, which holds the bots this game runs (so only the sim's game can use it).
 */
export interface BrawlCheats { god: boolean; mega: boolean; energy: boolean; noCd: boolean; fast: boolean; freeze: boolean }
export const noCheats = (): BrawlCheats => ({ god: false, mega: false, energy: false, noCd: false, fast: false, freeze: false });

const SPEC_KEYS = ['dmg', 'kb', 'g', 'ang', 'stun', 'freeze', 'slow', 'unblock', 'pull'] as const;

export class Brawl implements BrawlApi {
    readonly fighters: Fighter[] = [];
    proj: Proj[] = [];
    timers: Timer[] = [];
    phase: Phase = 'countdown';
    cd = 3.4;
    t = 0;
    hitstop = 0;
    slow = 1;
    overT = 0;
    shake = 0;
    winner: Fighter | null = null;
    winTeam = -1;
    me: Fighter | null = null;
    readonly solo: boolean;
    readonly S: StageData;
    /** online (players and watchers): hits on fighters that run elsewhere become messages */
    readonly net: boolean;
    /** bots play my fighter (tests and screenshots) */
    auto = false;
    /** my fighter's input this tick (the scene reads the keys, the mouse and the camera) */
    playerInput: ((f: Fighter) => Inp) | null = null;
    /** admin powers that are switched on (the scene hands in its own, so they last through a rematch) */
    cheat: BrawlCheats = noCheats();
    private tmp: NetState = emptyState();
    /** limits on what other games may do to the fighters this one runs (guard.ts) */
    private gate = new BrawlGate();

    constructor(setup: SimSetup, readonly hooks: SimHooks) {
        this.S = setup.stage;
        this.solo = setup.mode === 'solo';
        this.net = setup.sim !== null;
        const R = setup.roster, mine = setup.watching ? null : R.find((e) => e.id === setup.me) ?? null;
        const myTeam = (mine ?? R[0])?.team ?? 0;
        R.forEach((e, i) => {
            const C = CHAMPS[champOf(e)], human = !e.bot, isMe = !!mine && e.id === mine.id;
            const owner = human ? e.id : setup.sim ?? setup.me;
            const team = Number(e.team ?? i) | 0;
            const f: Fighter = {
                idx: i, id: e.id, name: String(e.name || 'Player').slice(0, 24), C, el: EL_COL[C.el], team,
                color: this.solo ? FFA_COL[i % FFA_COL.length] : TEAM_COL[team === myTeam ? 0 : 1],
                human, skill: Number(e.skill) || 0.6, me: isMe, ally: !isMe && !this.solo && team === myTeam,
                local: !setup.watching && (setup.sim === null || owner === setup.me), owner,
                pos: new V(), vel: new V(), yaw: 0, prev: new V(), prevYaw: 0,
                ground: true, jumps: 0, airDashes: 0, en: 100, enT: 9, enFail: 0, jumpCD: 0, sprinting: false,
                pct: 0, stocks: STOCKS, cds: [0, 0, 0, 0], ult: 0, ultLock: -1, act: null, stun: 0, inv: 0, block: false, gbreak: 0,
                dashCD: 0, dashT: 0, dashDir: new V(), m1CD: 0, slowT: 0, freezeT: 0, armorT: 0, fadeT: 0,
                dead: false, out: false, outAt: 0, respawnT: 0, kos: 0, falls: 0, dealt: 0, lastHit: null, lastHitT: -99,
                combo: 0, comboT: 0, tumble: 0, hitT: 0, pushT: 0,
                ai: { t: 0, tgt: null, strafe: 1, blockT: 0, wander: Math.random() * 6, face: null },
                nbuf: new InterpBuffer(), sentOut: false,
            };
            let sp = setup.order[i % setup.order.length];
            if (!this.solo) sp = teamSpawn(this.S, team, R.slice(0, i).filter((x) => (Number(x.team ?? 0) | 0) === team).length);
            f.pos.set(sp[0], 0, sp[1]); f.prev.copy(f.pos);
            f.yaw = f.prevYaw = Math.atan2(-f.pos.x, -f.pos.z);
            this.fighters.push(f);
            if (isMe) this.me = f;
        });
    }

    // ---------- small helpers the moves use ----------
    get fx(): Fx { return this.hooks.fx; }
    snd(kind: SndKind, pos?: V3): void { this.hooks.snd(kind, pos); }
    shakeAt(v: number): void { this.shake = Math.max(this.shake, v); }
    private send(d: Json, to?: string): void { this.hooks.send?.(d, to); }

    act(f: Fighter, dur: number, anim: Anim, mv = 0.25, extra: Partial<Act> = {}): Act { f.act = { t: 0, dur, anim, mv, ...extra }; return f.act; }
    after(f: Fighter | null, t: number, fn: () => void, keep = false): void { this.timers.push({ f, t, fn, keep }); }
    cancel(f: Fighter): void { this.timers = this.timers.filter((x) => x.f !== f || x.keep); }
    enemies(f: Fighter): Fighter[] { return this.fighters.filter((o) => o !== f && !o.dead && (this.solo || o.team !== f.team)); }
    platTop(p: V3): number | null { const P = platUnder(this.S, p.x, p.y, p.z); return P ? P.top : null; }
    unstick(f: Fighter): void { for (const P of this.S.plats) if (!P.thin && inPlat(P, f.pos.x, f.pos.z, 0) && f.pos.y < P.top && f.pos.y > P.bot - 5) f.pos.y = P.top; }

    // ---------- hits ----------
    private capsuleDist(c: V3, t: Fighter): number { const y = clamp(c.y, t.pos.y + 1, t.pos.y + 4.6); return Math.hypot(c.x - t.pos.x, c.y - y, c.z - t.pos.z); }

    hitSphere(f: Fighter, c: V3, r: number, s: HitSpec, set: Set<Fighter> | null = null): number {
        let n = 0;
        for (const t of this.enemies(f)) { if (set && set.has(t)) continue; if (this.capsuleDist(c, t) < r + 1.3 && this.applyHit(f, t, s, f.pos)) { n++; if (set) set.add(t); } }
        return n;
    }

    /** everything in a disc around c (radial knockback) */
    hitAround(f: Fighter, c: V3, r: number, s: HitSpec, set: Set<Fighter> | null = null, hUp = 9, hDown = 4): number {
        let n = 0;
        for (const t of this.enemies(f)) {
            if (set && set.has(t)) continue;
            const d = Math.hypot(t.pos.x - c.x, t.pos.z - c.z), dy = t.pos.y - c.y;
            if (d < r + 1.3 && dy < hUp && dy > -hDown - 5 && this.applyHit(f, t, s, c)) { n++; if (set) set.add(t); }
        }
        return n;
    }

    /** set (or add to) a target's velocity; across computers it becomes a message to the target's game */
    push(a: Fighter, t: Fighter, v: V3, stun = 0, add = false): void {
        if (this.net) {
            if (!a.local) return;
            if (!t.local) {
                const now = this.hooks.now();
                if (now - t.pushT < 80) return;
                t.pushT = now;
                this.send({ k: 'push', ti: t.idx, ai: a.idx, v: [r2(v.x), r2(v.y), r2(v.z)], st: stun, add: add ? 1 : 0 }, t.owner);
                return;
            }
        }
        this.pushLocal(t, v, stun, add);
    }

    pushLocal(t: Fighter, v: V3, stun: number, add: boolean): void {
        if (t.dead || t.inv > 0 || t.fadeT > 0) return;
        if (t.me && this.cheat.god) return;
        if (add) t.vel.add(v); else { t.vel.copy(v); t.ground = false; }
        if (!finiteVec(t.vel)) t.vel.set(0, 0, 0);
        if (stun) t.stun = Math.max(t.stun, stun);
    }

    guardBreak(t: Fighter): void {
        t.en = 0; t.block = false; t.gbreak = 1.3; t.stun = 1.2; this.cancel(t); t.act = null;
        this.fx.burst(chest(t, 3), '#ffffff', 22, 22, 0.6, 0.6); this.snd('heavy', t.pos);
        if (t.me) this.hooks.msg('GUARD BREAK', [{ t: 'out of energy' }], 1);
    }

    applyHit(a: Fighter, t: Fighter, s: HitSpec, from: V3): boolean {
        if (a.me && this.cheat.mega) s = { ...s, dmg: s.dmg * 3, kb: (s.kb || 0) + 120, unblock: true };   // sent on as it is to a fighter run elsewhere
        if (this.net) {
            if (!a.local) return false;                          // someone else's attack: their game decides what it hits
            if (!t.local) return this.sendHit(a, t, s, from);    // we hit a fighter that runs on another computer
        }
        return this.hit(a, t, s, from);
    }

    private hitDir(a: Fighter, t: Fighter, s: HitSpec, from: V3): V3 {
        return s.dir ? flat(s.dir) : (Math.hypot(t.pos.x - from.x, t.pos.z - from.z) < 0.05 ? fwdOf(a.yaw) : flat(new V(t.pos.x - from.x, 0, t.pos.z - from.z)));
    }

    /** a hit lands on a fighter this game runs */
    hit(a: Fighter, t: Fighter, s: HitSpec, from: V3): boolean {
        if (t.dead || t.inv > 0 || t.fadeT > 0 || this.phase !== 'fight') return false;
        if (t.me && this.cheat.god) return false;
        const dir = this.hitDir(a, t, s, from), hp = chest(t, 3);
        // blocking (facing the hit) soaks most of it, but every blocked hit costs energy
        if (t.block && !s.unblock && fwdOf(t.yaw).dot(dir) < -0.1) {
            t.en -= s.dmg * EN.blockHit; t.enT = 0; t.pct += s.dmg * 0.15; t.vel.addScaledVector(dir, 6 + (s.kb || 0) * 0.15);
            this.fx.burst(hp.addScaledVector(dir, -1.4), '#7fd4ff', 8, 14, 0.4, 0.3); this.snd('block', t.pos);
            if (t.en <= 0) this.guardBreak(t);
            return true;
        }
        const armored = t.armorT > 0, dmg = damageOf(s.dmg, armored);
        t.pct = Math.min(999, t.pct + dmg); a.dealt += dmg;
        if (!(this.t < a.ultLock)) a.ult = Math.min(100, a.ult + dmg * 1.0);   // an ultimate's own hits don't refill the meter
        t.ult = Math.min(100, t.ult + dmg * 0.5);
        t.lastHit = a; t.lastHitT = this.t;
        const kb = knockback(s, t.pct, t.C.weight, armored);
        const v = launch(dir.x, dir.z, kb, s.ang ?? 0.45, t.ground);
        if (v) { t.vel.set(v.x, v.y, v.z); if (t.vel.y > 0) t.ground = false; }
        const stun = hitStun(kb, s.stun, armored);
        if (stun > 0) { t.stun = Math.max(t.stun, stun); this.cancel(t); if (t.act && t.act.onCancel) t.act.onCancel(t); t.act = null; t.dashT = 0; t.block = false; }
        if (kb > TUMBLE_KB) t.tumble = 1;
        if (s.freeze) { t.freezeT = Math.max(t.freezeT, s.freeze); t.stun = Math.max(t.stun, s.freeze); }
        if (s.slow) t.slowT = Math.max(t.slowT, s.slow);
        const el = a.el, big = kb > BIG_HIT;
        this.fx.burst(hp, el, big ? 26 : 10, big ? 30 : 16, big ? 0.85 : 0.5, 0.35);
        this.fx.burst(hp, '#ffffff', big ? 8 : 3, big ? 24 : 12, 0.35, 0.2);
        if (big) { this.fx.blast(hp, el, 3.2, 0.22); this.hitstop = Math.max(this.hitstop, hitStop(kb)); }
        this.snd(big ? 'heavy' : 'hit', t.pos);
        if (t.me || a.me) this.shakeAt(big ? 0.9 : 0.28);
        if (t.me) this.hooks.hurt(big);
        t.hitT = 0.15;
        if (s.pull) { const pv = chest(a, 2).sub(t.pos); t.vel.copy(pv.multiplyScalar(s.pull)); t.vel.y = Math.max(t.vel.y, 12); t.ground = false; }
        if (!finiteVec(t.vel)) t.vel.set(0, 0, 0);   // never let a bad number in: a fighter at NaN can't be knocked out
        return true;
    }

    /** we hit a fighter that runs on another computer: tell its game, and show the hit right away */
    private sendHit(a: Fighter, t: Fighter, s: HitSpec, from: V3): boolean {
        if (t.dead || t.inv > 0 || t.fadeT > 0 || this.phase !== 'fight') return false;
        const dir = this.hitDir(a, t, s, from);
        const spec: Record<string, Json> = {};
        for (const k of SPEC_KEYS) if (s[k] !== undefined) spec[k] = s[k] as Json;
        this.send({ k: 'hit', ti: t.idx, ai: a.idx, s: spec, d: [r3(dir.x), r3(dir.z)] }, t.owner);
        const kb = knockback(s, t.pct, t.C.weight, false), big = kb > BIG_HIT, hp = chest(t, 3);
        this.fx.burst(hp, a.el, big ? 26 : 10, big ? 30 : 16, big ? 0.85 : 0.5, 0.35); this.fx.burst(hp, '#ffffff', big ? 8 : 3, big ? 24 : 12, 0.35, 0.2);
        this.snd(big ? 'heavy' : 'hit', t.pos);
        if (a.me) this.shakeAt(big ? 0.9 : 0.28);
        if (!(this.t < a.ultLock)) a.ult = Math.min(100, a.ult + s.dmg);
        a.dealt += s.dmg;
        t.lastHit = a; t.lastHitT = this.t;   // so a KO its own game reports can be checked against who really hit it
        return true;
    }

    // ---------- projectiles ----------
    shoot(f: Fighter, A: Aim, s: ProjSpec): Proj {
        const o = chest(f, 3.3).addScaledVector(fwdOf(f.yaw), 1.8);
        const dir = (s.dir || A.dir).clone().normalize();
        const m = this.fx.projectile(s.kind, s.color, s.size || 1);
        m.position.copy(o);
        const p: Proj = { ...s, f, m, pos: o, vel: dir.multiplyScalar(s.speed), t: 0, hit: new Set() };
        this.proj.push(p);
        return p;
    }

    private specOf(p: Proj, dir: V3 | null): HitSpec {
        return { dmg: p.dmg, kb: p.kb, g: p.g, ang: p.ang, stun: p.stun, freeze: p.freeze, slow: p.slow, unblock: p.unblock, pull: p.pull, dir };
    }

    private projStep(dt: number): void {
        let w = 0;
        for (const p of this.proj) {
            p.t += dt; let end = p.t >= p.life;
            if (p.home && p.tgt && !p.tgt.dead) { const want = chest(p.tgt, 3).sub(p.pos).normalize().multiplyScalar(p.speed); p.vel.lerp(want, 1 - Math.exp(-p.home * dt)); }
            p.vel.y -= (p.grav || 0) * dt;
            p.pos.addScaledVector(p.vel, dt); p.m.position.copy(p.pos);
            if (p.kind === 'boulder') { p.m.rotation.x += dt * 8; p.m.rotation.z += dt * 5; }
            else if (p.kind === 'crescent') { p.m.lookAt(p.pos.clone().add(p.vel)); p.m.rotateX(Math.PI / 2); }
            else if (p.kind === 'shard') p.m.lookAt(p.pos.clone().add(p.vel));
            if (p.trail && Math.random() < 0.9) this.fx.particle(p.pos, new V((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3), 0.35, (p.size || 1) * 0.7, p.trail, 2, 0, 1);
            if (p.custom) end = p.custom(p, dt) || end;
            else if (!end) {
                for (const t of this.enemies(p.f)) {
                    if (p.hit.has(t) || this.capsuleDist(p.pos, t) > p.r + 1.3) continue;
                    p.hit.add(t);
                    if (p.aoe) { end = true; break; }
                    this.applyHit(p.f, t, this.specOf(p, p.vel), p.pos);
                    if (!p.pierce) { end = true; break; }
                }
                if (!end) for (const P of this.S.plats) if (!P.thin && inPlat(P, p.pos.x, p.pos.z, 0) && p.pos.y < P.top - 0.2 && p.pos.y > P.bot) { end = true; break; }
                if (!end && p.pos.y < -80) end = true;
            }
            if (end) {
                if (p.aoe) { this.hitAround(p.f, p.pos, p.aoe, this.specOf(p, null), null, 6, 6); this.fx.blast(p.pos, p.color, p.aoe * 0.9, 0.35); this.fx.burst(p.pos, p.color, 18, 22, 0.7, 0.45); this.snd(p.f.C.el, p.pos); }
                else this.fx.burst(p.pos, p.color, 6, 10, 0.4, 0.3);
                if (p.onEnd) p.onEnd(p);
                p.m.dispose();
            } else this.proj[w++] = p;
        }
        this.proj.length = w;
    }

    // ---------- movement ----------
    jump(f: Fighter): void {
        if (f.jumpCD > 0) return;
        if (f.ground) { if (!this.spend(f, EN.jump)) return; f.vel.y = 40 * (f.C.jump || 1); f.ground = false; f.jumpCD = 0.2; this.snd('jump', f.pos); }
        else {
            if (!this.spend(f, airJumpCost(f.jumps))) return;
            f.jumps++; f.jumpCD = EN.jumpGap; f.vel.y = Math.max(f.vel.y, 37 * (f.C.jump || 1) * Math.max(0.72, 1 - 0.07 * (f.jumps - 1)));
            this.fx.ring(f.pos, '#ffffff', 4, 0.3, 1.4); this.snd('jump', f.pos);
            if (this.net && f.local) this.send({ k: 'fx', i: f.idx, e: 'dj' });
        }
    }

    dash(f: Fighter, wish: V3): void {
        if (f.dashCD > 0 || f.act) return;
        if (!this.spend(f, airDashCost(f.ground, f.airDashes))) return;
        const d = wish.lengthSq() > 0.01 ? flat(wish) : fwdOf(f.yaw);
        f.dashDir.copy(d); f.dashT = 0.17; f.dashCD = EN.dashGap; f.inv = Math.max(f.inv, 0.17);
        if (!f.ground) { f.airDashes++; f.vel.y = Math.max(f.vel.y, 4); }
        this.fx.burst(chest(f, 2.5), f.el, 10, 10, 0.45, 0.35); this.snd('dash', f.pos);
        if (this.net && f.local) this.send({ k: 'fx', i: f.idx, e: 'dash' });
    }

    private spend(f: Fighter, n: number): boolean { if (f.en < n) { f.enFail = 0.35; return false; } f.en -= n; f.enT = 0; return true; }

    /** the punch combo: 4 hits, the last one launches */
    m1(f: Fighter, A: Aim): void {
        if (f.m1CD > 0) return;
        if (f.act && !(f.act.m1 && f.act.t > f.act.dur * 0.62)) return;
        f.combo = (f.comboT > 0 ? f.combo % 4 : 0) + 1; f.comboT = 0.8;
        if (this.net && f.local) this.sendAb(f, 5, A);
        const fin = f.combo === 4, sp = f.C.m1Speed || 1, k = f.C.m1Dmg || 1, dur = (fin ? 0.38 : 0.26) / sp;
        faceAim(f, A);
        this.act(f, dur, fin ? 'kick' : (f.combo % 2 ? 'punchR' : 'punchL'), 0.35, { m1: true });
        f.vel.addScaledVector(fwdOf(f.yaw), fin ? 9 : 5);
        this.snd('swing', f.pos);
        this.after(f, dur * 0.42, () => {
            const c = chest(f, 2.9).addScaledVector(fwdOf(f.yaw), 2.7);
            this.hitSphere(f, c, 2.5, fin ? { dmg: 6 * k, kb: 18, g: 0.4, ang: 0.6 } : { dmg: 3 * k, kb: 4, g: 0.02, ang: 0.2, stun: 0.36 });
            if (Math.random() < 0.7) this.fx.particle(c, fwdOf(f.yaw).multiplyScalar(10), 0.15, fin ? 1.2 : 0.7, f.el, 2.2, 0, 3);
        });
        if (fin) { f.m1CD = 0.5; f.combo = 0; f.comboT = 0; }
    }

    use(f: Fighter, i: number, A: Aim): void {
        if (f.cds[i] > 0 || f.act) return;
        const m = f.C.moves[i]; f.cds[i] = m.cd ?? 0; if (f.me && f.local) this.hooks.used?.(); m.run(this, f, A);
        if (this.net && f.local) this.sendAb(f, i, A);
    }

    ultimate(f: Fighter, A: Aim): void {
        if (f.ult < 100 || f.act) return;
        f.ult = 0; f.ultLock = this.t + 4.5; if (f.me && f.local) this.hooks.used?.(); f.C.ult.run(this, f, A);
        if (this.net && f.local) this.sendAb(f, 4, A);
        this.fx.blast(chest(f, 3), f.el, 5, 0.4); this.fx.ring(f.pos, f.el, 10, 0.5);
        this.hooks.feed([{ t: f.name, c: f.el }, { t: ' used ' }, { t: f.C.ult.icon, c: f.el }, { t: ` ${f.C.ult.name}!` }]);
        if (f.me) this.shakeAt(0.4);
    }

    private sendAb(f: Fighter, n: number, A: Aim): void {
        this.send({ k: 'ab', i: f.idx, n, c: f.combo, y: r3(f.yaw), a: { d: [r3(A.dir.x), r3(A.dir.y), r3(A.dir.z)], f: [r3(A.flat.x), r3(A.flat.z)], t: A.tgt ? A.tgt.idx : -1, p: [r2(A.point.x), r2(A.point.y), r2(A.point.z)] } });
    }

    // ---------- the stage ----------
    private collide(f: Fighter, prevY: number): void {
        const R = 1.3, H = 5.4; let ground = false;
        for (const P of this.S.plats) {
            const inside = inPlat(P, f.pos.x, f.pos.z, 0);
            if (inside && f.vel.y <= 0 && prevY >= P.top - 0.7 && f.pos.y <= P.top + 0.05) {
                if (f.stun > 0 && f.vel.y < -60) { f.vel.y = -f.vel.y * 0.35; f.pos.y = P.top + 0.05; this.fx.burst(f.pos, '#ffffff', 8, 10, 0.5, 0.4); continue; }
                f.pos.y = P.top; f.vel.y = 0; ground = true; continue;
            }
            if (P.thin || f.pos.y >= P.top - 0.7 || f.pos.y + H <= P.bot) continue;
            // ledge snap: if you're just under the edge and not tumbling, pull yourself up
            const ledge = f.pos.y > P.top - 3.8 && f.stun <= 0 && f.vel.y < 30 && !(f.act && f.act.lockVel);
            if (P.cyl) {
                const dx = f.pos.x - P.x, dz = f.pos.z - P.z, d = Math.hypot(dx, dz);
                if (d >= P.r + R || d < 0.001) continue;
                const nx = dx / d, nz = dz / d;
                if (ledge) { f.pos.set(P.x + nx * (P.r - 1.2), P.top, P.z + nz * (P.r - 1.2)); f.vel.set(0, 0, 0); ground = true; this.fx.burst(f.pos, '#ffffff', 6, 6, 0.35, 0.3); continue; }
                f.pos.x = P.x + nx * (P.r + R); f.pos.z = P.z + nz * (P.r + R);
                const vn = f.vel.x * nx + f.vel.z * nz; if (vn < 0) { f.vel.x -= vn * nx; f.vel.z -= vn * nz; }
            } else {
                const ex0 = P.x0 - R, ex1 = P.x1 + R, ez0 = P.z0 - R, ez1 = P.z1 + R;
                if (f.pos.x <= ex0 || f.pos.x >= ex1 || f.pos.z <= ez0 || f.pos.z >= ez1) continue;
                if (ledge) { f.pos.x = clamp(f.pos.x, P.x0 + 1.2, P.x1 - 1.2); f.pos.z = clamp(f.pos.z, P.z0 + 1.2, P.z1 - 1.2); f.pos.y = P.top; f.vel.set(0, 0, 0); ground = true; continue; }
                const pens: [number, number, number][] = [[f.pos.x - ex0, -1, 0], [ex1 - f.pos.x, 1, 0], [f.pos.z - ez0, 0, -1], [ez1 - f.pos.z, 0, 1]];
                pens.sort((a, b) => a[0] - b[0]);
                const [pen, nx, nz] = pens[0];
                f.pos.x += nx * pen; f.pos.z += nz * pen;
                const vn = f.vel.x * nx + f.vel.z * nz; if (vn < 0) { f.vel.x -= vn * nx; f.vel.z -= vn * nz; }
            }
        }
        if (ground && !f.ground) { f.jumps = 0; f.airDashes = 0; f.tumble = 0; if (prevY - f.pos.y > 0.3 || f.vel.y < -30) this.fx.burst(f.pos, '#ffffff', 4, 6, 0.4, 0.3); }
        f.ground = ground;
    }

    // ---------- one fighter, one tick ----------
    private tickAct(f: Fighter, dt: number): void {
        if (!f.act) return;
        f.act.t += dt;
        if (f.act.tick) f.act.tick(f, dt, f.act);
        if (f.act && f.act.t >= f.act.dur) { const e = f.act.onEnd; f.act = null; if (e) e(); }
    }

    private stepFighter(f: Fighter, I: Inp, dt: number): void {
        if (f.dead) { if (!f.out) { f.respawnT -= dt; if (f.respawnT <= 0) this.respawn(f); } return; }
        if (f.me && this.cheat.energy) { f.en = 100; f.gbreak = 0; }
        if (f.me && this.cheat.noCd) { f.cds.fill(0); f.dashCD = 0; f.m1CD = 0; }
        for (let i = 0; i < 4; i++) f.cds[i] = Math.max(0, f.cds[i] - dt);
        f.stun = Math.max(0, f.stun - dt); f.inv = Math.max(0, f.inv - dt); f.dashCD = Math.max(0, f.dashCD - dt); f.m1CD = Math.max(0, f.m1CD - dt);
        f.slowT = Math.max(0, f.slowT - dt); f.freezeT = Math.max(0, f.freezeT - dt); f.armorT = Math.max(0, f.armorT - dt); f.fadeT = Math.max(0, f.fadeT - dt);
        f.gbreak = Math.max(0, f.gbreak - dt); f.comboT = Math.max(0, f.comboT - dt); f.hitT = Math.max(0, f.hitT - dt); f.jumpCD = Math.max(0, f.jumpCD - dt); f.enFail = Math.max(0, f.enFail - dt);
        this.tickAct(f, dt);
        const free = f.stun <= 0 && f.freezeT <= 0 && this.phase === 'fight';
        f.block = free && I.block && !f.act && f.gbreak <= 0 && f.en > 0 && f.dashT <= 0 && f.ground;
        f.sprinting = free && !!I.sprint && I.wish.lengthSq() > 0.01 && !f.block && !f.act && f.en > 0;
        if (f.block) { f.en -= EN.block * dt; f.enT = 0; if (f.en <= 0) this.guardBreak(f); }
        else if (f.sprinting) { f.en = Math.max(0, f.en - EN.sprint * dt); f.enT = 0; if (f.ground && Math.random() < 0.35) this.fx.particle(f.pos.clone().add(new V(0, 0.4, 0)), new V((Math.random() - 0.5) * 4, 3, (Math.random() - 0.5) * 4), 0.35, 0.5, '#ffffff', 0.6, 0, 1); }
        f.enT += dt; if (f.enT > EN.delay && !f.block && !f.sprinting) f.en = Math.min(100, f.en + dt * (f.ground ? EN.regen : EN.airRegen));
        if (free) {
            if (I.jump) this.jump(f);
            if (I.dash) this.dash(f, I.wish);
            if (I.ult && f.ult >= 100 && !f.act) this.ultimate(f, I.aim());
            else if (I.ab >= 0 && f.cds[I.ab] <= 0 && !f.act) this.use(f, I.ab, I.aim());
            else if (I.m1) this.m1(f, I.aim());
        }
        const spd = f.C.speed * (f.slowT > 0 ? 0.55 : 1) * (f.fadeT > 0 ? 1.35 : 1) * (f.block ? 0.25 : 1) * (f.act ? f.act.mv : 1) * (f.sprinting ? 1.45 : 1) * (f.me && this.cheat.fast ? 1.6 : 1);
        if (f.dashT > 0) {
            f.dashT -= dt; f.vel.x = f.dashDir.x * 80; f.vel.z = f.dashDir.z * 80; f.vel.y = Math.max(f.vel.y, f.ground ? 0 : -2);
            if (Math.random() < 0.8) this.fx.particle(chest(f, 2.6), new V(0, 0, 0), 0.25, 0.8, f.el, 1.4, 0, 0);
            if (f.dashT <= 0) { f.vel.x *= 0.3; f.vel.z *= 0.3; }
        } else if (f.act && f.act.lockVel) { /* the move steers */ }
        else if (free) {
            const wx = I.wish.x * spd, wz = I.wish.z * spd;
            if (f.ground) { const k = 1 - Math.exp(-14 * dt); f.vel.x += (wx - f.vel.x) * k; f.vel.z += (wz - f.vel.z) * k; }
            else if (I.wish.lengthSq() > 0.01) { const dx = wx - f.vel.x, dz = wz - f.vel.z, dl = Math.hypot(dx, dz), m = Math.min(1, 60 * dt / Math.max(dl, 1e-4)); f.vel.x += dx * m; f.vel.z += dz * m; }
            else { const k = Math.exp(-1.5 * dt); f.vel.x *= k; f.vel.z *= k; }
        } else { const k = f.ground ? Math.exp(-7 * dt) : Math.exp(-0.35 * dt); f.vel.x *= k; f.vel.z *= k; }
        if (!(f.act && f.act.noGrav)) f.vel.y = Math.max(-BFALL, f.vel.y - BG * dt);
        const prevY = f.pos.y;
        f.pos.addScaledVector(f.vel, dt);
        this.collide(f, prevY);
        // facing: the player faces the camera (shift-lock style); bots face whoever they're fighting
        if (!(f.act && f.act.lockYaw)) {
            if (I.face !== undefined) f.yaw = I.face;
            else if (f.ai.face) f.yaw = angLerp(f.yaw, Math.atan2(f.ai.face.x, f.ai.face.z), Math.min(1, dt * 12));
        }
        if (f.tumble && !f.ground && Math.hypot(f.vel.x, f.vel.y, f.vel.z) > 45 && Math.random() < 0.7) this.fx.particle(chest(f, 2.5), new V(0, 0, 0), 0.6, 1.1, '#ffffff', 0.7, 0, 0);
        // blast zones
        if (f.pos.y < -70 || f.pos.y > 150 || Math.hypot(f.pos.x, f.pos.z) > this.S.R + 150) this.ko(f);
    }

    respawn(f: Fighter): void {
        const sp = this.S.spawns[(Math.random() * this.S.spawns.length) | 0];
        f.pos.set(sp[0], 24, sp[1]); f.prev.copy(f.pos); f.vel.set(0, -8, 0);
        f.dead = false; f.pct = 0; f.inv = 2.4; f.stun = 0; f.freezeT = 0; f.slowT = 0; f.en = 100; f.enT = 9; f.tumble = 0; f.ground = false; f.jumps = 1; f.act = null; f.fadeT = 0; f.armorT = 0;
        this.fx.pillar(f.pos.clone().add(new V(0, -24, 0)), f.color, 40, 2.5, 0.8, 1.4); this.snd('beep', f.pos);
        if (this.net && f.local) this.send({ k: 'rs', i: f.idx });
    }

    /** knocked out: lose a life. `net` = the fighter's own game told us (with who did it and the lives left) */
    ko(f: Fighter, net?: { by: number; st: number }): void {
        if (f.dead && !net) return;
        if (f.me && !net && this.cheat.god) { this.respawn(f); return; }   // god mode: back on the stage, no life lost
        const p = f.pos.clone(), c = new V(0, 0, 0);
        p.y = Math.max(p.y, -40);
        this.fx.blast(p, f.el, 16, 0.7, 2); this.fx.blast(p, '#ffffff', 8, 0.35, 2.5); this.fx.burst(p, f.el, 60, 55, 1.2, 0.9); this.fx.burst(p, '#ffffff', 30, 40, 0.8, 0.6);
        this.fx.koBeam(p, c, f.color);
        this.snd('ko');
        this.shakeAt(1.1);
        f.dead = true; f.stocks = net ? net.st : f.stocks - 1; f.falls++; this.cancel(f); f.act = null; f.vel.set(0, 0, 0); f.fadeT = 0;
        const killer = net ? (net.by >= 0 ? this.fighters[net.by] ?? null : null) : f.lastHit && f.lastHit !== f && this.t - f.lastHitT < KILL_WINDOW ? f.lastHit : null;
        if (this.net && !net && f.local) this.send({ k: 'ko', i: f.idx, by: killer ? killer.idx : -1, st: f.stocks });
        if (net) f.nbuf.clear();
        if (killer) killer.kos++;
        const nm = (x: Fighter): Seg => ({ t: x.name, c: x.color });
        this.hooks.feed(killer ? [nm(killer), { t: ' ' }, { t: i_ko, c: '#ff4f8b' }, { t: ' ' }, nm(f)] : [nm(f), { t: ' fell off' }]);
        if (f.stocks <= 0) { f.out = true; f.outAt = this.t; this.hooks.feed([nm(f), { t: ' is out!' }]); } else f.respawnT = 2.2;
        if (f.me) this.hooks.msg(f.stocks > 0 ? 'KO!' : 'ELIMINATED', [{ t: f.stocks > 0 ? `${f.stocks} ${f.stocks === 1 ? 'life' : 'lives'} left` : 'Spectating…' }], 1.8);
        else if (killer && killer.me) this.hooks.msg('KO!', [{ t: `You launched ${f.name}` }], 1.2);
        this.checkEnd();
    }

    /** the sim decides when one side is left */
    checkEnd(): void {
        if (this.phase !== 'fight') return;
        if (this.net && !this.hooks.isSim()) return;
        const r = decideEnd(this.fighters, this.solo);
        if (!r) return;
        this.over(r.winner, r.team);
        this.send({ k: 'end', w: r.winner, wt: r.team });
    }

    /** the sim ends the match now with `f` (and their team) winning: an admin power */
    win(f: Fighter): void {
        if (this.phase === 'over') return;
        this.over(f.idx, f.team);
        this.send({ k: 'end', w: f.idx, wt: f.team });
    }

    over(winner: number, team: number): void {
        if (this.phase === 'over') return;
        this.phase = 'over'; this.overT = 0;
        this.winner = winner >= 0 ? this.fighters[winner] ?? null : null; this.winTeam = team;
        this.hooks.msg('GAME!', [], 2.6);
    }

    // ---------- other people's fighters ----------
    private remoteStep(f: Fighter, dt: number): void {
        this.tickAct(f, dt);
        const s = this.tmp;
        if (!f.nbuf.sample(this.hooks.now(), s)) return;
        f.pos.set(s.x, s.y, s.z); f.vel.set(s.vx, s.vy, s.vz); f.yaw = s.yaw;
        f.pct = s.pct; f.stocks = s.stocks; f.ult = s.ult; f.en = s.en; f.dealt = s.dealt;
        const fl = s.fl;
        f.dead = !!(fl & FL.dead);
        if (fl & FL.out && !f.out) { f.out = true; f.outAt = this.t; }
        f.block = !!(fl & FL.block); f.fadeT = fl & FL.fade ? 1 : 0; f.freezeT = fl & FL.freeze ? 1 : 0; f.armorT = fl & FL.armor ? 1 : 0; f.inv = fl & FL.inv ? 0.5 : 0;
        f.tumble = fl & FL.tumble ? 1 : 0; f.stun = fl & FL.stun ? 0.2 : 0; f.ground = !!(fl & FL.ground); f.sprinting = !!(fl & FL.sprint);
    }

    /** a fighter as a state message */
    stateOf(f: Fighter): NetState {
        const fl = (f.dead ? FL.dead : 0) | (f.out ? FL.out : 0) | (f.block ? FL.block : 0) | (f.fadeT > 0 ? FL.fade : 0) | (f.freezeT > 0 ? FL.freeze : 0) | (f.armorT > 0 ? FL.armor : 0) |
            (f.inv > 0.2 ? FL.inv : 0) | (f.tumble ? FL.tumble : 0) | (f.stun > 0 ? FL.stun : 0) | (f.ground ? FL.ground : 0) | (f.sprinting ? FL.sprint : 0);
        return { i: f.idx, x: f.pos.x, y: f.pos.y, z: f.pos.z, vx: f.vel.x, vy: f.vel.y, vz: f.vel.z, yaw: f.yaw, pct: f.pct, stocks: f.stocks, fl, ult: f.ult, en: Math.max(0, f.en), dealt: f.dealt };
    }

    // ---------- the match ----------
    step(dt: number): void {
        for (const f of this.fighters) { f.prev.copy(f.pos); f.prevYaw = f.yaw; }
        if (this.phase === 'over') { this.overT += dt; this.slow = this.overT < 1.2 ? 0.3 : 1; } else this.slow = 1;
        if (this.hitstop > 0) { this.hitstop -= dt; return; }
        const sdt = dt * this.slow;
        this.t += sdt;
        if (this.phase === 'countdown') {
            const prev = Math.ceil(this.cd); this.cd -= dt; const n = Math.ceil(this.cd);
            if (n !== prev && n > 0 && n <= 3) { this.hooks.msg(String(n), [], 0.9); this.snd('beep'); }
            if (this.cd <= 0) { this.phase = 'fight'; this.hooks.msg('FIGHT!', [{ t: 'Knock them off the stage' }], 1.2); this.snd('go'); }
        }
        if (this.cheat.freeze && this.phase === 'fight') for (const f of this.fighters) if (f.local && !f.human && !f.me && !f.dead) f.freezeT = Math.max(f.freezeT, 0.1);
        const inputs = this.fighters.map((f) => !f.local ? null : f.me && !this.auto && this.playerInput ? this.playerInput(f) : botInput(this, f, sdt));
        this.fighters.forEach((f, i) => { const I = inputs[i]; if (I) this.stepFighter(f, I, sdt); else this.remoteStep(f, sdt); });
        // timers
        for (const t of this.timers) t.t -= sdt;
        const due = this.timers.filter((t) => t.t <= 0); this.timers = this.timers.filter((t) => t.t > 0);
        for (const t of due) if (!t.f || !t.f.dead || t.keep) t.fn();
        this.projStep(sdt);
        // fighters don't stand inside each other
        const F = this.fighters;
        for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) {
            const a = F[i], b = F[j]; if (a.dead || b.dead || a.fadeT > 0 || b.fadeT > 0) continue;
            const dx = a.pos.x - b.pos.x, dz = a.pos.z - b.pos.z, d = Math.hypot(dx, dz);
            if (d < 2.4 && d > 0.001 && Math.abs(a.pos.y - b.pos.y) < 4.5) {
                const k = (2.4 - d) * (a.local && b.local ? 0.5 : 1) / d;
                if (a.local) { a.pos.x += dx * k; a.pos.z += dz * k; }
                if (b.local) { b.pos.x -= dx * k; b.pos.z -= dz * k; }
            }
        }
    }

    // ---------- messages from the other games ----------
    /** a state frame from another game (sender clock t, our clock r) */
    gotStates(from: string, t: number, r: number, list: readonly NetState[]): void {
        for (const s of list) { const f = this.fighters[s.i]; if (f && !f.local && f.owner === from) f.nbuf.push(from, t, r, s); }
    }

    /** an event from another game */
    got(from: string, d: Record<string, Json>, sim: string | null): void {
        const F = this.fighters, num = (v: Json | undefined) => typeof v === 'number' ? v : -1;
        // news about a fighter only counts from the game that runs it; the end only from the sim
        const own = (i: number) => { const f = F[i]; return f && !f.local && f.owner === from ? f : null; };
        const now = this.hooks.now();
        // a hit or push on a fighter this game runs: only from the game that runs the attacker, on an enemy, from
        // somewhere it could reach (any distance just after an ultimate: Storm Call hits the whole stage)
        const attack = (a: Fighter | null, t: Fighter | undefined): t is Fighter => !!a && !!t && t.local && a !== t && (this.solo || a.team !== t.team) &&
            (a.pos.distanceTo(t.pos) <= NET_REACH || this.gate.ultRecent(a.idx, now));
        switch (d.k) {
            case 'ab': {
                const f = own(num(d.i)), n = num(d.n);
                if (!f || !Number.isInteger(n) || n < 0 || n > 5 || (n < 4 && !f.C.moves[n])) break;
                if (!this.gate.move(f.idx, n, n < 4 ? f.C.moves[n].cd ?? 0 : 0, now)) break;   // faster than the move's cooldown
                if (f.dead) break;
                const a = d.a as Record<string, Json>, A = this.aimIn(a);
                f.yaw = angIn(d.y); f.act = null;
                if (n === 5) { f.m1CD = 0; const c = Math.round(fin(d.c, 0, 4)); f.combo = Math.max(0, (c || 1) - 1); f.comboT = c > 1 ? 1 : 0; this.m1(f, A); }
                else if (n === 4) { f.ult = 100; this.ultimate(f, A); }
                else { f.cds[n] = 0; this.use(f, n, A); }
                break;
            }
            case 'fx': {
                const f = own(num(d.i)); if (!f || f.dead || !this.gate.fx(f.idx, now)) break;
                if (d.e === 'dash') { this.fx.burst(chest(f, 2.5), f.el, 10, 10, 0.45, 0.35); this.snd('dash', f.pos); }
                else if (d.e === 'dj') { this.fx.ring(f.pos, '#ffffff', 4, 0.3, 1.4); this.snd('jump', f.pos); }
                break;
            }
            case 'hit': {
                // the numbers are clamped to what a real move does (guard.ts); a bad direction falls back to away from the attacker
                const t = F[num(d.ti)], a = own(num(d.ai));
                if (!attack(a, t) || !a || !d.s || typeof d.s !== 'object' || Array.isArray(d.s) || !Array.isArray(d.d)) break;
                if (!this.gate.hit(a.idx, t.idx, now)) break;
                const spec = specIn(d.s as Record<string, Json>);
                spec.dir = dirIn(d.d);
                this.hit(a, t, spec, a.pos);
                break;
            }
            case 'push': {
                const t = F[num(d.ti)], a = own(num(d.ai));
                if (!attack(a, t) || !a || !Array.isArray(d.v) || !this.gate.push(a.idx, t.idx, now)) break;
                this.pushLocal(t, vecIn(d.v, PUSH_MAX_V), fin(d.st, 0, PUSH_MAX_STUN), d.add === 1);
                break;
            }
            case 'ko': {
                // a fighter's own game says it was knocked out: once a life, never gaining lives, and the KO only goes to
                // an enemy (and, when that's a fighter this game runs, only one that really hit it lately)
                const f = own(num(d.i)); if (!f || f.out || !this.gate.ko(f.idx, now)) break;
                const k = F[num(d.by)];
                const fair = !!k && k !== f && (this.solo || k.team !== f.team) && (!k.local || (f.lastHit === k && this.t - f.lastHitT < KILL_WINDOW + 1));
                this.ko(f, { by: fair ? k.idx : -1, st: Math.floor(fin(d.st, 0, f.stocks)) });
                break;
            }
            case 'rs': { const f = own(num(d.i)); if (!f) break; f.nbuf.clear(); f.dead = false; f.pct = 0; break; }
            case 'end': if (this.phase !== 'over' && (sim === null || from === sim)) this.over(num(d.w), num(d.wt)); break;
        }
    }

    private aimIn(a: Record<string, Json> | undefined): Aim {
        const arr = (v: Json | undefined, n: number) => Array.from({ length: n }, (_, k) => Array.isArray(v) ? fin(v[k], -1000, 1000) : 0);
        const d = arr(a?.d, 3), fl = arr(a?.f, 2), p = a?.p ? arr(a.p, 3) : null, t = typeof a?.t === 'number' ? a.t : -1;
        return { dir: new V(d[0], d[1], d[2]), flat: new V(fl[0], 0, fl[1]), tgt: t >= 0 ? this.fighters[t] ?? null : null, point: p ? new V(p[0], p[1], p[2]) : new V(0, 0, 0) };
    }

    /** someone left mid-match: their fighter is out */
    playerLeft(id: string): Fighter[] {
        const gone: Fighter[] = [];
        for (const f of this.fighters) if (f.human && f.owner === id && !f.out) {
            f.out = true; f.dead = true; f.stocks = 0; f.outAt = this.t; f.act = null; this.cancel(f);
            gone.push(f);
            this.hooks.feed([{ t: f.name }, { t: ' left the match' }]);
        }
        this.checkEnd();
        return gone;
    }

    /** the sim changed: the bots now run on the new sim's game (if that's me, they carry on from where they were) */
    simChanged(sim: string, mine: boolean, watching: boolean): void {
        for (const f of this.fighters) {
            if (f.human) continue;
            f.owner = sim;
            const local = mine && !watching;
            if (local && !f.local) { f.local = true; f.act = null; f.nbuf.clear(); f.ai.t = 0; f.stun = 0; f.inv = 0; if (f.dead && !f.out) f.respawnT = Math.min(f.respawnT || 2.2, 2.2); }
            else if (!local && f.local) { f.local = false; f.nbuf.clear(); }
        }
        if (mine) this.hooks.feed([{ t: 'You\'re now running this match' }]);
        this.checkEnd();
    }

    /** where a fighter's attack goes when it aims at T (with some error for bots) */
    aimAt(f: Fighter, T: Fighter | null, err = 0): Aim {
        const from = chest(f, 3.2);
        if (T) {
            const to = chest(T, 2.8).addScaledVector(T.vel, Math.min(0.25, from.distanceTo(T.pos) / 120));
            const dir = to.sub(from).normalize();
            if (err) dir.applyAxisAngle(new V(0, 1, 0), (Math.random() - 0.5) * err).normalize();
            return { dir, flat: flat(dir), tgt: T, point: T.pos.clone() };
        }
        const fw = fwdOf(f.yaw);
        return { dir: fw.clone(), flat: fw, tgt: null, point: f.pos.clone().addScaledVector(fw, 20) };
    }

    dispose(): void {
        for (const p of this.proj) { p.m.dispose(); if (p.onEnd) p.onEnd(p); }
        this.proj = []; this.timers = [];
    }
}

