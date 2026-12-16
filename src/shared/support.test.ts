import { describe, expect, it } from 'vitest';
import { FW_GAP_MS, GLOWS, PERKS, RANK_DEFS, fmtCents, isSupTag, levelOf, milestoneOf, nextRank, rankFor, sameTag, tagColors, tagFor } from './support';

describe('supporter ranks', () => {
    it('come from the total given: $3, $5 and $10', () => {
        expect(rankFor(0)).toBe(null);
        expect(rankFor(299)).toBe(null);
        expect(rankFor(300)).toBe('sparkler');
        expect(rankFor(499)).toBe('sparkler');
        expect(rankFor(500)).toBe('lantern');
        expect(rankFor(999)).toBe('lantern');
        expect(rankFor(1000)).toBe('beacon');
        expect(rankFor(25_000)).toBe('beacon');
    });

    it('say how far the next one is', () => {
        expect(nextRank(0)).toEqual({ r: 'sparkler', left: 300 });
        expect(nextRank(300)).toEqual({ r: 'lantern', left: 200 });
        expect(nextRank(700)).toEqual({ r: 'beacon', left: 300 });
        expect(nextRank(1000)).toBe(null);
    });

    it('Festival Star outranks every permanent rank while it lasts', () => {
        const now = 1_000_000;
        expect(levelOf(tagFor(300, now + 1, '', now))).toBe(4);
        expect(levelOf(tagFor(300, now - 1, '', now))).toBe(1);
        // a Star with nothing given otherwise still counts (their first month is $5, so they're a Lantern too)
        expect(tagFor(0, now + 1, '', now)).toEqual({ s: 1 });
        expect(tagFor(0, 0, '', now)).toBe(null);
    });

    it('glows only show from the level that unlocks them', () => {
        const now = 0;
        expect(tagFor(300, 0, 'coral', now)).toEqual({ r: 'sparkler' });            // Sparkler: no glows
        expect(tagFor(500, 0, 'coral', now)).toEqual({ r: 'lantern', g: 'coral' });
        expect(tagFor(500, 0, 'aurora', now)).toEqual({ r: 'lantern' });            // Beacon's
        expect(tagFor(1000, 0, 'aurora', now)).toEqual({ r: 'beacon', g: 'aurora' });
        expect(tagFor(1000, 0, 'gold', now)).toEqual({ r: 'beacon' });              // Festival Star's
        expect(tagFor(1000, 10, 'gold', now)).toEqual({ r: 'beacon', s: 1, g: 'gold' });
        expect(tagFor(1000, 0, 'nope', now)).toEqual({ r: 'beacon' });
        // and the colours drawn follow
        expect(tagColors({ r: 'lantern', g: 'coral' })!.bg).toBe(GLOWS.find(g => g.id === 'coral')!.col);
        expect(tagColors({ r: 'sparkler', g: 'coral' })!.bg).toBe(RANK_DEFS.sparkler.bg);
    });

    it('fireworks come quicker the higher the rank, and not at all without one', () => {
        expect(FW_GAP_MS[0]).toBe(Infinity);
        expect(FW_GAP_MS[1]).toBeGreaterThan(FW_GAP_MS[2]);
        expect(FW_GAP_MS[2]).toBeGreaterThan(FW_GAP_MS[3]);
        expect(FW_GAP_MS[3]).toBeGreaterThan(FW_GAP_MS[4]);
    });

    it('every rank lists perks, and none sell Wobux, credits or luck', () => {
        for (const r of ['sparkler', 'lantern', 'beacon', 'star'] as const) {
            expect(PERKS[r].length).toBeGreaterThanOrEqual(5);
            for (const p of PERKS[r]) expect(p.text).not.toMatch(/wobux|credit|luck|potion|boost/i);
        }
    });
});

describe('the New Server Fund', () => {
    it('reaches milestones at 25, 50, 75 and 100%', () => {
        expect(milestoneOf(0, 10_000)).toBe(0);
        expect(milestoneOf(2_499, 10_000)).toBe(0);
        expect(milestoneOf(2_500, 10_000)).toBe(0.25);
        expect(milestoneOf(7_600, 10_000)).toBe(0.75);
        expect(milestoneOf(10_000, 10_000)).toBe(1);
        expect(milestoneOf(50_000, 10_000)).toBe(1);
        expect(milestoneOf(100, 0)).toBe(0);
    });

    it('writes amounts the way people say them', () => {
        expect(fmtCents(300)).toBe('$3');
        expect(fmtCents(450)).toBe('$4.50');
        expect(fmtCents(10_000)).toBe('$100');
    });
});

describe('tags', () => {
    it('compare and check', () => {
        expect(sameTag({ r: 'lantern', g: 'coral' }, { r: 'lantern', g: 'coral' })).toBe(true);
        expect(sameTag({ r: 'lantern' }, { r: 'lantern', s: 1 })).toBe(false);
        expect(sameTag(null, undefined)).toBe(true);
        expect(isSupTag({ r: 'beacon', s: 1 })).toBe(true);
        expect(isSupTag({ r: 'diamond' })).toBe(false);
        expect(isSupTag(null)).toBe(false);
    });
});
