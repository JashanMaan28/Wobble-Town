// A new sim rebuilds the table from the players' own reports of their cards. A report is only a player's word: the
// new sim's own cards stand, a report can't take them, two reports saying the same card are both dealt again, and
// only reports from around the takeover count. Honest reports still come through as they were.
import { describe, expect, it } from 'vitest';
import { seededRng } from '../../engine/math';
import { Table, TIMES, type SeatIn } from './rules';
import { rebuild, REPORT_EARLY_MS, Reports, trustedReports, type Report } from './takeover';

const humans: SeatIn[] = [
    { s: 0, id: 'a', nm: 'Ann', bot: false },
    { s: 1, id: 'b', nm: 'Ben', bot: false },
    { s: 2, id: 'c', nm: 'Cat', bot: false },
    { s: 3, id: 'd', nm: 'Dot', bot: false },
];

/** four people, dealt, seat 0 to play; with `plays`, seats 0 and 1 have put a card down */
function table(plays = false): Table {
    const T = new Table(humans, seededRng(11));
    T.start();
    T.step(TIMES.start + 0.01);
    T.step(TIMES.deal + 0.01);
    T.d.turn = 0;
    if (plays) { T.play(0, T.d.pl[0]!.hand.slice(0, 1)); T.play(1, T.d.pl[1]!.hand.slice(0, 1)); }
    T.flush();
    return T;
}
const reportOf = (T: Table, s: number): Report => ({ rd: T.d.rd, gid: T.d.gid, h: T.d.pl[s]!.hand.slice(), p: T.pileOf(s) });
const opts = (first: number) => ({ elapsed: 0, resultsFor: 15, gone: new Set<string>(), first });
const everyCardOnce = (N: Table) => {
    const all = [...N.players.flatMap((p) => p.hand), ...N.d.pile.flatMap((q) => q.cards)];
    expect(new Set(all).size).toBe(all.length);
};

describe('takeover reports (cheats)', () => {
    it('honest handover: every honest report stands, the new sim\'s too', () => {
        const T = table(true);
        const reps = new Map([[0, reportOf(T, 0)], [1, reportOf(T, 1)], [2, reportOf(T, 2)], [3, reportOf(T, 3)]]);
        const N = rebuild(T.pub(), reps, seededRng(3), opts(1));
        for (let s = 0; s < 4; s++) { expect(N.d.pl[s]!.hand).toEqual(T.d.pl[s]!.hand); expect(N.pileOf(s)).toEqual(T.pileOf(s)); }
        everyCardOnce(N);
    });

    it('the new sim\'s own hand stands, even when a report claiming it came in first', () => {
        const T = table();
        const cheat: Report = { ...reportOf(T, 0), h: T.d.pl[1]!.hand.slice() };
        // the cheat is first in arrival order; seat 1 is the new sim
        const N = rebuild(T.pub(), new Map([[0, cheat], [1, reportOf(T, 1)]]), seededRng(2), opts(1));
        expect(N.d.pl[1]!.hand).toEqual(T.d.pl[1]!.hand);
        expect(N.d.pl[0]!.hand).toHaveLength(T.d.pl[0]!.hand.length);
        expect(N.d.pl[0]!.hand.some((c) => T.d.pl[1]!.hand.includes(c))).toBe(false);
        everyCardOnce(N);
    });

    it('a report can\'t claim cards the new sim put on the pile', () => {
        const T = table(true);
        const pile1 = T.pileOf(1);
        const cheat: Report = { ...reportOf(T, 0), h: [...pile1, ...T.d.pl[0]!.hand.slice(1)] };
        expect(cheat.h).toHaveLength(T.d.pl[0]!.hand.length);
        expect([...trustedReports(T.pub(), new Map([[0, cheat], [1, reportOf(T, 1)]]), 1).keys()]).toEqual([1]);
    });

    it('two reports saying the same cards: both are dealt again, the others stand', () => {
        const T = table();
        const cheat: Report = { ...reportOf(T, 0), h: T.d.pl[2]!.hand.slice() };   // seat 0 says it has seat 2's cards
        const reps = new Map([[0, cheat], [1, reportOf(T, 1)], [2, reportOf(T, 2)], [3, reportOf(T, 3)]]);
        expect([...trustedReports(T.pub(), reps, 1).keys()].sort()).toEqual([1, 3]);
        const N = rebuild(T.pub(), reps, seededRng(5), opts(1));
        expect(N.d.pl[1]!.hand).toEqual(T.d.pl[1]!.hand);
        expect(N.d.pl[3]!.hand).toEqual(T.d.pl[3]!.hand);
        expect(N.d.pl[0]!.hand).toHaveLength(5);
        expect(N.d.pl[0]!.hand.slice().sort()).not.toEqual(T.d.pl[2]!.hand.slice().sort());
        everyCardOnce(N);
    });

    it('a report with the wrong count or another round is not believed', () => {
        const T = table();
        const more: Report = { ...reportOf(T, 0), h: [...T.d.pl[0]!.hand, ...T.d.pl[3]!.hand.slice(0, 1)] };
        const old: Report = { ...reportOf(T, 2), rd: T.d.rd - 1 };
        expect([...trustedReports(T.pub(), new Map([[0, more], [1, reportOf(T, 1)], [2, old]]), 1).keys()]).toEqual([1]);
    });

    it('only reports from around the takeover count, and they are gone after it', () => {
        const R = new Reports();
        const r: Report = { rd: 1, gid: 1, h: [], p: [] };
        R.put('early', r, 0);
        R.put('near', r, 10_000 - REPORT_EARLY_MS + 1);
        R.put('after', r, 12_000);
        expect([...R.fresh(10_000).keys()].sort()).toEqual(['after', 'near']);
        R.clear();
        expect(R.fresh(0).size).toBe(0);
    });
});
