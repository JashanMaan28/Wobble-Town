// Wobble Blackjack's rules, pure (no three.js, no DOM), so they can be tested. Six decks in a shoe, reshuffled when
// three quarters of it has been dealt; the dealer stands on all 17s and peeks for blackjack under an ace or a ten;
// blackjack pays 3 to 2 (rounded down to the cent); double on any first two cards; split a pair once (split aces get
// one card each); double after a split is allowed; a push gives the bet back.
//
// The Table is the whole truth, held by the sim. Its public state (`Pub`) is everything but the shoe and the hole
// card; a new sim rebuilds a Table from the last Pub (Table.fromPub) with a fresh shoe and a new hole card.
//
// Money is whole cents. A bet comes off the seat's stack the moment it's placed (doubles and splits too); a win puts
// the bet and the winnings back on it when the round is settled.
//
// The dealer's tutorial (casinokit/tutorial.ts, the steps in lesson.ts) is part of the Table too: a passed vote starts
// it in the betting, before the cards are dealt. While it runs no bets are taken, the betting countdown stands still
// (what was left of it comes back after) and the cards aren't dealt; bets already placed stay where they are.

import type { Rng } from '../../engine/math';
import type { PubBase } from '../casinokit/host';
import { DECK, isCard, rankOf, shoe as freshShoe, type Card } from '../casinokit/cards';
import { copyTut, isTutPub, noTut, RESUME_MS, tutOn, tutTick, tutVote, type TutEv, type TutPub, type TutVote } from '../casinokit/tutorial';
import { LESSON } from './lesson';

export const SEATS = 5;
export const DECKS = 6;

/** an admin's rig for the next deal: how the dealer's hand goes, and a player (id) dealt a blackjack */
export interface BlackjackRig { dealer?: 'bust' | 'blackjack'; bj?: string }
/** the cards a rig deals (cards.ts numbering: suit * 13 + rank) */
export const RIG_CARDS = { aceS: 12, kingH: 24, aceC: 51, kingD: 37, sixH: 17, tenS: 8, kingC: 50 } as const;
/** reshuffle once this much of the shoe has been dealt */
export const PENETRATION = 0.75;
/** the smallest bet: CR 0.01 */
export const MIN_BET = 1;
/** a bot's pretend chips (CR 2,500), topped up when they run low */
export const BOT_STACK = 250_000;
/** how long things take, in ms */
export const TIMES = {
    /** betting, counted from the first bet */
    bet: 12_000,
    /** one player's decision */
    turn: 20_000,
    /** between the dealer's cards */
    dealer: 900,
    /** the results stay up */
    settle: 4_000,
} as const;
/** the cards fly out of the shoe one after another: how long a deal of n cards takes */
export const dealMs = (n: number): number => 600 + n * 130;

export type Phase = 'bet' | 'deal' | 'play' | 'dealer' | 'settle';
export type Result = 'bj' | 'win' | 'push' | 'lose' | 'bust';
export type Move = 'hit' | 'stand' | 'double' | 'split';
export const MOVES: readonly Move[] = ['hit', 'stand', 'double', 'split'];

export interface Hand {
    c: Card[];
    /** the bet on this hand (doubled when doubled) */
    b: number;
    dbl?: boolean;
    /** made by a split (21 in two cards is then just 21, not blackjack) */
    spl?: boolean;
    /** no more cards */
    done?: boolean;
    /** once settled: the result and what came back (bet included) */
    r?: Result;
    w?: number;
}

export interface Seat {
    id: string;
    nm: string;
    bot: boolean;
    /** chips in front of them, not counting what's on the felt */
    stack: number;
    /** a new number each time someone sits down (StackSync tells a fresh stack from a change) */
    sit: number;
    /** the bet placed for this round (0 = none yet) */
    bet: number;
    /** the bet before (for Repeat) */
    last: number;
    /** this round's hands (none = sitting this round out) */
    hands: Hand[];
}

export interface Pub extends PubBase {
    ph: Phase;
    /** the round number */
    rd: number;
    s: (Seat | null)[];
    /** the dealer's cards; the hole card is null until it's turned over */
    d: (Card | null)[];
    /** when the phase moves on, on the shared clock (0 = not counting) */
    dl: number;
    /** whose turn: [seat, hand] */
    t: [number, number] | null;
    /** the table limit */
    max: number;
    /** the next sit number */
    ns: number;
    /** the round the shoe was last shuffled for */
    shuf: number;
    /** the dealer's tutorial */
    tut: TutPub;
}

// ---------- cards and totals ----------

/** what a card counts: 2..10, an ace 1 (handTotal makes it 11 when that helps) */
export function cardValue(c: Card): number {
    const r = rankOf(c);
    return r === 12 ? 1 : r >= 8 ? 10 : r + 2;
}
export const isAce = (c: Card): boolean => rankOf(c) === 12;
export const isTen = (c: Card): boolean => cardValue(c) === 10;

/** a hand's best total, and whether an ace is counted as 11 in it (soft) */
export function handTotal(cards: readonly Card[]): { total: number; soft: boolean } {
    let t = 0, ace = false;
    for (const c of cards) { t += cardValue(c); if (isAce(c)) ace = true; }
    if (ace && t + 10 <= 21) return { total: t + 10, soft: true };
    return { total: t, soft: false };
}
export const totalOf = (cards: readonly Card[]): number => handTotal(cards).total;
export const isBust = (cards: readonly Card[]): boolean => totalOf(cards) > 21;
/** 21 in the first two cards */
export const isBlackjack = (cards: readonly Card[]): boolean => cards.length === 2 && totalOf(cards) === 21;
/** a blackjack that pays 3 to 2: two cards, 21, and not from a split */
export const isNatural = (h: Hand): boolean => !h.spl && isBlackjack(h.c);

/** how a total is written: "17", "7/17" when soft, "BJ" for blackjack */
export function totalText(cards: readonly (Card | null)[], natural = true): string {
    const known = cards.filter((c): c is Card => c !== null);
    if (!known.length) return '';
    if (natural && known.length === cards.length && isBlackjack(known)) return 'BJ';
    const { total, soft } = handTotal(known);
    return soft && total < 21 ? `${total - 10}/${total}` : String(total);
}

/** the dealer draws below 17 and stands on every 17, soft ones too */
export const dealerHits = (cards: readonly Card[]): boolean => totalOf(cards) < 17;

/** the dealer peeks under an ace or a ten */
export const dealerPeeks = (up: Card): boolean => isAce(up) || isTen(up);

/** the winnings on a blackjack: 3 to 2, cut down to the cent */
export const blackjackWin = (bet: number): number => Math.floor(bet * 3 / 2);

/** how a hand ends against the dealer's cards, and what comes back to the player (the bet included) */
export function settleHand(h: Hand, dealer: readonly Card[]): { r: Result; w: number } {
    const p = totalOf(h.c);
    if (p > 21) return { r: 'bust', w: 0 };
    const dbj = isBlackjack(dealer);
    if (isNatural(h)) return dbj ? { r: 'push', w: h.b } : { r: 'bj', w: h.b + blackjackWin(h.b) };
    if (dbj) return { r: 'lose', w: 0 };
    const d = totalOf(dealer);
    if (d > 21 || p > d) return { r: 'win', w: h.b * 2 };
    if (p === d) return { r: 'push', w: h.b };
    return { r: 'lose', w: 0 };
}

// ---------- what a player may do ----------

export function canDouble(s: Seat, h: Hand): boolean {
    return !h.done && h.c.length === 2 && s.stack >= h.b;
}

/** a pair (or any two ten-value cards), only once a round, with chips for the second bet */
export function canSplit(s: Seat, h: Hand): boolean {
    return !h.done && s.hands.length === 1 && h.c.length === 2 && cardValue(h.c[0]!) === cardValue(h.c[1]!) && s.stack >= h.b;
}

// ---------- bots ----------

/**
 * Basic strategy for a six-deck shoe where the dealer stands on soft 17 and doubling after a split is allowed.
 * `up` is the dealer's face-up card.
 */
export function basicMove(cards: readonly Card[], up: Card, dbl: boolean, split: boolean): Move {
    const u = isAce(up) ? 11 : cardValue(up), { total, soft } = handTotal(cards);
    const vs = (a: number, b: number): boolean => u >= a && u <= b;
    if (split && cards.length === 2) {
        const v = cardValue(cards[0]!);
        const yes = v === 1 || v === 8 ? true
            : v === 9 ? vs(2, 6) || vs(8, 9)
                : v === 7 || v === 2 || v === 3 ? vs(2, 7)
                    : v === 6 ? vs(2, 6)
                        : v === 4 ? vs(5, 6)
                            : false;   // tens stand, fives play as a hard 10
        if (yes) return 'split';
    }
    const two = cards.length === 2;
    if (soft) {
        if (total >= 19) return 'stand';
        if (total === 18) return vs(3, 6) ? (dbl && two ? 'double' : 'stand') : vs(9, 11) ? 'hit' : 'stand';
        const from = total === 17 ? 3 : total >= 15 ? 4 : 5;
        return vs(from, 6) && dbl && two ? 'double' : 'hit';
    }
    if (total >= 17) return 'stand';
    if (total >= 13) return vs(2, 6) ? 'stand' : 'hit';
    if (total === 12) return vs(4, 6) ? 'stand' : 'hit';
    if (total === 11) return dbl && two ? 'double' : 'hit';
    if (total === 10) return vs(2, 9) && dbl && two ? 'double' : 'hit';
    if (total === 9) return vs(3, 6) && dbl && two ? 'double' : 'hit';
    return 'hit';
}

/** a bot's bet: one of a few round amounts it can afford, under the table limit */
export function botBet(rng: Rng, stack: number, max: number): number {
    const ok = [100, 500, 1000, 2500, 5000, 10000].filter((c) => c <= stack && c <= max);
    if (!ok.length) return Math.min(stack, max) >= MIN_BET ? Math.min(stack, max) : 0;
    return ok[Math.floor(rng() * ok.length)]!;
}

/**
 * Where someone who just arrived sits: the seat they asked for if it's free (and nobody in town is sitting there),
 * else the first such seat, else any free seat, else a bot's seat (the bot makes way). -1 = the table is full.
 */
export function pickSeat(taken: readonly boolean[], bot: readonly boolean[], want: number, blocked: (i: number) => boolean = () => false): number {
    const n = taken.length, ok = (i: number) => i >= 0 && i < n && !taken[i];
    if (ok(want) && !blocked(want)) return want;
    for (let i = 0; i < n; i++) if (ok(i) && !blocked(i)) return i;
    if (ok(want)) return want;
    for (let i = 0; i < n; i++) if (ok(i)) return i;
    if (want >= 0 && want < n && bot[want]) return want;
    for (let i = n - 1; i >= 0; i--) if (bot[i]) return i;
    return -1;
}

// ---------- the table ----------

export interface TableOptions {
    /** the table limit, in cents */
    max: number;
    rng: Rng;
}

export class Table {
    ph: Phase = 'bet';
    rd = 1;
    seats: (Seat | null)[] = new Array<Seat | null>(SEATS).fill(null);
    dealer: Card[] = [];
    /** the hole card has been turned over */
    shown = false;
    dl = 0;
    turn: [number, number] | null = null;
    max: number;
    ns = 1;
    shuf = 1;
    tut: TutPub = noTut();
    /** the cards still in the shoe (dealt from the end) */
    shoe: Card[];
    private rng: Rng;
    /** an admin's rig for the next deal (the server's admin power, blackjack/host.ts rig()): used up by that deal */
    rigNext: BlackjackRig | null = null;
    /** this round's dealer was rigged to bust: every card the dealer draws is a ten */
    private bustRound = false;

    constructor(o: TableOptions) {
        this.max = Math.max(MIN_BET, Math.round(o.max));
        this.rng = o.rng;
        this.shoe = freshShoe(DECKS, this.rng);
    }

    // ---------- the shoe ----------
    draw(): Card {
        if (!this.shoe.length) this.shoe = freshShoe(DECKS, this.rng);
        return this.shoe.pop()!;
    }
    /** how much of the shoe has been dealt (0..1) */
    get used(): number { return 1 - this.shoe.length / (DECKS * DECK); }
    /** tests: these cards come out next, in this order */
    rig(cards: readonly Card[]): void { this.shoe.push(...cards.slice().reverse()); }

    // ---------- seats ----------
    seatOf(id: string): number { return this.seats.findIndex((s) => s?.id === id); }

    /** sit someone down in a free seat; their sit number (-1 = taken) */
    sitDown(i: number, id: string, nm: string, stack: number, bot = false): number {
        if (i < 0 || i >= SEATS || this.seats[i]) return -1;
        const sit = this.ns++;
        this.seats[i] = { id, nm, bot, stack: Math.max(0, Math.round(stack)), sit, bet: 0, last: 0, hands: [] };
        return sit;
    }

    /** they got up (or left): whatever they had on the felt is lost */
    leave(i: number, now: number): void {
        if (!this.seats[i]) return;
        this.seats[i] = null;
        if (this.ph === 'bet') this.betsIn(now);
        else if (this.ph === 'play' && this.turn && this.turn[0] === i) this.advance(now, [i + 1, 0]);
    }

    // ---------- betting ----------
    /** may seat i bet now (and how much at most) */
    betRoom(i: number): number {
        const S = this.seats[i];
        if (this.ph !== 'bet' || !S || S.bet > 0 || tutOn(this.tut)) return 0;
        return Math.min(this.max, S.stack);
    }

    placeBet(i: number, amt: number, now: number): boolean {
        const S = this.seats[i];
        if (!S || !Number.isInteger(amt) || amt < MIN_BET || amt > this.betRoom(i)) return false;
        S.stack -= amt; S.bet = amt; S.last = amt;
        if (!this.dl) this.dl = now + TIMES.bet;
        this.betsIn(now);
        return true;
    }

    /** everyone seated (who has chips) has bet: deal now */
    private betsIn(now: number): void {
        if (this.ph !== 'bet' || tutOn(this.tut)) return;
        const seated = this.seats.filter((s): s is Seat => !!s);
        if (!seated.some((s) => s.bet > 0)) { this.dl = 0; return; }
        if (seated.every((s) => s.bet > 0 || s.stack < MIN_BET)) this.deal(now);
    }

    // ---------- the round ----------
    private deal(now: number): void {
        const playing = this.seats.filter((s): s is Seat => !!s && s.bet > 0);
        for (const S of playing) S.hands = [{ c: [], b: S.bet }];
        for (let k = 0; k < 2; k++) {
            for (const S of playing) S.hands[0]!.c.push(this.draw());
            this.dealer.push(this.draw());
        }
        this.applyRig(playing);
        this.shown = false;
        this.turn = null;
        this.ph = 'deal';
        this.dl = now + dealMs(playing.length * 2 + 2);
    }

    /** an admin's rig, on the cards just dealt. A blackjack for someone not playing this round waits for the next */
    private applyRig(playing: Seat[]): void {
        const R = this.rigNext;
        if (!R) return;
        this.rigNext = null;
        if (R.bj) {
            const S = playing.find((s) => s.id === R.bj);
            if (S) S.hands[0]!.c = [RIG_CARDS.aceS, RIG_CARDS.kingH];
            else this.rigNext = { bj: R.bj };
        }
        // the up card first: an ace makes the dealer peek and turn the blackjack over at once
        if (R.dealer === 'blackjack') this.dealer = [RIG_CARDS.aceC, RIG_CARDS.kingD];
        // 16 (a six showing), and every card drawn after it is a ten
        else if (R.dealer === 'bust') { this.dealer = [RIG_CARDS.sixH, RIG_CARDS.tenS]; this.bustRound = true; }
    }

    /** the cards are out: blackjacks stand, the dealer peeks, then the first player's turn */
    private afterDeal(now: number): void {
        for (const S of this.seats) for (const h of S?.hands ?? []) if (isBlackjack(h.c)) h.done = true;
        if (dealerPeeks(this.dealer[0]!) && isBlackjack(this.dealer)) { this.shown = true; this.settle(now); return; }
        this.ph = 'play';
        this.advance(now, [0, 0]);
    }

    /** the turn goes to the first hand at or after `from` that still plays; none = the dealer's turn */
    private advance(now: number, from: [number, number]): void {
        for (let s = from[0]; s < SEATS; s++) {
            const hands = this.seats[s]?.hands ?? [];
            for (let h = s === from[0] ? from[1] : 0; h < hands.length; h++) {
                if (!hands[h]!.done) { this.turn = [s, h]; this.dl = now + TIMES.turn; return; }
            }
        }
        this.turn = null;
        this.ph = 'dealer';
        this.shown = true;
        this.dl = now + TIMES.dealer;
    }

    /** is any hand still in it (not bust, not a blackjack already paid at 3 to 2)? the dealer only draws if so */
    private live(): boolean {
        for (const S of this.seats) for (const h of S?.hands ?? []) if (!isBust(h.c) && !isNatural(h)) return true;
        return false;
    }

    private settle(now: number): void {
        for (const S of this.seats) for (const h of S?.hands ?? []) {
            const o = settleHand(h, this.dealer);
            h.r = o.r; h.w = o.w; h.done = true;
            S!.stack += o.w;
        }
        this.ph = 'settle';
        this.turn = null;
        this.dl = now + TIMES.settle;
    }

    private newRound(): void {
        this.ph = 'bet';
        this.rd++;
        this.dealer = [];
        this.bustRound = false;
        this.shown = false;
        this.turn = null;
        this.dl = 0;
        for (const S of this.seats) {
            if (!S) continue;
            S.hands = []; S.bet = 0;
            if (S.bot && S.stack < 1000) S.stack = BOT_STACK;
        }
        if (this.used >= PENETRATION) { this.shoe = freshShoe(DECKS, this.rng); this.shuf = this.rd; }
    }

    /** the hand whose turn it is */
    current(): { S: Seat; h: Hand; i: number } | null {
        if (this.ph !== 'play' || !this.turn) return null;
        const S = this.seats[this.turn[0]], h = S?.hands[this.turn[1]];
        return S && h ? { S, h, i: this.turn[0] } : null;
    }

    /** may seat i make this move now? */
    can(i: number, m: Move): boolean {
        const c = this.current();
        if (!c || c.i !== i) return false;
        return m === 'double' ? canDouble(c.S, c.h) : m === 'split' ? canSplit(c.S, c.h) : !c.h.done;
    }

    /** seat i plays a move on its current hand; false if it isn't allowed */
    move(i: number, m: Move, now: number): boolean {
        if (!this.can(i, m)) return false;
        const { S, h } = this.current()!, at = this.turn!;
        if (m === 'hit') {
            h.c.push(this.draw());
            if (totalOf(h.c) >= 21) h.done = true;
        } else if (m === 'stand') {
            h.done = true;
        } else if (m === 'double') {
            S.stack -= h.b; h.b *= 2; h.dbl = true;
            h.c.push(this.draw());
            h.done = true;
        } else {
            S.stack -= h.b;
            const two: Hand = { c: [h.c.pop()!], b: h.b, spl: true };
            h.spl = true;
            S.hands.splice(at[1] + 1, 0, two);
            const aces = isAce(h.c[0]!);
            for (const x of [h, two]) {
                x.c.push(this.draw());
                if (aces || totalOf(x.c) >= 21) x.done = true;
            }
        }
        if (h.done) this.advance(now, at);
        else this.dl = now + TIMES.turn;
        return true;
    }

    // ---------- the dealer's tutorial ----------
    /** the people sitting here (bots don't vote) */
    humans(): string[] { return this.seats.flatMap((S) => (S && !S.bot ? [S.id] : [])); }

    /** seat i votes on the tutorial; false if nothing changed */
    tutVote(i: number, v: TutVote, now: number): boolean {
        const S = this.seats[i];
        if (!S || S.bot) return false;
        const ev = tutVote(this.tut, LESSON, S.id, v, this.humans(), now);
        this.afterTut(ev, now);
        return ev !== null;
    }

    /** the lesson started: the betting countdown stops (kept to give back); it ended: the betting goes on */
    private afterTut(ev: TutEv, now: number): void {
        if (ev === 'start') {
            this.tut.hold = this.dl ? Math.max(0, this.dl - now) : 0;
            this.dl = 0;
        } else if (ev === 'end') {
            const hold = this.tut.hold;
            this.tut.hold = 0;
            if (hold > 0) this.dl = now + Math.max(hold, RESUME_MS);
            // someone may have stood up meanwhile and left only people who'd bet: deal
            this.betsIn(now);
        }
    }

    /** time passes: returns true if anything changed */
    tick(now: number): boolean {
        // the tutorial starts only in the betting, and the table waits for it
        const ev = tutTick(this.tut, LESSON, this.humans(), now, this.ph === 'bet');
        this.afterTut(ev, now);
        if (tutOn(this.tut)) return ev !== null;
        if (!this.dl || now < this.dl) return ev !== null;
        switch (this.ph) {
            case 'bet':
                if (this.seats.some((s) => s && s.bet > 0)) this.deal(now); else this.dl = 0;
                break;
            case 'deal': this.afterDeal(now); break;
            case 'play': {
                // out of time: stand
                const c = this.current();
                if (c) { c.h.done = true; this.advance(now, this.turn!); } else this.advance(now, [0, 0]);
                break;
            }
            case 'dealer':
                if (this.live() && dealerHits(this.dealer)) { this.dealer.push(this.bustRound ? RIG_CARDS.kingC : this.draw()); this.dl = now + TIMES.dealer; }
                else this.settle(now);
                break;
            case 'settle': this.newRound(); break;
        }
        return true;
    }

    // ---------- the public state ----------
    pub(): Pub {
        return {
            v: 0, ph: this.ph, rd: this.rd, dl: this.dl, max: this.max, ns: this.ns, shuf: this.shuf, tut: copyTut(this.tut),
            t: this.turn ? [this.turn[0], this.turn[1]] : null,
            s: this.seats.map((S) => S && { ...S, hands: S.hands.map((h) => ({ ...h, c: h.c.slice() })) }),
            d: this.dealer.map((c, k) => (k === 1 && !this.shown ? null : c)),
        };
    }

    /**
     * A new sim takes over from the last public state: everything on the table stays as it was; the shoe is a fresh
     * one (less the cards in sight) and the hole card is dealt again from it. After the peek it mustn't make a
     * blackjack (the peek said there wasn't one).
     */
    static fromPub(p: Pub, rng: Rng): Table {
        const T = new Table({ max: p.max, rng });
        T.ph = p.ph; T.rd = p.rd; T.dl = p.dl; T.ns = p.ns; T.shuf = p.shuf; T.tut = copyTut(p.tut);
        T.turn = p.t ? [p.t[0], p.t[1]] : null;
        T.seats = p.s.map((S) => S && { ...S, hands: S.hands.map((h) => ({ ...h, c: h.c.slice() })) });
        // take the cards in sight out of the new shoe
        const seen: Card[] = [];
        for (const S of T.seats) for (const h of S?.hands ?? []) seen.push(...h.c);
        for (const c of p.d) if (c !== null) seen.push(c);
        for (const c of seen) { const k = T.shoe.indexOf(c); if (k >= 0) T.shoe.splice(k, 1); }
        T.dealer = p.d.filter((c): c is Card => c !== null);
        T.shown = !(p.d.length >= 2 && p.d[1] === null);
        if (!T.shown && T.dealer.length === 1) {
            const up = T.dealer[0]!, peeked = p.ph !== 'deal';
            let hole = T.draw();
            for (let k = 0; peeked && k < 20 && isBlackjack([up, hole]); k++) { T.shoe.unshift(hole); hole = T.draw(); }
            T.dealer.push(hole);
        }
        return T;
    }
}

// ---------- checking what comes over the network ----------

const isObj = (d: unknown): d is Record<string, unknown> => !!d && typeof d === 'object' && !Array.isArray(d);
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const PHASES: readonly string[] = ['bet', 'deal', 'play', 'dealer', 'settle'];

function isHand(h: unknown): h is Hand {
    return isObj(h) && Array.isArray(h.c) && h.c.every(isCard) && isNum(h.b);
}
function isSeat(s: unknown): s is Seat {
    return isObj(s) && typeof s.id === 'string' && typeof s.nm === 'string' && typeof s.bot === 'boolean' && isNum(s.stack) && isNum(s.sit)
        && isNum(s.bet) && isNum(s.last) && Array.isArray(s.hands) && s.hands.length <= 2 && s.hands.every(isHand);
}

/** a public state from the network, checked */
export function isPub(d: unknown): d is Pub {
    if (!isObj(d) || !isNum(d.v) || typeof d.ph !== 'string' || !PHASES.includes(d.ph) || !isNum(d.rd) || !isNum(d.dl) || !isNum(d.max) || !isNum(d.ns) || !isNum(d.shuf)) return false;
    if (!Array.isArray(d.s) || d.s.length !== SEATS || !d.s.every((s) => s === null || isSeat(s))) return false;
    if (!Array.isArray(d.d) || !d.d.every((c) => c === null || isCard(c))) return false;
    if (d.t !== null && !(Array.isArray(d.t) && d.t.length === 2 && isNum(d.t[0]) && isNum(d.t[1]))) return false;
    return isTutPub(d.tut);
}
