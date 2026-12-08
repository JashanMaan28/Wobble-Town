// What an avatar can wear: the item lists, display names, the default look, randomAvatar() and fixAvatar().
// Pure data and functions (no three.js), shared by the editor UI, the network layer and the mesh builder.

import { pick, type Rng } from '../math';

export const SKINS = ['#ffe0bd', '#f5cd9f', '#eac086', '#d29b6c', '#b97a4f', '#8d5524', '#6b3e26', '#4a2a1a', '#f3f3f3', '#ffd166', '#a3d9ff', '#b8e994'] as const;
export const COLORS = ['#1d1d1f', '#ffffff', '#e74c3c', '#e67e22', '#f1c40f', '#2ecc71', '#1abc9c', '#3498db', '#2e86de', '#9b59b6', '#ff6fae', '#95a5a6', '#34495e', '#8b5a2b', '#c0392b', '#7f8c8d', '#ffd9e8', '#0b3d91'] as const;
export const HAIR_COLORS = ['#1b1b1b', '#3b2416', '#6b3f1f', '#a0522d', '#c68642', '#e6be8a', '#f5e6a8', '#d35400', '#c0392b', '#ff6fae', '#3498db', '#9b59b6', '#ecf0f1', '#2ecc71'] as const;
export const PANTS_COLORS = ['#2d3436', '#34495e', '#0b3d91', '#7f8c8d', '#8b5a2b', '#1d1d1f', '#c0392b', '#ecf0f1'] as const;
export const SHOE_COLORS = ['#ffffff', '#1d1d1f', '#e74c3c', '#3498db', '#8b5a2b'] as const;
/**
 * The accessories, all modelled and textured in Blender (art/blender, loaded by models.ts): hair, hats, face items
 * (glasses, masks), neck items, shoulder pets and back items. 'none' is the only one that isn't a model.
 */
export const MODEL_HAIRS = ['kpop', 'messy', 'spiky', 'fluffy', 'sidepart', 'curly', 'buzz', 'swoop', 'wolfcut', 'bob', 'messybun', 'buns', 'afro', 'long', 'wavy', 'ponytail', 'twintails'] as const;
export const MODEL_HATS = ['cap', 'capback', 'beanie', 'catbeanie', 'bucket', 'frog', 'cowboy', 'tophat', 'witch', 'straw', 'crown', 'tiara', 'headphones', 'halo', 'horns', 'bunny', 'sprout'] as const;
export const MODEL_FACEACC = ['shades', 'round', 'heart', 'stars', 'visor', 'goggles', 'mask', 'eyepatch'] as const;
export const MODEL_NECKS = ['scarf', 'chain', 'bowtie', 'pearls', 'bandana', 'phones', 'bell'] as const;
export const MODEL_SHOULDERS = ['kitty', 'duck', 'parrot', 'froggy', 'slime', 'dragon'] as const;
export const MODEL_BACKS = ['angel', 'bat', 'fairy', 'backpack', 'cape', 'katana', 'guitar', 'jetpack', 'teddy', 'skateboard'] as const;
export const HAIRS = ['none', ...MODEL_HAIRS] as const;
export const HATS = ['none', ...MODEL_HATS] as const;
export const FACEACCS = ['none', ...MODEL_FACEACC] as const;
export const NECKS = ['none', ...MODEL_NECKS] as const;
export const SHOULDERS = ['none', ...MODEL_SHOULDERS] as const;
export const FACES = ['smile', 'grin', 'happy', 'cool', 'wink', 'shock', 'angry', 'sleepy', 'tongue', 'blush'] as const;
export const SHIRTS = ['tee', 'stripes', 'hoodie', 'jacket', 'star', 'suit', 'sport', 'tank'] as const;
export const PANTS = ['jeans', 'plain', 'shorts', 'cargo', 'track'] as const;
export const BACKS = ['none', ...MODEL_BACKS] as const;
export const SLEEVES = ['short', 'long'] as const;

export type Hair = (typeof HAIRS)[number];
export type Hat = (typeof HATS)[number];
export type Face = (typeof FACES)[number];
export type ShirtStyle = (typeof SHIRTS)[number];
export type PantsStyle = (typeof PANTS)[number];
export type Back = (typeof BACKS)[number];
export type FaceAcc = (typeof FACEACCS)[number];
export type Neck = (typeof NECKS)[number];
export type Shoulder = (typeof SHOULDERS)[number];
export type Sleeves = (typeof SLEEVES)[number];

/** display names for every item */
export const NICE: Record<string, string> = {
    none: 'None',
    smile: 'Smile', grin: 'Grin', happy: 'Happy', cool: 'Cool Shades', wink: 'Wink', shock: 'Shocked', angry: 'Grumpy', sleepy: 'Sleepy', tongue: 'Silly', blush: 'Blush',
    tee: 'T-Shirt', stripes: 'Stripes', hoodie: 'Hoodie', jacket: 'Jacket', star: 'Star Tee', suit: 'Suit', sport: 'Jersey', tank: 'Tank Top',
    jeans: 'Jeans', plain: 'Pants', shorts: 'Shorts', cargo: 'Cargo', track: 'Track Pants',
    kpop: 'Curtain Fringe', messy: 'Messy Anime', spiky: 'Spiky Hero', fluffy: 'Fluffy', sidepart: 'Side Part', curly: 'Curly Top', buzz: 'Buzz Cut', swoop: 'Side Swoop',
    wolfcut: 'Wolf Cut', bob: 'Bob', messybun: 'Messy Bun', buns: 'Space Buns', afro: 'Afro', long: 'Long Straight', wavy: 'Long Waves', ponytail: 'Ponytail', twintails: 'Twin Tails',
    cap: 'Cap', capback: 'Backwards Cap', beanie: 'Beanie', catbeanie: 'Cat Beanie', bucket: 'Bucket Hat', frog: 'Frog Hat', cowboy: 'Cowboy Hat', tophat: 'Top Hat', witch: 'Witch Hat',
    straw: 'Straw Hat', crown: 'Crown', tiara: 'Tiara', headphones: 'Headphones', halo: 'Halo', horns: 'Devil Horns', bunny: 'Bunny Ears', sprout: 'Sprout',
    shades: 'Shades', round: 'Round Glasses', heart: 'Heart Shades', stars: 'Star Shades', visor: 'Cyber Visor', goggles: 'Ski Goggles', mask: 'Face Mask', eyepatch: 'Eye Patch',
    scarf: 'Scarf', chain: 'Gold Chain', bowtie: 'Bow Tie', pearls: 'Pearls', bandana: 'Bandana', phones: 'Neck Phones', bell: 'Bell Collar',
    kitty: 'Kitty', duck: 'Duckling', parrot: 'Parrot', froggy: 'Froggy', slime: 'Slime', dragon: 'Baby Dragon',
    angel: 'Angel Wings', bat: 'Bat Wings', fairy: 'Fairy Wings', backpack: 'Backpack', cape: 'Cape', katana: 'Katana', guitar: 'Guitar', jetpack: 'Jetpack', teddy: 'Teddy Pack', skateboard: 'Skateboard',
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
    /** glasses and masks, the neck item and the pet on the shoulder; accColor tints the ones that take a colour */
    faceAcc: FaceAcc;
    neck: Neck;
    shoulder: Shoulder;
    accColor: string;
};

export const DEFAULT_AVATAR: AvatarConfig = {
    name: 'Wobbler', user: '', skin: '#f5cd9f', face: 'smile', hair: 'kpop', hairColor: '#6b3f1f', hat: 'none', hatColor: '#e74c3c',
    shirt: { style: 'jacket', color: '#1d1d1f', color2: '#3498db', sleeves: 'short' }, pants: { style: 'jeans', color: '#2d3436' }, shoes: '#ffffff', back: 'none', backColor: '#e74c3c',
    faceAcc: 'none', neck: 'none', shoulder: 'none', accColor: '#e74c3c',
};

/** hats that stick up high (the name tag goes a little higher) */
export const TALL_HATS: readonly Hat[] = ['tophat', 'witch', 'halo', 'bunny', 'horns', 'sprout', 'crown'];

/** how far a hat is lifted to sit on top of a big hairdo (measured from the models: how far each sticks up past the usual) */
export const HAIR_LIFT: Partial<Record<Hair, number>> = { afro: 0.5, spiky: 0.3, buns: 0.22, messybun: 0.22, fluffy: 0.2, curly: 0.1, sidepart: 0.05, swoop: 0.05 };

/** how much of that lift a hat takes: headphones wrap the head and stay put, a tiara sits in the hair */
export const HAT_LIFT: Partial<Record<Hat, number>> = { headphones: 0, tiara: 0.5, bunny: 0.6 };

const randomUser = (rng: Rng) => 'Wobbler' + Math.floor(1000 + rng() * 9000);

export function randomAvatar(name?: string, rng: Rng = Math.random): AvatarConfig {
    return {
        name: (name || 'Guest').slice(0, 20), user: randomUser(rng), skin: pick(SKINS, rng), face: pick(FACES, rng), hair: pick(HAIRS.slice(1), rng), hairColor: pick(HAIR_COLORS, rng),
        hat: rng() < 0.45 ? pick(HATS.slice(1), rng) : 'none', hatColor: pick(COLORS, rng),
        shirt: { style: pick(SHIRTS, rng), color: pick(COLORS, rng), color2: pick(COLORS, rng), sleeves: rng() < 0.5 ? 'short' : 'long' },
        pants: { style: pick(PANTS, rng), color: pick(PANTS_COLORS, rng) },
        shoes: pick(SHOE_COLORS, rng), back: rng() < 0.25 ? pick(BACKS.slice(1), rng) : 'none', backColor: pick(COLORS, rng),
        faceAcc: rng() < 0.2 ? pick(FACEACCS.slice(1), rng) : 'none', neck: rng() < 0.2 ? pick(NECKS.slice(1), rng) : 'none',
        shoulder: rng() < 0.12 ? pick(SHOULDERS.slice(1), rng) : 'none', accColor: pick(COLORS, rng),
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
        faceAcc: oneOf(FACEACCS, r.faceAcc, d.faceAcc, 'none'),
        neck: oneOf(NECKS, r.neck, d.neck, 'none'),
        shoulder: oneOf(SHOULDERS, r.shoulder, d.shoulder, 'none'),
        accColor: colour(r.accColor, d.accColor),
    };
}

/** a stable text key for an avatar's look (caches, "did it change") */
export const avatarKey = (a: AvatarConfig): string => JSON.stringify([a.skin, a.face, a.hair, a.hairColor, a.hat, a.hatColor, a.shirt, a.pants, a.shoes, a.back, a.backColor, a.faceAcc, a.neck, a.shoulder, a.accColor]);

/** every item an editor can show, by category */
export const AVATAR_ITEMS = { hair: HAIRS, hat: HATS, face: FACES, shirt: SHIRTS, pants: PANTS, back: BACKS, faceAcc: FACEACCS, neck: NECKS, shoulder: SHOULDERS } as const;
