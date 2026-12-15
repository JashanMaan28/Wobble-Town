// The table as the sim runs it: who sits where (people say hello, bots fill the empty chairs), the clock (25 s to
// act, bots thinking, the pause between streets and between hands) and the public state everyone draws from.
// Wraps the pure rules (rules.ts). Times are ms on the shared clock (link.now()), passed in, so it can be tested.
// No DOM, no three.js.
//
// The dealer's tutorial (casinokit/tutorial.ts, the steps in lesson.ts) runs here too: a passed vote starts it between
// hands, and while it runs no hand is dealt (the "next hand in" countdown stands still and comes back after).

import type { Card } from '../casinokit/cards';
import { copyTut, noTut, tutOn, tutTick, tutVote, isTutVote, type TutEv, type TutPub } from '../casinokit/tutorial';
import type { Rng } from '../../engine/math';
import { botLine, botMove } from './bots';
import { N_SEATS, TURN_SECS } from './consts';
import { LESSON } from './lesson';
import {
    act, award, callOff, leave, legal, live, newTable, nextStreet, pubSeat, ready, rebuy, rigWinner, seatFromPub, shownOf, sitDown, startHand,
    type Act, type Ev, type Phase, type Pot, type PubSeat, type Table, type Win,
} from './rules';

/** the public state: everyone draws the table from this */
export interface Pub {
    v: number;
    /** the blinds */
    bl: [number, number];
    hn: number;
    ph: Phase;
    st: number;
    seats: (PubSeat | null)[];
    board: Card[];
    pots: Pot[];
    btn: number;
    sbS: number;
    bbS: number;
    turn: number;
    cur: number;
    minR: number;
    /** the turn runs out at this time (0 = nobody's turn) */
    dl: number;
    /** the next street, the showdown or the next hand comes at this time (0 = waiting for players) */
    at: number;
    /** hands face up for everyone */
    shown: { s: number; c: Card[] }[];
    wins: Win[];
    /** the newest things that happened, each with a number that counts up */
    ev: PubEv[];
    /** the dealer's tutorial */
    tut: TutPub;
}
export type PubEv = Ev & { i: number; say?: string };

/** what someone sends when they sit down */
export interface Hello { w: number; want: number; nm: string; buy: number }

/** a private message: your two cards */
export interface Tell { id: string; hn: number; cards: Card[] }

export const TURN_MS = TURN_SECS * 1000;
export const TIMES = { deal: 900, runout: 1500, fold: 900, show: 2200, next: 5000, start: 2000, botMin: 1000, botMax: 3000 } as const;
/** a bot sits down with this many big blinds, and buys in again when it busts */
export const BOT_BBS = 100;
/** the buy-ins people can pick, in big blinds (0 = all their credits) */
export const BUYS = [20, 50, 100, 0] as const;

export interface SimOpts {
    sb: number;
    bb: number;
    /** the bots from the roster: they fill empty chairs, as many as this list */
    bots: { id: string; nm: string }[];
    rng: Rng;
    /** someone in town is sitting in chair i right now (don't seat anyone else there) */
    taken?: (i: number) => boolean;
    /** a chair to leave free for someone until their hello arrives (the sim's own: the chair they pressed E on) */
    keep?: { id: string; seat: number };
}

/** my stack when I sit down: my buy-in (in big blinds; 0 = everything), never more than my credits */
export const stackFor = (w: number, buyBB: number, bb: number): number => {
    const ww = Math.max(0, Math.floor(Number.isFinite(w) ? w : 0));
    return buyBB > 0 ? Math.min(buyBB * bb, ww) : ww;
};

export class PokerSim {
    readonly T: Table;
    private sitN = 0;
    private evN = 0;
    private evs: PubEv[] = [];
    private dl = 0;
    private at = 0;
    private botAt = 0;
    private key = '';
    /** the time of the last step (for changes that come between steps: a player's action) */
    private lastNow = 0;
    /** people who said hello while every chair was taken */
    private waiting = new Map<string, Hello>();
    /** cards to send their owners */
    readonly tells: Tell[] = [];
    /** something changed: publish */
    dirty = true;
    /** the dealer's tutorial */
    tut: TutPub = noTut();
    private keep: { id: string; seat: number } | null;
    /** an admin rigged the next hand for this player (id): used up by the first hand they're dealt into */
    rigWin: string | null = null;

    constructor(private o: SimOpts) {
        this.T = newTable(o.sb, o.bb, N_SEATS);
        this.keep = o.keep ?? null;
        this.fillBots();
    }

    /** a new sim takes over from the last public state: the hand is called off and everyone gets back what they put in */
    static fromPub(pub: Pub, o: SimOpts, gone: ReadonlySet<string>, now: number): PokerSim {
        const S = new PokerSim({ ...o, bots: [] });
        S.o.bots = o.bots;
        const T = S.T, wasLive = live(pub);
        T.hn = pub.hn; T.btn = pub.btn;
        pub.seats.forEach((q, i) => { if (q && !gone.has(q.id)) T.seats[i] = seatFromPub(q, wasLive); });
        S.sitN = Math.max(0, ...pub.seats.map((q) => q?.sit ?? 0)) + 1;
        // jump the event numbers, so everyone sees what this sim says even if they heard more from the old one
        S.evN = Math.max(0, ...pub.ev.map((e) => e.i)) + 100;
        if (wasLive) T.ev.push({ e: 'off' });
        S.lastNow = now;
        S.at = now + TIMES.start;
        S.tut = copyTut(pub.tut);
        S.drain();
        S.dirty = true;
        return S;
    }

    seatOf(id: string): number { return this.T.seats.findIndex((p) => p?.id === id); }

    private free(i: number): boolean { return i >= 0 && i < N_SEATS && !this.T.seats[i] && !this.o.taken?.(i) && i !== this.keep?.seat; }

    /** someone sat down (or asked again): seat them, or send their cards again */
    hello(id: string, h: Hello): number {
        const have = this.seatOf(id);
        if (have >= 0) { this.tellOne(have); return have; }
        if (this.keep?.id === id) this.keep = null;
        const T = this.T;
        let s = this.free(h.want) ? h.want : -1;
        for (let i = 0; s < 0 && i < N_SEATS; i++) if (this.free(i)) s = i;
        if (s < 0) {
            // a bot that isn't in the hand gives up its chair (the one asked for first)
            const order = [h.want, ...Array.from({ length: N_SEATS }, (_, i) => i)];
            s = order.find((i) => { const p = T.seats[i]; return !!p && p.bot && !(live(T) && p.dealt && !p.fold); }) ?? -1;
            if (s >= 0) leave(T, s);
        }
        if (s < 0) { this.waiting.set(id, h); this.drain(); return -1; }
        this.waiting.delete(id);
        const buy = h.buy > 0 ? h.buy * T.bb : 0;
        sitDown(T, s, { id, nm: clean(h.nm), bot: false, stack: stackFor(h.w, h.buy, T.bb), sit: ++this.sitN, buy });
        this.drain();
        return s;
    }

    /** someone left the match */
    gone(id: string): void {
        this.waiting.delete(id);
        const s = this.seatOf(id);
        if (s < 0) return;
        leave(this.T, s);
        this.drain();
    }

    /** an action from a player (or the sim's own) */
    act(id: string, a: Record<string, unknown>): void {
        const s = this.seatOf(id), T = this.T;
        if (s < 0) return;
        if (a.k === 'tut') {
            if (T.seats[s]!.bot || !isTutVote(a.v)) return;
            const ev = tutVote(this.tut, LESSON, id, a.v, this.humans(), this.lastNow);
            this.afterTut(ev, this.lastNow);
            return;
        }
        if (a.k === 'rebuy') {
            const p = T.seats[s]!;
            const stack = p.buy > 0 ? Math.min(p.buy, Math.max(0, Math.floor(Number(a.w) || 0))) : Math.max(0, Math.floor(Number(a.w) || 0));
            if (stack > 0 && rebuy(T, s, stack, ++this.sitN)) this.drain();
            return;
        }
        const k = a.k;
        let x: Act | null = null;
        if (k === 'fold' || k === 'check' || k === 'call' || k === 'allin') x = { k };
        else if (k === 'raise' && typeof a.to === 'number') x = { k: 'raise', to: a.to };
        if (x && act(T, s, x)) this.drain();
    }

    /** the people sitting here (bots don't vote) */
    humans(): string[] { return this.T.seats.flatMap((p) => (p && !p.bot ? [p.id] : [])); }

    /** the lesson started: the countdown to the next hand stops (kept to give back); it ended: it runs again */
    private afterTut(ev: TutEv, now: number): void {
        if (!ev) return;
        this.dirty = true;
        if (ev === 'start') {
            this.tut.hold = this.at ? Math.max(0, this.at - now) : 0;
            this.at = 0;
        } else if (ev === 'end') {
            const hold = this.tut.hold;
            this.tut.hold = 0;
            if (this.T.ph === 'done' || hold > 0) this.at = now + Math.max(hold, TIMES.start);
        }
    }

    /** run the clock */
    step(now: number): void {
        const T = this.T;
        this.lastNow = now;
        // the tutorial starts only between hands, and the next hand waits for it
        this.afterTut(tutTick(this.tut, LESSON, this.humans(), now, T.ph === 'wait' || T.ph === 'done'), now);
        if (tutOn(this.tut)) return;
        this.timers(now);
        switch (T.ph) {
            case 'wait':
            case 'done':
                if (T.ph === 'wait' && !this.at) { if (this.canDeal()) this.at = now + TIMES.start; break; }
                if (now < this.at) break;
                this.betweenHands();
                if (startHand(T, this.o.rng)) {
                    if (this.rigWin !== null) {
                        const s = T.seats.findIndex((p) => p?.id === this.rigWin);
                        if (rigWinner(T, s)) this.rigWin = null;
                    }
                    for (const [i, p] of T.seats.entries()) if (p?.dealt && !p.bot) this.tellOne(i);
                }
                else if (T.ph === 'done') { T.ph = 'wait'; T.wins = []; }
                this.at = 0;
                this.drain();
                break;
            case 'bet': {
                const p = T.seats[T.turn];
                if (!p) break;
                if (p.bot) {
                    if (now >= this.botAt) {
                        const L = legal(T, T.turn), pot = T.pots.reduce((t, x) => t + x.a, 0) + T.seats.reduce((t, q) => t + (q?.bet ?? 0), 0);
                        const a = botMove({ ...L, hole: p.hole, board: T.board, cur: T.cur, bet: p.bet, stack: p.stack, pot, bb: T.bb, opp: T.seats.filter((q) => q?.dealt && !q.fold).length - 1 }, this.o.rng);
                        if (!act(T, T.turn, a)) act(T, T.turn, L.canCheck ? { k: 'check' } : { k: 'fold' });
                        this.drain();
                    }
                } else if (now >= this.dl) {
                    // time's up: check if it's free, else fold
                    act(T, T.turn, legal(T, T.turn).canCheck ? { k: 'check' } : { k: 'fold' });
                    this.drain();
                }
                break;
            }
            case 'deal':
                if (now >= this.at) { nextStreet(T); this.drain(); }
                break;
            case 'show':
                if (now >= this.at) { award(T); this.drain(); }
                break;
        }
        this.timers(now);
    }

    /** set the clock when the phase or the turn changed */
    private timers(now: number): void {
        const T = this.T, key = `${T.hn}/${T.ph}/${T.st}/${T.turn}`;
        if (key === this.key) return;
        this.key = key;
        this.dirty = true;
        this.dl = 0;
        if (T.ph === 'bet') {
            this.dl = now + TURN_MS;
            this.botAt = now + TIMES.botMin + this.o.rng() * (TIMES.botMax - TIMES.botMin);
        } else if (T.ph === 'deal') this.at = now + (T.runout ? TIMES.runout : TIMES.deal);
        else if (T.ph === 'show') this.at = now + (T.seats.filter((p) => p?.dealt && !p.fold).length > 1 ? TIMES.show : TIMES.fold);
        else if (T.ph === 'done') this.at = now + TIMES.next;
    }

    private canDeal(): boolean { this.fillBots(); return ready(this.T).length >= 2; }

    /** between hands: bots that busted buy in again, people waiting get a chair, bots fill what's left */
    private betweenHands(): void {
        const T = this.T;
        for (const [i, p] of T.seats.entries()) if (p?.bot && p.stack <= 0) rebuy(T, i, BOT_BBS * T.bb, ++this.sitN);
        for (const [id, h] of [...this.waiting]) if (this.hello(id, h) < 0) break;
        this.fillBots();
    }

    /** bots take empty chairs, up to as many as the roster has */
    private fillBots(): void {
        const T = this.T;
        if (live(T)) return;
        for (const b of this.o.bots) {
            if (this.seatOf(b.id) >= 0) continue;
            if (this.waiting.size) break;
            let s = -1;
            for (let i = 0; s < 0 && i < N_SEATS; i++) if (this.free(i)) s = i;
            if (s < 0) break;
            sitDown(T, s, { id: b.id, nm: b.nm, bot: true, stack: BOT_BBS * T.bb, sit: ++this.sitN, buy: BOT_BBS * T.bb });
        }
        this.drain();
    }

    /** send seat s their cards */
    private tellOne(s: number): void {
        const p = this.T.seats[s];
        if (p && !p.bot && p.dealt && p.hole.length === 2 && live(this.T)) this.tells.push({ id: p.id, hn: this.T.hn, cards: p.hole.slice() });
    }

    /** move the rules' events into the public list */
    private drain(): void {
        const T = this.T;
        if (!T.ev.length) return;
        for (const e of T.ev) {
            const pe: PubEv = { ...e, i: ++this.evN };
            if (e.e === 'act' && T.seats[e.s]?.bot) pe.say = botLine(e.a, this.o.rng);
            this.evs.push(pe);
        }
        T.ev = [];
        if (this.evs.length > 14) this.evs = this.evs.slice(-14);
        this.dirty = true;
    }

    /** the public state now */
    pub(): Pub {
        const T = this.T;
        this.timers(this.lastNow);
        this.dirty = false;
        return {
            v: 0, bl: [T.sb, T.bb], hn: T.hn, ph: T.ph, st: T.st,
            seats: T.seats.map((p) => (p ? pubSeat(p) : null)), board: T.board.slice(), pots: T.pots.map((p) => ({ a: p.a, e: p.e.slice() })),
            btn: T.btn, sbS: T.sbS, bbS: T.bbS, turn: T.turn, cur: T.cur, minR: T.minR,
            dl: T.ph === 'bet' ? this.dl : 0, at: T.ph === 'wait' ? this.at : T.ph === 'bet' ? 0 : this.at,
            shown: shownOf(T), wins: T.wins.map((w) => ({ ...w })), ev: this.evs.slice(), tut: copyTut(this.tut),
        };
    }

    /** call the hand off now (tests; a new sim does it through fromPub) */
    callOff(): void { callOff(this.T); this.drain(); }
}

/** a name to show: short, one line */
function clean(nm: string): string {
    const t = String(nm ?? '').replace(/\s+/g, ' ').trim().slice(0, 20);
    return t || 'Player';
}
