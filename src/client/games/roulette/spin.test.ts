import { describe, expect, it } from 'vitest';
import { seededRng } from '../../engine/math';
import { ballAt, hitTimes, makeSpin, norm, numberAngle, pocketAngle, spinSecs, wheelAt, wheelSpeed, IDLE, type WheelState } from './spin';
import { WHEEL } from './rules';

const near = (a: number, b: number, eps = 1e-6) => Math.abs(norm(a - b)) < eps;

describe('the wheel', () => {
    it('idles round at a steady speed', () => {
        const w: WheelState = { a: 1, t: 1000, e: 0 };
        expect(wheelAt(w, 1000)).toBeCloseTo(1);
        expect(wheelAt(w, 3000)).toBeCloseTo(1 + IDLE * 2);
        expect(wheelSpeed(w, 5000)).toBeCloseTo(IDLE);
    });

    it('turns faster after a push, which dies away', () => {
        const w: WheelState = { a: 0, t: 0, e: 2 };
        expect(wheelSpeed(w, 0)).toBeCloseTo(IDLE + 2);
        expect(wheelSpeed(w, 20_000)).toBeLessThan(IDLE + 0.1);
        expect(wheelAt(w, 1000)).toBeGreaterThan(IDLE * 1 + 1.5);
    });

    it('puts the pockets clockwise in the wheel order', () => {
        expect(pocketAngle(0)).toBe(-0);
        expect(numberAngle(32)).toBeCloseTo(-Math.PI * 2 / 37);
        expect(numberAngle(WHEEL[36]!)).toBeCloseTo(-Math.PI * 2 * 36 / 37);
    });
});

describe('the ball', () => {
    it('always ends in the winning pocket', () => {
        const rnd = seededRng(7);
        for (let k = 0; k < 300; k++) {
            const n = k % 37, t = 1e12 + k * 12345.6;
            const w: WheelState = { a: rnd() * 50, t, e: 1.4 + rnd() * 1.2 };
            const sp = makeSpin(n, w, rnd);
            const end = t + spinSecs(sp) * 1000;
            const just = ballAt(sp, w, end - 0.5), done = ballAt(sp, w, end + 1);
            expect(near(just.a - wheelAt(w, end - 0.5), numberAngle(n), 1e-3)).toBe(true);
            expect(near(done.a - wheelAt(w, end + 1), numberAngle(n))).toBe(true);
            expect(done.part).toBe(2);
            expect(done.r).toBe(0);
            // and stays there, turning with the wheel
            const later = ballAt(sp, w, end + 60_000);
            expect(near(later.a - wheelAt(w, end + 60_000), numberAngle(n))).toBe(true);
        }
    });

    it('runs smoothly from the throw to the pocket (no jumps)', () => {
        const rnd = seededRng(3), t = 5e11;
        const w: WheelState = { a: 2, t, e: 2 };
        const sp = makeSpin(17, w, rnd);
        let last = ballAt(sp, w, t);
        expect(last.part).toBe(0);
        expect(last.r).toBe(1);
        expect(near(last.a, sp.b0)).toBe(true);
        for (let ms = 10; ms <= spinSecs(sp) * 1000 + 500; ms += 10) {
            const b = ballAt(sp, w, t + ms);
            expect(Math.abs(norm(b.a - last.a))).toBeLessThan(0.25);
            expect(Math.abs(b.r - last.r)).toBeLessThan(0.08);
            expect(b.h).toBeGreaterThanOrEqual(0);
            last = b;
        }
    });

    it('goes clockwise on the rim, against the wheel', () => {
        const rnd = seededRng(11), t = 0;
        const w: WheelState = { a: 0, t, e: 2 };
        const sp = makeSpin(5, w, rnd);
        const a = ballAt(sp, w, 1000).a, b = ballAt(sp, w, 1100).a;
        expect(norm(b - a)).toBeLessThan(0);
        expect(ballAt(sp, w, sp.td * 1000 + 1).part).toBe(1);
    });

    it('lasts 7 to 9 seconds, and clicks as it lands', () => {
        const rnd = seededRng(5);
        for (let k = 0; k < 50; k++) {
            const sp = makeSpin(k % 37, { a: 0, t: 0, e: 2 }, rnd);
            expect(spinSecs(sp)).toBeGreaterThanOrEqual(6.9);
            expect(spinSecs(sp)).toBeLessThanOrEqual(8.9);
            const h = hitTimes(sp);
            expect(h[0]).toBeGreaterThan(sp.td);
            expect(h[h.length - 1]).toBeCloseTo(spinSecs(sp));
        }
    });
});
