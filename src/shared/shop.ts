// The avatar shop: the items you unlock with Wobux, and what each costs. Shared by the server (which sells them and
// strips them from the look of anyone who doesn't own them) and the client (the Locker and the item lists).
// Minigame passes are sold here too (slot 'gumpass': Wobble Gum's), bought and owned the same way but never worn.
// So are minigame cosmetics (slot 'soccerskin': Wobble Soccer's premium skins), picked in that game's lobby.
//
// The items are modelled in Sculta (art/sculta/avatar, built into public/avatar/plus/*.glb). Every item that was
// in the game before the shop stays free.

/** where an item is worn: the avatar field it goes in */
export type ShopSlot = 'hat' | 'faceAcc' | 'neck' | 'shoulder' | 'back' | 'pkg';

export const SHOP_SLOTS: readonly ShopSlot[] = ['hat', 'faceAcc', 'neck', 'shoulder', 'back', 'pkg'];

/** a pass or cosmetic for a minigame: bought with Wobux like an item, never worn on the avatar */
export type PassSlot = 'gumpass' | 'soccerskin';

export interface ShopItem {
    id: string;
    slot: ShopSlot | PassSlot;
    name: string;
    /** in Wobux */
    price: number;
    /** shows a "Rare" / "Legendary" ribbon in the Locker */
    tier: 'common' | 'rare' | 'epic' | 'legendary';
}

const T = (slot: ShopSlot | PassSlot, tier: ShopItem['tier'], list: [string, string, number][]): ShopItem[] => list.map(([id, name, price]) => ({ id, slot, name, price, tier }));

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
    // ---- Wobble Soccer premium skins (the id is the skin's id: games/soccer/cosmetics, rigs in games/soccer/premium) ----
    ...T('soccerskin', 'legendary', [['soccer_sigma', 'Mr. Sigma', 100000]]),
    ...T('soccerskin', 'epic', [['soccer_kraken', 'Kraken', 5000]]),
];

export const SHOP: ReadonlyMap<string, ShopItem> = new Map(SHOP_ITEMS.map((i) => [i.id, i]));

/** the ids sold in one slot, in shop order */
export const shopIds = (slot: ShopSlot): string[] => SHOP_ITEMS.filter((i) => i.slot === slot).map((i) => i.id);

/** true for an item you have to buy */
export const isPremium = (id: unknown): boolean => typeof id === 'string' && SHOP.has(id);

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

// ---------- minigame cosmetics: shop items picked in a game's lobby ----------

/** where each minigame-cosmetic slot is picked: the game, the lobby pick's key, and what it falls back to unowned */
export const PICK_SLOTS: Readonly<Partial<Record<PassSlot, { game: string; key: string; def: string }>>> = {
    soccerskin: { game: 'soccer', key: 'skin', def: 'classic' },
};

/** the shop item behind a game's lobby choice, if that choice is sold */
export function pickItem(game: string, key: string, value: unknown): ShopItem | undefined {
    const item = typeof value === 'string' ? SHOP.get(value) : undefined;
    const at = item && PICK_SLOTS[item.slot as PassSlot];
    return at && at.game === game && at.key === key ? item : undefined;
}

/** true when a lobby pick for `game` has any shop item in it (only then is ownership worth looking up) */
export function premiumPickIn(game: string, pick: unknown): boolean {
    if (!pick || typeof pick !== 'object' || Array.isArray(pick)) return false;
    return Object.entries(pick as Record<string, unknown>).some(([k, v]) => !!pickItem(game, k, v));
}

/**
 * A lobby pick with every shop item its player doesn't own swapped for the free default. Returns the same object
 * when nothing changed. `owned` null: owns nothing (a guest, a bot).
 */
export function stripPick<T>(game: string, pick: T, owned: ReadonlySet<string> | readonly string[] | null): T {
    if (!pick || typeof pick !== 'object' || Array.isArray(pick)) return pick;
    const has = (id: string) => !!owned && (Array.isArray(owned) ? (owned as readonly string[]).includes(id) : (owned as ReadonlySet<string>).has(id));
    let out: Record<string, unknown> | null = null;
    for (const [k, v] of Object.entries(pick as Record<string, unknown>)) {
        const item = pickItem(game, k, v);
        if (item && !has(item.id)) { out ??= { ...(pick as Record<string, unknown>) }; out[k] = PICK_SLOTS[item.slot as PassSlot]!.def; }
    }
    return (out ?? pick) as T;
}
