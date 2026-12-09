// Wobux (W$): Wobble Town's money, spent and won at the casino. Kept in whole cents, so a bet of W$0.01 is exact and
// nothing drifts. Saved like any other progress (net.accounts.saveKey): on the account when logged in, in this
// browser for a guest (signing up takes it along). app.ts binds the store to the account; the casino, the HUD and
// the table games only use the functions here.
//
// Where it comes from: W$1,000 to start, a daily bonus at the casino cashier, a lifeline there when you're broke,
// and a reward for winning any minigame. It is not checked by the server: it's for fun between friends.

import { createStore } from 'zustand/vanilla';

/** the save key */
export const WOBUX_KEY = 'wobbleTown.wobux';
/** what a new player starts with (W$1,000.00) */
export const START_CENTS = 100_000;
/** the cashier's daily bonus (W$250.00) */
export const DAILY_CENTS = 25_000;
/** the lifeline when you have less than W$1 (W$50.00), at most every LIFELINE_MS */
export const LIFELINE_CENTS = 5_000;
export const LIFELINE_MS = 10 * 60_000;
/** what winning a minigame pays (W$50.00) */
export const WIN_CENTS = 5_000;
/** the most anyone can hold (W$1,000,000,000.00): keeps every sum a safe integer */
export const MAX_CENTS = 100_000_000_000;

export interface WobuxState {
    /** the balance, in cents */
    cents: number;
    /** the day (YYYY-MM-DD, local) the daily bonus was last taken */
    daily: string;
    /** when the lifeline was last taken (ms) */
    life: number;
    /** the last change, for the HUD to flash: +/- cents and a counter that goes up each time */
    flash: { d: number; n: number };
}

export const wobuxStore = createStore<WobuxState>(() => ({ cents: START_CENTS, daily: '', life: 0, flash: { d: 0, n: 0 } }));

interface Backing { load(key: string): string | null; save(key: string, value: string): void }
let backing: Backing | null = null;

const clampC = (c: number): number => Math.max(0, Math.min(MAX_CENTS, Math.round(c)));

/** read the saved wallet (a new player gets the starting amount) */
export function parseWallet(text: string | null): Pick<WobuxState, 'cents' | 'daily' | 'life'> {
    try {
        const v = text ? JSON.parse(text) as Record<string, unknown> : null;
        if (v && typeof v.c === 'number' && Number.isFinite(v.c)) {
            return { cents: clampC(v.c), daily: typeof v.d === 'string' ? v.d.slice(0, 10) : '', life: typeof v.l === 'number' ? v.l : 0 };
        }
    } catch { /* a broken save: start again */ }
    return { cents: START_CENTS, daily: '', life: 0 };
}

function persist(): void {
    const s = wobuxStore.getState();
    backing?.save(WOBUX_KEY, JSON.stringify({ c: s.cents, d: s.daily, l: s.life }));
}

/** app.ts: keep the wallet in the saved progress, and read it again when someone logs in or out */
export function bindWobux(b: Backing): void {
    backing = b;
    reloadWobux();
}

export function reloadWobux(): void {
    if (!backing) return;
    const text = backing.load(WOBUX_KEY);
    wobuxStore.setState({ ...parseWallet(text), flash: { d: 0, n: wobuxStore.getState().flash.n } });
    if (!text) persist();
}

export const balance = (): number => wobuxStore.getState().cents;

/** change the balance by `d` cents (never below 0); returns the change actually made */
export function addWobux(d: number): number {
    d = Math.round(d);
    if (!Number.isFinite(d) || d === 0) return 0;
    const s = wobuxStore.getState(), next = clampC(s.cents + d), made = next - s.cents;
    if (!made) return 0;
    wobuxStore.setState({ cents: next, flash: { d: made, n: s.flash.n + 1 } });
    persist();
    return made;
}

/** take `c` cents if they're there; false (and nothing taken) if not */
export function spendWobux(c: number): boolean {
    c = Math.round(c);
    if (!Number.isFinite(c) || c <= 0 || c > balance()) return false;
    addWobux(-c);
    return true;
}

const today = (now = new Date()): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

export const dailyReady = (): boolean => wobuxStore.getState().daily !== today();
export const lifelineReady = (now = Date.now()): boolean => balance() < 100 && now - wobuxStore.getState().life >= LIFELINE_MS;

/** the daily bonus; false if it's been taken today */
export function takeDaily(): boolean {
    if (!dailyReady()) return false;
    wobuxStore.setState({ daily: today() });
    addWobux(DAILY_CENTS);
    persist();
    return true;
}

/** the lifeline for the broke; false if not broke or taken too recently */
export function takeLifeline(now = Date.now()): boolean {
    if (!lifelineReady(now)) return false;
    wobuxStore.setState({ life: now });
    addWobux(LIFELINE_CENTS);
    persist();
    return true;
}

// ---------- writing and reading amounts ----------

/** W$1,234.56 (no sign for 0 or more; -W$3.00 below) */
export function fmtW(cents: number, o: { sign?: boolean; short?: boolean } = {}): string {
    const neg = cents < 0, a = Math.abs(Math.round(cents));
    let body: string;
    if (o.short && a >= 100_000_00) {
        const v = a / 100;
        body = v >= 1e9 ? (v / 1e9).toFixed(v >= 1e10 ? 0 : 1) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : (v / 1e3).toFixed(0) + 'K';
    } else {
        const whole = Math.floor(a / 100).toLocaleString('en-US'), cc = String(a % 100).padStart(2, '0');
        body = o.short && a % 100 === 0 ? whole : `${whole}.${cc}`;
    }
    return (neg ? '-' : o.sign && cents > 0 ? '+' : '') + 'W$' + body;
}

/**
 * What someone typed, in cents: "12", "12.5", "0.01", "W$1,000.25", ".5". More than two decimals are cut off (never
 * rounded up). null when it isn't an amount.
 */
export function parseW(text: string): number | null {
    const t = text.trim().replace(/^w\$/i, '').replace(/[\s,_]/g, '');
    if (!/^\d*(\.\d*)?$/.test(t) || t === '' || t === '.') return null;
    const [w = '', f = ''] = t.split('.');
    const cents = Number(w || '0') * 100 + Number((f + '00').slice(0, 2));
    return Number.isFinite(cents) && cents <= MAX_CENTS ? cents : null;
}
