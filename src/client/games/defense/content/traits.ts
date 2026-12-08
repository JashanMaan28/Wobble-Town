// Traits: rolled when a unit is first pulled (most get none) and rerolled with Trait Crystals and gold.
// `rate` is the chance in a reroll; the rates add to 100. On a fresh pull a trait comes up FRESH_TRAIT of the time.

import type { Bonuses } from '../core/stats';

export interface TraitDef {
    id: string;
    name: string;
    /** percent chance in a reroll */
    rate: number;
    desc: string;
    bonus: Partial<Bonuses>;
    /** a colour for the badge, rarer = warmer */
    col: string;
}

export const TRAITS: readonly TraitDef[] = [
    { id: 'keen1', name: 'Keen I', rate: 15, desc: '+5% damage', bonus: { damage: 0.05 }, col: '#9aa4b0' },
    { id: 'keen2', name: 'Keen II', rate: 10, desc: '+8% damage', bonus: { damage: 0.08 }, col: '#7ab0e0' },
    { id: 'keen3', name: 'Keen III', rate: 5, desc: '+12% damage', bonus: { damage: 0.12 }, col: '#a080ff' },
    { id: 'swift1', name: 'Swift I', rate: 12, desc: '4% faster attacks', bonus: { speed: 0.04 }, col: '#9aa4b0' },
    { id: 'swift2', name: 'Swift II', rate: 9, desc: '6% faster attacks', bonus: { speed: 0.06 }, col: '#7ab0e0' },
    { id: 'swift3', name: 'Swift III', rate: 4, desc: '10% faster attacks', bonus: { speed: 0.1 }, col: '#a080ff' },
    { id: 'far1', name: 'Far-sight I', rate: 12, desc: '+6% range', bonus: { range: 0.06 }, col: '#9aa4b0' },
    { id: 'far2', name: 'Far-sight II', rate: 9, desc: '+9% range', bonus: { range: 0.09 }, col: '#7ab0e0' },
    { id: 'far3', name: 'Far-sight III', rate: 4, desc: '+14% range', bonus: { range: 0.14 }, col: '#a080ff' },
    { id: 'thrifty', name: 'Thrifty', rate: 8, desc: '12% cheaper to place and upgrade', bonus: { cost: 0.12 }, col: '#60c080' },
    { id: 'scholar', name: 'Scholar', rate: 6, desc: '+50% XP and mastery', bonus: {}, col: '#60c0c0' },
    { id: 'executioner', name: 'Executioner', rate: 3, desc: '+25% damage to enemies under 25% HP', bonus: { execute: { below: 0.25, bonus: 0.25 } }, col: '#e0a040' },
    { id: 'bountiful', name: 'Bountiful', rate: 2, desc: 'Farms +15% income; others +10% kill cash', bonus: { income: 0.15, killCash: 0.1 }, col: '#e0c040' },
    { id: 'giantslayer', name: 'Giantslayer', rate: 0.6, desc: '+8% damage, +30% against bosses', bonus: { damage: 0.08, vsBoss: 0.3 }, col: '#ff8040' },
    { id: 'ascendant', name: 'Ascendant', rate: 0.3, desc: '+20% damage, 8% faster, +10% range', bonus: { damage: 0.2, speed: 0.08, range: 0.1 }, col: '#ff4080' },
    { id: 'loneStar', name: 'Lone Star', rate: 0.1, desc: '+60% damage, +15% range, but only 1 may be placed', bonus: { damage: 0.6, range: 0.15, cap: 1 }, col: '#ffd040' },
];

export const TRAIT_BY_ID: Readonly<Record<string, TraitDef>> = Object.fromEntries(TRAITS.map((t) => [t.id, t]));

/** chance that a freshly pulled unit comes with a trait at all */
export const FRESH_TRAIT = 0.3;
/** a reroll costs this many crystals and gold */
export const REROLL_COST = { crystals: 1, gold: 500 };
