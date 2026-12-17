// Jobs around town on D1 (the jobs and their stops are in shared/jobs.ts; the World runs a shift, world.ts): paying a
// finished shift. Chips go into the casino balance, XP onto the Wobble Pass, and each account is paid for at most
// JOB_SHIFTS_DAY shifts a day (UTC). The World only asks once per shift, after it has checked every stop.

import { JOBS, JOB_SHIFTS_DAY, type JobId } from '../shared/jobs';
import { MAX_CREDITS, casinoDay } from '../shared/casino/bank';
import { PASS_MAX_XP } from '../shared/pass';
import { addChips } from './casino';
import { addXp } from './pass';

/** the 'jobcase' repair hasn't run yet (it runs once, then never again) */
const UNREPAIRED = `NOT EXISTS (SELECT 1 FROM once_done WHERE k = 'jobcase')`;

export const JOB_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS job_day (lu TEXT PRIMARY KEY, day TEXT NOT NULL, n INTEGER NOT NULL) WITHOUT ROWID`,
    // a one-time repair: the first shifts were paid under the username as typed ("WobbleBloxOwner") rather than the
    // account's lowercase key, where nothing could see them. Move those chips, XP and shift counts onto the account.
    // Every other row in these tables has a lowercase key, so a key with a capital in it can only be one of those.
    `INSERT INTO casino (lu, credits) SELECT LOWER(lu), MIN(${MAX_CREDITS}, SUM(credits)) FROM casino WHERE lu <> LOWER(lu) AND ${UNREPAIRED} GROUP BY LOWER(lu)
        ON CONFLICT (lu) DO UPDATE SET credits = MIN(${MAX_CREDITS}, credits + excluded.credits)`,
    `DELETE FROM casino WHERE lu <> LOWER(lu) AND ${UNREPAIRED}`,
    `INSERT INTO pass (lu, season, xp) SELECT LOWER(lu), season, MIN(${PASS_MAX_XP}, SUM(xp)) FROM pass WHERE lu <> LOWER(lu) AND ${UNREPAIRED} GROUP BY LOWER(lu), season
        ON CONFLICT (lu, season) DO UPDATE SET xp = MIN(${PASS_MAX_XP}, xp + excluded.xp)`,
    `DELETE FROM pass WHERE lu <> LOWER(lu) AND ${UNREPAIRED}`,
    `INSERT OR IGNORE INTO job_day (lu, day, n) SELECT LOWER(lu), day, n FROM job_day WHERE lu <> LOWER(lu) AND ${UNREPAIRED}`,
    `DELETE FROM job_day WHERE lu <> LOWER(lu) AND ${UNREPAIRED}`,
    `INSERT OR IGNORE INTO once_done (k) VALUES ('jobcase')`,
];

/** shifts this account can still be paid for today */
export async function shiftsLeft(db: D1Database, lu: string, now = Date.now()): Promise<number> {
    lu = lu.toLowerCase();
    const r = await db.prepare('SELECT day, n FROM job_day WHERE lu = ?').bind(lu).first<{ day: string; n: number }>();
    return Math.max(0, JOB_SHIFTS_DAY - (r && r.day === casinoDay(now) ? r.n : 0));
}

/** pay a finished shift: the chips, the XP and the shifts left today (or why not) */
export async function payShift(db: D1Database, lu: string, j: JobId, now = Date.now()): Promise<{ e: string } | { chips: number; xp: number; left: number }> {
    lu = lu.toLowerCase();   // every table keys an account by its lowercase username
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
