// The bots, run by the sim. Hider bots copy a prop that's common on the map, walk to a spot next to others like it
// and keep still (and run for it sometimes when they're hit). Seeker bots wander between the places worth a look,
// notice props that look out of place or that move, chase taunts, and test-fire a real prop now and then (which
// costs them health, like everyone). Ported from the old game; the numbers are its numbers.

import * as THREE from 'three';
import type { Character } from '../../engine/character';
import { WALK } from '../../engine/constants';
import { angLerp, clamp, lerp, pick } from '../../engine/math';
import type { World } from '../../engine/world';
import { ext, wrapAng } from './geom';
import type { MapProp, PropMap } from './map';
import type { Nav, P3 } from './nav';
import { fits, propStep } from './physics';
import type { PropType } from './props';
import { DIFF, type PEnt, type PropRules } from './rules';

const V = THREE.Vector3;

export interface Brain {
    path: P3[] | null; pi: number; goal: THREE.Vector3 | null; stuckT: number; lastP: THREE.Vector3; retry: number; failT: number;
    think: number;
    // seekers
    target: BotEnt | null; tp: MapProp | null; aimT: number; lostT: number; lastSeen: THREE.Vector3 | null; testT: number; fireCd: number; wanderT: number;
    heard: { p: THREE.Vector3; t: number } | null;
    // hiders
    spot: { x: number; y: number; z: number; yaw: number; t: number } | null; settled: boolean; hpSeen: number; tauntT: number;
    shotBy: BotEnt | null; flee: THREE.Vector3 | null;
}

/** what the bots need of a player */
export interface BotEnt extends PEnt {
    ch: Character;
    pyaw: number;
    locked: boolean;
    /** seconds since it last moved */
    moveT: number;
    brain: Brain | null;
    /** where a seeker aims, up or down */
    aim: number;
}

/** what the bots need of the match */
export interface BotHost {
    readonly rules: PropRules;
    readonly ents: BotEnt[];
    readonly types: PropType[];
    readonly map: PropMap;
    readonly world: World;
    nav(): Nav;
    /** match time, for side-stepping */
    readonly time: number;
    become(e: BotEnt, t: number, yaw: number): boolean;
    taunt(e: BotEnt, s?: number, auto?: boolean): boolean;
    fire(e: BotEnt, eye: THREE.Vector3, dir: THREE.Vector3): void;
    losClear(a: THREE.Vector3, b: THREE.Vector3): boolean;
}

export function newBrain(e: BotEnt): Brain {
    return {
        path: null, pi: 0, goal: null, stuckT: 0, lastP: pos(e), retry: 0, failT: 0, think: Math.random() * 0.3,
        target: null, tp: null, aimT: 0, lostT: 0, lastSeen: null, testT: 3 + Math.random() * 8, fireCd: 0, wanderT: 0, heard: null,
        spot: null, settled: false, hpSeen: 1e9, tauntT: 14 + Math.random() * 25, shotBy: null, flee: null,
    };
}

const pos = (e: BotEnt): THREE.Vector3 => new V(e.ch.body.x, e.ch.body.y, e.ch.body.z);
/** the middle of a player (where to aim) */
export function chestOf(e: BotEnt, types: PropType[]): THREE.Vector3 {
    const T = e.prop >= 0 ? types[e.prop] : null;
    return new V(e.ch.body.x, e.ch.body.y + (T ? T.h / 2 : 3), e.ch.body.z);
}

function go(H: BotHost, e: BotEnt, dest: THREE.Vector3): boolean {
    const b = e.brain!, N = H.nav(), a = N.nodeAt(pos(e)), z = a < 0 ? -1 : N.nodeAt(dest, 6, N.comp[a]!), p = z < 0 ? null : N.path(a, z);
    if (!p) { b.path = null; b.failT = 0.7; return false; }
    const pts = N.smooth(p.map((i) => N.nodes[i]!));
    const Z = N.nodes[z]!; if (Math.hypot(Z.x - dest.x, Z.z - dest.z) < 1.6 && Math.abs(Z.y - dest.y) < 1) pts.push({ x: dest.x, y: dest.y, z: dest.z });
    b.path = pts; b.pi = 1; b.goal = dest.clone(); b.stuckT = 0; b.lastP.copy(pos(e));
    return true;
}

interface Move { wish: THREE.Vector3; jump: boolean }
const none = (): Move => ({ wish: new V(), jump: false });

function follow(H: BotHost, e: BotEnt, dt: number): Move {
    const b = e.brain!, P = pos(e), wish = new V();
    if (!b.path) return { wish, jump: false };
    let wp = b.path[b.pi];
    while (wp && Math.hypot(wp.x - P.x, wp.z - P.z) < (b.pi === b.path.length - 1 ? 0.5 : 1.2)) { b.pi++; wp = b.path[b.pi]; }
    if (!wp) { b.path = null; return { wish, jump: false }; }
    wish.set(wp.x - P.x, 0, wp.z - P.z); const L = wish.length(); if (L > 0.001) wish.multiplyScalar(Math.min(1, L / 1.2) / L);
    let jump = false;
    b.stuckT += dt;
    if (b.stuckT > 1.2) {
        if (P.distanceTo(b.lastP) < 0.8) { jump = true; b.retry++; if (b.retry > 2) { b.retry = 0; if (!b.goal || !go(H, e, b.goal)) b.path = null; } }
        else b.retry = 0;
        b.stuckT = 0; b.lastP.copy(P);
    }
    return { wish, jump };
}

/** move a bot one step (frozen while dizzy, or as a seeker while the hiders hide) */
export function botMove(H: BotHost, e: BotEnt, dt: number, m: Move): void {
    const ch = e.ch, R = H.rules, frozen = e.stunT > 0 || (e.role === 'seeker' && R.phase === 'hide') || R.phase === 'over';
    const wish = frozen ? new V() : m.wish, jump = frozen ? false : m.jump;
    if (e.prop >= 0) {
        const T = H.types[e.prop]!, [hx, hz] = ext(T, e.pyaw);
        propStep(ch.body, H.world, dt, wish.x, wish.z, jump, Math.min(hx, 0.95), Math.min(hz, 0.95), Math.min(T.h, 4.5), WALK * 0.9);
        if (wish.lengthSq() > 0.01 && !e.brain?.settled) e.pyaw = angLerp(e.pyaw, Math.atan2(wish.x, wish.z), Math.min(1, dt * 8));
        ch.yaw = e.pyaw;
    } else {
        ch.walk(dt, wish.x, wish.z, jump);
        if (wish.lengthSq() > 0.01 && !(e.brain && (e.brain.target || e.brain.tp))) ch.yaw = angLerp(ch.yaw, Math.atan2(wish.x, wish.z), Math.min(1, dt * 10));
    }
    const b = ch.body, B = H.map.bounds; b.x = clamp(b.x, B.x0, B.x1); b.z = clamp(b.z, B.z0, B.z1);
}

// ---------- hiders ----------
function hiderSpot(H: BotHost, e: BotEnt, avoid: THREE.Vector3 | null): Brain['spot'] {
    const FT = H.map.floorTypes; if (!FT.length) return null;
    const N = H.nav(), total = FT.reduce((s, o) => s + o.l.length, 0), taken = H.ents.filter((o) => o !== e && o.brain && o.brain.spot).map((o) => o.brain!.spot!);
    const a0 = N.nodeAt(pos(e));
    for (let tr = 0; tr < 40; tr++) {
        let r = Math.random() * total, ft = FT[0]!;
        for (const o of FT) { r -= o.l.length; if (r <= 0) { ft = o; break; } }
        const A = H.map.props[pick(ft.l)]!, T = H.types[ft.t]!;
        for (let k = 0; k < 6; k++) {
            const ang = Math.random() * Math.PI * 2, dist = Math.max(T.w, T.d) * 0.55 + 0.7 + Math.random() * 4;
            const x = A.x + Math.cos(ang) * dist, z = A.z + Math.sin(ang) * dist, y = A.y, yaw = A.yaw + (Math.random() < 0.6 ? 0 : ((Math.random() * 4) | 0) * Math.PI / 2);
            const [hx, hz] = ext(T, yaw, 1.02);
            if (avoid && Math.hypot(x - avoid.x, z - avoid.z) < 24) continue;
            if (taken.some((s) => Math.hypot(s.x - x, s.z - z) < 4)) continue;
            if (H.map.inStart(x, z)) continue;
            if (!fits(H.world, x, y, z, hx, hz, T.h)) continue;
            const n = N.nodeAt({ x, y, z }, 2); if (n < 0) continue;
            const Nd = N.nodes[n]!; if (Math.abs(Nd.y - y) > 0.6 || Math.hypot(Nd.x - x, Nd.z - z) > 2.4) continue;
            if (a0 < 0 || N.comp[a0] !== N.comp[n]) continue;
            return { x, y, z, yaw, t: ft.t };
        }
    }
    return null;
}

export function hiderThink(H: BotHost, e: BotEnt, dt: number): Move {
    const b = e.brain!, R = H.rules;
    if (R.phase !== 'hide' && R.phase !== 'hunt') return none();
    b.think -= dt;
    if (!b.spot && b.think <= 0) {
        b.think = 0.8;
        b.spot = hiderSpot(H, e, b.flee);
        if (b.spot) { b.flee = null; if (e.prop !== b.spot.t) { e.changeCd = 0; H.become(e, b.spot.t, e.pyaw); } e.locked = false; b.settled = false; go(H, e, new V(b.spot.x, b.spot.y, b.spot.z)); }
        else if (e.prop < 0) { e.changeCd = 0; H.become(e, H.map.fallback, 0); }
    }
    if (b.spot && !b.settled) {
        const body = e.ch.body, s = b.spot;
        if (Math.hypot(body.x - s.x, body.z - s.z) < 0.7 || (!b.path && Math.hypot(body.x - s.x, body.z - s.z) < 3)) {
            const T = H.types[e.prop >= 0 ? e.prop : s.t]!, [hx, hz] = ext(T, s.yaw);
            if (fits(H.world, s.x, s.y, s.z, hx, hz, T.h)) { body.x = s.x; body.z = s.z; }
            b.settled = true; b.path = null; e.pyaw = s.yaw; e.locked = true; body.vx = body.vz = 0;
        } else if (!b.path) { if (!go(H, e, new V(s.x, s.y, s.z))) b.spot = null; }
    }
    if (R.phase === 'hunt') {
        if (b.hpSeen > 1e8) b.hpSeen = e.hp;
        if (e.hp < b.hpSeen - 0.5) {   // got hit: maybe run for it
            b.hpSeen = e.hp;
            if (Math.random() < DIFF[R.cfg.diff].flee) { b.flee = b.shotBy ? pos(b.shotBy) : pos(e); b.spot = null; b.settled = false; b.think = 0; }
        }
        b.tauntT -= dt;
        if (b.tauntT <= 0 && b.settled) {
            b.tauntT = 16 + Math.random() * 30;
            const me = pos(e), close = H.ents.some((o) => !o.gone && o.role === 'seeker' && pos(o).distanceTo(me) < 16);
            if (!close || Math.random() < 0.15) H.taunt(e);
        }
    }
    if (b.settled) return none();
    return follow(H, e, dt);
}

// ---------- seekers ----------
/** the floor someone at height y stands on (or is just above) */
export function floorUnder(map: PropMap, y: number): number {
    let best = map.floors[0] ?? 0;
    for (const f of map.floors) if (f <= y + 1 && f > best) best = f;
    return best;
}

export function seekerThink(H: BotHost, e: BotEnt, dt: number): Move {
    const b = e.brain!, ch = e.ch, R = H.rules, D = DIFF[R.cfg.diff];
    if (R.phase !== 'hunt' || e.stunT > 0) { b.path = null; b.target = null; b.tp = null; return none(); }
    const me = pos(e), eye = me.clone().add(new V(0, 4.6, 0)), fwd = new V(Math.sin(ch.yaw), 0, Math.cos(ch.yaw));
    if (b.heard) { b.heard.t -= dt; if (b.heard.t <= 0) b.heard = null; }
    b.think -= dt; b.fireCd -= dt;
    if (b.think <= 0) {
        b.think = 0.25;
        if (b.target && (b.target.gone || b.target.role !== 'hider')) b.target = null;
        if (b.target) {
            const c = chestOf(b.target, H.types);
            if (H.losClear(eye, c)) { b.lostT = 0; b.lastSeen = c; } else { b.lostT += 0.25; if (b.lostT > 2.5) { b.target = null; if (b.lastSeen) go(H, e, b.lastSeen.clone().setY(me.y)); } }
        } else if (!b.tp) {
            for (const h of H.ents) {
                if (h.gone || h.role !== 'hider') continue;
                const T = h.prop >= 0 ? H.types[h.prop]! : null, c = chestOf(h, H.types), to = c.clone().sub(eye), dist = to.length();
                if (dist > 55) continue;
                to.y = 0; to.normalize();
                if (to.dot(fwd) < 0.35 && dist > 7) continue;
                if (!H.losClear(eye, c)) continue;
                let k = D.notice * clamp(1.25 - dist / 45, 0.12, 1) * (T ? clamp(Math.cbrt(T.w * T.h * T.d) / 2.6, 0.45, 1.6) : 8);
                if (h.moveT < 0.6) k *= 7;
                if (T && H.map.props.some((p) => p.t === h.prop && Math.hypot(p.x - h.ch.body.x, p.z - h.ch.body.z) < 9)) k *= 0.45; else if (T) k *= 1.6;
                if (b.heard && b.heard.p.distanceTo(c) < 14) k *= 3;
                if (Math.random() < k) { b.target = h; b.aimT = D.react * (0.7 + Math.random() * 0.6); b.lostT = 0; b.path = null; break; }
            }
            // now and then, test-fire a real prop that's close by (costs health, like for everyone)
            b.testT -= 0.25;
            if (!b.target && b.testT <= 0 && e.hp > 35) {
                b.testT = D.test * (0.6 + Math.random() * 0.8);
                const cand = H.map.props.filter((p) => { const c = new V(p.x, p.y + H.types[p.t]!.h / 2, p.z), to = c.sub(eye), d = to.length(); return d < 22 && d > 4 && to.setY(0).normalize().dot(fwd) > 0.6; });
                const p = cand.length ? pick(cand) : null;
                if (p && H.losClear(eye, new V(p.x, p.y + H.types[p.t]!.h / 2, p.z))) { b.tp = p; b.aimT = D.react; }
            }
        }
    }
    // aim + shoot
    const aimAt = b.target ? chestOf(b.target, H.types) : b.tp ? new V(b.tp.x, b.tp.y + H.types[b.tp.t]!.h / 2, b.tp.z) : null;
    if (aimAt) {
        const to = aimAt.clone().sub(eye), dist = to.length(), want = Math.atan2(to.x, to.z);
        ch.yaw = angLerp(ch.yaw, want, Math.min(1, dt * D.turn)); e.aim = clamp(Math.asin(clamp(to.y / dist, -1, 1)) * 0.9, -0.8, 0.8);
        b.aimT -= dt;
        if (b.aimT <= 0 && b.fireCd <= 0 && Math.abs(wrapAng(want - ch.yaw)) < 0.12) {
            b.fireCd = 0.36 + Math.random() * 0.3;
            const err = D.err * (1 + dist / 40), dir = to.normalize().add(new V((Math.random() - 0.5) * err * 2, (Math.random() - 0.5) * err * 2, (Math.random() - 0.5) * err * 2)).normalize();
            e.fireCd = 0; H.fire(e, eye, dir);
            if (b.tp) b.tp = null;
        }
        if (b.target && dist > 10) {
            if (!b.path || b.wanderT <= 0) { b.wanderT = 1; go(H, e, pos(b.target)); }
            b.wanderT -= dt;
            return follow(H, e, dt);
        }
        if (b.target) { const side = new V(Math.cos(ch.yaw), 0, -Math.sin(ch.yaw)).multiplyScalar(Math.sin(H.time * 1.3 + e.i) * 0.35); return { wish: side, jump: false }; }
        return none();
    }
    e.aim = lerp(e.aim, 0, Math.min(1, dt * 4));
    b.failT -= dt;
    if (!b.path && b.failT <= 0) {
        let dest: THREE.Vector3;
        if (b.heard && Math.random() < 0.8) dest = b.heard.p.clone().add(new V((Math.random() - 0.5) * 10, 0, (Math.random() - 0.5) * 10)).setY(floorUnder(H.map, b.heard.p.y));
        else { const q = pick(H.map.poi); dest = new V(q[0] + (Math.random() - 0.5) * 8, q[2], q[1] + (Math.random() - 0.5) * 8); }
        if (!go(H, e, dest)) return none();
    }
    return follow(H, e, dt);
}
