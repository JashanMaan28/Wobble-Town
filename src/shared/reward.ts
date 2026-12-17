// Daily login rewards: a little Wobux each UTC day you claim them, more on the seventh day in a row. Miss a day and the
// streak starts again at day 1; after day 7 it goes round to day 1. The server (src/server/rewards.ts) keeps the streak
// and pays; the client only shows it.

/** what each day of the streak pays, in Wobux */
export const DAILY_REWARDS = [10, 10, 10, 10, 10, 10, 50] as const;

export const DAY_MS = 86_400_000;
/** the UTC day number of a time */
export const dayOf = (ms: number): number => Math.floor(ms / DAY_MS);

/** which day of the streak (1-7) a claim on `today` is, after a last claim on `last` that was day `streak` */
export function nextStreak(last: number | null, streak: number, today: number): number {
    if (last === null || last < today - 1) return 1;
    if (last === today - 1) return (streak % DAILY_REWARDS.length) + 1;
    return streak;   // already claimed today
}

/** what claiming streak day `n` (1-7) pays */
export const rewardFor = (n: number): number => DAILY_REWARDS[Math.max(1, Math.min(DAILY_REWARDS.length, n)) - 1]!;

/** what the server says about my daily reward */
export interface RewardView {
    /** the streak day (1-7) that today's claim is (or was, if claimed) */
    day: number;
    /** today's is claimed already */
    claimed: boolean;
    /** ms until the next UTC day starts (the next claim) */
    next: number;
    /** what each day's reward is multiplied by: 2 for supporters (SUPPORTER_DAILY_X), 1 for everyone else */
    x?: number;
}

/** supporters' daily login rewards are worth this many times more */
export const SUPPORTER_DAILY_X = 2;
