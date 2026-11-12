// My own name: sessionStore.me is what every screen shows, and `you` follows it.

import { describe, expect, it } from 'vitest';
import { nameOf, sessionStore, setMe } from './session';
import { profileStore } from './profile';
import type { PublicPlayer, YouInfo } from '../../shared/protocol';

describe('my name', () => {
    it('starts as the name on my look', () => {
        const a = profileStore.getState().avatar;
        expect(sessionStore.getState().me).toEqual({ name: a.name, user: a.user });
    });

    it('setMe changes it and keeps `you` in step (a fresh account still carries its guest name)', () => {
        const you: YouInfo = { name: 'Wobbler1234', user: 'pat_01', acct: 'pat_01', guest: false, pid: null };
        sessionStore.setState({ id: 'me1', you });
        setMe('pat_01', 'pat_01');
        const s = sessionStore.getState();
        expect(s.me).toEqual({ name: 'pat_01', user: 'pat_01' });
        expect(s.you).toEqual({ ...you, name: 'pat_01' });
    });

    it('nameOf: mine from me, anyone else from the player list', () => {
        const other = { id: 'p2', name: 'Robin', user: 'robin' } as PublicPlayer;
        sessionStore.setState({ id: 'me1', players: [other] });
        setMe('Pat', 'pat_01');
        expect(nameOf('me1')).toBe('Pat');
        expect(nameOf('p2')).toBe('Robin');
        expect(nameOf('gone')).toBe('Player');
        expect(nameOf(null)).toBe('Player');
    });
});
