// A unit's power rating: how much it does for the cash it costs, at full upgrade. Used to price units against
// their rarity's budget (content.test.ts) and shown in docs/balance.md. A model, not a simulation: the
// balance bot (autoplayer.ts) checks the real thing.

import type { EffectSpec, PayoffSpec, Rarity, Shape, UnitDef } from '../core/defs';
import { CURVE_ORDER } from '../core/curve';
import { levelStats, maxLevel, spentTo } from '../core/stats';

/** damage per second per cash a Rare is meant to give at full upgrade; the other rarities are multiples */
export const BASE_POWER = 0.03;
export const BUDGET: Record<Rarity, number> = { rare: 1, epic: 1.25, legendary: 1.55, mythic: 1.9 };
/** how far from its budget a unit may be */
export const BUDGET_SLACK = 0.1;

/** how many enemies a shape tends to reach */
export function areaFactor(shape: Shape, targets: number): number {
    switch (shape.kind) {
        case 'single': return 1;
        case 'circle': return 1 + shape.radius * 0.22;
        case 'cone': return 1 + shape.angle / 45;
        case 'line': return 1.7;
        case 'full': return targets > 0 ? targets * 0.85 : 3;
        // a graph sweeps the road: the wigglier the function, the more of the road it crosses
        case 'curve': return 1.15 + CURVE_ORDER.indexOf(shape.fn) * 0.14 + shape.width * 0.25;
    }
}

/**
 * The value of an effect, as a share of the unit's own damage. Set-ups are priced high because most of
 * their worth goes to the partners that pay them off; damage over time is priced at the rate it adds
 * while the unit keeps it topped up (`cooldown` seconds between attacks).
 */
export function effectValue(fx: EffectSpec, cooldown: number): number {
    const often = 1 / Math.max(1, fx.every ?? 1);
    const dot = (mult: number, dur: number): number => Math.min(mult, (mult / dur) * cooldown * often);
    switch (fx.kind) {
        case 'chill': return (0.6 + fx.slow * 2 + (fx.freezeDur * 0.6) / Math.max(1, fx.freezeAt - 1)) * often;
        case 'stun': return (0.3 + fx.dur * 0.6) * often;
        case 'knockback': return fx.dist * 0.12 * often;
        case 'burn': return dot(fx.mult, fx.dur);
        case 'bleed': return dot(fx.mult, fx.dur) + 0.1 * often;
        case 'shock': return 0.2 * often;
        case 'armorBreak': return fx.amount * 2 * often;
        case 'voidMark': return fx.amount * 2.5 * often;
    }
}

/** pay-offs are priced at the uptime of their condition when the unit plays alone */
export function payoffValue(p: PayoffSpec): number {
    switch (p.kind) {
        case 'vsState': return p.bonus * 0.35;
        case 'vsTrait': return p.bonus * (p.trait === 'boss' ? 0.3 : 0.25);
        case 'detonate': return p.bonus * 0.45 * (1 + p.arcs * 0.5);
    }
}

export interface PowerReport { dps: number; cost: number; rating: number; budget: number; ratio: number }

/** a damage unit's rating at its top level, against its rarity's budget */
export function power(def: UnitDef, awakened = false): PowerReport {
    const top = maxLevel(def, awakened);
    const s = levelStats(def, top, awakened);
    const cost = spentTo(def, top, awakened);
    let extra = s.hybrid && def.terrain !== 'hill' ? 0.1 : 0;
    for (const fx of s.applies) extra += effectValue(fx, s.cooldown);
    for (const p of s.payoffs) extra += payoffValue(p);
    for (const a of s.auras) {
        if (a.kind === 'buff') extra += ((a.damage ?? 0) + (a.speed ?? 0)) * 5;
        else if (a.kind === 'burnAmp') extra += a.amount * 3;
        else extra += a.amount * 2;
    }
    if (s.heal) extra += s.heal * 0.02;
    // a dozer naps `chance` of its attacks for `dur` s: on average each attack takes cooldown + chance × dur
    const nap = s.sleep ? s.sleep.chance * s.sleep.dur : 0;
    const dps = (s.damage * s.hits * areaFactor(s.shape, s.targets)) / (s.cooldown + nap);
    const range = Math.pow(s.range / 12, 0.35);
    const cap = Math.pow(def.cap / 3, 0.15);
    const rating = (dps * range * (1 + extra) * cap) / cost;
    const budget = BASE_POWER * BUDGET[def.rarity];
    return { dps, cost, rating, budget, ratio: rating / budget };
}

/** a farm's payback in waves for each level: the extra cost over the extra income */
export function payback(def: UnitDef, awakened = false): number[] {
    const out: number[] = [];
    let prevIncome = 0;
    for (let i = 0; i <= maxLevel(def, awakened); i++) {
        const s = levelStats(def, i, awakened);
        const cost = (awakened && i === def.levels.length ? def.awaken! : def.levels[i]!).cost;
        out.push(cost / Math.max(1, s.income - prevIncome));
        prevIncome = s.income;
    }
    return out;
}

/** how much of a stash unit's cost is priced as damage; the rest buys the farm half */
export const STASH_DAMAGE_SHARE = 0.4;
/** how full the tree is, on average, while the summoned fighter is out */
export const STASH_FILL = 0.5;
/** an awakened unit reaches the budget of the rarity above its own */
const NEXT: Record<Rarity, Rarity> = { rare: 'epic', epic: 'legendary', legendary: 'mythic', mythic: 'mythic' };

/**
 * A stash unit's rating: its summoned fighter's damage a second at half a tree, averaged over the cooldown,
 * per cash of the share of the price that pays for damage. Collecting (farm side) is priced by `payback`.
 */
export function stashPower(def: UnitDef, awakened = false): PowerReport {
    const top = maxLevel(def, awakened);
    const s = levelStats(def, top, awakened);
    const cost = spentTo(def, top, awakened) * STASH_DAMAGE_SHARE;
    const ab = s.ability!, st = s.stash!;
    const shot = s.damage + s.income * st.waves * STASH_FILL * st.scale;
    const dps = ((shot * s.hits * areaFactor(s.shape, s.targets)) / s.cooldown) * (ab.duration / ab.cooldown);
    const extra = s.hybrid && def.terrain !== 'hill' ? 0.1 : 0;
    const rating = (dps * Math.pow(s.range / 12, 0.35) * (1 + extra) * Math.pow(def.cap / 3, 0.15)) / cost;
    const budget = BASE_POWER * BUDGET[awakened ? NEXT[def.rarity] : def.rarity];
    return { dps, cost, rating, budget, ratio: rating / budget };
}
