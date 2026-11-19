// The bots (run by the sim's game): see someone in front of you and shoot them; otherwise follow the round plan
// (attackers take the Core to a site, a lurker goes the other way; defenders hold an angle and check noises);
// abilities by simple rules. Ported from the old TacBot with the same numbers.

import * as THREE from 'three';
import { angLerp, lerp, pick } from '../../engine/math';
import { abilityReady, castAbility } from './abilities';
import { cellWorld, ENTRY, HOLDS, navPath, nearestNode, PLANT, type Hold } from './maps';
import type { Fighter, V3 } from './model';
import { curWid, DIFF } from './rules';
import type { Strike } from './sim';
import { chestOf, eyeOf, isEnemy, spreadDir } from './trace';
import { AGENTS, WEAPONS, type AbKey, type Weapon } from './weapons';

const V = THREE.Vector3;
const cw = (c: readonly [number, number]) => cellWorld(c[0], c[1]);
const cellPos = (c: readonly [number, number], jit = 2.2) => { const p = cw(c); p.x += (Math.random() - 0.5) * jit * 2; p.z += (Math.random() - 0.5) * jit * 2; return p; };

/** what a bot wants this step */
export interface BotOut { wx: number; wz: number; jump: boolean }

/** what a bot should do about a target it can see, decided from plain numbers (tests) */
export function fightMove(o: { dist: number; close: boolean; sniper: boolean; pausing: boolean; strafe: number; fx: number; fz: number }): { wx: number; wz: number; moving: boolean } {
    const radial = o.close ? (o.dist > 10 ? 1 : 0) : o.dist < 12 ? -0.6 : 0;
    const moving = !o.pausing && !o.sniper;
    return { wx: (moving ? -o.fz * o.strafe : 0) + o.fx * radial, wz: (moving ? o.fx * o.strafe : 0) + o.fz * radial, moving };
}

/** should a bot pull the trigger now */
export const shouldShoot = (seeT: number, react: number, aligned: boolean, blind: boolean): boolean => seeT > react && aligned && !blind;

/** the best gun that still has ammo */
export function bestSlot(f: Pick<Fighter, 'lo' | 'mag' | 'res'>): 'primary' | 'secondary' | 'melee' {
    return f.lo.primary && f.mag.primary + f.res.primary > 0 ? 'primary' : f.lo.secondary && f.mag.secondary + f.res.secondary > 0 ? 'secondary' : 'melee';
}

export class TacBot {
    readonly D: (typeof DIFF)['normal'];
    target: Fighter | null = null;
    seeT = 0; lastSeen: V3 | null = null; lastSeenT = -99;
    path: number[] = []; repathT = 0; goal: V3 | null = null; goalKey = '';
    strafe = 1; strafeT = 0; thinkT = 0; burst = 0; pauseT = 0; stuck = 0; lastPos = new V();
    abT = 0; usedSmoke = false; usedScout = false; placed = false; scanT = 0; crouchT = 0;
    entry: V3 | null = null; pastEntry = false; plantSpot: V3 | null = null; guard: V3 | null = null; atGoal = false;
    hold: Hold | null = null;
    site: 'A' | 'B' | null = null;

    constructor(readonly S: Strike, readonly f: Fighter) {
        this.D = DIFF[S.cfg.diff] ?? DIFF.normal;
        this.reset();
    }

    reset(): void {
        this.target = null; this.seeT = 0; this.lastSeen = null; this.lastSeenT = -99; this.path = []; this.repathT = 0; this.goal = null; this.goalKey = '';
        this.strafe = Math.random() < 0.5 ? -1 : 1; this.strafeT = 0; this.thinkT = Math.random() * 0.2; this.burst = 0; this.pauseT = 0; this.stuck = 0; this.lastPos = new V();
        this.abT = 1 + Math.random() * 3; this.usedSmoke = false; this.usedScout = false; this.placed = false; this.scanT = 0; this.crouchT = 0;
        this.entry = null; this.pastEntry = false; this.plantSpot = null; this.guard = null; this.atGoal = false;
    }

    hear(p: V3): void { if (this.target) return; this.lastSeen = p.clone(); this.lastSeenT = this.S.simT; }

    private weaponTick(dt: number): void {
        const f = this.f, ws = f.ws;
        this.S.weaponTick(f, dt);
        if (ws.sinceShot > 0.35) ws.shots = Math.max(0, ws.shots - dt * 16);
        // always hold the best gun that has ammo
        const best = bestSlot(f);
        if (ws.cur !== best && ws.reloadT <= 0) { ws.cur = best; ws.switchT = 0.45; ws.shots = 0; }
    }

    private goTo(p: V3, key: string): void {
        if (this.goalKey === key && this.path.length && this.repathT > 0) return;
        const nav = this.S.nav;
        this.goal = p; this.goalKey = key; this.repathT = 4;
        this.path = navPath(nav, nearestNode(nav, this.f.pos), nearestNode(nav, p));
    }

    /** steer along the path; true when there */
    private follow(out: BotOut, dt: number): boolean {
        const f = this.f, nav = this.S.nav;
        while (this.path.length) {
            const n = nav[this.path[0]!]!.p, last = this.path.length === 1, tgt = last && this.goal ? this.goal : n;
            const dx = tgt.x - f.pos.x, dz = tgt.z - f.pos.z, d = Math.hypot(dx, dz);
            if (d < (last ? 1.5 : 3.2)) { this.path.shift(); continue; }
            out.wx = dx / d; out.wz = dz / d;
            if (!this.target) f.yaw = angLerp(f.yaw, Math.atan2(dx, dz), Math.min(1, dt * 7));
            return false;
        }
        if (this.goal) { const dx = this.goal.x - f.pos.x, dz = this.goal.z - f.pos.z, d = Math.hypot(dx, dz); if (d > 1.5) { out.wx = dx / d; out.wz = dz / d; return false; } }
        return true;
    }

    private lookAt(p: V3, dt: number, k = 5): void { const f = this.f; f.yaw = angLerp(f.yaw, Math.atan2(p.x - f.pos.x, p.z - f.pos.z), Math.min(1, dt * k)); }

    /** find someone to shoot: in front (a wide cone), in range, not behind smoke */
    private scan(): void {
        const f = this.f, S = this.S, eye = eyeOf(f);
        if (f.blindT > 0) { this.target = null; return; }
        const range = f.nearT > 0 ? 24 : 230, fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
        let best: Fighter | null = null, bd = 1e9;
        for (const o of S.fighters) {
            if (o.dead || o.gone || !isEnemy(f, o)) continue;
            const tx = o.pos.x - f.pos.x, tz = o.pos.z - f.pos.z, d = Math.hypot(tx, o.pos.y - f.pos.y, tz); if (d > range) continue;
            const inCone = (tx * fx + tz * fz) / Math.max(0.01, Math.hypot(tx, tz)) > -0.2 || d < 9 || o === this.target;
            if (!inCone) continue;
            const score = d * (o === this.target ? 0.6 : 1);
            if (score < bd && (S.canSee(eye, eyeOf(o)) || S.canSee(eye, chestOf(o)))) { bd = score; best = o; }
        }
        if (best !== this.target) { this.seeT = best && this.target === null && S.simT - this.lastSeenT < 1.5 ? this.D.react * 0.5 : 0; this.burst = 0; }
        this.target = best;
        if (best) {
            this.lastSeen = best.pos.clone(); this.lastSeenT = S.simT;
            for (const b of S.bots) if (b !== this && b.f.team === f.team && !b.f.dead && b.f.pos.distanceTo(f.pos) < 80) b.hear(best.pos);
        }
    }

    think(dt: number): BotOut {
        const f = this.f, S = this.S, ws = f.ws, out: BotOut = { wx: 0, wz: 0, jump: false };
        if (f.dead || S.over) return out;
        S.statusStep(f, dt);
        this.weaponTick(dt);
        this.thinkT -= dt; this.strafeT -= dt; this.repathT -= dt; this.abT -= dt;
        if (this.thinkT <= 0) { this.thinkT = 0.18; this.scan(); }
        ws.walk = false; f.crouch = false;
        if (f.lockT > 0) return out;
        const R = S.rd, C = S.core, w = WEAPONS[curWid(f)]!;
        // planting or defusing: keep at it unless someone's in sight
        const t = this.target && !this.target.dead ? this.target : null;
        let useHeld = false;
        if (C && R && !t) {
            if (C.state === 'carried' && C.carrier === f && R.phase === 'live' && S.siteAt(f.pos) && this.atGoal) useHeld = true;
            if (C.state === 'planted' && C.pos && S.sideOf(f) === 'def' && f.pos.distanceTo(C.pos) < 5) useHeld = true;
        }
        S.use(f, dt, useHeld);
        if (ws.useT) { if (C && C.pos) this.lookAt(C.pos, dt); return out; }
        if (t) this.fight(t, dt, out, w);
        else this.plan(dt, out);
        if (this.abT <= 0) { this.abT = 0.6 + Math.random() * 0.8; this.useAbilities(t); }
        // unstick
        this.stuck += dt;
        if (this.stuck > 0.9) {
            if (f.pos.distanceTo(this.lastPos) < 1.0 && out.wx * out.wx + out.wz * out.wz > 0.1) { out.jump = true; this.path = []; this.repathT = 0; }
            this.stuck = 0; this.lastPos.copy(f.pos);
        }
        return out;
    }

    private fight(t: Fighter, dt: number, out: BotOut, w: Weapon): void {
        const f = this.f, D = this.D, ws = f.ws, eye = eyeOf(f), S = this.S;
        this.seeT += dt;
        const dx = t.pos.x - f.pos.x, dz = t.pos.z - f.pos.z, dist = Math.hypot(dx, dz) || 1, want = Math.atan2(dx, dz);
        f.yaw = angLerp(f.yaw, want, Math.min(1, dt * D.turn * (f.stunT > 0 ? 0.5 : 1)));
        f.elev = Math.atan2((t.pos.y + 3) - (f.pos.y + 4), dist);
        const aligned = Math.abs(Math.atan2(Math.sin(want - f.yaw), Math.cos(want - f.yaw))) < 0.12;
        // strafe, then stop dead to shoot (bad bots run and gun)
        if (this.strafeT <= 0) { this.strafeT = 0.35 + Math.random() * 0.6; this.strafe = -this.strafe; this.pauseT = D === DIFF.easy ? 0 : 0.35 + Math.random() * 0.4; }
        if (this.pauseT > 0) this.pauseT -= dt;
        const close = !!(w.pellets || w.melee), sniper = !!w.scope;
        const mv = fightMove({ dist, close, sniper, pausing: this.pauseT > 0, strafe: this.strafe, fx: dx / dist, fz: dz / dist });
        out.wx = mv.wx; out.wz = mv.wz;
        if (D === DIFF.hard && !mv.moving && dist > 25) { this.crouchT -= dt; if (this.crouchT < 0) this.crouchT = Math.random() < 0.3 ? 1 : 0.5; f.crouch = this.crouchT > 0.5; }
        ws.ads = sniper && this.seeT > D.react * 0.7 ? 1 : 0;
        if (!shouldShoot(this.seeT, D.react, aligned, f.blindT > 0)) return;
        if (w.melee) { if (dist < 6.5) S.tryFire(f, eye, null, null); }
        else if (ws.cur !== 'melee' && f.mag[ws.cur] <= 0) S.startReload(f);
        else if (!mv.moving || D === DIFF.easy || close) {
            if (this.burst >= D.spray + (w.auto ? 0 : 99) && w.auto) { this.burst = 0; this.pauseT = 0; this.strafeT = 0.3; }
            const aimAt = t.pos.clone().add(new V(0, Math.random() < D.head ? (t.crouch ? 3.5 : 4.68) : (t.crouch ? 2.2 : 3.1), 0));
            const tv = Math.hypot(t.vel.x, t.vel.z), err = D.err * (tv > 6 ? 1.4 : 1) * (dist > 90 ? 1.2 : 1);
            const dir = spreadDir(aimAt.sub(eye).normalize(), err);
            if (S.tryFire(f, eye, dir, handPos(f))) this.burst++;
        }
    }

    /** no one in sight: follow the round plan */
    private plan(dt: number, out: BotOut): void {
        const f = this.f, S = this.S, R = S.rd, C = S.core, side = S.sideOf(f);
        f.elev = lerp(f.elev, 0, Math.min(1, dt * 4));
        this.atGoal = false;
        // recently heard or saw someone: go and check
        const fresh = !!this.lastSeen && S.simT - this.lastSeenT < 5;
        if (!R || S.map !== 'ridge' || !C) {
            // deathmatch-style hunting
            if (!this.path.length || this.repathT <= 0) { const goal = fresh ? this.lastSeen! : pick(S.nav.filter((n) => n.ok)).p; this.goTo(goal, 'hunt' + S.simT); }
            if (this.follow(out, dt)) this.path = [];
            if (fresh) this.lookAt(this.lastSeen!, dt, 3);
            this.reloadIdle();
            return;
        }
        if (R.phase === 'buy') { this.reloadIdle(); return; }
        let goal: V3 | null = null, key = '', watch: V3 | null = null;
        if (C.state === 'planted' && C.pos) {
            if (side === 'def') { goal = C.pos; key = 'core'; }
            else { if (!this.guard) this.guard = C.pos.clone().add(new V((Math.random() - 0.5) * 30, 0, (Math.random() - 0.5) * 30)); goal = this.guard; key = 'guard'; watch = C.pos; }
        } else if (side === 'atk') {
            if (C.state === 'dropped' && C.pos) { goal = C.pos; key = 'pick'; }
            else {
                const site = this.site || 'A', carrier = C.carrier === f;
                // walk (quietly) the last stretch
                if (!this.entry) this.entry = cw(pick(ENTRY[site]));
                if (f.pos.distanceTo(this.entry) < 12 || this.pastEntry) this.pastEntry = true;
                if (!this.pastEntry) { goal = this.entry; key = 'entry'; }
                else {
                    if (!this.plantSpot) this.plantSpot = cellPos(pick(PLANT[site]), 1.5);
                    goal = carrier ? this.plantSpot : this.plantSpot.clone().add(new V(0, 0, 10)); key = 'site'; watch = cw(site === 'A' ? [8, 4] : [23, 4]);
                }
            }
        } else {
            // defenders: hold an angle; go and check a noise
            const h = this.hold || HOLDS.M[0]!;
            if (fresh && f.pos.distanceTo(this.lastSeen!) < 60) { goal = this.lastSeen; key = 'check'; }
            else { goal = cw(h.c); key = 'hold'; watch = cw(h.w); }
        }
        if (fresh && !watch) watch = this.lastSeen;
        if (goal) {
            this.goTo(goal, key);
            const there = this.follow(out, dt);
            this.atGoal = there;
            if (key === 'check' && there) this.lastSeen = null;
            if (there && watch) { this.scanT += dt; const off = Math.sin(this.scanT * 0.8) * 0.35; this.lookAt(watch, dt, 4); f.yaw += off * dt; }
            f.ws.walk = !there && (key === 'site' || key === 'check') && this.D !== DIFF.easy && f.pos.distanceTo(goal) < 45;
        }
        this.reloadIdle();
    }

    private reloadIdle(): void {
        const f = this.f, w = WEAPONS[curWid(f)]!;
        if (!w.melee && f.ws.cur !== 'melee' && f.mag[f.ws.cur] < w.mag * 0.6 && f.ws.reloadT <= 0) this.S.startReload(f);
    }

    /** abilities by simple rules */
    private useAbilities(t: Fighter | null): void {
        const f = this.f, S = this.S, A = AGENTS[f.agent], R = S.rd, C = S.core, eye = eyeOf(f);
        if (!S.M.abil || !A || f.blindT > 0) return;
        const cast = (key: AbKey, at?: V3 | null, loft?: number): boolean => {
            if (!abilityReady(S, f, key)) return false;
            const d = at ? at.clone().sub(eye) : new V(Math.sin(f.yaw), 0, Math.cos(f.yaw));
            if (loft) d.y += Math.hypot(d.x, d.z) * loft;
            if (d.lengthSq() < 1e-6) d.set(Math.sin(f.yaw), 0, Math.cos(f.yaw));
            return castAbility(S, f, key, eye, d.normalize());
        };
        const live = !R || R.phase === 'live' || R.phase === 'planted', side = S.sideOf(f), site = this.site || S.plan?.site || 'A';
        const siteC = R ? cw(site === 'A' ? [5, 5] : [26, 5]) : null;
        const nearSite = !!siteC && f.pos.distanceTo(siteC) < 75;
        const fresh = this.lastSeen && S.simT - this.lastSeenT < 4 ? this.lastSeen : null;
        // ultimates: when there's a fight to be had
        if (f.ult >= A.ab.X.pts && (t || (nearSite && side === 'atk') || (C && C.state === 'planted'))) {
            if (f.agent === 'nyx' || f.agent === 'hawk' || f.agent === 'jolt') cast('X');
            else if (f.agent === 'mira' && (t || f.hp < 70)) cast('X');
            else if (f.agent === 'grit' && (t || fresh)) cast('X', t ? t.pos : fresh);
            else if (f.agent === 'ember' && (t || fresh)) cast('X', t ? t.pos : fresh, 0.18);
        }
        if (f.agent === 'mira' && f.hp < 55 && !t) cast('E');
        if (t) {
            const d = t.pos.distanceTo(f.pos);
            if (f.agent === 'jolt' && Math.random() < 0.3) cast(Math.random() < 0.5 ? 'E' : 'C');
            if (d > 14 && d < 60 && Math.random() < 0.45) {
                if (f.agent === 'nyx') cast('Q', t.pos, 0.25); if (f.agent === 'ember') cast('Q', t.pos, 0.25);
                if (f.agent === 'grit') cast('C', t.pos, 0.25); if (f.agent === 'hawk') cast('C', t.pos, 0.2);
            }
            return;
        }
        if (!live) return;
        // attackers: scout, smoke and flash the site on the way in
        if (side === 'atk' && nearSite && siteC) {
            if (f.agent === 'hawk' && !this.usedScout && cast('E', siteC.clone().add(new V(0, 6, 0)), 0.12)) this.usedScout = true;
            if ((f.agent === 'nyx' || f.agent === 'ember') && !this.usedSmoke) { const sp = cw(site === 'A' ? [8, 4] : [23, 4]); if (cast('E', sp.add(new V(0, 3, 0)), f.agent === 'ember' ? 0.2 : 0)) this.usedSmoke = true; }
            if ((f.agent === 'jolt' || f.agent === 'hawk') && Math.random() < 0.35) cast('Q', siteC.clone().add(new V(0, 8, 0)));
        }
        // defenders: gadgets near the spot they hold
        if (side === 'def' && this.hold && R && R.phase === 'live' && !this.placed && this.atGoal) {
            const w = cw(this.hold.w), mid = f.pos.clone().lerp(w, 0.55);
            if (f.agent === 'grit') { cast('E', mid.clone().lerp(f.pos, 0.5)); cast('Q', mid); }
            if (f.agent === 'mira') cast('Q', mid);
            this.placed = true;
        }
        if (side === 'def' && fresh && f.pos.distanceTo(fresh) < 60) {
            if (f.agent === 'mira') cast('C', f.pos.clone().lerp(fresh, 0.3));
            if (f.agent === 'nyx' && Math.random() < 0.5) cast('C', fresh, 0.25);
            if (f.agent === 'nyx' && Math.random() < 0.3) cast('E', fresh.clone().lerp(f.pos, 0.4).add(new V(0, 3, 0)));
        }
        // after the plant: burn whoever is defusing
        if (C && C.state === 'planted' && C.pos && side === 'atk' && C.defusing && f.pos.distanceTo(C.pos) < 70) { cast('Q', C.pos, 0.25); if (f.agent === 'ember') cast('X', C.pos, 0.2); }
        if (!R && Math.random() < 0.08) cast(pick(['C', 'Q', 'E'] as const), fresh, 0.2);
    }
}

/** where a fighter's gun is in the world (bot tracers start here) */
export function handPos(f: Fighter): V3 {
    const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw), rx = -Math.cos(f.yaw), rz = Math.sin(f.yaw);
    return f.pos.clone().add(new V(fx * 2.6 + rx * 1.2, (f.crouch ? 2.9 : 4.0) + f.elev * 2, fz * 2.6 + rz * 1.2));
}
