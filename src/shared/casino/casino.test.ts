import { describe, expect, it } from 'vitest';
import { BINS, binChance, drop, RISKS, ROWS, rtp as plinkoRtp } from './plinko';
import { count, EDGE, has, layout, MAX_MINES, MIN_MINES, MINES_MAX, MINES_MAX_WIN, mult, multShown, payOf, survive, TILES } from './mines';
import { lineWin, payOf as slotPayOf, PAY3, rtp as slotRtp, spin, STRIP, STRIP_LEN, symAt, SYMBOLS } from './slots';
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
        expect(slotPayOf(1, 1)).toBe(1);
        expect(slotPayOf(1, 3)).toBe(3);
        expect(slotPayOf(33, 1)).toBe(33);
        expect(slotPayOf(7, 2000)).toBe(14000);
        expect(slotPayOf(3, 0.5)).toBe(1);
    });

    it('reads the line from where each reel stopped, wrapping round the strip', () => {
        expect(symAt(STRIP_LEN - 1, 1)).toBe(STRIP[0]);
        expect(symAt(0, -1)).toBe(STRIP[STRIP_LEN - 1]);
        const s = spin(100, seededRng(4));
        expect(s.line).toEqual(s.stops.map((x) => symAt(x, 0)));
        expect(s.pay).toBe(slotPayOf(100, s.win.mult));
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

describe('Wobble Mines', () => {
    it('pays back 99% (as Plinko does) whatever you do: every mine count, cashing out after any number of gems', () => {
        for (let n = MIN_MINES; n <= MAX_MINES; n++) {
            for (let k = 1; k <= TILES - n; k++) {
                expect(survive(n, k) * mult(n, k)).toBeCloseTo(EDGE, 10);
                // rounded down to the cent, a CR 10 bet never pays back more than the edge
                expect(survive(n, k) * payOf(1000, n, k) / 1000).toBeLessThanOrEqual(EDGE + 1e-9);
            }
        }
    });

    it('pays nothing before the first gem, and more with every gem', () => {
        expect(payOf(100, 3, 0)).toBe(0);
        for (let n = MIN_MINES; n <= MAX_MINES; n++)
            for (let k = 2; k <= TILES - n; k++) expect(mult(n, k)).toBeGreaterThan(mult(n, k - 1));
        expect(mult(24, 1)).toBeCloseTo(EDGE * 25, 10);
        expect(mult(1, 24)).toBeCloseTo(EDGE * 25, 10);
        expect(multShown(1, 1)).toBe(1.03);
    });

    it('caps what one round can pay', () => {
        expect(payOf(MINES_MAX, 12, 13)).toBe(MINES_MAX_WIN);
    });

    it('hides exactly the mines asked for', () => {
        const rng = seededRng(3);
        for (let n = MIN_MINES; n <= MAX_MINES; n++) {
            const m = layout(n, rng);
            expect(count(m)).toBe(n);
            expect(m >>> 0).toBeLessThan(2 ** TILES);
        }
    });

    it('a simulated player who cashes out after 3 gems with 5 mines gets about 99% back', () => {
        const rng = seededRng(11);
        let bet = 0, back = 0;
        for (let r = 0; r < 200_000; r++) {
            const m = layout(5, rng);
            bet += 100;
            const order = layout(3, rng);   // three random tiles to pick
            let ok = true;
            for (let t = 0; t < TILES; t++) if (has(order, t) && has(m, t)) ok = false;
            if (ok) back += payOf(100, 5, 3);
        }
        expect(back / bet).toBeGreaterThan(EDGE - 0.02);
        expect(back / bet).toBeLessThan(EDGE + 0.02);
    });
});

describe('admin rigs on the machines', () => {
    it('rigSpin lands three of the symbol, or a spin that pays nothing, on real stops', async () => {
        const { SYMBOLS, PAY3, STRIP_LEN, rigSpin, symAt } = await import('./slots');
        const rng = (() => { let s = 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
        for (const sym of SYMBOLS) {
            const s = rigSpin(100, sym, rng);
            expect(s.line).toEqual([sym, sym, sym]);
            expect(s.pay).toBe(100 * PAY3[sym]);
            for (const st of s.stops) { expect(st).toBeGreaterThanOrEqual(0); expect(st).toBeLessThan(STRIP_LEN); expect(symAt(st, 0)).toBe(sym); }
        }
        for (let k = 0; k < 50; k++) expect(rigSpin(100, 'lose', rng).pay).toBe(0);
    });

    it('rigDrop lands in the bin, on a path that adds up to it', async () => {
        const { BINS, ROWS, rigDrop } = await import('./plinko');
        const rng = (() => { let s = 3; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
        for (let bin = 0; bin <= ROWS; bin++) {
            const d = rigDrop(1000, 'high', bin, rng);
            expect(d.bin).toBe(bin);
            expect(d.path).toHaveLength(ROWS);
            expect(d.path.reduce((a, b) => a + b, 0)).toBe(bin);
            expect(d.pay).toBe(Math.floor(1000 * BINS.high[bin]! + 1e-9));
        }
    });
});
