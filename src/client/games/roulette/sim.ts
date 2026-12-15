// The roulette table's truth, held by the sim: who sits where with how much, every bet on the layout, the round's
// phase and its deadline, the wheel and the spin. Pure (no DOM, no three.js, no network): the match feeds it hellos,
// actions and the time, and publishes `pub` whenever `dirty` is set. Everything is public, so a new sim rebuilds the
// whole table from the last public state (RouletteTable.from) and a spin under way ends on the same number.
//
// A round: BETTING (waits for the first chip, then BET_SECS; everyone seated pressing Spin ends it at once)
//   -> SPIN (the wheel and the ball; no more bets) -> RESULT (winners paid onto their stacks, RES_SECS) -> BETTING.
//
// The croupier's tutorial (casinokit/tutorial.ts, the steps in lesson.ts): a passed vote starts it in the betting.
// While it runs no chips go down and nobody can press Spin, the betting countdown stands still (what was left of it
// comes back after), and chips already on the layout stay there (taking your own back is still fine).

import type { PubBase } from '../casinokit/host';
import { isTutPub, noTut, RESUME_MS, tutOn, tutTick, tutVote, type TutEv, type TutPub, type TutVote } from '../casinokit/tutorial';
import { LESSON } from './lesson';
import { checkAdd, DEFAULT_MAX, isBetKey, isNumber, isTableMax, merged, settle, totalOf, type BetError, type Bets } from './rules';
import { IDLE_WHEEL, makeSpin, spinSecs, wheelAt, type Spin, type WheelState } from './spin';

export const N_SEATS = 6;
/** seconds of betting once the first chip is down */
export const BET_SECS = 20;
/** seconds the result stays up */
export const RES_SECS = 5;
/** a pause after the ball lies still before the result is called */
export const SPIN_PAD = 0.6;
/** how many past numbers are kept */
export const HIST_N = 12;

export type Phase = 'bet' | 'spin' | 'res';

export interface SeatPub {
    id: string;
    nm: string;
    /** the player's chips not on the layout (cents) */
    stack: number;
    /** a number new each time anyone sits down (for StackSync) */
    sit: number;
    /** pressed Spin this round */
    go: boolean;
}

export interface ResultPub {
    n: number;
    /** per seat: what their bets gave back (stakes of the winners included), and what they had on */
    ret: number[];
    bet: number[];
}

export interface RoulettePub extends PubBase {
    ph: Phase;
    /** the round (counts up) */
    rd: number;
    seats: (SeatPub | null)[];
    /** per seat: key -> cents on the layout */
    bets: Bets[];
    /** when this phase ends (shared clock, ms); 0 = betting waits for the first chip */
    dl: number;
    wh: WheelState;
    /** this round's spin (from SPIN on), or the last one (the ball still lies in its pocket) */
    sp: Spin | null;
    res: ResultPub | null;
    /** the last numbers, newest first */
    hist: number[];
    /** the table maximum for one player's bets per spin (cents) */
    max: number;
    sitN: number;
    /** the croupier's tutorial */
    tut: TutPub;
}

export type ActError = BetError | 'closed' | 'no-seat' | 'lesson';

const isObj = (d: unknown): d is Record<string, unknown> => !!d && typeof d === 'object' && !Array.isArray(d);
const isInt = (n: unknown): n is number => Number.isSafeInteger(n);
const isFin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

function isBets(b: unknown): b is Bets {
    return isObj(b) && Object.entries(b).every(([k, c]) => isBetKey(k) && isInt(c) && c > 0);
}
function isSeat(s: unknown): s is SeatPub | null {
    return s === null || (isObj(s) && typeof s.id === 'string' && typeof s.nm === 'string' && isInt(s.stack) && s.stack >= 0 && isInt(s.sit) && typeof s.go === 'boolean');
}
function isSpin(s: unknown): s is Spin {
    return isObj(s) && isFin(s.t) && isNumber(s.n) && isFin(s.v0) && isFin(s.vd) && isFin(s.td) && isFin(s.tb) && isFin(s.b0) && s.td > 0 && s.tb > 0 && s.v0 > 0;
}

/** check a public state from the network */
export function isRoulettePub(d: unknown): d is RoulettePub {
    if (!isObj(d)) return false;
    const w = d.wh;
    return isInt(d.v) && (d.ph === 'bet' || d.ph === 'spin' || d.ph === 'res') && isInt(d.rd) && isFin(d.dl) && isInt(d.max) && isInt(d.sitN)
        && Array.isArray(d.seats) && d.seats.length === N_SEATS && d.seats.every(isSeat)
        && Array.isArray(d.bets) && d.bets.length === N_SEATS && d.bets.every(isBets)
        && isObj(w) && isFin(w.a) && isFin(w.t) && isFin(w.e)
        && (d.sp === null || isSpin(d.sp))
        && (d.res === null || (isObj(d.res) && isNumber(d.res.n) && Array.isArray(d.res.ret) && Array.isArray(d.res.bet)))
        && Array.isArray(d.hist) && d.hist.every(isNumber)
        && (d.ph === 'bet' || d.sp !== null)
        && isTutPub(d.tut);
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export class RouletteTable {
    /** the truth; publish a copy (pub()) */
    s: RoulettePub;
    /** something changed since the last publish */
    dirty = true;
    /** an admin picked the next spin's number (null = the wheel decides): used up by that spin */
    rigN: number | null = null;

    constructor(max: number = DEFAULT_MAX, private rnd: () => number = Math.random) {
        this.s = {
            v: 0, ph: 'bet', rd: 1, seats: Array.from({ length: N_SEATS }, () => null), bets: Array.from({ length: N_SEATS }, () => ({})),
            dl: 0, wh: { ...IDLE_WHEEL }, sp: null, res: null, hist: [], max: isTableMax(max) ? max : DEFAULT_MAX, sitN: 0, tut: noTut(),
        };
    }

    /** a new sim: carry on from the last public state */
    static from(pub: RoulettePub, rnd: () => number = Math.random): RouletteTable {
        const t = new RouletteTable(pub.max, rnd);
        t.s = clone(pub);
        t.dirty = true;
        return t;
    }

    pub(): RoulettePub { this.dirty = false; return clone(this.s); }

    seatOf(id: string): number { return this.s.seats.findIndex((x) => x?.id === id); }

    /**
     * Someone said hello: seat them with `w` cents (the chair they want if it's free and nobody in town sits on it,
     * else the first such chair; else any empty one). Someone already seated keeps their seat and stack. -1 = full.
     */
    seat(id: string, nm: string, w: number, want: number, takenInTown: (i: number) => boolean = () => false): number {
        const had = this.seatOf(id);
        if (had >= 0) return had;
        const S = this.s.seats;
        const free = (i: number) => i >= 0 && i < N_SEATS && !S[i];
        let i = Number.isInteger(want) && free(want) && !takenInTown(want) ? want : -1;
        if (i < 0) i = S.findIndex((_, k) => free(k) && !takenInTown(k));
        if (i < 0) i = S.findIndex((_, k) => free(k));
        if (i < 0) return -1;
        this.s.sitN++;
        S[i] = { id, nm: String(nm || 'Player').slice(0, 24), stack: Math.max(0, Math.floor(isFin(w) ? w : 0)), sit: this.s.sitN, go: false };
        this.s.bets[i] = {};
        this.dirty = true;
        return i;
    }

    /** someone left: their chair is free, their bets on the layout are lost */
    leave(id: string): boolean {
        const i = this.seatOf(id);
        if (i < 0) return false;
        this.s.seats[i] = null;
        this.s.bets[i] = {};
        this.afterChange();
        this.dirty = true;
        return true;
    }

    /** place bets (one chip, or Rebet / Double: all or nothing) */
    place(id: string, add: Bets): ActError | null {
        const i = this.seatOf(id), S = this.s.seats[i];
        if (!S) return 'no-seat';
        if (this.s.ph !== 'bet') return 'closed';
        if (tutOn(this.s.tut)) return 'lesson';
        const err = checkAdd(this.s.bets[i]!, add, S.stack, this.s.max);
        if (err) return err;
        this.s.bets[i] = merged(this.s.bets[i]!, add);
        S.stack -= totalOf(add);
        this.dirty = true;
        return null;
    }

    /** take chips back off a spot (all of them when `c` is left out) */
    take(id: string, key: string, c?: number): ActError | null {
        const i = this.seatOf(id), S = this.s.seats[i];
        if (!S) return 'no-seat';
        if (this.s.ph !== 'bet') return 'closed';
        const B = this.s.bets[i]!, on = B[key] ?? 0;
        if (!on) return 'bad-bet';
        const back = c === undefined ? on : Math.min(on, Math.floor(c));
        if (!(back > 0)) return 'bad-amount';
        if (back === on) delete B[key]; else B[key] = on - back;
        S.stack += back;
        this.afterChange();
        this.dirty = true;
        return null;
    }

    /** take all of one player's chips back */
    clear(id: string): ActError | null {
        const i = this.seatOf(id), S = this.s.seats[i];
        if (!S) return 'no-seat';
        if (this.s.ph !== 'bet') return 'closed';
        S.stack += totalOf(this.s.bets[i]!);
        this.s.bets[i] = {};
        this.afterChange();
        this.dirty = true;
        return null;
    }

    /** a player is ready: when everyone seated is, the wheel spins */
    go(id: string, now: number): ActError | null {
        const i = this.seatOf(id), S = this.s.seats[i];
        if (!S) return 'no-seat';
        if (this.s.ph !== 'bet') return 'closed';
        if (tutOn(this.s.tut)) return 'lesson';
        if (!S.go) { S.go = true; this.dirty = true; }
        this.tick(now);
        return null;
    }

    /** chips on the whole layout */
    onTable(): number { return this.s.bets.reduce((a, b) => a + totalOf(b), 0); }

    /** betting: the countdown starts with the first chip and stops if the layout is empty again */
    private afterChange(): void {
        if (this.s.ph !== 'bet') return;
        if (this.onTable() === 0) { this.s.dl = 0; for (const S of this.s.seats) if (S) S.go = false; }
    }

    // ---------- the croupier's tutorial ----------
    /** the people sitting here */
    humans(): string[] { return this.s.seats.flatMap((x) => (x ? [x.id] : [])); }

    /** someone seated votes on the tutorial */
    tutVote(id: string, v: TutVote, now: number): ActError | null {
        if (this.seatOf(id) < 0) return 'no-seat';
        this.afterTut(tutVote(this.s.tut, LESSON, id, v, this.humans(), now), now);
        return null;
    }

    /** the lesson started: the betting countdown stops (kept to give back); it ended: it runs again */
    private afterTut(ev: TutEv, now: number): void {
        if (!ev) return;
        const s = this.s;
        this.dirty = true;
        if (ev === 'start') {
            s.tut.hold = s.dl ? Math.max(0, s.dl - now) : 0;
            s.dl = 0;
        } else if (ev === 'end') {
            const hold = s.tut.hold;
            s.tut.hold = 0;
            if (hold > 0) s.dl = now + Math.max(hold, RESUME_MS);
        }
    }

    /** the clock moved on: start the countdown, spin, call the number, open the next round. true = there's news to publish */
    tick(now: number): boolean {
        const s = this.s;
        // the tutorial starts only in the betting, and the table waits for it
        this.afterTut(tutTick(s.tut, LESSON, this.humans(), now, s.ph === 'bet'), now);
        if (tutOn(s.tut)) return this.dirty;
        if (s.ph === 'bet') {
            const chips = this.onTable();
            if (chips > 0 && s.dl === 0) { s.dl = now + BET_SECS * 1000; this.dirty = true; }
            const seated = s.seats.filter((x): x is SeatPub => !!x);
            const allGo = seated.length > 0 && seated.every((x) => x.go);
            if (chips > 0 && (allGo || (s.dl > 0 && now >= s.dl))) this.spin(now);
            else if (chips === 0 && s.dl !== 0) { s.dl = 0; this.dirty = true; }
        } else if (s.ph === 'spin') {
            if (now >= s.dl) this.result(now);
        } else if (now >= s.dl) {
            this.nextRound();
        }
        return this.dirty;
    }

    /** no more bets: push the wheel, pick the number, throw the ball */
    spin(now: number, n?: number): void {
        const s = this.s;
        if (n === undefined && this.rigN !== null) n = this.rigN;
        this.rigN = null;
        const win = n !== undefined && isNumber(n) ? n : Math.min(36, Math.floor(this.rnd() * 37));
        s.wh = { a: wheelAt(s.wh, now), t: now, e: 1.4 + this.rnd() * 1.2 };
        s.sp = makeSpin(win, s.wh, this.rnd);
        s.ph = 'spin';
        s.dl = now + (spinSecs(s.sp) + SPIN_PAD) * 1000;
        s.res = null;
        for (const S of s.seats) if (S) S.go = false;
        this.dirty = true;
    }

    /** the ball has stopped: pay the winners onto their stacks */
    private result(now: number): void {
        const s = this.s, n = s.sp!.n;
        const ret = s.bets.map((b, i) => (s.seats[i] ? settle(b, n) : 0));
        s.seats.forEach((S, i) => { if (S) S.stack += ret[i]!; });
        s.res = { n, ret, bet: s.bets.map(totalOf) };
        s.hist = [n, ...s.hist].slice(0, HIST_N);
        s.ph = 'res';
        s.dl = now + RES_SECS * 1000;
        this.dirty = true;
    }

    /** the layout is cleared for the next round */
    private nextRound(): void {
        const s = this.s;
        s.ph = 'bet';
        s.rd++;
        s.bets = s.bets.map(() => ({}));
        s.res = null;
        s.dl = 0;
        for (const S of s.seats) if (S) S.go = false;
        this.dirty = true;
    }
}
