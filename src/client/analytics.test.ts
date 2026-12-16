import { describe, expect, it } from 'vitest';
import { accountEvents, avatarDiff, gameEvents } from './analytics';
import type { GameState } from './state/game';
import type { AccountView } from '../shared/api';

const town: GameState = { lobby: null, phase: 'town', g: null, online: false, watching: false, Hud: null, error: '' };
const acct = (pid: string, created: number) => ({ u: 'x', pid, created }) as AccountView;

describe('gameEvents', () => {
    it('reports a lobby opening once', () => {
        const open = { ...town, lobby: 'kart' } as GameState;
        expect(gameEvents(town, open, 0, 0).events).toEqual([['game_lobby_opened', { game: 'kart' }]]);
        expect(gameEvents(open, { ...open, online: true }, 0, 0).events).toEqual([]);
    });

    it('times a match from start to end', () => {
        const loading = { ...town, phase: 'loading', g: 'kart', online: true } as GameState;
        const playing = { ...loading, phase: 'playing' } as GameState;
        expect(gameEvents(town, loading, 0, 1000).events).toEqual([]);
        const start = gameEvents(loading, playing, 0, 1000);
        expect(start.events).toEqual([['game_started', { game: 'kart', online: true, watching: false }]]);
        expect(start.started).toBe(1000);
        const end = gameEvents(playing, town, start.started, 91_400);
        expect(end.events).toEqual([['game_ended', { game: 'kart', online: true, watching: false, seconds: 90 }]]);
        expect(end.started).toBe(0);
    });

    it('reports why a match could not start', () => {
        const loading = { ...town, phase: 'loading', g: 'brawl' } as GameState;
        expect(gameEvents(loading, { ...town, error: 'The host left' }, 0, 0).events).toEqual([['game_failed', { game: 'brawl', error: 'The host left' }]]);
    });
});

describe('accountEvents', () => {
    const now = 1_000_000_000;
    it('ignores refreshes of the same account', () => {
        expect(accountEvents('p1', acct('p1', 0), now)).toEqual({ events: [], pid: 'p1' });
        expect(accountEvents(null, null, now)).toEqual({ events: [], pid: null });
    });

    it('tells a signup from a login', () => {
        expect(accountEvents(null, acct('p1', now - 2000), now).events).toEqual([['signed_up', {}]]);
        expect(accountEvents(null, acct('p1', now - 86_400_000), now).events).toEqual([['logged_in', {}]]);
    });

    it('reports a logout, and a switch of accounts as both', () => {
        expect(accountEvents('p1', null, now)).toEqual({ events: [['logged_out', {}]], pid: null });
        expect(accountEvents('p1', acct('p2', 0), now).events).toEqual([['logged_out', {}], ['logged_in', {}]]);
    });
});

describe('avatarDiff', () => {
    it('names the parts that changed, never the name itself', () => {
        expect(avatarDiff({ name: 'A', hat: 'cap', shirt: 1 }, { name: 'B', hat: 'crown', shirt: 1, back: 'wings' }))
            .toEqual({ parts: 'back,hat', n: 2, name_changed: true });
        expect(avatarDiff({ name: 'A', hat: 'cap' }, { name: 'A', hat: 'cap' })).toEqual({ parts: '', n: 0, name_changed: false });
    });
});
