// The avatar shop: the items you unlock with Wobux, and what each costs. Shared by the server (which sells them and
// strips them from the look of anyone who doesn't own them) and the client (the Locker and the item lists).
// Minigame passes are sold here too (slot 'gumpass': Wobble Gum's), bought and owned the same way but never worn.
//
// The items are modelled in Sculta (art/sculta/avatar, built into public/avatar/plus/*.glb). Every item that was
// in the game before the shop stays free.

/** where an item is worn: the avatar field it goes in */
export type ShopSlot = 'hat' | 'faceAcc' | 'neck' | 'shoulder' | 'back' | 'pkg';

export const SHOP_SLOTS: readonly ShopSlot[] = ['hat', 'faceAcc', 'neck', 'shoulder', 'back', 'pkg'];

/** a pass for a minigame: bought with Wobux like an item, never worn */
export type PassSlot = 'gumpass';

export interface ShopItem {
    id: string;
    slot: ShopSlot | PassSlot;
    name: string;
    /** in Wobux */
    price: number;
    /** shows a "Rare" / "Legendary" ribbon in the Locker */
    tier: 'common' | 'rare' | 'epic' | 'legendary';
    drop?: true;
}

const T = (slot: ShopSlot | PassSlot, tier: ShopItem['tier'], list: [string, string, number][]): ShopItem[] => list.map(([id, name, price]) => ({ id, slot, name, price, tier }));
/** an item that only drops from Wobble RNG */
const D = (id: string, slot: ShopSlot, tier: ShopItem['tier'], name: string): ShopItem => ({ id, slot, name, price: 0, tier, drop: true });

export const SHOP_ITEMS: readonly ShopItem[] = [
    // ---- hats ----
    ...T('hat', 'legendary', [
        ['dreadcowl', 'Dread Cowl', 25000], ['frostcowl', 'Frost Cowl', 20000], ['embercowl', 'Ember Cowl', 20000],
        ['voidcowl', 'Void Cowl', 22000], ['goldcowl', 'Gilded Cowl', 30000],
    ]),
    ...T('hat', 'epic', [
        ['valorhelm', 'Valor Wing Helm', 9000], ['stormhelm', 'Storm Wing Helm', 11000], ['sunhelm', 'Sunwing Helm', 14000], ['nighthelm', 'Nightwing Helm', 12000],
        ['emperor', "Emperor's Crown", 8000], ['starcrown', 'Star Crown', 6000],
    ]),
    ...T('hat', 'rare', [
        ['icecrown', 'Ice Crown', 3500], ['flamecrown', 'Flame Crown', 3500], ['sparkfedora', 'Sparkle Fedora', 4000],
        ['greathelm', 'Knight Helm', 1800], ['kabuto', 'Samurai Helm', 2200], ['spacehelm', 'Space Helmet', 2000], ['sharkhat', 'Shark Hat', 1500],
    ]),
    ...T('hat', 'common', [
        ['fedora', 'Fedora', 400], ['cone', 'Traffic Cone', 150], ['tricorn', 'Pirate Hat', 500], ['viking', 'Viking Helm', 750],
        ['chef', 'Chef Hat', 250], ['party', 'Party Hat', 100], ['wizard', 'Star Wizard Hat', 600], ['propeller', 'Propeller Cap', 300], ['antlers', 'Antlers', 450],
    ]),
    // ---- face ----
    ...T('faceAcc', 'rare', [['vrset', 'VR Headset', 1500], ['foxmask', 'Fox Mask', 1200], ['masquerade', 'Masquerade Mask', 1800]]),
    ...T('faceAcc', 'common', [['monocle', 'Monocle', 350], ['aviators', 'Aviators', 300], ['ninjamask', 'Ninja Mask', 400], ['pixelshades', 'Pixel Shades', 500]]),
    // ---- neck ----
    ...T('neck', 'epic', [['diamondchain', 'Diamond Chain', 7500]]),
    ...T('neck', 'rare', [['ruff', 'Royal Collar', 1200], ['medal', 'Gold Medal', 1000]]),
    ...T('neck', 'common', [['lei', 'Flower Lei', 250], ['necktie', 'Necktie', 150], ['spikecollar', 'Spike Collar', 400]]),
    // ---- shoulder pets ----
    ...T('shoulder', 'epic', [['phoenix', 'Baby Phoenix', 6000]]),
    ...T('shoulder', 'rare', [['drone', 'Robo Drone', 2000], ['ghost', 'Ghostie', 1200]]),
    ...T('shoulder', 'common', [['penguin', 'Penguin', 600], ['axolotl', 'Axolotl', 700]]),
    // ---- back ----
    ...T('back', 'legendary', [['phoenixwings', 'Phoenix Wings', 18000], ['crystalwings', 'Crystal Wings', 15000]]),
    ...T('back', 'epic', [['dragonwings', 'Dragon Wings', 9000], ['mechwings', 'Mecha Wings', 8000], ['greatsword', 'Greatsword', 5000]]),
    ...T('back', 'rare', [['royalcape', 'Royal Cape', 2500], ['rocketpack', 'Rocket Pack', 2200], ['butterfly', 'Butterfly Wings', 1500]]),
    ...T('back', 'common', [['turtleshell', 'Turtle Shell', 500]]),
    // ---- packages: whole characters ----
    ...T('pkg', 'epic', [['mecha', 'Mecha Bot', 3000], ['knight', 'Iron Knight', 2800], ['astro', 'Space Explorer', 2500]]),
    ...T('pkg', 'rare', [['rex', 'Rex Suit', 1800], ['pumpkin', 'Pumpkin Jack', 1500], ['bones', 'Bone Buddy', 1500], ['ginger', 'Gingerbread', 1200], ['snowpal', 'Snowpal', 1200]]),
    // ---- Wobble Gum passes (games/gum: what each does is in pets.ts GUM_PASSES) ----
    ...T('gumpass', 'legendary', [
        ['gum_fast', 'Fast Summon', 1000], ['gum_x10', 'Summon 10x', 1000], ['gum_luck', 'Extra Luck', 1000], ['gum_trash', 'Auto Pet Delete', 1000], ['gum_auto', 'Auto Summon', 1000],
    ]),
    // ---- Wobble RNG drops: never sold (the odds are in shared/rng/drops.ts) ----
    D('rng_pendant', 'neck', 'epic', 'Clover Pendant'),
    D('rng_halo', 'hat', 'epic', 'Lucky Halo'),
    D('rng_visor', 'faceAcc', 'epic', 'Odds Visor'),
    D('rng_wisp', 'shoulder', 'legendary', 'Fortune Wisp'),
    D('rng_wings', 'back', 'legendary', 'Starlight Wings'),
    D('rng_crown', 'hat', 'legendary', 'Crown of Odds'),
    D('rng_rift', 'back', 'legendary', 'Rift Ring'),
    D('rng_jackpot', 'hat', 'legendary', 'Jackpot Topper'),
    D('rng_cloverbeanie', 'hat', 'epic', 'Four-Leaf Beanie'),
    D('rng_dicehalo', 'hat', 'legendary', 'Dicey Halo'),
    D('rng_oddsmaker', 'hat', 'legendary', 'Oddsmaker\'s Hat'),
    D('rng_comet', 'hat', 'epic', 'Comet Crest'),
    D('rng_monocle', 'faceAcc', 'epic', 'Monocle of Fortune'),
    D('rng_sevens', 'faceAcc', 'epic', 'Lucky Sevens'),
    D('rng_starmask', 'faceAcc', 'legendary', 'Starlit Mask'),
    D('rng_horseshoe', 'neck', 'epic', 'Horseshoe Torc'),
    D('rng_raffle', 'neck', 'rare', 'Raffle Scarf'),
    D('rng_coinchain', 'neck', 'epic', 'Coin Chain'),
    D('rng_fortunekitty', 'shoulder', 'epic', 'Fortune Kitty'),
    D('rng_pocketmoon', 'shoulder', 'legendary', 'Pocket Moon'),
    D('rng_dicedrone', 'shoulder', 'epic', 'Dice Drone'),
    D('rng_cardwings', 'back', 'legendary', 'Card Wings'),
    D('rng_hourglass', 'back', 'legendary', 'Hourglass Pack'),
    D('rng_auroracape', 'back', 'legendary', 'Aurora Cape'),
    D('rng_prizewheel', 'back', 'legendary', 'Prize Wheel'),
    D('rng_golden', 'pkg', 'legendary', 'Golden Wobbler'),
    D('rng_starchild', 'pkg', 'legendary', 'Starchild'),
    D('rng_frostantlers', 'hat', 'epic', 'Frost Antlers'),
    D('rng_raincloud', 'shoulder', 'epic', 'Rain Cloud Buddy'),
    D('rng_meteorshard', 'neck', 'legendary', 'Meteor Shard'),
    D('rng_crimsonhorns', 'hat', 'legendary', 'Moonlit Horns'),
    D('rng_glitchvisor', 'faceAcc', 'legendary', 'Glitch Visor'),
];

export const SHOP: ReadonlyMap<string, ShopItem> = new Map(SHOP_ITEMS.map((i) => [i.id, i]));

/** the ids sold in one slot, in shop order */
export const shopIds = (slot: ShopSlot): string[] => SHOP_ITEMS.filter((i) => i.slot === slot).map((i) => i.id);

/** true for an item you have to own (bought, or dropped from Wobble RNG) */
export const isPremium = (id: unknown): boolean => typeof id === 'string' && SHOP.has(id);

/** true for an item that only drops from Wobble RNG (never sold) */
export const isDrop = (id: unknown): boolean => typeof id === 'string' && !!SHOP.get(id)?.drop;

/**
 * The look with every shop item its wearer doesn't own taken off ('none'). Works on any avatar-shaped object (one
 * from the network too); returns the same object when nothing changed. `owned` null: owns nothing (a guest).
 */
export function stripUnowned<T extends Record<string, unknown>>(av: T, owned: ReadonlySet<string> | readonly string[] | null): T {
    const has = (id: string) => !!owned && (Array.isArray(owned) ? (owned as readonly string[]).includes(id) : (owned as ReadonlySet<string>).has(id));
    let out: T | null = null;
    for (const slot of SHOP_SLOTS) {
        const v = av[slot];
        const item = typeof v === 'string' ? SHOP.get(v) : undefined;
        if (item && item.slot === slot && !has(v as string)) { out ??= { ...av }; (out as Record<string, unknown>)[slot] = 'none'; }
    }
    return out ?? av;
}

/** the shop items a look wears */
export const premiumIn = (av: Record<string, unknown>): string[] => SHOP_SLOTS.map((s) => av[s]).filter((v): v is string => isPremium(v));
