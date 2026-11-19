import { describe, expect, it } from 'vitest';
import { FixedStep } from './loop';

describe('the fixed-step clock', () => {
    it('runs one step a frame at 60 fps and keeps the leftover', () => {
        const l = new FixedStep(1 / 60, 6);
        let steps = 0;
        for (let i = 0; i < 60; i++) steps += l.advance(1 / 60);
        expect(steps).toBe(60);
    });

    it('runs about 60 steps a second at any frame rate', () => {
        for (const fps of [30, 75, 144, 240]) {
            const l = new FixedStep(1 / 60, 6);
            let steps = 0;
            for (let i = 0; i < fps * 2; i++) steps += l.advance(1 / fps);
            expect(Math.abs(steps - 120)).toBeLessThanOrEqual(1);
        }
    });

    it('gives the fraction between steps for drawing', () => {
        const l = new FixedStep(1 / 60, 6);
        expect(l.advance(1 / 120)).toBe(0);
        expect(l.alpha).toBeCloseTo(0.5);
        expect(l.advance(1 / 120)).toBe(1);
        expect(l.alpha).toBeCloseTo(0, 5);
    });

    it('caps catch-up after a long stall and drops the rest', () => {
        const l = new FixedStep(1 / 60, 6, 0.1);
        expect(l.advance(0.5)).toBe(6);
        expect(l.acc).toBe(0);
        expect(l.advance(1 / 60)).toBe(1);
    });
});
