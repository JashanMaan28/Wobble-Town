// What a player's stats may grow by, earned by time actually spent playing. The World (server/world.ts) sees who is
// playing which game and for how long (a member of a running match, or a game played alone); every second of that
// earns budget for the stats that game can report. A `stat` report (server/accounts.ts) is only accepted up to the
// budget earned and not yet used (server/statcaps.ts). So stats, leaderboards and the daily challenges that pay
// Wobux can't move faster than real play: a script that never plays earns nothing, and one that sits in a game
// earns no more than an honest player would.
//
// The rates are generous for honest play (nobody legit gets near them) and tight enough that time is the limit.

import { GAME_IDS, type GameId } from './games';

/** seconds of play a stat's budget grows by one; per stat kind. */
const SECS_PER = {
    /** a match played: the runner reports one once a match has gone on a minute */
    p: 55,
    /** a win (of that game, and `wins`): no match is won faster than this */
    w: 30,
    /** minutes played */
    mins: 58,
} as const;

/** knockouts per second of play, by game (the rest: 0.6/s) */
const KILL_RATE: Partial<Record<GameId, number>> = { defense: 6, strike: 0.6, beds: 0.5, brawl: 0.5, wings: 0.5, prop: 0.3, camo: 0.3 };
const KILL_RATE_DEFAULT = 0.6;

/**
 * What a fresh budget starts with: a little slack for rounding, and for what a game hands out early (knockouts in
 * the first seconds, Wobble Gum's first coins). A match played or won still needs the time itself: a win needs 15 s.
 */
export const BURST: Record<string, number> = { kills: 40, beds: 2, gum_eggs: 200, gum_coins: 400, gum_rebirth: 0.5, mins: 0.2, wins: 0.5 };
const BURST_DEFAULT = 0.1;
const BURST_WIN = 0.5;
/** the most budget a stat can bank: about an hour of play, so time sat in a game long ago can't be cashed in at once */
const BANK_SECS = 3600;

/** what `secs` seconds of playing game `g` earns, stat by stat */
export function capGain(g: GameId, secs: number): Record<string, number> {
    if (!(secs > 0)) return {};
    const out: Record<string, number> = {
        ['p_' + g]: secs / SECS_PER.p,
        ['w_' + g]: secs / SECS_PER.w,
        wins: secs / SECS_PER.w,
        mins: secs / SECS_PER.mins,
        kills: secs * (KILL_RATE[g] ?? KILL_RATE_DEFAULT),
    };
    if (g === 'beds') out.beds = secs / 15;
    if (g === 'gum') { out.gum_eggs = secs * 4; out.gum_coins = secs * 1.5; out.gum_rebirth = secs / 90; }
    return out;
}

/** the most a stat's unused budget may grow to */
export function bankOf(k: string): number {
    const g = (GAME_IDS as readonly string[]).find((id) => k === 'p_' + id || k === 'w_' + id) as GameId | undefined;
    const per = g ? capGain(g, BANK_SECS)[k]! : Math.max(...GAME_IDS.map((id) => capGain(id, BANK_SECS)[k] ?? 0));
    return per + burstOf(k);
}

export const burstOf = (k: string): number => BURST[k] ?? (k.startsWith('w_') ? BURST_WIN : BURST_DEFAULT);
