import { describe, expect, it } from 'vitest';
import { seededRng } from '../../engine/math';
import {
    basicMove, blackjackWin, botBet, canSplit, cardValue, dealerHits, dealMs, handTotal, isBlackjack, isNatural, isPub, pickSeat, settleHand,
    Table, TIMES, totalText, type Hand, type Seat,
} from './rules';
import { RESUME_MS, stepMs, tutOn } from '../casinokit/tutorial';
import { LESSON } from './lesson';

// cards by name: rank index + 13 * suit (rank 0 = 2 ... 8 = 10, 9 J, 10 Q, 11 K, 12 A)
const RANKS = '23456789TJQKA';
let suit = 0;
/** a card of this rank ('A', 'K', 'T', '7'...), a different suit each time so they look like different cards */
const C = (r: string): number => RANKS.indexOf(r) + 13 * (suit++ % 4);
const cs = (s: string): number[] => s.replace(/ /g, '').split('').map(C);
const hand = (s: string, b = 1000, o: Partial<Hand> = {}): Hand => ({ c: cs(s), b, ...o });

/** a table with these people seated (stack CR 1,000 each), at time 0 */
function table(n = 1, max = 1_000_000): Table {
    const T = new Table({ max, rng: seededRng(5) });
    for (let i = 0; i < n; i++) T.sitDown(i, 'p' + i, 'P' + i, 100_000);
    return T;
}
/** everyone seated bets `b` and the cards in `rig` come out first; runs the deal through to the first turn */
function dealt(T: Table, rig: string, b = 1000): void {
    T.rig(cs(rig));
    T.seats.forEach((S, i) => { if (S) expect(T.placeBet(i, b, 0)).toBe(true); });
    expect(T.ph).toBe('deal');
    T.tick(T.dl);
}
/** let the clock run until the round settles */
function runOut(T: Table): void {
    for (let k = 0; k < 40 && T.ph !== 'settle'; k++) T.tick(T.dl);
}
const stack = (T: Table, i: number): number => T.seats[i]!.stack;
/** the phase, read fresh (TypeScript would keep a narrowed one across moves) */
const phase = (T: Table): string => T.ph;

describe('totals', () => {
    it('counts cards', () => {
        expect(cs('23456789TJQKA').map(cardValue)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 10, 10, 1]);
    });
    it('makes an ace 11 when it fits (soft) and 1 when it does not', () => {
        expect(handTotal(cs('A6'))).toEqual({ total: 17, soft: true });
        expect(handTotal(cs('A6T'))).toEqual({ total: 17, soft: false });
        expect(handTotal(cs('AA'))).toEqual({ total: 12, soft: true });
        expect(handTotal(cs('AAA9'))).toEqual({ total: 12, soft: false });
        expect(handTotal(cs('AK'))).toEqual({ total: 21, soft: true });
        expect(handTotal(cs('KQ5'))).toEqual({ total: 25, soft: false });
        expect(handTotal([])).toEqual({ total: 0, soft: false });
    });
    it('knows blackjack from 21 and from a split', () => {
        expect(isBlackjack(cs('AQ'))).toBe(true);
        expect(isBlackjack(cs('A55'))).toBe(false);
        expect(isNatural(hand('AJ'))).toBe(true);
        expect(isNatural(hand('AJ', 1000, { spl: true }))).toBe(false);
    });
    it('writes totals', () => {
        expect(totalText(cs('A6'))).toBe('7/17');
        expect(totalText(cs('AK'))).toBe('BJ');
        expect(totalText(cs('AK'), false)).toBe('21');
        expect(totalText(cs('T7'))).toBe('17');
        expect(totalText([C('9'), null])).toBe('9');
        expect(totalText([])).toBe('');
    });
});

describe('the dealer', () => {
    it('draws to 16 and stands on every 17, soft too', () => {
        expect(dealerHits(cs('T6'))).toBe(true);
        expect(dealerHits(cs('T7'))).toBe(false);
        expect(dealerHits(cs('A6'))).toBe(false);
        expect(dealerHits(cs('A5'))).toBe(true);
        expect(dealerHits(cs('A5A'))).toBe(false);   // soft 17 again
    });
    it('plays out a round: draws until 17 or more', () => {
        const T = table();
        // me 10+8, dealer 6 (up) + 5 (hole); then I stand and the dealer draws 3 (14) and 4 (18)
        dealt(T, 'T6853 4');
        expect(T.ph).toBe('play');
        expect(T.move(0, 'stand', 1)).toBe(true);
        expect(T.ph).toBe('dealer');
        runOut(T);
        expect(T.dealer.map(cardValue)).toEqual([6, 5, 3, 4]);
        expect(T.seats[0]!.hands[0]!.r).toBe('push');
    });
    it('does not draw when every hand is bust', () => {
        const T = table();
        dealt(T, 'T6655');
        T.rig(cs('K'));
        expect(T.move(0, 'hit', 1)).toBe(true);   // 26
        expect(T.ph).toBe('dealer');
        runOut(T);
        expect(T.dealer.length).toBe(2);
        expect(T.seats[0]!.hands[0]!.r).toBe('bust');
    });
});

describe('settling in cents', () => {
    it('pays blackjack 3 to 2, cut down to the cent', () => {
        expect(blackjackWin(1000)).toBe(1500);
        expect(blackjackWin(1)).toBe(1);       // CR 0.01 wins CR 0.01 (1.5 cents rounds down)
        expect(blackjackWin(3)).toBe(4);
        expect(blackjackWin(333)).toBe(499);
        expect(settleHand(hand('AK', 5), cs('T9'))).toEqual({ r: 'bj', w: 12 });
        expect(settleHand(hand('AK', 1), cs('T9'))).toEqual({ r: 'bj', w: 2 });
    });
    it('wins, loses and pushes', () => {
        expect(settleHand(hand('T9'), cs('T8'))).toEqual({ r: 'win', w: 2000 });
        expect(settleHand(hand('T7'), cs('T8'))).toEqual({ r: 'lose', w: 0 });
        expect(settleHand(hand('T8'), cs('T8'))).toEqual({ r: 'push', w: 1000 });
        expect(settleHand(hand('T8'), cs('T6K'))).toEqual({ r: 'win', w: 2000 });   // dealer bust
        expect(settleHand(hand('T6K'), cs('T6K'))).toEqual({ r: 'bust', w: 0 });   // a bust loses even if the dealer busts
    });
    it('blackjack against blackjack is a push; the dealer\'s blackjack beats 21', () => {
        expect(settleHand(hand('AQ'), cs('KA'))).toEqual({ r: 'push', w: 1000 });
        expect(settleHand(hand('775'), cs('KA'))).toEqual({ r: 'lose', w: 0 });
        expect(settleHand(hand('AQ', 1000, { spl: true }), cs('T9'))).toEqual({ r: 'win', w: 2000 });   // 21 after a split is not blackjack
        expect(settleHand(hand('A5', 2000, { dbl: true }), cs('T7'))).toEqual({ r: 'lose', w: 0 });
    });
});

describe('a round', () => {
    it('takes bets off the stack and checks them', () => {
        const T = table(2, 10_000);
        expect(T.placeBet(0, 0, 0)).toBe(false);
        expect(T.placeBet(0, 10_001, 0)).toBe(false);   // over the table limit
        expect(T.placeBet(0, 12.5, 0)).toBe(false);     // whole cents only
        expect(T.placeBet(4, 100, 0)).toBe(false);      // nobody there
        expect(T.placeBet(0, 2500, 0)).toBe(true);
        expect(stack(T, 0)).toBe(97_500);
        expect(T.placeBet(0, 100, 0)).toBe(false);      // once a round
        expect(T.ph).toBe('bet');
        expect(T.dl).toBe(TIMES.bet);                   // the first bet starts the countdown
        T.seats[1]!.stack = 50;
        expect(T.placeBet(1, 51, 0)).toBe(false);       // more than they have
    });
    it('deals as soon as everyone seated has bet', () => {
        const T = table(2);
        T.placeBet(0, 100, 0);
        expect(T.ph).toBe('bet');
        T.placeBet(1, 100, 500);
        expect(T.ph).toBe('deal');
        expect(T.dl).toBe(500 + dealMs(6));
        expect(T.seats[0]!.hands[0]!.c.length).toBe(2);
        expect(T.dealer.length).toBe(2);
        expect(T.pub().d[1]).toBeNull();   // the hole card stays hidden
    });
    it('deals when the countdown ends, without those who did not bet', () => {
        const T = table(2);
        T.placeBet(0, 100, 0);
        T.tick(TIMES.bet - 1);
        expect(T.ph).toBe('bet');
        T.tick(TIMES.bet);
        expect(T.ph).toBe('deal');
        expect(T.seats[1]!.hands).toEqual([]);
    });
    it('does not wait for someone with no chips', () => {
        const T = table(2);
        T.seats[1]!.stack = 0;
        T.placeBet(0, 100, 0);
        expect(T.ph).toBe('deal');
    });
    it('goes round the table in seat order, and a timeout stands', () => {
        const T = table(3);
        // three players: 10+7, 10+8, 10+9 against 6 + 10
        dealt(T, 'TTT6 789T');
        expect(T.turn).toEqual([0, 0]);
        expect(T.move(1, 'stand', 1)).toBe(false);   // not their turn
        T.move(0, 'stand', 1);
        expect(T.turn).toEqual([1, 0]);
        expect(T.dl).toBe(1 + TIMES.turn);
        T.tick(1 + TIMES.turn);                        // seat 1 ran out of time
        expect(T.seats[1]!.hands[0]!.done).toBe(true);
        expect(T.turn).toEqual([2, 0]);
        T.move(2, 'stand', 2);
        expect(T.ph).toBe('dealer');
        expect(T.pub().d[1]).not.toBeNull();
    });
    it('stands by itself on 21', () => {
        const T = table();
        dealt(T, 'T6 56');
        T.rig(cs('6'));
        T.move(0, 'hit', 1);
        expect(T.ph).toBe('dealer');
    });
    it('pays everyone and starts the next round', () => {
        const T = table(2);
        // seat 0: 10+9 = 19, seat 1: A+K blackjack, dealer 10+7
        dealt(T, 'TA T9K7');
        expect(T.turn).toEqual([0, 0]);      // seat 1's blackjack doesn't play
        T.move(0, 'stand', 1);
        runOut(T);
        expect(T.ph).toBe('settle');
        expect(stack(T, 0)).toBe(100_000 + 1000);
        expect(stack(T, 1)).toBe(100_000 + 1500);
        expect(T.seats[1]!.hands[0]!.r).toBe('bj');
        const rd = T.rd;
        T.tick(T.dl);
        expect(T.ph).toBe('bet');
        expect(T.rd).toBe(rd + 1);
        expect(T.seats[0]!.hands).toEqual([]);
        expect(T.seats[0]!.last).toBe(1000);
        expect(T.dealer).toEqual([]);
    });
    it('peeks under an ace and ends the round on the dealer\'s blackjack', () => {
        const T = table(2);
        // seat 0: 10+9, seat 1: A+Q (pushes), dealer A + K
        dealt(T, 'TAA9QK');
        expect(T.ph).toBe('settle');
        expect(T.pub().d.every((c) => c !== null)).toBe(true);
        expect(T.seats[0]!.hands[0]!.r).toBe('lose');
        expect(T.seats[1]!.hands[0]!.r).toBe('push');
        expect(stack(T, 0)).toBe(99_000);
        expect(stack(T, 1)).toBe(100_000);
    });
    it('plays on when the peek finds nothing', () => {
        const T = table();
        dealt(T, 'TK99');
        expect(T.ph).toBe('play');
    });
});

describe('doubling and splitting', () => {
    it('doubles: one more card, twice the bet', () => {
        const T = table();
        dealt(T, '6T 59');   // 6+5 = 11 against 10 (hole 9)
        T.rig(cs('K'));
        expect(T.can(0, 'double')).toBe(true);
        T.move(0, 'double', 1);
        const h = T.seats[0]!.hands[0]!;
        expect(h.b).toBe(2000);
        expect(h.c.length).toBe(3);
        expect(stack(T, 0)).toBe(98_000);
        expect(T.ph).toBe('dealer');
        runOut(T);
        expect(h.r).toBe('win');
        expect(stack(T, 0)).toBe(102_000);
    });
    it('only doubles on two cards with chips to cover it', () => {
        const T = table();
        dealt(T, '2T 39');
        T.rig(cs('2'));
        T.move(0, 'hit', 1);
        expect(T.can(0, 'double')).toBe(false);
        const U = table();
        U.seats[0]!.stack = 1500;
        dealt(U, '6T 59');
        expect(U.can(0, 'double')).toBe(false);   // 500 left for a 1000 bet
        expect(U.move(0, 'double', 1)).toBe(false);
    });
    it('splits a pair into two hands, each with its own card and bet', () => {
        const T = table();
        dealt(T, '8T 89');
        T.rig(cs('3K'));
        expect(T.can(0, 'split')).toBe(true);
        T.move(0, 'split', 1);
        const [a, b] = T.seats[0]!.hands;
        expect(a!.c.map(cardValue)).toEqual([8, 3]);
        expect(b!.c.map(cardValue)).toEqual([8, 10]);
        expect(a!.spl && b!.spl).toBe(true);
        expect(stack(T, 0)).toBe(98_000);
        expect(T.turn).toEqual([0, 0]);
        // double after the split on 11
        T.rig(cs('9'));
        expect(T.can(0, 'double')).toBe(true);
        expect(T.can(0, 'split')).toBe(false);   // only once
        T.move(0, 'double', 2);
        expect(T.turn).toEqual([0, 1]);
        T.move(0, 'stand', 3);
        runOut(T);   // dealer 10+9 = 19: 20 wins (double), 18 loses
        expect(a!.r).toBe('win'); expect(a!.w).toBe(4000);
        expect(b!.r).toBe('lose');
        expect(stack(T, 0)).toBe(97_000 + 4000);
    });
    it('splits two tens, but not a ten and a nine', () => {
        const S: Seat = { id: 'a', nm: 'A', bot: false, stack: 10_000, sit: 1, bet: 1000, last: 0, hands: [] };
        S.hands = [hand('KQ')];
        expect(canSplit(S, S.hands[0]!)).toBe(true);
        S.hands = [hand('K9')];
        expect(canSplit(S, S.hands[0]!)).toBe(false);
    });
    it('gives split aces one card each and moves on', () => {
        const T = table(2);
        // seat 0: A A, seat 1: 10 8, dealer 7 (hole 9)
        dealt(T, 'AT7A89');
        T.rig(cs('K5'));
        T.move(0, 'split', 1);
        const [a, b] = T.seats[0]!.hands;
        expect(a!.done && b!.done).toBe(true);
        expect(T.turn).toEqual([1, 0]);
        T.move(1, 'stand', 2);
        runOut(T);
        expect(a!.r === 'win' || a!.r === 'push' || a!.r === 'lose').toBe(true);
        expect(a!.r).not.toBe('bj');   // A+K after a split pays 1 to 1
    });
    it('a 21 after a split pays even money', () => {
        const T = table();
        dealt(T, 'AT A9');
        T.rig(cs('KQ'));
        T.move(0, 'split', 1);
        runOut(T);
        const [a, b] = T.seats[0]!.hands;
        expect(a!.r).toBe('win'); expect(a!.w).toBe(2000);
        expect(b!.r).toBe('win'); expect(b!.w).toBe(2000);
        expect(stack(T, 0)).toBe(98_000 + 4000);
    });
});

describe('people coming and going', () => {
    it('loses the bet of someone who leaves, and moves the turn on', () => {
        const T = table(2);
        dealt(T, 'TT6 878');
        expect(T.turn).toEqual([0, 0]);
        T.leave(0, 5);
        expect(T.seats[0]).toBeNull();
        expect(T.turn).toEqual([1, 0]);
        T.leave(1, 6);
        expect(T.ph).toBe('dealer');
        runOut(T);
        expect(T.dealer.length).toBe(2);   // nobody left to play against
    });
    it('deals when the one holding things up leaves', () => {
        const T = table(2);
        T.placeBet(0, 100, 0);
        T.leave(1, 10);
        expect(T.ph).toBe('deal');
    });
    it('stops the countdown when the only bet leaves', () => {
        const T = table(2);
        T.placeBet(0, 100, 0);
        T.leave(0, 10);
        expect(T.dl).toBe(0);
    });
    it('gives every sitting a new number', () => {
        const T = table(1);
        const a = T.seats[0]!.sit;
        T.leave(0, 0);
        expect(T.sitDown(0, 'p0', 'P0', 5) > a).toBe(true);
        expect(T.sitDown(0, 'x', 'X', 5)).toBe(-1);
    });
    it('picks seats', () => {
        const free = [false, false, false, false, false], none = free.map(() => false);
        expect(pickSeat(free, none, 3)).toBe(3);
        expect(pickSeat([true, false, false, true, false], none, 3)).toBe(1);
        expect(pickSeat(free, none, 3, (i) => i === 3)).toBe(0);
        expect(pickSeat(free, none, -1, () => true)).toBe(0);   // everyone looks seated in town: still a free seat
        const full = [true, true, true, true, true];
        expect(pickSeat(full, none, 2)).toBe(-1);
        expect(pickSeat(full, [false, false, false, true, true], 3)).toBe(3);
        expect(pickSeat(full, [false, true, false, false, false], 3)).toBe(1);
    });
    it('reshuffles once three quarters of the shoe is out', () => {
        const T = table(1);
        T.shoe = T.shoe.slice(0, 60);
        T.placeBet(0, 100, 0);
        runOut(T);
        if (T.ph === 'play') { T.move(0, 'stand', 1); runOut(T); }
        T.tick(T.dl);
        expect(T.ph).toBe('bet');
        expect(T.shoe.length).toBe(312);
        expect(T.shuf).toBe(T.rd);
    });
    it('tops up a broke bot between rounds', () => {
        const T = table(0);
        T.sitDown(0, 'bot1', 'Bot', 0, true);
        T.sitDown(1, 'p', 'P', 1000);
        T.placeBet(1, 100, 0);
        runOut(T);
        if (T.ph === 'play') { T.move(1, 'stand', 1); runOut(T); }
        T.tick(T.dl);
        expect(T.seats[0]!.stack).toBeGreaterThan(0);
    });
});

describe('a new sim', () => {
    it('rebuilds the table from the public state, with a new hole card', () => {
        const T = table(2);
        dealt(T, 'T8 5 99');   // dealer up 5: no peek
        T.move(0, 'stand', 1);
        const p = T.pub();
        p.v = 9;
        expect(isPub(JSON.parse(JSON.stringify(p)))).toBe(true);
        const U = Table.fromPub(JSON.parse(JSON.stringify(p)), seededRng(77));
        expect(U.ph).toBe('play');
        expect(U.turn).toEqual([1, 0]);
        expect(U.seats.map((s) => s?.stack)).toEqual(T.seats.map((s) => s?.stack));
        expect(U.seats[0]!.hands[0]!.c).toEqual(T.seats[0]!.hands[0]!.c);
        expect(U.dealer.length).toBe(2);
        expect(U.dealer[0]).toBe(T.dealer[0]);
        expect(U.pub().d[1]).toBeNull();
        expect(U.shoe.length).toBe(312 - 5 - 1);   // five cards in sight, then the hole card
        U.move(1, 'stand', 2);
        runOut(U);
        expect(U.ph).toBe('settle');
    });
    it('never deals itself a blackjack after the peek said there was none', () => {
        for (let seed = 1; seed < 40; seed++) {
            const T = table(1);
            dealt(T, 'TA 99');   // up ace, no blackjack: the peek passed
            expect(T.ph).toBe('play');
            const U = Table.fromPub(T.pub(), seededRng(seed));
            expect(isBlackjack(U.dealer)).toBe(false);
        }
    });
    it('keeps a shown hole card', () => {
        const T = table();
        dealt(T, 'T6 87');
        T.move(0, 'stand', 1);
        const U = Table.fromPub(T.pub(), seededRng(3));
        expect(U.dealer).toEqual(T.dealer);
        expect(U.ph).toBe('dealer');
    });
    it('rejects broken states', () => {
        const p = table(1).pub();
        expect(isPub(p)).toBe(true);
        expect(isPub({ ...p, s: [] })).toBe(false);
        expect(isPub({ ...p, ph: 'nap' })).toBe(false);
        expect(isPub({ ...p, d: [99] })).toBe(false);
        expect(isPub({ ...p, t: [1] })).toBe(false);
        expect(isPub(null)).toBe(false);
    });
});

describe('bots', () => {
    const up = (r: string) => C(r);
    it('play basic strategy', () => {
        expect(basicMove(cs('T6'), up('T'), true, false)).toBe('hit');
        expect(basicMove(cs('T6'), up('6'), true, false)).toBe('stand');
        expect(basicMove(cs('T2'), up('3'), true, false)).toBe('hit');
        expect(basicMove(cs('T2'), up('4'), true, false)).toBe('stand');
        expect(basicMove(cs('65'), up('A'), true, false)).toBe('double');
        expect(basicMove(cs('65'), up('A'), false, false)).toBe('hit');
        expect(basicMove(cs('64'), up('T'), true, false)).toBe('hit');
        expect(basicMove(cs('54'), up('5'), true, false)).toBe('double');
        expect(basicMove(cs('A7'), up('9'), true, false)).toBe('hit');
        expect(basicMove(cs('A7'), up('7'), true, false)).toBe('stand');
        expect(basicMove(cs('A7'), up('5'), false, false)).toBe('stand');
        expect(basicMove(cs('A7'), up('5'), true, false)).toBe('double');
        expect(basicMove(cs('A2'), up('5'), true, false)).toBe('double');
        expect(basicMove(cs('A8'), up('6'), true, false)).toBe('stand');
        expect(basicMove(cs('T7'), up('A'), true, false)).toBe('stand');
        expect(basicMove(cs('5432'), up('9'), true, false)).toBe('hit');
    });
    it('split the right pairs', () => {
        expect(basicMove(cs('AA'), up('T'), true, true)).toBe('split');
        expect(basicMove(cs('88'), up('A'), true, true)).toBe('split');
        expect(basicMove(cs('TT'), up('6'), true, true)).toBe('stand');
        expect(basicMove(cs('99'), up('7'), true, true)).toBe('stand');
        expect(basicMove(cs('99'), up('8'), true, true)).toBe('split');
        expect(basicMove(cs('55'), up('6'), true, true)).toBe('double');
        expect(basicMove(cs('44'), up('5'), true, true)).toBe('split');
        expect(basicMove(cs('44'), up('8'), true, true)).toBe('hit');
        expect(basicMove(cs('88'), up('T'), true, false)).toBe('hit');   // can't split: plays 16
    });
    it('bet what they can afford, under the limit', () => {
        const rng = seededRng(4);
        for (let k = 0; k < 50; k++) {
            const b = botBet(rng, 3000, 2000);
            expect(b).toBeGreaterThanOrEqual(1);
            expect(b).toBeLessThanOrEqual(2000);
        }
        expect(botBet(rng, 50, 1000)).toBe(50);
        expect(botBet(rng, 0, 1000)).toBe(0);
    });
});

describe('many rounds', () => {
    it('always comes back to betting, never goes below zero, and every cent is accounted for', () => {
        const rng = seededRng(11);
        const T = new Table({ max: 50_000, rng });
        for (let i = 0; i < 5; i++) T.sitDown(i, 'p' + i, 'P' + i, 20_000 + i * 1000, i >= 3);
        let now = 0, rounds = 0;
        for (let step = 0; step < 20_000 && rounds < 300; step++) {
            if (T.ph === 'bet') {
                const before = T.seats.reduce((a, s) => a + (s?.stack ?? 0), 0);
                T.seats.forEach((S, i) => { if (S && S.stack >= 1) T.placeBet(i, botBet(rng, S.stack, T.max), now); });
                if (T.ph === 'bet') { now = T.dl; T.tick(now); }
                // play it out with basic strategy (and now and then something silly)
                for (let k = 0; k < 200 && phase(T) !== 'settle'; k++) {
                    const c = T.current();
                    if (c) {
                        const m = rng() < 0.15 ? (['hit', 'stand', 'double', 'split'] as const)[Math.floor(rng() * 4)]! : basicMove(c.h.c, T.dealer[0]!, T.can(c.i, 'double'), T.can(c.i, 'split'));
                        if (!T.move(c.i, m, now)) T.move(c.i, 'stand', now);
                    } else { now = Math.max(now, T.dl); T.tick(now); }
                }
                expect(T.ph).toBe('settle');
                const after = T.seats.reduce((a, s) => a + (s?.stack ?? 0), 0);
                let net = 0;
                for (const S of T.seats) for (const h of S?.hands ?? []) {
                    expect(h.r).toBeDefined();
                    net += (h.w ?? 0) - h.b;
                    expect(h.c.length).toBeGreaterThanOrEqual(2);
                }
                expect(after - before).toBe(net);
                for (const S of T.seats) expect(S!.stack).toBeGreaterThanOrEqual(0);
                now = T.dl; T.tick(now);
                rounds++;
                // broke humans get a top-up so the table keeps going
                for (const S of T.seats) if (S && !S.bot && S.stack < 100) S.stack = 20_000;
            }
        }
        expect(rounds).toBe(300);
    });
});

describe('the dealer\'s tutorial', () => {
    /** run the lesson to its end, a step at a time on its own clock; returns the time it ended */
    function lessonOut(T: Table, now: number): number {
        for (let k = 0; k < 40 && tutOn(T.tut); k++) { now = Math.max(now, T.tut.dl); T.tick(now); }
        return now;
    }

    it('alone: Teach me starts it in the betting, and the table waits until it\'s over', () => {
        const T = table(1);
        expect(T.tutVote(0, 'want', 0)).toBe(true);
        expect(T.tut.due).toBe(true);
        expect(T.tick(10)).toBe(true);
        expect(tutOn(T.tut)).toBe(true);
        expect(T.tut.dl).toBe(10 + stepMs(LESSON[0]!));
        // no bets while it runs, and nothing is dealt however long it takes
        expect(T.betRoom(0)).toBe(0);
        expect(T.placeBet(0, 1000, 20)).toBe(false);
        expect(T.seats[0]!.stack).toBe(100_000);
        for (let t = 20; t < 30_000; t += 500) T.tick(t);
        expect(T.ph).toBe('bet');
        const end = lessonOut(T, 30_000);
        expect(tutOn(T.tut)).toBe(false);
        // the round goes on as before
        expect(T.placeBet(0, 1000, end)).toBe(true);
        expect(phase(T)).toBe('deal');
        expect(T.seats[0]!.stack).toBe(99_000);
    });

    it('mid-round it waits for the next betting; a bot never counts as a voter', () => {
        const T = table(1);
        T.sitDown(1, 'bot-1', 'Bot', 100_000, true);
        dealt(T, 'T7 98 2K');   // the dealer has no blackjack; my turn
        expect(T.tutVote(1, 'want', 0)).toBe(false);   // a bot
        T.tutVote(0, 'want', T.dl);
        expect(T.tut.due).toBe(true);
        T.tick(T.dl);
        expect(tutOn(T.tut)).toBe(false);              // still playing
        T.move(0, 'stand', T.dl);
        for (let k = 0; k < 10 && phase(T) !== 'bet'; k++) T.tick(T.dl);
        expect(phase(T)).toBe('bet');
        T.tick(1e6);
        expect(tutOn(T.tut)).toBe(true);               // the next betting: it starts
    });

    it('the betting countdown stands still, then comes back; bets already down stay', () => {
        const T = table(2);
        expect(T.placeBet(0, 500, 0)).toBe(true);
        expect(T.dl).toBe(TIMES.bet);
        T.tutVote(0, 'want', 1000);
        T.tutVote(1, 'want', 1000);
        T.tick(2000);
        expect(tutOn(T.tut)).toBe(true);
        expect(T.dl).toBe(0);
        expect(T.tut.hold).toBe(TIMES.bet - 2000);
        expect(T.seats[0]!.bet).toBe(500);
        expect(T.placeBet(1, 500, 3000)).toBe(false);
        // the second player stands up during it: nobody is dealt in until it ends
        T.leave(1, 4000);
        expect(phase(T)).toBe('bet');
        const end = lessonOut(T, 5000);
        // only people who'd bet are left: the cards come out right away
        expect(phase(T)).toBe('deal');
        expect(T.seats[0]!.stack).toBe(100_000 - 500);
        expect(end).toBeGreaterThan(5000);
    });

    it('two players: the countdown comes back no shorter than a few seconds', () => {
        const T = table(2);
        T.placeBet(0, 500, 0);
        T.tutVote(0, 'want', TIMES.bet - 100);
        T.tutVote(1, 'want', TIMES.bet - 100);
        T.tick(TIMES.bet - 50);
        expect(T.tut.hold).toBe(50);
        T.tutVote(0, 'stop', 20_000);
        expect(tutOn(T.tut)).toBe(true);               // one of two: not a majority
        T.tutVote(1, 'stop', 20_000);
        expect(tutOn(T.tut)).toBe(false);
        expect(T.dl).toBe(20_000 + RESUME_MS);
        T.tick(20_000 + RESUME_MS);
        expect(phase(T)).toBe('deal');                 // the other player didn't bet in time: dealt without them
    });

    it('a new sim carries on with the lesson', () => {
        const T = table(1);
        T.tutVote(0, 'want', 0);
        T.tick(0);
        T.tutVote(0, 'next', 100);
        const p = JSON.parse(JSON.stringify(T.pub()));
        expect(isPub(p)).toBe(true);
        expect(isPub({ ...p, tut: null })).toBe(false);
        const U = Table.fromPub(p, seededRng(4));
        expect(U.tut).toEqual(T.tut);
        expect(U.placeBet(0, 100, 200)).toBe(false);
    });
});
