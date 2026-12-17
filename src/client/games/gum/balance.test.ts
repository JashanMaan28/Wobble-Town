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
            // (a lucky secret can take it past a few hundred, and levels and enchants are on top of that)
            expect(r.coinMult).toBeLessThan(2000);
            // (a Big Lungs enchant can put the puff a little ahead)
            expect(r.puffMult).toBeLessThan(r.coinMult * 1.5);
        }
    });

    it('shinies, rainbows and cosmics are prizes, not shortcuts', () => {
        // a player five times as lucky with them as anyone can be is a little quicker, never a lot
        [7, 99, 2024].forEach((seed, i) => {
            const lucky = simulate({ hours: 40, seed, variantBoost: 5 }), base = runs[i]!;
            expect(lucky.w2Top).toBeGreaterThan(base.w2Top * 0.7);
            // (it can even be a little slower: a lucky new pet starts again at level 0, and its enchant is still to roll)
            expect(lucky.w2Top).toBeLessThan(base.w2Top * 1.4);
            expect(lucky.coinMult).toBeLessThan(2000);
        });
    });

    it('the luck pass and ten at a time help, without breaking the pace', () => {
        const base = runs[0]!, rich = simulate({ hours: 40, seed: 7, luck: true, perOpen: 10, hatchSecs: 1.5 });
        expect(rich.w2Top).toBeLessThan(base.w2Top * 1.05);
        expect(rich.w2Top).toBeGreaterThan(base.w2Top * 0.5);
    });

    // World 3: fifteen more islands, and the long one
    const long = [7, 99, 2024].map((seed) => simulate({ hours: 160, seed }));

    it('World 3 opens after a few more rebirths at the top of World 2', () => {
        for (const r of long) {
            expect(r.w3In).toBeGreaterThan(r.w2Top);
            expect(r.w3In - r.w2Top).toBeGreaterThan(1);
            expect(r.w3In).toBeLessThan(30);
        }
    });

    it('World 3 takes days of play, far longer than World 2, but it can be done', () => {
        for (const r of long) {
            expect(r.w3Top - r.w3In).toBeGreaterThan(5 * (r.w2Top - r.w2In));
            expect(r.w3Top - r.w3In).toBeGreaterThan(50);
            expect(r.w3Top).toBeLessThan(150);
        }
    });

    it('pets level up as they go, and reach the top levels only near the end', () => {
        for (const [i, r] of runs.entries()) {
            // after 40 hours they are well along, not done
            expect(Math.max(...r.levels)).toBeGreaterThan(20);
            expect(Math.max(...r.levels)).toBeLessThan(80);
            expect(Math.max(...long[i]!.levels)).toBeGreaterThan(Math.max(...r.levels));
        }
    });

    it('gems come steadily, and go on enchants', () => {
        for (const r of runs) {
            expect(r.gems).toBeGreaterThan(1000);
            expect(r.enchants).toBeGreaterThan(5);
        }
    });

    it('levels and enchants are worth having, without making the old worlds a sprint', () => {
        [7, 99, 2024].forEach((seed, i) => {
            const old = simulate({ hours: 40, seed, noLevels: true }), now = runs[i]!;
            expect(now.w2Top).toBeLessThan(old.w2Top);
            // the old worlds keep about the pace they had before there were levels and gems
            expect(now.w1Top).toBeGreaterThan(2.5);
            expect(now.w2Top - now.w2In).toBeGreaterThan(5);
        });
    });

    it('a player far luckier than anyone can be still has a long World 3', () => {
        [7, 99, 2024].forEach((seed, i) => {
            const lucky = simulate({ hours: 160, seed, variantBoost: 5 }), base = long[i]!;
            expect(lucky.w3Top - lucky.w3In).toBeGreaterThan(30);
            expect(lucky.w3Top).toBeLessThan(base.w3Top * 1.4);
        });
    });
});
