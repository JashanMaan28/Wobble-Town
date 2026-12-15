// No-Limit Texas Hold'em, the pure rules: seats, the button and blinds, four betting rounds with the min-raise rule,
// side pots for all-ins, uncalled bets going back, the showdown and split pots. The sim keeps one Table and steps it
// with these functions; times (whose turn runs out, when the next hand starts) live in match.ts. No DOM, no three.js.
//
//   const T = newTable(5, 10);
//   sitDown(T, 2, { id, nm, bot, stack, sit, buy });
//   startHand(T, rng);                 // ph 'bet': T.turn is to act
//   act(T, s, { k: 'raise', to: 40 }); // ...until ph 'deal' (nextStreet), 'show' (award) or 'done'
//
// Amounts are whole cents. Seat numbers go clockwise (to each player's left), so "next" means the next seat up.

import { shoe, type Card } from '../casinokit/cards';
import type { Rng } from '../../engine/math';
import { catName, rate } from './eval';

export type Phase = 'wait' | 'bet' | 'deal' | 'show' | 'done';
export type ActKind = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';

/** what everyone sees of a seat */
export interface PubSeat {
    id: string;
    nm: string;
    bot: boolean;
    /** chips behind (not counting what's bet) */
    stack: number;
    /** which sitting-down this is (a new number each time; StackSync) */
    sit: number;
    /** the buy-in, for a rebuy */
    buy: number;
    /** put in on this street */
    bet: number;
    /** put in this hand, every street */
    in: number;
    /** dealt into this hand */
    dealt: boolean;
    fold: boolean;
    allIn: boolean;
    /** may raise when it's their turn (not after an all-in that was less than a full raise) */
    cr: boolean;
    /** the last thing they did, for the seat's label: 'Fold', 'Check', 'Call', 'Bet', 'Raise', 'All in', 'SB', 'BB' */
    last: string;
    /** sitting out: no chips (busted) */
    out: boolean;
}

/** a seat as the sim knows it */
export interface Seat extends PubSeat {
    hole: Card[];
    /** still has to act on this street */
    need: boolean;
    /** turned their cards over */
    shown: boolean;
}

export interface Pot { a: number; e: number[] }
export interface Win { s: number; a: number; pot: number; h: string; cat: number }

/** what happened, for the log, the sounds and the speech bubbles */
export type Ev =
    | { e: 'hand'; n: number; btn: number }
    | { e: 'blind'; s: number; a: number; big: boolean }
    | { e: 'act'; s: number; a: ActKind; to: number; put: number }
    | { e: 'street'; st: number; cards: Card[] }
    | { e: 'back'; s: number; a: number }
    | { e: 'show'; s: number[] }
    | { e: 'win'; s: number; a: number; pot: number; pots: number; h: string; split: boolean }
    | { e: 'bust'; s: number }
    | { e: 'sit'; s: number; nm: string }
    | { e: 'leave'; s: number; nm: string }
    | { e: 'rebuy'; s: number; a: number }
    | { e: 'off' };

export interface Table {
    n: number;
    seats: (Seat | null)[];
    sb: number;
    bb: number;
    /** hands dealt so far */
    hn: number;
    ph: Phase;
    /** 0 preflop, 1 flop, 2 turn, 3 river */
    st: number;
    btn: number;
    sbS: number;
    bbS: number;
    board: Card[];
    deck: Card[];
    /** whose turn (-1 = nobody's) */
    turn: number;
    /** the bet to match on this street */
    cur: number;
    /** the smallest raise: the size of the last full bet or raise */
    minR: number;
    /** the bet level when a full raise was last made (all-ins that add up to a full raise reopen the betting) */
    full: number;
    /** what people who left mid-hand put in: it stays in the pot */
    dead: { in: number; bet: number }[];
    pots: Pot[];
    wins: Win[];
    /** the betting is over with two or more still in: the rest of the board comes out without betting */
    runout: boolean;
    ev: Ev[];
}

export function newTable(sb: number, bb: number, n = 6): Table {
    return {
        n, seats: Array.from({ length: n }, () => null), sb, bb, hn: 0, ph: 'wait', st: 0, btn: -1, sbS: -1, bbS: -1,
        board: [], deck: [], turn: -1, cur: 0, minR: bb, full: 0, dead: [], pots: [], wins: [], runout: false, ev: [],
    };
}

/** a hand is being played (someone's chips are in the middle) */
export const live = (T: Pick<Table, 'ph'>): boolean => T.ph === 'bet' || T.ph === 'deal' || T.ph === 'show';

const inHand = (p: PubSeat | null | undefined): p is PubSeat => !!p && p.dealt && !p.fold;
const canAct = (p: PubSeat | null | undefined): p is PubSeat => inHand(p) && !p.allIn;

/** the next seat after `from`, going round, that `ok` likes (-1 = none) */
export function nextSeat<S>(seats: readonly (S | null)[], from: number, ok: (p: S, i: number) => boolean): number {
    const n = seats.length;
    for (let k = 1; k <= n; k++) {
        const i = (((from + k) % n) + n) % n, p = seats[i];
        if (p && ok(p, i)) return i;
    }
    return -1;
}

export interface Joiner { id: string; nm: string; bot: boolean; stack: number; sit: number; buy: number }

/** someone sits in seat s: they wait for the next hand */
export function sitDown(T: Table, s: number, j: Joiner): void {
    T.seats[s] = {
        id: j.id, nm: j.nm, bot: j.bot, stack: Math.max(0, Math.round(j.stack)), sit: j.sit, buy: j.buy,
        bet: 0, in: 0, dealt: false, fold: false, allIn: false, cr: true, last: '', out: j.stack <= 0, hole: [], need: false, shown: false,
    };
    T.ev.push({ e: 'sit', s, nm: j.nm });
}

/** someone stands up or leaves: folded if they're in the hand (what they bet stays in the pot), the seat is free */
export function leave(T: Table, s: number): void {
    const p = T.seats[s];
    if (!p) return;
    T.ev.push({ e: 'leave', s, nm: p.nm });
    if (live(T) && p.dealt) {
        if (!p.fold) { p.fold = true; p.need = false; p.last = 'Fold'; }
        T.dead.push({ in: p.in, bet: p.bet });
    }
    T.seats[s] = null;
    if (T.ph === 'bet') advance(T, T.turn >= 0 ? T.turn : s);
    else if (live(T) && T.seats.filter(inHand).length <= 1) endBetting(T);
}

/** a busted player buys in again: a new stack, a new sitting number */
export function rebuy(T: Table, s: number, stack: number, sit: number): boolean {
    const p = T.seats[s];
    if (!p || stack <= 0 || (live(T) && inHand(p)) || p.stack > 0) return false;
    p.stack = Math.round(stack); p.sit = sit; p.out = false; p.dealt = false; p.last = '';
    T.ev.push({ e: 'rebuy', s, a: p.stack });
    return true;
}

/** the seats that would be dealt in now */
export const ready = (T: Table): number[] => T.seats.flatMap((p, i) => (p && !p.out && p.stack > 0 ? [i] : []));

/** move the button, post the blinds and deal. false = fewer than two players with chips. */
export function startHand(T: Table, rng: Rng): boolean {
    const who = ready(T);
    if (who.length < 2) return false;
    T.hn++;
    T.board = []; T.dead = []; T.pots = []; T.wins = []; T.runout = false; T.st = 0;
    for (const [i, p] of T.seats.entries()) {
        if (!p) continue;
        Object.assign(p, { bet: 0, in: 0, dealt: who.includes(i), fold: false, allIn: false, cr: true, last: '', hole: [], need: false, shown: false });
    }
    const dealt = (p: Seat) => p.dealt;
    T.btn = nextSeat(T.seats, T.btn, dealt);
    if (who.length === 2) {
        // heads-up: the button posts the small blind and acts first before the flop
        T.sbS = T.btn; T.bbS = nextSeat(T.seats, T.btn, dealt);
    } else {
        T.sbS = nextSeat(T.seats, T.btn, dealt); T.bbS = nextSeat(T.seats, T.sbS, dealt);
    }
    T.ev.push({ e: 'hand', n: T.hn, btn: T.btn });
    post(T, T.sbS, T.sb, false);
    post(T, T.bbS, T.bb, true);
    // the bet to call is the whole big blind even when the big blind was short
    T.cur = T.bb; T.minR = T.bb; T.full = T.bb;
    T.deck = shoe(1, rng);
    for (let k = 0; k < 2; k++) for (let j = 1; j <= T.n; j++) { const p = T.seats[(T.btn + j) % T.n]; if (p?.dealt) p.hole.push(T.deck.pop()!); }
    for (const p of T.seats) if (p?.dealt) { p.need = !p.allIn; p.cr = true; }
    T.ph = 'bet';
    // first to act: left of the big blind (heads-up that's the button)
    T.turn = -1;
    advance(T, T.bbS);
    return true;
}

/** the cards an admin's rig deals (cards.ts numbering): A♠ K♠ in the hand, Q♠ J♠ 10♠ on the flop */
export const RIG_HOLE: readonly Card[] = [12, 11];
export const RIG_FLOP: readonly Card[] = [10, 9, 8];

/**
 * An admin's rig, right after startHand: seat s holds A♠ K♠ and the flop comes Q♠ J♠ 10♠, a royal flush nobody can
 * beat or tie. Anyone else who was dealt one of those cards gets another from the deck. false = s isn't in the hand.
 */
export function rigWinner(T: Table, s: number): boolean {
    const p = T.seats[s];
    if (!p?.dealt || T.ph !== 'bet' || T.st !== 0) return false;
    const five = new Set<Card>([...RIG_HOLE, ...RIG_FLOP]);
    T.deck.push(...p.hole);
    T.deck = T.deck.filter((c) => !five.has(c));
    for (const q of T.seats) if (q && q !== p) q.hole = q.hole.map((c) => (five.has(c) ? T.deck.shift()! : c));
    p.hole = [...RIG_HOLE];
    // the deck is dealt from the end: the burn card, then the flop
    const burn = T.deck.pop()!;
    T.deck.push(...[...RIG_FLOP].reverse(), burn);
    return true;
}

function post(T: Table, s: number, a: number, big: boolean): void {
    const p = T.seats[s]!, put = Math.min(a, p.stack);
    p.stack -= put; p.bet += put; p.in += put;
    if (p.stack === 0) p.allIn = true;
    p.last = big ? 'BB' : 'SB';
    T.ev.push({ e: 'blind', s, a: put, big });
}

export interface Legal {
    /** to put in to call (all of it if they have less) */
    toCall: number;
    canCheck: boolean;
    canRaise: boolean;
    /** raise or bet to at least this (less only all in) */
    minTo: number;
    /** everything: bet + stack */
    maxTo: number;
}

/** what seat s may do (works on the sim's seats and on a public state's) */
export function legalOf(seats: readonly (PubSeat | null)[], s: number, cur: number, minR: number): Legal {
    const p = seats[s];
    if (!p) return { toCall: 0, canCheck: false, canRaise: false, minTo: 0, maxTo: 0 };
    const maxTo = p.bet + p.stack;
    const others = seats.some((q, i) => i !== s && canAct(q));
    return {
        toCall: Math.max(0, Math.min(cur - p.bet, p.stack)),
        canCheck: p.bet >= cur,
        canRaise: p.cr && maxTo > cur && others,
        minTo: Math.min(cur + minR, maxTo),
        maxTo,
    };
}

export const legal = (T: Table, s: number): Legal => legalOf(T.seats, s, T.cur, T.minR);

export type Act = { k: 'fold' | 'check' | 'call' | 'allin' } | { k: 'raise'; to: number };

/** seat s acts. false = not their turn, or not allowed (nothing changes). */
export function act(T: Table, s: number, a: Act): boolean {
    const p = T.seats[s];
    if (T.ph !== 'bet' || T.turn !== s || !p || !canAct(p)) return false;
    const L = legal(T, s);
    let kind: ActKind;
    if (a.k === 'fold') {
        p.fold = true; kind = 'fold'; p.last = 'Fold';
    } else if (a.k === 'check' || (a.k === 'call' && L.canCheck)) {
        if (!L.canCheck) return false;
        kind = 'check'; p.last = 'Check';
    } else if (a.k === 'call' || (a.k === 'allin' && !L.canRaise)) {
        if (L.toCall <= 0) { if (a.k === 'allin') return false; kind = 'check'; p.last = 'Check'; }
        else { put(p, L.toCall); kind = p.allIn ? 'allin' : 'call'; p.last = p.allIn ? 'All in' : 'Call'; }
    } else {
        // a bet or a raise: to at least the min raise, or all in for less
        let to = a.k === 'raise' ? Math.round(a.to) : L.maxTo;
        if (!L.canRaise || !Number.isFinite(to) || to <= T.cur) return false;
        if (to > L.maxTo) to = L.maxTo;
        if (to < L.minTo && to < L.maxTo) return false;
        const opening = T.cur === 0, by = to - T.cur;
        put(p, to - p.bet);
        if (by >= T.minR) { T.minR = by; T.full = to; reopen(T, s, true); }
        else { reopen(T, s, to - T.full >= T.minR); if (to - T.full >= T.minR) T.full = to; }
        T.cur = to;
        kind = p.allIn ? 'allin' : opening ? 'bet' : 'raise';
        p.last = p.allIn ? 'All in' : opening ? 'Bet' : 'Raise';
    }
    p.need = false; p.cr = false;
    T.ev.push({ e: 'act', s, a: kind, to: p.bet, put: p.in });
    advance(T, s);
    return true;
}

function put(p: Seat, a: number): void {
    const x = Math.max(0, Math.min(a, p.stack));
    p.stack -= x; p.bet += x; p.in += x;
    if (p.stack === 0) p.allIn = true;
}

/** after a bet or raise from s: everyone else still in with chips has to act again (and may raise, if `full`) */
function reopen(T: Table, s: number, full: boolean): void {
    for (const [i, q] of T.seats.entries()) if (i !== s && canAct(q)) { q.need = true; if (full) q.cr = true; }
}

/** whose turn is next after `from`; or the betting round is over */
function advance(T: Table, from: number): void {
    if (T.ph !== 'bet') return;
    const still = T.seats.filter((q): q is Seat => inHand(q));
    if (still.length <= 1) { endBetting(T); return; }
    // the only one left with chips who has matched everyone else's bet has nothing to decide
    const can = T.seats.filter((q): q is Seat => canAct(q));
    if (can.length === 1) {
        const me = can[0]!, top = Math.max(0, ...still.filter((q) => q !== me).map((q) => q.bet));
        if (me.bet >= top) me.need = false;
    }
    // whoever's turn it is keeps it while they still have to act (someone else left)
    const t = T.turn >= 0 ? T.seats[T.turn] : null;
    if (t && canAct(t) && (t as Seat).need) return;
    const nx = nextSeat(T.seats, from, (q) => canAct(q) && (q as Seat).need);
    if (nx >= 0) { T.turn = nx; return; }
    endBetting(T);
}

/** the betting round is over: give back what nobody called, take the bets into the pots */
function endBetting(T: Table): void {
    T.turn = -1;
    giveBack(T);
    for (const p of T.seats) if (p) p.bet = 0;
    for (const d of T.dead) d.bet = 0;
    T.cur = 0;
    T.pots = potsOf(entries(T));
    const still = T.seats.filter(inHand);
    if (still.length <= 1) { T.ph = 'show'; return; }
    if (T.st >= 3) { show(T); T.ph = 'show'; return; }
    if (!T.runout && T.seats.filter(canAct).length <= 1) {
        // nobody can bet any more: everyone still in turns their cards over and the board comes out
        T.runout = true;
        show(T);
    }
    T.ph = 'deal';
}

function show(T: Table): void {
    const ss: number[] = [];
    for (const [i, p] of T.seats.entries()) if (inHand(p) && !p.shown) { p.shown = true; ss.push(i); }
    if (ss.length) T.ev.push({ e: 'show', s: ss });
}

/** the part of the biggest bet nobody matched goes back to whoever made it */
function giveBack(T: Table): void {
    let top = -1, topBet = 0, second = 0;
    for (const [i, p] of T.seats.entries()) {
        if (!p?.dealt) continue;
        if (p.bet > topBet) { second = topBet; topBet = p.bet; top = i; } else if (p.bet > second) second = p.bet;
    }
    for (const d of T.dead) if (d.bet > second) second = Math.min(topBet, d.bet);
    const p = T.seats[top];
    if (!p || p.fold || topBet <= second) return;
    const d = topBet - second;
    p.bet -= d; p.in -= d; p.stack += d;
    if (p.stack > 0) p.allIn = false;
    T.ev.push({ e: 'back', s: top, a: d });
}

/** deal the next street (ph 'deal'); with nobody left to bet it goes on to the showdown */
export function nextStreet(T: Table): void {
    if (T.ph !== 'deal') return;
    T.st++;
    T.deck.pop();   // burn one
    const k = T.st === 1 ? 3 : 1, cards: Card[] = [];
    for (let i = 0; i < k; i++) cards.push(T.deck.pop()!);
    T.board.push(...cards);
    T.ev.push({ e: 'street', st: T.st, cards });
    T.cur = 0; T.minR = T.bb; T.full = 0;
    for (const p of T.seats) if (p && inHand(p) && !p.allIn) p.last = '';
    if (T.runout || T.seats.filter(canAct).length <= 1) {
        T.ph = T.st >= 3 ? 'show' : 'deal';
        if (T.ph === 'show') show(T);
        return;
    }
    for (const p of T.seats) if (canAct(p)) { (p as Seat).need = true; p.cr = true; }
    T.ph = 'bet';
    // after the flop the first one in left of the button starts
    T.turn = -1;
    advance(T, T.btn);
}

/** everyone's contribution this hand, for the pots */
function entries(T: Table): { in: number; live: boolean; s: number }[] {
    const out = T.seats.flatMap((p, s) => (p?.dealt && p.in > 0 ? [{ in: p.in, live: !p.fold, s }] : []));
    for (const d of T.dead) if (d.in > 0) out.push({ in: d.in, live: false, s: -1 });
    return out;
}

/**
 * The main pot and the side pots from what each put in. Every level where someone still in is all in makes a pot;
 * only those who put in at least that much can win it. Folded chips count, but never win.
 */
export function potsOf(es: readonly { in: number; live: boolean; s: number }[]): Pot[] {
    const levels = [...new Set(es.filter((e) => e.live).map((e) => e.in))].sort((a, b) => a - b);
    const pots: Pot[] = [];
    let prev = 0;
    for (const L of levels) {
        const a = es.reduce((t, e) => t + Math.max(0, Math.min(e.in, L) - Math.min(e.in, prev)), 0);
        const e = es.filter((x) => x.live && x.in >= L).map((x) => x.s).sort((x, y) => x - y);
        const last = pots[pots.length - 1];
        if (last && last.e.join() === e.join()) last.a += a; else if (a > 0) pots.push({ a, e });
        prev = L;
    }
    // folded chips above everyone still in (rare): they go in the last pot
    const over = es.reduce((t, e) => t + Math.max(0, e.in - prev), 0);
    if (over > 0) { if (pots.length) pots[pots.length - 1]!.a += over; else pots.push({ a: over, e: [] }); }
    return pots;
}

/** the showdown (or the last one left takes it all): pay the pots. ph 'show' -> 'done'. */
export function award(T: Table): void {
    if (T.ph !== 'show') return;
    const pots = potsOf(entries(T)), still = T.seats.flatMap((p, i) => (inHand(p) ? [i] : []));
    T.wins = [];
    if (still.length === 1) {
        const s = still[0]!, a = pots.reduce((t, p) => t + p.a, 0);
        T.seats[s]!.stack += a;
        T.wins.push({ s, a, pot: 0, h: '', cat: -1 });
        T.ev.push({ e: 'win', s, a, pot: 0, pots: 1, h: '', split: false });
    } else if (still.length > 1) {
        const rated = new Map(still.map((s) => [s, rate([...T.seats[s]!.hole, ...T.board])]));
        // the first winner left of the button gets the odd cents
        const order = (s: number) => (s - T.btn - 1 + T.n * 2) % T.n;
        pots.forEach((pot, k) => {
            const can = pot.e.filter((s) => rated.has(s));
            if (!can.length) return;
            const best = Math.max(...can.map((s) => rated.get(s)!.score));
            const ws = can.filter((s) => rated.get(s)!.score === best).sort((a, b) => order(a) - order(b));
            const share = Math.floor(pot.a / ws.length), odd = pot.a - share * ws.length;
            ws.forEach((s, j) => {
                const a = share + (j === 0 ? odd : 0), r = rated.get(s)!;
                T.seats[s]!.stack += a;
                T.wins.push({ s, a, pot: k, h: catName(r), cat: r.cat });
                T.ev.push({ e: 'win', s, a, pot: k, pots: pots.length, h: catName(r), split: ws.length > 1 });
            });
        });
    }
    T.pots = [];
    T.ph = 'done';
    T.turn = -1;
    for (const [i, p] of T.seats.entries()) if (p && p.dealt && p.stack <= 0) { p.out = true; T.ev.push({ e: 'bust', s: i }); }
}

/** the hand is called off (a new sim took over mid-hand): everyone gets back what they put in */
export function callOff(T: Table): void {
    if (live(T)) for (const p of T.seats) if (p) p.stack += p.in;
    for (const p of T.seats) if (p) Object.assign(p, { bet: 0, in: 0, dealt: false, fold: false, allIn: false, cr: true, last: '', hole: [], need: false, shown: false, out: p.stack <= 0 });
    T.board = []; T.deck = []; T.pots = []; T.wins = []; T.dead = []; T.runout = false; T.turn = -1; T.cur = 0; T.ph = 'wait';
    T.ev.push({ e: 'off' });
}

/** the public part of a seat */
export const pubSeat = (p: Seat): PubSeat => ({
    id: p.id, nm: p.nm, bot: p.bot, stack: p.stack, sit: p.sit, buy: p.buy, bet: p.bet, in: p.in,
    dealt: p.dealt, fold: p.fold, allIn: p.allIn, cr: p.cr, last: p.last, out: p.out,
});

/** the cards that are face up for everyone: hands turned over at the showdown or for an all-in */
export const shownOf = (T: Table): { s: number; c: Card[] }[] =>
    T.seats.flatMap((p, s) => (p && p.shown && p.dealt && !p.fold && p.hole.length ? [{ s, c: p.hole.slice() }] : []));

/** a seat from a public state, as the sim keeps it (no cards: a new sim deals a new hand) */
export function seatFromPub(q: PubSeat, giveBackIn: boolean): Seat {
    const stack = q.stack + (giveBackIn ? q.in : 0);
    return {
        id: q.id, nm: q.nm, bot: q.bot, stack, sit: q.sit, buy: q.buy, bet: 0, in: 0, dealt: false, fold: false, allIn: false,
        cr: true, last: '', out: stack <= 0, hole: [], need: false, shown: false,
    };
}
