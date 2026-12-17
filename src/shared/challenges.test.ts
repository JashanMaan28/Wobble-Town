import { describe, expect, it } from 'vitest';
import { CHALLENGE_GAMES, CHALLENGE_REWARD, MILESTONE_BONUS, SWEEP_BONUS, addStats, challengesFor, dayKey, describe as say, emptyProgress, isDone, parseProgress, payFor, prevDay, progressOf, rewardFor, streakNow, streakToday } from './challenges';
import { LB_KEYS, STAT_CAP } from './api';

const days = (from: string, n: number): string[] => Array.from({ length: n }, (_, i) => dayKey(Date.parse(from + 'T00:00:00Z') + i * 86_400_000));

describe('daily challenges', () => {
    it('gives three a day, the same for everyone, never two for the same game, never a casino table', () => {
        for (const day of days('2026-12-01', 60)) {
            const list = challengesFor(day);
            expect(list).toHaveLength(3);
            expect(challengesFor(day)).toEqual(list);
            const games = list.flatMap((c) => ('g' in c ? [c.g] : []));
            expect(new Set(games).size).toBe(games.length);
            for (const g of games) expect(CHALLENGE_GAMES).toContain(g);
            for (const c of list) { expect(c.n).toBeGreaterThan(0); expect(say(c).length).toBeGreaterThan(5); }
            // Wobble Gum has no winner, so it's never a win challenge
            expect(list.some((c) => c.k === 'win' && c.g === 'gum')).toBe(false);
        }
    });

    it('features every game within two weeks, and asks for different games every other day', () => {
        const ds = days('2026-12-09', 14);
        const featured = new Set(ds.flatMap((d) => challengesFor(d).flatMap((c) => ('g' in c ? [c.g] : []))));
        expect([...featured].sort()).toEqual([...CHALLENGE_GAMES].sort());
        expect(ds.filter((d) => challengesFor(d).some((c) => c.k === 'variety')).length).toBe(7);
    });

    it('counts progress from stats reports', () => {
        let p = emptyProgress();
        p = addStats(p, { p_kart: 1, w_kart: 1, wins: 1, mins: 3, junk: 5, p_nope: 1 });
        p = addStats(p, { p_soccer: 1, kills: 4 });
        p = addStats(p, { p_kart: 1, kills: -2 });
        expect(p).toEqual({ p: { kart: 2, soccer: 1 }, w: { kart: 1 }, wins: 1, kills: 4, mins: 3 });
        expect(progressOf({ k: 'variety', n: 3 }, p)).toBe(2);
        expect(isDone({ k: 'play', g: 'kart', n: 2 }, p)).toBe(true);
        expect(isDone({ k: 'win', g: 'soccer', n: 1 }, p)).toBe(false);
        expect(parseProgress(JSON.stringify(p))).toEqual(p);
        expect(parseProgress('{"p":{"kart":"x","zz":3},"wins":-1}')).toEqual(emptyProgress());
        expect(parseProgress('not json')).toEqual(emptyProgress());
    });

    it('pays 50 a challenge, more for a streak, and bonuses for a sweep and every 7th day', () => {
        expect(rewardFor(1)).toBe(CHALLENGE_REWARD);
        expect(CHALLENGE_REWARD).toBe(50);
        expect(rewardFor(2)).toBe(60);
        expect(rewardFor(6)).toBe(100);
        expect(rewardFor(40)).toBe(100);
        expect(payFor(1, 0, 3, 1, true).n).toBe(50);
        expect(payFor(0, 0, 3, 1, true).n).toBe(0);
        expect(payFor(1, 2, 3, 1, false)).toEqual({ n: 50 + SWEEP_BONUS, lines: [{ why: 'Challenge complete', n: 50 }, { why: 'All of today\'s challenges', n: SWEEP_BONUS }] });
        expect(payFor(1, 0, 3, 7, true).n).toBe(rewardFor(7) + MILESTONE_BONUS);
        expect(payFor(1, 1, 3, 7, false).n).toBe(rewardFor(7));   // the milestone only comes with the day's first
    });

    it('keeps a streak going day after day and breaks it after a missed day', () => {
        const d = '2026-12-09';
        expect(prevDay(d)).toBe('2026-12-08');
        expect(prevDay('2027-01-01')).toBe('2026-12-31');
        expect(streakToday(d, '2026-12-08', 4)).toBe(5);
        expect(streakToday(d, d, 5)).toBe(5);
        expect(streakToday(d, '2026-12-07', 4)).toBe(1);
        expect(streakNow(d, '2026-12-08', 4)).toBe(4);
        expect(streakNow(d, '2026-12-07', 4)).toBe(0);
    });

    it('keeps the played-match stats off the leaderboards', () => {
        expect(STAT_CAP.p_kart).toBe(1);
        expect(LB_KEYS.some((k) => k.startsWith('p_'))).toBe(false);
        expect(LB_KEYS).toContain('w_kart');
    });
});
