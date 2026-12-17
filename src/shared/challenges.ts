// Daily challenges: three small goals each UTC day that pay Wobux. Everyone gets the same three on the same day.
// The set changes every day and rotates through the games, so over a couple of weeks every game is featured,
// and some days ask you to play several different games.
//
// Progress comes from the stats a match already reports (shared/api.ts STAT_CAP): `p_<game>` (a match played,
// sent by the game runner), `w_<game>` (a win), `wins`, `kills` and `mins`. The server keeps today's progress
// and pays a challenge the moment it is done (src/server/challenges.ts); this file holds the rules both sides use.
//
// Streaks: a day counts toward your streak when you finish at least one challenge that day. Each day in a row
// raises what every challenge pays, up to a cap; finishing all three in a day adds a bonus; and every 7th day
// in a row adds a bigger one.

import { CASINO_TABLES, GAMES, GAME_IDS, hasWins, isLive, type GameId } from './games';

/** what one challenge pays with no streak */
export const CHALLENGE_REWARD = 50;
export const CHALLENGES_PER_DAY = 3;
/** each day of streak after the first adds this much to every challenge ... */
export const STREAK_STEP = 10;
/** ... up to this many steps (so day 6 and on pay 50 + 50 = 100 a challenge) */
export const STREAK_STEPS_MAX = 5;
/** finishing every challenge of a day */
export const SWEEP_BONUS = 50;
/** every STREAK_MILESTONE days in a row */
export const STREAK_MILESTONE = 7, MILESTONE_BONUS = 150;
/** a played match counts once you've been in it this long (watching doesn't count) */
export const PLAY_MIN_MS = 60_000;

/**
 * The games challenges can feature: every game that's on (not shelved). Not the casino's tables: a challenge
 * shouldn't push anyone to gamble.
 */
export const CHALLENGE_GAMES: readonly GameId[] = GAME_IDS.filter((g) => isLive(g) && !(CASINO_TABLES as readonly GameId[]).includes(g));

export type Challenge =
    | { k: 'play'; g: GameId; n: number }       // play n matches of g
    | { k: 'win'; g: GameId; n: number }        // win n matches of g
    | { k: 'variety'; n: number }               // play n different games
    | { k: 'wins'; n: number }                  // win n matches of anything
    | { k: 'kills'; n: number }                 // n knockouts in any games
    | { k: 'mins'; n: number };                 // play for n minutes

/** today's progress, summed from the stats reported today */
export interface DayProgress {
    /** matches played, by game */
    p: Partial<Record<GameId, number>>;
    /** wins, by game */
    w: Partial<Record<GameId, number>>;
    wins: number; kills: number; mins: number;
}
export const emptyProgress = (): DayProgress => ({ p: {}, w: {}, wins: 0, kills: 0, mins: 0 });

/** one challenge as the client shows it */
export interface ChallengeView { c: Challenge; have: number; done: boolean }
/** a payout, line by line: what it was for and how many Wobux */
export interface Payout { n: number; lines: { why: string; n: number }[] }
export interface DailyView {
    /** the UTC day, YYYY-MM-DD */
    day: string;
    list: ChallengeView[];
    /** days in a row with a challenge done, today included when one is done (0: no streak going) */
    streak: number;
    best: number;
    /** a challenge is already done today (so the streak is safe for today) */
    today: boolean;
    /** Wobux earned from challenges today */
    earned: number;
    /** what the next challenge done today pays (the streak included) */
    next: number;
    /** when the next set arrives (ms) */
    resets: number;
}

export const DAY_MS = 86_400_000;
export const dayKey = (t: number): string => new Date(t).toISOString().slice(0, 10);
export const dayNumber = (day: string): number => Math.floor(Date.parse(day + 'T00:00:00Z') / DAY_MS);
export const prevDay = (day: string): string => dayKey(Date.parse(day + 'T00:00:00Z') - DAY_MS);

/** a small hash of the day, so the extra pick isn't the same pattern every week */
function mix(n: number): number {
    let x = (n ^ 0x9e3779b9) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
    return (x ^ (x >>> 16)) >>> 0;
}

/**
 * The challenges of a day. Slot 1 plays the featured game, which walks through every game in turn; slot 2 is
 * another game, seven along (so the two are far apart and don't repeat together); slot 3 is about playing
 * different games every other day, and a general goal (wins, knockouts or time) on the days between.
 *
 * `skip`: games some players can't open (locked to a supporter rank), left out so nobody gets a challenge they
 * can't do. The server reads it on every request, so a challenge that stops making sense is swapped on the spot;
 * what's done stays done, since a day's done challenges are kept by slot.
 */
export function challengesFor(day: string, skip?: ReadonlySet<GameId>): Challenge[] {
    const left = skip?.size ? CHALLENGE_GAMES.filter((g) => !skip.has(g)) : CHALLENGE_GAMES;
    const pool = left.length >= 2 ? left : CHALLENGE_GAMES;
    const d = dayNumber(day), n = pool.length, h = mix(d);
    // seven along when that's another game; with few games, half way round
    const off = n > 7 ? 7 : Math.max(1, Math.floor(n / 2));
    const a = pool[((d % n) + n) % n]!;
    const b = pool[(((d + off) % n) + n) % n]!;
    const out: Challenge[] = [{ k: 'play', g: a, n: 1 }];
    // a win only in a game that reports wins (Wobble Gum and Wobble Wilds have no winner)
    out.push(!hasWins(b) || h % 3 === 0 ? { k: 'play', g: b, n: 2 } : { k: 'win', g: b, n: 1 });
    if (d % 2 === 0) out.push({ k: 'variety', n: 3 + (h >>> 4) % 2 });
    else {
        const pick = (h >>> 8) % 3;
        out.push(pick === 0 ? { k: 'wins', n: 3 } : pick === 1 ? { k: 'kills', n: 15 } : { k: 'mins', n: 20 });
    }
    return out;
}

/** how far along a challenge is */
export function progressOf(c: Challenge, p: DayProgress): number {
    switch (c.k) {
        case 'play': return p.p[c.g] ?? 0;
        case 'win': return p.w[c.g] ?? 0;
        case 'variety': return CHALLENGE_GAMES.filter((g) => (p.p[g] ?? 0) > 0).length;
        case 'wins': return p.wins;
        case 'kills': return p.kills;
        case 'mins': return p.mins;
    }
}
export const isDone = (c: Challenge, p: DayProgress): boolean => progressOf(c, p) >= c.n;

/** adds one stats report (only what the server accepted) to the day's progress. A new object; the old one is untouched. */
export function addStats(p0: DayProgress, add: Record<string, number>): DayProgress {
    const p: DayProgress = { p: { ...p0.p }, w: { ...p0.w }, wins: p0.wins, kills: p0.kills, mins: p0.mins };
    for (const [k, v0] of Object.entries(add)) {
        const v = Math.floor(Number(v0)); if (!(v > 0)) continue;
        if (k === 'wins') p.wins += v;
        else if (k === 'kills') p.kills += v;
        else if (k === 'mins') p.mins += v;
        else if (k.startsWith('p_') && k.slice(2) in GAMES) { const g = k.slice(2) as GameId; p.p[g] = (p.p[g] ?? 0) + v; }
        else if (k.startsWith('w_') && k.slice(2) in GAMES) { const g = k.slice(2) as GameId; p.w[g] = (p.w[g] ?? 0) + v; }
    }
    return p;
}

/** what one challenge pays on day `streak` of a streak (1 = the first day) */
export const rewardFor = (streak: number): number => CHALLENGE_REWARD + STREAK_STEP * Math.min(STREAK_STEPS_MAX, Math.max(0, streak - 1));

/**
 * The streak a challenge done today makes: one more than yesterday's, or 1 when yesterday had none.
 * `last` is the last day a challenge was done and `n` the streak that day.
 */
export function streakToday(day: string, last: string, n: number): number {
    if (last === day) return Math.max(1, n);
    return last === prevDay(day) ? n + 1 : 1;
}
/** the streak as it stands (0 when it's broken: no challenge yesterday or today) */
export const streakNow = (day: string, last: string, n: number): number => last === day || last === prevDay(day) ? n : 0;

/** what finishing `fresh` more challenges pays, given how many were done before today's update and the streak */
export function payFor(fresh: number, doneBefore: number, total: number, streak: number, firstToday: boolean): Payout {
    const lines: Payout['lines'] = [];
    if (fresh <= 0) return { n: 0, lines };
    const each = rewardFor(streak);
    lines.push({ why: fresh === 1 ? 'Challenge complete' : `${fresh} challenges complete`, n: each * fresh });
    if (doneBefore < total && doneBefore + fresh >= total) lines.push({ why: 'All of today\'s challenges', n: SWEEP_BONUS });
    if (firstToday && streak > 1 && streak % STREAK_MILESTONE === 0) lines.push({ why: `${streak}-day streak`, n: MILESTONE_BONUS });
    return { n: lines.reduce((s, l) => s + l.n, 0), lines };
}

/** a challenge in words */
export function describe(c: Challenge): string {
    const name = 'g' in c ? GAMES[c.g].name : '';
    switch (c.k) {
        case 'play': return c.n === 1 ? `Play a match of ${name}` : `Play ${c.n} matches of ${name}`;
        case 'win': return c.n === 1 ? `Win a match of ${name}` : `Win ${c.n} matches of ${name}`;
        case 'variety': return `Play ${c.n} different games`;
        case 'wins': return `Win ${c.n} matches of anything`;
        case 'kills': return `Get ${c.n} knockouts`;
        case 'mins': return `Play games for ${c.n} minutes`;
    }
}

/** reads saved progress back, dropping anything odd */
export function parseProgress(s: string | null | undefined): DayProgress {
    const p = emptyProgress();
    try {
        const v = JSON.parse(s || '{}') as Partial<DayProgress>;
        const num = (x: unknown): number => (typeof x === 'number' && x > 0 ? Math.floor(x) : 0);
        for (const k of ['p', 'w'] as const) {
            const o = v[k];
            if (o && typeof o === 'object') for (const [g, n] of Object.entries(o)) if (g in GAMES && num(n)) p[k][g as GameId] = num(n);
        }
        p.wins = num(v.wins); p.kills = num(v.kills); p.mins = num(v.mins);
    } catch { /* nothing saved */ }
    return p;
}
