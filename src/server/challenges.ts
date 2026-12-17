// Daily challenges on D1 (the rules are in shared/challenges.ts): today's progress per account, the streak, and
// paying Wobux when a challenge is done.
//
// The `stat` request feeds this with what it accepted (accounts.ts), so a challenge can't move faster than the
// stats themselves. A challenge pays once: the day's row keeps which ones are done (a bit each), and the payment
// goes in the same transaction as the row, guarded by a tag only this update wrote, so two reports landing at
// once can't both pay.
//
// The tables are made with the rest of the schema (accounts.ts), before the first query.

import {
    CHALLENGES_PER_DAY, DAY_MS, addStats, challengesFor, dayKey, isDone, parseProgress, payFor, progressOf, rewardFor,
    streakNow, streakToday, type DailyView, type DayProgress, type Payout,
} from '../shared/challenges';
import type { GameId } from '../shared/games';
import { randHex } from './util';

/** days of progress kept (only today's is used; a few more help when someone asks what happened) */
const KEEP_DAYS = 8;

export const CHALLENGE_SCHEMA = [
    // one row per account per day it reported anything. done: a bit per challenge; earned: Wobux paid that day;
    // tag: written by every update, so the wallet update in the same batch knows the row is its own
    `CREATE TABLE IF NOT EXISTS challenge_days (
        lu TEXT NOT NULL, day TEXT NOT NULL, prog TEXT NOT NULL DEFAULT '{}',
        done INTEGER NOT NULL DEFAULT 0, earned INTEGER NOT NULL DEFAULT 0, tag TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (lu, day)
    ) WITHOUT ROWID`,
    // day: the last day a challenge was done; n: the streak on that day; best: the longest ever
    `CREATE TABLE IF NOT EXISTS streaks (lu TEXT PRIMARY KEY, day TEXT NOT NULL, n INTEGER NOT NULL, best INTEGER NOT NULL) WITHOUT ROWID`,
];

interface DayRow { prog: string; done: number; earned: number; tag: string }
interface StreakRow { day: string; n: number; best: number }

const doneBits = (list: ReturnType<typeof challengesFor>, p: DayProgress): number => list.reduce((m, c, i) => (isDone(c, p) ? m | (1 << i) : m), 0);
const bitCount = (m: number): number => { let n = 0; for (; m; m &= m - 1) n++; return n; };

/** the day's row, the streak, and the games locked to a supporter rank (support.ts: left out of challenges) */
async function load(db: D1Database, lu: string, day: string): Promise<[DayRow | null, StreakRow | null, Set<GameId>]> {
    const [d, s, l] = await db.batch([
        db.prepare('SELECT prog, done, earned, tag FROM challenge_days WHERE lu = ? AND day = ?').bind(lu, day),
        db.prepare('SELECT day, n, best FROM streaks WHERE lu = ?').bind(lu),
        db.prepare('SELECT g FROM support_lock WHERE lv > 0'),
    ]) as [D1Result<DayRow>, D1Result<StreakRow>, D1Result<{ g: GameId }>];
    return [d.results[0] ?? null, s.results[0] ?? null, new Set(l.results.map((r) => r.g))];
}

function view(day: string, row: DayRow | null, st: StreakRow | null, skip: ReadonlySet<GameId>): DailyView {
    const list = challengesFor(day, skip), p = parseProgress(row?.prog);
    const done = row?.done ?? 0;
    const today = !!st && st.day === day;
    const streak = st ? streakNow(day, st.day, st.n) : 0;
    return {
        day,
        list: list.map((c, i) => ({ c, have: Math.min(c.n, progressOf(c, p)), done: !!(done & (1 << i)) })),
        streak, best: st?.best ?? 0, today, earned: row?.earned ?? 0,
        next: rewardFor(st ? streakToday(day, st.day, st.n) : 1),
        resets: Date.parse(day + 'T00:00:00Z') + DAY_MS,
    };
}

/** today's challenges for an account */
export async function dailyState(db: D1Database, lu: string, now = Date.now()): Promise<DailyView> {
    const day = dayKey(now);
    const [row, st, skip] = await load(db, lu, day);
    return view(day, row, st, skip);
}

/**
 * Moves today's challenges along with the stats a report just added (only what the server accepted), and pays
 * the ones it finishes. Returns where they stand and what was paid (null when nothing was).
 */
export async function advance(db: D1Database, lu: string, accepted: Record<string, number>, now = Date.now()): Promise<{ d: DailyView; got: Payout | null }> {
    const day = dayKey(now);
    for (let tries = 0; ; tries++) {
        const [row, st, skip] = await load(db, lu, day);
        const list = challengesFor(day, skip);
        const before = parseProgress(row?.prog), after = addStats(before, accepted);
        const was = row?.done ?? 0, done = was | doneBits(list, after);
        const prog = JSON.stringify(after);
        if (prog === JSON.stringify(before)) return { d: view(day, row, st, skip), got: null };   // nothing a challenge counts

        const fresh = bitCount(done & ~was), firstToday = fresh > 0 && (!st || st.day !== day);
        const streak = st ? streakToday(day, st.day, st.n) : 1;
        const pay = payFor(fresh, bitCount(was), CHALLENGES_PER_DAY, streak, firstToday);
        const tag = randHex(8), oldTag = row?.tag ?? null;

        // the row first: it only changes when nobody else changed it since we read it (same tag, or still missing)
        const q: D1PreparedStatement[] = [row
            ? db.prepare('UPDATE challenge_days SET prog = ?3, done = ?4, earned = earned + ?5, tag = ?6 WHERE lu = ?1 AND day = ?2 AND tag = ?7')
                .bind(lu, day, prog, done, pay.n, tag, oldTag)
            : db.prepare('INSERT OR IGNORE INTO challenge_days (lu, day, prog, done, earned, tag) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
                .bind(lu, day, prog, done, pay.n, tag)];
        const mine = '(SELECT tag FROM challenge_days WHERE lu = ?1 AND day = ?2) = ?3';
        if (pay.n > 0) q.push(
            db.prepare('INSERT OR IGNORE INTO wallet (lu, wobux) VALUES (?, 0)').bind(lu),
            db.prepare(`UPDATE wallet SET wobux = MIN(1000000000, wobux + ?4) WHERE lu = ?1 AND ${mine}`).bind(lu, day, tag, pay.n),
        );
        if (firstToday) q.push(db.prepare(`INSERT INTO streaks (lu, day, n, best) SELECT ?1, ?2, ?4, ?4 WHERE ${mine}
            ON CONFLICT (lu) DO UPDATE SET day = excluded.day, n = excluded.n, best = MAX(streaks.best, excluded.n)`).bind(lu, day, tag, streak));
        const rs = await db.batch(q);
        if (rs[0]!.meta.changes) {
            if (Math.random() < 0.02) await db.prepare('DELETE FROM challenge_days WHERE day < ?').bind(dayKey(now - KEEP_DAYS * DAY_MS)).run();
            const nst: StreakRow | null = firstToday ? { day, n: streak, best: Math.max(st?.best ?? 0, streak) } : st;
            return { d: view(day, { prog, done, earned: (row?.earned ?? 0) + pay.n, tag }, nst, skip), got: pay.n > 0 ? pay : null };
        }
        // someone else's report changed the row first: read it again and add ours on top
        if (tries >= 3) return { d: await dailyState(db, lu, now), got: null };
    }
}
