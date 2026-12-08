// A unit's numbers at a given upgrade level, with the player's own progress folded in (level, stars, trait,
// mastery). Worked out once when a unit is placed or upgraded, not every hit.

import type { AuraSpec, EffectSpec, PayoffSpec, Shape, UnitDef, UnitLevel } from './defs';
import { MECHANICS, mechUses, type MechSpecs, type MechUse } from './mechanics/index';

/** the player's own bonuses for one unit: from its trait and mastery perks (see meta/) */
export interface Bonuses {
    /** added to the "own" damage bucket */
    damage: number;
    /** less time between attacks (0.1 = 10% less) */
    speed: number;
    range: number;
    /** cheaper to place and upgrade */
    cost: number;
    /** farms: more income */
    income: number;
    /** more cash for kills */
    killCash: number;
    /** more damage to bosses */
    vsBoss: number;
    /** more damage to enemies under `below` of their HP */
    execute: { below: number; bonus: number } | null;
    /** a different placement cap (the Lone Star trait makes it 1) */
    cap: number | null;
}

export const NO_BONUS: Readonly<Bonuses> = { damage: 0, speed: 0, range: 0, cost: 0, income: 0, killCash: 0, vsBoss: 0, execute: null, cap: null };

/** what a player brings for one team slot */
export interface Loadout {
    unit: string;
    /** 1..50 */
    level: number;
    /** 1..5 */
    stars: number;
    awakened: boolean;
    bonus: Bonuses;
}

export const LEVEL_BONUS = 0.02;
export const STAR_BONUS = 0.04;
export const MAX_LEVEL = 50;
export const MAX_STARS = 5;

/** the multiplier a unit's level and stars give its damage */
export function growth(level: number, stars: number): number {
    return (1 + (level - 1) * LEVEL_BONUS) * (1 + (stars - 1) * STAR_BONUS);
}

/** a unit's levels, with the awakening level on the end when it's awakened */
export function levelsOf(def: UnitDef, awakened: boolean): readonly UnitLevel[] {
    return awakened && def.awaken ? [...def.levels, def.awaken] : def.levels;
}

/** the top upgrade level index this unit can reach */
export const maxLevel = (def: UnitDef, awakened: boolean): number => levelsOf(def, awakened).length - 1;

/** the plain numbers of one level, with everything carried over from the levels before */
export interface LevelStats {
    damage: number;
    cooldown: number;
    range: number;
    shape: Shape;
    hits: number;
    targets: number;
    hybrid: boolean;
    applies: EffectSpec[];
    payoffs: PayoffSpec[];
    auras: AuraSpec[];
    income: number;
    heal: number;
    /** each mechanic's spec at this level (carried over like everything else) */
    mech: MechSpecs;
}

export function levelStats(def: UnitDef, level: number, awakened = false): LevelStats {
    const ls = levelsOf(def, awakened);
    const s: LevelStats = { damage: 0, cooldown: 1, range: 10, shape: { kind: 'single' }, hits: 1, targets: 0, hybrid: false, applies: [], payoffs: [], auras: [], income: 0, heal: 0, mech: {} };
    for (let i = 0; i <= level && i < ls.length; i++) {
        const l = ls[i]!;
        if (l.damage !== undefined) s.damage = l.damage;
        if (l.cooldown !== undefined) s.cooldown = l.cooldown;
        if (l.range !== undefined) s.range = l.range;
        if (l.shape) s.shape = l.shape;
        if (l.hits !== undefined) s.hits = l.hits;
        if (l.targets !== undefined) s.targets = l.targets;
        if (l.hybrid !== undefined) s.hybrid = l.hybrid;
        if (l.applies) s.applies = l.applies;
        if (l.payoffs) s.payoffs = l.payoffs;
        if (l.auras) s.auras = l.auras;
        if (l.income !== undefined) s.income = l.income;
        if (l.heal !== undefined) s.heal = l.heal;
        for (const m of MECHANICS) {
            const v = (l as unknown as Record<string, unknown>)[m.key];
            if (v !== undefined) (s.mech as Record<string, unknown>)[m.key] = v;
        }
    }
    return s;
}

/** everything spent to reach `level` (placing and every upgrade), before discounts */
export function spentTo(def: UnitDef, level: number, awakened = false): number {
    const ls = levelsOf(def, awakened);
    let c = 0;
    for (let i = 0; i <= level && i < ls.length; i++) c += ls[i]!.cost;
    return c;
}

/** a placed unit's working numbers: its level's stats with the player's bonuses and the match's rules applied */
export interface UnitStats extends LevelStats {
    /** damage multiplier from the unit's own growth and bonuses (the "own" buckets) */
    own: number;
    hill: boolean;
    /** the mechanics in play at this level, with their specs, in priority order */
    mechs: MechUse[];
}

export function unitStats(def: UnitDef, level: number, load: Loadout, opts: { basics: boolean; range: number; hillRange: number }): UnitStats {
    const ls = levelStats(def, level, load.awakened && !opts.basics);
    const b = opts.basics ? NO_BONUS : load.bonus;
    const g = opts.basics ? 1 : growth(load.level, load.stars);
    const hill = def.terrain === 'hill';
    return {
        ...ls,
        own: g * (1 + b.damage),
        cooldown: ls.cooldown * (1 - Math.min(0.5, b.speed)),
        range: ls.range * (1 + b.range) * opts.range * (hill ? opts.hillRange : 1),
        income: ls.income * (1 + b.income),
        hill,
        hybrid: ls.hybrid || hill,
        mechs: mechUses(ls.mech),
    };
}
