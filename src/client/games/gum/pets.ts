// Wobble Gum's pets: what they are, how rare, and what they do. Pure tables and maths (no three.js, no DOM).
// You hatch a pet from an egg; the ones you take along multiply the coins your bubbles sell for.

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'secret';
/** what kind of ears, horns or wings it has (how it's drawn, in the HUD and in the world) */
export type PetLook = 'floppy' | 'pointy' | 'long' | 'round' | 'horn' | 'wings' | 'antlers' | 'mane' | 'blob' | 'fins' | 'crown';

export interface RarityInfo { name: string; col: string; /** chance in one egg, 0..1 */ p: number; /** added to the coin multiplier, before the egg's scale */ bonus: number }
export const RARITY: Record<Rarity, RarityInfo> = {
    common: { name: 'Common', col: '#adb5bd', p: 0.6, bonus: 0.1 },
    uncommon: { name: 'Uncommon', col: '#51cf66', p: 0.25, bonus: 0.3 },
    rare: { name: 'Rare', col: '#339af0', p: 0.105, bonus: 0.8 },
    epic: { name: 'Epic', col: '#b259ff', p: 0.035, bonus: 2 },
    legendary: { name: 'Legendary', col: '#ffb300', p: 0.0094, bonus: 6 },
    mythic: { name: 'Mythic', col: '#ff4f8b', p: 0.0005, bonus: 20 },
    secret: { name: 'Secret', col: '#1d2350', p: 0.0001, bonus: 0 },
};
/** rarest first: an egg is checked against these in order */
export const RARITY_ORDER: readonly Rarity[] = ['secret', 'mythic', 'legendary', 'epic', 'rare', 'uncommon', 'common'];
export const rank = (r: Rarity): number => RARITY_ORDER.length - 1 - RARITY_ORDER.indexOf(r);

export interface Pet { id: string; name: string; rarity: Rarity; tier: number; col: string; col2: string; look: PetLook; /** added to the coin multiplier */ bonus: number }
/** one pet I own: `k` is its kind (a Pet id), `s` = 1 for a shiny */
export interface PetInst { id: number; k: string; s: 0 | 1 }

export interface Egg { name: string; price: number; /** the island it stands on (index) */ zone: number; scale: number; col: string; col2: string }
export const EGGS: readonly Egg[] = [
    { name: 'Gumball Egg', price: 250, zone: 0, scale: 1, col: '#ff7eb6', col2: '#ffffff' },
    { name: 'Frost Egg', price: 8000, zone: 3, scale: 6, col: '#8fd3f0', col2: '#ffffff' },
    { name: 'Moon Egg', price: 400000, zone: 6, scale: 40, col: '#c5cad6', col2: '#7a6fd0' },
    { name: 'Crown Egg', price: 25000000, zone: 9, scale: 250, col: '#ffd43b', col2: '#e03131' },
    { name: 'Galaxy Egg', price: 1200000000, zone: 12, scale: 1500, col: '#a45cff', col2: '#ff5fd2' },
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
];

/** the one nobody is told about: it can come out of any egg */
export const SECRET: Pet = { id: 'king', name: 'The Golden Wobble', rarity: 'secret', tier: -1, col: '#ffd700', col2: '#fff3bf', look: 'crown', bonus: 100000 };

export const PETS: readonly Pet[] = [
    ...LIST.map(([id, name, tier, rarity, col, col2, look]): Pet => ({ id, name, rarity, tier, col, col2, look, bonus: Math.round(RARITY[rarity].bonus * EGGS[tier]!.scale * 10) / 10 })),
    SECRET,
];
const BY_ID = new Map(PETS.map((p) => [p.id, p]));
export const petById = (id: string): Pet | undefined => BY_ID.get(id);

/** how many pets walk with you at once */
export const MAX_EQUIPPED = 3;
/** one egg in a hundred hatches a shiny; five of a kind can be fused into one */
export const SHINY_CHANCE = 0.01;
export const SHINY_BONUS = 3;
export const FUSE = 5;
/** pets you can keep, and what each extra row of ten costs */
export const BASE_SLOTS = 30;
export const SLOT_PRICES: readonly number[] = [2000, 20000, 200000, 2000000, 20000000, 200000000, 2000000000];
export const maxPets = (slots: number): number => BASE_SLOTS + Math.min(SLOT_PRICES.length, slots) * 10;

/** the pet an egg of kind `tier` hatches, for a random number r in [0, 1) */
export function rollPet(tier: number, r: number): Pet {
    let acc = 0;
    for (const k of RARITY_ORDER) {
        acc += RARITY[k].p;
        if (r < acc) return k === 'secret' ? SECRET : PETS.find((p) => p.tier === tier && p.rarity === k)!;
    }
    return PETS.find((p) => p.tier === tier && p.rarity === 'common')!;
}

/** "1 in 200" */
export const oneIn = (r: Rarity): string => { const n = 1 / RARITY[r].p; return n < 10 ? `${Math.round(RARITY[r].p * 100)}%` : `1 in ${Math.round(n).toLocaleString('en-US')}`; };

/** what one pet adds to the coin multiplier */
export const instBonus = (p: { k: string; s: 0 | 1 }): number => (petById(p.k)?.bonus ?? 0) * (p.s ? SHINY_BONUS : 1);
/** what the pets you take along multiply your coins by */
export const petMult = (inv: readonly PetInst[], eq: readonly number[]): number => 1 + inv.reduce((a, p) => a + (eq.includes(p.id) ? instBonus(p) : 0), 0);
/** the best pets you own, to take along (their ids) */
export const bestPets = (inv: readonly PetInst[]): number[] => [...inv].sort((a, b) => instBonus(b) - instBonus(a)).slice(0, MAX_EQUIPPED).map((p) => p.id);

/** the kinds you hold enough plain copies of to fuse into a shiny */
export function fusable(inv: readonly PetInst[]): string[] {
    const n = new Map<string, number>();
    for (const p of inv) if (!p.s) n.set(p.k, (n.get(p.k) ?? 0) + 1);
    return [...n].filter(([, c]) => c >= FUSE).map(([k]) => k);
}

/** a pet as it travels to other players: its kind, with a star for a shiny */
export const petCode = (p: { k: string; s: 0 | 1 }): string => p.k + (p.s ? '*' : '');
export function readCode(c: unknown): { k: string; s: 0 | 1 } | null {
    if (typeof c !== 'string' || c.length > 24) return null;
    const s = c.endsWith('*'), k = s ? c.slice(0, -1) : c;
    return petById(k) ? { k, s: s ? 1 : 0 } : null;
}

/** 2.5 as ×2.5, 12000 as ×12K */
export function multText(m: number): string {
    if (m >= 10000) return '×' + (m >= 1e9 ? (m / 1e9).toFixed(1).replace(/\.0$/, '') + 'B' : m >= 1e6 ? (m / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : (m / 1000).toFixed(1).replace(/\.0$/, '') + 'K');
    return '×' + (m >= 100 ? m.toFixed(0) : m.toFixed(1).replace(/\.0$/, ''));
}
