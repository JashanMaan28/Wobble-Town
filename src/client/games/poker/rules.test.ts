import { describe, expect, it } from 'vitest';
import { seededRng } from '../../engine/math';
import { DECK, RANK_CH, SUIT_CH, type Card } from '../casinokit/cards';
import { act, award, callOff, leave, legal, live, newTable, nextStreet, potsOf, rebuy, shownOf, sitDown, startHand, type Table } from './rules';

/** "As Kh 7d" -> cards */
const cs = (t: string): Card[] => t.trim().split(/\s+/).map((x) => SUIT_CH.indexOf(x[1]!) * 13 + RANK_CH.indexOf(x[0]!));

/** a table with players in the given seats (null = empty) */
function table(stacks: (number | null)[], sb = 5, bb = 10): Table {
    const T = newTable(sb, bb, stacks.length);
    stacks.forEach((st, i) => { if (st !== null) sitDown(T, i, { id: 'p' + i, nm: 'P' + i, bot: false, stack: st, sit: i + 1, buy: st }); });
    return T;
}
const rng = seededRng(1);
/** every cent at the table: stacks, and what's in the middle while a hand is on */
const chips = (T: Table) => {
    const mid = live(T);
    return T.seats.reduce((t, p) => t + (p ? p.stack + (mid ? p.in : 0) : 0), 0) + (mid ? T.dead.reduce((t, d) => t + d.in, 0) : 0);
};
const stacks = (T: Table) => T.seats.flatMap((p) => (p ? [p.stack] : []));

/** set everyone's cards and the board to come (after startHand) */
function rig(T: Table, holes: Record<number, string>, board: string): void {
    const used = new Set<Card>(), b = cs(board);
    for (const [s, h] of Object.entries(holes)) { T.seats[Number(s)]!.hole = cs(h); cs(h).forEach((c) => used.add(c)); }
    b.forEach((c) => used.add(c));
    const spare = Array.from({ length: DECK }, (_, c) => c).filter((c) => !used.has(c));
    // dealt in this order: burn, three flop cards, burn, turn, burn, river (deck.pop() takes from the end)
    const seq = [spare.pop()!, b[0]!, b[1]!, b[2]!, spare.pop()!, b[3]!, spare.pop()!, b[4]!];
    T.deck = [...spare, ...seq.reverse()];
}

/** deal the rest of the board with nobody betting, then pay */
function runOut(T: Table): void {
    while (T.ph === 'deal') nextStreet(T);
    expect(T.ph).toBe('show');
    award(T);
}

describe('button and blinds', () => {
    it('three or more: the small blind is left of the button, then the big blind, then the first to act', () => {
        const T = table([1000, null, 1000, null, 1000, null]);
        expect(startHand(T, rng)).toBe(true);
        expect([T.btn, T.sbS, T.bbS, T.turn]).toEqual([0, 2, 4, 0]);
        expect(T.seats[2]!.bet).toBe(5);
        expect(T.seats[4]!.bet).toBe(10);
        expect(T.seats[0]!.hole).toHaveLength(2);
        // the button moves one seat each hand, skipping empty chairs
        callOff(T);
        startHand(T, rng);
        expect([T.btn, T.sbS, T.bbS, T.turn]).toEqual([2, 4, 0, 2]);
    });

    it('heads-up: the button posts the small blind and acts first before the flop, last after it', () => {
        const T = table([1000, null, null, 1000, null, null]);
        startHand(T, rng);
        expect([T.btn, T.sbS, T.bbS, T.turn]).toEqual([0, 0, 3, 0]);
        expect(act(T, 0, { k: 'call' })).toBe(true);
        expect(T.turn).toBe(3);   // the big blind's option
        expect(act(T, 3, { k: 'check' })).toBe(true);
        expect(T.ph).toBe('deal');
        nextStreet(T);
        expect(T.board).toHaveLength(3);
        expect(T.turn).toBe(3);   // after the flop the big blind starts
    });

    it('skips busted players and needs two with chips', () => {
        const T = table([1000, 0, 1000, null, null, null]);
        startHand(T, rng);
        expect(T.seats[1]!.dealt).toBe(false);
        const U = table([1000, 0, null, null, null, null]);
        expect(startHand(U, rng)).toBe(false);
        expect(U.ph).toBe('wait');
    });

    it('a short big blind is all in, and the others still call the whole blind', () => {
        const T = table([1000, 1000, 4, null, null, null]);
        startHand(T, rng);
        expect(T.seats[2]!.allIn).toBe(true);
        expect(T.seats[2]!.bet).toBe(4);
        expect(legal(T, T.turn).toCall).toBe(10);
    });
});

describe('a betting round', () => {
    it('ends when everyone has matched the bet and had a turn, and the big blind gets an option', () => {
        const T = table([1000, 1000, 1000, null, null, null]);
        startHand(T, rng);   // button 0, sb 1, bb 2
        expect(T.turn).toBe(0);
        act(T, 0, { k: 'call' });
        act(T, 1, { k: 'call' });
        expect(T.turn).toBe(2);
        expect(legal(T, 2).canCheck).toBe(true);
        expect(legal(T, 2).canRaise).toBe(true);
        act(T, 2, { k: 'raise', to: 30 });
        expect(T.ph).toBe('bet');
        expect(T.turn).toBe(0);
        act(T, 0, { k: 'call' });
        act(T, 1, { k: 'fold' });
        expect(T.ph).toBe('deal');
        expect(T.pots).toEqual([{ a: 70, e: [0, 2] }]);
        nextStreet(T);
        expect(T.turn).toBe(2);   // first one still in left of the button
        act(T, 2, { k: 'check' });
        act(T, 0, { k: 'check' });
        expect(T.ph).toBe('deal');
        expect(T.st).toBe(1);
    });

    it('turns down what isn\'t allowed and changes nothing', () => {
        const T = table([1000, 1000, 1000, null, null, null]);
        startHand(T, rng);
        expect(act(T, 1, { k: 'call' })).toBe(false);   // not their turn
        expect(act(T, 0, { k: 'check' })).toBe(false);  // there's a bet
        expect(act(T, 0, { k: 'raise', to: 15 })).toBe(false);  // less than a min raise
        expect(T.turn).toBe(0);
        expect(T.seats[0]!.bet).toBe(0);
    });

    it('a timeout-style check when there is nothing to call is a check; a call of nothing is a check', () => {
        const T = table([1000, 1000, null, null, null, null]);
        startHand(T, rng);
        act(T, 0, { k: 'call' });
        expect(act(T, 1, { k: 'call' })).toBe(true);
        expect(T.seats[1]!.last).toBe('Check');
    });
});

describe('min-raise', () => {
    it('a raise is at least the last full raise; the next re-raise goes up by that much again', () => {
        const T = table([1000, 1000, 1000, 1000, null, null]);
        startHand(T, rng);   // btn 0, sb 1, bb 2, first 3
        expect(legal(T, 3).minTo).toBe(20);
        expect(act(T, 3, { k: 'raise', to: 19 })).toBe(false);
        expect(act(T, 3, { k: 'raise', to: 35 })).toBe(true);   // a raise of 25
        expect(legal(T, 0).minTo).toBe(60);
        expect(act(T, 0, { k: 'raise', to: 59 })).toBe(false);
        expect(act(T, 0, { k: 'raise', to: 100 })).toBe(true);  // a raise of 65
        expect(legal(T, 1).minTo).toBe(165);
    });

    it('all in for less than a min raise is allowed, but does not let those who already acted raise again', () => {
        const T = table([1000, 1000, 1000, 45, null, null]);
        startHand(T, rng);   // btn 0, sb 1, bb 2, first 3
        act(T, 3, { k: 'call' });               // 3 calls 10 (35 behind)
        act(T, 0, { k: 'raise', to: 30 });       // 0 raises by 20
        act(T, 1, { k: 'fold' });
        act(T, 2, { k: 'call' });
        expect(T.turn).toBe(3);
        expect(legal(T, 3).maxTo).toBe(45);
        act(T, 3, { k: 'allin' });               // to 45: only 15 more, less than the 20 raise
        expect(T.seats[3]!.allIn).toBe(true);
        expect(T.cur).toBe(45);
        expect(T.minR).toBe(20);
        // 0 and 2 already acted: call or fold only
        expect(T.turn).toBe(0);
        expect(legal(T, 0).canRaise).toBe(false);
        expect(act(T, 0, { k: 'raise', to: 100 })).toBe(false);
        act(T, 0, { k: 'call' });
        expect(legal(T, 2).canRaise).toBe(false);
        act(T, 2, { k: 'call' });
        expect(T.ph).toBe('deal');
    });

    it('a player who has not acted yet may still raise after a short all-in', () => {
        const T = table([1000, 1000, 1000, 18, null, null]);
        startHand(T, rng);   // first to act is 3
        act(T, 3, { k: 'allin' });   // to 18: a raise of 8, less than the 10 blind
        expect(T.cur).toBe(18);
        expect(T.minR).toBe(10);
        expect(legal(T, 0).canRaise).toBe(true);
        expect(legal(T, 0).minTo).toBe(28);
    });

    it('nobody may raise when everyone else is all in', () => {
        const T = table([1000, 50, null, null, null, null]);
        startHand(T, rng);   // btn 0 (sb), bb 1
        act(T, 0, { k: 'raise', to: 100 });
        act(T, 1, { k: 'allin' });   // 50: a call for less
        expect(T.ph).toBe('deal');
        expect(T.runout).toBe(true);
        // the 50 nobody called went back
        expect(T.seats[0]!.in).toBe(50);
        expect(T.seats[0]!.stack).toBe(950);
    });
});

describe('pots', () => {
    it('makes side pots for three all-ins of different sizes', () => {
        const pots = potsOf([{ in: 50, live: true, s: 0 }, { in: 100, live: true, s: 1 }, { in: 200, live: true, s: 2 }, { in: 200, live: true, s: 3 }, { in: 30, live: false, s: 4 }]);
        expect(pots).toEqual([{ a: 230, e: [0, 1, 2, 3] }, { a: 150, e: [1, 2, 3] }, { a: 200, e: [2, 3] }]);
    });

    it('three all-ins: the uncalled part goes back, each pot goes to the best hand that can win it', () => {
        const T = table([50, 100, 200, 300, null, null]);
        startHand(T, rng);   // btn 0, sb 1, bb 2, first 3
        rig(T, { 0: 'As Ad', 1: 'Ks Kd', 2: 'Qs Qd', 3: '7c 2h' }, '3c 8d 9h Jc 4s');
        act(T, 3, { k: 'allin' });
        act(T, 0, { k: 'allin' });
        act(T, 1, { k: 'allin' });
        act(T, 2, { k: 'allin' });
        expect(T.ph).toBe('deal');
        expect(T.runout).toBe(true);
        // seat 3 put in 300 but nobody had more than 200: 100 goes back
        expect(T.seats[3]!.stack).toBe(100);
        expect(T.pots).toEqual([{ a: 200, e: [0, 1, 2, 3] }, { a: 150, e: [1, 2, 3] }, { a: 200, e: [2, 3] }]);
        expect(shownOf(T).map((x) => x.s)).toEqual([0, 1, 2, 3]);
        runOut(T);
        expect(T.ph).toBe('done');
        expect(stacks(T)).toEqual([200, 150, 200, 100]);
        expect(T.seats[3]!.out).toBe(false);
        expect(T.seats[0]!.out).toBe(false);
        expect(T.wins.map((w) => [w.s, w.a, w.pot])).toEqual([[0, 200, 0], [1, 150, 1], [2, 200, 2]]);
    });

    it('a short stack can win the main pot while someone else wins the side pot', () => {
        const T = table([1000, 1000, 1000, 40, null, null]);
        startHand(T, rng);
        rig(T, { 0: 'Kc Kh', 1: '2c 7d', 2: 'Qc Qh', 3: 'Ac Ah' }, '3d 8s 9h Jd 4c');
        act(T, 3, { k: 'allin' });   // 40
        act(T, 0, { k: 'raise', to: 200 });
        act(T, 1, { k: 'fold' });
        act(T, 2, { k: 'call' });
        nextStreet(T);
        act(T, 2, { k: 'check' }); act(T, 0, { k: 'check' });
        nextStreet(T);
        act(T, 2, { k: 'check' }); act(T, 0, { k: 'check' });
        nextStreet(T);
        act(T, 2, { k: 'check' }); act(T, 0, { k: 'check' });
        expect(T.ph).toBe('show');
        award(T);
        // main pot: 40 x 3 + the small blind's 5 = 125 to the aces; side pot 160 x 2 = 320 to the kings
        expect(T.seats[3]!.stack).toBe(125);
        expect(T.seats[0]!.stack).toBe(1000 - 200 + 320);
        expect(T.seats[2]!.stack).toBe(800);
        expect(chips(T)).toBe(3040);
    });
});

describe('the end of a hand', () => {
    it('everyone folds: the last one takes the pot without showing, and the uncalled raise comes back', () => {
        const T = table([1000, 1000, 1000, null, null, null]);
        startHand(T, rng);   // btn 0, sb 1, bb 2
        act(T, 0, { k: 'raise', to: 50 });
        act(T, 1, { k: 'fold' });
        act(T, 2, { k: 'fold' });
        expect(T.ph).toBe('show');
        expect(T.seats[0]!.in).toBe(10);   // 40 of the 50 went back
        award(T);
        expect(T.wins).toEqual([{ s: 0, a: 25, pot: 0, h: '', cat: -1 }]);
        expect(shownOf(T)).toEqual([]);
        expect(stacks(T)).toEqual([1015, 995, 990]);
    });

    it('splits a pot evenly; the odd cent goes to the first winner left of the button', () => {
        const T = table([1000, 1000, 1000, null, null, null], 5, 10);
        startHand(T, rng);   // btn 0, sb 1, bb 2
        rig(T, { 0: '2c 3d', 1: '2h 3s', 2: '7c 8d' }, 'As Ks Qh Jd Tc');
        act(T, 0, { k: 'call' });
        act(T, 1, { k: 'fold' });   // 5 dead in the pot: 25 to share
        act(T, 2, { k: 'check' });
        for (let st = 1; st <= 3; st++) { nextStreet(T); act(T, 2, { k: 'check' }); act(T, 0, { k: 'check' }); }
        award(T);
        // both play the board's straight: 25 split 13 / 12, the extra cent to seat 2 (left of the button at 0)
        expect(T.wins.map((w) => [w.s, w.a])).toEqual([[2, 13], [0, 12]]);
        expect(T.wins[0]!.h).toBe('Straight');
        expect(chips(T)).toBe(3000);
    });

    it('the better kicker wins', () => {
        const T = table([1000, 1000, null, null, null, null]);
        startHand(T, rng);
        rig(T, { 0: 'Ah 9c', 1: 'Ad 8c' }, 'As 7d 4h 3c 2s');
        act(T, 0, { k: 'allin' }); act(T, 1, { k: 'call' });
        runOut(T);
        expect(T.wins.map((w) => w.s)).toEqual([0]);
        expect(T.seats[1]!.out).toBe(true);
        expect(T.seats[0]!.stack).toBe(2000);
    });

    it('a player who leaves mid-hand is folded, and their chips stay in the pot', () => {
        const T = table([1000, 1000, 1000, null, null, null]);
        startHand(T, rng);   // btn 0, sb 1, bb 2; turn 0
        act(T, 0, { k: 'raise', to: 40 });
        act(T, 1, { k: 'call' });
        leave(T, 1);   // not their turn
        expect(T.seats[1]).toBeNull();
        expect(T.turn).toBe(2);
        act(T, 2, { k: 'fold' });
        award(T);
        expect(T.seats[0]!.stack).toBe(1000 + 40 + 10);
    });

    it('when the player to act leaves, the turn moves on', () => {
        const T = table([1000, 1000, 1000, null, null, null]);
        startHand(T, rng);
        expect(T.turn).toBe(0);
        leave(T, 0);
        expect(T.turn).toBe(1);
        act(T, 1, { k: 'call' });
        act(T, 2, { k: 'check' });
        expect(T.ph).toBe('deal');
    });

    it('calling off gives everyone back what they put in', () => {
        const T = table([1000, 1000, 1000, null, null, null]);
        startHand(T, rng);
        act(T, 0, { k: 'raise', to: 300 });
        act(T, 1, { k: 'call' });
        callOff(T);
        expect(T.ph).toBe('wait');
        expect(stacks(T)).toEqual([1000, 1000, 1000]);
    });

    it('rebuy: a busted player gets a new stack and sitting number', () => {
        const T = table([1000, 0, 1000, null, null, null]);
        expect(T.seats[1]!.out).toBe(true);
        expect(rebuy(T, 1, 500, 99)).toBe(true);
        expect(T.seats[1]).toMatchObject({ stack: 500, sit: 99, out: false });
        expect(rebuy(T, 0, 500, 100)).toBe(false);   // still has chips
    });
});

describe('many random hands', () => {
    it('never makes or loses a cent, and always finishes', () => {
        const r = seededRng(42);
        const T = table([500, 1000, 250, 2000, 30, 777], 5, 10);
        for (let h = 0; h < 400; h++) {
            for (const [i, p] of T.seats.entries()) if (p && p.stack === 0) rebuy(T, i, 100 + ((r() * 900) | 0), 1000 + h * 10 + i);
            const total2 = chips(T);
            if (!startHand(T, r)) break;
            let guard = 0;
            while (T.ph !== 'done' && guard++ < 200) {
                if (T.ph === 'bet') {
                    const s = T.turn, L = legal(T, s), x = r();
                    if (x < 0.15 && !L.canCheck) act(T, s, { k: 'fold' });
                    else if (x < 0.3 && L.canRaise) act(T, s, { k: 'raise', to: L.minTo + Math.floor(r() * (L.maxTo - L.minTo + 1)) });
                    else if (x < 0.35 && L.canRaise) act(T, s, { k: 'allin' });
                    else expect(act(T, s, { k: L.canCheck ? 'check' : 'call' })).toBe(true);
                } else if (T.ph === 'deal') nextStreet(T);
                else if (T.ph === 'show') award(T);
                expect(chips(T)).toBe(total2);
            }
            expect(T.ph).toBe('done');
            expect(T.board.length === 5 || T.wins.every((w) => w.h === '')).toBe(true);
        }
        expect(T.hn).toBeGreaterThan(100);
    });
});
