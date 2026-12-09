import { describe, expect, it } from 'vitest';
import { FREE_MAX, SPEEDS, SPEED_PASS, allowedSpeed } from './speed';
import { SHOP } from '../../../shared/shop';

describe('match speed', () => {
    it('lets anyone pick 1x, 1.5x and 2x', () => {
        for (const v of [1, 1.5, 2]) expect(allowedSpeed(v, false)).toBe(v);
    });
    it('holds 3x to 5x back without the pass', () => {
        for (const v of [3, 4, 5]) expect(allowedSpeed(v, false)).toBe(FREE_MAX);
    });
    it('opens 3x to 5x with the pass', () => {
        for (const v of SPEEDS) expect(allowedSpeed(v, true)).toBe(v);
    });
    it('snaps odd values to a stop', () => {
        expect(allowedSpeed(1.4, true)).toBe(1.5);
        expect(allowedSpeed(99, true)).toBe(5);
        expect(allowedSpeed(0, false)).toBe(1);
    });
    it('sells the pass in the shop for 1000 Wobux', () => {
        expect(SHOP.get(SPEED_PASS)).toMatchObject({ slot: 'defpass', price: 1000 });
    });
});
