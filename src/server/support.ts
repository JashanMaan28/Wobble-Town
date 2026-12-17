// Supporters and the New Server Fund on D1 (the ranks and their perks are in shared/support.ts).
//
// `supporters` keeps one row per account that has given (or been gifted, or gifted someone): its total in cents, when
// MVP+ runs out, what it gifted, and its glow and join message. `support_log` keeps every gift, so an admin
// can see them and undo a mistake. `fund` is one row: the goal and what's been raised toward it.
//
// Payment is cash, in person. A player makes a ticket (`support_ticket`) for a rank and picks one of the times an
// admin is free (`support_slot`). When the admin has the cash they mark it paid in the World's admin action 'sup'
// (k: 'tdone'), which calls recordSupport() with `ticket:<id>` as `ref` (a unique index means a ticket is only ever
// counted once). An admin can also record cash by hand (k: 'add').

import {
    DEFAULT_LOCKS, FUND_GOAL_CENTS, PREMIUM_LEVEL, type PresentView, MAX_OPEN_TICKETS, aRank, cleanLocks, type GameLocks, MAX_TICKET_MONTHS, MAX_TICKET_NOTE, RANK_DEFS, STAR_MS, TICKET_TIERS, glowById, isClock, isDay, levelOf, tagFor, ticketCents,
    type AdminSupport, type AdminTicket, type FundView, type MeetSlot, type SupMe, type SupTag, type SupportView, type TicketStatus, type TicketTier, type TicketView, type WallEntry,
} from '../shared/support';
import { NAME_SHOWN } from './names';
import { ownedOf } from './shop';
import { FINDABLE } from '../shared/rng/drops';
import { DAY_MS, dayOf } from '../shared/reward';

export const SUPPORT_SCHEMA = [
    // cents: everything the account gave (gifts it got count for it, gifts it gave don't); star: MVP+ is paid up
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
    // a ticket: lu made it (and brings the cash); for_lu is who it's for ('' = lu); status 'open', 'done' or 'cancelled';
    // slot: the support_slot picked (0 = none); log_id: the support_log row it became once paid
    `CREATE TABLE IF NOT EXISTS support_ticket (
        id INTEGER PRIMARY KEY AUTOINCREMENT, lu TEXT NOT NULL, for_lu TEXT NOT NULL DEFAULT '', anon INTEGER NOT NULL DEFAULT 0,
        tier TEXT NOT NULL, months INTEGER NOT NULL DEFAULT 0, cents INTEGER NOT NULL, slot INTEGER NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', why TEXT NOT NULL DEFAULT '',
        at INTEGER NOT NULL, closed INTEGER NOT NULL DEFAULT 0, log_id INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE INDEX IF NOT EXISTS support_ticket_lu ON support_ticket (lu, status)`,
    `CREATE INDEX IF NOT EXISTS support_ticket_status ON support_ticket (status, id)`,
    // a time an admin is free to take cash: day YYYY-MM-DD, t_from/t_to HH:MM as typed; end_at: when it ends (ms)
    `CREATE TABLE IF NOT EXISTS support_slot (
        id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, t_from TEXT NOT NULL, t_to TEXT NOT NULL,
        place TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', end_at INTEGER NOT NULL, at INTEGER NOT NULL
    )`,
    // games locked to a rank: g a GameId, lv the level it needs (0 = open, kept so a default stays turned off)
    `CREATE TABLE IF NOT EXISTS support_lock (g TEXT PRIMARY KEY, lv INTEGER NOT NULL)`,
    ...Object.entries(DEFAULT_LOCKS).map(([g, lv]) => `INSERT OR IGNORE INTO support_lock (g, lv) VALUES ('${g}', ${lv})`),
    // once: Wobble Wilds and Wobble Defense started out locked (VIP and VIP+) and are open to everyone now. Only once,
    // so an admin can still lock them again in the panel afterwards. (once_done is the casino's, made before this.)
    `UPDATE support_lock SET lv = 0 WHERE g IN ('wilds', 'defense') AND NOT EXISTS (SELECT 1 FROM once_done WHERE k = 'openlocks')`,
    `INSERT OR IGNORE INTO once_done (k) VALUES ('openlocks')`,
    // Wobble Premium's daily present: the UTC day it was last opened, days in a row, how many in all, and the id of the
    // claim that opened it (random, so two opens at once give one item)
    `CREATE TABLE IF NOT EXISTS sup_gift (lu TEXT PRIMARY KEY, day INTEGER NOT NULL, streak INTEGER NOT NULL, total INTEGER NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID`,
];

/** the most a single record may be (in cents): a typo guard */
export const MAX_GIFT_CENTS = 100_000;
/** the most months of MVP+ one record may add */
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
    /** months of MVP+ (kind 'month') */
    months: number;
    /** show the giver as a kind stranger */
    anon: boolean;
    /** 'cash': a ticket an admin marked paid; 'admin': cash an admin recorded by hand */
    src: 'admin' | 'cash';
    /** `ticket:<id>` for a ticket (so it can't count twice); null for a record by hand */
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
    if (s.kind === 'month' && !s.lu) return 'MVP+ needs an account to go on';
    if (s.fromLu && s.fromLu === s.lu) return 'A gift goes to someone else';
    return '';
}

const fundRow = (db: D1Database, now: number) =>
    db.prepare('INSERT OR IGNORE INTO fund (id, goal, raised, since) VALUES (1, ?, 0, ?)').bind(FUND_GOAL_CENTS, now);

/**
 * Write one gift: to the log, to the account's total (and MVP+'s end), to the giver's gifts and to the fund,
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
        // MVP+ runs on from whichever is later: now, or when it was going to run out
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
    // a paid ticket it came from is waiting again, so it can be marked paid once the mistake is sorted out
    q.push(db.prepare(`UPDATE support_ticket SET status = 'open', closed = 0, log_id = 0 WHERE log_id = ?`).bind(id));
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
            if (levelOf({ ...t, g: undefined }) < def.min) return { e: def.min >= 4 ? 'Gold Leaf is for MVP+' : def.min >= 3 ? 'That glow comes with MVP' : 'Glows come with VIP+' };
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
    const [slots, tickets] = await Promise.all([slotsAhead(db, now), lu ? ticketsOf(db, lu) : Promise.resolve([])]);
    const wall: WallEntry[] = wallQ.results.map(r => {
        const t = tagFor(r.cents, r.star, r.glow, now);
        return { u: r.u, r: t?.r ?? null, ...(t?.s ? { s: 1 as const } : {}), ...(t?.g ? { g: t.g } : {}), ...(r.gifts ? { gifts: r.gifts } : {}) };
    });
    return { fund, wall, gifters: giftQ.results, me: lu ? supMeOf(mine) : null, slots, tickets };
}

/** the admin panel's Supporters tab */
export async function adminSupport(db: D1Database): Promise<AdminSupport> {
    const now = Date.now();
    const [fund, log, n, tickets, slots] = await Promise.all([
        fundOf(db),
        db.prepare(`SELECT l.id AS id, COALESCE(a.u, l.lu) AS u, COALESCE(b.u, l.from_lu) AS fr, l.cents AS cents, l.kind AS kind, l.months AS months, l.anon AS anon, l.src AS src, l.note AS note, l.at AS at
            FROM support_log l LEFT JOIN accounts a ON a.lu = l.lu LEFT JOIN accounts b ON b.lu = l.from_lu ORDER BY l.id DESC LIMIT 40`)
            .all<{ id: number; u: string; fr: string; cents: number; kind: string; months: number; anon: number; src: string; note: string; at: number }>(),
        db.prepare('SELECT COUNT(*) AS n FROM supporters WHERE cents >= 300 OR star > ?').bind(now).first<{ n: number }>(),
        adminTickets(db),
        slotsAhead(db, now),
    ]);
    return {
        fund, supporters: n?.n ?? 0, tickets, slots,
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

// ---------- support tickets and the times to meet ----------

interface TicketRow {
    id: number; lu: string; for_lu: string; anon: number; tier: string; months: number; cents: number; slot: number; note: string;
    status: string; why: string; at: number; closed: number; log_id: number;
    /** joined: the usernames, and the slot (null columns when it's gone) */
    u?: string; for_u?: string | null; s_day?: string | null; s_from?: string; s_to?: string; s_place?: string; s_note?: string; s_end?: number;
}
interface SlotRow { id: number; day: string; t_from: string; t_to: string; place: string; note: string; end_at: number }

const slotOf = (r: SlotRow): MeetSlot => ({ id: r.id, day: r.day, from: r.t_from, to: r.t_to, place: r.place, note: r.note, end: r.end_at });
const TICKET_SELECT = `SELECT t.*, a.u AS u, f.u AS for_u, s.day AS s_day, s.t_from AS s_from, s.t_to AS s_to, s.place AS s_place, s.note AS s_note, s.end_at AS s_end
    FROM support_ticket t LEFT JOIN accounts a ON a.lu = t.lu LEFT JOIN accounts f ON f.lu = t.for_lu AND t.for_lu != '' LEFT JOIN support_slot s ON s.id = t.slot`;

function ticketOf(r: TicketRow): TicketView {
    const tier = (TICKET_TIERS as readonly string[]).includes(r.tier) ? r.tier as TicketTier : 'sparkler';
    const status: TicketStatus = r.status === 'done' || r.status === 'cancelled' ? r.status : 'open';
    return {
        id: r.id, tier, months: r.months, cents: r.cents, for: r.for_lu ? (r.for_u ?? r.for_lu) : '', anon: !!r.anon,
        slot: r.s_day ? { id: r.slot, day: r.s_day, from: r.s_from ?? '', to: r.s_to ?? '', place: r.s_place ?? '', note: r.s_note ?? '', end: r.s_end ?? 0 } : null,
        note: r.note, status, at: r.at, closed: r.closed, why: r.why,
    };
}

/** the times to meet that haven't ended yet, soonest first */
export async function slotsAhead(db: D1Database, now: number): Promise<MeetSlot[]> {
    const r = await db.prepare('SELECT * FROM support_slot WHERE end_at > ? ORDER BY end_at ASC, id ASC LIMIT 40').bind(now).all<SlotRow>();
    return r.results.map(slotOf);
}

/** my tickets, newest first */
export async function ticketsOf(db: D1Database, lu: string): Promise<TicketView[]> {
    const r = await db.prepare(`${TICKET_SELECT} WHERE t.lu = ? ORDER BY t.id DESC LIMIT 12`).bind(lu).all<TicketRow>();
    return r.results.map(ticketOf);
}

/** one ticket, with its usernames */
export async function ticketById(db: D1Database, id: number): Promise<(AdminTicket & { lu: string; forLu: string }) | null> {
    const r = await db.prepare(`${TICKET_SELECT} WHERE t.id = ?`).bind(id).first<TicketRow>();
    return r ? { ...ticketOf(r), u: r.u ?? r.lu, lu: r.lu, forLu: r.for_lu } : null;
}

/** the admin panel: every ticket still waiting (by the time picked, soonest first), then the latest closed ones */
export async function adminTickets(db: D1Database): Promise<AdminTicket[]> {
    const [open, closed] = await Promise.all([
        db.prepare(`${TICKET_SELECT} WHERE t.status = 'open' ORDER BY CASE WHEN s.end_at IS NULL THEN 1 ELSE 0 END, s.end_at ASC, t.id ASC LIMIT 100`).all<TicketRow>(),
        db.prepare(`${TICKET_SELECT} WHERE t.status != 'open' ORDER BY t.closed DESC LIMIT 25`).all<TicketRow>(),
    ]);
    return [...open.results, ...closed.results].map(r => ({ ...ticketOf(r), u: r.u ?? r.lu }));
}

/** a time a ticket may pick: one of the admin's that's still to come. '' when it's fine, else why not */
async function slotBad(db: D1Database, id: number, now: number): Promise<string> {
    if (id > 0) {
        const sl = await db.prepare('SELECT end_at FROM support_slot WHERE id = ?').bind(id).first<{ end_at: number }>();
        if (sl && sl.end_at > now) return '';
    }
    const any = await db.prepare('SELECT 1 AS y FROM support_slot WHERE end_at > ? LIMIT 1').bind(now).first<{ y: number }>();
    if (!any) return 'No times are posted yet. Check back soon';
    return id > 0 ? 'That time has passed. Pick another' : 'Pick one of the times to meet';
}

export interface TicketIn { tier: unknown; months?: unknown; for?: unknown; anon?: unknown; slot?: unknown; note?: unknown }

/** a player makes a ticket. Returns it, or why not. */
export async function makeTicket(db: D1Database, lu: string, b: TicketIn, now: number): Promise<TicketView | { e: string }> {
    if (!(TICKET_TIERS as readonly unknown[]).includes(b.tier)) return { e: 'Pick a rank' };
    const tier = b.tier as TicketTier;
    const months = tier === 'star' ? Math.trunc(Number(b.months) || 1) : 0;
    if (tier === 'star' && !(months >= 1 && months <= MAX_TICKET_MONTHS)) return { e: `From 1 to ${MAX_TICKET_MONTHS} months` };
    const note = typeof b.note === 'string' ? b.note.trim().slice(0, MAX_TICKET_NOTE) : '';
    const forU = typeof b.for === 'string' ? b.for.trim().slice(0, 16) : '';
    let forLu = '';
    if (forU) {
        const f = await db.prepare('SELECT lu FROM accounts WHERE lu = ?').bind(forU.toLowerCase()).first<{ lu: string }>();
        if (!f) return { e: `No player called ${forU}` };
        if (f.lu === lu) return { e: 'That\'s you! Leave "For a friend" off' };
        forLu = f.lu;
    }
    const open = await db.prepare(`SELECT COUNT(*) AS n FROM support_ticket WHERE lu = ? AND status = 'open'`).bind(lu).first<{ n: number }>();
    if ((open?.n ?? 0) >= MAX_OPEN_TICKETS) return { e: `You have ${MAX_OPEN_TICKETS} tickets waiting already. Cancel one, or wait until they're paid` };
    // the time to meet: always one of the admin's own (they never have to go and find anyone)
    const slotId = Math.trunc(Number(b.slot) || 0);
    const why = await slotBad(db, slotId, now);
    if (why) return { e: why };
    const row = await supRowOf(db, forLu || lu);
    const cents = ticketCents(tier, months, row?.cents ?? 0);
    if (cents === null) return { e: forLu ? `${forU} is already ${aRank(RANK_DEFS[tier].name)}` : `You're already ${aRank(RANK_DEFS[tier].name)}` };
    const r = await db.prepare(`INSERT INTO support_ticket (lu, for_lu, anon, tier, months, cents, slot, note, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
        .bind(lu, forLu, forLu && b.anon === true ? 1 : 0, tier, months, cents, slotId, note, now).first<{ id: number }>();
    const t = r ? await ticketById(db, r.id) : null;
    return t ?? { e: 'Couldn\'t make the ticket. Try again' };
}

/** a player changes the time on their waiting ticket, or cancels it */
export async function changeTicket(db: D1Database, lu: string, id: number, b: { slot?: unknown; cancel?: unknown }, now: number): Promise<TicketView | { e: string }> {
    const t = await ticketById(db, id);
    if (!t || t.lu !== lu) return { e: 'That ticket is gone' };
    if (t.status !== 'open') return { e: t.status === 'done' ? 'That ticket is paid already' : 'That ticket was cancelled' };
    if (b.cancel === true) {
        await db.prepare(`UPDATE support_ticket SET status = 'cancelled', why = 'You cancelled it', closed = ? WHERE id = ? AND status = 'open'`).bind(now, id).run();
    } else {
        const slotId = Math.trunc(Number(b.slot) || 0);
        const why = await slotBad(db, slotId, now);
        if (why) return { e: why };
        await db.prepare(`UPDATE support_ticket SET slot = ? WHERE id = ? AND status = 'open'`).bind(slotId, id).run();
    }
    return (await ticketById(db, id)) ?? { e: 'That ticket is gone' };
}

/** an admin closes a ticket: 'done' once paid (with the support_log row it became), or 'cancelled' with a reason.
 *  Only a waiting ticket closes; false when it wasn't waiting. */
export async function closeTicket(db: D1Database, id: number, status: 'done' | 'cancelled', why: string, logId: number, now: number): Promise<boolean> {
    const r = await db.prepare(`UPDATE support_ticket SET status = ?, why = ?, log_id = ?, closed = ? WHERE id = ? AND status = 'open' RETURNING id`)
        .bind(status, why.slice(0, 200), logId, now, id).first<{ id: number }>();
    return !!r;
}

/** an admin says when and where they're free. `end` is when it ends (ms), worked out where they typed it. */
export async function addSlot(db: D1Database, b: { day?: unknown; from?: unknown; to?: unknown; place?: unknown; note?: unknown; end?: unknown }, now: number): Promise<string> {
    if (!isDay(b.day)) return 'Pick a day';
    if (!isClock(b.from) || !isClock(b.to)) return 'Pick a start and an end time';
    if (b.to <= b.from) return 'The end time comes after the start';
    const place = typeof b.place === 'string' ? b.place.trim().slice(0, 60) : '';
    if (!place) return 'Say where';
    const end = Math.trunc(Number(b.end));
    if (!Number.isFinite(end) || end <= now) return 'That time has passed';
    if (end > now + 90 * 24 * 3600 * 1000) return 'Up to 90 days ahead';
    const note = typeof b.note === 'string' ? b.note.trim().slice(0, 120) : '';
    await db.prepare('INSERT INTO support_slot (day, t_from, t_to, place, note, end_at, at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(b.day, b.from, b.to, place, note, end, now).run();
    return '';
}

/** take a time away (the tickets that picked it then ask for another) */
export async function dropSlot(db: D1Database, id: number): Promise<void> {
    await db.prepare('DELETE FROM support_slot WHERE id = ?').bind(id).run();
}

// ---------- games locked to a rank ----------
/** every lock in force */
export async function gameLocksOf(db: D1Database): Promise<GameLocks> {
    const r = await db.prepare('SELECT g, lv FROM support_lock WHERE lv > 0').all<{ g: string; lv: number }>();
    return cleanLocks(Object.fromEntries(r.results.map(x => [x.g, x.lv])));
}

/** lock a game to a level (0 opens it to everyone); the locks after */
export async function setGameLock(db: D1Database, g: string, lv: number): Promise<GameLocks> {
    const level = Math.max(0, Math.min(4, Math.trunc(lv) || 0));
    await db.prepare('INSERT INTO support_lock (g, lv) VALUES (?, ?) ON CONFLICT(g) DO UPDATE SET lv = excluded.lv').bind(g, level).run();
    return gameLocksOf(db);
}

// ---------- Wobble Premium's daily present ----------
/** a random claim id below 2^53 (it survives D1 exactly) */
function claimId(): number {
    const [a, b] = crypto.getRandomValues(new Uint32Array(2));
    return (a! & 0xfffff) * 2 ** 32 + b! + 1;
}

/** where my present stands today */
export async function presentState(db: D1Database, lu: string, now = Date.now()): Promise<PresentView> {
    const r = await db.prepare('SELECT day, streak, total FROM sup_gift WHERE lu = ?').bind(lu).first<{ day: number; streak: number; total: number }>();
    const today = dayOf(now);
    const ready = !r || r.day < today;
    // a streak shows until a day is missed
    const streak = !r ? 0 : r.day >= today - 1 ? r.streak : 0;
    return { ready, streak, total: r?.total ?? 0, next: ready ? 0 : (today + 1) * DAY_MS - now };
}

/**
 * Open today's present: supporters only, once a UTC day. It holds an avatar item I don't own yet (one Wobble RNG can
 * find: common or rare, never Wobux, credits or luck), or nothing once I own every one. The day moves first, and the
 * item goes in only if the row carries this claim's id, so two opens at once give one item.
 */
export async function openPresent(db: D1Database, lu: string, now = Date.now()): Promise<{ e: string } | { v: PresentView; item: string | null }> {
    const row = await supRowOf(db, lu);
    if (levelOf(supTagOf(row, now)) < PREMIUM_LEVEL) return { e: 'The daily present is for supporters. See Supporters in the menu' };
    const before = await presentState(db, lu, now);
    if (!before.ready) return { e: 'You opened today\'s present already. Come back tomorrow!' };
    const owned = new Set(await ownedOf(db, lu));
    const left = FINDABLE.filter(i => !owned.has(i.id));
    const pick = left.length ? left[Math.floor(Math.random() * left.length)]!.id : null;
    const today = dayOf(now), id = claimId();
    const steps = [
        db.prepare(`INSERT INTO sup_gift (lu, day, streak, total, at) VALUES (?1, ?2, 1, 1, ?3)
            ON CONFLICT (lu) DO UPDATE SET streak = CASE WHEN sup_gift.day = ?2 - 1 THEN sup_gift.streak + 1 ELSE 1 END, total = sup_gift.total + 1, day = ?2, at = ?3
            WHERE sup_gift.day < ?2`).bind(lu, today, id),
    ];
    if (pick) steps.push(db.prepare('INSERT OR IGNORE INTO owned (lu, item, at) SELECT ?1, ?2, ?3 FROM sup_gift WHERE lu = ?1 AND at = ?4').bind(lu, pick, now, id));
    const rs = await db.batch(steps);
    if (!rs[0]!.meta.changes) return { e: 'You opened today\'s present already. Come back tomorrow!' };
    return { v: await presentState(db, lu, now), item: pick };
}
