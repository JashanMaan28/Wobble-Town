// Accounts over HTTP: POST /api/<name> with a JSON body (shared/api.ts has the shapes).
//
// The login token and the last account view live in storage, so the game starts logged in and
// offline-friendly. Saved progress uploads a few seconds after the last change (and right away when
// the page is hidden); stats wait a moment so several reports go out together.

import type { AccountView, Api, ApiName, ApiResult } from '../../shared/api';
import type { DailyView, Payout } from '../../shared/challenges';
import { SAVE_KEY_RE, STAT_CAP } from '../../shared/api';
import type { Accounts } from './types';
import { safeGet, safeSet, type StorageLike, type Timers } from './env';

export const ACCT_KEY = 'wobbleTown.acct.v2';
/** where the old game kept its login ({ tok, u, ... }) */
export const OLD_ACCT_KEY = 'wobbleTown.acct.v1';
/** a guest's saved progress (it goes to the account on signup) */
export const GUEST_SAVE_KEY = 'wobbleTown.guestSave.v2';
export const OFFLINE = "Can't reach the server right now";

export interface AccountsOptions {
    fetch: typeof fetch;
    storage: StorageLike;
    timers: Timers;
    /** where /api lives: '' = same origin */
    apiBase: string;
    /** ms after the last saveKey before the upload */
    saveDelay?: number;
    /** ms stats wait so several reports go together */
    statDelay?: number;
    /** the account changed (login, logout, refresh, new stats or save) */
    changed: (acct: AccountView | null) => void;
    /** the login changed: the WebSocket should reconnect so the server sees who I am now */
    identity: () => void;
    /** today's challenges moved (a stats report answered with them); `got`: what finishing some paid */
    daily?: (d: DailyView, got: Payout | null) => void;
    /** a stat report earned Wobble Pass XP: my XP now */
    px?: (xp: number) => void;
}

export interface AccountsControl extends Accounts {
    /** check the saved token with the server (once, at the first connect) */
    refresh(): Promise<void>;
    /** upload what's waiting now (page hidden or closing) */
    flush(keepalive?: boolean): Promise<void>;
    dispose(): void;
}

type Raw<T> = { r: ApiResult<T>; off: boolean };

export function createAccounts(o: AccountsOptions): AccountsControl {
    const SAVE_DELAY = o.saveDelay ?? 3000, STAT_DELAY = o.statDelay ?? 2000;
    let tok = '';
    let current: AccountView | null = null;
    try {
        const s = JSON.parse(safeGet(o.storage, ACCT_KEY) ?? 'null') as { tok?: unknown; acct?: AccountView } | null;
        if (s && typeof s.tok === 'string' && s.tok) { tok = s.tok; current = s.acct && typeof s.acct === 'object' ? s.acct : null; }
    } catch { /* fresh start */ }
    // a login from the old game on this address: its sessions were moved over, so the token still works
    // (the first connect checks it with the server and fills in the account)
    if (!tok) {
        try {
            const old = JSON.parse(safeGet(o.storage, OLD_ACCT_KEY) ?? 'null') as { tok?: unknown } | null;
            if (old && typeof old.tok === 'string' && /^[0-9a-f]{48}$/.test(old.tok)) {
                tok = old.tok;
                safeSet(o.storage, ACCT_KEY, JSON.stringify({ tok, acct: null }));
                safeSet(o.storage, OLD_ACCT_KEY, null);
            }
        } catch { /* nothing to take over */ }
    }
    let guestSave: Record<string, string> = {};
    try { guestSave = JSON.parse(safeGet(o.storage, GUEST_SAVE_KEY) ?? '{}') as Record<string, string> ?? {}; } catch { guestSave = {}; }

    let saveTimer: unknown = null, saveDirty = false, saving: Promise<void> | null = null;
    let statTimer: unknown = null, statSending = false;
    let stats: Record<string, number>[] = [];

    function store(): void {
        safeSet(o.storage, ACCT_KEY, tok ? JSON.stringify({ tok, acct: current }) : null);
    }

    function setAccount(a: AccountView | null): void {
        current = a;
        store();
        o.changed(current);
    }

    async function raw<K extends ApiName>(name: K, body: Api[K]['req'], keepalive = false): Promise<Raw<Api[K]['res']>> {
        const ctl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = o.timers.setTimeout(() => ctl?.abort(), 10000);
        try {
            const res = await o.fetch(`${o.apiBase}/api/${name}`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
                signal: ctl?.signal,
                keepalive,
            });
            const j = await res.json().catch(() => null) as ApiResult<Api[K]['res']> | null;
            if (!j || typeof j !== 'object' || typeof j.ok !== 'boolean') return { r: { ok: false, e: 'The server sent something odd' }, off: !res.ok };
            return { r: j, off: false };
        } catch {
            return { r: { ok: false, e: OFFLINE }, off: true };
        } finally {
            o.timers.clearTimeout(timer);
        }
    }

    /** a save or stat upload was refused: find out whether the login is still good */
    async function checkStillIn(): Promise<boolean> {
        if (!tok) return false;
        const { r, off } = await raw('me', { tok });
        if (r.ok) { setAccount({ ...r.acct, save: { ...r.acct.save, ...(current?.save ?? {}) } }); return true; }
        if (!off) { expired(); return false; }
        return true;
    }

    function expired(): void {
        tok = '';
        stats = [];
        saveDirty = false;
        setAccount(null);
        o.identity();
    }

    function loggedIn(t: string, a: AccountView): void {
        tok = t;
        setAccount(a);
        o.identity();
    }

    // ---------- saved progress ----------
    function scheduleSave(ms: number): void {
        if (saveTimer !== null) o.timers.clearTimeout(saveTimer);
        saveTimer = o.timers.setTimeout(() => { saveTimer = null; void pushSave(false); }, ms);
    }

    async function pushSave(keepalive: boolean): Promise<void> {
        if (saving) { await saving; if (!saveDirty) return; }
        if (!tok || !current || !saveDirty) return;
        saveDirty = false;
        const t = tok, save = { ...current.save };
        saving = (async () => {
            const { r, off } = await raw('save', { tok: t, save }, keepalive);
            if (tok !== t) return;
            if (r.ok) {
                if (current) { current = { ...current, rev: r.rev }; store(); }
                return;
            }
            saveDirty = true;
            if (off) { scheduleSave(15000); return; }
            if (await checkStillIn()) scheduleSave(30000);
        })();
        try { await saving; } finally { saving = null; }
    }

    // ---------- stats ----------
    function fits(a: Record<string, number>, b: Record<string, number>): boolean {
        for (const k in b) { const cap = STAT_CAP[k]; if (cap !== undefined && (a[k] ?? 0) + b[k]! > cap) return false; }
        return true;
    }

    function scheduleStats(ms: number): void {
        if (statTimer !== null) return;
        statTimer = o.timers.setTimeout(() => { statTimer = null; void pushStats(false); }, ms);
    }

    async function pushStats(keepalive: boolean): Promise<void> {
        if (statSending || !tok) return;
        statSending = true;
        try {
            while (stats.length && tok) {
                const t = tok, add = stats[0]!;
                const { r, off } = await raw('stat', { tok: t, add }, keepalive);
                if (tok !== t) return;
                if (r.ok) {
                    stats.shift();
                    if (current) setAccount({ ...current, stats: r.stats, ...(typeof r.wobux === 'number' ? { wobux: r.wobux } : {}) });
                    if (r.daily) o.daily?.(r.daily, r.got ?? null);
                    if (typeof r.px === 'number') o.px?.(r.px);
                    continue;
                }
                if (off) { scheduleStats(15000); return; }
                // refused (over a cap, unknown key...): drop that report, unless the login ran out
                stats.shift();
                if (!await checkStillIn()) return;
            }
        } finally { statSending = false; }
    }

    const acc: AccountsControl = {
        get current() { return current; },
        get token() { return tok; },
        async call(name, body) { return (await raw(name, body)).r; },
        async signup(u, p, em, agree = false) {
            const { r } = await raw('signup', { u, p, em, agree, save: { ...guestSave } });
            if (!r.ok) return r.e;
            loggedIn(r.tok, r.acct);
            return '';
        },
        async login(u, p) {
            const { r } = await raw('login', { u, p });
            if (!r.ok) return r.e;
            if (saveTimer !== null) { o.timers.clearTimeout(saveTimer); saveTimer = null; }
            saveDirty = false;
            stats = [];
            loggedIn(r.tok, r.acct);
            return '';
        },
        async logout() {
            if (!tok) return;
            await acc.flush();
            const t = tok;
            tok = '';
            stats = [];
            setAccount(null);
            o.identity();
            await raw('logout', { tok: t });
        },
        saveKey(key, value) {
            if (!SAVE_KEY_RE.test(key)) { console.warn('accounts: bad save key', key); return; }
            if (tok && current) {
                if (current.save?.[key] === value) return;
                current = { ...current, save: { ...current.save, [key]: value } };
                store();
                o.changed(current);
                saveDirty = true;
                scheduleSave(SAVE_DELAY);
            } else {
                guestSave = { ...guestSave, [key]: value };
                safeSet(o.storage, GUEST_SAVE_KEY, JSON.stringify(guestSave));
            }
        },
        load(key) {
            if (tok && current) return current.save?.[key] ?? null;
            return guestSave[key] ?? null;
        },
        addStats(add) {
            if (!tok) return;
            const clean: Record<string, number> = {};
            for (const k in add) { const v = add[k]!; if (Number.isFinite(v) && v > 0) clean[k] = Math.round(v); }
            if (!Object.keys(clean).length) return;
            const last = stats[stats.length - 1];
            // reports join while they stay within what one report may add
            if (last && !statSending && fits(last, clean)) for (const k in clean) last[k] = (last[k] ?? 0) + clean[k]!;
            else stats.push(clean);
            scheduleStats(STAT_DELAY);
        },
        async refresh() {
            if (!tok) return;
            const t = tok;
            const { r, off } = await raw('me', { tok: t });
            if (tok !== t) return;
            if (r.ok) {
                // keep changes made here that haven't uploaded yet
                const save = saveDirty && current ? { ...r.acct.save, ...current.save } : r.acct.save;
                setAccount({ ...r.acct, save });
            } else if (!off) expired();
        },
        async flush(keepalive = false) {
            if (saveTimer !== null) { o.timers.clearTimeout(saveTimer); saveTimer = null; }
            if (statTimer !== null) { o.timers.clearTimeout(statTimer); statTimer = null; }
            await Promise.all([pushSave(keepalive), pushStats(keepalive)]);
        },
        dispose() {
            if (saveTimer !== null) o.timers.clearTimeout(saveTimer);
            if (statTimer !== null) o.timers.clearTimeout(statTimer);
        },
    };
    return acc;
}
