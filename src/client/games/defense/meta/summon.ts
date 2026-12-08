// Summoning: the banner, its rates, pity, and what each pull gives. Pure: the caller hands in a random
// source and saves the result. Pity counters carry over between banners, so no gems are wasted on a rotation.

import type { Rarity } from '../core/defs';
import { RARITY_ORDER, rarityRank } from '../core/defs';
import { unitsOf } from '../content/index';
import { FRESH_TRAIT } from '../content/traits';
import type { Save } from './save';
import { grant, rollTrait } from './units';
import { featured } from './rotation';

export const SUMMON_COST = 50;
export const TEN_COST = 450;
/** percent chance of each rarity */
export const RATES: Record<Rarity, number> = { rare: 72, epic: 24, legendary: 3.5, mythic: 0.5 };
/** a featured unit takes this share of its rarity's chance */
export const FEATURED_SHARE = 0.5;
/** Epic or better in every 10-pull; Legendary or better by this many pulls; a Mythic by this many */
export const PITY_LEGENDARY = 60;
export const PITY_MYTHIC = 200;

export interface Pull { unit: string; rarity: Rarity; result: 'new' | 'star' | 'echoes'; trait: string | null }

function rollRarity(rand: () => number): Rarity {
    let r = rand() * 100;
    for (const k of [...RARITY_ORDER].reverse()) { r -= RATES[k]; if (r < 0) return k; }
    return 'rare';
}

function rollUnit(r: Rarity, now: number, rand: () => number): string {
    const pool = unitsOf(r);
    const feat = featured(now)[r];
    if (feat && rand() < FEATURED_SHARE) return feat;
    const rest = pool.filter((u) => u.id !== feat);
    const list = rest.length ? rest : pool;
    return list[Math.floor(rand() * list.length) % list.length]!.id;
}

/** pull `n` times (1 or 10). Returns null if there aren't enough gems. */
export function summon(s: Save, n: 1 | 10, now: number, rand: () => number): Pull[] | null {
    const cost = n === 10 ? TEN_COST : SUMMON_COST * n;
    if (s.gems < cost) return null;
    s.gems -= cost;
    const out: Pull[] = [];
    let epicSeen = false;
    for (let i = 0; i < n; i++) {
        let r = rollRarity(rand);
        // pity, strongest first
        if (s.pity.m + 1 >= PITY_MYTHIC) r = 'mythic';
        else if (s.pity.l + 1 >= PITY_LEGENDARY && rarityRank(r) < rarityRank('legendary')) r = 'legendary';
        else if (n === 10 && i === n - 1 && !epicSeen && rarityRank(r) < rarityRank('epic')) r = 'epic';
        if (rarityRank(r) >= rarityRank('epic')) epicSeen = true;
        s.pity.e = rarityRank(r) >= 1 ? 0 : s.pity.e + 1;
        s.pity.l = rarityRank(r) >= 2 ? 0 : s.pity.l + 1;
        s.pity.m = r === 'mythic' ? 0 : s.pity.m + 1;
        const unit = rollUnit(r, now, rand);
        const trait = s.units[unit] ? null : rand() < FRESH_TRAIT ? rollTrait(rand) : null;
        out.push({ unit, rarity: r, result: grant(s, unit, trait), trait });
    }
    s.pulls += n;
    return out;
}
