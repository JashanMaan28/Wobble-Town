// Wobble Gum's premium eggs: bought with Wobux, rolled by the server, on sale only while their event is on.
// Shared by the server (shop: src/server/premium.ts) and the game (src/client/games/gum: pets.ts adds these pets to
// its tables, the shop's Premium tab sells the eggs).
//
// To add a premium egg: give it an id, its event (shared/events.ts: that's its window of days), a price in Wobux,
// the counts it is sold in, a lock (what you must have reached first), its odds and one pet per rarity. Its pets'
// bonuses come from `scale`, the way a normal egg's do (pets.ts RARITY times the egg's scale), except the secret's,
// which is set by hand. Pet ids must be new: they go in saves and trades for good.

import { eventById } from './events';

export type PremiumRarity = 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'secret';
/** rarest first, as an egg is rolled */
export const PREMIUM_ORDER: readonly PremiumRarity[] = ['secret', 'mythic', 'legendary', 'epic', 'rare', 'uncommon'];

/** what one pet of each rarity adds to the coin multiplier before its egg's scale: the same as a normal egg's
 *  (client/games/gum/pets.ts RARITY; a test checks they agree) */
export const PREMIUM_BASE: Record<Exclude<PremiumRarity, 'secret'>, number> = { uncommon: 0.1, rare: 0.25, epic: 0.55, legendary: 1.2, mythic: 3 };
/** a pet's bubble bonus is this share of its coin bonus (pets.ts BUBBLE_SHARE) */
export const PREMIUM_BUBBLE_SHARE = 0.6;

/** how a premium pet is drawn: a normal look (an existing pet's shape), or one of the cyber ones */
export type PremiumLook = 'floppy' | 'pointy' | 'wings' | 'hex' | 'window' | 'crab';

export interface PremiumPetDef {
    id: string; name: string; rarity: PremiumRarity;
    col: string; col2: string; look: PremiumLook;
    /** an existing World 2 pet whose model it wears, repainted in the egg's colours */
    base?: string;
    /** the secret's bonuses (the others come from the egg's scale) */
    coins?: number; bubble?: number;
}

/** what you must have reached before an egg is sold to you (any that are set) */
export interface PremiumLock { w2?: boolean; zone?: number; rebirths?: number }

export interface PremiumEgg {
    id: string; name: string;
    /** the event it's sold in (shared/events.ts) */
    event: string;
    world: 1 | 2;
    /** Wobux for one */
    price: number;
    /** how many you can open at once (each at full price) */
    counts: readonly number[];
    lock: PremiumLock;
    /** how strong its pets are (normal eggs: 1 to 19) */
    scale: number;
    /** the chance of each rarity, 0..1; they add up to 1 */
    odds: Record<PremiumRarity, number>;
    col: string; col2: string;
    /** one per rarity */
    pets: readonly PremiumPetDef[];
}

/** the odds every cyber egg has: no commons, and a secret 1 in 2,000 */
const CYBER_ODDS: Record<PremiumRarity, number> = { uncommon: 0.45, rare: 0.35, epic: 0.15, legendary: 0.045, mythic: 0.0045, secret: 0.0005 };

export const PREMIUM_EGGS: readonly PremiumEgg[] = [
    {
        // World 1: everything here is a little better than the same rarity from the Galaxy Egg (scale 4). Its secret
        // beats every pet but the World 2 cyber secret.
        id: 'cyber1', name: 'Cyber Egg', event: 'cyber', world: 1, price: 50, counts: [1, 3], lock: {}, scale: 5, odds: CYBER_ODDS,
        col: '#1c7ed6', col2: '#3bc9db',
        pets: [
            { id: 'glitchpup', name: 'Glitch Pup', rarity: 'uncommon', col: '#4dabf7', col2: '#0b2545', look: 'floppy' },
            { id: 'packetcat', name: 'Packet Cat', rarity: 'rare', col: '#15aabf', col2: '#d0ebff', look: 'pointy' },
            { id: 'bitowl', name: 'Bit Owl', rarity: 'epic', col: '#1971c2', col2: '#66d9e8', look: 'wings' },
            { id: 'cobaltcore', name: 'Cobalt Core', rarity: 'legendary', col: '#0b1f3a', col2: '#4dabf7', look: 'hex' },
            { id: 'overclock', name: 'Overclock Core', rarity: 'mythic', col: '#102a5c', col2: '#74c0fc', look: 'hex' },
            { id: 'nullwin', name: 'Null Window', rarity: 'secret', col: '#0b1f3a', col2: '#4dabf7', look: 'window', coins: 220, bubble: 132 },
        ],
    },
    {
        // World 2: a little better than the same rarity from the Core Egg (scale 19); its secret is the best pet there is
        id: 'cyber2', name: 'Mainframe Egg', event: 'cyber', world: 2, price: 50, counts: [1, 3], lock: { w2: true }, scale: 24, odds: CYBER_ODDS,
        col: '#2b8a3e', col2: '#69db7c',
        pets: [
            { id: 'circuitotter', name: 'Circuit Otter', rarity: 'uncommon', col: '#2f9e44', col2: '#0c2b17', look: 'floppy', base: 'otter' },
            { id: 'datawisp', name: 'Data Wisp', rarity: 'rare', col: '#8ce99a', col2: '#087f5b', look: 'pointy', base: 'wisp' },
            { id: 'cyberocto', name: 'Cyber Octopus', rarity: 'epic', col: '#37b24d', col2: '#0b3d20', look: 'wings', base: 'octo' },
            { id: 'hexacore', name: 'Hexa Core', rarity: 'legendary', col: '#0c1a12', col2: '#40c057', look: 'hex' },
            { id: 'quantumcore', name: 'Quantum Core', rarity: 'mythic', col: '#0f2a1a', col2: '#69db7c', look: 'hex' },
            { id: 'clawbit', name: 'Clawbit', rarity: 'secret', col: '#40c057', col2: '#0c1a12', look: 'crab', coins: 260, bubble: 156 },
        ],
    },
];

export const premiumEgg = (id: unknown): PremiumEgg | undefined => typeof id === 'string' ? PREMIUM_EGGS.find((e) => e.id === id) : undefined;
export const premiumEvent = (e: PremiumEgg) => eventById(e.event);

const r1 = (n: number): number => Math.round(n * 100) / 100;
/** a premium pet's bonuses: (coins, bubble) */
export function premiumBonus(egg: PremiumEgg, p: PremiumPetDef): { coins: number; bubble: number } {
    if (p.rarity === 'secret') return { coins: p.coins ?? 0, bubble: p.bubble ?? 0 };
    const coins = r1(PREMIUM_BASE[p.rarity] * egg.scale);
    return { coins, bubble: r1(coins * PREMIUM_BUBBLE_SHARE) };
}

/** the chance of each variant (0 plain, 1 shiny, 2 rainbow, 3 cosmic): the same for every egg (pets.ts VARIANTS) */
export const VARIANT_ODDS: readonly number[] = [0, 1 / 100, 1 / 2500, 1 / 100000];
/** the variant for a random number r in [0, 1): the rarest first */
export function rollVariantOf(r: number): 0 | 1 | 2 | 3 {
    let acc = 0;
    for (let v = VARIANT_ODDS.length - 1; v >= 1; v--) { acc += VARIANT_ODDS[v]!; if (r < acc) return v as 1 | 2 | 3; }
    return 0;
}

/** the pet a premium egg hatches for a random number r in [0, 1) */
export function rollPremium(egg: PremiumEgg, r: number): PremiumPetDef {
    let acc = 0;
    for (const k of PREMIUM_ORDER) {
        acc += egg.odds[k];
        if (r < acc) return egg.pets.find((p) => p.rarity === k)!;
    }
    return egg.pets.find((p) => p.rarity === 'uncommon')!;
}

/** how far a player has got in Wobble Gum, as far as locks care */
export interface GumProgress { w2: boolean; top: number; rebirths: number }

/** what still stands between a player and an egg, in words; null when it's theirs to buy */
export function premiumLocked(egg: PremiumEgg, p: GumProgress): string | null {
    const L = egg.lock;
    if (L.w2 && !p.w2) return 'Open World 2 first';
    if (L.rebirths !== undefined && p.rebirths < L.rebirths) return `Reach rebirth ${L.rebirths} first`;
    if (L.zone !== undefined && p.top < L.zone && !p.w2) return `Reach island ${L.zone + 1} first`;
    return null;
}

/** the game's saved progress (the account save's `wobbleTown.gum.p`) as GumProgress, whatever state it's in */
export function readGumProgress(text: string | null | undefined): GumProgress {
    const out: GumProgress = { w2: false, top: 0, rebirths: 0 };
    if (!text) return out;
    try {
        const o = JSON.parse(text) as Record<string, unknown>;
        const n = (v: unknown): number => typeof v === 'number' && isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
        out.w2 = o.w2 === 1; out.top = n(o.top); out.rebirths = n(o.rebirths);
    } catch { /* a broken save is a fresh one */ }
    return out;
}
/** where the game keeps its progress in the account save */
export const GUM_SAVE_KEY = 'wobbleTown.gum.p';

/** a premium hatch the server rolled and the game hasn't taken into its save yet */
export interface PremiumHatch { id: number; egg: string; k: string; s: 0 | 1 | 2 | 3 }
