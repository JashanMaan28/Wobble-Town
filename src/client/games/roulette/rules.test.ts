import { describe, expect, it } from 'vitest';
import {
    BETS, betDef, betName, callOf, checkAdd, colourOf, cornerKey, insideBet, isBetKey, lineKey, merged, PAYS, pocketOf, REDS, returnOf,
    scaled, settle, splitKey, straightKey, streetKey, TABLE_MAXES, totalOf, WHEEL, wins, type BetKind,
} from './rules';

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const kinds = (k: BetKind) => [...BETS.values()].filter((b) => b.kind === k);

describe('the wheel', () => {
    it('has every number once, in the European order', () => {
        expect(WHEEL).toHaveLength(37);
        expect([...WHEEL].sort((a, b) => a - b)).toEqual(range(0, 36));
        expect(WHEEL.slice(0, 10)).toEqual([0, 32, 15, 19, 4, 21, 2, 25, 17, 34]);
        expect(WHEEL.slice(-5)).toEqual([28, 12, 35, 3, 26]);
        expect(pocketOf(0)).toBe(0);
        expect(pocketOf(26)).toBe(36);
    });

    it('colours 18 red, 18 black and zero green', () => {
        expect(REDS.size).toBe(18);
        expect(colourOf(0)).toBe('green');
        expect(range(1, 36).filter((n) => colourOf(n) === 'red')).toEqual([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
        expect(range(1, 36).filter((n) => colourOf(n) === 'black')).toHaveLength(18);
    });

    it('alternates red and black round the wheel', () => {
        for (let i = 1; i < 36; i++) expect(colourOf(WHEEL[i]!)).not.toBe(colourOf(WHEEL[i + 1]!));
        expect(colourOf(WHEEL[1]!)).toBe('red');   // 32 is red, next to zero
    });
});

describe('the bets on the layout', () => {
    it('has the right number of each kind', () => {
        expect(kinds('straight')).toHaveLength(37);
        expect(kinds('split')).toHaveLength(24 + 33 + 3);
        expect(kinds('street')).toHaveLength(12 + 2);
        expect(kinds('corner')).toHaveLength(22 + 1);
        expect(kinds('line')).toHaveLength(11);
        expect(kinds('column')).toHaveLength(3);
        expect(kinds('dozen')).toHaveLength(3);
        for (const k of ['red', 'black', 'odd', 'even', 'low', 'high'] as const) expect(kinds(k)).toHaveLength(1);
    });

    it('names every bet by a key that leads back to it', () => {
        for (const [k, b] of BETS) { expect(b.key).toBe(k); expect(betDef(k)).toBe(b); expect(isBetKey(k)).toBe(true); }
        expect(isBetKey('n37')).toBe(false);
        expect(isBetKey('s1-3')).toBe(false);
        expect(isBetKey(17)).toBe(false);
    });

    it('covers the right numbers', () => {
        expect(betDef('n0')!.nums).toEqual([0]);
        expect(betDef('n17')!.nums).toEqual([17]);
        expect(betDef(splitKey(17, 16))!.nums).toEqual([16, 17]);
        expect(betDef(streetKey(13))!.nums).toEqual([13, 14, 15]);
        expect(betDef(cornerKey(17))!.nums).toEqual([17, 18, 20, 21]);
        expect(betDef(lineKey(31))!.nums).toEqual([31, 32, 33, 34, 35, 36]);
        expect(betDef('col1')!.nums).toEqual([1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34]);
        expect(betDef('col3')!.nums).toEqual(range(1, 12).map((k) => k * 3));
        expect(betDef('doz2')!.nums).toEqual(range(13, 24));
        expect(betDef('red')!.nums).toEqual([...REDS].sort((a, b) => a - b));
        expect(betDef('black')!.nums).toHaveLength(18);
        expect(betDef('odd')!.nums).toEqual(range(1, 36).filter((n) => n % 2));
        expect(betDef('even')!.nums).toEqual(range(1, 36).filter((n) => !(n % 2)));
        expect(betDef('low')!.nums).toEqual(range(1, 18));
        expect(betDef('high')!.nums).toEqual(range(19, 36));
        // no outside bet covers zero
        for (const b of BETS.values()) if (!['straight', 'split', 'street', 'corner'].includes(b.kind)) expect(b.nums).not.toContain(0);
    });

    it('takes every valid split and refuses the rest', () => {
        const good: [number, number][] = [[0, 1], [0, 2], [0, 3], [1, 2], [2, 3], [1, 4], [33, 36], [35, 36], [16, 17], [17, 20]];
        for (const [a, b] of good) expect(insideBet([a, b])?.kind).toBe('split');
        const bad: [number, number][] = [[3, 4], [6, 7], [0, 4], [1, 3], [1, 5], [34, 37], [36, 39], [5, 5], [12, 13]];
        for (const [a, b] of bad) expect(insideBet([a, b])).toBeNull();
        // every split is two neighbours on the layout
        for (const b of kinds('split')) {
            const [x, y] = b.nums as [number, number];
            if (x === 0) expect([1, 2, 3]).toContain(y);
            else expect(y - x === 3 || (y - x === 1 && x % 3 !== 0)).toBe(true);
        }
    });

    it('takes every valid street, corner and six line and refuses the rest', () => {
        for (let f = 1; f <= 34; f += 3) expect(insideBet([f, f + 1, f + 2])?.kind).toBe('street');
        expect(insideBet([0, 1, 2])?.kind).toBe('street');
        expect(insideBet([0, 2, 3])?.kind).toBe('street');
        expect(insideBet([2, 3, 4])).toBeNull();
        expect(insideBet([0, 1, 3])).toBeNull();
        for (let a = 1; a <= 32; a++) {
            const c = insideBet([a, a + 1, a + 3, a + 4]);
            if (a % 3 === 0) expect(c).toBeNull(); else expect(c?.kind).toBe('corner');
        }
        expect(insideBet([0, 1, 2, 3])?.kind).toBe('corner');
        expect(insideBet([33, 34, 36, 37])).toBeNull();
        for (let f = 1; f <= 31; f += 3) expect(insideBet(range(f, f + 5))?.kind).toBe('line');
        expect(insideBet(range(2, 7))).toBeNull();
        expect(insideBet(range(34, 39))).toBeNull();
        expect(insideBet([1, 2, 3, 4, 5])).toBeNull();
        expect(insideBet([])).toBeNull();
    });

    it('pays the right odds', () => {
        expect(PAYS).toEqual({ straight: 35, split: 17, street: 11, corner: 8, line: 5, column: 2, dozen: 2, red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1 });
        for (const b of BETS.values()) expect(b.pays).toBe(PAYS[b.kind]);
    });

    it('gives back 36 stakes over the 37 numbers on every bet (zero is the house edge)', () => {
        for (const b of BETS.values()) {
            let back = 0;
            for (let n = 0; n <= 36; n++) back += returnOf(b.key, 100, n);
            expect(back).toBe(36 * 100);
        }
    });
});

describe('what comes back', () => {
    it('gives the stake and the win, in cents', () => {
        expect(returnOf('n17', 1, 17)).toBe(36);
        expect(returnOf('n17', 1, 18)).toBe(0);
        expect(returnOf('n0', 250, 0)).toBe(9000);
        expect(returnOf(splitKey(16, 17), 100, 16)).toBe(1800);
        expect(returnOf(streetKey(1), 100, 3)).toBe(1200);
        expect(returnOf(cornerKey(1), 100, 5)).toBe(900);
        expect(returnOf(lineKey(1), 100, 6)).toBe(600);
        expect(returnOf('col2', 100, 5)).toBe(300);
        expect(returnOf('doz3', 7, 36)).toBe(21);
        expect(returnOf('red', 1, 1)).toBe(2);
        expect(returnOf('black', 1, 1)).toBe(0);
        expect(returnOf('odd', 50, 35)).toBe(100);
        expect(returnOf('even', 50, 35)).toBe(0);
        expect(returnOf('low', 99, 18)).toBe(198);
        expect(returnOf('high', 99, 19)).toBe(198);
        expect(returnOf('nope', 99, 19)).toBe(0);
        expect(returnOf('n5', 0, 5)).toBe(0);
    });

    it('loses every outside bet on zero (no la partage)', () => {
        for (const k of ['red', 'black', 'odd', 'even', 'low', 'high', 'col1', 'col2', 'col3', 'doz1', 'doz2', 'doz3']) {
            expect(returnOf(k, 1000, 0)).toBe(0);
            expect(wins(k, 0)).toBe(false);
        }
        expect(returnOf(splitKey(0, 2), 10, 0)).toBe(180);
        expect(returnOf('t0-1-2', 10, 0)).toBe(120);
        expect(returnOf('c0-1-2-3', 10, 0)).toBe(90);
    });

    it('settles a whole spread of bets', () => {
        const bets = { n17: 100, [splitKey(17, 20)]: 200, red: 500, black: 500, doz2: 300 };
        expect(totalOf(bets)).toBe(1600);
        // 17 is black, second dozen: 3600 + 3600 + 0 + 1000 + 900
        expect(settle(bets, 17)).toBe(3600 + 3600 + 1000 + 900);
        expect(settle(bets, 0)).toBe(0);
        expect(settle(bets, 20)).toBe(3600 + 1000 + 900);
        expect(settle({}, 5)).toBe(0);
    });
});

describe('the table limits', () => {
    it('takes a bet within the stack and the max', () => {
        expect(checkAdd({}, { n1: 1 }, 100, 10_000)).toBeNull();
        expect(checkAdd({ n1: 5000 }, { red: 5000 }, 5000, 10_000)).toBeNull();
    });

    it('refuses what it should', () => {
        expect(checkAdd({}, { n37: 1 }, 100, 10_000)).toBe('bad-bet');
        expect(checkAdd({}, { n1: 0 }, 100, 10_000)).toBe('bad-amount');
        expect(checkAdd({}, { n1: -5 }, 100, 10_000)).toBe('bad-amount');
        expect(checkAdd({}, { n1: 1.5 }, 100, 10_000)).toBe('bad-amount');
        expect(checkAdd({}, { n1: 101 }, 100, 10_000)).toBe('no-money');
        expect(checkAdd({}, { n1: 60, n2: 60 }, 100, 10_000)).toBe('no-money');
        expect(checkAdd({ n1: 9_000 }, { red: 1_001 }, 1e9, 10_000)).toBe('over-max');
        expect(checkAdd({ n1: 9_000 }, { red: 1_000 }, 1e9, 10_000)).toBeNull();
    });

    it('offers CR 100 to CR 100,000 table maximums', () => {
        expect(TABLE_MAXES).toEqual([10_000, 100_000, 1_000_000, 10_000_000]);
    });

    it('repeats and doubles last round', () => {
        const last = { n7: 150, red: 1000, bogus: 5 };
        expect(scaled(last, 1)).toEqual({ n7: 150, red: 1000 });
        expect(scaled(last, 2)).toEqual({ n7: 300, red: 2000 });
        expect(merged({ n7: 1 }, { n7: 2, n8: 3 })).toEqual({ n7: 3, n8: 3 });
    });
});

describe('words', () => {
    it('calls the number', () => {
        expect(callOf(17)).toBe('17, black!');
        expect(callOf(32)).toBe('32, red!');
        expect(callOf(0)).toBe('Zero, green!');
    });
    it('names the bets', () => {
        expect(betName(straightKey(5))).toBe('Straight 5');
        expect(betName(splitKey(16, 17))).toBe('Split 16/17');
        expect(betName(streetKey(4))).toBe('Street 4-6');
        expect(betName('t0-1-2')).toBe('Trio 0/1/2');
        expect(betName('c0-1-2-3')).toBe('First four 0-3');
        expect(betName(lineKey(7))).toBe('Six line 7-12');
        expect(betName('doz2')).toBe('2nd dozen');
        expect(betName('col3')).toBe('Column 3');
        expect(betName('low')).toBe('1 to 18');
        expect(betName('red')).toBe('Red');
    });
});
