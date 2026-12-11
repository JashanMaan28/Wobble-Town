// The wild things: Fluffs (puffball critters that wander the grass by day and drop fluff when bonked) and
// Gloomies (dark jelly blobs with glowing eyes that come out at night and in deep caves, hop after you, and melt
// in the sunshine). Their thinking and spawning; pure apart from the grid. Whoever simulates the match runs them.

import { B, BLOCKS, I } from './blocks';
import { step, newBody, type Body, type Vec } from './physics';
import { SEA, type Grid } from './world';

export type MobKind = 'fluff' | 'gloomy';
export interface MobInfo { hp: number; w: number; h: number; speed: number }
export const MOB: Record<MobKind, MobInfo> = {
    fluff: { hp: 8, w: 0.36, h: 0.95, speed: 0.5 },
    gloomy: { hp: 14, w: 0.42, h: 1.0, speed: 0.82 },
};
/** what a Gloomy's bite takes off */
export const BITE = 3;
export const FLUFF_COLS = ['#fff6e6', '#ff9ccf', '#8ff0c4', '#8cc8ff'] as const;
const FLUFF_WOOL = [B.WOOL_W, B.WOOL_P, B.WOOL_M, B.WOOL_S] as const;

export interface Mob {
    id: number; kind: MobKind;
    /** fluff colour, 0-3 */
    col: number;
    body: Body; yaw: number; hp: number;
    /** time until it picks a new thing to do */
    think: number;
    /** where it's walking (radians) and whether it is */
    dir: number; walk: boolean;
    /** running away (fluffs) */
    flee: number;
    /** red flash after a hit */
    hurtT: number;
    /** melting in the sun (gloomies) */
    melt: number;
    /** the age, for hopping and wobbling */
    t: number;
}

export function newMob(id: number, kind: MobKind, x: number, y: number, z: number, col = 0): Mob {
    const M = MOB[kind];
    return { id, kind, col, body: newBody(x, y, z, M.w, M.h), yaw: 0, hp: M.hp, think: 0, dir: 0, walk: false, flee: 0, hurtT: 0, melt: 0, t: 0 };
}

/** what bonking one to bits gives */
export function lootOf(m: Mob, roll: number): [number, number][] {
    return m.kind === 'fluff' ? [[FLUFF_WOOL[m.col] ?? B.WOOL_W, 1 + (roll > 0.6 ? 1 : 0)]] : [[I.GOO, 1 + (roll > 0.5 ? 1 : 0)]];
}

/** one step of thinking and moving. `players`: everyone's feet; `day`: is the sun up */
export function mobStep(g: Grid, m: Mob, dt: number, players: readonly Vec[], day: boolean, rnd: () => number): void {
    const M = MOB[m.kind], p = m.body.pos;
    m.t += dt; if (m.hurtT > 0) m.hurtT -= dt; if (m.flee > 0) m.flee -= dt;
    m.think -= dt;
    let target: Vec | null = null, best = 22;
    if (m.kind === 'gloomy') for (const q of players) { const d = Math.hypot(q.x - p.x, q.z - p.z, (q.y - p.y) * 2); if (d < best) { best = d; target = q; } }
    if (m.kind === 'gloomy' && target) {
        m.dir = Math.atan2(target.x - p.x, target.z - p.z); m.walk = best > 0.9;
    } else if (m.flee <= 0 && m.think <= 0) {
        m.think = 1.5 + rnd() * 3.5;
        m.walk = rnd() < 0.6; m.dir = rnd() * Math.PI * 2;
    }
    const spd = M.speed * (m.flee > 0 ? 2.2 : 1) * (m.walk || m.flee > 0 ? 1 : 0);
    const wx = Math.sin(m.dir), wz = Math.cos(m.dir);
    // stay out of the sea (fluffs) and hop over steps
    const ahead = g.get(Math.floor(p.x + Math.sin(m.dir) * 0.8), Math.floor(p.y), Math.floor(p.z + Math.cos(m.dir) * 0.8));
    const aheadUp = g.get(Math.floor(p.x + Math.sin(m.dir) * 0.8), Math.floor(p.y + 1), Math.floor(p.z + Math.cos(m.dir) * 0.8));
    const below = g.get(Math.floor(p.x + Math.sin(m.dir) * 0.9), Math.floor(p.y - 1), Math.floor(p.z + Math.cos(m.dir) * 0.9));
    if (m.kind === 'fluff' && (below === B.WATER || (!below && p.y < SEA + 3)) && m.flee <= 0) { m.dir += Math.PI; m.think = 1; }
    const blocked = !!ahead && !!BLOCKS[ahead]?.solid && !BLOCKS[aheadUp]?.solid;
    const hop = m.kind === 'gloomy' ? (m.walk && m.body.grounded && (blocked || rnd() < dt * 1.5)) : blocked && (m.walk || m.flee > 0);
    step(g, m.body, dt, { wx, wz, jump: hop || m.body.inWater, sneak: false, sprint: false, fly: false, down: false, speed: spd });
    if (spd > 0) { let d = m.dir - m.yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; m.yaw += d * Math.min(1, dt * 8); }
    // gloomies melt in the sun
    if (m.kind === 'gloomy' && day && g.sky(Math.floor(p.x), Math.floor(p.y + 0.5), Math.floor(p.z))) { m.melt += dt; m.hp -= dt * 3; }
    if (p.y < -10) m.hp = 0;
}

/** a hit from someone standing at (fx, fz): knock it back, flash, make a fluff run */
export function hitMob(m: Mob, dmg: number, fx: number, fz: number): void {
    m.hp -= dmg; m.hurtT = 0.35;
    const a = Math.atan2(m.body.pos.x - fx, m.body.pos.z - fz);
    m.body.vel.x = Math.sin(a) * 6; m.body.vel.z = Math.cos(a) * 6; m.body.vel.y = 5; m.body.grounded = false;
    if (m.kind === 'fluff') { m.flee = 3.5; m.dir = a; m.walk = true; }
}

const MAX_FLUFF = 10, MAX_GLOOMY = 8;

/** sometimes a new one turns up near someone: fluffs on grass in the open, gloomies in the dark (at night, or deep underground) */
export function spawnStep(g: Grid, mobs: Mob[], players: readonly Vec[], day: boolean, dt: number, rnd: () => number, nextId: () => number): Mob | null {
    if (!players.length || rnd() > dt * 0.8) return null;
    const near = (kind: MobKind) => mobs.filter((m) => m.kind === kind).length;
    const p = players[Math.floor(rnd() * players.length)]!;
    const a = rnd() * Math.PI * 2, r = 14 + rnd() * 18;
    const i = Math.floor(p.x + Math.cos(a) * r), k = Math.floor(p.z + Math.sin(a) * r);
    if (i < 2 || k < 2 || i >= g.W - 2 || k >= g.W - 2) return null;
    const wantGloomy = !day || (p.y < 30 && rnd() < 0.3);
    if (wantGloomy && near('gloomy') < MAX_GLOOMY) {
        // in the open at night, or in a cave pocket near someone who's underground
        if (!day) {
            const j = g.ground(i, k); if (j < 0 || g.get(i, j + 1, k) || g.get(i, j + 2, k)) return null;
            return newMob(nextId(), 'gloomy', i + 0.5, j + 1, k + 0.5);
        }
        const j0 = Math.floor(p.y) + Math.floor((rnd() - 0.5) * 10);
        for (let j = j0; j > 2 && j > j0 - 8; j--) {
            if (BLOCKS[g.get(i, j - 1, k)]?.solid && !g.get(i, j, k) && !g.get(i, j + 1, k) && !g.sky(i, j, k)) return newMob(nextId(), 'gloomy', i + 0.5, j, k + 0.5);
        }
        return null;
    }
    if (day && near('fluff') < MAX_FLUFF) {
        const j = g.ground(i, k);
        if (j < 0 || g.get(i, j, k) !== B.GRASS || BLOCKS[g.get(i, j + 1, k)]?.solid) return null;
        return newMob(nextId(), 'fluff', i + 0.5, j + 1, k + 0.5, Math.floor(rnd() * 4));
    }
    return null;
}

/** far from everyone: gone */
export const tooFar = (m: Mob, players: readonly Vec[]): boolean => !players.some((q) => Math.hypot(q.x - m.body.pos.x, q.z - m.body.pos.z) < 72);
