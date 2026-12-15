import { describe, expect, it } from 'vitest';
import { GAMES } from '../../../shared/games';
import type { RoomSummary } from '../../../shared/protocol';
import { cardLabel, countText, gameFacts, passes, roomsOf, sortRooms } from './facts';

const room = (id: string, p: Partial<RoomSummary> = {}): RoomSummary =>
    ({ id, g: 'kart', state: 'lobby', host: 'a', members: ['a'], waiting: [], watchers: 0, cfg: {}, at: 0, ...p });
const nobody = () => false;

describe('gameFacts', () => {
    it('reads who can play from the game: bots let one person play, no bots needs two', () => {
        const f = gameFacts(GAMES.kart, { solo: true }, [], nobody);
        expect([f.min, f.max, f.bots]).toEqual([1, 8, true]);
        const duo = gameFacts(GAMES.chess, { solo: false }, [], nobody);
        expect([duo.min, duo.max, duo.bots]).toEqual([2, 2, false]);
        // a game with no def yet (coming soon) has no bots to promise
        expect(gameFacts(GAMES.kart, null, [], nobody).bots).toBe(false);
        expect(gameFacts(GAMES.tower, {}, [], nobody).dropIn).toBe(true);
        expect(gameFacts(GAMES.blackjack, { inTown: true }, [], nobody)).toMatchObject({ inTown: true, single: true });
    });

    it('counts live matches, lobbies with a free seat, people and friends, only in this game', () => {
        const rooms = [
            room('r1', { state: 'playing', members: ['a', 'b'], waiting: ['c'] }),
            room('r2', { members: ['d'] }),
            room('r3', { members: ['e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'] }),   // a full lobby: not open
            room('r4', { members: [], waiting: [] }),                             // empty: not counted
            room('r5', { g: 'soccer', members: ['z'] }),                          // another game
        ];
        const f = gameFacts(GAMES.kart, { solo: true }, rooms, (id) => id === 'b' || id === 'c' || id === 'z');
        expect(f).toMatchObject({ live: 1, open: 1, people: 12, friends: 2 });
        expect(roomsOf(rooms, 'kart').map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
    });
});

describe('sortRooms', () => {
    it('puts my room first, then rooms with friends or my party, then open lobbies before matches before full rooms', () => {
        const list = [
            room('full', { members: ['a', 'b'] }),
            room('match', { state: 'playing', members: ['c'] }),
            room('open', { members: ['d'] }),
            room('friend', { state: 'playing', members: ['f'] }),
            room('party', { members: ['p'] }),
            room('mine', { members: ['me'] }),
        ];
        const out = sortRooms(list, { max: 2, mine: 'mine', isFriend: (id) => id === 'f', party: ['p'] }).map((r) => r.id);
        expect(out).toEqual(['mine', 'party', 'friend', 'open', 'match', 'full']);
    });
    it('among equals, the fuller lobby first so people end up together', () => {
        const out = sortRooms([room('one', { members: ['a'] }), room('three', { members: ['b', 'c', 'd'] })], { max: 8, mine: null, isFriend: nobody, party: [] });
        expect(out.map((r) => r.id)).toEqual(['three', 'one']);
    });
});

describe('labels and filters', () => {
    it('writes the player count and the card label from the facts', () => {
        expect(countText({ min: 1, max: 8 })).toBe('1-8');
        expect(countText({ min: 2, max: 2 })).toBe('2');
        const f = gameFacts(GAMES.kart, { solo: true }, [room('r', { state: 'playing', members: ['a', 'b'] })], (id) => id === 'b');
        expect(cardLabel('Wobble Kart', f, { online: true, locked: false })).toBe('Wobble Kart, 1 to 8 players, bots fill empty seats, 1 match on, 1 friend playing');
        // offline: nothing about rooms (the list is stale)
        expect(cardLabel('Wobble Kart', f, { online: false, locked: false })).toBe('Wobble Kart, 1 to 8 players, bots fill empty seats');
        expect(cardLabel('Wobble Kart', f, { online: true, locked: true })).toBe('Wobble Kart, coming soon');
    });
    it('filters: on now, with friends, fits my party', () => {
        const quiet = gameFacts(GAMES.chess, { solo: true }, [], nobody);
        const busy = gameFacts(GAMES.kart, { solo: true }, [room('r', { members: ['f'] })], (id) => id === 'f');
        expect([passes(quiet, 'all', 1), passes(quiet, 'live', 1), passes(busy, 'live', 1)]).toEqual([true, false, true]);
        expect([passes(quiet, 'friends', 1), passes(busy, 'friends', 1)]).toEqual([false, true]);
        // a party of 3 doesn't fit chess (2 seats) but fits kart (8)
        expect([passes(quiet, 'party', 3), passes(busy, 'party', 3)]).toEqual([false, true]);
    });
});
