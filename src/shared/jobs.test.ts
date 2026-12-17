import { describe, expect, it } from 'vitest';
import { JOB_SPOTS, townSpot } from './jobs';

/** a seeded random, so the test is the same every run */
function seeded(seed: number): () => number {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

const PLAZA = { x: 28, z: 130 }, RING = { outer: 108, walk: 116 };

describe('town spots (where a Wobux rain drops coins all over town)', () => {
    it('every spot is on open ground: a plaza path, the ring road\'s sidewalk, or by a landmark', () => {
        const rnd = seeded(7), landmarks = JOB_SPOTS.courier;
        for (let i = 0; i < 5000; i++) {
            const p = townSpot(rnd), dx = p.x - PLAZA.x, dz = p.z - PLAZA.z, d = Math.hypot(dx, dz);
            const onPath = d >= 33 && d <= 77 && Math.min(Math.abs(dx), Math.abs(dz)) <= 2.6;
            const onWalk = d >= RING.outer + 1.4 && d <= RING.walk - 1.4;
            const byLandmark = landmarks.some((s) => Math.hypot(p.x - s.x, p.z - s.z) <= s.r + 0.1);
            expect(onPath || onWalk || byLandmark, `${p.x}, ${p.z}`).toBe(true);
        }
    });

    it('spreads all over town: every way round the ring road, and out to the far landmarks', () => {
        const rnd = seeded(11), quarters = new Set<number>();
        let far = 0;
        for (let i = 0; i < 2000; i++) {
            const p = townSpot(rnd), d = Math.hypot(p.x - PLAZA.x, p.z - PLAZA.z);
            if (d > RING.outer) quarters.add(Math.floor(((Math.atan2(p.z - PLAZA.z, p.x - PLAZA.x) + Math.PI) / (Math.PI * 2)) * 8));
            if (d > 130) far++;   // past the ring road: the Soccer Arcade, the Kart line, the Community Center...
        }
        expect(quarters.size).toBe(8);
        expect(far).toBeGreaterThan(100);
    });
});
