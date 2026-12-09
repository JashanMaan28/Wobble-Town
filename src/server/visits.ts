// Visits, for the admin panel's analytics: one row per player key (a device, or an account) in D1, so
// "total visits", "different players" and "came back" hold for all time, not just the World's last 35 days.
//
// A visit starts when a player connects and they weren't connected in the VISIT_GAP before (a reload or a
// dropped connection that comes straight back is the same visit). `last` moves on when they connect and
// when they leave; `secs` adds up the time they were connected; `days` counts the different UTC days.

import type { AdminStats } from '../shared/protocol';

/** connecting again within this long of leaving is the same visit */
export const VISIT_GAP = 30 * 60_000;
/** a connection counts for at most this long (a socket left open on a forgotten tab) */
export const MAX_SESSION_SECS = 6 * 3600;

export const VISIT_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS visitors (
        pid TEXT PRIMARY KEY,           -- the player key: a device for guests, the account's key when logged in
        first INTEGER NOT NULL,         -- first time seen (ms)
        last INTEGER NOT NULL,          -- last connect or leave (ms)
        prev INTEGER NOT NULL DEFAULT 0, -- 'last' before the latest connect (says whether that one began a visit)
        visits INTEGER NOT NULL DEFAULT 1,
        days INTEGER NOT NULL DEFAULT 1, day TEXT NOT NULL,   -- different UTC days seen, and the latest one
        secs INTEGER NOT NULL DEFAULT 0  -- time connected, in seconds
    ) WITHOUT ROWID`,
    `CREATE INDEX IF NOT EXISTS visitors_last ON visitors (last)`,
    `CREATE INDEX IF NOT EXISTS visitors_first ON visitors (first)`,
];

const dayOf = (t: number): string => new Date(t).toISOString().slice(0, 10);

/** someone connected: is this a new visit, and the first time they've ever been here? */
export async function visitStart(db: D1Database, pid: string, now: number): Promise<{ visit: boolean; fresh: boolean }> {
    const day = dayOf(now);
    // in an UPDATE, every expression reads the old row: prev gets the old last, and the visit test uses it
    const r = await db.prepare(`INSERT INTO visitors (pid, first, last, prev, visits, days, day, secs) VALUES (?1, ?2, ?2, 0, 1, 1, ?3, 0)
        ON CONFLICT (pid) DO UPDATE SET prev = last, last = ?2,
            visits = visits + (CASE WHEN ?2 - last > ?4 THEN 1 ELSE 0 END),
            days = days + (CASE WHEN day <> ?3 THEN 1 ELSE 0 END), day = ?3
        RETURNING prev, first`).bind(pid, now, day, VISIT_GAP).first<{ prev: number; first: number }>();
    if (!r) return { visit: false, fresh: false };
    return { visit: r.prev === 0 || now - r.prev > VISIT_GAP, fresh: r.prev === 0 };
}

/** they left after `secs` connected */
export async function visitEnd(db: D1Database, pid: string, now: number, secs: number): Promise<void> {
    await db.prepare('UPDATE visitors SET last = MAX(last, ?2), secs = secs + ?3 WHERE pid = ?1').bind(pid, now, Math.max(0, Math.round(secs))).run();
}

/** the all-time numbers from the visitors table */
export async function visitorStats(db: D1Database, now: number): Promise<NonNullable<AdminStats['visitors']>> {
    const DAY = 86_400_000;
    const r = await db.prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(visits), 0) AS visits, COALESCE(SUM(secs), 0) AS secs,
            COALESCE(SUM(days >= 2), 0) AS back,
            COALESCE(SUM(last >= ?1), 0) AS a1, COALESCE(SUM(last >= ?2), 0) AS a7, COALESCE(SUM(last >= ?3), 0) AS a30,
            COALESCE(SUM(first >= ?3 AND first < ?1), 0) AS cohort, COALESCE(SUM(first >= ?3 AND first < ?1 AND days >= 2), 0) AS cohortBack,
            COALESCE(MIN(first), 0) AS since
        FROM visitors`).bind(now - DAY, now - 7 * DAY, now - 30 * DAY)
        .first<{ total: number; visits: number; secs: number; back: number; a1: number; a7: number; a30: number; cohort: number; cohortBack: number; since: number }>();
    const c = r ?? { total: 0, visits: 0, secs: 0, back: 0, a1: 0, a7: 0, a30: 0, cohort: 0, cohortBack: 0, since: 0 };
    return {
        total: c.total, visits: c.visits, secs: c.secs, returning: c.back,
        active1d: c.a1, active7d: c.a7, active30d: c.a30,
        newRecent: c.cohort, cameBack: c.cohortBack, since: c.since,
    };
}
