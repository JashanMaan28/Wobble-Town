// Supporters and the New Server Fund on D1 (the ranks and their perks are in shared/support.ts).
//
// `supporters` keeps one row per account that has given (or been gifted, or gifted someone): its total in cents, when
// Festival Star runs out, what it gifted, and its glow and join message. `support_log` keeps every gift, so an admin
// can see them and undo a mistake. `fund` is one row: the goal and what's been raised toward it.
//
// Ko-fi isn't connected yet: the World's admin action 'sup' calls recordSupport() for now. The webhook will call it
// too, with the Ko-fi transaction id as `ref` (a unique index makes a repeated webhook do nothing).

import { FUND_GOAL_CENTS, STAR_MS, glowById, levelOf, tagFor, type AdminSupport, type FundView, type SupMe, type SupTag, type SupportView, type WallEntry } from '../shared/support';
import { NAME_SHOWN } from './names';

export const SUPPORT_SCHEMA = [
    // cents: everything the account gave (gifts it got count for it, gifts it gave don't); star: Festival Star is paid up
    // until then (ms); gifted/gifts: what it gave other people; glow: a GLOWS id ('' = its rank's colour)
    `CREATE TABLE IF NOT EXISTS supporters (
        lu TEXT PRIMARY KEY, cents INTEGER NOT NULL DEFAULT 0, star INTEGER NOT NULL DEFAULT 0,
        gifted INTEGER NOT NULL DEFAULT 0, gifts INTEGER NOT NULL DEFAULT 0,
        glow TEXT NOT NULL DEFAULT '', joinmsg INTEGER NOT NULL DEFAULT 1,
        first INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0
    ) WITHOUT ROWID`,
    // lu: who it's for ('' = the fund only); from_lu: who gifted it ('' = they gave it themselves, or anon); kind: 'once' or 'month'
    `CREATE TABLE IF NOT EXISTS support_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT, lu TEXT NOT NULL, from_lu TEXT NOT NULL DEFAULT '',
        cents INTEGER NOT NULL, kind TEXT NOT NULL, months INTEGER NOT NULL DEFAULT 0, anon INTEGER NOT NULL DEFAULT 0,
        src TEXT NOT NULL, ref TEXT, note TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS support_log_ref ON support_log (ref) WHERE ref IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS fund (id INTEGER PRIMARY KEY CHECK (id = 1), goal INTEGER NOT NULL, raised INTEGER NOT NULL, since INTEGER NOT NULL)`,
];

/** the most a single record may be (in cents): a typo guard */
export const MAX_GIFT_CENTS = 100_000;
/** the most months of Festival Star one record may add */
export const MAX_MONTHS = 12;
/** names shown on the Wall of Thanks */
export const WALL_SIZE = 200;

export interface SupRow { lu: string; cents: number; star: number; gifted: number; gifts: number; glow: string; joinmsg: number; first: number; last: number }

export const supTagOf = (r: SupRow | null, now: number): SupTag | null => (r ? tagFor(r.cents, r.star, r.glow, now) : null);

export function supMeOf(r: SupRow | null): SupMe {
    return r
        ? { cents: r.cents, star: r.star, gifted: r.gifted, gifts: r.gifts, glow: r.glow, join: !!r.joinmsg, since: r.first }
        : { cents: 0, star: 0, gifted: 0, gifts: 0, glow: '', join: true, since: 0 };
}

export async function supRowOf(db: D1Database, lu: string): Promise<SupRow | null> {
    return db.prepare('SELECT * FROM supporters WHERE lu = ?').bind(lu).first<SupRow>();
}

export async function fundOf(db: D1Database): Promise<FundView> {
    const f = await db.prepare('SELECT goal, raised, since FROM fund WHERE id = 1').first<{ goal: number; raised: number; since: number }>();
    const since = f?.since ?? 0;
    const b = await db.prepare(`SELECT COUNT(DISTINCT CASE WHEN anon = 1 OR (lu = '' AND from_lu = '') THEN 'a' || id WHEN from_lu != '' THEN from_lu ELSE lu END) AS n FROM support_log WHERE at >= ?`).bind(since).first<{ n: number }>();
    return { raised: Math.max(0, f?.raised ?? 0), goal: f?.goal ?? FUND_GOAL_CENTS, backers: b?.n ?? 0 };
}

export interface SupportIn {
    /** who it's for ('' = the fund only, nobody ranks up) */
    lu: string;
    /** who gifted it ('' = nobody: they gave it themselves) */
    fromLu: string;
    cents: number;
    kind: 'once' | 'month';
    /** months of Festival Star (kind 'month') */
    months: number;
    /** show the giver as a kind stranger */
    anon: boolean;
    src: 'admin' | 'kofi';
    /** Ko-fi's transaction id (null for an admin's record) */
    ref: string | null;
    note: string;
    now: number;
}

export interface SupportOut {
    /** the record's id, or 0 when `ref` was seen before (nothing changed) */
    id: number;
    /** the account it's for, before and after */
    was: SupRow | null; row: SupRow | null;
    /** the giver's row afterwards, for a gift */
    giver: SupRow | null;
    fund: { before: FundView; after: FundView };
}

/** check a record before it's written: '' when it's fine, else why not */
export function supportBad(s: SupportIn): string {
    if (!Number.isInteger(s.cents) || s.cents < 1 || s.cents > MAX_GIFT_CENTS) return `An amount from $0.01 to $${MAX_GIFT_CENTS / 100}`;
    if (s.kind === 'month' && (!Number.isInteger(s.months) || s.months < 1 || s.months > MAX_MONTHS)) return `From 1 to ${MAX_MONTHS} months`;
    if (s.kind === 'month' && !s.lu) return 'Festival Star needs an account to go on';
    if (s.fromLu && s.fromLu === s.lu) return 'A gift goes to someone else';
    return '';
}

const fundRow = (db: D1Database, now: number) =>
    db.prepare('INSERT OR IGNORE INTO fund (id, goal, raised, since) VALUES (1, ?, 0, ?)').bind(FUND_GOAL_CENTS, now);

/**
 * Write one gift: to the log, to the account's total (and Festival Star's end), to the giver's gifts and to the fund,
 * all in one batch. A `ref` that was recorded before changes nothing (id 0).
 */
export async function recordSupport(db: D1Database, s: SupportIn): Promise<SupportOut> {
    const why = supportBad(s); if (why) throw new Error(why);
    const before = await fundOf(db);
    const was = s.lu ? await supRowOf(db, s.lu) : null;
    const q: D1PreparedStatement[] = [fundRow(db, s.now)];
    q.push(db.prepare('INSERT INTO support_log (lu, from_lu, cents, kind, months, anon, src, ref, note, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id')
        .bind(s.lu, s.fromLu, s.cents, s.kind, s.kind === 'month' ? s.months : 0, s.anon ? 1 : 0, s.src, s.ref, s.note.slice(0, 200), s.now));
    const res = await db.batch<{ id: number }>(q);
    const id = res[1]?.results?.[0]?.id ?? 0;
    if (!id) return { id: 0, was, row: was, giver: s.fromLu ? await supRowOf(db, s.fromLu) : null, fund: { before, after: before } };
    const add = s.kind === 'month' ? s.months * STAR_MS : 0;
    const w: D1PreparedStatement[] = [db.prepare('UPDATE fund SET raised = raised + ? WHERE id = 1').bind(s.cents)];
    if (s.lu) {
        // Festival Star runs on from whichever is later: now, or when it was going to run out
        w.push(db.prepare(`INSERT INTO supporters (lu, cents, star, first, last) VALUES (?1, ?2, CASE WHEN ?3 > 0 THEN ?4 + ?3 ELSE 0 END, ?4, ?4)
            ON CONFLICT (lu) DO UPDATE SET cents = cents + ?2, star = CASE WHEN ?3 > 0 THEN MAX(star, ?4) + ?3 ELSE star END,
            first = CASE WHEN first = 0 THEN ?4 ELSE first END, last = ?4`).bind(s.lu, s.cents, add, s.now));
    }
    if (s.fromLu) {
        w.push(db.prepare(`INSERT INTO supporters (lu, gifted, gifts, first, last) VALUES (?1, ?2, 1, ?3, ?3)
            ON CONFLICT (lu) DO UPDATE SET gifted = gifted + ?2, gifts = gifts + 1, first = CASE WHEN first = 0 THEN ?3 ELSE first END, last = ?3`).bind(s.fromLu, s.cents, s.now));
    }
    await db.batch(w);
    const [row, giver, after] = await Promise.all([s.lu ? supRowOf(db, s.lu) : null, s.fromLu ? supRowOf(db, s.fromLu) : null, fundOf(db)]);
    return { id, was, row, giver, fund: { before, after } };
}

/** take a record back (an admin's mistake): everything it added comes off again. Returns who it touched, or null. */
export async function undoSupport(db: D1Database, id: number): Promise<{ lu: string; fromLu: string } | null> {
    const r = await db.prepare('SELECT * FROM support_log WHERE id = ?').bind(id).first<{ lu: string; from_lu: string; cents: number; kind: string; months: number }>();
    if (!r) return null;
    const q: D1PreparedStatement[] = [
        db.prepare('DELETE FROM support_log WHERE id = ?').bind(id),
        db.prepare('UPDATE fund SET raised = MAX(0, raised - ?) WHERE id = 1').bind(r.cents),
    ];
    if (r.lu) q.push(db.prepare('UPDATE supporters SET cents = MAX(0, cents - ?), star = CASE WHEN ? > 0 THEN MAX(0, star - ?) ELSE star END WHERE lu = ?').bind(r.cents, r.months, r.months * STAR_MS, r.lu));
    if (r.from_lu) q.push(db.prepare('UPDATE supporters SET gifted = MAX(0, gifted - ?), gifts = MAX(0, gifts - 1) WHERE lu = ?').bind(r.cents, r.from_lu));
    await db.batch(q);
    return { lu: r.lu, fromLu: r.from_lu };
}

/** an admin sets the goal (cents), or starts the fund again from nothing */
export async function setFund(db: D1Database, goal: number | null, reset: boolean, now: number): Promise<FundView> {
    const q: D1PreparedStatement[] = [fundRow(db, now)];
    if (goal !== null) q.push(db.prepare('UPDATE fund SET goal = ? WHERE id = 1').bind(goal));
    if (reset) q.push(db.prepare('UPDATE fund SET raised = 0, since = ? WHERE id = 1').bind(now));
    await db.batch(q);
    return fundOf(db);
}

/** a supporter picks their glow and whether they get a join message. Returns the row afterwards, or an error. */
export async function setSupPrefs(db: D1Database, lu: string, glow: string | undefined, join: boolean | undefined, now: number): Promise<SupRow | { e: string }> {
    const r = await supRowOf(db, lu);
    const t = supTagOf(r, now);
    if (!r || !t) return { e: 'Supporters only' };
    let g = r.glow;
    if (glow !== undefined) {
        if (glow === '') g = '';
        else {
            const def = glowById(glow);
            if (!def) return { e: 'No such glow' };
            if (levelOf({ ...t, g: undefined }) < def.min) return { e: def.min >= 4 ? 'Gold Leaf is for Festival Stars' : def.min >= 3 ? 'That glow comes with Beacon' : 'Glows come with Lantern' };
            g = def.id;
        }
    }
    const j = join === undefined ? r.joinmsg : join ? 1 : 0;
    await db.prepare('UPDATE supporters SET glow = ?, joinmsg = ? WHERE lu = ?').bind(g, j, lu).run();
    return { ...r, glow: g, joinmsg: j };
}

/** the Supporters screen: the fund, the Wall of Thanks, the top gifters and (with an account) mine */
export async function supportView(db: D1Database, lu: string | null, now: number): Promise<SupportView> {
    const [fund, wallQ, giftQ, mine] = await Promise.all([
        fundOf(db),
        db.prepare(`SELECT a.u AS u, s.cents AS cents, s.star AS star, s.glow AS glow, s.gifts AS gifts, s.first AS first FROM supporters s JOIN accounts a ON a.lu = s.lu
            LEFT JOIN name_review n ON n.lu = s.lu WHERE (s.cents >= 300 OR s.star > ?) AND ${NAME_SHOWN}
            ORDER BY CASE WHEN s.star > ? THEN 1 ELSE 0 END DESC, s.cents DESC, s.first ASC LIMIT ?`).bind(now, now, WALL_SIZE).all<{ u: string; cents: number; star: number; glow: string; gifts: number; first: number }>(),
        db.prepare(`SELECT a.u AS u, s.gifts AS gifts FROM supporters s JOIN accounts a ON a.lu = s.lu LEFT JOIN name_review n ON n.lu = s.lu
            WHERE s.gifts > 0 AND ${NAME_SHOWN} ORDER BY s.gifts DESC, s.gifted DESC, s.first ASC LIMIT 10`).all<{ u: string; gifts: number }>(),
        lu ? supRowOf(db, lu) : Promise.resolve(null),
    ]);
    const wall: WallEntry[] = wallQ.results.map(r => {
        const t = tagFor(r.cents, r.star, r.glow, now);
        return { u: r.u, r: t?.r ?? null, ...(t?.s ? { s: 1 as const } : {}), ...(t?.g ? { g: t.g } : {}), ...(r.gifts ? { gifts: r.gifts } : {}) };
    });
    return { fund, wall, gifters: giftQ.results, me: lu ? supMeOf(mine) : null };
}

/** the admin panel's Supporters tab */
export async function adminSupport(db: D1Database): Promise<AdminSupport> {
    const [fund, log, n] = await Promise.all([
        fundOf(db),
        db.prepare(`SELECT l.id AS id, COALESCE(a.u, l.lu) AS u, COALESCE(b.u, l.from_lu) AS fr, l.cents AS cents, l.kind AS kind, l.months AS months, l.anon AS anon, l.src AS src, l.note AS note, l.at AS at
            FROM support_log l LEFT JOIN accounts a ON a.lu = l.lu LEFT JOIN accounts b ON b.lu = l.from_lu ORDER BY l.id DESC LIMIT 40`)
            .all<{ id: number; u: string; fr: string; cents: number; kind: string; months: number; anon: number; src: string; note: string; at: number }>(),
        db.prepare('SELECT COUNT(*) AS n FROM supporters WHERE cents >= 300 OR star > ?').bind(Date.now()).first<{ n: number }>(),
    ]);
    return {
        fund, supporters: n?.n ?? 0,
        log: log.results.map(r => ({ id: r.id, u: r.u, from: r.fr, cents: r.cents, kind: r.kind === 'month' ? 'month' : 'once', months: r.months, anon: !!r.anon, src: r.src, note: r.note, at: r.at })),
    };
}

/** the name the town may be told for an account: its username once an admin approved it, else '' (a Wobbler name
 *  mustn't give the real one away) */
export async function shownName(db: D1Database, lu: string): Promise<string> {
    if (!lu) return '';
    const r = await db.prepare(`SELECT a.u AS u FROM accounts a LEFT JOIN name_review n ON n.lu = a.lu WHERE a.lu = ? AND ${NAME_SHOWN}`).bind(lu).first<{ u: string }>();
    return r?.u ?? '';
}
