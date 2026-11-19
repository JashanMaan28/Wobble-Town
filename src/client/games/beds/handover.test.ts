// A character's states start coming from someone else: the sim left, and a bot now runs on another screen whose
// clock (performance.now() on that page) has nothing to do with the old one. Real players open the game minutes
// apart, so the new clock can be far behind the old one or far ahead. The character must keep following the new states.
import { describe, expect, it } from 'vitest';
import { emptyState, InterpBuffer } from './netcode';

const GAP = 50;
/** n states from `from`, its clock starting at `t0`, arriving here from our time `r0`; x goes up by 1 a state from x0 */
function feed(b: InterpBuffer, from: string, t0: number, r0: number, x0: number, n: number): void {
    for (let k = 0; k < n; k++) b.push(from, t0 + k * GAP, r0 + k * GAP, { ...emptyState(), x: x0 + k });
}
/** where the character is drawn at our time `now` */
function drawnAt(b: InterpBuffer, now: number): number {
    const out = emptyState();
    expect(b.sample(now, out)).toBe(true);
    return out.x;
}

describe('a new sender takes over a character (the sim changed)', () => {
    for (const [name, tA, tB] of [['the new clock is far behind', 600_000, 1_000], ['the new clock is far ahead', 1_000, 600_000]] as const) {
        it(name + ': the character follows the new states within a few hundred ms', () => {
            const b = new InterpBuffer();
            feed(b, 'A', tA, 1_000, 0, 20);                  // A runs it: x 0..19, the last at our 1950
            expect(drawnAt(b, 1_950)).toBeGreaterThan(14);
            // B takes over where A left off (x 20, 21, ...), from our 2000
            feed(b, 'B', tB, 2_000, 20, 6);                   // 250 ms of B's states
            expect(drawnAt(b, 2_250)).toBeGreaterThan(20.5);  // already moving on B's states
            feed(b, 'B', tB + 6 * GAP, 2_300, 26, 14);        // and on: x up to 39 at our 2950
            const x = drawnAt(b, 2_950);
            expect(x).toBeGreaterThan(30);
            expect(x).toBeLessThanOrEqual(39 + 1e-6);
            // smooth from frame to frame while it follows B
            let last = drawnAt(b, 2_400);
            for (let now = 2_416; now <= 2_950; now += 16) { const v = drawnAt(b, now); expect(v).toBeGreaterThanOrEqual(last - 1e-6); expect(v - last).toBeLessThan(1); last = v; }
        });
    }

    it('the same sender whose clock went back (they reloaded) is followed again too', () => {
        const b = new InterpBuffer();
        feed(b, 'A', 600_000, 1_000, 0, 20);
        feed(b, 'A', 1_000, 2_000, 20, 20);
        expect(drawnAt(b, 2_950)).toBeGreaterThan(30);
    });

    it('a state that is only a little late is still put in its place, not taken for a new clock', () => {
        const b = new InterpBuffer();
        feed(b, 'A', 10_000, 1_000, 0, 10);
        b.push('A', 10_000 + 9 * GAP - 120, 1_460, { ...emptyState(), x: 50 });   // late, out of order: slots in before the newest
        expect(b.size).toBe(11);
    });
});
