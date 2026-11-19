// A kart's updates start coming from someone else: the sim left, and a bot is now driven on another screen whose
// clock (performance.now() on that page) has nothing to do with the old one. Real players open the game minutes
// apart, so the new clock can be far behind the old one or far ahead. The kart must keep following, without a jump.
import { describe, expect, it } from 'vitest';
import { RemoteKart, type KartState } from './remote';

const SPEED = 60, HZ = 30, LAT = 0.05;
/** the kart really is here at our time `now` (s): driving +z */
const truth = (now: number) => SPEED * (now - 10);
const state = (t: number, z: number): KartState => ({ ridx: 1, t, x: 0, y: 0, z, h: 0, speed: SPEED, vx: 0, vz: SPEED, vy: 0, flags: 0, driftDir: 0, tier: 0, progress: z, lap: 0, idx: 0 });

/** A drives it from our time 10 to 11 on clock `tA`, then B from 11 to 12 on clock `tB`; every frame drawn at 60 Hz */
function run(tA: number, tB: number) {
    const rk = new RemoteKart();
    let next = 10, maxErrAfter = 0, maxStep = 0, last: number | null = null;
    for (let now = 10; now < 12; now += 1 / 60) {
        while (next + LAT <= now) {
            const [from, clock] = next < 11 ? ['A', tA + next - 10] : ['B', tB + next - 11];
            rk.push(state(clock, truth(next)), next + LAT, from);
            next += 1 / HZ;
        }
        if (!rk.last) continue;
        const z = rk.pose(now).z;
        if (now > 11.3) maxErrAfter = Math.max(maxErrAfter, Math.abs(z - truth(now)));
        if (last !== null && now > 10.5) maxStep = Math.max(maxStep, Math.abs(z - last));
        last = z;
    }
    return { maxErrAfter, maxStep, src: rk.last!.t };
}

describe('a new sender takes over a kart (the sim changed)', () => {
    for (const [name, tA, tB] of [['the new clock is far behind', 600, 1], ['the new clock is far ahead', 1, 600]] as const) {
        it(name + ': the kart follows the new updates, close to where it really is, with no jump', () => {
            const { maxErrAfter, maxStep, src } = run(tA, tB);
            expect(src).toBeGreaterThan(tB + 0.9);                  // B's updates were taken
            expect(maxErrAfter).toBeLessThan(SPEED * LAT + 1);      // 300 ms after the handover it is drawn where it is (less the one-way delay, which the game makes up with half the ping)
            expect(maxStep).toBeLessThan(SPEED / 60 * 2.5);         // and it never jumped on the way
        });
    }

    it('the same driver whose clock went back (they reloaded) is followed again too', () => {
        const rk = new RemoteKart();
        expect(rk.push(state(600, 0), 10, 'A')).toBe(true);
        expect(rk.push(state(600.1, 6), 10.1, 'A')).toBe(true);
        expect(rk.push(state(1, 12), 10.2, 'A')).toBe(true);
        expect(rk.last!.t).toBe(1);
        expect(rk.push(state(0.95, 11), 10.21, 'A')).toBe(false);   // a merely late one is still dropped
    });
});
