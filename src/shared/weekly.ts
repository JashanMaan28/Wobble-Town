// Weekly featured boards: every week three games are featured, each with its own board that starts from zero on
// Monday (00:00 UTC, the same days as the daily rewards and challenges). When the week is over, the top five on each
// featured board win Wobux (500, 300, 200, 100, 50) and everyone else who got on it wins a little (5).
//
// The games rotate by week number through every game that's on and has something to count (its wins, or Wobble
// Gum's eggs). The server writes a week's three down the first time anyone asks (server/weekly.ts), leaving out games
// locked to a supporter rank, so the week's games never change halfway through. Prizes are paid once, on the first
// request after the week ends, whether or not the winners are online; they hear about it the next time they come by.

import { CASINO_TABLES, GAMES, GAME_IDS, hasWins, isLive, type GameId } from './games';
import { DAY_MS, dayOf } from './reward';

/** featured games a week */
export const FEATURED_PER_WEEK = 3;
/** what places 1 to 5 win, in Wobux */
export const WEEK_PRIZES = [500, 300, 200, 100, 50] as const;
/** what everyone else on a featured board wins */
export const WEEK_ALSO = 5;
/** how many of each featured board the screen shows */
export const WEEK_TOP = 10;

/** the week a time falls in: weeks start on Monday (day 0, 1970-01-01, was a Thursday) */
export const weekOf = (ms: number): number => Math.floor((dayOf(ms) + 3) / 7);
/** when week `w` starts (ms) */
export const weekStart = (w: number): number => (w * 7 - 3) * DAY_MS;
/** when week `w` ends, and the next starts (ms) */
export const weekEnd = (w: number): number => weekStart(w + 1);

/** what a game's weekly board counts: the stat key, and what to call it */
export function weeklyStat(g: GameId): { k: string; unit: string } | null {
    if (!isLive(g) || (CASINO_TABLES as readonly GameId[]).includes(g)) return null;
    if (hasWins(g)) return { k: 'w_' + g, unit: 'Wins' };
    if (g === 'gum') return { k: 'gum_eggs', unit: 'Eggs opened' };
    return null;   // nothing fair to count (Wobble Wilds: only time played)
}

/** what place `p` (1 = first) wins */
export const prizeFor = (place: number): number => (place >= 1 && place <= WEEK_PRIZES.length ? WEEK_PRIZES[place - 1]! : WEEK_ALSO);

/** a fixed shuffle of the games, so the rotation doesn't follow the menu's order */
function mix(n: number): number {
    let x = (n ^ 0x9e3779b9) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
    return (x ^ (x >>> 16)) >>> 0;
}

/** the games a weekly board can feature, leaving out `skip` (locked to a supporter rank) */
export function weeklyPool(skip?: ReadonlySet<GameId>): GameId[] {
    const all = GAME_IDS.filter((g) => !!weeklyStat(g));
    const left = skip?.size ? all.filter((g) => !skip.has(g)) : all;
    const pool = left.length >= FEATURED_PER_WEEK ? left : all;
    return pool.slice().sort((a, b) => mix(GAME_IDS.indexOf(a) + 1) - mix(GAME_IDS.indexOf(b) + 1));
}

/** week `w`'s featured games: the next three round the pool, so every game gets its turn */
export function featuredFor(w: number, skip?: ReadonlySet<GameId>): GameId[] {
    const pool = weeklyPool(skip), n = pool.length, k = Math.min(FEATURED_PER_WEEK, n);
    const at = (((w * FEATURED_PER_WEEK) % n) + n) % n;
    return Array.from({ length: k }, (_, i) => pool[(at + i) % n]!);
}

/** "2d 5h" / "5h 12m" / "12m" until a time */
export function untilText(ms: number): string {
    const m = Math.max(0, Math.ceil(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
    return d ? `${d}d ${h}h` : h ? `${h}h ${mm}m` : `${mm}m`;
}

/** one featured board as the screen shows it */
export interface WeekBoard {
    g: GameId;
    /** the stat it counts, and its name */
    k: string; unit: string;
    /** the top WEEK_TOP: username and score */
    list: [string, number][];
    /** my score and place (0: not on it yet), or null for guests */
    mine: { v: number; rank: number } | null;
    /** how many are on the board (everyone on it wins something) */
    n: number;
}
/** last week's winners on one board */
export interface WeekWinners { g: GameId; unit: string; top: { u: string; v: number; place: number; n: number }[] }
/** a prize I won and haven't heard about yet */
export interface WeekPrize { wk: number; g: GameId; place: number; n: number }
export interface WeekView {
    wk: number;
    /** when this week's boards close and pay out (ms) */
    ends: number;
    boards: WeekBoard[];
    /** last week's top five on each board, or null when there were no boards */
    last: { wk: number; boards: WeekWinners[] } | null;
}

/** "1st", "2nd", "3rd", "4th" */
export const ordinal = (n: number): string => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');

/** a prize in words, for the toast */
export const prizeText = (p: WeekPrize): string => p.place >= 1 && p.place <= WEEK_PRIZES.length
    ? `You came ${ordinal(p.place)} in ${GAMES[p.g].name} last week: +${p.n} Wobux!`
    : `You made the ${GAMES[p.g].name} weekly board: +${p.n} Wobux`;
