// The casino's money on D1: credits (in cents), swapped for Wobux at the cashier, played at the machines and tables.
// shared/casino/bank.ts says how it works. Players reach this over HTTP (/api/cz*, from handleApi in accounts.ts).
//
// Everything that moves money is one guarded UPDATE (or a batch, which D1 runs as one transaction), so two requests
// at once can't spend the same credits twice. The slots and Plinko are rolled here, with crypto randomness.
// The table games are dealt by the server (tables.ts, in the World): sitting moves all my credits onto the table
// (czsit); the World seats me with exactly that, keeps the stack it deals me (`last`, written every few seconds) and
// pays it back when I leave, never more than I sat down with plus what's left of the day's table cap. A browser never
// reports a stack. If the World lost the table (a restart), the next `cz` with settle pays back the `last` it kept.

import { CENTS_PER_WOBUX, MAX_CREDITS, MAX_EXCHANGE, PLINKO_BATCH, TABLE_DAY_CAP, casinoDay, isTableGame, tablePayback, type CasinoView, type TableGame } from '../shared/casino/bank';
import { drop, PLINKO_MAX, RISKS, type Risk } from '../shared/casino/plinko';
import { SLOT_MAX, spin } from '../shared/casino/slots';
import { count, has, layout as mineLayout, MINES_MAX, payOf as minesPayOf, TILES, validMines, type MinesEnd, type MinesRound } from '../shared/casino/mines';
import { wobuxOf } from './community';

export const CASINO_SCHEMA = [
    // one row per account that has been to the casino. tbl: the table holding the credits (esc: what was sat down
    // with; last: the newest stack reported; tat: when I sat, so a settle can't happen twice). day/won: table
    // winnings paid out today (UTC), for the daily cap.
    `CREATE TABLE IF NOT EXISTS casino (
        lu TEXT PRIMARY KEY, credits INTEGER NOT NULL DEFAULT 0,
        tbl TEXT, esc INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0, tat INTEGER NOT NULL DEFAULT 0,
        day TEXT NOT NULL DEFAULT '', won INTEGER NOT NULL DEFAULT 0
    ) WITHOUT ROWID`,
    // a Wobble Mines round in play (one per account): the bet is already taken; the mines (a bitmask) stay here until
    // it ends. id: this round, so a pick or a cash-out can only ever count once.
    `CREATE TABLE IF NOT EXISTS mines (
        lu TEXT PRIMARY KEY, id INTEGER NOT NULL, bet INTEGER NOT NULL, n INTEGER NOT NULL,
        layout INTEGER NOT NULL, picks INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL
    ) WITHOUT ROWID`,
];

interface CRow { credits: number; tbl: string | null; esc: number; last: number; tat: number; day: string; won: number }

/** a random number in [0, 1), from the platform's crypto */
const cryptoRng = (): number => crypto.getRandomValues(new Uint32Array(1))[0]! / 4294967296;

const wholeInt = (v: unknown, lo: number, hi: number): number | null =>
    typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null;

async function rowOf(db: D1Database, lu: string): Promise<CRow> {
    await db.prepare('INSERT OR IGNORE INTO casino (lu) VALUES (?)').bind(lu).run();
    return (await db.prepare('SELECT credits, tbl, esc, last, tat, day, won FROM casino WHERE lu = ?').bind(lu).first<CRow>())!;
}

const capLeftOf = (r: CRow, now = Date.now()): number => Math.max(0, TABLE_DAY_CAP - (r.day === casinoDay(now) ? r.won : 0));

export async function casinoView(db: D1Database, lu: string, r?: CRow): Promise<CasinoView> {
    const row = r ?? await rowOf(db, lu);
    return {
        wobux: await wobuxOf(db, lu), credits: row.credits,
        table: isTableGame(row.tbl) ? row.tbl : null, esc: row.tbl ? row.esc : 0, capLeft: capLeftOf(row),
    };
}

/** pay a table back: `stack` (capped) goes to my credits, and the table lets go. Returns what came back (0 if another request got there first). */
async function settle(db: D1Database, lu: string, r: CRow, stack: number): Promise<number> {
    if (!r.tbl) return 0;
    const now = Date.now(), day = casinoDay(now), left = capLeftOf(r, now);
    const back = tablePayback(stack, r.esc, left);
    const won = (r.day === day ? r.won : 0) + Math.max(0, back - r.esc);
    const res = await db.prepare(`UPDATE casino SET credits = MIN(?1, credits + ?2), tbl = NULL, esc = 0, last = 0, tat = 0, day = ?3, won = ?4
        WHERE lu = ?5 AND tbl = ?6 AND tat = ?7`).bind(MAX_CREDITS, back, day, won, lu, r.tbl, r.tat).run();
    return res.meta.changes ? back : 0;
}

type Out<T> = { e: string } | T;

/** my casino money; with `settle`, a table still holding my credits pays them back (I'm not at it: the page is new) */
export async function casinoState(db: D1Database, lu: string, doSettle: boolean): Promise<CasinoView> {
    let r = await rowOf(db, lu);
    if (doSettle && r.tbl) { await settle(db, lu, r, r.last); r = await rowOf(db, lu); }
    return casinoView(db, lu, r);
}

/** swap whole Wobux for credits ('in') or credits for whole Wobux ('out') */
export async function exchange(db: D1Database, lu: string, dir: unknown, nIn: unknown): Promise<Out<{ v: CasinoView }>> {
    const n = wholeInt(nIn, 1, MAX_EXCHANGE);
    if (n === null) return { e: `Swap a whole number of Wobux, 1 to ${MAX_EXCHANGE.toLocaleString('en-US')}` };
    if (dir !== 'in' && dir !== 'out') return { e: 'Bad request' };
    const c = n * CENTS_PER_WOBUX;
    await db.batch([
        db.prepare('INSERT OR IGNORE INTO wallet (lu, wobux) VALUES (?, 0)').bind(lu),
        db.prepare('INSERT OR IGNORE INTO casino (lu) VALUES (?)').bind(lu),
    ]);
    // Both updates of a swap check the same balance (the one the first update doesn't touch), in one transaction,
    // so they succeed together or not at all.
    const rs = dir === 'in'
        ? await db.batch([
            db.prepare('UPDATE casino SET credits = MIN(?3, credits + ?2) WHERE lu = ?1 AND (SELECT wobux FROM wallet WHERE lu = ?1) >= ?4').bind(lu, c, MAX_CREDITS, n),
            db.prepare('UPDATE wallet SET wobux = wobux - ?2 WHERE lu = ?1 AND wobux >= ?2').bind(lu, n),
        ])
        : await db.batch([
            db.prepare('UPDATE wallet SET wobux = MIN(1000000000, wobux + ?3) WHERE lu = ?1 AND (SELECT credits FROM casino WHERE lu = ?1) >= ?2').bind(lu, c, n),
            db.prepare('UPDATE casino SET credits = credits - ?2 WHERE lu = ?1 AND credits >= ?2').bind(lu, c),
        ]);
    if (!rs[0]!.meta.changes || !rs[1]!.meta.changes) {
        if (rs[0]!.meta.changes || rs[1]!.meta.changes) console.warn('casino exchange: half-done', lu, dir, n);
        return { e: dir === 'in' ? 'Not enough Wobux' : 'Not enough credits' };
    }
    return { v: await casinoView(db, lu) };
}

/** one spin of slot machine `m` */
export async function slotSpin(db: D1Database, lu: string, mIn: unknown, betIn: unknown): Promise<Out<{ stops: number[]; pay: number; v: CasinoView }>> {
    const bet = wholeInt(betIn, 1, SLOT_MAX), m = wholeInt(mIn, 0, 999);
    if (bet === null || m === null) return { e: 'Bad bet' };
    const s = spin(bet, cryptoRng);
    const res = await db.prepare('UPDATE casino SET credits = MIN(?4, credits - ?2 + ?3) WHERE lu = ?1 AND credits >= ?2 AND tbl IS NULL')
        .bind(lu, bet, s.pay, MAX_CREDITS).run();
    if (!res.meta.changes) return { e: 'Not enough credits' };
    return { stops: s.stops, pay: s.pay, v: await casinoView(db, lu) };
}

/** drop `n` Plinko balls of `bet` each */
export async function plinkoDrop(db: D1Database, lu: string, riskIn: unknown, betIn: unknown, nIn: unknown): Promise<Out<{ drops: { path: number[]; bin: number; pay: number }[]; v: CasinoView }>> {
    const bet = wholeInt(betIn, 1, PLINKO_MAX), n = wholeInt(nIn, 1, PLINKO_BATCH);
    const risk = RISKS.includes(riskIn as Risk) ? riskIn as Risk : null;
    if (bet === null || n === null || !risk) return { e: 'Bad bet' };
    const drops = Array.from({ length: n }, () => drop(bet, risk, cryptoRng)).map((d) => ({ path: d.path, bin: d.bin, pay: d.pay }));
    const pay = drops.reduce((a, d) => a + d.pay, 0);
    const res = await db.prepare('UPDATE casino SET credits = MIN(?4, credits - ?2 + ?3) WHERE lu = ?1 AND credits >= ?2 AND tbl IS NULL')
        .bind(lu, bet * n, pay, MAX_CREDITS).run();
    if (!res.meta.changes) return { e: 'Not enough credits' };
    return { drops, v: await casinoView(db, lu) };
}

// ---------- Wobble Mines (shared/casino/mines.ts) ----------
interface MRow { id: number; bet: number; n: number; layout: number; picks: number }
type MinesOut = Out<{ r: MinesRound | null; end?: MinesEnd; v: CasinoView }>;

const minesRow = (db: D1Database, lu: string): Promise<MRow | null> =>
    db.prepare('SELECT id, bet, n, layout, picks FROM mines WHERE lu = ?').bind(lu).first<MRow>();
const pub = (m: MRow): MinesRound => ({ bet: m.bet, mines: m.n, picks: m.picks });

/** my Mines round in play, if any */
export async function minesGet(db: D1Database, lu: string): Promise<MinesOut> {
    const m = await minesRow(db, lu);
    return { r: m && pub(m), v: await casinoView(db, lu) };
}

/** bet `bet` on a new board with `n` mines (not while another round is in play) */
export async function minesStart(db: D1Database, lu: string, betIn: unknown, nIn: unknown): Promise<MinesOut> {
    const bet = wholeInt(betIn, 1, MINES_MAX);
    if (bet === null || !validMines(nIn)) return { e: 'Bad bet' };
    await rowOf(db, lu);
    const id = crypto.getRandomValues(new Uint32Array(1))[0]! + 1, lay = mineLayout(nIn, cryptoRng);
    // The round goes in only if I can pay for it and have none in play; the bet comes off only for that round. Both
    // in one transaction, so they happen together or not at all.
    const rs = await db.batch([
        db.prepare(`INSERT OR IGNORE INTO mines (lu, id, bet, n, layout, picks, at)
            SELECT ?1, ?2, ?3, ?4, ?5, 0, ?6 WHERE (SELECT credits FROM casino WHERE lu = ?1 AND tbl IS NULL) >= ?3`).bind(lu, id, bet, nIn, lay, Date.now()),
        db.prepare('UPDATE casino SET credits = credits - ?2 WHERE lu = ?1 AND credits >= ?2 AND (SELECT id FROM mines WHERE lu = ?1) = ?3').bind(lu, bet, id),
    ]);
    if (!rs[0]!.meta.changes || !rs[1]!.meta.changes) {
        if (rs[0]!.meta.changes) await db.prepare('DELETE FROM mines WHERE lu = ? AND id = ?').bind(lu, id).run();
        return { e: (await minesRow(db, lu)) ? 'Finish the round you\'re playing first' : 'Not enough credits' };
    }
    return { r: { bet, mines: nIn, picks: 0 }, v: await casinoView(db, lu) };
}

/** end round `m` (picks as they stand), paying `pay`. false: another request ended or changed it first */
async function minesEndRound(db: D1Database, lu: string, m: MRow, pay: number): Promise<boolean> {
    const rs = await db.batch([
        db.prepare('UPDATE casino SET credits = MIN(?4, credits + ?2) WHERE lu = ?1 AND EXISTS (SELECT 1 FROM mines WHERE lu = ?1 AND id = ?3 AND picks = ?5)')
            .bind(lu, pay, m.id, MAX_CREDITS, m.picks),
        db.prepare('DELETE FROM mines WHERE lu = ?1 AND id = ?2 AND picks = ?3').bind(lu, m.id, m.picks),
    ]);
    return rs[1]!.meta.changes > 0;
}

/** turn tile `i` over: a gem goes on (the last gem cashes out by itself), a mine ends the round */
export async function minesPick(db: D1Database, lu: string, iIn: unknown): Promise<MinesOut> {
    const i = wholeInt(iIn, 0, TILES - 1);
    if (i === null) return { e: 'Bad tile' };
    const m = await minesRow(db, lu);
    if (!m) return { e: 'Place a bet first' };
    if (has(m.picks, i)) return { r: pub(m), v: await casinoView(db, lu) };
    if (has(m.layout, i)) {
        if (!await minesEndRound(db, lu, m, 0)) return { e: 'Try again' };
        return { r: null, end: { layout: m.layout, hit: i, pay: 0, picks: m.picks }, v: await casinoView(db, lu) };
    }
    const picks = m.picks | (1 << i), k = count(picks);
    if (k >= TILES - m.n) {
        // every gem found: cash out
        const pay = minesPayOf(m.bet, m.n, k);
        if (!await minesEndRound(db, lu, m, pay)) return { e: 'Try again' };
        return { r: null, end: { layout: m.layout, hit: -1, pay, picks }, v: await casinoView(db, lu) };
    }
    const res = await db.prepare('UPDATE mines SET picks = ?3 WHERE lu = ?1 AND id = ?2 AND picks = ?4').bind(lu, m.id, picks, m.picks).run();
    if (!res.meta.changes) return { e: 'Try again' };
    return { r: { ...pub(m), picks }, v: await casinoView(db, lu) };
}

/** take what the gems found so far are worth, and end the round */
export async function minesCash(db: D1Database, lu: string): Promise<MinesOut> {
    const m = await minesRow(db, lu);
    if (!m) return { e: 'Place a bet first' };
    const k = count(m.picks);
    if (k === 0) return { e: 'Find a gem first' };
    const pay = minesPayOf(m.bet, m.n, k);
    if (!await minesEndRound(db, lu, m, pay)) return { e: 'Try again' };
    return { r: null, end: { layout: m.layout, hit: -1, pay, picks: m.picks }, v: await casinoView(db, lu) };
}

/** sit at table `g`: all my credits go on it (a table I left without standing up pays back first) */
export async function tableSit(db: D1Database, lu: string, g: unknown): Promise<Out<{ v: CasinoView }>> {
    if (!isTableGame(g)) return { e: 'Bad table' };
    let r = await rowOf(db, lu);
    if (r.tbl) { await settle(db, lu, r, r.last); r = await rowOf(db, lu); }
    await db.prepare('UPDATE casino SET esc = credits, last = credits, credits = 0, tbl = ?2, tat = ?3 WHERE lu = ?1 AND tbl IS NULL')
        .bind(lu, g, Date.now()).run();
    return { v: await casinoView(db, lu) };
}

/** stand up from table `g`: the World has already paid out what it dealt me (it's asked first, see accounts.ts); a
 *  table it no longer holds pays back the last stack it kept */
export async function tableStand(db: D1Database, lu: string, g: unknown): Promise<Out<{ back: number; v: CasinoView }>> {
    if (!isTableGame(g)) return { e: 'Bad request' };
    const r = await rowOf(db, lu);
    if (r.tbl !== (g as TableGame)) return { back: 0, v: await casinoView(db, lu, r) };
    const back = await settle(db, lu, r, r.last);
    return { back, v: await casinoView(db, lu) };
}

// ---------- for the World's tables (tables.ts) ----------
/** the sitting an account has at a table: what's on it (the newest kept stack) and which sitting it is */
export async function seatedAt(db: D1Database, lu: string): Promise<{ tbl: TableGame; tat: number; last: number } | null> {
    const r = await db.prepare('SELECT tbl, tat, last FROM casino WHERE lu = ?').bind(lu).first<{ tbl: string | null; tat: number; last: number }>();
    return r && isTableGame(r.tbl) ? { tbl: r.tbl, tat: r.tat, last: r.last } : null;
}
/** keep the stack the World dealt me, in case it loses the table before I stand up. false: that sitting is over (it was
 *  paid back already), so the World must stop dealing me in on it */
export async function keepStack(db: D1Database, lu: string, g: TableGame, tat: number, stack: number): Promise<boolean> {
    const r = await db.prepare('UPDATE casino SET last = ?2 WHERE lu = ?1 AND tbl = ?3 AND tat = ?4').bind(lu, Math.max(0, Math.floor(stack)), g, tat).run();
    return r.meta.changes > 0;
}
/** pay out the stack the World dealt me at that sitting (once: a sitting already paid pays nothing) */
export async function payOut(db: D1Database, lu: string, g: TableGame, tat: number, stack: number): Promise<number> {
    const r = await rowOf(db, lu);
    if (r.tbl !== g || r.tat !== tat) return 0;
    return settle(db, lu, r, stack);
}

// ---------- a per-account limit, so a script can't hammer the machines ----------
const plays = new Map<string, { t: number; n: number }>();
/** true when this account has made too many casino requests in the last 3 s (per isolate) */
export function casinoBusy(lu: string): boolean {
    const now = Date.now(); let r = plays.get(lu);
    if (!r || now - r.t > 3000) { r = { t: now, n: 0 }; plays.set(lu, r); }
    if (plays.size > 5000) for (const [k, v] of plays) if (now - v.t > 60_000) plays.delete(k);
    return ++r.n > 40;
}
