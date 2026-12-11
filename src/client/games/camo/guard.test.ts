// The sim's check on a seeker's tag: the cooldown, and no tagging right after teleporting.
import { describe, expect, it } from 'vitest';
import { MISS_CD, TAG_CD } from './constants';
import { JUMP_BAN, TagGuard } from './guard';

/** seeker 0 walks along x at `speed` studs/s, a state every 80 ms, from t0 for `ms` */
function walk(g: TagGuard, t0: number, ms: number, speed: number, x0 = 0): number {
    let x = x0;
    for (let t = t0; t <= t0 + ms; t += 80) { g.seen(0, t, x, 0); x += speed * 0.08; }
    return x;
}

describe('tag guard', () => {
    it('lets an honest seeker tag at the cooldown', () => {
        const g = new TagGuard();
        walk(g, 0, 3000, 16);
        expect(g.canTag(0, 3000)).toBe(true);
        g.tagged(0, 3000);
        expect(g.canTag(0, 3000 + TAG_CD * 1000)).toBe(true);
    });

    it('rejects tags faster than the cooldown', () => {
        const g = new TagGuard();
        expect(g.canTag(0, 1000)).toBe(true);
        g.tagged(0, 1000);
        expect(g.canTag(0, 1050)).toBe(false);
        expect(g.canTag(0, 1200)).toBe(false);
    });

    it('makes a miss cost its full wait', () => {
        const g = new TagGuard();
        g.missed(0, 1000);
        expect(g.canTag(0, 1000 + TAG_CD * 1000)).toBe(false);
        expect(g.canTag(0, 1000 + MISS_CD * 1000)).toBe(true);
    });

    it('takes bunched states (a laggy link) as honest', () => {
        const g = new TagGuard();
        let x = 0;
        // five states 80 ms apart in the sender's time arrive at once, then a pause
        for (let k = 0; k < 10; k++) { for (let j = 0; j < 5; j++) { g.seen(0, k * 400, x, 0); x += 16 * 0.08; } }
        expect(g.canTag(0, 4000)).toBe(true);
    });

    it('rejects a tag straight after a teleport', () => {
        const g = new TagGuard();
        const x = walk(g, 0, 2000, 16);
        g.seen(0, 2080, x + 150, 0);   // across the map in one frame
        expect(g.canTag(0, 2100)).toBe(false);
        expect(g.canTag(0, 2080 + JUMP_BAN)).toBe(true);
    });

    it('forgets old positions at a new round', () => {
        const g = new TagGuard();
        walk(g, 0, 500, 16);
        g.reset();
        g.seen(0, 600, 300, 300);
        expect(g.canTag(0, 700)).toBe(true);
    });
});
