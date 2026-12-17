import { describe, expect, it } from 'vitest';
import { FEATURED_PER_WEEK, LB_SEASON_DAYS, featuredFor, ordinal, prizeFor, untilText, lbSeasonEnd, lbSeasonOf, lbSeasonStart, weeklyPool, weeklyStat } from './weekly';
import { LB_KEYS } from './api';
import { DAY_MS } from './reward';

describe('weekly featured boards', () => {
    it('a season is 3 days, 00:00 UTC to 00:00 UTC, and one started on 2026-12-17', () => {
        expect(LB_SEASON_DAYS).toBe(3);
        const start = Date.UTC(2026, 11, 17), last = Date.UTC(2026, 11, 19, 23, 59);
        expect(lbSeasonOf(start)).toBe(lbSeasonOf(last));
        expect(lbSeasonOf(start - 1)).toBe(lbSeasonOf(start) - 1);
        expect(lbSeasonStart(lbSeasonOf(last))).toBe(start);
        expect(lbSeasonEnd(lbSeasonOf(start))).toBe(start + 3 * DAY_MS);
        expect(lbSeasonOf(Date.UTC(2026, 11, 20))).toBe(lbSeasonOf(start) + 1);
        // every season is exactly 3 days, whatever the date
        for (let s = lbSeasonOf(Date.UTC(2025, 0, 1)); s < lbSeasonOf(Date.UTC(2028, 0, 1)); s += 37) {
            expect(lbSeasonEnd(s) - lbSeasonStart(s)).toBe(3 * DAY_MS);
            expect(lbSeasonOf(lbSeasonStart(s))).toBe(s);
            expect(lbSeasonOf(lbSeasonEnd(s) - 1)).toBe(s);
        }
    });

    it('season numbers come after the week numbers the boards used before, so they never clash', () => {
        // the last week the boards ran weekly (Monday 2026-12-14) was week 2972: every season since is far past it
        const oldWeek = Math.floor((Date.UTC(2026, 11, 14) / DAY_MS + 3) / 7);
        expect(oldWeek).toBe(2972);
        expect(lbSeasonOf(Date.UTC(2026, 11, 17))).toBeGreaterThan(oldWeek + 1);
    });

    it('feature three games a week that count something, and get round to all of them', () => {
        const pool = weeklyPool();
        expect(pool).not.toContain('wilds');
        expect(pool).not.toContain('wings');
        expect(pool).not.toContain('blackjack');
        expect(pool).toContain('gum');
        const seen = new Set<string>();
        for (let w = 3000; w < 3000 + Math.ceil(pool.length / FEATURED_PER_WEEK); w++) {
            const f = featuredFor(w);
            expect(new Set(f).size).toBe(FEATURED_PER_WEEK);
            f.forEach((g) => seen.add(g));
        }
        expect(seen.size).toBe(pool.length);
        expect(featuredFor(3000, new Set(['kart', 'soccer']))).not.toContain('kart');
        expect(weeklyStat('gum')).toEqual({ k: 'gum_eggs', unit: 'Eggs opened' });
        expect(weeklyStat('kart')).toEqual({ k: 'w_kart', unit: 'Wins' });
    });

    it('prizes: 500, 300, 200, 100, 50, then 5', () => {
        expect([1, 2, 3, 4, 5, 6, 40].map(prizeFor)).toEqual([500, 300, 200, 100, 50, 5, 5]);
        expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
        expect(untilText(2 * DAY_MS + 3 * 3_600_000 + 60_000)).toBe('2d 3h');
        expect(untilText(5 * 60_000)).toBe('5m');
    });

    it('no leaderboards for games that are off, or wins boards for games without winners', () => {
        for (const k of ['w_wings', 'w_brawl', 'w_strike', 'w_gum', 'w_wilds', 'w_blackjack']) expect(LB_KEYS).not.toContain(k);
        for (const k of ['wobux', 'wins', 'w_kart', 'w_tower', 'gum_eggs']) expect(LB_KEYS).toContain(k);
    });
});
