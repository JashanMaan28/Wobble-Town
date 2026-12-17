import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { C2S, PublicPlayer, RoomView, S2C } from '../../shared/protocol';
import { PROTO } from '../../shared/protocol';
import { decodeMoveUp, encodeMoveDown } from '../../shared/frames';
import type { AccountView } from '../../shared/api';
import { createNet, PID_KEY, type NetOptions, type WebSocketLike } from './client';
import { memoryStorage } from './env';
import { FakeNet } from './mesh/fakeRtc';
import { ACCT_KEY, OLD_ACCT_KEY } from './accounts';

class FakeWS implements WebSocketLike {
    static all: FakeWS[] = [];
    static last(): FakeWS { return FakeWS.all[FakeWS.all.length - 1]!; }
    readyState = 0;
    binaryType = 'blob';
    onopen: ((ev: unknown) => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onclose: ((ev: unknown) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    sent: (string | Uint8Array)[] = [];
    constructor(readonly url: string) { FakeWS.all.push(this); }
    send(d: string | ArrayBufferLike | ArrayBufferView): void {
        if (this.readyState !== 1) throw new Error('not open');
        this.sent.push(typeof d === 'string' ? d : new Uint8Array(d as ArrayBuffer));
    }
    close(): void { if (this.readyState === 3) return; this.readyState = 3; this.onclose?.({}); }
    // the pretend server
    open(): void { this.readyState = 1; this.onopen?.({}); }
    msg(m: S2C): void { this.onmessage?.({ data: JSON.stringify(m) }); }
    text(s: string): void { this.onmessage?.({ data: s }); }
    bin(b: Uint8Array): void { this.onmessage?.({ data: b.slice().buffer }); }
    drop(): void { this.readyState = 3; this.onclose?.({}); }
    json(): C2S[] { return this.sent.filter((s): s is string => typeof s === 'string' && s !== 'ping').map(s => JSON.parse(s) as C2S); }
}

const player = (id: string, n: number, extra: Partial<PublicPlayer> = {}): PublicPlayer => ({
    id, n, name: 'P' + id, user: 'u' + id, av: null, zone: 'town', afk: false, guest: true, tier: 1, ...extra,
});

const roomView = (extra: Partial<RoomView> = {}): RoomView => ({
    id: 'room1', g: 'brawl', state: 'lobby', host: 'me000001', sim: 'me000001', members: ['me000001'], waiting: [], watchers: [], ready: [],
    cfg: {}, picks: {}, parties: {}, roster: null, seed: 1, at: 0, ...extra,
});

function welcome(extra: Partial<Extract<S2C, { t: 'welcome' }>> = {}): S2C {
    return {
        t: 'welcome', v: PROTO, id: 'me000001', n: 1, you: { name: 'Me', user: 'me', acct: '', guest: true, pid: null },
        players: [player('aa000002', 2), player('bb000003', 3)], rooms: [], room: null, party: null, motd: 'hi', ice: [{ urls: 'stun:x' }], now: 1_000_000, ...extra,
    };
}

const acct = (extra: Partial<AccountView> = {}): AccountView => ({ u: 'Bob', pid: 'p1', em: '', emv: false, rev: 1, save: {}, stats: {}, created: 1, wobux: 0, owned: [], ...extra });

type FetchCall = { name: string; body: Record<string, unknown>; keepalive?: boolean };

function setup(o: Partial<NetOptions> & { answers?: Record<string, (body: Record<string, unknown>) => unknown> } = {}) {
    const calls: FetchCall[] = [];
    const answers = o.answers ?? {};
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
        const name = url.split('/api/')[1]!;
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        calls.push({ name, body, keepalive: init.keepalive });
        const a = answers[name];
        if (!a) return new Response(JSON.stringify({ ok: false, e: 'nope' }));
        const r = a(body);
        if (r instanceof Error) throw r;
        return new Response(JSON.stringify(r));
    }) as unknown as typeof globalThis.fetch;
    const storage = o.storage ?? memoryStorage();
    let hide: (() => void) | null = null;
    const net = createNet({
        url: 'ws://test/ws', WebSocket: FakeWS, fetch, storage, random: () => 0.5,
        onHide: fn => { hide = fn; return () => { hide = null; }; },
        ...o,
    });
    return { net, calls, storage, hide: () => hide?.() };
}

beforeEach(() => { vi.useFakeTimers(); FakeWS.all = []; });
afterEach(() => { vi.useRealTimers(); });

const hello = () => ({ name: 'Me', av: { name: 'Me', user: 'me', hat: 1 }, tier: 2 as const });

describe('connection', () => {
    it('says hello with a stable device id, and fills in the state from the welcome', () => {
        const { net, storage } = setup();
        const statuses: string[] = [];
        net.on('status', s => statuses.push(s));
        const welcomed = vi.fn();
        net.on('welcome', welcomed);
        net.connect(hello);
        const ws = FakeWS.last();
        expect(ws.url).toBe('ws://test/ws');
        ws.open();
        const h = ws.json()[0] as Extract<C2S, { t: 'hello' }>;
        expect(h).toMatchObject({ t: 'hello', v: PROTO, name: 'Me', tier: 2, av: { hat: 1 } });
        expect(h.pid).toMatch(/^[0-9a-f]{16}$/);
        expect(storage.getItem(PID_KEY)).toBe(h.pid);
        expect(h.tok).toBeUndefined();
        ws.msg(welcome({ players: [player('aa000002', 2), player('me000001', 1)] }));
        expect(statuses).toEqual(['connecting', 'on']);
        expect(welcomed).toHaveBeenCalledOnce();
        expect(net.id).toBe('me000001');
        expect([...net.players.keys()]).toEqual(['aa000002']);
        expect(net.motd).toBe('hi');
        expect(net.iceServers).toEqual([{ urls: 'stun:x' }]);
        expect(net.serverNow()).toBe(1_000_000);
        vi.advanceTimersByTime(500);
        expect(net.serverNow()).toBe(1_000_500);
        expect(net.nameOf('me000001')).toBe('Me');
        expect(net.nameOf('aa000002')).toBe('Paa000002');
        expect(net.avatarOf('me000001')).toMatchObject({ hat: 1 });
    });

    it('keeps the device id across clients', () => {
        const storage = memoryStorage();
        setup({ storage }).net.connect(hello);
        FakeWS.last().open();
        setup({ storage }).net.connect(hello);
        FakeWS.last().open();
        const [a, b] = FakeWS.all.map(w => (w.json()[0] as { pid: string }).pid);
        expect(a).toBe(b);
    });

    it('tracks joins, leaves and player changes', () => {
        const { net } = setup();
        net.connect(hello);
        const ws = FakeWS.last(); ws.open(); ws.msg(welcome());
        const log: string[] = [];
        net.on('join', p => log.push('join ' + p.id));
        net.on('leave', p => log.push('leave ' + p.name));
        net.on('player', p => log.push(`player ${p.id} ${p.zone} ${p.afk} ${p.name}`));
        ws.msg({ t: 'join', p: player('cc000004', 4) });
        ws.msg({ t: 'pzone', id: 'cc000004', z: 'kart' });
        ws.msg({ t: 'afk', id: 'cc000004', on: true });
        ws.msg({ t: 'pav', id: 'cc000004', av: null, name: 'Cee', user: 'cee' });
        ws.msg({ t: 'leave', id: 'aa000002' });
        ws.msg({ t: 'leave', id: 'nobody' });
        expect(log).toEqual(['join cc000004', 'player cc000004 kart false Pcc000004', 'player cc000004 kart true Pcc000004', 'player cc000004 kart true Cee', 'leave Paa000002']);
        expect([...net.players.keys()].sort()).toEqual(['bb000003', 'cc000004']);
    });

    it('decodes movement frames by player number', () => {
        const { net } = setup();
        net.connect(hello);
        const ws = FakeWS.last(); ws.open(); ws.msg(welcome());
        const moves: [string, number[]][] = [];
        net.on('move', (id, p) => moves.push([id, [...p]]));
        ws.bin(encodeMoveDown([{ n: 3, payload: new Uint8Array([7, 8]) }, { n: 99, payload: new Uint8Array([1]) }, { n: 2, payload: new Uint8Array([5]) }, { n: 1, payload: new Uint8Array([6]) }]));
        expect(moves).toEqual([['bb000003', [7, 8]], ['aa000002', [5]]]);
        // a new player's number works straight away; a gone player's doesn't
        ws.msg({ t: 'join', p: player('cc000004', 300) });
        ws.msg({ t: 'leave', id: 'bb000003' });
        moves.length = 0;
        ws.bin(encodeMoveDown([{ n: 300, payload: new Uint8Array([1]) }, { n: 3, payload: new Uint8Array([2]) }]));
        expect(moves).toEqual([['cc000004', [1]]]);
        net.sendMove(new Uint8Array([4, 4]), true);
        const up = ws.sent.find(s => typeof s !== 'string') as Uint8Array;
        expect(decodeMoveUp(up)).toEqual({ rest: true, payload: new Uint8Array([4, 4]) });
    });

    it('pings every 25 s and measures the round trip', () => {
        const { net } = setup();
        net.connect(hello);
        const ws = FakeWS.last(); ws.open(); ws.msg(welcome());
        expect(ws.sent.filter(s => s === 'ping')).toHaveLength(1);
        vi.advanceTimersByTime(40);
        ws.text('pong');
        expect(net.ping).toBe(40);
        vi.advanceTimersByTime(24_000);
        expect(ws.sent.filter(s => s === 'ping')).toHaveLength(1);
        vi.advanceTimersByTime(1_000);
        expect(ws.sent.filter(s => s === 'ping')).toHaveLength(2);
    });

    it('reconnects with growing waits (up to 30 s) and says hello again', () => {
        const { net } = setup();
        const statuses: string[] = [];
        net.on('status', s => statuses.push(s));
        const left: string[] = [];
        net.on('leave', p => left.push(p.id));
        const sys: string[] = [];
        net.on('system', t => sys.push(t));
        net.connect(hello);
        FakeWS.last().open(); FakeWS.last().msg(welcome());
        FakeWS.last().drop();
        expect(net.id).toBeNull();
        expect(net.players.size).toBe(0);
        expect(left.sort()).toEqual(['aa000002', 'bb000003']);
        expect(sys).toEqual(['Lost the connection to the server · reconnecting']);
        expect(statuses).toEqual(['connecting', 'on', 'retry']);
        const waits: number[] = [];
        for (let i = 0; i < 7; i++) {
            const n = FakeWS.all.length;
            let t = 0;
            while (FakeWS.all.length === n) { vi.advanceTimersByTime(100); t += 100; }
            waits.push(t);
            FakeWS.last().drop();   // the server is still down
        }
        expect(waits).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
        vi.advanceTimersByTime(30000);
        const ws = FakeWS.last();
        ws.open();
        expect(ws.json()[0]).toMatchObject({ t: 'hello', name: 'Me' });
        ws.msg(welcome({ id: 'me000009' }));
        expect(net.status).toBe('on');
        expect(net.id).toBe('me000009');
        // after a good connection, the wait starts small again
        ws.drop();
        const n = FakeWS.all.length;
        vi.advanceTimersByTime(1000);
        expect(FakeWS.all.length).toBe(n + 1);
    });

    it('stops when asked, and after a kick', () => {
        const { net } = setup();
        net.connect(hello);
        FakeWS.last().open(); FakeWS.last().msg(welcome());
        net.disconnect();
        expect(net.status).toBe('off');
        vi.advanceTimersByTime(60000);
        expect(FakeWS.all).toHaveLength(1);
        net.connect(hello);
        expect(FakeWS.all).toHaveLength(2);
        const ws = FakeWS.last(); ws.open(); ws.msg(welcome());
        const kicked = vi.fn();
        net.on('kicked', kicked);
        ws.msg({ t: 'banned', reason: 'rude', until: 5 });
        ws.drop();
        expect(kicked).toHaveBeenCalledWith(true, 'rude', 5);
        expect(net.status).toBe('off');
        vi.advanceTimersByTime(60000);
        expect(FakeWS.all).toHaveLength(2);
    });

    it('passes chat, party and other events on', () => {
        const { net } = setup();
        net.connect(hello);
        const ws = FakeWS.last(); ws.open(); ws.msg(welcome());
        const log: unknown[] = [];
        net.on('chat', (...a) => log.push(['chat', ...a]));
        net.on('system', t => log.push(['sys', t]));
        net.on('announce', (...a) => log.push(['ann', ...a]));
        net.on('party', p => log.push(['party', p?.id ?? null]));
        net.on('partyInvite', (...a) => log.push(['inv', ...a]));
        net.on('partyDecline', f => log.push(['dec', f]));
        net.on('partyFollow', (...a) => log.push(['follow', ...a]));
        net.on('error', t => log.push(['err', t]));
        net.on('renamed', (...a) => log.push(['ren', ...a]));
        net.on('admin', m => log.push(['admin', m]));
        ws.msg({ t: 'chat', id: 'aa000002', text: 'yo' });
        ws.msg({ t: 'pchat', id: 'aa000002', name: 'x', text: 'psst' });
        ws.msg({ t: 'sys', text: 'note' });
        ws.msg({ t: 'announce', text: 'big', secs: 5 });
        ws.msg({ t: 'party', p: { id: 'p1', leader: 'aa000002', members: ['aa000002', 'me000001'], invited: [] } });
        ws.msg({ t: 'pinv', f: 'bb000003', party: 'p2', n: 3 });
        ws.msg({ t: 'pdecline', f: 'bb000003' });
        ws.msg({ t: 'pfollow', g: 'kart', f: 'aa000002', room: 'r9' });
        ws.msg({ t: 'perr', e: 'full' });
        ws.msg({ t: 'rerr', e: 'no room' });
        ws.msg({ t: 'rename', name: 'Clean', user: 'clean', filter: true });
        ws.msg({ t: 'admin', ok: true, note: 'done' });
        expect(log).toEqual([
            ['chat', 'aa000002', 'yo', false], ['chat', 'aa000002', 'psst', true], ['sys', 'note'], ['ann', 'big', 5],
            ['party', 'p1'], ['inv', 'bb000003', 'p2', 3], ['dec', 'bb000003'], ['follow', 'kart', 'aa000002', 'r9'],
            ['err', 'full'], ['err', 'no room'], ['ren', 'Clean', 'clean', true], ['admin', { ok: true, note: 'done' }],
        ]);
        expect(net.party.current?.id).toBe('p1');
        expect(net.you?.name).toBe('Clean');
        // and the commands go out as protocol messages
        ws.sent.length = 0;
        net.chat('hi'); net.partyChat('hey'); net.emote('wave'); net.setZone('kart'); net.setAfk(true);
        net.party.invite('bb000003'); net.party.accept('p2'); net.party.decline('p2'); net.party.leave(); net.party.kick('aa000002'); net.party.makeLeader('aa000002');
        net.adminLogin('pw'); net.adminAct('kick', { id: 'aa000002' }); net.dm('aa000002', { f: 1 }); net.townEvent({ car: 1 });
        expect(ws.json()).toEqual([
            { t: 'chat', text: 'hi' }, { t: 'pchat', text: 'hey' }, { t: 'emote', e: 'wave' }, { t: 'zone', z: 'kart' }, { t: 'afk', on: true },
            { t: 'pinv', to: 'bb000003' }, { t: 'pjoin', party: 'p2' }, { t: 'pdecline', party: 'p2' }, { t: 'pleave' }, { t: 'pkick', id: 'aa000002' }, { t: 'plead', id: 'aa000002' },
            { t: 'alogin', pw: 'pw' }, { t: 'a', a: 'kick', id: 'aa000002' }, { t: 'dm', to: 'aa000002', d: { f: 1 } }, { t: 'tev', d: { car: 1 } },
        ]);
    });

    it('keeps the admin login the World gave this connection, for an admin panel that starts listening later', () => {
        const { net } = setup();
        net.connect(hello);
        const ws = FakeWS.last(); ws.open(); ws.msg(welcome());
        expect(net.admin).toBeNull();
        // an admin account: the World makes it admin right after the welcome, before anyone listens
        const state = { motd: '', online: 1, bans: [], players: [], you: { hid: false, badge: true }, world: { grav: 1, speed: 1, jump: 1 }, clock: null };
        ws.msg({ t: 'admin', ok: true, auto: true, state });
        expect(net.admin).toEqual({ ok: true, auto: true, state });
        // later answers keep it (and the newest state), a wrong password doesn't change it
        const later = { ...state, motd: 'hey' };
        ws.msg({ t: 'admin', ok: true, note: 'Saved', state: later });
        expect(net.admin).toEqual({ ok: true, auto: true, state: later });
        ws.msg({ t: 'admin', ok: false, e: 'Wrong password' });
        expect(net.admin).toEqual({ ok: true, auto: true, state: later });
        // logging out of admin forgets it, and so does a new connection
        ws.msg({ t: 'admin', ok: false, out: true });
        expect(net.admin).toBeNull();
        ws.msg({ t: 'admin', ok: true, state });
        expect(net.admin).toEqual({ ok: true, state });
        ws.drop();
        expect(net.admin).toBeNull();
    });

    it('a listener that throws does not stop the others', () => {
        const { net } = setup();
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const b = vi.fn();
        const offA = net.on('chat', () => { throw new Error('boom'); });
        net.on('chat', b);
        net.connect(hello);
        const ws = FakeWS.last(); ws.open(); ws.msg(welcome());
        ws.msg({ t: 'chat', id: 'aa000002', text: 'x' });
        expect(b).toHaveBeenCalledOnce();
        offA();
        ws.msg({ t: 'chat', id: 'aa000002', text: 'y' });
        expect(b).toHaveBeenCalledTimes(2);
        expect(err).toHaveBeenCalledOnce();
        err.mockRestore();
    });
});

describe('rooms', () => {
    it('follows the room I am in, with host/sim/watching flags and a mesh', () => {
        const fake = new FakeNet();
        const { net } = setup({ RTCPeerConnection: fake.ctor() });
        net.connect(hello);
        const ws = FakeWS.last(); ws.open(); ws.msg(welcome());
        const rooms: [string | null, string | null][] = [];
        net.on('room', (r, prev) => rooms.push([r?.id ?? null, prev?.id ?? null]));
        const started = vi.fn();
        net.on('matchStart', started);
        expect(net.rooms.current).toBeNull();
        expect(net.rooms.mesh).toBeNull();
        net.rooms.join('brawl', 'new', { team: 1 });
        expect(ws.json().pop()).toEqual({ t: 'rjoin', g: 'brawl', room: 'new', pick: { team: 1 } });
        ws.msg({ t: 'room', r: roomView({ members: ['me000001', 'aa000002'] }) });
        expect(net.rooms.isHost).toBe(true);
        expect(net.rooms.isSim).toBe(true);
        expect(net.rooms.isWatching).toBe(false);
        const mesh = net.rooms.mesh!;
        expect(mesh.room).toBe('room1');
        expect([...mesh.links.keys()]).toEqual(['aa000002']);
        ws.msg({ t: 'room', r: roomView({ host: 'aa000002', sim: 'aa000002', members: ['me000001', 'aa000002'], watchers: ['bb000003'] }) });
        expect(net.rooms.mesh).toBe(mesh);
        expect([...mesh.links.keys()].sort()).toEqual(['aa000002', 'bb000003']);
        expect(net.rooms.isHost).toBe(false);
        expect(net.rooms.isSim).toBe(false);
        ws.msg({ t: 'rstart', r: roomView({ state: 'playing', host: 'aa000002', sim: 'me000001', members: ['me000001', 'aa000002'] }) });
        expect(started).toHaveBeenCalledOnce();
        expect(net.rooms.isSim).toBe(true);
        expect([...mesh.links.keys()]).toEqual(['aa000002']);
        ws.msg({ t: 'room', r: null });
        expect(net.rooms.mesh).toBeNull();
        expect(mesh.links.size).toBe(0);
        ws.msg({ t: 'room', r: roomView({ id: 'room2', host: 'x', sim: 'x', members: ['x'], watchers: ['me000001'] }) });
        expect(net.rooms.isWatching).toBe(true);
        expect(net.rooms.mesh!.room).toBe('room2');
        expect(rooms).toEqual([['room1', null], ['room1', 'room1'], ['room1', 'room1'], [null, 'room1'], ['room2', null]]);
        // losing the connection leaves the room
        ws.drop();
        expect(net.rooms.current).toBeNull();
        expect(net.rooms.mesh).toBeNull();
        expect(rooms.pop()).toEqual([null, 'room2']);
    });

    it('carries mesh signaling and relay over the WebSocket', async () => {
        const { net } = setup({ RTCPeerConnection: undefined, mesh: { relayAfter: 1000 } });
        vi.stubGlobal('RTCPeerConnection', undefined);
        net.connect(hello);
        const ws = FakeWS.last(); ws.open(); ws.msg(welcome());
        ws.msg({ t: 'room', r: roomView({ members: ['me000001', 'aa000002', 'bb000003'] }) });
        const mesh = net.rooms.mesh!;
        // no WebRTC at all: the mesh still says which link is which
        const sigs = ws.json().filter(m => m.t === 'sig') as Extract<C2S, { t: 'sig' }>[];
        expect(sigs.map(s => s.to).sort()).toEqual(['aa000002', 'bb000003']);
        const got: unknown[] = [];
        mesh.on('message', (f, d) => got.push([f, d]));
        ws.msg({ t: 'sig', f: 'aa000002', d: { k: 'ka' } });
        vi.advanceTimersByTime(1000);
        expect(mesh.links.get('aa000002')).toBe('relay');
        mesh.send({ hello: 1 });
        await vi.advanceTimersByTimeAsync(1);
        const rel = ws.json().filter(m => m.t === 'rel') as Extract<C2S, { t: 'rel' }>[];
        expect(rel).toHaveLength(1);
        expect(rel[0]!.to!.sort()).toEqual(['aa000002', 'bb000003']);
        ws.msg({ t: 'rel', f: 'aa000002', d: { k: { me000001: 'ka' }, m: [{ s: { me000001: 0 }, j: { back: 2 } }, { u: 1, b: 'AQID' }] } });
        expect(got).toEqual([['aa000002', { back: 2 }], ['aa000002', new Uint8Array([1, 2, 3])]]);
        vi.unstubAllGlobals();
    });

    it('sends the room commands', () => {
        const { net } = setup();
        net.connect(hello);
        const ws = FakeWS.last(); ws.open(); ws.msg(welcome());
        ws.sent.length = 0;
        net.rooms.join('kart'); net.rooms.watch('soccer', 'r2'); net.rooms.ready(true); net.rooms.setCfg({ laps: 3 }); net.rooms.setPick({ car: 2 });
        net.rooms.start([{ id: 'me000001' }], { laps: 2 }); net.rooms.end({ win: 'me000001' }); net.rooms.leave();
        expect(ws.json()).toEqual([
            { t: 'rjoin', g: 'kart' }, { t: 'rwatch', g: 'soccer', room: 'r2' }, { t: 'rready', on: true }, { t: 'rcfg', cfg: { laps: 3 } }, { t: 'rpick', pick: { car: 2 } },
            { t: 'rstart', roster: [{ id: 'me000001' }], cfg: { laps: 2 } }, { t: 'rend', res: { win: 'me000001' } }, { t: 'rleave' },
        ]);
        const evs: unknown[] = [];
        net.on('rooms', l => evs.push(['rooms', l.length]));
        net.on('matchEnd', r => evs.push(['end', r]));
        net.on('peerLeft', id => evs.push(['left', id]));
        net.on('watcher', id => evs.push(['watcher', id]));
        net.on('afkOut', () => evs.push(['afk']));
        ws.msg({ t: 'rooms', list: [{ id: 'r', g: 'kart', state: 'lobby', host: 'x', members: [], waiting: [], watchers: 0, cfg: {}, at: 0 }] });
        ws.msg({ t: 'rend', res: { w: 1 } });
        ws.msg({ t: 'rleft', id: 'aa000002' });
        ws.msg({ t: 'rwatcher', id: 'bb000003' });
        ws.msg({ t: 'afkout' });
        expect(evs).toEqual([['rooms', 1], ['end', { w: 1 }], ['left', 'aa000002'], ['watcher', 'bb000003'], ['afk']]);
        expect(net.rooms.list).toHaveLength(1);
    });
});

describe('accounts', () => {
    const okLogin = () => ({ ok: true, tok: 'tok1', acct: acct() });

    it('logs in, stores the token, and reconnects as the account', async () => {
        const { net, calls, storage } = setup({ answers: { login: okLogin, me: () => ({ ok: true, acct: acct() }) } });
        const accts: (string | null)[] = [];
        net.on('account', a => accts.push(a?.u ?? null));
        net.connect(hello);
        FakeWS.last().open(); FakeWS.last().msg(welcome());
        expect(await net.accounts.login('Bob', 'pw')).toBe('');
        expect(calls[0]).toMatchObject({ name: 'login', body: { u: 'Bob', p: 'pw' } });
        expect(net.accounts.token).toBe('tok1');
        expect(net.accounts.current?.u).toBe('Bob');
        expect(JSON.parse(storage.getItem(ACCT_KEY)!).tok).toBe('tok1');
        expect(accts).toEqual(['Bob']);
        // a new connection, with the token in the hello
        expect(FakeWS.all).toHaveLength(2);
        FakeWS.last().open();
        expect(FakeWS.last().json()[0]).toMatchObject({ t: 'hello', tok: 'tok1' });
    });

    it('keeps a player logged in from the old game: takes its token, then checks it with the server', async () => {
        const storage = memoryStorage();
        const oldTok = 'ab'.repeat(24);
        storage.setItem(OLD_ACCT_KEY, JSON.stringify({ tok: oldTok, u: 'Bob', pid: 'p', stats: {} }));
        const { net, calls } = setup({ storage, answers: { me: () => ({ ok: true, acct: acct() }) } });
        expect(net.accounts.token).toBe(oldTok);
        expect(storage.getItem(OLD_ACCT_KEY)).toBeNull();
        expect(JSON.parse(storage.getItem(ACCT_KEY)!).tok).toBe(oldTok);
        net.connect(hello);
        FakeWS.last().open();
        expect(FakeWS.last().json()[0]).toMatchObject({ t: 'hello', tok: oldTok });
        FakeWS.last().msg(welcome());
        await vi.waitFor(() => expect(net.accounts.current?.u).toBe('Bob'));
        expect(calls[0]).toMatchObject({ name: 'me', body: { tok: oldTok } });
    });

    it('returns the error text when login fails, and a friendly one when offline', async () => {
        const { net } = setup({ answers: { login: () => ({ ok: false, e: 'Wrong password' }), signup: () => new Error('offline') } });
        expect(await net.accounts.login('Bob', 'x')).toBe('Wrong password');
        expect(await net.accounts.signup('Bob', 'x')).toBe("Can't reach the server right now");
        expect(net.accounts.current).toBeNull();
    });

    it('signs up with the guest progress, and logs out', async () => {
        const { net, calls, storage } = setup({ answers: { signup: () => ({ ok: true, tok: 't2', acct: acct({ save: { 'wobbleTown.av': 'x' } }) }), logout: () => ({ ok: true }) } });
        net.accounts.saveKey('wobbleTown.av', 'x');
        net.accounts.saveKey('bad key', 'y');
        expect(net.accounts.load('wobbleTown.av')).toBe('x');
        expect(calls).toHaveLength(0);   // guests don't upload
        expect(await net.accounts.signup('Bob', 'pw', 'b@gmail.com')).toBe('');
        expect(calls[0]).toMatchObject({ name: 'signup', body: { u: 'Bob', p: 'pw', em: 'b@gmail.com', save: { 'wobbleTown.av': 'x' } } });
        await net.accounts.logout();
        expect(calls[1]).toMatchObject({ name: 'logout', body: { tok: 't2' } });
        expect(net.accounts.current).toBeNull();
        expect(net.accounts.token).toBe('');
        expect(storage.getItem(ACCT_KEY)).toBeNull();
    });

    it('checks a saved token at the first connect and forgets it when the server does', async () => {
        const storage = memoryStorage();
        storage.setItem(ACCT_KEY, JSON.stringify({ tok: 'old', acct: acct() }));
        const { net, calls } = setup({ storage, answers: { me: () => ({ ok: false, e: 'Logged out' }) } });
        expect(net.accounts.current?.u).toBe('Bob');
        net.connect(hello);
        FakeWS.last().open();
        expect(FakeWS.last().json()[0]).toMatchObject({ tok: 'old' });
        FakeWS.last().msg(welcome());
        await vi.advanceTimersByTimeAsync(1);
        expect(calls.map(c => c.name)).toEqual(['me']);
        expect(net.accounts.current).toBeNull();
        expect(FakeWS.all).toHaveLength(2);    // reconnected as a guest
        FakeWS.last().open();
        expect((FakeWS.last().json()[0] as { tok?: string }).tok).toBeUndefined();
    });

    it('debounces saves, and flushes when the page is hidden', async () => {
        let rev = 1;
        const { net, calls, hide } = setup({ answers: { login: okLogin, save: () => ({ ok: true, rev: ++rev }) } });
        await net.accounts.login('Bob', 'pw');
        net.accounts.saveKey('wobbleTown.a', '1');
        await vi.advanceTimersByTimeAsync(1000);
        net.accounts.saveKey('wobbleTown.b', '2');
        await vi.advanceTimersByTimeAsync(2000);
        expect(calls.filter(c => c.name === 'save')).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(1100);
        const saves = calls.filter(c => c.name === 'save');
        expect(saves).toHaveLength(1);
        expect(saves[0]!.body).toEqual({ tok: 'tok1', save: { 'wobbleTown.a': '1', 'wobbleTown.b': '2' } });
        expect(net.accounts.current?.rev).toBe(2);
        expect(net.accounts.load('wobbleTown.b')).toBe('2');
        net.accounts.saveKey('wobbleTown.a', '3');
        hide();
        await vi.advanceTimersByTimeAsync(1);
        const s2 = calls.filter(c => c.name === 'save');
        expect(s2).toHaveLength(2);
        expect(s2[1]!.keepalive).toBe(true);
        await vi.advanceTimersByTimeAsync(10000);
        expect(calls.filter(c => c.name === 'save')).toHaveLength(2);
    });

    it('retries a save that could not reach the server', async () => {
        let up = false;
        const { net, calls } = setup({ answers: { login: okLogin, save: () => (up ? { ok: true, rev: 5 } : new Error('offline')) } });
        await net.accounts.login('Bob', 'pw');
        net.accounts.saveKey('wobbleTown.a', '1');
        await vi.advanceTimersByTimeAsync(3100);
        expect(calls.filter(c => c.name === 'save')).toHaveLength(1);
        up = true;
        await vi.advanceTimersByTimeAsync(15100);
        expect(calls.filter(c => c.name === 'save')).toHaveLength(2);
        expect(net.accounts.current?.rev).toBe(5);
    });

    it('queues stats and sends them together, within the per-report caps', async () => {
        const { net, calls } = setup({ answers: { login: okLogin, stat: b => ({ ok: true, stats: b.add }) } });
        await net.accounts.login('Bob', 'pw');
        net.accounts.addStats({ kills: 3, mins: 2 });
        net.accounts.addStats({ kills: 4 });
        net.accounts.addStats({ wins: 1, w_brawl: 1 });
        net.accounts.addStats({ wins: 1 });            // a second win can't join the first report
        net.accounts.addStats({ junk: -1 });
        await vi.advanceTimersByTimeAsync(1000);
        expect(calls.filter(c => c.name === 'stat')).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(1100);
        const stats = calls.filter(c => c.name === 'stat').map(c => c.body.add);
        expect(stats).toEqual([{ kills: 7, mins: 2, wins: 1, w_brawl: 1 }, { wins: 1 }]);
        expect(net.accounts.current?.stats).toEqual({ wins: 1 });
    });

    it('takes the Wobux and the daily challenges a stats answer brings', async () => {
        const d = { day: '2026-12-09', list: [], streak: 1, best: 1, today: true, earned: 50, next: 50, resets: 0 };
        const got = { n: 50, lines: [{ why: 'Challenge complete', n: 50 }] };
        const { net } = setup({ answers: { login: okLogin, stat: () => ({ ok: true, stats: { p_kart: 1 }, daily: d, got, wobux: 75 }) } });
        await net.accounts.login('Bob', 'pw');
        const seen: unknown[] = [];
        net.on('daily', (dv, g) => seen.push([dv, g]));
        net.accounts.addStats({ p_kart: 1 });
        await vi.advanceTimersByTimeAsync(2100);
        expect(seen).toEqual([[d, got]]);
        expect(net.accounts.current?.wobux).toBe(75);
        expect(net.accounts.current?.stats).toEqual({ p_kart: 1 });
    });

    it('passes any API call through', async () => {
        const { net, calls } = setup({ answers: { lb: () => ({ ok: true, k: 'wins', list: [['Bob', 3]], mine: null }) } });
        const r = await net.accounts.call('lb', { k: 'wins' });
        expect(r.ok && r.list).toEqual([['Bob', 3]]);
        expect(calls[0]).toEqual({ name: 'lb', body: { k: 'wins' }, keepalive: false });
    });
});
