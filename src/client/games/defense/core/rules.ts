// The match's rules after modifiers: challenges, Heat curses and the world's own rule folded into one object.

import type { ModifierDef } from './defs';

export interface Rules {
    enemyHp: number;
    enemySpeed: number;
    bossHp: number;
    cost: number;
    range: number;
    hillRange: number;
    waveCash: number;
    baseHp: number;
    noFarms: boolean;
    noControl: boolean;
    allFlying: boolean;
    slots: number;
    maxPlaced: number;
    basics: boolean;
    hillsKept: number;
    /** the reward bonus, before its cap */
    bonus: number;
}

export const BASE_RULES: Readonly<Rules> = {
    enemyHp: 1, enemySpeed: 1, bossHp: 1, cost: 1, range: 1, hillRange: 1, waveCash: 1, baseHp: 1,
    noFarms: false, noControl: false, allFlying: false, slots: 6, maxPlaced: 99, basics: false, hillsKept: 1, bonus: 0,
};

/** the most the reward bonus from modifiers can add (+150%) */
export const MAX_BONUS = 1.5;

/** fold modifiers into rules: multipliers multiply, switches switch on, limits take the tightest */
export function resolveRules(mods: readonly ModifierDef[]): Rules {
    const r: Rules = { ...BASE_RULES };
    for (const m of mods) {
        if (m.enemyHp) r.enemyHp *= m.enemyHp;
        if (m.enemySpeed) r.enemySpeed *= m.enemySpeed;
        if (m.bossHp) r.bossHp *= m.bossHp;
        if (m.cost) r.cost *= m.cost;
        if (m.range) r.range *= m.range;
        if (m.hillRange) r.hillRange *= m.hillRange;
        if (m.waveCash) r.waveCash *= m.waveCash;
        if (m.baseHp) r.baseHp *= m.baseHp;
        if (m.noFarms) r.noFarms = true;
        if (m.noControl) r.noControl = true;
        if (m.allFlying) r.allFlying = true;
        if (m.slots) r.slots = Math.min(r.slots, m.slots);
        if (m.maxPlaced) r.maxPlaced = Math.min(r.maxPlaced, m.maxPlaced);
        if (m.basics) r.basics = true;
        if (m.hillsKept !== undefined) r.hillsKept = Math.min(r.hillsKept, m.hillsKept);
        r.bonus += m.bonus;
    }
    r.bonus = Math.min(MAX_BONUS, r.bonus);
    return r;
}
