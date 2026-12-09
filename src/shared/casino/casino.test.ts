import { describe, expect, it } from 'vitest';
import { BINS, binChance, drop, RISKS, ROWS, rtp as plinkoRtp } from './plinko';
import { lineWin, payOf, PAY3, rtp as slotRtp, spin, STRIP, STRIP_LEN, symAt, SYMBOLS } from './slots';
/** a small seeded generator (mulberry32), so the tests repeat */
function seededRng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

describe('Wobble Slots', () => {
    it('pays back about 95% over every stop', () => {
        const r = slotRtp();
        expect(r).toBeGreaterThan(0.93);
        expect(r).toBeLessThan(0.97);
    });

    it('has every symbol on the strip, the jelly once', () => {
        for (const s of SYMBOLS) expect(STRIP).toContain(s);
        expect(STRIP.filter((s) => s === 'wobble')).toHaveLength(1);
        expect(STRIP_LEN).toBe(STRIP.length);
    });

    it('pays three of a kind, cherries from the left and two jellies', () => {
        expect(lineWin(['seven', 'seven', 'seven']).mult).toBe(PAY3.seven);
        expect(lineWin(['wobble', 'wobble', 'wobble']).mult).toBe(PAY3.wobble);
        expect(lineWin(['cherry', 'cherry', 'bell']).mult).toBe(3);
        expect(lineWin(['cherry', 'bell', 'cherry']).mult).toBe(1);
        expect(lineWin(['bell', 'cherry', 'cherry']).mult).toBe(0);
        expect(lineWin(['wobble', 'bar', 'wobble']).mult).toBe(10);
        expect(lineWin(['bar', 'bell', 'seven']).kind).toBe('none');
    });

    it('rounds wins down to the cent', () => {
        expect(payOf(1, 1)).toBe(1);
        expect(payOf(1, 3)).toBe(3);
        expect(payOf(33, 1)).toBe(33);
        expect(payOf(7, 2000)).toBe(14000);
        expect(payOf(3, 0.5)).toBe(1);
    });

    it('reads the line from where each reel stopped, wrapping round the strip', () => {
        expect(symAt(STRIP_LEN - 1, 1)).toBe(STRIP[0]);
        expect(symAt(0, -1)).toBe(STRIP[STRIP_LEN - 1]);
        const s = spin(100, seededRng(4));
        expect(s.line).toEqual(s.stops.map((x) => symAt(x, 0)));
        expect(s.pay).toBe(payOf(100, s.win.mult));
    });
});

describe('Wobble Plinko', () => {
    it('has 13 bins, symmetrical, for 12 rows', () => {
        for (const r of RISKS) {
            expect(BINS[r]).toHaveLength(ROWS + 1);
            expect([...BINS[r]].reverse()).toEqual([...BINS[r]]);
        }
        expect(Array.from({ length: ROWS + 1 }, (_, k) => binChance(k)).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    });

    it('pays back between 95% and 100% at every risk', () => {
        for (const r of RISKS) {
            expect(plinkoRtp(r)).toBeGreaterThan(0.95);
            expect(plinkoRtp(r)).toBeLessThan(1);
        }
    });

    it('lands in the bin its path leads to', () => {
        const rng = seededRng(9);
        for (let i = 0; i < 50; i++) {
            const d = drop(250, 'mid', rng);
            expect(d.path).toHaveLength(ROWS);
            expect(d.bin).toBe(d.path.filter((x) => x === 1).length);
            expect(d.pay).toBe(Math.floor(250 * d.mult + 1e-9));
        }
    });
});
