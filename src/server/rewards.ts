// Daily login rewards on D1 (the rules are in shared/reward.ts). One row per account: the UTC day of the last claim,
// which day of the streak it was, and the id of the claim that made it (`at`: random, not the time, since two requests
// can see the same Date.now()). A claim is one batch: the row moves to today only if it was on an earlier day, and the
// wallet pays only if the row now carries this claim's own id, so two claims at once pay once.

import { DAILY_REWARDS, DAY_MS, dayOf, nextStreak, type RewardView } from '../shared/reward';

export const REWARDS_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS daily (lu TEXT PRIMARY KEY, day INTEGER NOT NULL, streak INTEGER NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID`,
];

/** a random claim id: a positive whole number below 2^53 (so it survives the trip through D1 exactly) */
function claimId(): number {
    const [a, b] = crypto.getRandomValues(new Uint32Array(2));
    return (a! & 0xfffff) * 2 ** 32 + b! + 1;
}

const untilTomorrow = (now: number): number => (dayOf(now) + 1) * DAY_MS - now;

/** where my streak stands today */
export async function rewardState(db: D1Database, lu: string, now = Date.now(), x = 1): Promise<RewardView> {
    const r = await db.prepare('SELECT day, streak FROM daily WHERE lu = ?').bind(lu).first<{ day: number; streak: number }>();
    const today = dayOf(now), claimed = !!r && r.day === today;
    return { day: claimed ? r!.streak : nextStreak(r ? r.day : null, r ? r.streak : 0, today), claimed, next: untilTomorrow(now), x };
}

/** claim today's reward (times `x`: supporters get double): what it paid (0 if it was claimed already) and the state afterwards */
export async function claimReward(db: D1Database, lu: string, now = Date.now(), x = 1): Promise<{ got: number; v: RewardView }> {
    const today = dayOf(now), N = DAILY_REWARDS.length, last = DAILY_REWARDS[N - 1]! * x, each = DAILY_REWARDS[0]! * x;
    const id = claimId();
    const rs = await db.batch([
        db.prepare(`INSERT INTO daily (lu, day, streak, at) VALUES (?1, ?2, 1, ?3)
            ON CONFLICT (lu) DO UPDATE SET streak = CASE WHEN daily.day = ?2 - 1 THEN daily.streak % ?4 + 1 ELSE 1 END, day = ?2, at = ?3
            WHERE daily.day < ?2`).bind(lu, today, id, N),
        db.prepare(`INSERT INTO wallet (lu, wobux) SELECT ?1, CASE WHEN streak = ?3 THEN ?4 ELSE ?5 END FROM daily WHERE lu = ?1 AND at = ?2
            ON CONFLICT (lu) DO UPDATE SET wobux = MIN(1000000000, wallet.wobux + excluded.wobux)`).bind(lu, id, N, last, each),
    ]);
    const paid = rs[0]!.meta.changes > 0 && rs[1]!.meta.changes > 0;
    const v = await rewardState(db, lu, now, x);
    return { got: paid ? (v.day === N ? last : each) : 0, v };
}
