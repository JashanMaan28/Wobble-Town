// The connection to the World (GET /ws) and everything that rides on it: presence, chat, parties,
// rooms, admin, and the mesh for the room I'm in.
//
// Every message a client sends costs free-plan budget, so this sends only what the player does,
// plus one text 'ping' every 25 s (answered by the server without waking it up).

import { PROTO, type Avatar, type C2S, type DeviceTier, type IceServer, type Json, type PartyView, type PlayerId, type PublicPlayer, type RoomSummary, type RoomView, type S2C, type YouInfo } from '../../shared/protocol';
import { decodeMoveDown, encodeMoveUp } from '../../shared/frames';
import type { AdminMsg, NetClient, NetEvents, NetStatus, Off, Party, Rooms } from './types';
import type { FundView, GameLocks, SupMe } from '../../shared/support';
import type { RainCoin, RainView, TownEvent } from '../../shared/townEvents';
import { TypedEmitter } from './emitter';
import { defaultStorage, defaultTimers, randomHex, safeGet, safeSet, type StorageLike, type Timers } from './env';
import { createAccounts, type AccountsControl } from './accounts';
import { createMesh, type MeshControl, type MeshOptions } from './mesh';

/** the parts of a WebSocket we use */
export interface WebSocketLike {
    readonly readyState: number;
    binaryType: string;
    send(data: string | ArrayBufferLike | ArrayBufferView): void;
    close(code?: number, reason?: string): void;
    onopen: ((ev: unknown) => void) | null;
    onmessage: ((ev: { data: unknown }) => void) | null;
    onclose: ((ev: unknown) => void) | null;
    onerror: ((ev: unknown) => void) | null;
}

export interface NetOptions {
    /** the WebSocket address; default same origin /ws (wss: on https) */
    url?: string;
    /** where /api lives; default '' (same origin) */
    apiBase?: string;
    WebSocket?: new (url: string) => WebSocketLike;
    fetch?: typeof fetch;
    RTCPeerConnection?: typeof RTCPeerConnection;
    storage?: StorageLike;
    timers?: Timers;
    random?: () => number;
    /** call `fn` when the page is hidden or closing (to upload saved progress); returns an unsubscribe */
    onHide?: (fn: () => void) => () => void;
    /** timing overrides for the mesh (tests) */
    mesh?: Partial<Pick<MeshOptions, 'relayAfter' | 'candidateBatch' | 'relayFlush' | 'pingEvery' | 'deadAfter'>>;
    /** timing overrides for accounts (tests) */
    saveDelay?: number;
    statDelay?: number;
}

/** createNet's result: the NetClient plus a way to shut it down for good */
export interface NetClientControl extends NetClient {
    dispose(): void;
}

export const PID_KEY = 'wobbleTown.pid.v2';
const PING_EVERY = 25000;
const RETRY_BASE = 1000, RETRY_MAX = 30000;

function defaultUrl(): string {
    const loc = globalThis.location;
    if (!loc) return 'ws://localhost/ws';
    return `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}/ws`;
}

function defaultOnHide(fn: () => void): () => void {
    const doc = globalThis.document, win = globalThis.window;
    if (!doc || !win) return () => {};
    const vis = () => { if (doc.visibilityState === 'hidden') fn(); };
    doc.addEventListener('visibilitychange', vis);
    win.addEventListener('pagehide', fn);
    return () => { doc.removeEventListener('visibilitychange', vis); win.removeEventListener('pagehide', fn); };
}

export function createNet(options: NetOptions = {}): NetClientControl {
    const timers = options.timers ?? defaultTimers;
    const storage = options.storage ?? defaultStorage();
    const random = options.random ?? Math.random;
    const WS = options.WebSocket ?? (globalThis.WebSocket as unknown as (new (url: string) => WebSocketLike) | undefined);
    const doFetch = options.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    const url = options.url ?? defaultUrl();
    const ev = new TypedEmitter<NetEvents>();

    let pid = safeGet(storage, PID_KEY) ?? '';
    if (!/^[0-9a-f]{16}$/.test(pid)) { pid = randomHex(16, random); safeSet(storage, PID_KEY, pid); }

    let status: NetStatus = 'off';
    let ws: WebSocketLike | null = null;
    let want = false, everConnected = false, refreshed = false;
    let hello: (() => { name: string; av: Avatar | null; tier: DeviceTier }) | null = null;
    let retryN = 0, retryTimer: unknown = null, pingTimer: unknown = null, pingSent = 0;
    let id: PlayerId | null = null, you: YouInfo | null = null, myAv: Avatar | null = null;
    let fund: FundView | null = null, supMe: SupMe | null = null, locks: GameLocks = {};
    let townEvents: TownEvent[] = [];
    /** a Wobux rain and its coins, kept for a UI that starts listening after the World said them */
    let rain: RainView | null = null;
    /** this connection is admin (kept the same way: an admin account is made admin right after the welcome) */
    let admin: AdminMsg | null = null;
    const coins = new Map<number, RainCoin>();
    const players = new Map<PlayerId, PublicPlayer>();
    const byN = new Map<number, PlayerId>();
    let motd = '', ice: IceServer[] = [], ping = 0, clockOffset = 0;
    let roomList: RoomSummary[] = [], room: RoomView | null = null, mesh: MeshControl | null = null;
    let party: PartyView | null = null;

    const accounts: AccountsControl = createAccounts({
        fetch: doFetch, storage, timers, apiBase: options.apiBase ?? '',
        saveDelay: options.saveDelay, statDelay: options.statDelay,
        changed: a => ev.emit('account', a),
        identity: () => { if (want) reconnectNow(); },
        daily: (d, got) => ev.emit('daily', d, got),
        px: (xp) => ev.emit('px', xp),
    });
    const offHide = (options.onHide ?? defaultOnHide)(() => { void accounts.flush(true); });

    function setStatus(s: NetStatus): void {
        if (s === status) return;
        status = s;
        ev.emit('status', s);
    }

    function send(m: C2S): void {
        if (ws && ws.readyState === 1) {
            try { ws.send(JSON.stringify(m)); } catch { /* closing */ }
        }
    }

    // ---------- connection ----------
    function open(): void {
        if (!WS) { setStatus('off'); return; }
        setStatus(everConnected ? 'retry' : 'connecting');
        let sock: WebSocketLike;
        try { sock = new WS(url); } catch (e) { console.warn('net: bad address', e); scheduleRetry(); return; }
        ws = sock;
        sock.binaryType = 'arraybuffer';
        sock.onopen = () => {
            if (ws !== sock) return;
            const h = hello?.() ?? { name: '', av: null, tier: 1 as DeviceTier };
            myAv = h.av;
            const m: C2S = { t: 'hello', v: PROTO, pid, name: h.name, av: h.av, tier: h.tier };
            if (accounts.token) m.tok = accounts.token;
            send(m);
        };
        sock.onmessage = e => { if (ws === sock) onMessage(e.data); };
        sock.onerror = () => { /* onclose follows */ };
        sock.onclose = () => {
            if (ws !== sock) return;
            ws = null;
            lost();
            if (want) scheduleRetry();
            else setStatus('off');
        };
    }

    function scheduleRetry(): void {
        if (retryTimer !== null) timers.clearTimeout(retryTimer);
        setStatus('retry');
        const wait = Math.min(RETRY_MAX, RETRY_BASE * 2 ** retryN * (0.8 + 0.4 * random()));
        retryN = Math.min(retryN + 1, 10);
        retryTimer = timers.setTimeout(() => { retryTimer = null; if (want && !ws) open(); }, wait);
    }

    function closeSocket(): void {
        const s = ws;
        ws = null;
        if (s) { try { s.close(1000, 'bye'); } catch { /* closed */ } }
    }

    /** the connection is gone: forget everything that belonged to it */
    function lost(quiet = false): void {
        if (pingTimer !== null) { timers.clearInterval(pingTimer); pingTimer = null; }
        const wasOn = id !== null;
        id = null; admin = null;
        if (status === 'on') setStatus(want ? 'retry' : 'off');
        setRoom(null);
        if (party) { party = null; ev.emit('party', null); }
        const gone = [...players.values()];
        players.clear(); byN.clear();
        for (const p of gone) ev.emit('leave', p);
        if (roomList.length) { roomList = []; ev.emit('rooms', roomList); }
        if (wasOn && want && !quiet) ev.emit('system', 'Lost the connection to the server · reconnecting');
    }

    function reconnectNow(): void {
        if (retryTimer !== null) { timers.clearTimeout(retryTimer); retryTimer = null; }
        retryN = 0;
        closeSocket();
        lost(true);
        open();
    }

    // ---------- rooms and the mesh ----------
    function setRoom(r: RoomView | null): void {
        const prev = room;
        room = r;
        if (r && id) {
            if (!mesh || mesh.room !== r.id) {
                mesh?.close();
                mesh = createMesh({
                    room: r.id, me: id, iceServers: ice, timers,
                    RTCPeerConnection: options.RTCPeerConnection,
                    signal: { sig: (to, d) => send({ t: 'sig', to, d }), rel: (to, d) => send({ t: 'rel', to, d }) },
                    ...options.mesh,
                });
            }
            mesh.setPeers([...r.members, ...r.waiting, ...r.watchers]);
        } else if (mesh) { mesh.close(); mesh = null; }
        if (prev !== null || r !== null) ev.emit('room', r, prev);
    }

    // ---------- incoming ----------
    function onMessage(data: unknown): void {
        if (typeof data === 'string') {
            if (data === 'pong') { ping = Math.max(0, timers.now() - pingSent); return; }
            let m: S2C;
            try { m = JSON.parse(data) as S2C; } catch { return; }
            if (!m || typeof m !== 'object') return;
            try { handle(m); } catch (e) { console.error('net: failed on', m.t, e); }
            return;
        }
        let buf: Uint8Array | null = null;
        if (data instanceof ArrayBuffer) buf = new Uint8Array(data);
        else if (ArrayBuffer.isView(data)) buf = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        if (!buf) return;
        for (const { n, payload } of decodeMoveDown(buf)) {
            const pid = byN.get(n);
            if (pid && pid !== id) ev.emit('move', pid, payload);
        }
    }

    function sendPing(): void {
        if (ws && ws.readyState === 1) { pingSent = timers.now(); try { ws.send('ping'); } catch { /* closing */ } }
    }

    function addPlayer(p: PublicPlayer): void {
        const old = players.get(p.id);
        if (old && byN.get(old.n) === p.id) byN.delete(old.n);
        players.set(p.id, p);
        byN.set(p.n, p.id);
    }

    function handle(m: S2C): void {
        switch (m.t) {
            case 'welcome': {
                id = m.id; you = m.you; motd = m.motd ?? ''; ice = m.ice ?? []; supMe = null; rain = null; coins.clear(); admin = null;   // the World says mine next, if I have an account
                clockOffset = m.now - timers.now();
                players.clear(); byN.clear();
                for (const p of m.players) if (p.id !== m.id) addPlayer(p);
                roomList = m.rooms ?? []; party = m.party ?? null;
                retryN = 0; everConnected = true;
                if (pingTimer !== null) timers.clearInterval(pingTimer);
                pingTimer = timers.setInterval(sendPing, PING_EVERY);
                sendPing();
                setStatus('on');
                ev.emit('welcome');
                ev.emit('rooms', roomList);
                ev.emit('party', party);
                setRoom(m.room ?? null);
                if (m.v !== PROTO) ev.emit('system', 'The game was updated · reload the page to keep playing online');
                if (!refreshed) { refreshed = true; void accounts.refresh(); }
                break;
            }
            case 'join': if (m.p.id !== id) { addPlayer(m.p); ev.emit('join', m.p); } break;
            case 'leave': {
                const p = players.get(m.id);
                if (!p) break;
                players.delete(m.id);
                if (byN.get(p.n) === m.id) byN.delete(p.n);
                ev.emit('leave', p);
                break;
            }
            case 'pav': {
                const p = players.get(m.id);
                if (p) { p.av = m.av; p.name = m.name; p.user = m.user; ev.emit('player', p); }
                break;
            }
            case 'pzone': { const p = players.get(m.id); if (p) { p.zone = m.z; ev.emit('player', p); } break; }
            case 'afk': { const p = players.get(m.id); if (p) { p.afk = m.on; ev.emit('player', p); } break; }
            case 'afkout': ev.emit('afkOut'); break;
            case 'chat': ev.emit('chat', m.id, m.text, false); break;
            case 'pchat': ev.emit('chat', m.id, m.text, true); break;
            case 'emote': ev.emit('emote', m.id, m.e); break;
            case 'tev': ev.emit('townEvent', m.f, m.d); break;
            case 'dm': ev.emit('dm', m.f, m.d); break;
            case 'tbl': ev.emit('table', { g: m.g, e: m.e, k: m.k, s: m.s, d: m.d, c: m.c }); break;
            case 'rng': ev.emit('rng', m); break;
            case 'rngfx': ev.emit('rngFx', m); break;
            case 'paura': {
                const p = players.get(m.id);
                if (p) { if (m.a) p.aura = m.a; else delete p.aura; if (m.id !== id) ev.emit('player', p); }
                ev.emit('aura', m.id, m.a);
                break;
            }
            case 'biome': ev.emit('biome', m); break;
            case 'fund': fund = m.f; ev.emit('fund', m); break;
            case 'glock': locks = m.l; ev.emit('glock', m); break;
            case 'job': case 'jobpay': ev.emit('job', m); break;
            case 'jtool': case 'jact': ev.emit('jtool', m); break;
            case 'tevs': townEvents = m.l; ev.emit('tevs', m.l); break;
            case 'wbx': ev.emit('live', m); break;
            case 'rain': rain = m.r; ev.emit('live', m); break;
            case 'coin': for (const c of m.c) coins.set(c.id, c); ev.emit('live', m); break;
            case 'coinx': coins.delete(m.id); ev.emit('live', m); break;
            case 'sup': if (m.me) supMe = m.me; ev.emit('sup', m); break;
            case 'supjoin': ev.emit('supJoin', m); break;
            case 'supfw': ev.emit('supFw', m); break;
            case 'supev': ev.emit('supEv', m); break;
            case 'psup': {
                if (m.id === id) {   // mine: `you` carries it
                    if (you) { const { sup: _old, ...rest } = you; you = m.sup ? { ...rest, sup: m.sup } : rest; }
                    ev.emit('sup', { t: 'sup' });
                    break;
                }
                const p = players.get(m.id);
                if (p) { if (m.sup) p.sup = m.sup; else delete p.sup; ev.emit('player', p); }
                break;
            }
            case 'sys': ev.emit('system', m.text); break;
            case 'announce': ev.emit('announce', m.text, m.secs); break;
            case 'clearchat': ev.emit('clearChat'); break;
            case 'party': party = m.p; ev.emit('party', party); break;
            case 'pinv': ev.emit('partyInvite', m.f, m.party, m.n); break;
            case 'pdecline': ev.emit('partyDecline', m.f); break;
            case 'pfollow': ev.emit('partyFollow', m.g, m.f, m.room); break;
            case 'perr': case 'rerr': ev.emit('error', m.e); break;
            case 'rooms': roomList = m.list; ev.emit('rooms', roomList); break;
            case 'room': setRoom(m.r); break;
            case 'rstart': setRoom(m.r); ev.emit('matchStart', m.r); break;
            case 'rend': ev.emit('matchEnd', m.res); break;
            case 'rleft': ev.emit('peerLeft', m.id); break;
            case 'rwatcher': ev.emit('watcher', m.id); break;
            case 'sig': mesh?.handleSig(m.f, m.d); break;
            case 'rel': mesh?.handleRel(m.f, m.d); break;
            case 'kicked': case 'banned':
                // the server closes the socket: don't knock on the door again
                want = false;
                ev.emit('kicked', m.t === 'banned', m.reason, m.until);
                break;
            case 'rename':
                if (you) you = { ...you, name: m.name, user: m.user, ...(m.acct ? { acct: m.acct } : {}) };
                if (m.acct || !m.filter) void accounts.refresh();   // an admin changed my username or locked my name: the account view says so
                if (myAv) myAv = { ...myAv, name: m.name, user: m.user };
                ev.emit('renamed', m.name, m.user, !!m.filter);
                break;
            case 'tp': ev.emit('teleport', m.x, m.y, m.z, m.by); break;
            case 'afx': {
                const { t: _t, ...fx } = m;
                // my Wobux changed: fetch the account again so every screen shows the new balance
                if (fx.k === 'wobux') void accounts.refresh();
                ev.emit('adminFx', fx);
                break;
            }
            case 'pflag': {
                const p = players.get(m.id);
                if (!p) break;
                if (m.hid) p.hid = true; else delete p.hid;
                if (m.adm) p.adm = true; else delete p.adm;
                ev.emit('player', p);
                break;
            }
            case 'admin': {
                const { t: _t, ...rest } = m;
                // only what says this connection is admin is kept: on, how it got there, and the latest state
                if (rest.ok) admin = { ok: true, ...(rest.auto || admin?.auto ? { auto: true } : {}), ...(rest.state ?? admin?.state ? { state: rest.state ?? admin?.state } : {}) };
                else if (rest.out) admin = null;
                ev.emit('admin', rest);
                break;
            }
        }
    }

    // ---------- the pieces of the contract ----------
    const rooms: Rooms = {
        get list() { return roomList; },
        get current() { return room; },
        get mesh() { return mesh; },
        get isHost() { return !!room && !!id && room.host === id; },
        get isSim() { return !!room && !!id && room.sim === id; },
        get isWatching() { return !!room && !!id && room.watchers.includes(id); },
        join(g, r, pick) { send({ t: 'rjoin', g, room: r, pick }); },
        watch(g, r) { send({ t: 'rwatch', g, room: r }); },
        leave() { send({ t: 'rleave' }); },
        ready(on) { send({ t: 'rready', on }); },
        setCfg(cfg) { send({ t: 'rcfg', cfg }); },
        setPick(pick) { send({ t: 'rpick', pick }); },
        start(roster, cfg) { send({ t: 'rstart', roster, cfg }); },
        end(res) { send({ t: 'rend', res }); },
    };

    const partyApi: Party = {
        get current() { return party; },
        invite(to) { send({ t: 'pinv', to }); },
        accept(p) { send({ t: 'pjoin', party: p }); },
        decline(p) { send({ t: 'pdecline', party: p }); },
        leave() { send({ t: 'pleave' }); },
        kick(pid) { send({ t: 'pkick', id: pid }); },
        makeLeader(pid) { send({ t: 'plead', id: pid }); },
    };

    const net: NetClientControl = {
        on<K extends keyof NetEvents>(e: K, fn: NetEvents[K]): Off { return ev.on(e, fn); },
        get status() { return status; },
        get id() { return id; },
        get you() { return you; },
        get fund() { return fund; },
        get locks() { return locks; },
        get townEvents() { return townEvents; },
        get rain() { return { r: rain, coins: [...coins.values()] }; },
        get supMe() { return supMe; },
        get admin() { return admin; },
        get players() { return players; },
        get motd() { return motd; },
        get iceServers() { return ice; },
        get ping() { return Math.round(ping); },
        serverNow() { return timers.now() + clockOffset; },
        connect(h) {
            hello = h;
            if (want && (ws || retryTimer !== null)) return;
            want = true;
            retryN = 0;
            open();
        },
        disconnect() {
            want = false;
            if (retryTimer !== null) { timers.clearTimeout(retryTimer); retryTimer = null; }
            closeSocket();
            lost();
            setStatus('off');
        },
        nameOf(pid) {
            if (pid === id) return you?.name ?? myAv?.name ?? 'Me';
            return players.get(pid)?.name ?? 'Player';
        },
        avatarOf(pid) {
            if (pid === id) return myAv;
            return players.get(pid)?.av ?? null;
        },
        sendMove(payload, rest) {
            if (ws && ws.readyState === 1 && id) { try { ws.send(encodeMoveUp(payload, rest)); } catch { /* closing */ } }
        },
        chat(text) { send({ t: 'chat', text }); },
        partyChat(text) { send({ t: 'pchat', text }); },
        emote(e) { send({ t: 'emote', e }); },
        setAvatar(av) { myAv = av; send({ t: 'av', av }); },
        setZone(z) { send({ t: 'zone', z }); },
        setAfk(on) { send({ t: 'afk', on }); },
        townEvent(d) { send({ t: 'tev', d }); },
        dm(to, d) { send({ t: 'dm', to, d }); },
        table(k, d) { send({ t: 'tbl', k, d }); },
        rng(k, id, n) { send({ t: 'rng', k, ...(id !== undefined ? { id } : {}), ...(n !== undefined ? { n } : {}) }); },
        sup(k, args) { send({ t: 'sup', k, ...args }); },
        coinPick(id) { send({ t: 'coin', id }); },
        job(m) { send({ t: 'job', ...m } as C2S); },
        rooms,
        party: partyApi,
        accounts,
        adminLogin(pw) { send({ t: 'alogin', pw }); },
        adminAct(action, args) { send({ ...(args ?? {}), t: 'a', a: action } as C2S); },
        dispose() {
            net.disconnect();
            offHide();
            accounts.dispose();
            ev.clear();
        },
    };
    return net;
}
