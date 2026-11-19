// Bullets and sight: hitboxes (head, body, legs; crouching shrinks them), what a shot hits first, the spread
// cone, and whether one point can see another (walls block bullets and sight; smoke and fire walls only sight).

import * as THREE from 'three';
import { clamp } from '../../engine/math';
import type { World } from '../../engine/world';
import type { Ent, Fighter, V3 } from './model';

const V = THREE.Vector3;

export function rayBox(o: V3, d: V3, mn: V3, mx: V3): number {
    let t0 = 0, t1 = Infinity;
    for (const ax of ['x', 'y', 'z'] as const) {
        if (Math.abs(d[ax]) < 1e-9) { if (o[ax] < mn[ax] || o[ax] > mx[ax]) return Infinity; continue; }
        let a = (mn[ax] - o[ax]) / d[ax], b = (mx[ax] - o[ax]) / d[ax];
        if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
        if (t0 > t1) return Infinity;
    }
    return t0;
}

const _hb: [V3, V3][] = [[new V(), new V()], [new V(), new V()], [new V(), new V()]];
/** head, body and legs as boxes (reused: read them right away) */
export function hitboxes(f: { pos: V3; crouch: boolean }): [V3, V3][] {
    const c = f.crouch, p = f.pos, hy = p.y + (c ? 3.5 : 4.68), leg = c ? 1.4 : 2.1, top = c ? 2.78 : 3.96;
    _hb[0]![0].set(p.x - 0.7, hy - 0.7, p.z - 0.7); _hb[0]![1].set(p.x + 0.7, hy + 0.7, p.z + 0.7);
    _hb[1]![0].set(p.x - 1.05, p.y + leg, p.z - 1.05); _hb[1]![1].set(p.x + 1.05, p.y + top, p.z + 1.05);
    _hb[2]![0].set(p.x - 0.9, p.y, p.z - 0.9); _hb[2]![1].set(p.x + 0.9, p.y + leg, p.z + 0.9);
    return _hb;
}

export const isEnemy = (a: Fighter | null | undefined, b: Fighter | null | undefined): boolean => !!a && !!b && a !== b && a.team !== b.team;

export interface ShotHit { t: number; who: Fighter | null; part: number; ent: Ent | null; head: boolean; point: V3 }

/** what a bullet hits first: an enemy (part 0 head, 1 body, 2 legs), a gadget or wall someone can shoot, or the world */
export function traceShot(world: World, fighters: readonly Fighter[], ents: readonly Ent[], shooter: Fighter | null, o: V3, d: V3, range: number): ShotHit {
    let best = world.rayCast(o.x, o.y, o.z, d.x, d.y, d.z, range), who: Fighter | null = null, part = 1, ent: Ent | null = null;
    for (const f of fighters) {
        if (f === shooter || f.dead || f.gone || !isEnemy(shooter, f)) continue;
        const h = hitboxes(f);
        for (let k = 0; k < 3; k++) { const t = rayBox(o, d, h[k]![0], h[k]![1]); if (t < best) { best = t; who = f; part = k; ent = null; } }
    }
    for (const e of ents) {
        if (!e.hp || e.dead || !e.box || (shooter && !isEnemy(shooter, e.owner))) continue;
        const t = rayBox(o, d, e.box[0], e.box[1]); if (t < best) { best = t; who = null; ent = e; }
    }
    return { t: best, who, part, ent, head: part === 0 && !!who, point: o.clone().addScaledVector(d, best) };
}

/** a random direction inside the spread cone round `d` (more shots land near the middle, like real spread) */
export function spreadDir(d: V3, s: number, rnd: () => number = Math.random): V3 {
    if (s <= 0) return d.clone();
    const r = s * Math.sqrt(rnd()), a = rnd() * Math.PI * 2;
    const u = Math.abs(d.y) < 0.95 ? new V(0, 1, 0).cross(d).normalize() : new V(1, 0, 0).cross(d).normalize(), v = d.clone().cross(u);
    return d.clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r).normalize();
}

/** nothing solid between a and b */
export function losClear(world: World, a: V3, b: V3): boolean {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L = Math.hypot(dx, dy, dz);
    if (L < 1e-6) return true;
    return world.rayCast(a.x, a.y, a.z, dx / L, dy / L, dz / L, L) >= L - 0.3;
}

/** a smoke (or a fire wall) is in the way */
export function smokeBlocks(ents: readonly Ent[], a: V3, b: V3): boolean {
    const d = b.clone().sub(a), L = d.length(); if (L < 0.01) return false; d.multiplyScalar(1 / L);
    for (const e of ents) {
        if (!e.smoke || e.dead) continue;
        const r = e.smoke * Math.min(1, e.grow ?? 1), oc = e.p.clone().sub(a), t = clamp(oc.dot(d), 0, L);
        if (oc.addScaledVector(d, -t).lengthSq() < r * r) return true;
    }
    return false;
}

export const canSee = (world: World, ents: readonly Ent[], a: V3, b: V3): boolean => losClear(world, a, b) && !smokeBlocks(ents, a, b);
export const eyeOf = (f: { pos: V3; crouch: boolean }): V3 => f.pos.clone().add(new V(0, f.crouch ? 3.4 : 4.6, 0));
export const chestOf = (f: { pos: V3; crouch: boolean }): V3 => f.pos.clone().add(new V(0, f.crouch ? 2.3 : 3.2, 0));
/** the way a yaw faces (yaw 0 = +z) */
export const fwdOf = (yaw: number): V3 => new V(Math.sin(yaw), 0, Math.cos(yaw));
