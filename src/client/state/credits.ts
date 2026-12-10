// Casino credits (CR): what you play with at the Wobble Casino. You swap Wobux (the town's premium currency, whole
// numbers, on your account) for credits at the cashier and swap them back when you're done; one Wobux is one credit.
// Credits are counted in cents, so a bet can be CR 0.01. shared/casino/bank.ts has the rules.
//
// The server keeps the balance and rolls the slots and Plinko itself; this store shows what it last said. At a table
// all your credits sit on the table (the server holds them), and the table game changes this store's balance as your
// stack goes up and down (casinokit/stack.ts); every change is reported (cztick), and standing up hands the final
// stack back to the server (czstand), which pays it out as credits. You need an account: guests have no wallet.

import { createStore } from 'zustand/vanilla';
import type { Api, ApiName, ApiResult } from '../../shared/api';
import { MAX_CREDITS, type CasinoView, type TableGame } from '../../shared/casino/bank';
import type { Risk } from '../../shared/casino/plinko';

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
    /** the last change, for the HUD to flash: +/- cents and a counter that goes up each time */
    flash: { d: number; n: number };
}

export const creditStore = createStore<CreditState>(() => ({ cents: 0, ready: false, table: null, capLeft: 0, flash: { d: 0, n: 0 } }));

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
    creditStore.setState({ cents, ready: true, table: v.table, capLeft: v.capLeft, flash: flash && d ? { d, n: s.flash.n + 1 } : s.flash });
}

/** app.ts: talk to the server through the account, and read my credits again when someone logs in or out */
export function bindCredits(b: Backing): void {
    backing = b;
    void reloadCredits();
}

/** read my credits (a new page: a table still holding them pays back first) */
export async function reloadCredits(): Promise<void> {
    if (!backing?.signedIn()) { unshown = 0; creditStore.setState({ cents: 0, ready: false, table: null, capLeft: 0 }); return; }
    const r = await backing.call('cz', { settle: true });
    if (r.ok) take(r.v, false);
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
let tickT: ReturnType<typeof setTimeout> | null = null;

/** sit at a table: all my credits go on it. '' when seated, else what went wrong. */
export async function sitAt(g: TableGame): Promise<string> {
    const r = await ask('czsit', { g });
    if (!r.ok) return r.e;
    creditStore.setState({ cents: r.v.esc, ready: true, table: r.v.table, capLeft: r.v.capLeft });
    return r.v.table === g ? '' : 'Couldn\'t sit down';
}

/** my stack at the table changed (casinokit/stack.ts): show it, and tell the server soon */
export function addCredits(d: number): number {
    d = Math.round(d);
    if (!Number.isFinite(d) || d === 0) return 0;
    const made = addLocal(d);
    const g = creditStore.getState().table;
    if (made && g && !tickT) {
        tickT = setTimeout(() => {
            tickT = null;
            const s = creditStore.getState();
            if (s.table) void ask('cztick', { g: s.table, stack: s.cents });
        }, 1200);
    }
    return made;
}

/** stand up: my stack comes back as credits */
export async function standUp(): Promise<void> {
    const s = creditStore.getState();
    if (!s.table) return;
    if (tickT) { clearTimeout(tickT); tickT = null; }
    const r = await ask('czstand', { g: s.table, stack: s.cents });
    if (r.ok) take(r.v, false);
    else void reloadCredits();
}

// ---------- writing and reading amounts ----------

/** CR 1,234.56 (no sign for 0 or more; -CR 3.00 below) */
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
    return (neg ? '-' : o.sign && cents > 0 ? '+' : '') + 'CR ' + body;
}

/**
 * What someone typed, in cents: "12", "12.5", "0.01", "CR 1,000.25", ".5". More than two decimals are cut off (never
 * rounded up). null when it isn't an amount.
 */
export function parseC(text: string): number | null {
    const t = text.trim().replace(/^cr\s*/i, '').replace(/[\s,_]/g, '');
    if (!/^\d*(\.\d*)?$/.test(t) || t === '' || t === '.') return null;
    const [w = '', f = ''] = t.split('.');
    const cents = Number(w || '0') * 100 + Number((f + '00').slice(0, 2));
    return Number.isFinite(cents) && cents <= MAX_CENTS ? cents : null;
}
