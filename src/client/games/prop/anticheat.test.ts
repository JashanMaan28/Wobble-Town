// The sim doesn't take a player's word for a shot or a taunt: the fire rate, the blaster's reach and the taunt
// cooldown are enforced where the score is kept.
import { describe, expect, it } from 'vitest';
import { FIRE, POS_SLACK, RANGE, TAUNT_CD, makeEnt, shotPlausible, takeShot, takeTaunt, type PEnt } from './rules';

const ent = (seek: boolean): PEnt => makeEnt(1, { id: 'p1', name: 'P1', bot: false, user: 'p1', party: null, seek });
/** run every cooldown down by dt, as tick() does */
const wait = (e: PEnt, dt: number) => { e.fireCd -= dt; e.tauntCd -= dt; };

describe('the sim enforces the fire rate', () => {
    it('counts shots at the real rate, bunched pairs included', () => {
        const e = ent(true);
        for (let k = 0; k < 20; k++) { expect(takeShot(e)).toBe(true); wait(e, FIRE); }
        // two that arrive together after a hiccup still count
        expect(takeShot(e)).toBe(true);
        expect(takeShot(e)).toBe(true);
    });

    it('drops a flood of shots', () => {
        const e = ent(true);
        let ok = 0;
        for (let k = 0; k < 100; k++) { if (takeShot(e)) ok++; wait(e, 0.01); }
        // 1 s of flooding is worth about 1 / FIRE shots, not 100
        expect(ok).toBeLessThanOrEqual(Math.ceil(1 / FIRE) + 2);
    });
});

describe('a hit must fit where the sim sees everyone', () => {
    const shooter = [0, 0, 0] as const, from = [1, 4, 2.5] as const;
    it('takes an honest hit', () => {
        expect(shotPlausible({ shooter, target: [0, 0, 40], size: 4, from, end: [0.5, 2, 38.5] })).toBe(true);
        expect(shotPlausible({ shooter, target: [0, 0, RANGE - 3], size: 4, from, end: [0, 2, RANGE - 4] })).toBe(true);
    });

    it('rejects a hit on a hider across the map', () => {
        expect(shotPlausible({ shooter, target: [0, 0, 400], size: 4, from, end: [0, 2, 399] })).toBe(false);
        // the shot claims to start next to the hider
        expect(shotPlausible({ shooter, target: [0, 0, 400], size: 4, from: [0, 4, 395], end: [0, 2, 399] })).toBe(false);
    });

    it('rejects a hit that ends nowhere near the hider', () => {
        expect(shotPlausible({ shooter, target: [0, 0, 40], size: 4, from, end: [30, 2, 10] })).toBe(false);
    });

    it('allows for lag but not much more', () => {
        expect(shotPlausible({ shooter, target: [0, 0, 40], size: 4, from: [POS_SLACK - 1, 4, 0], end: [0, 2, 39] })).toBe(true);
        expect(shotPlausible({ shooter, target: [0, 0, 40], size: 4, from: [POS_SLACK + 1, 4, 0], end: [0, 2, 39] })).toBe(false);
    });
});

describe('taunts score once per cooldown', () => {
    it('ignores a spammed taunt and takes the next one on time', () => {
        const e = ent(false);
        expect(takeTaunt(e, false)).toBe(true);
        expect(takeTaunt(e, false)).toBe(false);
        wait(e, 5);
        expect(takeTaunt(e, false)).toBe(false);
        wait(e, TAUNT_CD - 5 - 0.5);   // a little early (it was sent on time)
        expect(takeTaunt(e, false)).toBe(true);
    });

    it('lets auto taunts through (they never score)', () => {
        const e = ent(false);
        expect(takeTaunt(e, false)).toBe(true);
        expect(takeTaunt(e, true)).toBe(true);
    });
});
