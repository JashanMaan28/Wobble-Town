// Waves: what comes, when, and how tough. An act names a pool of enemies and a budget that grows each wave;
// a wave is filled up to its budget with enemies from the pool, the same way every time (seeded by act and wave).
// Acts may write their waves out instead (`script`).

import type { ActDef, EnemyDef, PoolEntry, WaveDef, WorldDef } from './defs';
import { Rng, hashSeed } from './rng';
import type { Catalog, Spawn } from './state';

/** enemy HP grows this much each wave of an act */
export const WAVE_HP_GROWTH = 1.075;
/** and this much each wave of Infinite */
export const INFINITE_HP_GROWTH = 1.11;
export const HARD_HP = 1.5;
/** a boss every this many waves in Infinite */
export const INFINITE_BOSS_EVERY = 10;

/** the HP multiplier for wave `w` (1-based) of an act */
export function waveHp(act: ActDef, w: number, hard: boolean): number {
    return act.hp * Math.pow(WAVE_HP_GROWTH, w - 1) * (hard ? HARD_HP : 1);
}

/** a boss's HP multiplier: the act's, without the growth over waves (its own HP is set for the last wave) */
export function bossHp(act: ActDef, hard: boolean): number {
    return act.hp * (hard ? HARD_HP : 1);
}

export function infiniteHp(world: WorldDef, w: number): number {
    // starts as tough as the world's last act at half way, then keeps growing
    const last = world.acts[world.acts.length - 1]!;
    return last.hp * 0.6 * Math.pow(INFINITE_HP_GROWTH, w - 1);
}

/** fill one wave from a pool up to a budget. Returns groups in the order they come. */
export function composeWave(pool: readonly PoolEntry[], budget: number, w: number, seed: number, cat: Catalog, paths: number): WaveDef {
    const rng = new Rng(seed);
    const open = pool.filter((p) => (p.from ?? 1) <= w && cat.enemy(p.enemy));
    if (!open.length) return { groups: [] };
    // the newest enemy in the pool turns up more in the wave it arrives
    const newest = Math.max(...open.map((p) => p.from ?? 1));
    const counts = new Map<string, number>();
    let left = budget, guard = 200;
    while (left > 0 && guard-- > 0) {
        const p = rng.pick(open, (e) => e.weight * ((e.from ?? 1) === newest && newest === w ? 3 : 1));
        const d = cat.enemy(p.enemy)!;
        if (d.threat > left && counts.size > 0) break;
        counts.set(d.id, (counts.get(d.id) ?? 0) + 1);
        left -= d.threat;
    }
    const groups: WaveDef['groups'] = [];
    let delay = 0, path = rng.int(Math.max(1, paths));
    for (const [enemy, count] of counts) {
        const d = cat.enemy(enemy)!;
        const gap = groupGap(d);
        groups.push({ enemy, count, gap, delay, path });
        delay += Math.min(6, count * gap * 0.5) + 1;
        path = (path + 1) % Math.max(1, paths);
    }
    return { groups };
}

/** seconds between enemies of one group: fast ones come closer together, big ones further apart */
function groupGap(d: EnemyDef): number {
    return Math.max(0.5, Math.min(3, 0.6 + d.threat * 0.35 - d.speed * 0.02));
}

/** the waves of an act wave by wave (scripted or composed) */
export function actWave(world: WorldDef, act: ActDef, w: number, cat: Catalog): WaveDef {
    if (act.script?.[w - 1]) return act.script[w - 1]!;
    const budget = act.budget[0] + act.budget[1] * (w - 1);
    const wave = composeWave(act.pool, budget, w, hashSeed(act.id, w), cat, world.map.paths.length);
    if (act.boss && w === act.waves) wave.groups.push({ enemy: act.boss, count: 1, gap: 1, delay: lastDelay(wave) + 3, path: 0 });
    return wave;
}

export function infiniteWave(world: WorldDef, w: number, cat: Catalog): WaveDef {
    const inf = world.infinite;
    const wave = composeWave(inf.pool, 5 + 0.6 * (w - 1), w, hashSeed(world.id, 'inf', w), cat, world.map.paths.length);
    if (w % INFINITE_BOSS_EVERY === 0 && inf.bosses.length) {
        const boss = inf.bosses[(w / INFINITE_BOSS_EVERY - 1) % inf.bosses.length]!;
        wave.groups.push({ enemy: boss, count: 1, gap: 1, delay: lastDelay(wave) + 3, path: 0 });
    }
    return wave;
}

function lastDelay(w: WaveDef): number {
    let d = 0;
    for (const g of w.groups) d = Math.max(d, g.delay + g.count * g.gap);
    return d;
}

/** a wave's groups as spawns starting at time `t0` */
export function toSpawns(wave: WaveDef, t0: number, hp: number, w: number, cat: Catalog, paths: number, bossMult = hp): Spawn[] {
    const out: Spawn[] = [];
    for (const g of wave.groups) {
        const d = cat.enemy(g.enemy);
        if (!d) continue;
        for (let i = 0; i < g.count; i++) {
            const boss = d.traits.includes('boss');
            out.push({ at: t0 + g.delay + i * g.gap, enemy: g.enemy, path: (g.path ?? 0) % Math.max(1, paths), hp: boss ? bossMult : hp, boss, wave: w });
        }
    }
    return out.sort((a, b) => a.at - b.at);
}
