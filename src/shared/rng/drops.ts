// Cosmetics that can drop from a roll, on top of the aura. Very rare on purpose. Only for accounts (a guest's rolls
// are kept nowhere), and decided by the server with its own randomness (server/rng.ts): a drop goes straight into
// the account's owned items (the shop's `owned` table), so it can be worn anywhere, and the World strips it from
// the look of anyone who doesn't own it, as it does every shop item.
//
// Two kinds:
//   - exclusive items (shared/shop.ts, `drop: true`): never sold, each with its own "1 in n"
//   - a Lucky Find: any shop item you don't own yet, the cheaper ones more likely
//
// Luck helps, but only by its square root, so potions can't turn drops into something you buy.

import { SHOP_ITEMS, type ShopItem } from '../shop';

/** the exclusive items and their odds, rarest first */
export const DROPS: readonly { id: string; n: number }[] = [
    { id: 'rng_rift', n: 50_000_000 },
    { id: 'rng_crown', n: 10_000_000 },
    { id: 'rng_wings', n: 2_500_000 },
    { id: 'rng_wisp', n: 1_000_000 },
    { id: 'rng_visor', n: 600_000 },
    { id: 'rng_halo', n: 400_000 },
    { id: 'rng_pendant', n: 250_000 },
];
/** one roll in this many (before luck) gives a Lucky Find. All together, about one roll in 68,000 drops something:
 *  at the base roll speed and luck, one drop for every 40 hours or so of rolling */
export const LUCKY_FIND_N = 200_000;
/** a Lucky Find is never worth more than this many Wobux, so rolling can't stand in for the shop */
export const FIND_MAX_PRICE = 2500;

/** the shop items a Lucky Find can give: cheaper things you wear that are on sale (not passes, not exclusives) */
export const FINDABLE: readonly ShopItem[] = SHOP_ITEMS.filter((i) => !i.drop && i.slot !== 'gumpass' && (i.tier === 'common' || i.tier === 'rare') && i.price <= FIND_MAX_PRICE);

/** how much a drop's chance is multiplied by at this luck */
export const dropLuck = (luck: number): number => Math.sqrt(Math.max(1, luck));

/**
 * Does this roll drop a cosmetic? `owned` says what the account has already. Returns the item's id, or null.
 * Exclusives come first (rarest first); an exclusive you already own can't drop again.
 */
export function rollDrop(luck: number, owned: (id: string) => boolean, rng: () => number): string | null {
    const k = dropLuck(luck);
    for (const d of DROPS) if (rng() < k / d.n && !owned(d.id)) return d.id;
    if (rng() < k / LUCKY_FIND_N) {
        const left = FINDABLE.filter((i) => !owned(i.id));
        if (!left.length) return null;
        // cheaper items are likelier: weight 1 / sqrt(price)
        const w = left.map((i) => 1 / Math.sqrt(Math.max(1, i.price)));
        let r = rng() * w.reduce((a, b) => a + b, 0);
        for (let i = 0; i < left.length; i++) { r -= w[i]!; if (r < 0) return left[i]!.id; }
        return left[left.length - 1]!.id;
    }
    return null;
}

/** the "1 in n" a drop shows in the Locker (exclusives only) */
export const dropOdds = (id: string): number | null => DROPS.find((d) => d.id === id)?.n ?? null;
