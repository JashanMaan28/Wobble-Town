// What a player's own units are: levels and XP, gold training, stars, Echoes, traits, mastery and awakening.
// Each change is a function on the save; the HUD calls them and saves the result.

import type { UnitDef, Rarity } from '../core/defs';
import { MAX_LEVEL, MAX_STARS, NO_BONUS, type Bonuses, type Loadout } from '../core/stats';
import { UNITS } from '../content/index';
import { MASTERY, MASTERY_GEMS } from '../content/mastery';
import { REROLL_COST, TRAITS, TRAIT_BY_ID } from '../content/traits';
import { newOwned, type Owned, type Save } from './save';

/** XP from level `lv` to the next */
export const xpToNext = (lv: number): number => 30 + 10 * lv;
/** gold buys XP one for one */
export const GOLD_PER_XP = 1;

/** add XP, levelling up as far as it goes. Returns levels gained. */
export function addXp(u: Owned, xp: number): number {
    let gained = 0;
    u.xp += Math.max(0, Math.floor(xp));
    while (u.lv < MAX_LEVEL && u.xp >= xpToNext(u.lv)) { u.xp -= xpToNext(u.lv); u.lv++; gained++; }
    if (u.lv >= MAX_LEVEL) u.xp = 0;
    return gained;
}

/** spend gold to train a unit by up to `xp` */
export function train(s: Save, id: string, xp: number): boolean {
    const u = s.units[id];
    if (!u || u.lv >= MAX_LEVEL) return false;
    const cost = Math.ceil(xp * GOLD_PER_XP);
    if (cost <= 0 || s.gold < cost) return false;
    s.gold -= cost;
    addXp(u, xp);
    return true;
}

/** gold to take a unit to its next level */
export const goldToNext = (u: Owned): number => (u.lv >= MAX_LEVEL ? 0 : (xpToNext(u.lv) - u.xp) * GOLD_PER_XP);

export const ECHOES_FOR_DUPE: Record<Rarity, number> = { rare: 1, epic: 3, legendary: 10, mythic: 30 };
export const ECHO_PRICE: Record<Rarity, number> = { rare: 10, epic: 40, legendary: 150, mythic: 500 };

/** a unit arrives (from a summon or the shop): new, a star, or Echoes. Returns what happened. */
export function grant(s: Save, id: string, trait: string | null): 'new' | 'star' | 'echoes' {
    const def = UNITS.get(id)!;
    const u = s.units[id];
    if (!u) {
        s.units[id] = { ...newOwned(), tr: trait };
        // fill an empty team slot
        const free = s.team.indexOf(null);
        if (free >= 0) s.team[free] = id;
        return 'new';
    }
    if (u.st < MAX_STARS) { u.st++; return 'star'; }
    s.echoes += ECHOES_FOR_DUPE[def.rarity];
    return 'echoes';
}

export function buyWithEchoes(s: Save, id: string): boolean {
    const def = UNITS.get(id);
    if (!def || s.echoes < ECHO_PRICE[def.rarity]) return false;
    s.echoes -= ECHO_PRICE[def.rarity];
    grant(s, id, null);
    return true;
}

/** pick a trait by the reroll rates */
export function rollTrait(rand: () => number): string {
    let r = rand() * 100;
    for (const t of TRAITS) { r -= t.rate; if (r < 0) return t.id; }
    return TRAITS[0]!.id;
}

export function rerollTrait(s: Save, id: string, rand: () => number): string | null {
    const u = s.units[id];
    if (!u || s.crystals < REROLL_COST.crystals || s.gold < REROLL_COST.gold) return null;
    s.crystals -= REROLL_COST.crystals; s.gold -= REROLL_COST.gold;
    u.tr = rollTrait(rand);
    return u.tr;
}

/** the mastery tier reached (0 = none, up to MASTERY.length) */
export function masteryTier(u: Owned): number {
    let t = 0;
    while (t < MASTERY.length && u.td >= MASTERY[t]!.takedowns) t++;
    return t;
}

/** choose a perk in a reached tier; the first time tier 1 is reached it pays gems (returns them) */
export function choosePerk(s: Save, id: string, tier: number, perk: 0 | 1): boolean {
    const u = s.units[id];
    if (!u || tier >= masteryTier(u)) return false;
    u.pk[tier] = perk;
    return true;
}

/** pay mastery tier 1 gems for any unit that has reached it; returns gems paid */
export function payMastery(s: Save): number {
    let g = 0;
    for (const u of Object.values(s.units)) if (!u.mg && masteryTier(u) >= 1) { u.mg = true; g += MASTERY_GEMS; }
    s.gems += g;
    return g;
}

// awakening: Rares only, at 5 stars and level 40, with a world's material and gold
export const AWAKEN_LEVEL = 40;
export const AWAKEN_MATS = 10;
export const AWAKEN_GOLD = 5000;
/** which world's material each awakening Rare needs */
export const AWAKEN_MAT: Record<string, string> = { kenji: 'petal', taro: 'petal', bo: 'circuit', aya: 'feather', mina: 'feather' };

export function awakenNeeds(def: UnitDef, u: Owned): string[] {
    const out: string[] = [];
    if (!def.awaken) return ['This unit does not awaken'];
    if (u.aw) return ['Already awakened'];
    if (u.st < MAX_STARS) out.push(`${MAX_STARS} stars`);
    if (u.lv < AWAKEN_LEVEL) out.push(`level ${AWAKEN_LEVEL}`);
    return out;
}

export function awaken(s: Save, id: string): boolean {
    const def = UNITS.get(id), u = s.units[id];
    if (!def || !u || awakenNeeds(def, u).length) return false;
    const mat = AWAKEN_MAT[id] ?? 'petal';
    if ((s.mats[mat] ?? 0) < AWAKEN_MATS || s.gold < AWAKEN_GOLD) return false;
    s.mats[mat]! -= AWAKEN_MATS; s.gold -= AWAKEN_GOLD;
    u.aw = true;
    return true;
}

/** the bonuses a unit brings into a match: its trait and its chosen mastery perks */
export function bonusesOf(u: Owned): Bonuses {
    const b: Bonuses = { ...NO_BONUS };
    const add = (p: Partial<Bonuses>) => {
        for (const k of ['damage', 'speed', 'range', 'cost', 'income', 'killCash', 'vsBoss'] as const) b[k] += p[k] ?? 0;
        if (p.execute) b.execute = p.execute;
        if (p.cap !== undefined && p.cap !== null) b.cap = p.cap;
    };
    if (u.tr) add(TRAIT_BY_ID[u.tr]?.bonus ?? {});
    const tier = masteryTier(u);
    u.pk.forEach((p, i) => { if (i < tier && p >= 0) add(MASTERY[i]!.perks[p as 0 | 1].bonus); });
    return b;
}

/** a player's team as the match takes it */
export function loadoutOf(s: Save): Loadout[] {
    const out: Loadout[] = [];
    for (const id of s.team) {
        const u = id ? s.units[id] : undefined;
        if (!id || !u) continue;
        out.push({ unit: id, level: u.lv, stars: u.st, awakened: u.aw, bonus: bonusesOf(u) });
    }
    return out;
}

/** put a unit in a team slot (swapping if it is already in another) */
export function setTeam(s: Save, slot: number, id: string | null): void {
    if (slot < 0 || slot >= s.team.length) return;
    if (id && !s.units[id]) return;
    const at = id ? s.team.indexOf(id) : -1;
    if (at >= 0) s.team[at] = s.team[slot] ?? null;
    s.team[slot] = id;
}
