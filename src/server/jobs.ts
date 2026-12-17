// Jobs around town on D1 (the jobs and their stops are in shared/jobs.ts; the World runs a shift, world.ts): paying a
// finished shift. Chips go into the casino balance, XP onto the Wobble Pass, and each account is paid for at most
// JOB_SHIFTS_DAY shifts a day (UTC). The World only asks once per shift, after it has checked every stop.

import { JOBS, JOB_SHIFTS_DAY, type JobId } from '../shared/jobs';
import { casinoDay } from '../shared/casino/bank';
import { addChips } from './casino';
import { addXp } from './pass';

export const JOB_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS job_day (lu TEXT PRIMARY KEY, day TEXT NOT NULL, n INTEGER NOT NULL) WITHOUT ROWID`,
];

/** shifts this account can still be paid for today */
export async function shiftsLeft(db: D1Database, lu: string, now = Date.now()): Promise<number> {
    const r = await db.prepare('SELECT day, n FROM job_day WHERE lu = ?').bind(lu).first<{ day: string; n: number }>();
    return Math.max(0, JOB_SHIFTS_DAY - (r && r.day === casinoDay(now) ? r.n : 0));
}

/** pay a finished shift: the chips, the XP and the shifts left today (or why not) */
export async function payShift(db: D1Database, lu: string, j: JobId, now = Date.now()): Promise<{ e: string } | { chips: number; xp: number; left: number }> {
    const day = casinoDay(now);
    const r = await db.prepare(`INSERT INTO job_day (lu, day, n) VALUES (?1, ?2, 1)
        ON CONFLICT (lu) DO UPDATE SET n = CASE WHEN day = ?2 THEN n + 1 ELSE 1 END, day = ?2
        WHERE day <> ?2 OR n < ?3 RETURNING n`).bind(lu, day, JOB_SHIFTS_DAY).first<{ n: number }>();
    if (!r) return { e: `That's all ${JOB_SHIFTS_DAY} shifts for today. Come back tomorrow!` };
    const def = JOBS[j];
    await addChips(db, lu, def.chips);
    await addXp(db, lu, def.xp, now);
    return { chips: def.chips, xp: def.xp, left: Math.max(0, JOB_SHIFTS_DAY - r.n) };
}
