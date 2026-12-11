// The dogfight itself (the old wgStep and friends), with no scene, DOM or network in it: planes, guns, lock-on,
// missiles, flares, rings, damage, kills, respawns, the score and the end. What it wants drawn, heard or sent goes
// out through `hooks`. One Dogfight runs on every screen:
//   - planes this screen simulates (`local`: mine, and the bots while I'm the sim) fly and fight here;
//   - other planes are posed by the scene from their updates; their guns are drawn here but never hit anything;
//   - a gun hit is found by the shooter's screen and applied by the target's owner (applyDamage), who announces a kill;
//   - every screen flies every missile the same way; the target's owner decides if flares fooled it and if it hit;
//   - the sim checks the score and the clock and ends the match.

import * as THREE from 'three';
import { clamp } from '../../engine/math';
import { botThink } from './bots';
import {
    INTRO, LIMIT, MIS_ACC, MIS_HIT_R, MIS_LIFE, MIS_MAX, MIS_TURN, RING_FIX, RING_OFF, RING_R, WG_BOOST, WG_BUL_LIFE, WG_BUL_V, WG_DIFF, WG_FIRE,
    WG_FLARE_CD, WG_FLARE_T, WG_GUN_DMG, WG_HIT_R, WG_HP, WG_INV, WG_LOCK_ANG, WG_LOCK_RANGE, WG_LOCK_T, WG_MIS_CD, WG_MIS_DMG, WG_R, WG_RESPAWN, type Diff,
} from './constants';
import { fly, fwd, resetPlane, type Plane } from './flight';
import type { DiffId, ModeId } from './info';
import type { ResultRow, WingsMsg } from './net';
import { v3 } from './net';
import type { MapData } from './terrain';

const V3 = THREE.Vector3;
/** a kill reported before the shooter's hit arrived still counts if the hit turns up within this (s) */
const KILL_WAIT = 3;

/** what a pilot (you, or a bot) does this step. turn + = right, pitch + = nose up, thr + = more throttle */
export interface PlaneInput { turn: number; pitch: number; thr: number; boost: boolean; fire: boolean; missile: boolean; flare: boolean }
export const NO_INPUT: PlaneInput = { turn: 0, pitch: 0, thr: 0, boost: false, fire: false, missile: false, flare: false };

export interface Bullet { p: THREE.Vector3; v: THREE.Vector3; life: number; by: Plane; check: boolean }
export interface Missile { id: string; p: THREE.Vector3; v: THREE.Vector3; by: Plane; t: Plane | null; life: number; dumb: boolean }
export interface Ring { i: number; p: THREE.Vector3; kind: 'boost' | 'fix'; rot: number; off: number }

export type FxSys = 'fire' | 'smoke';
export type WingsSound = 'gun' | 'missile' | 'flare' | 'hit' | 'hurt' | 'lockTick' | 'locked' | 'splash' | 'repair' | 'boost' | 'fight';

export interface WingsHooks {
    /** send an event to everyone else (online, not watching) */
    send?(m: WingsMsg): void;
    part?(sys: FxSys, p: THREE.Vector3, v: THREE.Vector3, life: number, col: string, grav?: number): void;
    burst?(p: THREE.Vector3, n: number, col: string | string[], spd: number, life: number, sys?: FxSys, grav?: number): void;
    explode?(p: THREE.Vector3, col: string, big: boolean): void;
    sound?(s: WingsSound, e: Plane | null, p?: THREE.Vector3): void;
    /** a message for the player at this screen */
    msg?(big: string, small: string, t: number): void;
    feed?(killer: Plane | null, victim: Plane): void;
    /** this screen's plane was hurt (camera shake) */
    shake?(a: number): void;
    /** my bullet or missile hit something */
    hitMark?(): void;
    /** the countdown ended */
    fight?(): void;
    /** the match is over (everyone) */
    over?(rows: ResultRow[], sc: [number, number]): void;
}

export interface DogfightOpts {
    map: MapData;
    mode: ModeId;
    diff: DiffId;
    /** kills to win (teams: double, for the whole team) */
    kills: number;
    limit?: number;
    isSim: () => boolean;
    /** a prefix that makes this screen's missile ids unique */
    idPrefix?: string;
    rnd?: () => number;
}

export class Dogfight {
    readonly planes: Plane[] = [];
    bullets: Bullet[] = [];
    missiles: Missile[] = [];
    readonly rings: Ring[];
    readonly map: MapData;
    readonly mode: ModeId;
    readonly diff: Diff;
    readonly diffId: DiffId;
    readonly kills: number;
    readonly limit: number;
    phase: 'intro' | 'fight' | 'over' = 'intro';
    introT = INTRO;
    /** seconds since this screen started the match */
    time = 0;
    /** seconds of fighting (the match clock) */
    clock = 0;
    /** teams: kills per team */
    score: [number, number] = [0, 0];
    /** the results, once it's over */
    result: { rows: ResultRow[]; sc: [number, number] } | null = null;
    me: Plane | null = null;
    hooks: WingsHooks = {};
    /** admin power: my plane takes no damage and bounces off the ground instead of crashing */
    god = false;
    isSim: () => boolean;
    rnd: () => number;
    private misN = 0;
    private edgeT = -99;
    private idPrefix: string;
    /**
     * Who has shot at each plane in its current life, as this screen saw it (roster indexes): a kill another screen
     * reports only counts for someone who really did. A kill reported before the hit that caused it got here waits a
     * moment in `pending` for that hit.
     */
    private hitBy = new Map<number, Set<number>>();
    private pending = new Map<number, { by: number; at: number }>();

    constructor(o: DogfightOpts) {
        this.map = o.map; this.mode = o.mode; this.diffId = o.diff; this.diff = WG_DIFF[o.diff]; this.kills = o.kills; this.limit = o.limit ?? LIMIT;
        this.isSim = o.isSim; this.rnd = o.rnd ?? Math.random; this.idPrefix = o.idPrefix ?? 'me';
        this.rings = o.map.rings.map((r, i) => ({ i, p: new V3(r.x, r.y, r.z), kind: r.kind, rot: r.rot, off: 0 }));
    }

    /** kills to win */
    get target(): number { return this.mode === 'teams' ? this.kills * 2 : this.kills; }
    height = (x: number, z: number): number => this.map.height(x, z);
    enemy(a: Plane, b: Plane): boolean { return a !== b && (this.mode === 'ffa' || a.team !== b.team); }

    add(e: Plane): Plane { this.planes.push(e); if (e.mine) this.me = e; return e; }

    // ---------- spawning ----------
    spawnAt(e: Plane): void {
        const R = this.rnd, teams = this.mode === 'teams';
        const k = e.i / Math.max(1, this.planes.length), a = k * Math.PI * 2 + R() * 0.4;
        const base = teams ? (e.team ? Math.PI : 0) + (R() - 0.5) * 1.2 : a;
        const d = WG_R * 0.72, x = Math.sin(base) * d, z = Math.cos(base) * d;
        e.pos.set(x, Math.max(this.height(x, z) + 260, 420 + R() * 200), z);
        e.yaw = Math.atan2(-x, -z) + (R() - 0.5) * 0.5;
        resetPlane(e);
        this.newLife(e.i);
        fwd(e.yaw, e.pitch, e.vel).multiplyScalar(e.speed);
    }

    // ---------- every step ----------
    /** online: everyone's clock is the server's. `el` = seconds since the countdown began. */
    syncClock(el: number): void {
        if (this.phase === 'over') return;
        if (el < INTRO) { this.phase = 'intro'; this.introT = INTRO - el; return; }
        if (this.phase === 'intro') { this.phase = 'fight'; if (el < INTRO + 0.5) this.hooks.fight?.(); }
        this.clock = el - INTRO;
    }

    step(dt: number, my: PlaneInput): void {
        if (this.phase === 'over') return;
        this.time += dt;
        if (this.phase === 'intro') { this.introT -= dt; if (this.introT <= 0) { this.phase = 'fight'; this.hooks.fight?.(); } }
        if (this.phase === 'fight') this.clock += dt;
        for (const e of this.planes) {
            if (e.left) continue;
            if (e.local) { if (this.phase === 'intro') continue; this.planeStep(e, dt, e.mine ? my : null); }   // the countdown: everyone holds position
            else this.remoteStep(e, dt);
        }
        this.shotStep(dt);
        if (this.isSim() && this.phase === 'fight' && this.clock >= this.limit) this.checkEnd();
    }

    /** fly a plane this screen simulates, and the scenery check */
    flyPlane(e: Plane, dt: number, turn: number, pitch: number, thr: number, boost: boolean): void {
        const r = fly(e, dt, turn, pitch, thr, boost, this.height);
        if (r === 'edge' && e.mine && this.time - this.edgeT > 3) { this.edgeT = this.time; this.hooks.msg?.('', 'Leaving the battle area · turning back', 1.4); }
        if (r === 'crash' && e.mine && this.god) { e.pos.y = this.height(e.pos.x, e.pos.z) + 3; e.pitch = Math.max(e.pitch, 0.35); return; }
        if (r === 'crash' && e.local) this.die(e, -1);
    }

    private planeStep(e: Plane, dt: number, inp: PlaneInput | null): void {
        const H = this.hooks;
        e.invT = Math.max(0, e.invT - dt); e.misCd = Math.max(0, e.misCd - dt); e.flareCd = Math.max(0, e.flareCd - dt); e.flaresT = Math.max(0, e.flaresT - dt);
        if (!e.alive) {
            e.respawnT -= dt;
            if (e.respawnT <= 0 && !e.left) { this.spawnAt(e); H.send?.({ k: 'r', i: e.i }); }
            return;
        }
        if (inp) {
            this.flyPlane(e, dt, inp.turn, inp.pitch, inp.thr, inp.boost);
            e.firing = inp.fire && !e.overheat && e.alive;
            if (inp.missile && e.alive && !this.fireMissile(e)) {
                if (e.misCd > 0) H.msg?.('', `Missile ready in ${Math.ceil(e.misCd)} s`, 0.9);
                else H.msg?.('', 'Lock on first: keep an enemy in the circle', 1.1);
            }
            if (inp.flare && e.alive && !this.flares(e)) H.msg?.('', `Flares ready in ${Math.ceil(e.flareCd)} s`, 0.9);
        } else if (e.bot.hold) { this.flyPlane(e, dt, 0, 0, 0, false); e.firing = false; }
        else botThink(this, e, dt);
        if (!e.alive) return;
        // lock-on: keep an enemy near your nose
        const c = this.best(e, WG_LOCK_ANG, WG_LOCK_RANGE);
        if (c && c === e.lockC) {
            const was = e.lockT; e.lockT = Math.min(1, e.lockT + dt / WG_LOCK_T);
            if (e.mine && was < 1 && e.lockT >= 1) H.sound?.('locked', e);
            else if (e.mine && e.lockT < 1 && Math.floor(e.lockT * 6) !== Math.floor(was * 6)) H.sound?.('lockTick', e);
        } else { e.lockC = c; e.lockT = 0; }
        // guns and heat
        e.fireCd -= dt;
        if (e.firing && e.fireCd <= 0) {
            e.fireCd = WG_FIRE; this.shoot(e); e.heat += 0.045;
            if (e.heat >= 1) { e.overheat = true; if (e.mine) H.msg?.('', 'Guns overheated!', 1); }
        }
        e.heat = Math.max(0, e.heat - dt * (e.firing ? 0.12 : 0.45)); if (e.overheat && e.heat < 0.35) e.overheat = false;
        this.trails(e, true);
        // rings
        for (const r of this.rings) {
            if (r.off > 0 || e.pos.distanceTo(r.p) > RING_R) continue;
            this.takeRing(r.i);
            H.send?.({ k: 'rg', r: r.i });
            if (r.kind === 'fix') { e.hp = Math.min(WG_HP, e.hp + RING_FIX); if (e.mine) { H.msg?.('', 'Repaired +40', 1.1); H.sound?.('repair', e); } }
            else { e.boost = 1; e.speed = WG_BOOST; if (e.mine) { H.msg?.('', 'Boost!', 0.8); H.sound?.('boost', e); } }
        }
    }

    /** someone else's plane (the scene posed it from its updates): its guns, flares and smoke */
    private remoteStep(e: Plane, dt: number): void {
        e.flaresT = Math.max(0, e.flaresT - dt);
        e.invT = Math.max(0, e.invT - dt);
        if (!e.alive) { e.respawnT -= dt; return; }
        if (e.firing) { e.fireCd -= dt; if (e.fireCd <= 0) { e.fireCd = WG_FIRE; this.shoot(e); } }
        this.trails(e, false);
    }

    /** flares falling, boost flame, smoke when badly hurt */
    private trails(e: Plane, local: boolean): void {
        const H = this.hooks; if (!H.part) return;
        const R = Math.random;
        if (e.flaresT > 0 && R() < (local ? 0.7 : 0.6)) {
            const v = new V3((R() - 0.5) * 60, local ? -30 - R() * 30 : -30, (R() - 0.5) * 60);
            if (local) v.sub(e.vel.clone().multiplyScalar(0.2));
            H.part('fire', e.pos.clone().add(new V3(0, -3, 0)), v, local ? 1.4 : 1.2, '#fff3b0', 25);
        }
        if (local && e.boosting && R() < 0.6) H.part('fire', e.pos.clone().addScaledVector(fwd(e.yaw, e.pitch), -9), new V3(), 0.3, '#7fd8ff');
        if (e.hp < 40 && R() < 0.5) H.part('smoke', e.pos.clone(), new V3(0, 4, 0), 1.6, '#666666');
    }

    // ---------- weapons ----------
    /** the enemy closest to a plane's nose (within ang radians and range) */
    best(e: Plane, ang: number, range: number): Plane | null {
        const f = fwd(e.yaw, e.pitch), v = new V3();
        let best: Plane | null = null, bs = Math.cos(ang);
        for (const o of this.planes) {
            if (!o.alive || o.left || !this.enemy(e, o)) continue;
            v.subVectors(o.pos, e.pos); const d = v.length(); if (d > range || d < 1) continue;
            const c = v.dot(f) / d; if (c > bs) { bs = c; best = o; }
        }
        return best;
    }

    /** a shot: two wing guns taking turns; a little aim assist toward whatever you're locked onto or near your crosshair */
    shoot(e: Plane): Bullet {
        const f = fwd(e.yaw, e.pitch), right = new V3(Math.cos(e.yaw), 0, -Math.sin(e.yaw));
        e.gunSide = -e.gunSide;
        const o = e.pos.clone().addScaledVector(f, 9).addScaledVector(right, e.gunSide * 7).add(new V3(0, -1, 0));
        const dir = f.clone();
        const t = e.lockC && e.lockC.alive ? e.lockC : this.best(e, 0.12, 1000);
        if (t) { const tt = t.pos.distanceTo(o) / WG_BUL_V, want = t.pos.clone().addScaledVector(t.vel, tt).sub(o).normalize(); if (want.dot(dir) > Math.cos(0.12)) dir.lerp(want, e.human ? 0.7 : 0.85).normalize(); }
        if (!e.human) dir.add(new V3(this.rnd() - 0.5, this.rnd() - 0.5, this.rnd() - 0.5).multiplyScalar(this.diff.aim)).normalize();
        const b: Bullet = { p: o, v: dir.multiplyScalar(WG_BUL_V).add(e.vel), life: WG_BUL_LIFE, by: e, check: e.local };
        this.bullets.push(b);
        this.hooks.sound?.('gun', e, o);
        return b;
    }

    fireMissile(e: Plane): boolean {
        if (!e.lockC || e.lockT < 1 || e.misCd > 0 || !e.alive) return false;
        e.misCd = WG_MIS_CD;
        const id = `${e.i}:${this.idPrefix}:${++this.misN}`, f = fwd(e.yaw, e.pitch);
        const p = e.pos.clone().addScaledVector(f, 8).add(new V3(0, -3, 0)), v = f.multiplyScalar(Math.max(e.speed + 60, 280));
        this.addMissile(id, e, e.lockC, p, v);
        this.noteHit(e.lockC, e.i);
        this.hooks.send?.({ k: 'm', id, i: e.i, t: e.lockC.i, p: v3(p), v: v3(v) });
        return true;
    }

    addMissile(id: string, by: Plane, t: Plane | null, p: THREE.Vector3, v: THREE.Vector3): Missile | null {
        if (this.missiles.some((m) => m.id === id)) return null;
        const m: Missile = { id, p, v, by, t, life: MIS_LIFE, dumb: false };
        this.missiles.push(m);
        this.hooks.sound?.('missile', by, p);
        return m;
    }

    flares(e: Plane): boolean {
        if (e.flareCd > 0 || !e.alive) return false;
        e.flareCd = WG_FLARE_CD; e.flaresT = WG_FLARE_T;
        if (e.local) this.hooks.send?.({ k: 'fl', i: e.i });
        this.hooks.sound?.('flare', e, e.pos);
        return true;
    }

    takeRing(i: number): void { const r = this.rings[i]; if (r) r.off = RING_OFF; }

    // ---------- damage ----------
    /** `by` hit `t`: the target's owner applies it */
    damage(t: Plane, dmg: number, by: Plane): void {
        if (!t.alive || t.invT > 0) return;
        if (t.local) this.applyDamage(t, dmg, by.i);
        else { this.noteHit(t, by.i); this.hooks.send?.({ k: 'h', t: t.i, d: dmg, by: by.i }); }
        if (by.mine) { this.hooks.hitMark?.(); this.hooks.sound?.('hit', by); }
    }

    /** damage to a plane this screen simulates */
    applyDamage(t: Plane, dmg: number, byI: number): void {
        if (!t.alive || t.invT > 0 || !t.local || (t.mine && this.god)) return;
        t.hp -= dmg; t.lastHitBy = byI;
        if (t.mine) { this.hooks.shake?.(dmg > 20 ? 1.4 : 0.35); this.hooks.sound?.('hurt', t); }
        if (t.hp <= 0) this.die(t, byI);
    }

    /** a plane this screen simulates goes down; everyone hears of it */
    die(e: Plane, byI: number): void {
        if (!e.alive) return;
        if (byI < 0 && e.lastHitBy >= 0) byI = e.lastHitBy;   // flew into a mountain while someone was shooting at you: their kill
        const p = v3(e.pos);
        this.hooks.send?.({ k: 'x', i: e.i, by: byI, p });
        this.onDeath(e.i, byI, p);
    }

    /**
     * Plane i went down (here, or on its owner's screen). `checked`: the owner's screen said so over the network, so
     * the kill only counts for an enemy this screen saw shoot at it this life (or whose hit arrives a moment later).
     */
    onDeath(i: number, byI: number, p: [number, number, number], checked = false): void {
        const e = this.planes[i]; if (!e || !e.alive) return;
        e.alive = false; e.respawnT = WG_RESPAWN; e.deaths++; e.firing = false; e.lockC = null; e.lockT = 0;
        this.hooks.explode?.(new V3(...p), e.color, true);
        const k = this.planes[byI] ?? null;
        let killer = k && this.enemy(k, e) ? k : null;
        if (killer && checked && !this.hitBy.get(i)?.has(killer.i)) { this.pending.set(i, { by: killer.i, at: this.time }); killer = null; }
        if (killer) this.credit(killer, e);
        this.hooks.feed?.(killer, e);
        if (this.isSim()) this.checkEnd();
    }

    /** a kill counts: the killer's kills and team score */
    private credit(killer: Plane, e: Plane): void {
        killer.kills++; if (this.mode === 'teams') this.score[killer.team === 1 ? 1 : 0]++;
        if (killer.mine) { this.hooks.msg?.('SPLASH ONE!', `You shot down ${e.name}`, 1.6); this.hooks.sound?.('splash', killer); }
    }

    /** `byI` shot at `t` (a hit, or a missile fired at it), as its shooter's screen said */
    noteHit(t: Plane, byI: number): void {
        let s = this.hitBy.get(t.i); if (!s) this.hitBy.set(t.i, s = new Set());
        s.add(byI);
        const w = this.pending.get(t.i), k = this.planes[byI];
        if (w && w.by === byI && k && this.phase !== 'over') {
            this.pending.delete(t.i);
            if (this.time - w.at <= KILL_WAIT) { this.credit(k, t); if (this.isSim()) this.checkEnd(); }
        }
    }

    /** a plane is back in the air: nobody has shot at this life yet */
    newLife(i: number): void { this.hitBy.delete(i); this.pending.delete(i); }

    /** plane i is back (on its owner's screen) */
    onRespawn(i: number): void {
        const e = this.planes[i]; if (!e || e.local || e.left) return;
        e.alive = true; e.hp = WG_HP; e.invT = WG_INV; e.lockC = null; e.lockT = 0; e.respawnT = 0;
        e.remote?.clear();
        this.newLife(i);
    }

    // ---------- bullets, missiles, rings ----------
    private shotStep(dt: number): void {
        const H = this.hooks, B = this.bullets;
        for (let i = B.length - 1; i >= 0; i--) {
            const b = B[i]!; b.life -= dt;
            const a = b.p.clone(); b.p.addScaledVector(b.v, dt);
            let dead = b.life <= 0 || b.p.y < this.height(b.p.x, b.p.z);
            if (!dead && b.check) {
                const t = this.bulletHit(a, b.p, b.by);
                if (t) { this.damage(t, WG_GUN_DMG, b.by); H.burst?.(b.p, 6, ['#ffd23f', '#ffffff'], 30, 0.25); dead = true; }
            }
            if (dead) { if (b.p.y < this.height(b.p.x, b.p.z) + 3 && Math.random() < 0.3) H.burst?.(b.p, 3, '#d9c7a0', 15, 0.4, 'smoke'); B.splice(i, 1); }
        }
        const M = this.missiles;
        for (let i = M.length - 1; i >= 0; i--) {
            const m = M[i]!;
            const boom = this.missileStep(m, dt, true);
            if (boom) { H.explode?.(m.p.clone(), '#ffffff', false); M.splice(i, 1); }
        }
        for (const r of this.rings) if (r.off > 0) r.off = Math.max(0, r.off - dt);
    }

    /** a bullet's step from a to b against a sphere round every enemy of its shooter: the first one hit */
    bulletHit(a: THREE.Vector3, b: THREE.Vector3, by: Plane): Plane | null {
        const ab = b.clone().sub(a), l2 = ab.lengthSq(), ap = new V3(), q = new V3();
        for (const t of this.planes) {
            if (!t.alive || t.left || !this.enemy(by, t)) continue;
            ap.subVectors(t.pos, a);
            const k = l2 > 0 ? clamp(ap.dot(ab) / l2, 0, 1) : 0;
            if (q.copy(a).addScaledVector(ab, k).distanceTo(t.pos) < WG_HIT_R) return t;
        }
        return null;
    }

    /** one step of a missile; true = it blew up. `fx` = draw its smoke (false when catching up a late launch) */
    missileStep(m: Missile, dt: number, fx: boolean): boolean {
        const H = this.hooks, t = m.t;
        m.life -= dt;
        if (!m.dumb && t && t.alive && !t.left) {
            // flares: only the target's owner rolls the dice, and tells everyone
            if (t.local && t.flaresT > 0 && m.p.distanceTo(t.pos) < 700 && this.rnd() < 0.08) {
                m.dumb = true; H.send?.({ k: 'md', id: m.id });
                if (t.mine) H.msg?.('', 'Flares worked!', 1);
            }
            if (!m.dumb) {
                const sp = m.v.length(), want = t.pos.clone().sub(m.p).normalize().multiplyScalar(sp);
                m.v.lerp(want, Math.min(1, dt * MIS_TURN)); m.v.setLength(Math.min(m.v.length() + MIS_ACC * dt, MIS_MAX));
            }
        }
        m.p.addScaledVector(m.v, dt);
        if (fx && H.part) {
            H.part('smoke', m.p.clone(), new V3((Math.random() - 0.5) * 4, 2, (Math.random() - 0.5) * 4), 1.6, '#d8d8d8');
            H.part('fire', m.p.clone(), new V3(), 0.15, '#ffb347');
        }
        let boom = m.life <= 0 || m.p.y < this.height(m.p.x, m.p.z);
        if (!boom && t && t.alive && !t.left && m.p.distanceTo(t.pos) < MIS_HIT_R) {
            boom = true;
            // the target's owner decides it hit, applies the damage and tells everyone where it blew up
            if (t.local) {
                const was = t.invT;
                this.applyDamage(t, WG_MIS_DMG, m.by.i);
                H.send?.({ k: 'mx', id: m.id, p: v3(m.p) });
                if (m.by.mine && was <= 0) { H.hitMark?.(); H.sound?.('hit', m.by); }
            }
        }
        return boom;
    }

    /** the target's owner says missile `id` blew up at p */
    missileHit(id: string, p: [number, number, number]): void {
        const k = this.missiles.findIndex((m) => m.id === id); if (k < 0) return;
        const m = this.missiles[k]!;
        this.missiles.splice(k, 1);
        this.hooks.explode?.(new V3(...p), '#ffffff', false);
        if (m.by.mine) { this.hooks.hitMark?.(); this.hooks.sound?.('hit', m.by); }
    }

    missileDumb(id: string): void { const m = this.missiles.find((x) => x.id === id); if (m) m.dumb = true; }

    /** is a live missile coming for this plane, closer than d? */
    incoming(e: Plane, d: number): boolean { return this.missiles.some((m) => m.t === e && !m.dumb && m.p.distanceTo(e.pos) < d); }

    // ---------- the end ----------
    /** sim: first to the kill target, or the time limit */
    checkEnd(): void {
        if (this.phase === 'over') return;
        const T = this.target;
        const top = this.mode === 'teams' ? Math.max(...this.score) : Math.max(0, ...this.planes.map((e) => e.kills));
        if (top >= T || this.clock >= this.limit) {
            const rows = this.rows(), sc: [number, number] = [this.score[0], this.score[1]];
            this.hooks.send?.({ k: 'over', rows, sc });
            this.finish(rows, sc);
        }
    }

    rows(): ResultRow[] { return this.planes.map((e) => [e.i, e.kills, e.deaths]); }

    /** the match is over: the sim's results (here or from the sim) */
    finish(rows: ResultRow[], sc: [number, number]): void {
        if (this.phase === 'over') return;
        this.phase = 'over';
        for (const [i, k, d] of rows) { const e = this.planes[i]; if (e) { e.kills = k; e.deaths = d; } }
        this.score = [sc[0], sc[1]];
        for (const e of this.planes) e.firing = false;
        this.result = { rows, sc };
        this.hooks.over?.(rows, sc);
    }

    /** a player left: their plane is gone */
    remove(e: Plane): void {
        e.left = true; e.alive = false; e.firing = false; e.respawnT = 1e9;
        for (const o of this.planes) if (o.lockC === e) { o.lockC = null; o.lockT = 0; }
    }

    /** I'm the sim now: fly the bots from where they were drawn */
    adopt(e: Plane): void {
        e.local = true; e.remote = null; e.bot.t = 0; e.bot.target = null; e.bot.burst = 0; e.firing = false;
        if (!e.alive && e.respawnT > WG_RESPAWN) e.respawnT = WG_RESPAWN;
    }
}

/** who won, from the results: FFA the most kills (ties share it), teams the higher score (-1 = a draw) */
export function winners(mode: ModeId, rows: readonly ResultRow[], sc: readonly [number, number]): { team: number; top: number } {
    if (mode === 'teams') return { team: sc[0] === sc[1] ? -1 : sc[0] > sc[1] ? 0 : 1, top: Math.max(sc[0], sc[1]) };
    return { team: -1, top: Math.max(0, ...rows.map((r) => r[1])) };
}

/** results sorted: most kills, then fewest deaths */
export const sortRows = (rows: readonly ResultRow[]): ResultRow[] => [...rows].sort((a, b) => b[1] - a[1] || a[2] - b[2]);
