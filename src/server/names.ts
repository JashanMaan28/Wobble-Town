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
