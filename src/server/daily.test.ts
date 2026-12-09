import { describe, expect, it } from 'vitest';
import { Daily } from './daily';

const T = Date.UTC(2026, 11, 9, 15);

describe('daily counts', () => {
    it('starts the all-time totals from the days it already has, then keeps adding', () => {
        const old = { days: {
            '2026-12-07': { peak: 4, players: 6, accounts: 1, joins: 9, msgs: 50, relay: 0, matches: { kart: 2 }, hours: [] },
            '2026-12-08': { peak: 7, players: 10, accounts: 3, joins: 15, msgs: 90, relay: 0, matches: { kart: 1, brawl: 3 }, hours: [] },
        } };
        const d = new Daily(old, T);
        expect(d.allTime()).toEqual({ since: '2026-12-07', exactFrom: '2026-12-09', visits: 16, matches: 6, chat: 0, playSecs: 0, where: {}, peak: 7, peakAt: Date.parse('2026-12-08T12:00:00Z') });
        // old days get the new fields
        expect(d.last(3, T)[0]!.s).toMatchObject({ visits: 0, newPlayers: 0, mobile: 0, countries: {}, playSecs: 0, chat: 0 });

        d.join(T, 'p1', '', 9);
        d.visit(T, true, true, 'CA');
        d.visit(T, false, false, '');
        d.match(T, 'kart'); d.chat(T); d.leave(T, 125.4);
        d.where(T, 'town', 60.2); d.where(T, 'play:kart', 30); d.where(T, 'town', 10); d.where(T, 'lobby:kart', 0.2);
        const today = d.last(1, T)[0]!.s;
        expect(today).toMatchObject({ visits: 2, newPlayers: 1, mobile: 1, countries: { CA: 1, '': 1 }, playSecs: 125, chat: 1, peak: 9, where: { town: 70, 'play:kart': 30 } });
        expect(d.allTime()).toMatchObject({ visits: 18, matches: 7, chat: 1, playSecs: 125, peak: 9, peakAt: T, where: { town: 70, 'play:kart': 30 } });

        // saved and loaded again: the totals carry on (they aren't started over)
        const again = new Daily(JSON.parse(JSON.stringify(d.save())), T + 1000);
        expect(again.allTime()).toEqual(d.allTime());
    });

    it('keeps at most 80 countries a day, counting the rest as unknown', () => {
        const d = new Daily(undefined, T);
        for (let i = 0; i < 90; i++) d.visit(T, false, false, 'C' + String.fromCharCode(48 + (i % 10)) + i);
        const c = d.last(1, T)[0]!.s.countries;
        expect(Object.keys(c)).toHaveLength(81);
        expect(c['']).toBe(10);
        expect(d.allTime().since).toBe('2026-12-09');
    });
});
