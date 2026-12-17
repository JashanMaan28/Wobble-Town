import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCKS, FW_GAP_MS, GLOWS, LOCKABLE, aRank, cleanLocks, lockedText, needFor, rankOfLevel, PERKS, RANK_DEFS, clock12, dayLabel, fmtCents, isClock, isDay, isSupTag, levelOf, milestoneOf, nextRank, rankFor, sameTag, tagColors, tagFor, ticketCents } from './support';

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

    it('MVP+ outranks every permanent rank while it lasts', () => {
        const now = 1_000_000;
        expect(levelOf(tagFor(300, now + 1, '', now))).toBe(4);
        expect(levelOf(tagFor(300, now - 1, '', now))).toBe(1);
        // a Star with nothing given otherwise still counts (their first month is $5, so they're a VIP+ too)
        expect(tagFor(0, now + 1, '', now)).toEqual({ s: 1 });
        expect(tagFor(0, 0, '', now)).toBe(null);
    });

    it('glows only show from the level that unlocks them', () => {
        const now = 0;
        expect(tagFor(300, 0, 'coral', now)).toEqual({ r: 'sparkler' });            // VIP: no glows
        expect(tagFor(500, 0, 'coral', now)).toEqual({ r: 'lantern', g: 'coral' });
        expect(tagFor(500, 0, 'aurora', now)).toEqual({ r: 'lantern' });            // MVP's
        expect(tagFor(1000, 0, 'aurora', now)).toEqual({ r: 'beacon', g: 'aurora' });
        expect(tagFor(1000, 0, 'gold', now)).toEqual({ r: 'beacon' });              // MVP+'s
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

    // the supporter pass track pays Wobux (the owner's call), but nothing money-backed ever gives casino chips or luck
    it('every rank lists perks, and none sell casino chips, credits or luck', () => {
        for (const r of ['sparkler', 'lantern', 'beacon', 'star'] as const) {
            expect(PERKS[r].length).toBeGreaterThanOrEqual(5);
            for (const p of PERKS[r]) expect(p.text).not.toMatch(/chip|credit|casino|luck|potion/i);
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

describe('support tickets', () => {
    it('ask for what is still to go to a rank, and nothing for one you have', () => {
        expect(ticketCents('sparkler', 0, 0)).toBe(300);
        expect(ticketCents('lantern', 0, 0)).toBe(500);
        expect(ticketCents('lantern', 0, 300)).toBe(200);   // a VIP moving up brings the difference
        expect(ticketCents('beacon', 0, 950)).toBe(100);     // never less than a dollar
        expect(ticketCents('sparkler', 0, 300)).toBe(null);
        expect(ticketCents('lantern', 0, 1000)).toBe(null);
    });

    it('MVP+ is its price per month, from 1 to 3', () => {
        expect(ticketCents('star', 1, 5000)).toBe(500);
        expect(ticketCents('star', 3, 0)).toBe(1500);
        expect(ticketCents('star', 9, 0)).toBe(1500);
        expect(ticketCents('star', 0, 0)).toBe(500);
    });

    it('read times and days the way people say them', () => {
        expect(clock12('00:05')).toBe('12:05 am');
        expect(clock12('12:10')).toBe('12:10 pm');
        expect(clock12('15:30')).toBe('3:30 pm');
        expect(dayLabel('2026-12-18')).toBe('Fri, Dec 18');
        expect(isDay('2026-12-18')).toBe(true);
        expect(isDay('12/18/2026')).toBe(false);
        expect(isClock('09:45')).toBe(true);
        expect(isClock('24:00')).toBe(false);
        expect(isClock('9:45')).toBe(false);
    });
});

describe('rank names', () => {
    it('are VIP, VIP+, MVP and MVP+, each with the word that goes in front', () => {
        expect([RANK_DEFS.sparkler.name, RANK_DEFS.lantern.name, RANK_DEFS.beacon.name, RANK_DEFS.star.name]).toEqual(['VIP', 'VIP+', 'MVP', 'MVP+']);
        expect(['VIP', 'VIP+', 'MVP', 'MVP+', 'supporter'].map(aRank)).toEqual(['a VIP', 'a VIP+', 'an MVP', 'an MVP+', 'a supporter']);
    });
});

describe('supporter games', () => {
    it('a lock is a rank level; no lock (or nonsense) means everyone', () => {
        expect(needFor({ wilds: 1, defense: 2 }, 'wilds')).toBe(1);
        expect(needFor({ wilds: 1, defense: 2 }, 'defense')).toBe(2);
        expect(needFor({ wilds: 1, defense: 2 }, 'kart')).toBe(0);
        // nothing is locked to start with: Wobble Wilds and Wobble Defense are for everyone
        expect(DEFAULT_LOCKS).toEqual({});
        expect(needFor(null, 'wilds')).toBe(0);
        expect(needFor({ wilds: 9 as never }, 'wilds')).toBe(0);
    });

    it('says who can play', () => {
        expect(lockedText('wilds', 1)).toBe('Wobble Wilds is for VIP and up');
        expect(lockedText('defense', 4)).toMatch(/is for MVP\+$/);
        expect(rankOfLevel(3)).toBe('beacon');
    });

    it('cleans what comes in: only games that are on, only levels 1 to 4', () => {
        expect(cleanLocks({ wilds: 1, defense: '3', kart: 0, soccer: 7, nope: 2 })).toEqual({ wilds: 1, defense: 3 });
        expect(cleanLocks(null)).toEqual({});
        expect(LOCKABLE).toContain('wilds');
    });
});
