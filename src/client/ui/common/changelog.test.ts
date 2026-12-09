import { describe, expect, it } from 'vitest';
import { isGameId } from '../../../shared/games';
import { CHANGELOG, fmtDay, newGames } from './changelog';

describe('changelog', () => {
    it('is newest first, with real days, items and game ids', () => {
        expect(CHANGELOG.length).toBeGreaterThan(0);
        for (let i = 0; i < CHANGELOG.length; i++) {
            const e = CHANGELOG[i]!;
            expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
            expect(Number.isNaN(Date.parse(e.date + 'T00:00:00Z'))).toBe(false);
            expect(e.title.trim()).not.toBe('');
            expect(e.items.length).toBeGreaterThan(0);
            for (const g of e.games ?? []) expect(isGameId(g)).toBe(true);
            if (i > 0) expect(e.date <= CHANGELOG[i - 1]!.date).toBe(true);
        }
    });

    it('lists the newest games, each once', () => {
        const list = newGames(4);
        expect(list.map((x) => x.g)).toEqual(['blackjack', 'poker', 'roulette', 'defense']);
        expect(list[0]!.date).toBe('2026-12-09');
        expect(newGames(100).length).toBe(new Set(newGames(100).map((x) => x.g)).size);
    });

    it('writes days the same everywhere', () => {
        expect(fmtDay('2026-12-08')).toBe('Dec 8');
        expect(fmtDay('2026-11-09')).toBe('Nov 9');
    });
});
