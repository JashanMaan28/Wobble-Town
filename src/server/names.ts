// Username review: a stopgap while people keep picking usernames that break the rules. The word filter
// can't catch everything, so every new username waits for an admin to read it.
//
// A new account can play straight away, but until an admin approves its username everyone else sees it as
// a Wobbler and a number, and it stays off the leaderboards, the suggestion box and friend lists. A rejected
// username can't log in again (the name stays taken, so nobody else can pick it either).
//
// One row per account made since this started, plus older accounts an admin rejected. An account with no
// row is approved. To switch review off, set the NAME_REVIEW variable to 'off' (wrangler.jsonc "vars", or
// the dashboard): new accounts are then approved at once. Usernames already waiting still wait for an admin.

/** do new usernames wait for an admin? (on unless NAME_REVIEW is 'off') */
export const reviewOn = (env: Env): boolean => env.NAME_REVIEW !== 'off';

/** 'wait': an admin hasn't read it yet · 'ok': approved · 'no': rejected */
export type NameState = 'wait' | 'ok' | 'no';

export const NAME_SCHEMA = [
    // agreed: when they agreed to the community rules at signup · vk: the device they last played on (for a ban)
    `CREATE TABLE IF NOT EXISTS name_review (
        lu TEXT PRIMARY KEY, u TEXT NOT NULL, st TEXT NOT NULL, t INTEGER NOT NULL,
        agreed INTEGER NOT NULL DEFAULT 0, vk TEXT NOT NULL DEFAULT '', done_t INTEGER NOT NULL DEFAULT 0
    ) WITHOUT ROWID`,
    `CREATE INDEX IF NOT EXISTS name_review_st ON name_review (st, t)`,
];

/** SQL for "this account's username may be shown": join name_review as n */
export const NAME_SHOWN = `(n.st IS NULL OR n.st = 'ok')`;

/** a new account: waiting (or approved, with review off), and when they agreed to the rules */
export const nameAdd = (db: D1Database, lu: string, u: string, now: number, review: boolean): D1PreparedStatement =>
    db.prepare('INSERT OR REPLACE INTO name_review (lu, u, st, t, agreed) VALUES (?, ?, ?, ?, ?)').bind(lu, u, review ? 'wait' : 'ok', now, now);

/** the device a waiting account plays on, so rejecting it can ban that device */
export async function nameDevice(db: D1Database, lu: string, vk: string): Promise<void> {
    if (vk) await db.prepare('UPDATE name_review SET vk = ? WHERE lu = ? AND st = \'wait\' AND vk != ?').bind(vk, lu, vk).run();
}

/** usernames waiting for an admin, oldest first */
export async function namesWaiting(db: D1Database): Promise<{ u: string; t: number }[]> {
    const { results } = await db.prepare('SELECT u, t FROM name_review WHERE st = \'wait\' ORDER BY t ASC LIMIT 200').all<{ u: string; t: number }>();
    return results;
}

/** approve or reject a username (any account, not only waiting ones). Rejecting logs it out everywhere. */
export async function nameDecide(db: D1Database, u: string, ok: boolean): Promise<{ e: string } | { u: string; vk: string }> {
    const lu = u.trim().toLowerCase();
    const a = await db.prepare('SELECT a.u AS u, n.vk AS vk FROM accounts a LEFT JOIN name_review n ON n.lu = a.lu WHERE a.lu = ?').bind(lu).first<{ u: string; vk: string | null }>();
    if (!a) return { e: 'No account called that' };
    const now = Date.now();
    await db.batch([
        db.prepare(`INSERT INTO name_review (lu, u, st, t, done_t) VALUES (?1, ?2, ?3, ?4, ?4)
            ON CONFLICT (lu) DO UPDATE SET st = ?3, done_t = ?4`).bind(lu, a.u, ok ? 'ok' : 'no', now),
        ...(ok ? [] : [db.prepare('DELETE FROM sessions WHERE lu = ?').bind(lu)]),
    ]);
    return { u: a.u, vk: a.vk ?? '' };
}

// ---------- locked names and username changes ----------
// When an admin changes someone's username or display name, it's locked: the game shows that name and ignores
// the name the player's own device asks for, so they can't change it back (until an admin unlocks it).

export const LOCK_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS name_lock (lu TEXT PRIMARY KEY, name TEXT NOT NULL, t INTEGER NOT NULL) WITHOUT ROWID`,
];

/** the display name an admin locked this account to, or '' */
export async function lockedName(db: D1Database, lu: string): Promise<string> {
    return (await db.prepare('SELECT name FROM name_lock WHERE lu = ?').bind(lu).first<{ name: string }>())?.name ?? '';
}
/** lock (name) or unlock ('') an account's display name */
export async function setLock(db: D1Database, lu: string, name: string): Promise<void> {
    if (name) await db.prepare('INSERT OR REPLACE INTO name_lock (lu, name, t) VALUES (?, ?, ?)').bind(lu, name, Date.now()).run();
    else await db.prepare('DELETE FROM name_lock WHERE lu = ?').bind(lu).run();
}

/** a username that was rejected or changed away from stays taken, even with no account behind it */
export async function nameReserved(db: D1Database, lu: string): Promise<boolean> {
    return !!(await db.prepare('SELECT 1 FROM name_review WHERE lu = ? AND st = \'no\'').bind(lu).first());
}

/** every table keyed by the lowercased username (accounts itself and name_review are done separately) */
const LU_TABLES = ['sessions', 'stats', 'stat_caps', 'casino', 'challenge_days', 'streaks', 'votes', 'wallet', 'daily', 'owned', 'name_lock', 'rng', 'supporters', 'support_log', 'support_ticket'];

/**
 * An admin changes a username. Everything the account owns moves to the new name, the new name counts as
 * approved and is locked as the display name, and the old name stays taken so nobody picks it up again.
 * `bad(u)` says why a new username isn't allowed ('' when it is).
 */
export async function renameAccount(db: D1Database, oldU: string, newU: string, bad: (u: string) => string): Promise<{ e: string } | { from: string; to: string }> {
    const olu = oldU.trim().toLowerCase(), to = newU.trim(), nlu = to.toLowerCase();
    const a = await db.prepare('SELECT u FROM accounts WHERE lu = ?').bind(olu).first<{ u: string }>();
    if (!a) return { e: 'No account called ' + oldU.trim() };
    const why = bad(to); if (why) return { e: why };
    if (nlu !== olu && (await db.prepare('SELECT 1 FROM accounts WHERE lu = ?').bind(nlu).first() || await nameReserved(db, nlu))) return { e: 'That username is taken' };
    const now = Date.now();
    const q: D1PreparedStatement[] = [];
    if (nlu !== olu) {
        q.push(db.prepare('UPDATE accounts SET lu = ?, u = ? WHERE lu = ?').bind(nlu, to, olu));
        for (const t of LU_TABLES) q.push(db.prepare(`UPDATE ${t} SET lu = ? WHERE lu = ?`).bind(nlu, olu));
        q.push(db.prepare('UPDATE suggestions SET lu = ?, u = ? WHERE lu = ?').bind(nlu, to, olu));
        q.push(db.prepare('UPDATE support_log SET from_lu = ? WHERE from_lu = ?').bind(nlu, olu));
        q.push(db.prepare('UPDATE support_ticket SET for_lu = ? WHERE for_lu = ?').bind(nlu, olu));
        q.push(db.prepare('DELETE FROM name_review WHERE lu = ?').bind(olu));
        q.push(db.prepare('INSERT INTO name_review (lu, u, st, t, done_t) VALUES (?, ?, \'no\', ?, ?)').bind(olu, a.u, now, now));   // the old name stays taken
    } else {
        q.push(db.prepare('UPDATE accounts SET u = ? WHERE lu = ?').bind(to, olu));
        q.push(db.prepare('UPDATE suggestions SET u = ? WHERE lu = ?').bind(to, olu));
    }
    q.push(db.prepare(`INSERT INTO name_review (lu, u, st, t, done_t) VALUES (?1, ?2, 'ok', ?3, ?3) ON CONFLICT (lu) DO UPDATE SET u = ?2, st = 'ok', done_t = ?3`).bind(nlu, to, now));
    q.push(db.prepare('INSERT OR REPLACE INTO name_lock (lu, name, t) VALUES (?, ?, ?)').bind(nlu, to, now));
    await db.batch(q);
    return { from: a.u, to };
}

/** put an older account whose username the filter now catches back in the queue (it shows as a Wobbler until an admin decides) */
export async function nameRequeue(db: D1Database, lu: string, u: string): Promise<void> {
    await db.prepare('INSERT OR IGNORE INTO name_review (lu, u, st, t) VALUES (?, ?, \'wait\', ?)').bind(lu, u, Date.now()).run();
}

/** check every username no admin has decided on yet against the filter, and queue the ones it catches. Returns how many. */
export async function nameScan(db: D1Database, bad: (u: string) => boolean): Promise<number> {
    const { results } = await db.prepare('SELECT a.lu AS lu, a.u AS u FROM accounts a LEFT JOIN name_review n ON n.lu = a.lu WHERE n.lu IS NULL').all<{ lu: string; u: string }>();
    const hits = results.filter(r => bad(r.u)), now = Date.now();
    for (let i = 0; i < hits.length; i += 50) {
        await db.batch(hits.slice(i, i + 50).map(r => db.prepare('INSERT OR IGNORE INTO name_review (lu, u, st, t) VALUES (?, ?, \'wait\', ?)').bind(r.lu, r.u, now)));
    }
    return hits.length;
}
