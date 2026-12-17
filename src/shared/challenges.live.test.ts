import { describe, expect, it } from 'vitest';
import { CHALLENGE_GAMES, challengesFor, dayKey } from './challenges';
import { GAMES, hasWins, isLive, type GameId } from './games';

const days = (from: string, n: number): string[] => Array.from({ length: n }, (_, i) => dayKey(Date.parse(from + 'T00:00:00Z') + i * 86_400_000));

describe('daily challenges only ask for what can be done', () => {
    it('only feature games that are on, and never a casino table', () => {
        for (const g of CHALLENGE_GAMES) expect(isLive(g)).toBe(true);
        for (const g of ['wings', 'brawl', 'strike', 'blackjack', 'poker', 'roulette'] as GameId[]) expect(CHALLENGE_GAMES).not.toContain(g);
        expect(CHALLENGE_GAMES).toContain('tower');
    });

    it('only ask for wins in games that report them', () => {
        expect(hasWins('gum')).toBe(false);
        expect(hasWins('wilds')).toBe(false);
        expect(hasWins('wings')).toBe(false);   // shelved
        expect(hasWins('kart')).toBe(true);
        for (const day of days('2026-12-01', 120)) {
            for (const c of challengesFor(day)) if (c.k === 'win') expect(GAMES[c.g].noWins).toBeFalsy();
        }
    });

    it('leave out games locked to a supporter rank, and still give two different games', () => {
        const skip = new Set<GameId>(['wilds', 'defense', 'kart']);
        for (const day of days('2026-12-01', 60)) {
            const list = challengesFor(day, skip);
            const games = list.flatMap((c) => ('g' in c ? [c.g] : []));
            expect(games).toHaveLength(2);
            expect(new Set(games).size).toBe(2);
            for (const g of games) expect(skip.has(g)).toBe(false);
        }
        // nearly everything locked: still two games, from all of them
        const most = new Set(CHALLENGE_GAMES.slice(1));
        const games = challengesFor('2026-12-10', most).flatMap((c) => ('g' in c ? [c.g] : []));
        expect(new Set(games).size).toBe(2);
    });
});
