// What an item box gives you: the further back you are, the better the odds of a turbo or an orb.
import type { ItemId } from './constants';

/** weights for each item at `place` out of `n` racers (1 = first) */
export function itemWeights(place: number, n: number): Record<ItemId, number> {
    const back = (place - 1) / Math.max(1, n - 1);
    return { turbo: 1 + back * 3, orb: 1 + back * 1.5, oil: 2 - back * 1.2, shield: 1.6 - back * 0.8 };
}

export function pickItem(place: number, n: number, rnd: () => number = Math.random): ItemId {
    const w = itemWeights(place, n);
    let tot = 0; for (const x in w) tot += w[x as ItemId];
    let r = rnd() * tot;
    for (const x in w) { r -= w[x as ItemId]; if (r <= 0) return x as ItemId; }
    return 'turbo';
}

/** how long each item lasts or how strong it is, carried over from the old game */
export const ITEM = {
    /** a turbo boosts you this long */
    turbo: 1.5,
    /** a shield lasts this long, and is used up by the first hit */
    shield: 9,
    /** an oil slick stays this long */
    oilLife: 30,
    oilR: 3.1,
    /** an orb flies this long */
    orbLife: 5,
    orbR: 3.8,
    /** spun out for this long, then can't be hit again for a moment */
    spin: 1.2,
    inv: 1.8,
    /** a box rolls this long before you get your item, and comes back after this */
    roll: 1.1,
    boxBack: 2.5,
    boxR: 3.8,
} as const;
