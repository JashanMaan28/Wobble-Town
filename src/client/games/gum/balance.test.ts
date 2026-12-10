import { describe, expect, it } from 'vitest';
import { simulate } from './balance';

// A sensible player, in fast-forward (balance.ts). Real players are slower than this one: it never falls off a
// cloud, never stops to look around, and always buys the right thing next. These ranges are the pace the game is
// tuned to; a change to the numbers that moves them should be a decision, not an accident.
describe('wobble gum pace', () => {
    const runs = [7, 99, 2024].map((seed) => simulate({ hours: 40, seed }));

    it('the first rebirth takes about an hour', () => {
        for (const r of runs) {
            const first = r.events.find((e) => e.what === 'rebirth 1')!;
            expect(first.t).toBeGreaterThan(0.75);
            expect(first.t).toBeLessThan(2);
        }
    });

    it('World 1 takes a few hours, and World 2 opens at the end of it', () => {
        for (const r of runs) {
            expect(r.w1Top).toBeGreaterThan(2.5);
            expect(r.w1Top).toBeLessThan(6);
            expect(r.w2In).toBeGreaterThanOrEqual(r.w1Top);
            expect(r.w2In).toBeLessThan(7);
        }
    });

    it('World 2 takes a good while longer', () => {
        for (const r of runs) {
            expect(r.w2Top - r.w2In).toBeGreaterThan(7);
            expect(r.w2Top).toBeLessThan(25);
        }
    });

    it('rebirths keep coming, but slower and slower', () => {
        for (const r of runs) {
            const at = r.events.filter((e) => e.what.startsWith('rebirth')).map((e) => e.t);
            expect(at.length).toBeGreaterThan(10);
            expect(at.length).toBeLessThan(30);
            const gap = (k: number): number => at[k]! - at[k - 1]!;
            expect(gap(at.length - 1)).toBeGreaterThan(gap(3));
        }
    });

    it('pets matter, but no pet makes the game trivial', () => {
        for (const r of runs) {
            expect(r.coinMult).toBeGreaterThan(5);
            // (a lucky secret can take it past a few hundred)
            expect(r.coinMult).toBeLessThan(1000);
            expect(r.puffMult).toBeLessThan(r.coinMult);
        }
    });

    it('shinies, rainbows and cosmics are prizes, not shortcuts', () => {
        // a player five times as lucky with them as anyone can be is a little quicker, never a lot
        [7, 99, 2024].forEach((seed, i) => {
            const lucky = simulate({ hours: 40, seed, variantBoost: 5 }), base = runs[i]!;
            expect(lucky.w2Top).toBeGreaterThan(base.w2Top * 0.7);
            expect(lucky.w2Top).toBeLessThanOrEqual(base.w2Top * 1.02);
            expect(lucky.coinMult).toBeLessThan(1000);
        });
    });

    it('the luck pass and ten at a time help, without breaking the pace', () => {
        const base = runs[0]!, rich = simulate({ hours: 40, seed: 7, luck: true, perOpen: 10, hatchSecs: 1.5 });
        expect(rich.w2Top).toBeLessThan(base.w2Top * 1.05);
        expect(rich.w2Top).toBeGreaterThan(base.w2Top * 0.5);
    });
});
