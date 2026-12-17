// Gold Chips (GC): the Wobble Casino's own money. You earn them working jobs around town (state/jobs.ts) and on the
// Wobble Pass's free track; they can't be bought, with cash or Wobux. Whole chips cash out into Wobux at the cashier
// (10 GC for 1 Wobux, a few a day). Chips are counted in cents, so a bet can be GC 0.01. shared/casino/bank.ts has the
// rules. (The code still calls them credits: the server's `credits` column.)
//
// The server keeps the balance and rolls the slots and Plinko itself; this store shows what it last said. At a table
// all your credits sit on the table (the server holds them). The server deals the table games too (server/tables.ts),
// so it knows every stack: it tells this store the credits it holds for me as they change (setTableCredits), and
// standing up (czstand) pays out what it holds. Nothing here reports a stack. You need an account: guests have no wallet.

import { createStore } from 'zustand/vanilla';
import type { Api, ApiName, ApiResult } from '../../shared/api';
import { MAX_CREDITS, type CasinoView, type TableGame } from '../../shared/casino/bank';
import type { Risk } from '../../shared/casino/plinko';
import { casinoStore } from './casino';
import type { MinesEnd, MinesRound } from '../../shared/casino/mines';

/** the most anyone can hold (cents) */
export const MAX_CENTS = MAX_CREDITS;

export interface CreditState {
    /** my credits in cents; at a table, my stack there */
    cents: number;
    /** the server has told us (false for guests, and before the first answer) */
    ready: boolean;
    /** the table my credits are on */
    table: TableGame | null;
    /** what the tables may still pay above what I sat down with, today (cents) */
    capLeft: number;
    /** how many more Wobux I can cash out today */
    outLeft: number;
    /** the last change, for the HUD to flash: +/- cents and a counter that goes up each time */
    flash: { d: number; n: number };
}

export const creditStore = createStore<CreditState>(() => ({ cents: 0, ready: false, table: null, capLeft: 0, outLeft: 0, flash: { d: 0, n: 0 } }));

interface Backing {
    call<K extends ApiName>(name: K, body: Omit<Api[K]['req'], 'tok'>): Promise<ApiResult<Api[K]['res']>>;
    signedIn(): boolean;
    /** the server changed my Wobux: read the account again */
    wobuxChanged(): void;
}
let backing: Backing | null = null;

export const balance = (): number => creditStore.getState().cents;

/**
 * Wins the server has already paid (a slot spin's, a Plinko ball's) that aren't on screen yet because their reels or
 * balls are still going. Every balance the server sends already includes them, so what we show is that balance less
 * these; each one is added when its animation lands (`addWin`). Without this, dropping more balls while earlier ones
 * were still falling showed their wins twice (once in the new balance, once more when they landed), and the next bet
 * snapped the balance back down.
 */
let unshown = 0;

/** take a view from the server (flashing the change, unless asked not to) */
function take(v: CasinoView, flash = true): void {
    const s = creditStore.getState(), cents = v.table ? s.cents : Math.max(0, v.credits - unshown), d = cents - s.cents;
    creditStore.setState({ cents, ready: true, table: v.table, capLeft: v.capLeft, outLeft: v.outLeft ?? 0, flash: flash && d ? { d, n: s.flash.n + 1 } : s.flash });
}

/** app.ts: talk to the server through the account, and read my credits again when someone logs in or out */
export function bindCredits(b: Backing): void {
    backing = b;
    void reloadCredits();
}

/**
 * I'm sitting down (or sat down) at a table from this page and haven't stood up. Then a table holding my credits is
 * this page's own, and reading my credits must never pay it back: this runs on every account change (a save, a stat),
 * and a payback between sitting down and the World seating me would hand the credits back while the World deals on.
 */
let seatedHere = false;

/** read my credits (a table this page isn't sitting at, still holding them, pays back first) */
export async function reloadCredits(tries = 5): Promise<void> {
    if (!backing?.signedIn()) { unshown = 0; creditStore.setState({ cents: 0, ready: false, table: null, capLeft: 0 }); return; }
    const r = await backing.call('cz', { settle: !seatedHere });
    if (!r.ok) return;
    take(r.v, false);
    // A table I'm not sitting at from this page, that the World still deals me in at: the page before this one (a
    // reload), whose connection hasn't closed yet. The World pays it out when it does, so look again shortly.
    if (r.v.table && !seatedHere && tries > 0) setTimeout(() => { if (!seatedHere) void reloadCredits(tries - 1); }, 2000);
}

async function ask<K extends ApiName>(name: K, body: Omit<Api[K]['req'], 'tok'>): Promise<ApiResult<Api[K]['res']>> {
    if (!backing?.signedIn()) return { ok: false, e: 'Make an account to play at the casino' };
    return backing.call(name, body);
}

/** swap Wobux for credits ('in') or back ('out'). '' when done, else what went wrong. */
export async function exchange(dir: 'in' | 'out', n: number): Promise<string> {
    const r = await ask('czx', { dir, n });
    if (!r.ok) return r.e;
    take(r.v);
    backing?.wobuxChanged();
    return '';
}

/** one spin: the stops and the win. The balance shows the bet taken now; the win is added when the reels stop (`addWin`). */
export async function slotSpin(m: number, bet: number): Promise<{ stops: number[]; pay: number } | string> {
    const r = await ask('czslot', { m, bet });
    if (!r.ok) return r.e;
    if (r.pay > 0) unshown += r.pay;
    take(r.v);
    return { stops: r.stops, pay: r.pay };
}

/** drop `n` balls; as with the slots, each ball's win shows when it lands (`addWin`) */
export async function plinkoDrop(risk: Risk, bet: number, n: number): Promise<{ path: number[]; bin: number; pay: number }[] | string> {
    const r = await ask('czplinko', { risk, bet, n });
    if (!r.ok) return r.e;
    for (const d of r.drops) if (d.pay > 0) unshown += d.pay;
    take(r.v);
    return r.drops;
}

/** Wobble Mines: read my round in play, start one, turn a tile over or cash out. The balance shows the bet taken at
 *  once and a cash-out's win at once (the tiles show it straight away, there's nothing to wait for). */
export async function minesAct(a: 'get' | 'start' | 'pick' | 'cash', o: { bet?: number; n?: number; i?: number } = {}): Promise<{ r: MinesRound | null; end?: MinesEnd } | string> {
    const r = await ask('czmines', { a, ...o });
    if (!r.ok) return r.e;
    take(r.v);
    return { r: r.r, end: r.end };
}

/** show a win the server already paid (a slot's or a Plinko ball's), once its animation lands */
export function addWin(c: number): void {
    if (c <= 0) return;
    unshown = Math.max(0, unshown - c);
    addLocal(c);
}

/** tests: what's paid but not on screen yet */
export const unshownWins = (): number => unshown;

function addLocal(d: number): number {
    const s = creditStore.getState(), next = Math.max(0, Math.min(MAX_CENTS, s.cents + d)), made = next - s.cents;
    if (made) creditStore.setState({ cents: next, flash: { d: made, n: s.flash.n + 1 } });
    return made;
}

// ---------- tables ----------

/** sit at a table: all my credits go on it. '' when seated, else what went wrong. */
export async function sitAt(g: TableGame): Promise<string> {
    seatedHere = true;   // from the moment I ask (see seatedHere)
    const r = await ask('czsit', { g });
    if (!r.ok) { seatedHere = false; return r.e; }
    seatedHere = r.v.table === g;
    creditStore.setState({ cents: r.v.esc, ready: true, table: r.v.table, capLeft: r.v.capLeft });
    return r.v.table === g ? '' : 'Couldn\'t sit down';
}

/** a table played alone changed my stack (casinokit/stack.ts): show it (only the server's tables move real credits) */
export function addCredits(d: number): number {
    d = Math.round(d);
    if (!Number.isFinite(d) || d === 0) return 0;
    return addLocal(d);
}

/** the server's table told me the credits it holds for me now */
export function setTableCredits(c: number): void {
    const s = creditStore.getState();
    if (!s.table || !Number.isFinite(c) || c < 0) return;
    const next = Math.min(MAX_CENTS, Math.round(c)), d = next - s.cents;
    if (d) creditStore.setState({ cents: next, flash: { d, n: s.flash.n + 1 } });
}

/** stand up: the server pays out the credits it holds for me at the table */
export async function standUp(): Promise<void> {
    const s = creditStore.getState();
    seatedHere = false;
    if (!s.table) return;
    const r = await ask('czstand', { g: s.table });
    if (r.ok) take(r.v, false);
    else void reloadCredits();
}

// ---------- the board above the cashier ----------

let boardAsked = 0;
/** read the board above the cashier again (anyone may, guests too); the town shows it from casinoStore.board */
export async function loadCasinoBoard(): Promise<void> {
    const now = Date.now();
    if (!backing || now - boardAsked < 3000) return;
    boardAsked = now;
    const r = await backing.call('casinoboard', {});
    if (r.ok) casinoStore.setState({ board: r.b });
}

// ---------- writing and reading amounts ----------

/** GC 1,234.56 (no sign for 0 or more; -GC 3.00 below) */
export function fmtC(cents: number, o: { sign?: boolean; short?: boolean } = {}): string {
    const neg = cents < 0, a = Math.abs(Math.round(cents));
    let body: string;
    if (o.short && a >= 100_000_00) {
        const v = a / 100;
        body = v >= 1e9 ? (v / 1e9).toFixed(v >= 1e10 ? 0 : 1) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : (v / 1e3).toFixed(0) + 'K';
    } else {
        const whole = Math.floor(a / 100).toLocaleString('en-US'), cc = String(a % 100).padStart(2, '0');
        body = o.short && a % 100 === 0 ? whole : `${whole}.${cc}`;
    }
    return (neg ? '-' : o.sign && cents > 0 ? '+' : '') + 'GC ' + body;
}

/**
 * What someone typed, in cents: "12", "12.5", "0.01", "GC 1,000.25", ".5". More than two decimals are cut off (never
 * rounded up). null when it isn't an amount.
 */
export function parseC(text: string): number | null {
    const t = text.trim().replace(/^(gc|cr)\s*/i, '').replace(/[\s,_]/g, '');
    if (!/^\d*(\.\d*)?$/.test(t) || t === '' || t === '.') return null;
    const [w = '', f = ''] = t.split('.');
    const cents = Number(w || '0') * 100 + Number((f + '00').slice(0, 2));
    return Number.isFinite(cents) && cents <= MAX_CENTS ? cents : null;
}
