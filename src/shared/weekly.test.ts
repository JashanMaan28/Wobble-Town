import { describe, expect, it } from 'vitest';
import { FEATURED_PER_WEEK, featuredFor, ordinal, prizeFor, untilText, weekEnd, weekOf, weekStart, weeklyPool, weeklyStat } from './weekly';
import { LB_KEYS } from './api';
import { DAY_MS } from './reward';

describe('weekly featured boards', () => {
    it('weeks start on Monday, 00:00 UTC', () => {
        const mon = Date.UTC(2026, 11, 14), sun = Date.UTC(2026, 11, 20, 23, 59);
        expect(new Date(mon).getUTCDay()).toBe(1);
        expect(weekOf(mon)).toBe(weekOf(sun));
        expect(weekOf(mon - 1)).toBe(weekOf(mon) - 1);
        expect(weekStart(weekOf(sun))).toBe(mon);
        expect(weekEnd(weekOf(mon))).toBe(mon + 7 * DAY_MS);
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
