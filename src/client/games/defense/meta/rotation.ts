// Everything that changes on the clock: the featured banner, the challenges, the hot units and the quests.
// Worked out from the time alone, so every player sees the same rotation without a server.

import type { Rarity } from '../core/defs';
import { hashSeed, Rng } from '../core/rng';
import { unitsOf, WORLDS } from '../content/index';
import { CHALLENGES } from '../content/modifiers';
import { DAILY, DAILY_COUNT, WEEKLY, WEEKLY_COUNT, type QuestDef } from '../content/quests';

export const HOUR = 3600_000;
export const DAY = 24 * HOUR;
export const BANNER_EVERY = 6 * HOUR;
export const CHALLENGE_EVERY = HOUR / 2;

export const bannerKey = (now: number): number => Math.floor(now / BANNER_EVERY);
export const challengeKey = (now: number): number => Math.floor(now / CHALLENGE_EVERY);
export const dayKey = (now: number): number => Math.floor(now / DAY);
/** weeks start on Monday (1 Jan 1970 was a Thursday) */
export const weekKey = (now: number): number => Math.floor((dayKey(now) + 3) / 7);
/** when the thing with this period changes next */
export const nextChange = (now: number, every: number): number => (Math.floor(now / every) + 1) * every;

function pickN<T>(list: readonly T[], n: number, seed: number): T[] {
    const rng = new Rng(seed), pool = [...list], out: T[] = [];
    while (out.length < n && pool.length) out.push(pool.splice(rng.int(pool.length), 1)[0]!);
    return out;
}

/** the two featured units: one Epic, and a Legendary or a Mythic in turn */
export function featured(now: number): Partial<Record<Rarity, string>> {
    const k = bannerKey(now);
    const top: Rarity = k % 2 === 0 ? 'legendary' : 'mythic';
    const epic = pickN(unitsOf('epic'), 1, hashSeed('banner', k, 'epic'))[0];
    const big = pickN(unitsOf(top), 1, hashSeed('banner', k, top))[0];
    const out: Partial<Record<Rarity, string>> = {};
    if (epic) out.epic = epic.id;
    if (big) out[top] = big.id;
    return out;
}

export interface Challenge { slot: number; world: string; act: string; mod: string }

/** one challenge per world: one of its first five acts with a twist */
export function challenges(now: number): Challenge[] {
    const k = challengeKey(now);
    const mods = pickN(CHALLENGES, WORLDS.length, hashSeed('chal', k));
    return WORLDS.map((w, i) => {
        const act = w.acts[new Rng(hashSeed('chal', k, w.id)).int(Math.min(5, w.acts.length))]!;
        return { slot: i, world: w.id, act: act.id, mod: mods[i % mods.length]! };
    });
}

/** three units a day that earn more */
export function hotUnits(now: number): string[] {
    const all = (['rare', 'epic', 'legendary', 'mythic'] as Rarity[]).flatMap((r) => unitsOf(r)).map((u) => u.id);
    return pickN(all, 3, hashSeed('hot', dayKey(now)));
}

export const dailyQuests = (now: number): QuestDef[] => pickN(DAILY, DAILY_COUNT, hashSeed('daily', dayKey(now)));
export const weeklyQuests = (now: number): QuestDef[] => pickN(WEEKLY, WEEKLY_COUNT, hashSeed('weekly', weekKey(now)));
