// The casino's money on D1: credits (in cents), swapped for Wobux at the cashier, played at the machines and tables.
// shared/casino/bank.ts says how it works. Players reach this over HTTP (/api/cz*, from handleApi in accounts.ts).
//
// Everything that moves money is one guarded UPDATE (or a batch, which D1 runs as one transaction), so two requests
// at once can't spend the same credits twice. The slots and Plinko are rolled here, with crypto randomness.
// The table games are dealt by the server (tables.ts, in the World): sitting moves all my credits onto the table
// (czsit); the World seats me with exactly that, keeps the stack it deals me (`last`, written every few seconds) and
// pays it back when I leave, never more than I sat down with plus what's left of the day's table cap. A browser never
// reports a stack. If the World lost the table (a restart), the next `cz` with settle pays back the `last` it kept.

import { BOARD_WINS, CASHOUT_DAY, CENTS_PER_WOBUX, MAX_CREDITS, MAX_EXCHANGE, PLINKO_BATCH, TABLE_DAY_CAP, casinoDay, isTableGame, tablePayback, type BoardGame, type CasinoBoard, type CasinoView, type TableGame } from '../shared/casino/bank';
import { drop, isPlinkoBin, PLINKO_MAX, rigDrop, RISKS, type Risk } from '../shared/casino/plinko';
import { isSlotRig, rigSpin, SLOT_MAX, spin } from '../shared/casino/slots';
import { count, has, layout as mineLayout, MINES_MAX, payOf as minesPayOf, TILES, validMines, type MinesEnd, type MinesRound } from '../shared/casino/mines';
import { wobuxOf } from './community';
import { NAME_SHOWN } from './names';

export const CASINO_SCHEMA = [
    // an admin's rig on an account's next slot spins or Plinko balls (g 'slots' | 'plinko'): val is the outcome
    // (slots: a symbol for three of a kind, or 'lose'; Plinko: the bin), n how many spins or balls it has left
    `CREATE TABLE IF NOT EXISTS casino_rig (lu TEXT NOT NULL, g TEXT NOT NULL, val TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (lu, g)) WITHOUT ROWID`,
    // one row per account that has been to the casino. tbl: the table holding the credits (esc: what was sat down
    // with; last: the newest stack reported; tat: when I sat, so a settle can't happen twice). day/won: table
    // winnings paid out today (UTC), for the daily cap.
    `CREATE TABLE IF NOT EXISTS casino (
        lu TEXT PRIMARY KEY, credits INTEGER NOT NULL DEFAULT 0,
        tbl TEXT, esc INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0, tat INTEGER NOT NULL DEFAULT 0,
        day TEXT NOT NULL DEFAULT '', won INTEGER NOT NULL DEFAULT 0
    ) WITHOUT ROWID`,
    // the board above the cashier (UTC days): what players won and lost on every play, and the day's biggest wins
    // (only the top few are kept: a win goes in only if it makes the list, and the rest, and older days, are cleared)
    `CREATE TABLE IF NOT EXISTS casino_today (
        day TEXT PRIMARY KEY, won INTEGER NOT NULL DEFAULT 0, lost INTEGER NOT NULL DEFAULT 0, plays INTEGER NOT NULL DEFAULT 0
    ) WITHOUT ROWID`,
    `CREATE TABLE IF NOT EXISTS casino_wins (day TEXT NOT NULL, lu TEXT NOT NULL, game TEXT NOT NULL, amt INTEGER NOT NULL, at INTEGER NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS casino_wins_day ON casino_wins (day, amt)`,
    // a Wobble Mines round in play (one per account): the bet is already taken; the mines (a bitmask) stay here until
    // it ends. id: this round, so a pick or a cash-out can only ever count once.
    `CREATE TABLE IF NOT EXISTS mines (
        lu TEXT PRIMARY KEY, id INTEGER NOT NULL, bet INTEGER NOT NULL, n INTEGER NOT NULL,
        layout INTEGER NOT NULL, picks INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL
    ) WITHOUT ROWID`,
    // what each account cashed out today (UTC day, Wobux), for the daily cash-out limit
    `CREATE TABLE IF NOT EXISTS casino_cash (lu TEXT PRIMARY KEY, day TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID`,
    // Once, when chips took over from credits (credits were bought with Wobux, one for one): everyone's credits, the
    // stack on a table and a Mines bet in play go back to them as Wobux, and the casino starts again at 0 chips.
    // One batch with the marker last, so it happens exactly once.
    `CREATE TABLE IF NOT EXISTS once_done (k TEXT PRIMARY KEY) WITHOUT ROWID`,
    `INSERT OR IGNORE INTO wallet (lu, wobux) SELECT lu, 0 FROM casino WHERE NOT EXISTS (SELECT 1 FROM once_done WHERE k = 'chips')`,
    `UPDATE wallet SET wobux = MIN(1000000000, wobux
        + COALESCE((SELECT (credits + CASE WHEN tbl IS NOT NULL THEN last ELSE 0 END) / 100 FROM casino c WHERE c.lu = wallet.lu), 0)
        + COALESCE((SELECT bet / 100 FROM mines m WHERE m.lu = wallet.lu), 0))
        WHERE NOT EXISTS (SELECT 1 FROM once_done WHERE k = 'chips')`,
    `UPDATE casino SET credits = 0, tbl = NULL, esc = 0, last = 0, tat = 0 WHERE NOT EXISTS (SELECT 1 FROM once_done WHERE k = 'chips')`,
    `DELETE FROM mines WHERE NOT EXISTS (SELECT 1 FROM once_done WHERE k = 'chips')`,
    `INSERT OR IGNORE INTO once_done (k) VALUES ('chips')`,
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
        outLeft: await outLeftOf(db, lu),
    };
}

/** how many more Wobux this account can cash out today */
async function outLeftOf(db: D1Database, lu: string, now = Date.now()): Promise<number> {
    const r = await db.prepare('SELECT day, n FROM casino_cash WHERE lu = ?').bind(lu).first<{ day: string; n: number }>();
    return Math.max(0, CASHOUT_DAY - (r && r.day === casinoDay(now) ? r.n : 0));
}

/** pay chips (cents) into an account's casino balance: a job, the Wobble Pass. Never from anything bought. */
export async function addChips(db: D1Database, lu: string, cents: number): Promise<void> {
    const c = Math.max(0, Math.floor(cents));
    if (!c) return;
    await db.prepare(`INSERT INTO casino (lu, credits) VALUES (?1, MIN(?3, ?2)) ON CONFLICT (lu) DO UPDATE SET credits = MIN(?3, credits + ?2)`).bind(lu, c, MAX_CREDITS).run();
}

/** pay a table back: `stack` (capped) goes to my credits, and the table lets go. Returns what came back (0 if another request got there first). */
async function settle(db: D1Database, lu: string, r: CRow, stack: number): Promise<number> {
    if (!r.tbl) return 0;
    const now = Date.now(), day = casinoDay(now), left = capLeftOf(r, now);
    const back = tablePayback(stack, r.esc, left);
    const won = (r.day === day ? r.won : 0) + Math.max(0, back - r.esc);
    const res = await db.prepare(`UPDATE casino SET credits = MIN(?1, credits + ?2), tbl = NULL, esc = 0, last = 0, tat = 0, day = ?3, won = ?4
        WHERE lu = ?5 AND tbl = ?6 AND tat = ?7`).bind(MAX_CREDITS, back, day, won, lu, r.tbl, r.tat).run();
    if (!res.meta.changes) return 0;
    await onBoard(db, lu, r.tbl as TableGame, back - r.esc, now);
    return back;
}

type Out<T> = { e: string } | T;

// ---------- the board above the cashier ----------
/** the board as last read in this isolate (a play here clears it) */
let boardCache: { t: number; b: CasinoBoard } | null = null;
/** note one play for the board: `net` is what it paid less what it cost (cents). Never fails the play itself. */
async function onBoard(db: D1Database, lu: string, game: BoardGame, net: number, now = Date.now()): Promise<void> {
    const day = casinoDay(now);
    const q = [db.prepare(`INSERT INTO casino_today (day, won, lost, plays) VALUES (?1, ?2, ?3, 1)
        ON CONFLICT (day) DO UPDATE SET won = won + ?2, lost = lost + ?3, plays = plays + 1`).bind(day, Math.max(0, net), Math.max(0, -net))];
    if (net > 0) q.push(
        db.prepare(`INSERT INTO casino_wins (day, lu, game, amt, at) SELECT ?1, ?2, ?3, ?4, ?5
            WHERE (SELECT COUNT(*) FROM casino_wins WHERE day = ?1) < ?6 OR ?4 > (SELECT MIN(amt) FROM casino_wins WHERE day = ?1)`)
            .bind(day, lu, game, net, now, BOARD_WINS),
        db.prepare(`DELETE FROM casino_wins WHERE day <> ?1 OR rowid NOT IN (SELECT rowid FROM casino_wins WHERE day = ?1 ORDER BY amt DESC, at ASC LIMIT ?2)`)
            .bind(day, BOARD_WINS),
    );
    try { await db.batch(q); } catch (e) { console.warn('casino board', e); }
    boardCache = null;
}

/** the board: today's biggest wins and totals (kept for a few seconds per isolate: everyone in the casino reads it) */
export async function casinoBoard(db: D1Database, now = Date.now()): Promise<CasinoBoard> {
    const day = casinoDay(now);
    if (boardCache && boardCache.b.day === day && now - boardCache.t < 5000) return boardCache.b;
    const [w, t] = await db.batch([
        db.prepare(`SELECT CASE WHEN ${NAME_SHOWN} THEN a.u ELSE NULL END AS u, c.game AS g, c.amt AS amt, c.at AS at
            FROM casino_wins c JOIN accounts a ON a.lu = c.lu LEFT JOIN name_review n ON n.lu = c.lu
            WHERE c.day = ? ORDER BY c.amt DESC, c.at ASC LIMIT ?`).bind(day, BOARD_WINS),
        db.prepare('SELECT won, lost, plays FROM casino_today WHERE day = ?').bind(day),
    ]);
    const tot = (t!.results[0] as { won: number; lost: number; plays: number } | undefined) ?? { won: 0, lost: 0, plays: 0 };
    const b: CasinoBoard = { day, wins: w!.results as CasinoBoard['wins'], won: tot.won, lost: tot.lost, plays: tot.plays };
    boardCache = { t: now, b };
    return b;
}

/** my casino money; with `settle`, a table still holding my credits pays them back (I'm not at it: the page is new) */
export async function casinoState(db: D1Database, lu: string, doSettle: boolean): Promise<CasinoView> {
    let r = await rowOf(db, lu);
    if (doSettle && r.tbl) { await settle(db, lu, r, r.last); r = await rowOf(db, lu); }
    return casinoView(db, lu, r);
}

/** swap whole Wobux for credits ('in') or credits for whole Wobux ('out') */
/**
 * Cash chips out into Wobux (`dir` 'out'): `n` whole Wobux, 10 GC each, up to CASHOUT_DAY Wobux a day. Chips can't be
 * bought ('in' says so): they come from jobs, so cash and Wobux never turn into bets.
 */
export async function exchange(db: D1Database, lu: string, dir: unknown, nIn: unknown, now = Date.now()): Promise<Out<{ v: CasinoView }>> {
    if (dir === 'in') return { e: 'Chips can\'t be bought, with Wobux or anything else. Earn them working jobs around town' };
    if (dir !== 'out') return { e: 'Bad request' };
    const n = wholeInt(nIn, 1, MAX_EXCHANGE);
    if (n === null) return { e: `Cash out a whole number of Wobux, 1 to ${CASHOUT_DAY}` };
    const left = await outLeftOf(db, lu, now);
    if (n > left) return { e: left ? `You can cash out ${left} more Wobux today` : 'That\'s all the cashing out for today. Come back tomorrow!' };
    const c = n * CENTS_PER_WOBUX, day = casinoDay(now);
    await db.batch([
        db.prepare('INSERT OR IGNORE INTO wallet (lu, wobux) VALUES (?, 0)').bind(lu),
        db.prepare('INSERT OR IGNORE INTO casino (lu) VALUES (?)').bind(lu),
        db.prepare(`INSERT INTO casino_cash (lu, day, n) VALUES (?1, ?2, 0)
            ON CONFLICT (lu) DO UPDATE SET n = CASE WHEN day = ?2 THEN n ELSE 0 END, day = ?2`).bind(lu, day),
    ]);
    // The first update decides (enough chips, still under today's limit) and marks the day's row with this cash-out's
    // own id; the other two only happen where that id is, all in one transaction, so it's all or nothing.
    const id = crypto.getRandomValues(new Uint32Array(1))[0]! + 1;
    const mine = '(SELECT at FROM casino_cash WHERE lu = ?1) = ?4';
    const rs = await db.batch([
        db.prepare('UPDATE casino_cash SET n = n + ?3, at = ?5 WHERE lu = ?1 AND n + ?3 <= ?4 AND (SELECT credits FROM casino WHERE lu = ?1) >= ?2').bind(lu, c, n, CASHOUT_DAY, id),
        db.prepare(`UPDATE wallet SET wobux = MIN(1000000000, wobux + ?3) WHERE lu = ?1 AND ${mine} AND ?2 = ?2`).bind(lu, c, n, id),
        db.prepare(`UPDATE casino SET credits = credits - ?2 WHERE lu = ?1 AND credits >= ?2 AND ${mine} AND ?3 = ?3`).bind(lu, c, n, id),
    ]);
    if (!rs[0]!.meta.changes || !rs[1]!.meta.changes || !rs[2]!.meta.changes) {
        if (rs.some((r) => r.meta.changes)) console.warn('casino cash-out: half-done', lu, n);
        return { e: 'Not enough chips' };
    }
    return { v: await casinoView(db, lu) };
}

// ---------- an admin's rigs on the machines ----------
export type MachineGame = 'slots' | 'plinko';
export const isMachineGame = (g: unknown): g is MachineGame => g === 'slots' || g === 'plinko';
/** the most spins or balls one rig covers */
export const MAX_RIG_N = 1000;

/** an admin rigs an account's next `n` slot spins or Plinko balls to come out as `val` (n 0 takes the rig away) */
export async function setRig(db: D1Database, lu: string, g: MachineGame, val: string, n: number): Promise<void> {
    if (n <= 0) { await db.prepare('DELETE FROM casino_rig WHERE lu = ? AND g = ?').bind(lu, g).run(); return; }
    await db.prepare('INSERT INTO casino_rig (lu, g, val, n) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (lu, g) DO UPDATE SET val = ?3, n = ?4')
        .bind(lu, g, val, Math.min(MAX_RIG_N, n)).run();
}

/** an account's rig on a machine, if any is left: { val, n } */
export async function rigOf(db: D1Database, lu: string, g: MachineGame): Promise<{ val: string; n: number } | null> {
    const r = await db.prepare('SELECT val, n FROM casino_rig WHERE lu = ? AND g = ? AND n > 0').bind(lu, g).first<{ val: string; n: number }>();
    return r ?? null;
}

/** use up to `want` of an account's rig on a machine. Returns the outcome and how many it covers (null: no rig) */
async function takeRig(db: D1Database, lu: string, g: MachineGame, want: number): Promise<{ val: string; n: number } | null> {
    const r = await rigOf(db, lu, g);
    if (!r) return null;
    const n = Math.min(r.n, want);
    // guarded, so two requests at once can't both use the last one
    const res = await db.prepare('UPDATE casino_rig SET n = n - ?4 WHERE lu = ?1 AND g = ?2 AND val = ?3 AND n >= ?4').bind(lu, g, r.val, n).run();
    return res.meta.changes ? { val: r.val, n } : null;
}

/** the play didn't happen (not enough credits): the rig it took goes back */
function giveBackRig(db: D1Database, lu: string, g: MachineGame, val: string, n: number): Promise<unknown> {
    return db.prepare('UPDATE casino_rig SET n = n + ?4 WHERE lu = ?1 AND g = ?2 AND val = ?3').bind(lu, g, val, n).run().catch(() => undefined);
}

/** one spin of slot machine `m` */
export async function slotSpin(db: D1Database, lu: string, mIn: unknown, betIn: unknown): Promise<Out<{ stops: number[]; pay: number; v: CasinoView }>> {
    const bet = wholeInt(betIn, 1, SLOT_MAX), m = wholeInt(mIn, 0, 999);
    if (bet === null || m === null) return { e: 'Bad bet' };
    const rig = await takeRig(db, lu, 'slots', 1);
    const s = rig && isSlotRig(rig.val) ? rigSpin(bet, rig.val, cryptoRng) : spin(bet, cryptoRng);
    const res = await db.prepare('UPDATE casino SET credits = MIN(?4, credits - ?2 + ?3) WHERE lu = ?1 AND credits >= ?2 AND tbl IS NULL')
        .bind(lu, bet, s.pay, MAX_CREDITS).run();
    if (!res.meta.changes) { if (rig) await giveBackRig(db, lu, 'slots', rig.val, rig.n); return { e: 'Not enough credits' }; }
    // a rigged spin stays off the leaderboard
    if (!rig) await onBoard(db, lu, 'slots', s.pay - bet);
    return { stops: s.stops, pay: s.pay, v: await casinoView(db, lu) };
}

/** drop `n` Plinko balls of `bet` each */
export async function plinkoDrop(db: D1Database, lu: string, riskIn: unknown, betIn: unknown, nIn: unknown): Promise<Out<{ drops: { path: number[]; bin: number; pay: number }[]; v: CasinoView }>> {
    const bet = wholeInt(betIn, 1, PLINKO_MAX), n = wholeInt(nIn, 1, PLINKO_BATCH);
    const risk = RISKS.includes(riskIn as Risk) ? riskIn as Risk : null;
    if (bet === null || n === null || !risk) return { e: 'Bad bet' };
    // an admin's rig lands the first balls it covers in its bin
    const rig = await takeRig(db, lu, 'plinko', n);
    const bin = rig ? Number(rig.val) : NaN, rigged = rig && isPlinkoBin(bin) ? rig.n : 0;
    const drops = Array.from({ length: n }, (_, i) => (i < rigged ? rigDrop(bet, risk, bin, cryptoRng) : drop(bet, risk, cryptoRng))).map((d) => ({ path: d.path, bin: d.bin, pay: d.pay }));
    const pay = drops.reduce((a, d) => a + d.pay, 0);
    const res = await db.prepare('UPDATE casino SET credits = MIN(?4, credits - ?2 + ?3) WHERE lu = ?1 AND credits >= ?2 AND tbl IS NULL')
        .bind(lu, bet * n, pay, MAX_CREDITS).run();
    if (!res.meta.changes) { if (rig) await giveBackRig(db, lu, 'plinko', rig.val, rig.n); return { e: 'Not enough credits' }; }
    // rigged balls stay off the leaderboard
    if (!rig) await onBoard(db, lu, 'plinko', pay - bet * n);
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
    if (!rs[1]!.meta.changes) return false;
    await onBoard(db, lu, 'mines', pay - m.bet);
    return true;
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
