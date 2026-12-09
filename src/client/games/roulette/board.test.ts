import { describe, expect, it } from 'vitest';
import { BOARD_H, BOARD_W, BOXES, hitTest, spotOf, spread } from './board';
import { BETS, betDef } from './rules';

describe('the layout', () => {
    it('has a spot for every bet, and a click on that spot is that bet', () => {
        for (const k of BETS.keys()) {
            const p = spotOf(k);
            expect(p, k).not.toBeNull();
            expect(p!.u).toBeGreaterThanOrEqual(0); expect(p!.u).toBeLessThanOrEqual(BOARD_W);
            expect(p!.v).toBeGreaterThanOrEqual(0); expect(p!.v).toBeLessThanOrEqual(BOARD_H);
            expect(hitTest(p!.u, p!.v), k).toBe(k);
        }
    });

    it('gives every bet its own spot', () => {
        const seen = new Map<string, string>();
        for (const k of BETS.keys()) {
            const p = spotOf(k)!, id = `${p.u.toFixed(3)},${p.v.toFixed(3)}`;
            expect(seen.get(id), `${k} and ${seen.get(id)}`).toBeUndefined();
            seen.set(id, k);
        }
    });

    it('reads clicks inside a number as straight up, near lines as splits, corners and streets', () => {
        expect(hitTest(1.5, 2.5)).toBe('n1');
        expect(hitTest(1.5, 0.5)).toBe('n3');
        expect(hitTest(12.5, 0.5)).toBe('n36');
        expect(hitTest(0.4, 1.0)).toBe('n0');
        expect(hitTest(1.5, 2.05)).toBe('s1-2');
        expect(hitTest(1.5, 1.9)).toBe('s1-2');
        expect(hitTest(2.1, 2.5)).toBe('s1-4');
        expect(hitTest(0.9, 2.5)).toBe('s0-1');
        expect(hitTest(1.1, 0.5)).toBe('s0-3');
        expect(hitTest(2.05, 1.95)).toBe('c1-2-4-5');
        expect(hitTest(12.1, 1.1)).toBe('c32-33-35-36');
        expect(hitTest(1.5, 2.9)).toBe('t1-2-3');
        expect(hitTest(1.5, 3.1)).toBe('t1-2-3');
        expect(hitTest(2.02, 3.05)).toBe('l1-2-3-4-5-6');
        expect(hitTest(1.0, 2.0)).toBe('t0-1-2');
        expect(hitTest(1.0, 1.0)).toBe('t0-2-3');
        expect(hitTest(1.0, 3.0)).toBe('c0-1-2-3');
        // the line against the 2:1 boxes and the far edge are no bets of their own
        expect(hitTest(12.9, 0.5)).toBe('n36');
        expect(hitTest(1.5, 0.05)).toBe('n3');
    });

    it('reads the outside boxes', () => {
        expect(hitTest(13.5, 0.5)).toBe('col3');
        expect(hitTest(13.5, 2.9)).toBe('col1');
        expect(hitTest(2, 3.5)).toBe('doz1');
        expect(hitTest(12.9, 3.5)).toBe('doz3');
        expect(hitTest(1.2, 4.2)).toBe('low');
        expect(hitTest(4, 4.2)).toBe('even');
        expect(hitTest(6, 4.2)).toBe('red');
        expect(hitTest(8, 4.2)).toBe('black');
        expect(hitTest(10, 4.2)).toBe('odd');
        expect(hitTest(12.9, 4.4)).toBe('high');
    });

    it('is nothing off the layout', () => {
        expect(hitTest(-1, 1)).toBeNull();
        expect(hitTest(0.5, 4)).toBeNull();
        expect(hitTest(13.5, 4)).toBeNull();
        expect(hitTest(15, 1)).toBeNull();
        expect(hitTest(5, 5)).toBeNull();
        expect(hitTest(NaN, 1)).toBeNull();
    });

    it('prints every box once, the numbers in their colours', () => {
        expect(BOXES).toHaveLength(37 + 3 + 3 + 6);
        for (const b of BOXES) {
            expect(betDef(b.key), b.key).not.toBeNull();
            const mid = hitTest((b.u0 + b.u1) / 2, (b.v0 + b.v1) / 2);
            expect(mid).toBe(b.key);
        }
        expect(BOXES.find((b) => b.key === 'n32')!.tone).toBe('red');
        expect(BOXES.find((b) => b.key === 'n33')!.tone).toBe('black');
    });

    it('spreads piles of several players round the spot', () => {
        expect(spread(0, 1)).toEqual({ u: 0, v: 0 });
        const ps = [0, 1, 2].map((k) => spread(k, 3));
        for (const p of ps) expect(Math.hypot(p.u, p.v)).toBeCloseTo(0.2);
        expect(ps[0]).not.toEqual(ps[1]);
    });
});
