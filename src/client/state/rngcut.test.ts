import { describe, expect, it } from 'vitest';
import { TIERS, TIER_ORDER, tierRank } from '../../shared/rng/auras';
import { cutPlan, stepAt } from './rngcut';

describe('a rare roll\'s moment', () => {
    it('has none for Common and Uncommon, and one for every tier from Rare up', () => {
        expect(cutPlan('common')).toBeNull();
        expect(cutPlan('uncommon')).toBeNull();
        for (const t of TIER_ORDER.slice(2)) expect(cutPlan(t)).not.toBeNull();
    });

    it('gets longer and darker the rarer it is, and leaves time to read the name', () => {
        let ms = 0, dark = 0;
        for (const t of TIER_ORDER.slice(2)) {
            const p = cutPlan(t)!;
            expect(p.ms).toBeGreaterThan(ms);
            expect(p.dark).toBeGreaterThanOrEqual(dark);
            expect(p.ms - p.burst).toBeGreaterThanOrEqual(2500);
            ms = p.ms; dark = p.dark;
        }
    });

    it('climbs through the tiers in order, slowing as it goes, and stops on its own', () => {
        for (const t of TIER_ORDER.slice(2)) {
            const p = cutPlan(t)!;
            expect(p.steps.map((s) => s.tier)).toEqual(TIER_ORDER.slice(0, tierRank(t) + 1));
            for (let i = 1; i < p.steps.length; i++) expect(p.steps[i]!.t).toBeGreaterThan(p.steps[i - 1]!.t);
            expect(p.burst).toBeGreaterThan(p.steps.at(-1)!.t);
            expect(stepAt(p, 0)).toBe(-1);
            expect(stepAt(p, p.burst)).toBe(p.steps.length - 1);
        }
    });

    it('sputters for Celestial and Divine, goes black and cracks for Impossible, and swings the camera from Mythic', () => {
        expect(cutPlan('legendary')!.fizzle).toBeNull();
        expect(cutPlan('celestial')!.fizzle).not.toBeNull();
        expect(cutPlan('divine')!.fizzle).not.toBeNull();
        const imp = cutPlan('impossible')!;
        expect(imp.blackout).not.toBeNull();
        expect(imp.blackout![1]).toBeLessThan(imp.burst);
        // the orb only ever shows Divine: its own colour comes with the burst
        expect(imp.steps.at(-2)!.tier).toBe('divine');
        expect(imp.steps.at(-2)!.t).toBeLessThan(imp.blackout![0]);
        expect(TIER_ORDER.filter((t) => cutPlan(t)?.orbit)).toEqual(['mythic', 'celestial', 'divine', 'impossible']);
        expect(TIERS.impossible.cut).toBe(5);
    });
});
