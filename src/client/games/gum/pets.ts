// Wobble Gum's pets: what they are, how rare, and what they do. Pure tables and maths (no three.js, no DOM).
// You summon a pet from a capsule; the ones you take along multiply the coins your bubbles sell for.

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'secret';
/** what kind of ears, horns or wings it has (how it's drawn, in the HUD and in the world) */
export type PetLook = 'floppy' | 'pointy' | 'long' | 'round' | 'horn' | 'wings' | 'antlers' | 'mane' | 'blob' | 'fins' | 'crown';

export interface RarityInfo { name: string; col: string; /** chance in one summon, 0..1 */ p: number; /** added to the coin multiplier, before the capsule's scale */ bonus: number }
export const RARITY: Record<Rarity, RarityInfo> = {
    common: { name: 'Common', col: '#adb5bd', p: 0.6, bonus: 0.1 },
    uncommon: { name: 'Uncommon', col: '#51cf66', p: 0.25, bonus: 0.3 },
    rare: { name: 'Rare', col: '#339af0', p: 0.105, bonus: 0.8 },
    epic: { name: 'Epic', col: '#b259ff', p: 0.035, bonus: 2 },
    legendary: { name: 'Legendary', col: '#ffb300', p: 0.0094, bonus: 6 },
    mythic: { name: 'Mythic', col: '#ff4f8b', p: 0.0005, bonus: 20 },
    secret: { name: 'Secret', col: '#1d2350', p: 0.0001, bonus: 0 },
};
/** rarest first: a summon is checked against these in order */
export const RARITY_ORDER: readonly Rarity[] = ['secret', 'mythic', 'legendary', 'epic', 'rare', 'uncommon', 'common'];
export const rank = (r: Rarity): number => RARITY_ORDER.length - 1 - RARITY_ORDER.indexOf(r);

export interface Pet { id: string; name: string; rarity: Rarity; tier: number; col: string; col2: string; look: PetLook; /** added to the coin multiplier */ bonus: number }

export interface Capsule { name: string; price: number; /** the island you must have reached (index) */ zone: number; scale: number; col: string }
export const CAPSULES: readonly Capsule[] = [
    { name: 'Gumball Capsule', price: 250, zone: 0, scale: 1, col: '#ff7eb6' },
    { name: 'Star Capsule', price: 25000, zone: 3, scale: 8, col: '#5c9dff' },
    { name: 'Galaxy Capsule', price: 2500000, zone: 6, scale: 60, col: '#a45cff' },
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
    ['mouse', 'Moon Mouse', 1, 'rare', '#dee2e6', '#b197fc', 'round'],
    ['owl', 'Comet Owl', 1, 'epic', '#845ef7', '#ffe066', 'wings'],
    ['stag', 'Star Stag', 1, 'legendary', '#ffe066', '#fff9db', 'antlers'],
    ['lion', 'Sun Lion', 1, 'mythic', '#ffa94d', '#ff6b00', 'mane'],
    ['slime', 'Nebula Slime', 2, 'common', '#b197fc', '#7950f2', 'blob'],
    ['bat', 'Void Bat', 2, 'uncommon', '#495057', '#cc5de8', 'wings'],
    ['turtle', 'Prism Turtle', 2, 'rare', '#63e6be', '#ff8fd0', 'fins'],
    ['whale', 'Galaxy Whale', 2, 'epic', '#3b5bdb', '#91a7ff', 'fins'],
    ['serpent', 'Cosmic Serpent', 2, 'legendary', '#ff5fd2', '#4dd4ff', 'horn'],
    ['titan', 'Crown Titan', 2, 'mythic', '#ffd43b', '#ffffff', 'crown'],
];

/** the one nobody is told about: it can come out of any capsule */
export const SECRET: Pet = { id: 'king', name: 'The Golden Wobble', rarity: 'secret', tier: -1, col: '#ffd700', col2: '#fff3bf', look: 'crown', bonus: 5000 };

export const PETS: readonly Pet[] = [
    ...LIST.map(([id, name, tier, rarity, col, col2, look]): Pet => ({ id, name, rarity, tier, col, col2, look, bonus: Math.round(RARITY[rarity].bonus * CAPSULES[tier]!.scale * 10) / 10 })),
    SECRET,
];
export const petById = (id: string): Pet | undefined => PETS.find((p) => p.id === id);

/** how many pets walk with you at once */
export const MAX_EQUIPPED = 3;

/** the pet a summon from capsule `tier` gives, for a random number r in [0, 1) */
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

/** what the pets you take along multiply your coins by */
export const petMult = (equipped: readonly string[]): number => 1 + equipped.reduce((a, id) => a + (petById(id)?.bonus ?? 0), 0);

/** the best pets you own, to take along */
export function bestPets(owned: Record<string, number>): string[] {
    return PETS.filter((p) => (owned[p.id] ?? 0) > 0).sort((a, b) => b.bonus - a.bonus).slice(0, MAX_EQUIPPED).map((p) => p.id);
}

/** 2.5 as ×2.5, 12000 as ×12K */
export function multText(m: number): string {
    if (m >= 10000) return '×' + (m >= 1e6 ? (m / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : (m / 1000).toFixed(1).replace(/\.0$/, '') + 'K');
    return '×' + (m >= 100 ? m.toFixed(0) : m.toFixed(1).replace(/\.0$/, ''));
}
