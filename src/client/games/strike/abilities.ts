// Abilities: the caster's game spends the charge and works out the aim, then every game builds the same effect
// from the cast data (`ab` message). Each game applies damage, blinds and slows only to the fighters it runs.
// The things abilities leave behind (thrown things, smokes, zones, gadgets, Mira's wall) are plain data in
// `sim.ents`; fx.ts draws them.

import * as THREE from 'three';
import { angLerp, clamp } from '../../engine/math';
import type { Json } from '../../../shared/protocol';
import type { Ent, Fighter, V3, ZoneKind } from './model';
import type { Strike } from './sim';
import { flashTime } from './rules';
import { chestOf, isEnemy, losClear } from './trace';
import { AGENTS, WEAPONS, type AbKey } from './weapons';

const V = THREE.Vector3;
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const RAD = 1;

export type AbilityHost = Strike;

export function abilityReady(S: Strike, f: Fighter, key: AbKey): boolean {
    const A = AGENTS[f.agent]; if (!A || !S.M.abil || f.dead || f.lockT > 0) return false;
    if (S.rd && S.rd.phase === 'end') return false;
    if (key === 'X') return f.ult >= A.ab.X.pts;
    return f.ab[key] > 0;
}

/** the caster's game: spend the charge, work out the aim, start the effect, tell everyone */
export function castAbility(S: Strike, f: Fighter, key: AbKey, eye: V3, dir: V3): boolean {
    if (!abilityReady(S, f, key)) return false;
    if (key === 'X') f.ult = 0; else f.ab[key]--;
    const id = S.newId(f), x: { p?: V3; yaw?: number } = {}, ab = f.agent + ':' + key;
    const down = new V(0, -1, 0);
    // gadgets placed where you aim: find the floor point now so everyone gets the same spot
    const aimFloor = (maxD: number) => { const t = S.rayCast(eye, dir, maxD), p = eye.clone().addScaledVector(dir, Math.max(0, t - 1.2)); const g = S.rayCast(p, down, 60); p.y -= Math.min(g, 60); return p; };
    if (ab === 'nyx:E') { const t = S.rayCast(eye, dir, 170); const p = eye.clone().addScaledVector(dir, Math.max(0, t - 2)); const g = S.rayCast(p, down, 40); p.y = Math.max(p.y - g + 4, 4); x.p = p; }
    if (ab === 'mira:Q' || ab === 'grit:Q' || ab === 'grit:E') x.p = aimFloor(key === 'E' ? 22 : 28);
    if (ab === 'grit:X') x.p = aimFloor(60);
    if (ab === 'mira:X') x.p = f.pos.clone();
    if (ab === 'mira:C') { x.p = aimFloor(16); x.yaw = Math.atan2(dir.x, dir.z); }
    if (ab === 'ember:C') { x.p = f.pos.clone(); x.yaw = Math.atan2(dir.x, dir.z); }
    // things only the caster feels
    if (ab === 'jolt:C') { f.vel.y = 82; f.body.grounded = false; f.jumped = true; }
    if (ab === 'jolt:E') { const h = new V(f.vel.x, 0, f.vel.z); if (h.lengthSq() < 4) h.set(dir.x, 0, dir.z); f.dashDir = h.normalize(); f.dashT = 0.2; }
    if (ab === 'jolt:X') f.buffT = 12;
    if (ab === 'mira:E') f.healT = 3;
    const xs: Record<string, Json> = {};
    if (x.p) { x.p.set(r2(x.p.x), r2(x.p.y), r2(x.p.z)); xs.p = [x.p.x, x.p.y, x.p.z]; }
    if (x.yaw !== undefined) { x.yaw = r3(x.yaw); xs.yaw = x.yaw; }
    const e = new V(r2(eye.x), r2(eye.y), r2(eye.z)), d = new V(r3(dir.x), r3(dir.y), r3(dir.z));
    castFx(S, f, key, eye, dir, xs, id);
    S.send({ k: 'ab', i: f.idx, key, e: [e.x, e.y, e.z], d: [d.x, d.y, d.z], x: xs, id });
    return true;
}

const add = (S: Strike, e: Ent): Ent => { e.t = 0; S.ents.push(e); return e; };

/** every game: build the effect */
export function castFx(S: Strike, f: Fighter, key: AbKey, eye: V3, dir: V3, x: Record<string, Json>, id: string): void {
    const ab = f.agent + ':' + key, col = AGENTS[f.agent].color;
    S.noteCast(f, ab);
    const P =Array.isArray(x.p) && x.p.length >= 3 ? new V(Number(x.p[0]) || 0, Number(x.p[1]) || 0, Number(x.p[2]) || 0) : null;
    const yaw = typeof x.yaw === 'number' ? x.yaw : Math.atan2(dir.x, dir.z);
    S.snd('abil', f.me ? null : f.pos);
    const throwV = (spd: number, up: number) => dir.clone().multiplyScalar(spd).add(new V(0, up, 0));
    const start = eye.clone().addScaledVector(dir, 1.6);
    const at = P ?? f.pos.clone();
    switch (ab) {
        case 'jolt:Q': proj(S, f, id, start, throwV(70, 6), { col, grav: 50, fuse: 0.55, end: (p) => flash(S, p) }); break;
        case 'jolt:X': if (!f.me) S.fx.sparks(f.pos.clone().add(new V(0, 3, 0)), col, 12, 14); break;
        case 'nyx:C': proj(S, f, id, start, throwV(55, 14), { col, grav: 90, fuse: 3, land: true, end: (p) => zone(S, f, id + 'z', p, { kind: 'slow', r: 12, life: 6, col: '#9b7bff' }) }); break;
        case 'nyx:Q': proj(S, f, id, start, throwV(58, 12), { col: '#ff7a3c', grav: 90, fuse: 3, land: true, end: (p) => zone(S, f, id + 'z', p, { kind: 'fire', r: 10, life: 6, dps: 40, col: '#a05cff', ab }) }); break;
        case 'nyx:E': smoke(S, f, id, at, 11, 15, '#5b4f7a'); break;
        case 'nyx:X': for (const o of S.fighters) if (isEnemy(f, o) && o.local) o.nearT = 8; break;
        case 'mira:C': rampart(S, f, id, at, yaw); break;
        case 'mira:Q': device(S, f, id, at, 'alarm', 8, 30); break;
        case 'mira:E': if (!f.me) S.fx.sparks(f.pos.clone().add(new V(0, 3, 0)), col, 8, 8); break;
        case 'mira:X': zone(S, f, id, at, { kind: 'heal', r: 18, life: 10, col: '#3bd97a' }); break;
        case 'hawk:C': proj(S, f, id, start, throwV(80, 8), { col, grav: 60, fuse: 1.4, bounce: 2, end: (p) => zone(S, f, id + 'z', p, { kind: 'zap', r: 9, life: 0.7, col: '#ffe14d', ab }) }); break;
        case 'hawk:Q': proj(S, f, id, start, dir.clone().multiplyScalar(55), { col: '#fff4b8', grav: 0, fuse: 1.0, end: (p) => flash(S, p) }); break;
        case 'hawk:E': proj(S, f, id, start, throwV(120, 4), { col: '#ff9f43', grav: 40, fuse: 4, stick: true, end: (p) => zone(S, f, id + 'z', p, { kind: 'scout', r: 50, life: 3, col: '#ff9f43' }) }); break;
        case 'hawk:X': zone(S, f, id, f.pos.clone(), { kind: 'sweep', r: 0, life: 4.6, col: '#ff9f43' }); break;
        case 'ember:C': {
            const fw = new V(Math.sin(yaw), 0, Math.cos(yaw)), o = at.clone().add(new V(0, 2, 0));
            for (let i = 1; i <= 7; i++) {
                const p = at.clone().addScaledVector(fw, i * 4.5);
                if (S.rayCast(o, fw, i * 4.5) < i * 4.5 - 1) break;
                zone(S, f, id + 'w' + i, p, { kind: 'fire', r: 3.2, life: 8, dps: 30, col: '#ff5a3c', wall: true, ab });
            }
            break;
        }
        case 'ember:Q': proj(S, f, id, start, throwV(58, 12), { col: '#ff5a3c', grav: 90, fuse: 3, land: true, end: (p) => zone(S, f, id + 'z', p, { kind: 'fire', r: 11, life: 6, dps: 40, col: '#ff5a3c', ab }) }); break;
        case 'ember:E': proj(S, f, id, start, throwV(60, 10), { col: '#cccccc', grav: 90, fuse: 1.6, land: true, end: (p) => smoke(S, f, id + 'z', p.clone().add(new V(0, 3, 0)), 8, 10, '#8a8d93') }); break;
        case 'ember:X': proj(S, f, id, start, throwV(90, 10), { col: '#ff8a3d', grav: 60, fuse: 3, land: true, big: true, end: (p) => { S.fx.boom(p, 10, '#ff7a3c'); S.snd('boom', p); zone(S, f, id + 'z', p, { kind: 'fire', r: 20, life: 7, dps: 45, col: '#ff7a3c', ab }); } }); break;
        case 'grit:C': proj(S, f, id, start, throwV(60, 12), { col, grav: 90, fuse: 1.2, end: (p) => zone(S, f, id + 'z', p, { kind: 'stun', r: 10, life: 0.6, col: '#5fb8ff' }) }); break;
        case 'grit:Q': device(S, f, id, at, 'mine', 6, 20); break;
        case 'grit:E': device(S, f, id, at, 'turret', 70, 120); break;
        case 'grit:X': zone(S, f, id, at, { kind: 'grid', r: 22, life: 2.5, col: '#5fb8ff' }); break;
    }
}

// ---------- the things abilities leave ----------
interface ProjOpts { col: string; grav: number; fuse: number; land?: boolean; bounce?: number; stick?: boolean; big?: boolean; end: (p: V3) => void }
function proj(S: Strike, f: Fighter, id: string, p: V3, v: V3, o: ProjOpts): Ent {
    return add(S, { id, type: 'proj', owner: f, p: p.clone(), v, t: 0, dead: false, ...o });
}

function smoke(S: Strike, f: Fighter, id: string, p: V3, r: number, life: number, col: string): Ent {
    return add(S, { id, type: 'smoke', owner: f, p: p.clone(), t: 0, dead: false, smoke: r, life, col, grow: 0 });
}

interface ZoneOpts { kind: ZoneKind; r: number; life: number; col: string; dps?: number; wall?: boolean; ab?: string }
function zone(S: Strike, f: Fighter, id: string, p: V3, o: ZoneOpts): Ent {
    const e = add(S, { id, type: 'zone', owner: f, p: p.clone(), t: 0, dead: false, acc: new Map(), pulses: 0, rings: 0, ...o });
    if (o.kind === 'fire' && o.wall) e.smoke = 3.4;
    if (o.kind === 'zap' || o.kind === 'stun') { S.fx.boom(p.clone(), o.r * 0.8, o.col); S.hooks.snd('boom', S.distVol(p) * 0.6); }
    return e;
}

/** gadgets on the floor that can be shot: alarm, mine, turret */
function device(S: Strike, f: Fighter, id: string, p: V3, kind: 'alarm' | 'mine' | 'turret', r: number, hp: number): Ent {
    const boxH = kind === 'turret' ? 2.9 : 0.7;
    return add(S, {
        id, type: 'dev', owner: f, p: p.clone(), t: 0, dead: false, kind, r, hp, maxHp: hp, cool: 0.5, life: S.M.rounds ? 9999 : 45, boxH, headYaw: 0, scanT: 0, tgt: null,
        box: [new V(p.x - 0.9, p.y, p.z - 0.9), new V(p.x + 0.9, p.y + boxH, p.z + 0.9)],
    });
}

/** Mira's wall: a real wall you can stand behind and shoot down */
function rampart(S: Strike, f: Fighter, id: string, p: V3, yaw: number): Ent {
    const L = 20, H = 9, T = 1.2, along = new V(Math.cos(yaw), 0, -Math.sin(yaw));
    // snap to the axis it's closest to, since walls are boxes
    const ax = Math.abs(along.x) > Math.abs(along.z);
    const hx = ax ? L / 2 : T / 2, hz = ax ? T / 2 : L / 2;
    const s = S.world.solid(p.x - hx, p.y, p.z - hz, p.x + hx, p.y + H, p.z + hz, null, { tag: 'rampart' });
    // pushes anyone standing inside it out to the nearer side
    for (const o of S.fighters) {
        if (!o.local || o.dead || !(o.pos.x > s.x0 - RAD && o.pos.x < s.x1 + RAD && o.pos.z > s.z0 - RAD && o.pos.z < s.z1 + RAD)) continue;
        if (ax) o.pos.z = o.pos.z < p.z ? s.z0 - RAD - 0.05 : s.z1 + RAD + 0.05;
        else o.pos.x = o.pos.x < p.x ? s.x0 - RAD - 0.05 : s.x1 + RAD + 0.05;
    }
    return add(S, { id, type: 'wall', owner: f, p: p.clone(), t: 0, dead: false, solid: s, hp: 800, maxHp: 800, life: 30, alongX: ax, box: [new V(s.x0, s.y0, s.z0), new V(s.x1, s.y1, s.z1)] });
}

export function clearEnts(S: Strike): void { for (const e of S.ents) S.removeEnt(e); S.ents = []; }

/** someone shot a gadget or a wall */
export function entDamage(S: Strike, e: Ent, n: number, by: Fighter | null): void {
    if (e.dead || !e.hp) return;
    e.hp -= n;
    if (by?.me) S.hooks.hitMark(false, false);
    if (e.hp <= 0) { S.removeEnt(e); S.fx.sparks(e.p.clone().add(new V(0, 1, 0)), '#9fe8ff', 10, 12); S.hooks.snd('boom', S.distVol(e.p) * 0.4); S.send({ k: 'entx', id: e.id }); }
}

/** a flash pops: everyone looking at it (with a clear line) can't see for a moment */
export function flash(S: Strike, p: V3): void {
    S.fx.sparks(p, '#ffffff', 14, 22); S.snd('flashPop', p); S.fx.flashLight(p);
    for (const o of S.fighters) {
        if (!o.local || o.dead) continue;
        const eye = S.eyeOf(o);
        if (eye.distanceTo(p) > 140 || !S.canSee(eye, p)) continue;
        const look = o.me ? S.camDir() : new V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), to = p.clone().sub(eye).normalize();
        const dur = flashTime(Math.acos(clamp(look.dot(to), -1, 1)));
        if (!dur) continue;
        if (o.me) { S.flashT = Math.max(S.flashT, dur); S.flashMax = S.flashT; }
        else o.blindT = Math.max(o.blindT, dur);
    }
}

/** shows an enemy to the caster's team for a while (minimap, and a marker through walls) */
export function reveal(S: Strike, o: Fighter, dur: number, by: Fighter): void {
    o.revealT = Math.max(o.revealT, dur); o.revealTeam = by.team;
    for (const b of S.bots) if (b.f.team === by.team && !b.f.dead) b.hear(o.pos);
}

const QL: import('../../engine/world').Solid[] = [];
function projStep(S: Strike, e: Ent, dt: number): void {
    const p = e.p, v = e.v!, prev = p.clone(), R = 0.4;
    v.y -= (e.grav || 0) * dt;
    p.addScaledVector(v, dt);
    let hit = false, floor = false;
    if (p.y < R) { p.y = R; floor = true; hit = true; }
    S.world.query(p.x - R, p.z - R, p.x + R, p.z + R, QL);
    for (const s of QL) {
        if (p.x < s.x0 - R || p.x > s.x1 + R || p.y < s.y0 - R || p.y > s.y1 + R || p.z < s.z0 - R || p.z > s.z1 + R) continue;
        hit = true;
        if (prev.y >= s.y1 + R - 0.01) { p.y = s.y1 + R; floor = true; }
        else if (prev.x <= s.x0 - R || prev.x >= s.x1 + R) { p.x = prev.x; v.x *= -0.45; }
        else if (prev.z <= s.z0 - R || prev.z >= s.z1 + R) { p.z = prev.z; v.z *= -0.45; }
        else { p.y = prev.y; v.y *= -0.3; }
    }
    if (floor) { v.y = Math.abs(v.y) * 0.35; v.x *= 0.6; v.z *= 0.6; }
    if (hit && e.stick) { v.set(0, 0, 0); e.grav = 0; if (!e.stuck) { e.stuck = true; e.fuse = Math.min(e.fuse!, e.t + 0.05); } }
    if (hit && e.bounce !== undefined) { e.bounce--; if (e.bounce < 0) e.fuse = Math.min(e.fuse!, e.t); }
    if (floor && e.land && Math.abs(v.y) < 6) e.fuse = Math.min(e.fuse!, e.t);
    if (e.t >= e.fuse!) { S.removeEnt(e); e.end?.(p.clone()); }
}

/** every effect, one step */
export function entsStep(S: Strike, dt: number): void {
    const ents = S.ents;
    for (let i = ents.length - 1; i >= 0; i--) {
        const e = ents[i]!;
        if (e.dead) { ents.splice(i, 1); continue; }
        e.t += dt;
        if (e.type === 'proj') { projStep(S, e, dt); continue; }
        if (e.life !== undefined && e.t > e.life && e.kind !== 'grid') { S.removeEnt(e); continue; }
        const own = e.owner;
        if (e.type === 'zone') zoneStep(S, e, dt, own);
        else if (e.type === 'dev') {
            if (e.kind === 'turret') { if (own.local) turretStep(S, e, dt); continue; }
            if (e.armed === undefined) e.armed = false;
            if (!e.armed) { if (e.t > 1.2) e.armed = true; continue; }
            if (e.trig) { e.trigT! -= dt; if (e.trigT! <= 0) { S.removeEnt(e); devBoom(S, e); } continue; }
            for (const o of S.fighters) {
                if (!o.local || o.dead || !isEnemy(own, o) || o.pos.distanceTo(e.p) > e.r!) continue;
                devTrigger(S, e, o); S.send({ k: 'trig', id: e.id, ti: o.idx });
                break;
            }
        } else if (e.type === 'smoke') e.grow = Math.min(1, (e.grow ?? 0) + dt * 1.8);
    }
}

function zoneStep(S: Strike, e: Ent, dt: number, own: Fighter): void {
    const inside = (o: Fighter, r = e.r!) => Math.hypot(o.pos.x - e.p.x, o.pos.z - e.p.z) < r && Math.abs(o.pos.y - e.p.y) < 6;
    const k = e.kind;
    if (k === 'fire' && e.t > 0.25) for (const o of S.fighters) {
        if (!o.local || o.dead || !(isEnemy(own, o) || o === own) || !inside(o, e.r! + 0.6)) continue;
        const a = (e.acc!.get(o) || 0) + e.dps! * dt * (o === own ? 0.5 : 1);
        if (a >= 8) { S.damage(o, a, own, 1, e.ab ?? ''); e.acc!.set(o, 0); } else e.acc!.set(o, a);
    }
    if (k === 'slow') for (const o of S.fighters) if (o.local && !o.dead && inside(o)) o.slowT = Math.max(o.slowT, 0.3);
    if (k === 'heal') for (const o of S.fighters) if (o.local && !o.dead && !isEnemy(own, o) && inside(o)) o.healZ = true;
    if ((k === 'zap' || k === 'stun') && !e.done) {
        e.done = true;
        for (const o of S.fighters) {
            if (!o.local || o.dead || !inside(o) || !losClear(S.world, e.p.clone().add(new V(0, 1, 0)), chestOf(o))) continue;
            if (k === 'zap' && isEnemy(own, o)) S.damage(o, 60, own, 1, e.ab ?? '');
            if (k === 'stun' && (isEnemy(own, o) || o === own)) { o.stunT = 2.5; if (o.me) S.hooks.shake(0.8); }
        }
    }
    if (k === 'scout' || k === 'sweep') {
        const due = k === 'scout' ? [0.5, 2.4] : [0, 2, 4];
        while (e.pulses! < due.length && e.t >= due[e.pulses!]!) {
            e.pulses!++; e.rings = (e.rings ?? 0) + 1;
            if (own.me || (S.me ? !isEnemy(own, S.me) : true)) S.hooks.snd('coreBeepHi', 1);
            for (const o of S.fighters) {
                if (!isEnemy(own, o) || o.dead) continue;
                if (k === 'sweep' || (o.pos.distanceTo(e.p) < e.r! && losClear(S.world, e.p, chestOf(o)))) reveal(S, o, 2.2, own);
            }
        }
    }
    if (k === 'grid' && e.t > e.life!) {
        for (const o of S.fighters) if (o.local && !o.dead && isEnemy(own, o) && inside(o)) { o.lockT = 5; if (o.me) S.hooks.center([{ t: 'LOCKED' }], [{ t: 'You can\'t move or shoot' }], 1.5); }
        S.fx.sparks(e.p.clone().add(new V(0, 2, 0)), e.col!, 20, 20); S.hooks.snd('boom', S.distVol(e.p) * 0.5);
        S.removeEnt(e);
    }
}

/** an alarm or a mine went off on someone */
export function devTrigger(S: Strike, e: Ent, o: Fighter): void {
    if (e.trig || e.dead) return;
    if (e.kind === 'alarm') {
        S.removeEnt(e); S.hooks.snd('coreBeepHi', 1); reveal(S, o, 4, e.owner);
        if (o.local) o.slowT = Math.max(o.slowT, 2.5);
        if (o.me) S.hooks.center([{ t: 'ALARM' }], [{ t: 'You were spotted and slowed' }], 1.4);
    } else if (e.kind === 'mine') { e.trig = true; e.trigT = 0.5; S.snd('nadeBeep', e.p); }
}

function devBoom(S: Strike, e: Ent): void {
    S.fx.boom(e.p.clone().add(new V(0, 1, 0)), 8, '#ff5a3c'); S.snd('boom', e.p);
    for (const o of S.fighters) if (o.local && !o.dead && isEnemy(e.owner, o) && o.pos.distanceTo(e.p) < 8.5) S.damage(o, mineDamage(o.pos.distanceTo(e.p)), e.owner, 1, 'grit:Q');
}
export const mineDamage = (d: number): number => d < 8.5 ? 70 * (1 - d / 14) : 0;

function turretStep(S: Strike, e: Ent, dt: number): void {
    e.cool! -= dt; e.scanT = (e.scanT ?? 0) - dt;
    const eye = e.p.clone().add(new V(0, 2.4, 0));
    if (e.scanT <= 0) {
        e.scanT = 0.25; e.tgt = null; let bd = e.r!;
        for (const o of S.fighters) { if (o.dead || o.gone || !isEnemy(e.owner, o)) continue; const d = o.pos.distanceTo(e.p); if (d < bd && S.canSee(eye, chestOf(o))) { bd = d; e.tgt = o; } }
    }
    const t = e.tgt; if (!t || t.dead) return;
    const to = chestOf(t).sub(eye), want = Math.atan2(to.x, to.z);
    e.headYaw = angLerp(e.headYaw ?? 0, want, Math.min(1, dt * 6));
    if (e.cool! <= 0 && Math.abs(Math.atan2(Math.sin(want - e.headYaw), Math.cos(want - e.headYaw))) < 0.2) {
        e.cool = 1 / WEAPONS.autogun!.rate;
        to.normalize();
        S.fireShot(e.owner, 'autogun', eye, to, 0.035, eye.clone().addScaledVector(to, 1.2));
    }
}

