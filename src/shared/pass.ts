// The Wobble Pass: a season of 50 levels, climbed with XP from playing (matches, wins, daily challenges, jobs, the
// daily login). Every level has a reward on the free track, for everyone, and a much bigger one on the supporter
// track, for anyone with a supporter rank (shared/support.ts levelOf >= 1). Rewards are Wobux, avatar items and, on
// the free track only, Gold Chips: nothing bought (a rank is bought with cash) ever turns into casino chips.
//
// Seasons run back to back, four weeks each, from SEASON_START. The server keeps each account's XP per season and
// what it has claimed (server/pass.ts); the rewards are this file's, the same for both sides.

import { SHOP } from './shop';

export const PASS_LEVELS = 50;
/** XP for each level */
export const XP_PER_LEVEL = 500;
export const PASS_MAX_XP = PASS_LEVELS * XP_PER_LEVEL;

/** the first season's start (a Monday, UTC), and how long each lasts */
export const SEASON_START = Date.UTC(2026, 11, 14);
export const SEASON_MS = 28 * 86_400_000;
const SEASON_NAMES = ['Wobble Rush', 'Frostbite Fiesta', 'Neon Nights', 'Sunny Splash', 'Galaxy Grind', 'Treasure Tides'] as const;

/** the season running at `now` (1 is the first) */
export const seasonOf = (now = Date.now()): number => Math.max(1, Math.floor((now - SEASON_START) / SEASON_MS) + 1);
export const seasonEnds = (s: number): number => SEASON_START + s * SEASON_MS;
export const seasonName = (s: number): string => SEASON_NAMES[(s - 1) % SEASON_NAMES.length]!;

/** where XP comes from, and how much */
export const XP = {
    /** a match played (the game runner reports it once a match has gone on a minute) */
    match: 30,
    /** a win, on top */
    win: 40,
    /** each daily challenge done */
    challenge: 100,
    /** the daily login reward collected */
    login: 100,
} as const;
/** supporters earn this much more XP (any rank) */
export const SUPPORTER_XP_BOOST = 0.25;

export type PassTrack = 'free' | 'prem';
export type PassReward =
    | { k: 'wobux'; n: number }
    /** Gold Chips, whole (free track only) */
    | { k: 'chips'; n: number }
    /** an avatar item (SHOP id); if it's already owned it pays `n` Wobux instead */
    | { k: 'item'; id: string; n: number };

const FREE_ITEMS: Record<number, string> = { 10: 'propeller', 20: 'pixelshades', 30: 'penguin', 40: 'sharkhat', 50: 'butterfly' };
const PREM_ITEMS: Record<number, string> = {
    5: 'foxmask', 10: 'ghost', 15: 'royalcape', 20: 'starcrown', 25: 'phoenix',
    30: 'diamondchain', 35: 'mechwings', 40: 'stormhelm', 45: 'crystalwings', 50: 'goldcowl',
};

/** the reward on one track at one level (1 to 50) */
export function rewardAt(track: PassTrack, lv: number): PassReward {
    if (track === 'free') {
        const item = FREE_ITEMS[lv];
        if (item) return { k: 'item', id: item, n: 25 };
        return lv % 2 ? { k: 'chips', n: 50 + Math.floor(lv / 10) * 25 } : { k: 'wobux', n: 10 };
    }
    if (lv === 1) return { k: 'wobux', n: 100 };
    const item = PREM_ITEMS[lv];
    if (item) return { k: 'item', id: item, n: 150 };
    return { k: 'wobux', n: 15 + Math.floor(lv / 10) * 5 };
}

/** how a reward reads: "25 Wobux", "GC 75", "Phoenix Wings" */
export function rewardText(r: PassReward): string {
    if (r.k === 'wobux') return `${r.n} Wobux`;
    if (r.k === 'chips') return `GC ${r.n}`;
    return SHOP.get(r.id)?.name ?? r.id;
}

/** the level an amount of XP reaches (0 to 50), and the XP into the next one */
export function levelOfXp(xp: number): { lv: number; into: number } {
    const x = Math.max(0, Math.min(PASS_MAX_XP, Math.floor(xp)));
    const lv = Math.min(PASS_LEVELS, Math.floor(x / XP_PER_LEVEL));
    return { lv, into: lv >= PASS_LEVELS ? XP_PER_LEVEL : x - lv * XP_PER_LEVEL };
}

/** what the server says about my pass */
export interface PassView {
    season: number;
    /** when this season ends (ms) */
    ends: number;
    xp: number;
    /** I have a supporter rank: the supporter track is mine */
    prem: boolean;
    /** levels claimed on each track */
    free: number[];
    premClaimed: number[];
}

/** one reward just claimed: what it was, and whether an item turned into Wobux because it was owned already */
export interface PassGot { track: PassTrack; lv: number; r: PassReward; dup?: boolean }

/** the levels I can claim now on each track */
export function claimable(v: PassView): { track: PassTrack; lv: number }[] {
    const { lv } = levelOfXp(v.xp), out: { track: PassTrack; lv: number }[] = [];
    for (let l = 1; l <= lv; l++) {
        if (!v.free.includes(l)) out.push({ track: 'free', lv: l });
        if (v.prem && !v.premClaimed.includes(l)) out.push({ track: 'prem', lv: l });
    }
    return out;
}

/** every reward's total on a track over a season (for "worth X Wobux" on the screen) */
export function trackWobux(track: PassTrack): number {
    let n = 0;
    for (let l = 1; l <= PASS_LEVELS; l++) {
        const r = rewardAt(track, l);
        n += r.k === 'wobux' ? r.n : r.k === 'item' ? SHOP.get(r.id)?.price ?? 0 : 0;
    }
    return n;
}
