// Wobble Gum's pets: what they are, how rare, and what they do. Pure tables and maths (no three.js, no DOM).
// You hatch a pet from an egg; the ones you take along add to the coins your bubbles sell for, and to how much each
// puff blows into your bubble. World 1's pets are drawn from boxes (petMesh.ts); World 2's are modelled in Sculta.
// The premium eggs' pets (bought with Wobux, rolled by the server) are defined in shared/premium.ts and added here.

import { PREMIUM_EGGS, VARIANT_ODDS, premiumBonus } from '../../../shared/premium';

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'secret';
/** what kind of ears, horns or wings it has (how it's drawn in the HUD, and World 1's pets in the world) */
export type PetLook = 'floppy' | 'pointy' | 'long' | 'round' | 'horn' | 'wings' | 'antlers' | 'mane' | 'blob' | 'fins' | 'crown' | 'shell' | 'tentacles' | 'gear' | 'star'
    /** the cyber pets: a glowing many-sided core, a four-pane window, a blocky pixel crab */
    | 'hex' | 'window' | 'crab';

export interface RarityInfo {
    name: string; col: string;
    /** chance in one egg, 0..1 */
    p: number;
    /** what one pet of this rarity adds to the coin multiplier, before its egg's scale */
    coins: number;
}
export const RARITY: Record<Rarity, RarityInfo> = {
    common: { name: 'Common', col: '#adb5bd', p: 0.61999, coins: 0.04 },
    uncommon: { name: 'Uncommon', col: '#51cf66', p: 0.25, coins: 0.1 },
    rare: { name: 'Rare', col: '#339af0', p: 0.1, coins: 0.25 },
    epic: { name: 'Epic', col: '#b259ff', p: 0.0265, coins: 0.55 },
    legendary: { name: 'Legendary', col: '#ffb300', p: 0.0033, coins: 1.2 },
    mythic: { name: 'Mythic', col: '#ff4f8b', p: 0.0002, coins: 3 },
    secret: { name: 'Secret', col: '#1d2350', p: 0.00001, coins: 0 },
};
/** rarest first: an egg is checked against these in order */
export const RARITY_ORDER: readonly Rarity[] = ['secret', 'mythic', 'legendary', 'epic', 'rare', 'uncommon', 'common'];
export const rank = (r: Rarity): number => RARITY_ORDER.length - 1 - RARITY_ORDER.indexOf(r);
/** a pet's bubble bonus is this share of its coin bonus */
export const BUBBLE_SHARE = 0.6;

export interface Pet {
    id: string; name: string; rarity: Rarity;
    /** the egg it comes from (an index into EGGS; -1 for a secret, which any egg of its world can hatch; PREMIUM_TIER and
     *  up for a premium egg's) */
    tier: number;
    /** 1 or 2 */
    world: number;
    col: string; col2: string; look: PetLook;
    /** added to the coin multiplier (0.3 = +30%), and to the bubble multiplier */
    coins: number; bubble: number;
    /** a premium egg's pet: the egg's id */
    premium?: string;
    /** a World 2 pet whose model it wears, repainted */
    base?: string;
}
/** how special one pet is, on top of its kind: 0 plain, 1 shiny, 2 rainbow, 3 cosmic (saves keep it as `s`, so a
 *  shiny from before the rainbows still reads as a shiny) */
export type Variant = 0 | 1 | 2 | 3;
/** one pet I own: `k` is its kind (a Pet id), `s` its variant */
export interface PetInst { id: number; k: string; s: Variant }

export interface Egg {
    id: string; name: string;
    /** the island it stands on (an index into ZONES) */
    zone: number;
    world: number;
    /** how strong its pets are */
    scale: number;
    /** what one costs, in full bubbles sold on its island (data.ts turns this into coins) */
    bubbles: number;
    col: string; col2: string;
}
export const EGGS: readonly Egg[] = [
    { id: 'gumball', name: 'Gumball Egg', zone: 0, world: 1, scale: 1, bubbles: 5, col: '#ff7eb6', col2: '#ffffff' },
    { id: 'frost', name: 'Frost Egg', zone: 3, world: 1, scale: 1.4, bubbles: 2, col: '#8fd3f0', col2: '#ffffff' },
    { id: 'moon', name: 'Moon Egg', zone: 6, world: 1, scale: 2, bubbles: 2, col: '#c5cad6', col2: '#7a6fd0' },
    { id: 'crown', name: 'Crown Egg', zone: 9, world: 1, scale: 2.8, bubbles: 2, col: '#ffd43b', col2: '#e03131' },
    { id: 'galaxy', name: 'Galaxy Egg', zone: 12, world: 1, scale: 4, bubbles: 2, col: '#a45cff', col2: '#ff5fd2' },
    // World 2 (islands 14 to 23)
    { id: 'shell', name: 'Seashell Egg', zone: 14, world: 2, scale: 6, bubbles: 2, col: '#ffd8a8', col2: '#4dabf7' },
    { id: 'blizzard', name: 'Blizzard Egg', zone: 17, world: 2, scale: 9, bubbles: 2, col: '#a5d8ff', col2: '#ffffff' },
    { id: 'lunar', name: 'Lunar Egg', zone: 20, world: 2, scale: 13, bubbles: 2, col: '#e5dbff', col2: '#845ef7' },
    { id: 'core', name: 'Core Egg', zone: 23, world: 2, scale: 19, bubbles: 2, col: '#ff6bd6', col2: '#3bc9db' },
];

const LIST: [id: string, name: string, tier: number, rarity: Rarity, col: string, col2: string, look: PetLook][] = [
    ['pup', 'Gum Pup', 0, 'common', '#ffb3d1', '#ff7eb6', 'floppy'],
    ['cat', 'Jelly Cat', 0, 'uncommon', '#ffd8a8', '#ff922b', 'pointy'],
    ['bunny', 'Bubble Bunny', 0, 'rare', '#d0ebff', '#74c0fc', 'long'],
    ['fox', 'Minty Fox', 0, 'epic', '#96f2d7', '#20c997', 'pointy'],
    ['dragon', 'Soda Dragon', 0, 'legendary', '#ff8787', '#ffd43b', 'wings'],
    ['unicorn', 'Candy Unicorn', 0, 'mythic', '#ffffff', '#ff6bd6', 'horn'],
    ['sheep', 'Cloud Sheep', 1, 'common', '#f1f3f5', '#ced4da', 'round'],
    ['penguin', 'Frost Penguin', 1, 'uncommon', '#4dabf7', '#ffffff', 'fins'],
    ['hare', 'Snow Hare', 1, 'rare', '#ffffff', '#a5d8ff', 'long'],
    ['owl', 'Ice Owl', 1, 'epic', '#74c0fc', '#e7f5ff', 'wings'],
    ['stag', 'Aurora Stag', 1, 'legendary', '#63e6be', '#d0bfff', 'antlers'],
    ['bear', 'Blizzard Bear', 1, 'mythic', '#e7f5ff', '#4dabf7', 'round'],
    ['mouse', 'Moon Mouse', 2, 'common', '#dee2e6', '#b197fc', 'round'],
    ['crab', 'Crater Crab', 2, 'uncommon', '#ff8787', '#868e96', 'fins'],
    ['comet', 'Comet Cat', 2, 'rare', '#845ef7', '#ffe066', 'pointy'],
    ['rocket', 'Rocket Pup', 2, 'epic', '#ff6b6b', '#f1f3f5', 'floppy'],
    ['lion', 'Star Lion', 2, 'legendary', '#ffa94d', '#ffe066', 'mane'],
    ['eclipse', 'Eclipse Dragon', 2, 'mythic', '#343a40', '#ffd43b', 'wings'],
    ['corgi', 'Royal Corgi', 3, 'common', '#ffc078', '#ffffff', 'pointy'],
    ['turtle', 'Gem Turtle', 3, 'uncommon', '#63e6be', '#ff8fd0', 'fins'],
    ['goose', 'Gold Goose', 3, 'rare', '#ffe066', '#ff922b', 'long'],
    ['knight', 'Knight Lion', 3, 'epic', '#ced4da', '#e03131', 'mane'],
    ['phoenix', 'Jewel Phoenix', 3, 'legendary', '#ff5fd2', '#4dd4ff', 'wings'],
    ['titan', 'Crown Titan', 3, 'mythic', '#ffd43b', '#ffffff', 'crown'],
    ['slime', 'Nebula Slime', 4, 'common', '#b197fc', '#7950f2', 'blob'],
    ['bat', 'Void Bat', 4, 'uncommon', '#495057', '#cc5de8', 'wings'],
    ['whale', 'Prism Whale', 4, 'rare', '#3b5bdb', '#91a7ff', 'fins'],
    ['serpent', 'Cosmic Serpent', 4, 'epic', '#ff5fd2', '#4dd4ff', 'horn'],
    ['galacorn', 'Galaxy Unicorn', 4, 'legendary', '#5f3dc4', '#ffd6f5', 'horn'],
    ['infinity', 'Infinity Wobble', 4, 'mythic', '#12b5a0', '#f4ff52', 'crown'],
    // ---- World 2: modelled in Sculta (art/sculta/gum/pets) ----
    ['hermit', 'Hermit Crab', 5, 'common', '#ff8a5c', '#ffd8a8', 'shell'],
    ['otter', 'Sea Otter', 5, 'uncommon', '#a87b5a', '#f1d6b8', 'round'],
    ['puffer', 'Puffer Pal', 5, 'rare', '#ffe066', '#ff922b', 'fins'],
    ['octo', 'Ink Octopus', 5, 'epic', '#cc5de8', '#f3d9fa', 'tentacles'],
    ['narwhal', 'Pearl Narwhal', 5, 'legendary', '#dbe4ff', '#91a7ff', 'horn'],
    ['kraken', 'Abyss Kraken', 5, 'mythic', '#1864ab', '#63e6be', 'tentacles'],
    ['sparrow', 'Frost Sparrow', 6, 'common', '#a5d8ff', '#ffffff', 'wings'],
    ['ram', 'Snow Ram', 6, 'uncommon', '#f8f9fa', '#74c0fc', 'antlers'],
    ['wisp', 'Ice Wisp', 6, 'rare', '#e3fafc', '#66d9e8', 'blob'],
    ['griffin', 'Frost Griffin', 6, 'epic', '#e9ecef', '#4dabf7', 'wings'],
    ['aurora', 'Aurora Bird', 6, 'legendary', '#63e6be', '#b197fc', 'wings'],
    ['blizzard', 'Blizzard Dragon', 6, 'mythic', '#d0ebff', '#1c7ed6', 'horn'],
    ['moth', 'Moon Moth', 7, 'common', '#e5dbff', '#9775fa', 'wings'],
    ['frog', 'Crater Frog', 7, 'uncommon', '#69db7c', '#d3f9d8', 'round'],
    ['bot', 'Rover Bot', 7, 'rare', '#ced4da', '#ff6b6b', 'gear'],
    ['jelly', 'Star Jelly', 7, 'epic', '#ffdeeb', '#f783ac', 'tentacles'],
    ['astrocat', 'Astro Cat', 7, 'legendary', '#ffffff', '#4dabf7', 'pointy'],
    ['nebula', 'Nebula Fox', 7, 'mythic', '#7048e8', '#ff8cc6', 'pointy'],
    ['gumbit', 'Gumbit', 8, 'common', '#ff8cc6', '#ffffff', 'blob'],
    ['prism', 'Prism Pup', 8, 'uncommon', '#c5f6fa', '#e599f7', 'floppy'],
    ['comet2', 'Comet Kitten', 8, 'rare', '#ffd43b', '#ff6b6b', 'star'],
    ['sentinel', 'Gear Sentinel', 8, 'epic', '#fab005', '#495057', 'gear'],
    ['seraph', 'Gum Seraph', 8, 'legendary', '#fff9db', '#ffd43b', 'wings'],
    ['singularity', 'Singularity', 8, 'mythic', '#1d2350', '#e64980', 'star'],
];

/** the ones nobody is told about: one per world, out of any egg of that world */
export const SECRETS: readonly Pet[] = [
    { id: 'king', name: 'The Golden Wobble', rarity: 'secret', tier: -1, world: 1, col: '#ffd700', col2: '#fff3bf', look: 'crown', coins: 40, bubble: 24 },
    { id: 'gumlord', name: 'The Gumverse Titan', rarity: 'secret', tier: -1, world: 2, col: '#ff6bd6', col2: '#3bc9db', look: 'crown', coins: 200, bubble: 120 },
];
/** World 1's secret, by its old name */
export const SECRET = SECRETS[0]!;

/** a premium egg's pets have tier PREMIUM_TIER + its index in PREMIUM_EGGS */
export const PREMIUM_TIER = 100;
/** the premium eggs' pets, rarest last */
export const PREMIUM_PETS: readonly Pet[] = PREMIUM_EGGS.flatMap((E, i) => E.pets.map((p): Pet => ({
    id: p.id, name: p.name, rarity: p.rarity, tier: PREMIUM_TIER + i, world: E.world, col: p.col, col2: p.col2, look: p.look,
    ...premiumBonus(E, p), premium: E.id, ...(p.base ? { base: p.base } : {}),
})));
/** what a premium egg can hatch, rarest last */
export const premiumPets = (egg: string): Pet[] => PREMIUM_PETS.filter((p) => p.premium === egg);

const r1 = (n: number): number => Math.round(n * 100) / 100;
export const PETS: readonly Pet[] = [
    ...LIST.map(([id, name, tier, rarity, col, col2, look]): Pet => {
        const E = EGGS[tier]!, coins = r1(RARITY[rarity].coins * E.scale);
        return { id, name, rarity, tier, world: E.world, col, col2, look, coins, bubble: r1(coins * BUBBLE_SHARE) };
    }),
    ...SECRETS,
    ...PREMIUM_PETS,
];
const BY_ID = new Map(PETS.map((p) => [p.id, p]));
export const petById = (id: string): Pet | undefined => BY_ID.get(id);
/** the pets an egg can hatch, rarest last, and its world's secret */
export const eggPets = (tier: number): Pet[] => PETS.filter((p) => p.tier === tier).sort((a, b) => rank(a.rarity) - rank(b.rarity));
export const secretOf = (world: number): Pet => SECRETS.find((p) => p.world === world) ?? SECRET;

/** how many pets walk with you at once */
export const MAX_EQUIPPED = 3;

// ---------- variants: shiny, rainbow, cosmic ----------
export interface VariantInfo {
    /** what goes before the pet's name ('' for a plain one), and its badge colour */
    name: string; col: string;
    /** what it multiplies its kind's bonuses by */
    bonus: number;
    /** the chance an egg hatches one, 0..1 (rolled apart from the pet's rarity, so any pet can be any variant) */
    p: number;
}
/** each step up is far rarer and stronger. Five of a kind of one variant fuse into one of the next. */
export const VARIANTS: readonly VariantInfo[] = [
    { name: '', col: '', bonus: 1, p: 0 },
    { name: 'Shiny', col: '#ffd43b', bonus: 3, p: VARIANT_ODDS[1]! },
    { name: 'Rainbow', col: '#ff5fd2', bonus: 10, p: VARIANT_ODDS[2]! },
    { name: 'Cosmic', col: '#7048e8', bonus: 40, p: VARIANT_ODDS[3]! },
];
export const TOP_VARIANT: Variant = 3;
/** the old names: a shiny's chance and bonus */
export const SHINY_CHANCE = VARIANTS[1]!.p;
export const SHINY_BONUS = VARIANTS[1]!.bonus;
export const FUSE = 5;
/** a number off a save or the wire as a variant (anything odd is plain) */
export const asVariant = (v: unknown): Variant => v === 1 || v === 2 || v === 3 ? v : 0;
/** the variant an egg hatches, for a random number r in [0, 1): the rarest first */
export function rollVariant(r: number): Variant {
    let acc = 0;
    for (let v = TOP_VARIANT; v >= 1; v--) { acc += VARIANTS[v]!.p; if (r < acc) return v as Variant; }
    return 0;
}
/** "Rainbow Gum Pup", "Gum Pup" */
export const variantName = (v: Variant, name: string): string => (VARIANTS[v]!.name ? VARIANTS[v]!.name + ' ' : '') + name;
/** "1 in 2,500" */
export const variantOdds = (v: Variant): string => `1 in ${Math.round(1 / VARIANTS[v]!.p).toLocaleString('en-US')}`;
/** pets you can keep, and what each extra row of ten costs */
export const BASE_SLOTS = 30;
export const SLOT_PRICES: readonly number[] = [2000, 20000, 200000, 2000000, 20000000, 200000000, 2000000000, 2e11, 2e13, 2e15];
export const maxPets = (slots: number): number => BASE_SLOTS + Math.min(SLOT_PRICES.length, slots) * 10;

/** the Extra Luck pass: everything rare and up is this much likelier (the commons give way) */
export const LUCK = 1.5;
/** an egg's chances, rarest first, with or without the luck pass. They add up to 1. */
export function chances(luck: boolean): Record<Rarity, number> {
    const out = {} as Record<Rarity, number>;
    let rest = 1;
    for (const k of RARITY_ORDER) {
        if (k === 'common') { out[k] = rest; break; }
        const p = luck && rank(k) >= rank('rare') ? RARITY[k].p * LUCK : RARITY[k].p;
        out[k] = p; rest -= p;
    }
    return out;
}

/** the pet an egg of kind `tier` hatches, for a random number r in [0, 1) */
export function rollPet(tier: number, r: number, luck = false): Pet {
    const c = chances(luck), world = EGGS[tier]?.world ?? 1;
    let acc = 0;
    for (const k of RARITY_ORDER) {
        acc += c[k];
        if (r < acc) return k === 'secret' ? secretOf(world) : PETS.find((p) => p.tier === tier && p.rarity === k)!;
    }
    return PETS.find((p) => p.tier === tier && p.rarity === 'common')!;
}

/** "1 in 200", or "10.5%" for the likely ones */
export function oneIn(r: Rarity, luck = false): string {
    const p = chances(luck)[r];
    return p >= 0.01 ? pct(p) : `1 in ${Math.round(1 / p).toLocaleString('en-US')}`;
}
/** 0.388 as 38.8%, 0.0094 as 0.94% */
export function pct(p: number): string {
    const v = p * 100;
    return (v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3)).replace(/\.?0+$/, '') + '%';
}

/** what one pet adds to the coin and the bubble multipliers */
export const instCoins = (p: { k: string; s: Variant }): number => (petById(p.k)?.coins ?? 0) * (VARIANTS[p.s]?.bonus ?? 1);
export const instBubble = (p: { k: string; s: Variant }): number => (petById(p.k)?.bubble ?? 0) * (VARIANTS[p.s]?.bonus ?? 1);
/** the old name: a pet's worth is its coin bonus */
export const instBonus = instCoins;
const equipped = (inv: readonly PetInst[], eq: readonly number[]): PetInst[] => inv.filter((p) => eq.includes(p.id));
/** what the pets you take along multiply your coins by */
export const petMult = (inv: readonly PetInst[], eq: readonly number[]): number => 1 + equipped(inv, eq).reduce((a, p) => a + instCoins(p), 0);
/** what the pets you take along multiply every puff by */
export const petPuff = (inv: readonly PetInst[], eq: readonly number[]): number => 1 + equipped(inv, eq).reduce((a, p) => a + instBubble(p), 0);
/** the best pets you own, to take along (their ids) */
export const bestPets = (inv: readonly PetInst[]): number[] => [...inv].sort((a, b) => instCoins(b) - instCoins(a) || a.id - b.id).slice(0, MAX_EQUIPPED).map((p) => p.id);

/** what you hold FUSE of (a kind, in one variant below the top) and can fuse into one of the next variant: plain
 *  into shiny, shiny into rainbow, rainbow into cosmic. Pets in `busy` (on the trading table) don't count. */
export function fusable(inv: readonly PetInst[], busy: readonly number[] = []): { k: string; s: Variant }[] {
    const n = new Map<string, number>();
    for (const p of inv) if (p.s < TOP_VARIANT && !busy.includes(p.id)) { const key = p.s + ':' + p.k; n.set(key, (n.get(key) ?? 0) + 1); }
    return [...n].filter(([, c]) => c >= FUSE).map(([key]) => ({ k: key.slice(2), s: asVariant(Number(key[0])) }))
        .sort((a, b) => b.s - a.s || (petById(b.k)?.coins ?? 0) - (petById(a.k)?.coins ?? 0));
}

/** a pet as it travels to other players: its kind, with a star for each step of variant (fox, fox*, fox**, fox***) */
export const petCode = (p: { k: string; s: Variant }): string => p.k + '*'.repeat(p.s);
export function readCode(c: unknown): { k: string; s: Variant } | null {
    if (typeof c !== 'string' || c.length > 24) return null;
    const k = c.replace(/\*+$/, ''), s = c.length - k.length;
    return s <= TOP_VARIANT && petById(k) ? { k, s: s as Variant } : null;
}

/** 2.5 as ×2.5, 12000 as ×12K */
export function multText(m: number): string {
    if (m >= 10000) return '×' + (m >= 1e9 ? (m / 1e9).toFixed(1).replace(/\.0$/, '') + 'B' : m >= 1e6 ? (m / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : (m / 1000).toFixed(1).replace(/\.0$/, '') + 'K');
    return '×' + (m >= 100 ? m.toFixed(0) : m >= 10 ? m.toFixed(1).replace(/\.0$/, '') : m.toFixed(2).replace(/\.?0+$/, ''));
}

/** a pet's bonus as a percentage: 0.3 as +30%, 13.28 as +1,328% */
export const bonusText = (b: number): string => '+' + Math.round(b * 100).toLocaleString('en-US') + '%';

// ---------- passes (bought with Wobux in the shop: src/shared/shop.ts, slot 'gumpass') ----------
export type GumPass = 'gum_fast' | 'gum_x10' | 'gum_luck' | 'gum_trash' | 'gum_auto';
export const GUM_PASSES: readonly { id: GumPass; name: string; what: string; icon: 'bolt' | 'plus' | 'star' | 'trash' | 'repeat' }[] = [
    { id: 'gum_fast', name: 'Fast Summon', what: 'Eggs hatch in a flash: the show is three times as quick', icon: 'bolt' },
    { id: 'gum_x10', name: 'Summon 10x', what: 'Open ten eggs at once (press T, or the ×10 button)', icon: 'plus' },
    { id: 'gum_luck', name: 'Extra Luck', what: `Rare, epic, legendary, mythic and secret pets are ×${LUCK} as likely`, icon: 'star' },
    { id: 'gum_trash', name: 'Auto Pet Delete', what: 'Pick pets at an egg to throw away as they hatch (the bin on each one)', icon: 'trash' },
    { id: 'gum_auto', name: 'Auto Summon', what: 'Keeps opening eggs by itself while you stand at one (press Q, or Auto)', icon: 'repeat' },
];
/** seconds an egg takes to burst, and the pets then hang there at least this long (halved and more with Fast Summon) */
export const hatchTimes = (fast: boolean): { burst: number; hold: number } => fast ? { burst: 0.3, hold: 0.6 } : { burst: 0.9, hold: 2.2 };
