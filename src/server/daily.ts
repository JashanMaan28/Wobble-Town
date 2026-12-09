// What the server counts each UTC day, for the admin panel's analytics: the most players online
// (per day and per hour), different players and accounts, connections, messages (Cloudflare bills
// 20 of them as one request), relayed match messages, matches started per game, visits (with new
// players, phones and countries), time played (and where: town, game lobbies, matches) and chat. It also keeps all-time totals, which outlive
// the days it keeps: they started from the days it already had (see AllTimeStats.exactFrom).
//
// It lives in the World's storage under 'daily'. The World saves it at most once a minute while
// messages flow, and right away on joins and match starts, so a few seconds of message counts can be
// lost when the object goes to sleep. The numbers are for getting a feel, not for billing.

import type { AllTimeStats, DayStats } from '../shared/protocol';

/** days kept */
export const KEEP_DAYS = 35;
/** players remembered per day for counting different players */
const MAX_SEEN = 5000;
/** countries kept per day (the rest are counted under '') */
const MAX_COUNTRIES = 80;

export const dayOf = (t: number): string => new Date(t).toISOString().slice(0, 10);
const emptyDay = (): DayStats => ({
    peak: 0, players: 0, accounts: 0, joins: 0, msgs: 0, relay: 0, matches: {}, hours: Array.from({ length: 24 }, () => 0),
    visits: 0, newPlayers: 0, mobile: 0, countries: {}, playSecs: 0, chat: 0, where: {},
});
const sumOf = (o: Record<string, number>): number => Object.values(o).reduce((a, b) => a + b, 0);

interface Saved { days?: Record<string, DayStats>; seen?: { day: string; p: string[]; a: string[] }; all?: AllTimeStats }

export class Daily {
    private days: Record<string, DayStats> = {};
    private seenDay = '';
    private seenP = new Set<string>();
    private seenA = new Set<string>();
    private all: AllTimeStats;

    constructor(saved: unknown, now = Date.now()) {
        const s = (saved && typeof saved === 'object' ? saved : {}) as Saved;
        for (const [k, v] of Object.entries(s.days ?? {})) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v && typeof v === 'object') this.days[k] = { ...emptyDay(), ...v };
        if (s.seen && typeof s.seen.day === 'string') {
            this.seenDay = s.seen.day;
            this.seenP = new Set(Array.isArray(s.seen.p) ? s.seen.p : []);
            this.seenA = new Set(Array.isArray(s.seen.a) ? s.seen.a : []);
        }
        this.all = s.all && typeof s.all === 'object' && typeof s.all.since === 'string' ? { ...s.all, where: s.all.where ?? {} } : this.startTotals(now);
    }

    /**
     * The all-time totals, the first time (when they were added): they start from the days already kept. Before
     * that day a visit was only counted once per player per day, so those visits are an estimate.
     */
    private startTotals(now: number): AllTimeStats {
        const today = dayOf(now), keys = Object.keys(this.days).filter(k => this.days[k]!.joins > 0).sort();
        const all: AllTimeStats = { since: keys[0] ?? today, exactFrom: today, visits: 0, matches: 0, chat: 0, playSecs: 0, where: {}, peak: 0, peakAt: 0 };
        for (const k of keys) {
            const d = this.days[k]!;
            all.visits += d.players; all.matches += sumOf(d.matches);
            if (d.peak > all.peak) { all.peak = d.peak; all.peakAt = Date.parse(k + 'T12:00:00Z'); }
        }
        return all;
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
        const all = this.all;
        if (online > all.peak) { all.peak = online; all.peakAt = now; }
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
    match(now: number, game: string): void { const d = this.today(now); d.matches[game] = (d.matches[game] ?? 0) + 1; this.all.matches++; }
    /** a visit began (see visits.ts). fresh: their first ever; mobile: from a phone or tablet; country: two letters or '' */
    visit(now: number, fresh: boolean, mobile: boolean, country: string): void {
        const d = this.today(now);
        d.visits++; this.all.visits++;
        if (fresh) d.newPlayers++;
        if (mobile) d.mobile++;
        const cc = country in d.countries || Object.keys(d.countries).length < MAX_COUNTRIES ? country : '';
        d.countries[cc] = (d.countries[cc] ?? 0) + 1;
    }
    /** someone left after `secs` connected */
    leave(now: number, secs: number): void { const s = Math.max(0, Math.round(secs)); this.today(now).playSecs += s; this.all.playSecs += s; }
    chat(now: number): void { this.today(now).chat++; this.all.chat++; }
    /** `secs` spent in a place (see DayStats.where) */
    where(now: number, place: string, secs: number): void {
        const s = Math.max(0, Math.round(secs)); if (!s) return;
        const d = this.today(now);
        d.where[place] = (d.where[place] ?? 0) + s;
        this.all.where[place] = (this.all.where[place] ?? 0) + s;
    }
    /** the all-time totals (a copy) */
    allTime(): AllTimeStats { return { ...this.all, where: { ...this.all.where } }; }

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
    save(): Saved { return { days: this.days, seen: { day: this.seenDay, p: [...this.seenP], a: [...this.seenA] }, all: this.all }; }
}
