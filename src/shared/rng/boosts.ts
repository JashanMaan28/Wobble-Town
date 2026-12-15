// What makes Wobble RNG luckier or faster, besides the biome: potions (bought with Wobux at the shrine's stall,
// kept until you drink them) and charms (crafted for good out of auras you've rolled). The server keeps both and
// works out every roll's luck from them (server/rng.ts); the client only shows them.
//
// Timed potions: drinking one starts (or lengthens) its effect; drinking more of the same adds time, never
// strength, up to MAX_POTION_MS. Different potions add up. The Starburst works on your next roll only.

export type PotionId = 'lucky' | 'fortune' | 'haste' | 'starburst';

export interface Potion {
    id: PotionId;
    name: string;
    /** in Wobux */
    price: number;
    /** added to luck while it lasts (0.5 = +50%) */
    luck?: number;
    /** added to roll speed while it lasts (0.3 = 30% faster) */
    speed?: number;
    /** how long one lasts */
    ms?: number;
    /** multiplies the luck of your next roll only */
    once?: number;
    col: string;
    line: string;
}

const MIN = 60_000;

export const POTIONS: Record<PotionId, Potion> = {
    lucky: { id: 'lucky', name: 'Clover Tonic', price: 40, luck: 0.5, ms: 10 * MIN, col: '#51cf66', line: '+50% luck for 10 minutes' },
    fortune: { id: 'fortune', name: 'Jackpot Brew', price: 120, luck: 1.5, ms: 15 * MIN, col: '#ffd43b', line: '+150% luck for 15 minutes' },
    haste: { id: 'haste', name: 'Zoom Fizz', price: 60, speed: 0.3, ms: 10 * MIN, col: '#4dabf7', line: 'Roll 30% faster for 10 minutes' },
    starburst: { id: 'starburst', name: 'Starburst Potion', price: 600, once: 1000, col: '#ff5fa2', line: 'Your next roll has ×1,000 luck' },
};
export const POTION_IDS = Object.keys(POTIONS) as PotionId[];
export const isPotion = (v: unknown): v is PotionId => typeof v === 'string' && Object.hasOwn(POTIONS, v);

/** a timed potion's effect can't be stacked past this much time left */
export const MAX_POTION_MS = 60 * MIN;
/** potions of one kind you can keep */
export const MAX_POTIONS = 99;
/** potions you can buy at once */
export const MAX_BUY = 10;

export interface Charm {
    id: string;
    name: string;
    luck?: number;
    speed?: number;
    /** the auras it's made from (they're used up) */
    need: Record<string, number>;
    /** has to be made first */
    after?: string;
    col: string;
}

export const CHARMS: readonly Charm[] = [
    { id: 'clover', name: 'Clover Charm', luck: 0.1, need: { clover: 25, sherbet: 10, cinder: 3 }, col: '#51cf66' },
    // (made from auras that luck doesn't push out of reach: an aura stops rolling once luck passes its "1 in n")
    { id: 'tide', name: 'Tide Charm', speed: 0.15, need: { bubblegum: 30, tidepool: 10, frostbite: 2 }, col: '#3bc9db' },
    { id: 'star', name: 'Star Charm', luck: 0.25, need: { lantern: 40, lighthouse: 3, stardust: 2, thunderclap: 1 }, after: 'clover', col: '#b197fc' },
    { id: 'crown', name: 'Crown Charm', luck: 0.5, speed: 0.1, need: { glowworm: 120, carousel: 3, prism: 1, finale: 1 }, after: 'star', col: '#ffc233' },
];
export const CHARM: ReadonlyMap<string, Charm> = new Map(CHARMS.map((c) => [c.id, c]));

/** one roll takes this long with no speed bonus */
export const BASE_ROLL_MS = 2200;
/** and never less than this */
export const MIN_ROLL_MS = 900;

/** the potions running right now: when each timed one runs out, and how many Starbursts are waiting on the next roll */
export interface Effects { lucky?: number; fortune?: number; haste?: number; star?: number }

export interface Boosts {
    /** luck before the biome and the bonus roll: 1 + potions + charms */
    luck: number;
    /** roll speed: 1 + potions + charms */
    speed: number;
}

export function boostsOf(fx: Effects, charms: readonly string[], now: number): Boosts {
    let luck = 1, speed = 1;
    for (const id of ['lucky', 'fortune', 'haste'] as const) {
        const until = fx[id] ?? 0;
        if (until > now) { luck += POTIONS[id].luck ?? 0; speed += POTIONS[id].speed ?? 0; }
    }
    for (const id of charms) { const c = CHARM.get(id); if (c) { luck += c.luck ?? 0; speed += c.speed ?? 0; } }
    return { luck, speed };
}

/** how long one roll takes at this speed */
export const rollMs = (speed: number): number => Math.max(MIN_ROLL_MS, Math.round(BASE_ROLL_MS / Math.max(1, speed)));

/** every GIFT_EVERY-th roll puts a free Clover Tonic in your bag (so Wobux aren't the only way to get one) */
export const GIFT_EVERY = 500;
/** auto-roll keeps going this long after you're marked away (3 minutes without input), then waits for you */
export const AWAY_ROLL_MS = 15 * MIN;

/** every BONUS_EVERY-th roll (lucky number seven) has BONUS_LUCK times the luck */
export const BONUS_EVERY = 7, BONUS_LUCK = 1.7;
/** is roll number `k` (counting from 1) a bonus roll? */
export const isBonusRoll = (k: number): boolean => k > 0 && k % BONUS_EVERY === 0;
