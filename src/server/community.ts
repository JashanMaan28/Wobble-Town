// The community center on D1: the suggestion box, the voting board and the ads board.
//
// Anyone with an account drops a suggestion in the box. It waits ('pending') until an admin approves it
// ('open'); then everyone with an account can vote for it. Admins pin ads to the board. Players reach this
// over HTTP (/api/board, /api/suggest, /api/vote, from handleApi in accounts.ts); admins reach it through
// the World (the admin panel's Community tab), which checks the admin password.
//
// The tables are made with the rest of the schema (accounts.ts), before the first query.

import { textIsBad } from '../shared/filter';
import { AD_TONES, LB_SIZE, MAX_ADS, MAX_AD_TEXT, MAX_AD_TITLE, MAX_PENDING_PER_ACCOUNT, MAX_SUGGESTION, MIN_SUGGESTION, type AdTone, type AdView, type BoardView, type SuggestionView } from '../shared/api';
import type { AdminBoard } from '../shared/protocol';
import { NAME_SHOWN } from './names';
import { str } from './util';

/** approved suggestions on the board (the most votes win a place) */
export const BOARD_SIZE = 50;
/** suggestions waiting for an admin, from everyone together: past this the box is full */
export const MAX_PENDING_ALL = 200;
/** new suggestions one account may write in a day */
export const SUGGEST_PER_DAY = 10;

export const COMMUNITY_SCHEMA = [
    // state: 'pending' (waiting for an admin) or 'open' (on the board). A rejected or removed one is deleted.
    // votes: the count of its rows in `votes`, kept here so the board sorts without counting
    `CREATE TABLE IF NOT EXISTS suggestions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        lu TEXT NOT NULL, u TEXT NOT NULL, text TEXT NOT NULL,
        state TEXT NOT NULL, votes INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS suggestions_board ON suggestions (state, votes DESC, created)`,
    `CREATE INDEX IF NOT EXISTS suggestions_lu ON suggestions (lu, state)`,
    `CREATE TABLE IF NOT EXISTS votes (sid INTEGER NOT NULL, lu TEXT NOT NULL, PRIMARY KEY (sid, lu)) WITHOUT ROWID`,
    `CREATE INDEX IF NOT EXISTS votes_lu ON votes (lu)`,
    `CREATE TABLE IF NOT EXISTS ads (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, text TEXT NOT NULL, tone TEXT NOT NULL, created INTEGER NOT NULL)`,
    // Wobux: one row per account that has ever had any (no row = 0). Only admins give them out so far (giveWobux).
    `CREATE TABLE IF NOT EXISTS wallet (lu TEXT PRIMARY KEY, wobux INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID`,
];

interface SRow { id: number; u: string; text: string; votes: number; created: number }
interface ARow { id: number; title: string; text: string; tone: string; created: number }
const sView = (r: SRow): SuggestionView => ({ id: r.id, u: r.u, text: r.text, votes: r.votes, at: r.created });
const isTone = (t: unknown): t is AdTone => typeof t === 'string' && (AD_TONES as readonly string[]).includes(t);
const aView = (r: ARow): AdView => ({ id: r.id, title: r.title, text: r.text, tone: isTone(r.tone) ? r.tone : 'sun', at: r.created });

/** an account's Wobux */
export async function wobuxOf(db: D1Database, lu: string): Promise<number> {
    const r = await db.prepare('SELECT wobux FROM wallet WHERE lu = ?').bind(lu).first<{ wobux: number }>();
    return Math.max(0, r?.wobux ?? 0);
}

/** the Wobux leaderboard: the richest LB_SIZE accounts (a tie goes to the name that sorts first), and where I stand */
export async function wobuxBoard(db: D1Database, me: { u: string; lu: string } | null): Promise<{ list: [string, number][]; mine: { u: string; v: number; rank: number } | null }> {
    const { results } = await db.prepare(`SELECT a.u AS u, w.wobux AS v FROM wallet w JOIN accounts a ON a.lu = w.lu LEFT JOIN name_review n ON n.lu = a.lu WHERE w.wobux > 0 AND ${NAME_SHOWN} ORDER BY w.wobux DESC, w.lu ASC LIMIT ?`)
        .bind(LB_SIZE).all<{ u: string; v: number }>();
    let mine: { u: string; v: number; rank: number } | null = null;
    if (me) {
        const v = await wobuxOf(db, me.lu);
        let rank = 0;
        if (v > 0) {
            const r = await db.prepare(`SELECT COUNT(*) AS n FROM wallet w JOIN accounts a ON a.lu = w.lu LEFT JOIN name_review n ON n.lu = a.lu WHERE (w.wobux > ?1 OR (w.wobux = ?1 AND w.lu < ?2)) AND ${NAME_SHOWN}`)
                .bind(v, me.lu).first<{ n: number }>();
            rank = (r?.n ?? 0) + 1;
        }
        mine = { u: me.u, v, rank };
    }
    return { list: results.map(r => [r.u, r.v] as [string, number]), mine };
}

/**
 * Admin: give an account Wobux (a negative amount takes them away; the balance never goes below 0).
 * Returns the new balance, or null when there's no such account.
 */
export async function giveWobux(db: D1Database, u: string, delta: number): Promise<{ u: string; n: number } | null> {
    const lu = u.toLowerCase();
    const a = await db.prepare('SELECT u FROM accounts WHERE lu = ?').bind(lu).first<{ u: string }>();
    if (!a) return null;
    const d = Math.trunc(Math.max(-1e9, Math.min(1e9, delta)));
    await db.batch([
        db.prepare('INSERT OR IGNORE INTO wallet (lu, wobux) VALUES (?, 0)').bind(lu),
        db.prepare('UPDATE wallet SET wobux = MAX(0, MIN(1000000000, wobux + ?)) WHERE lu = ?').bind(d, lu),
    ]);
    return { u: a.u, n: await wobuxOf(db, lu) };
}

async function openList(db: D1Database): Promise<SuggestionView[]> {
    const { results } = await db.prepare('SELECT id, u, text, votes, created FROM suggestions WHERE state = \'open\' ORDER BY votes DESC, created ASC LIMIT ?').bind(BOARD_SIZE).all<SRow>();
    return results.map(sView);
}
async function adList(db: D1Database): Promise<AdView[]> {
    const { results } = await db.prepare('SELECT id, title, text, tone, created FROM ads ORDER BY created DESC, id DESC LIMIT ?').bind(MAX_ADS).all<ARow>();
    return results.map(aView);
}
const pendingOf = async (db: D1Database, lu: string): Promise<number> =>
    (await db.prepare('SELECT COUNT(*) AS n FROM suggestions WHERE lu = ? AND state = \'pending\'').bind(lu).first<{ n: number }>())?.n ?? 0;

// ---------- for players (handleApi) ----------
/** the boards; `lu` (logged in) adds what I voted for and how many of mine wait */
export async function board(db: D1Database, lu: string | null): Promise<BoardView> {
    const [ads, open] = await Promise.all([adList(db), openList(db)]);
    if (!lu || !open.length) return { ads, open, voted: [], pending: lu ? await pendingOf(db, lu) : 0 };
    const ids = open.map(s => s.id);
    const [mine, pending] = await Promise.all([
        db.prepare(`SELECT sid FROM votes WHERE lu = ? AND sid IN (${ids.map(() => '?').join(',')})`).bind(lu, ...ids).all<{ sid: number }>(),
        pendingOf(db, lu),
    ]);
    return { ads, open, voted: mine.results.map(r => r.sid), pending };
}

/**
 * a new suggestion from an account: '' and how many of theirs now wait, or what's wrong.
 * `perDay` counts this account's suggestions today (the caller's rate limit, kept in D1).
 */
export async function suggest(db: D1Database, a: { lu: string; u: string }, text: unknown, perDay: () => Promise<number>): Promise<{ e: string; pending: number }> {
    // line breaks and runs of spaces become one space first (str() would drop a line break, joining two words)
    const t = str(typeof text === 'string' ? text.replace(/\s+/g, ' ') : '', MAX_SUGGESTION + 1);
    if (t.length < MIN_SUGGESTION) return { e: 'Write a little more than that', pending: 0 };
    if (t.length > MAX_SUGGESTION) return { e: `Keep it under ${MAX_SUGGESTION} characters`, pending: 0 };
    if (textIsBad(t)) return { e: 'Please keep it friendly', pending: 0 };
    const mine = await pendingOf(db, a.lu);
    if (mine >= MAX_PENDING_PER_ACCOUNT) return { e: `You have ${mine} suggestions waiting for an admin · wait until they're read`, pending: mine };
    const all = (await db.prepare('SELECT COUNT(*) AS n FROM suggestions WHERE state = \'pending\'').first<{ n: number }>())?.n ?? 0;
    if (all >= MAX_PENDING_ALL) return { e: 'The suggestion box is full right now · try again later', pending: mine };
    const same = await db.prepare('SELECT id FROM suggestions WHERE lu = ? AND text = ? COLLATE NOCASE').bind(a.lu, t).first();
    if (same) return { e: 'You already suggested that', pending: mine };
    if (await perDay() > SUGGEST_PER_DAY) return { e: 'That\'s lots of ideas for one day · come back tomorrow', pending: mine };
    await db.prepare('INSERT INTO suggestions (lu, u, text, state, votes, created) VALUES (?, ?, ?, \'pending\', 0, ?)').bind(a.lu, a.u, t, Date.now()).run();
    return { e: '', pending: mine + 1 };
}

/** vote for an open suggestion (on) or take the vote back: its new count, or what's wrong */
export async function vote(db: D1Database, lu: string, id: unknown, on: boolean): Promise<{ e: string; votes: number }> {
    const sid = Number(id);
    if (!Number.isSafeInteger(sid) || sid <= 0) return { e: 'That suggestion is gone', votes: 0 };
    const s = await db.prepare('SELECT state FROM suggestions WHERE id = ?').bind(sid).first<{ state: string }>();
    if (!s || s.state !== 'open') return { e: 'That suggestion is gone', votes: 0 };
    const recount = db.prepare('UPDATE suggestions SET votes = (SELECT COUNT(*) FROM votes WHERE sid = ?1) WHERE id = ?1 RETURNING votes').bind(sid);
    const [, r] = await db.batch([
        on ? db.prepare('INSERT OR IGNORE INTO votes (sid, lu) VALUES (?, ?)').bind(sid, lu) : db.prepare('DELETE FROM votes WHERE sid = ? AND lu = ?').bind(sid, lu),
        recount,
    ]) as [D1Result, D1Result<{ votes: number }>];
    return { e: '', votes: r.results[0]?.votes ?? 0 };
}

// ---------- for admins (the World) ----------
export async function adminBoard(db: D1Database): Promise<AdminBoard> {
    const [pending, open, ads] = await Promise.all([
        db.prepare('SELECT id, u, text, votes, created FROM suggestions WHERE state = \'pending\' ORDER BY created ASC LIMIT ?').bind(MAX_PENDING_ALL).all<SRow>(),
        openList(db), adList(db),
    ]);
    return { pending: pending.results.map(sView), open, ads };
}

/** approve a waiting suggestion: '' or what's wrong */
export async function approve(db: D1Database, id: unknown): Promise<string> {
    const r = await db.prepare('UPDATE suggestions SET state = \'open\' WHERE id = ? AND state = \'pending\' RETURNING id').bind(Number(id) || 0).first();
    return r ? '' : 'That suggestion is gone';
}

/** reject a waiting one, or take one off the board (its votes go with it) */
export async function removeSuggestion(db: D1Database, id: unknown): Promise<string> {
    const sid = Number(id) || 0;
    const [, r] = await db.batch([
        db.prepare('DELETE FROM votes WHERE sid = ?').bind(sid),
        db.prepare('DELETE FROM suggestions WHERE id = ? RETURNING id').bind(sid),
    ]) as [D1Result, D1Result];
    return r.results.length ? '' : 'That suggestion is gone';
}

/** pin an ad: '' or what's wrong */
export async function postAd(db: D1Database, title: unknown, text: unknown, tone: unknown): Promise<string> {
    const t = str(title, MAX_AD_TITLE), x = str(text, MAX_AD_TEXT);
    if (!t) return 'Give the ad a title';
    const n = (await db.prepare('SELECT COUNT(*) AS n FROM ads').first<{ n: number }>())?.n ?? 0;
    if (n >= MAX_ADS) return `The board holds ${MAX_ADS} ads · take one down first`;
    await db.prepare('INSERT INTO ads (title, text, tone, created) VALUES (?, ?, ?, ?)').bind(t, x, isTone(tone) ? tone : 'sun', Date.now()).run();
    return '';
}

export async function removeAd(db: D1Database, id: unknown): Promise<string> {
    const r = await db.prepare('DELETE FROM ads WHERE id = ? RETURNING id').bind(Number(id) || 0).first();
    return r ? '' : 'That ad is gone';
}
