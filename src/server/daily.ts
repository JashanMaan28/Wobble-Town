// What the server counts each UTC day, for the admin panel's analytics: the most players online
// (per day and per hour), different players and accounts, connections, messages (Cloudflare bills
// 20 of them as one request), relayed match messages and matches started per game.
//
// It lives in the World's storage under 'daily'. The World saves it at most once a minute while
// messages flow, and right away on joins and match starts, so a few seconds of message counts can be
// lost when the object goes to sleep. The numbers are for getting a feel, not for billing.

import type { DayStats } from '../shared/protocol';

/** days kept */
export const KEEP_DAYS = 35;
/** players remembered per day for counting different players */
const MAX_SEEN = 5000;

export const dayOf = (t: number): string => new Date(t).toISOString().slice(0, 10);
const emptyDay = (): DayStats => ({ peak: 0, players: 0, accounts: 0, joins: 0, msgs: 0, relay: 0, matches: {}, hours: Array.from({ length: 24 }, () => 0) });

interface Saved { days?: Record<string, DayStats>; seen?: { day: string; p: string[]; a: string[] } }

export class Daily {
    private days: Record<string, DayStats> = {};
    private seenDay = '';
    private seenP = new Set<string>();
    private seenA = new Set<string>();

    constructor(saved: unknown) {
        const s = (saved && typeof saved === 'object' ? saved : {}) as Saved;
        for (const [k, v] of Object.entries(s.days ?? {})) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v && typeof v === 'object') this.days[k] = { ...emptyDay(), ...v };
        if (s.seen && typeof s.seen.day === 'string') {
            this.seenDay = s.seen.day;
            this.seenP = new Set(Array.isArray(s.seen.p) ? s.seen.p : []);
            this.seenA = new Set(Array.isArray(s.seen.a) ? s.seen.a : []);
        }
    }

    private today(now: number): DayStats {
        const k = dayOf(now);
        let d = this.days[k];
        if (!d) {
            d = this.days[k] = emptyDay();
            const keys = Object.keys(this.days).sort();
            for (const old of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete this.days[old];
        }
        if (this.seenDay !== k) { this.seenDay = k; this.seenP.clear(); this.seenA.clear(); }
        return d;
    }
    /** how many are online now: keeps the day's and the hour's highest */
    private level(d: DayStats, now: number, online: number): void {
        if (online > d.peak) d.peak = online;
        const h = new Date(now).getUTCHours();
        if (online > (d.hours[h] ?? 0)) d.hours[h] = online;
    }

    /** someone got in. pid: their player key; acct: their username ('' for a guest) */
    join(now: number, pid: string | null, acct: string, online: number): void {
        const d = this.today(now);
        d.joins++;
        if (pid && !this.seenP.has(pid) && this.seenP.size < MAX_SEEN) { this.seenP.add(pid); d.players++; }
        if (acct && !this.seenA.has(acct.toLowerCase()) && this.seenA.size < MAX_SEEN) { this.seenA.add(acct.toLowerCase()); d.accounts++; }
        this.level(d, now, online);
    }
    /** a message from a player (any kind) */
    msg(now: number, online: number): void { const d = this.today(now); d.msgs++; this.level(d, now, online); }
    relay(now: number): void { this.today(now).relay++; }
    match(now: number, game: string): void { const d = this.today(now); d.matches[game] = (d.matches[game] ?? 0) + 1; }

    /** the last n days, oldest first, with empty days filled in */
    last(n: number, now: number): { day: string; s: DayStats }[] {
        this.today(now);
        const out: { day: string; s: DayStats }[] = [];
        for (let i = n - 1; i >= 0; i--) {
            const day = dayOf(now - i * 86_400_000);
            out.push({ day, s: this.days[day] ?? emptyDay() });
        }
        return out;
    }

    /** what goes into storage */
    save(): Saved { return { days: this.days, seen: { day: this.seenDay, p: [...this.seenP], a: [...this.seenA] } }; }
}
