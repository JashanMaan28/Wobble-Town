// Wobble Blackjack's dealer (casinokit/host.ts): the Table (rules.ts), its bots, and the seating, as the server
// (online) or this browser (alone) runs it.

import { isNum, MAX_STACK, type HostEnv, type Msg, type RigResult, type SeatMoney, type TableHost } from '../casinokit/host';
import { isTutVote } from '../casinokit/tutorial';
import { BOT_NAMES } from '../botNames';

import { BOT_STACK, MOVES, Table, basicMove, botBet, pickSeat, type BlackjackRig, type Move, type Pub } from './rules';

/** the table limits the host can pick (cents); anything else is 1,000,000 */
export const LIMITS = [10_000, 100_000, 1_000_000, 10_000_000];
export const limitOf = (v: unknown): number => LIMITS.includes(Number(v)) ? Number(v) : 1_000_000;
export const botsOf = (v: unknown): number => Math.max(0, Math.min(2, Math.round(Number(v ?? 1)) || 0));

export class BlackjackHost implements TableHost<Pub> {
    readonly T: Table;
    private readonly cfgBots: number;
    /** when each bot acts next, and on what */
    private botWait = new Map<number, { key: string; at: number }>();
    private dirty = true;

    constructor(cfg: { bots?: unknown; max?: unknown }, private env: HostEnv) {
        this.cfgBots = botsOf(cfg.bots);
        this.T = new Table({ max: limitOf(cfg.max), rng: env.rng });
    }

    hello(id: string, d: Msg, now: number): void {
        const T = this.T;
        if (T.seatOf(id) >= 0) return;
        const w = isNum(d.w) ? Math.max(0, Math.min(MAX_STACK, Math.round(d.w))) : 0;
        const want = isNum(d.want) ? Math.round(d.want) : -1;
        const nm = typeof d.nm === 'string' && d.nm.trim() ? d.nm.trim().slice(0, 24) : this.env.nameOf(id);
        const i = pickSeat(T.seats.map((s) => !!s), T.seats.map((s) => !!s?.bot), want, (k) => !!this.env.blocked?.(k));
        if (i < 0) return;   // the table is full: they watch until a seat is free (their hellos keep coming)
        if (T.seats[i]) T.leave(i, now);   // a bot makes way
        T.sitDown(i, id, nm, w);
        this.dirty = true;
    }

    act(id: string, a: Msg, now: number): void {
        const T = this.T, i = T.seatOf(id);
        if (i < 0) return;
        let ok = false;
        if (a.k === 'bet' && isNum(a.c)) ok = T.placeBet(i, Math.round(a.c), now);
        else if (a.k === 'tut' && isTutVote(a.v)) ok = T.tutVote(i, a.v, now);
        else if (typeof a.k === 'string' && (MOVES as readonly string[]).includes(a.k)) ok = T.move(i, a.k as Move, now);
        if (ok) this.dirty = true;
    }

    gone(id: string, now: number): void {
        const i = this.T.seatOf(id);
        if (i >= 0) { this.T.leave(i, now); this.dirty = true; }
    }

    step(now: number): void {
        const T = this.T;
        if (T.tick(now)) this.dirty = true;
        if (this.driveBots(now)) this.dirty = true;
        if (T.ph === 'bet' && this.fillBots()) this.dirty = true;
    }

    takePub(): Pub | null {
        if (!this.dirty) return null;
        this.dirty = false;
        return this.T.pub();
    }

    takeTells(): { id: string; d: Msg }[] { return []; }

    money(pub: Pub): SeatMoney[] {
        return pub.s.flatMap((s) => (s && !s.bot ? [{ id: s.id, sit: s.sit, stack: s.stack }] : []));
    }

    rig(r: Msg): RigResult {
        const T = this.T;
        if (r.clear) { T.rigNext = null; return { ok: true, note: 'Blackjack: the shoe decides again' }; }
        const next: BlackjackRig = { ...T.rigNext };
        const say: string[] = [];
        if (r.dealer !== undefined) {
            if (r.dealer !== 'bust' && r.dealer !== 'blackjack') return { ok: false, note: 'The dealer can bust or get blackjack' };
            next.dealer = r.dealer;
            say.push(r.dealer === 'bust' ? 'the dealer busts' : 'the dealer gets blackjack');
        }
        if (r.bj !== undefined) {
            const i = typeof r.bj === 'string' ? T.seatOf(r.bj) : -1;
            if (i < 0 || T.seats[i]!.bot) return { ok: false, note: 'They aren\'t sitting at the blackjack table' };
            next.bj = r.bj as string;
            say.push(`${T.seats[i]!.nm} gets blackjack`);
        }
        if (!say.length) return { ok: false, note: 'Nothing to rig' };
        T.rigNext = next;
        return { ok: true, note: `Blackjack, next deal: ${say.join(' and ')}` };
    }

    /** bots take empty chairs (from the far end) up to the host's number, between rounds */
    private fillBots(): boolean {
        const T = this.T;
        let n = T.seats.filter((s) => s?.bot).length, changed = false;
        if (n >= this.cfgBots || !T.seats.some((s) => s && !s.bot)) return false;   // bots only keep people company
        const used = new Set(T.seats.map((s) => s?.nm));
        const names = BOT_NAMES.map(([nm]) => nm).filter((nm) => !used.has(nm));
        for (let i = T.seats.length - 1; i >= 0 && n < this.cfgBots; i--) {
            if (T.seats[i] || this.env.blocked?.(i)) continue;
            const nm = names.splice(Math.floor(this.env.rng() * names.length), 1)[0] ?? `Bot ${i + 1}`;
            T.sitDown(i, `bot-${T.ns}`, nm, BOT_STACK, true);
            n++; changed = true;
        }
        return changed;
    }

    /** bots bet once someone has, and play basic strategy on their turn, after a moment's thought */
    private driveBots(now: number): boolean {
        const T = this.T;
        let ch = false;
        const humanBet = T.seats.some((s) => s && !s.bot && s.bet > 0), cur = T.current();
        for (let i = 0; i < T.seats.length; i++) {
            const S = T.seats[i];
            if (!S?.bot) { this.botWait.delete(i); continue; }
            const betting = T.ph === 'bet' && S.bet === 0 && humanBet;
            const key = betting ? `b${T.rd}` : cur && cur.i === i ? `t${T.rd}:${T.turn![1]}:${cur.h.c.length}` : '';
            if (!key) { this.botWait.delete(i); continue; }
            const w = this.botWait.get(i);
            if (!w || w.key !== key) { this.botWait.set(i, { key, at: now + (betting ? 600 + this.env.rng() * 1800 : 900 + this.env.rng() * 1100) }); continue; }
            if (now < w.at) continue;
            this.botWait.delete(i);
            if (betting) {
                const amt = botBet(this.env.rng, S.stack, T.max);
                if (amt > 0 && T.placeBet(i, amt, now)) ch = true;
            } else if (cur) {
                const m = basicMove(cur.h.c, T.dealer[0]!, T.can(i, 'double'), T.can(i, 'split'));
                if (T.move(i, m, now) || T.move(i, 'stand', now)) ch = true;
            }
        }
        return ch;
    }
}
