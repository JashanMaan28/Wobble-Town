// The sim only counts a finish claim that holds up: a player of this round, no faster than the tower allows, no later
// than the climb has lasted, and last seen up on the roof.
import { describe, expect, it } from 'vitest';
import { CLOCK_SLACK, TOP_SLACK, finishClaimOk, minClimb, nextRound } from './rules';

const r = nextRound(null, 7, 0, 480); // the climb starts at r.at
const base = { player: true, n: r.n, sections: 12, top: 340, y: 340 as number | null };
const at = (s: number) => r.at + s * 1000;

describe('finish claims', () => {
    it('counts an honest finish', () => {
        expect(finishClaimOk(r, { ...base, t: 95.3, now: at(95.5) })).toBe(true);
        // a claim a little ahead of my clock (theirs runs slightly fast)
        expect(finishClaimOk(r, { ...base, t: 96, now: at(95) })).toBe(true);
        expect(finishClaimOk(r, { ...base, t: minClimb(12), now: at(60), y: 340 - TOP_SLACK })).toBe(true);
    });

    it('rejects a time faster than the tower can be climbed', () => {
        expect(finishClaimOk(r, { ...base, t: 0, now: at(60) })).toBe(false);
        expect(finishClaimOk(r, { ...base, t: minClimb(12) - 0.1, now: at(60) })).toBe(false);
    });

    it('rejects a time later than the climb has lasted', () => {
        expect(finishClaimOk(r, { ...base, t: 60 + CLOCK_SLACK + 1, now: at(60) })).toBe(false);
        expect(finishClaimOk(r, { ...base, t: 1e9, now: at(60) })).toBe(false);
        expect(finishClaimOk(r, { ...base, t: NaN, now: at(60) })).toBe(false);
    });

    it('rejects watchers, strangers and other rounds', () => {
        expect(finishClaimOk(r, { ...base, t: 50, now: at(60), player: false })).toBe(false);
        expect(finishClaimOk(r, { ...base, t: 50, now: at(60), n: r.n + 1 })).toBe(false);
    });

    it('waits until the claimant has been seen on the roof', () => {
        expect(finishClaimOk(r, { ...base, t: 50, now: at(60), y: null })).toBe(false);
        expect(finishClaimOk(r, { ...base, t: 50, now: at(60), y: 12 })).toBe(false);
        expect(finishClaimOk(r, { ...base, t: 50, now: at(60), y: 339.9 })).toBe(true);
    });
});
