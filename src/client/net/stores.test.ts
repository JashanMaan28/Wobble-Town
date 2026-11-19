// bindNetToStores: the zustand stores follow the net client.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicPlayer, S2C } from '../../shared/protocol';
import { PROTO } from '../../shared/protocol';
import { createNet, type WebSocketLike } from './client';
import { memoryStorage } from './env';
import { FakeNet } from './mesh/fakeRtc';
import { bindNetToStores, MAX_CHAT_LINES, resetSession, sessionStore } from '../state/session';
import { accountStore } from '../state/account';

class WS implements WebSocketLike {
    static last: WS;
    readyState = 0; binaryType = '';
    onopen: ((e: unknown) => void) | null = null;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onclose: ((e: unknown) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    constructor() { WS.last = this; }
    send(): void {}
    close(): void { this.readyState = 3; this.onclose?.({}); }
    msg(m: S2C): void { this.onmessage?.({ data: JSON.stringify(m) }); }
}

const p = (id: string, n: number): PublicPlayer => ({ id, n, name: 'P' + id, user: id, av: null, zone: 'town', afk: false, guest: true, tier: 1 });

beforeEach(() => { vi.useFakeTimers(); resetSession(); });
afterEach(() => { vi.useRealTimers(); });

describe('bindNetToStores', () => {
    it('mirrors status, players, rooms, links, chat and announcements', async () => {
        const fake = new FakeNet();
        const net = createNet({
            url: 'ws://x/ws', WebSocket: WS, storage: memoryStorage(), RTCPeerConnection: fake.ctor(), onHide: () => () => {},
            fetch: (async () => new Response('{"ok":false,"e":"x"}')) as unknown as typeof fetch,
        });
        const off = bindNetToStores(net);
        net.connect(() => ({ name: 'Me', av: null, tier: 1 }));
        expect(sessionStore.getState().status).toBe('connecting');
        const ws = WS.last;
        ws.readyState = 1; ws.onopen?.({});
        ws.msg({ t: 'welcome', v: PROTO, id: 'me', n: 1, you: { name: 'Me', user: 'me', acct: '', guest: true, pid: null }, players: [p('aa', 2)], rooms: [], room: null, party: null, motd: 'Welcome!', ice: [], now: 0 });
        let s = sessionStore.getState();
        expect(s.status).toBe('on');
        expect(s.id).toBe('me');
        expect(s.players.map(x => x.id)).toEqual(['aa']);
        expect(s.motd).toBe('Welcome!');
        ws.msg({ t: 'join', p: p('bb', 3) });
        ws.msg({ t: 'chat', id: 'aa', text: 'hello' });
        ws.msg({ t: 'pchat', id: 'bb', name: 'Pbb', text: 'psst' });
        ws.msg({ t: 'sys', text: 'Server note' });
        s = sessionStore.getState();
        expect(s.players.map(x => x.id)).toEqual(['aa', 'bb']);
        expect(s.chat.map(l => [l.kind, l.name, l.text])).toEqual([
            ['system', '', 'Pbb joined'], ['chat', 'Paa', 'hello'], ['party', 'Pbb', 'psst'], ['system', '', 'Server note'],
        ]);
        for (let i = 0; i < 150; i++) ws.msg({ t: 'chat', id: 'aa', text: 'spam' + i });
        expect(sessionStore.getState().chat).toHaveLength(MAX_CHAT_LINES);
        expect(sessionStore.getState().chat.at(-1)!.text).toBe('spam149');
        ws.msg({ t: 'clearchat' });
        expect(sessionStore.getState().chat).toHaveLength(0);

        ws.msg({ t: 'announce', text: 'Party at the bar', secs: 3 });
        expect(sessionStore.getState().announce?.text).toBe('Party at the bar');
        vi.advanceTimersByTime(3100);
        expect(sessionStore.getState().announce).toBeNull();

        ws.msg({ t: 'room', r: { id: 'r1', g: 'brawl', state: 'lobby', host: 'me', sim: 'me', members: ['me', 'aa'], waiting: [], watchers: [], ready: [], cfg: {}, picks: {}, parties: {}, roster: null, seed: 1, at: 0 } });
        s = sessionStore.getState();
        expect(s.room?.id).toBe('r1');
        expect(s.isHost).toBe(true);
        expect(s.links).toEqual({ aa: 'connecting' });
        ws.msg({ t: 'party', p: { id: 'p1', leader: 'me', members: ['me'], invited: [] } });
        expect(sessionStore.getState().party?.id).toBe('p1');
        ws.msg({ t: 'pinv', f: 'aa', party: 'p2', n: 2 });
        expect(sessionStore.getState().invites.map(i => i.party)).toEqual(['p2']);
        ws.msg({ t: 'rerr', e: 'Room is full' });
        expect(sessionStore.getState().error?.text).toBe('Room is full');

        ws.close();
        s = sessionStore.getState();
        expect(s.status).toBe('retry');
        expect(s.players).toEqual([]);
        expect(s.room).toBeNull();
        expect(s.links).toEqual({});
        expect(s.chat.at(-1)!.text).toMatch(/Lost the connection/);
        // nobody "left": the connection did
        expect(s.chat.some(l => l.text.endsWith(' left'))).toBe(false);
        expect(accountStore.getState().guest).toBe(true);
        off();
        net.dispose();
    });
});
