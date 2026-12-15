import { describe, expect, it } from 'vitest';
import { TIER_ORDER } from '../../../shared/rng/auras';
import type { RollResult } from '../../../shared/rng/roll';
import { QUIPS, quipFor, quipOf } from './quips';

const roll = (x: Partial<RollResult> = {}): RollResult => ({ a: 'fizz', luck: 1, k: 1, ...x });

describe('the line under a roll', () => {
    it('has a few for every tier, and RNGesus turns up', () => {
        for (const t of TIER_ORDER) expect(QUIPS[t].length).toBeGreaterThanOrEqual(5);
        expect(Object.values(QUIPS).flat()).toContain('Blessed by RNGesus!');
    });

    it('never says the same thing twice in a row', () => {
        for (const t of TIER_ORDER) {
            let was = '';
            for (let i = 0; i < 40; i++) { const { line } = quipFor(roll(), t); expect(line).not.toBe(was); was = line; }
        }
    });

    it('adds one extra line for the best thing about the roll', () => {
        expect(quipFor(roll(), 'rare').extra).toBeNull();
        expect(quipFor(roll({ drop: 'rng_halo', first: true, star: true }), 'rare').extra).toMatch(/loot|cosmetic|drip/);
        expect(quipFor(roll({ first: true, bonus: true }), 'rare').extra).toMatch(/new|first/i);
        // (a first Common isn't worth a line)
        expect(quipFor(roll({ first: true }), 'common').extra).toBeNull();
        expect(quipFor(roll({ bonus: true }), 'epic').extra).toMatch(/bonus|seven/i);
    });

    it('gives the roll bar and the moment the same line for the same roll', () => {
        const r = roll();
        expect(quipOf(r, 'legendary')).toBe(quipOf(r, 'legendary'));
    });
});
