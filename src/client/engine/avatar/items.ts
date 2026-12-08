// What an avatar can wear: the item lists, display names, the default look, randomAvatar() and fixAvatar().
// Pure data and functions (no three.js), shared by the editor UI, the network layer and the mesh builder.

import { pick, type Rng } from '../math';

export const SKINS = ['#ffe0bd', '#f5cd9f', '#eac086', '#d29b6c', '#b97a4f', '#8d5524', '#6b3e26', '#4a2a1a', '#f3f3f3', '#ffd166', '#a3d9ff', '#b8e994'] as const;
export const COLORS = ['#1d1d1f', '#ffffff', '#e74c3c', '#e67e22', '#f1c40f', '#2ecc71', '#1abc9c', '#3498db', '#2e86de', '#9b59b6', '#ff6fae', '#95a5a6', '#34495e', '#8b5a2b', '#c0392b', '#7f8c8d', '#ffd9e8', '#0b3d91'] as const;
export const HAIR_COLORS = ['#1b1b1b', '#3b2416', '#6b3f1f', '#a0522d', '#c68642', '#e6be8a', '#f5e6a8', '#d35400', '#c0392b', '#ff6fae', '#3498db', '#9b59b6', '#ecf0f1', '#2ecc71'] as const;
export const PANTS_COLORS = ['#2d3436', '#34495e', '#0b3d91', '#7f8c8d', '#8b5a2b', '#1d1d1f', '#c0392b', '#ecf0f1'] as const;
export const SHOE_COLORS = ['#ffffff', '#1d1d1f', '#e74c3c', '#3498db', '#8b5a2b'] as const;
/** hair, hats and back items modelled in Blender (models.ts loads them); the rest are built from shapes in code */
export const MODEL_HAIRS = ['fluffy', 'ponytail', 'spacebuns', 'wavy', 'afro', 'braids', 'emo', 'wolfcut', 'quiff', 'bob'] as const;
export const MODEL_HATS = ['fedora', 'cowboy', 'bucket', 'bunny', 'horns', 'flowers', 'bow', 'party', 'viking', 'propeller', 'chef', 'antlers', 'tiara'] as const;
export const MODEL_BACKS = ['jetpack', 'sword', 'teddy'] as const;
export const HAIRS = ['none', 'short', 'swoop', 'spiky', 'long', 'bun', 'curly', 'mohawk', 'pigtails', 'buzz', ...MODEL_HAIRS] as const;
export const HATS = ['none', 'cap', 'beanie', 'tophat', 'crown', 'headphones', 'catears', 'halo', 'wizard', 'bandana', ...MODEL_HATS] as const;
export const FACES = ['smile', 'grin', 'happy', 'cool', 'wink', 'shock', 'angry', 'sleepy', 'tongue', 'blush'] as const;
export const SHIRTS = ['tee', 'stripes', 'hoodie', 'jacket', 'star', 'suit', 'sport', 'tank'] as const;
export const PANTS = ['jeans', 'plain', 'shorts', 'cargo', 'track'] as const;
export const BACKS = ['none', 'backpack', 'cape', 'wings', 'guitar', ...MODEL_BACKS] as const;
export const SLEEVES = ['short', 'long'] as const;

export type Hair = (typeof HAIRS)[number];
export type Hat = (typeof HATS)[number];
export type Face = (typeof FACES)[number];
export type ShirtStyle = (typeof SHIRTS)[number];
export type PantsStyle = (typeof PANTS)[number];
export type Back = (typeof BACKS)[number];
export type Sleeves = (typeof SLEEVES)[number];

/** display names for every item */
export const NICE: Record<string, string> = {
    none: 'None', short: 'Short', swoop: 'Swoop', spiky: 'Spiky', long: 'Long', bun: 'Bun', curly: 'Curly', mohawk: 'Mohawk', pigtails: 'Pigtails', buzz: 'Buzz Cut',
    cap: 'Cap', beanie: 'Beanie', tophat: 'Top Hat', crown: 'Crown', headphones: 'Headphones', catears: 'Cat Ears', halo: 'Halo', wizard: 'Wizard Hat', bandana: 'Bandana',
    smile: 'Smile', grin: 'Grin', happy: 'Happy', cool: 'Cool Shades', wink: 'Wink', shock: 'Shocked', angry: 'Grumpy', sleepy: 'Sleepy', tongue: 'Silly', blush: 'Blush',
    tee: 'T-Shirt', stripes: 'Stripes', hoodie: 'Hoodie', jacket: 'Jacket', star: 'Star Tee', suit: 'Suit', sport: 'Jersey', tank: 'Tank Top',
    jeans: 'Jeans', plain: 'Pants', shorts: 'Shorts', cargo: 'Cargo', track: 'Track Pants', backpack: 'Backpack', cape: 'Cape', wings: 'Wings', guitar: 'Guitar',
    fluffy: 'Fluffy', ponytail: 'Ponytail', spacebuns: 'Space Buns', wavy: 'Long Waves', afro: 'Afro', braids: 'Braids', emo: 'Side Fringe', wolfcut: 'Wolf Cut', quiff: 'Quiff', bob: 'Bob',
    fedora: 'Fedora', cowboy: 'Cowboy Hat', bucket: 'Bucket Hat', bunny: 'Bunny Ears', horns: 'Devil Horns', flowers: 'Flower Crown', bow: 'Big Bow', party: 'Party Hat', viking: 'Viking Helm',
    propeller: 'Propeller Cap', chef: 'Chef Hat', antlers: 'Antlers', tiara: 'Tiara', jetpack: 'Jetpack', sword: 'Sword', teddy: 'Teddy Pack',
};

/**
 * The look of a character. A type alias (not an interface) so it's assignable to the protocol's `Avatar`.
 * Colours are '#rrggbb'.
 */
export type AvatarConfig = {
    name: string;
    user: string;
    skin: string;
    face: Face;
    hair: Hair;
    hairColor: string;
    hat: Hat;
    hatColor: string;
    shirt: { style: ShirtStyle; color: string; color2: string; sleeves: Sleeves };
    pants: { style: PantsStyle; color: string };
    shoes: string;
    back: Back;
    backColor: string;
};

export const DEFAULT_AVATAR: AvatarConfig = {
    name: 'Wobbler', user: '', skin: '#f5cd9f', face: 'smile', hair: 'swoop', hairColor: '#a0522d', hat: 'none', hatColor: '#e74c3c',
    shirt: { style: 'jacket', color: '#1d1d1f', color2: '#3498db', sleeves: 'short' }, pants: { style: 'jeans', color: '#2d3436' }, shoes: '#ffffff', back: 'none', backColor: '#e74c3c',
};

/** hats that stick up high (the name tag goes a little higher) */
export const TALL_HATS: readonly Hat[] = ['tophat', 'wizard', 'halo', 'bunny', 'party', 'viking', 'chef', 'antlers'];

/** how far a hat is lifted to sit on top of a big hairdo */
export const HAIR_LIFT: Partial<Record<Hair, number>> = { spiky: 0.18, curly: 0.18, mohawk: 0.18, bun: 0.18, fluffy: 0.14, spacebuns: 0.1, afro: 0.5, wolfcut: 0.14, quiff: 0.22, bob: 0.08, wavy: 0.04, emo: 0.06 };

const randomUser = (rng: Rng) => 'Wobbler' + Math.floor(1000 + rng() * 9000);

export function randomAvatar(name?: string, rng: Rng = Math.random): AvatarConfig {
    return {
        name: (name || 'Guest').slice(0, 20), user: randomUser(rng), skin: pick(SKINS, rng), face: pick(FACES, rng), hair: pick(HAIRS.slice(1), rng), hairColor: pick(HAIR_COLORS, rng),
        hat: rng() < 0.45 ? pick(HATS.slice(1), rng) : 'none', hatColor: pick(COLORS, rng),
        shirt: { style: pick(SHIRTS, rng), color: pick(COLORS, rng), color2: pick(COLORS, rng), sleeves: rng() < 0.5 ? 'short' : 'long' },
        pants: { style: pick(PANTS, rng), color: pick(PANTS_COLORS, rng) },
        shoes: pick(SHOE_COLORS, rng), back: rng() < 0.25 ? pick(BACKS.slice(1), rng) : 'none', backColor: pick(COLORS, rng),
    };
}

const HEX = /^#[0-9a-fA-F]{6}$/;
/** v when it's in the list; missing -> the default look's value (d), anything else -> `bad` (as the old game did) */
const oneOf = <T extends string>(list: readonly T[], v: unknown, d: T, bad: T = d): T => (v === undefined || v === null ? d : typeof v === 'string' && (list as readonly string[]).includes(v) ? v as T : bad);
const colour = (v: unknown, d: string): string => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : d);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** anything (a saved avatar, one from the network) made into a complete, valid AvatarConfig */
export function fixAvatar(a: unknown, rng: Rng = Math.random): AvatarConfig {
    const d = DEFAULT_AVATAR, r = obj(a), sh = obj(r.shirt), pa = obj(r.pants);
    const user = typeof r.user === 'string' && /^[A-Za-z0-9_]{3,20}$/.test(r.user) ? r.user : randomUser(rng);
    return {
        name: String(typeof r.name === 'string' || typeof r.name === 'number' ? r.name : '').slice(0, 20) || d.name,
        user,
        skin: colour(r.skin, d.skin),
        face: oneOf(FACES, r.face, d.face, 'smile'),
        hair: oneOf(HAIRS, r.hair, d.hair),
        hairColor: colour(r.hairColor, d.hairColor),
        hat: oneOf(HATS, r.hat, d.hat, 'none'),
        hatColor: colour(r.hatColor, d.hatColor),
        shirt: { style: oneOf(SHIRTS, sh.style, d.shirt.style, 'tee'), color: colour(sh.color, d.shirt.color), color2: colour(sh.color2, d.shirt.color2), sleeves: oneOf(SLEEVES, sh.sleeves, d.shirt.sleeves) },
        pants: { style: oneOf(PANTS, pa.style, d.pants.style, 'jeans'), color: colour(pa.color, d.pants.color) },
        shoes: colour(r.shoes, d.shoes),
        back: oneOf(BACKS, r.back, d.back, 'none'),
        backColor: colour(r.backColor, d.backColor),
    };
}

/** a stable text key for an avatar's look (caches, "did it change") */
export const avatarKey = (a: AvatarConfig): string => JSON.stringify([a.skin, a.face, a.hair, a.hairColor, a.hat, a.hatColor, a.shirt, a.pants, a.shoes, a.back, a.backColor]);

/** every item an editor can show, by category */
export const AVATAR_ITEMS = { hair: HAIRS, hat: HATS, face: FACES, shirt: SHIRTS, pants: PANTS, back: BACKS } as const;
