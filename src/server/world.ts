// The World: one Durable Object that every player's WebSocket (/ws) goes into.
//
// It holds who's online, chat, town movement, parties, rooms (lobbies that become matches), and the
// admin tools. It never sees match gameplay: players in a room connect to each other directly, and the
// World only passes their connection setup (`sig`) and, for pairs that can't connect, their messages (`rel`).
//
// Cost rules (Cloudflare free plan), which shape everything here:
//   - Incoming messages are billed, outgoing ones are free. So the World never asks clients to send more.
//   - Players live in memory (`players`). After the object wakes from hibernation they are rebuilt once
//     from the sockets' attachments. Attachments are written only when who a player is changes (name,
//     avatar, zone, afk, admin) and when they stop moving, never on every movement message.
//   - Town movement is collected and sent as ONE binary frame per player every TOWN_FLUSH_MS. No timer
//     is left pending when nothing is waiting, so the object can hibernate.
//   - Storage (rooms, parties, bans, mutes, motd) is written only when it changes, at most once per key per message.

import { DurableObject } from 'cloudflare:workers';
import { cleanName, cleanText, nameIsBad } from '../shared/filter';
import { decodeMoveUp, encodeMoveDown } from '../shared/frames';
import { GAMES, GAME_IDS, MAX_AVATAR_JSON, MAX_CHAT, MAX_MSG_BYTES, MAX_NAME, MAX_PARTY, MAX_PLAYERS, MAX_RATE, MAX_ROOMS_PER_GAME, MAX_ROOM_PEERS, TOWN_FLUSH_MS, isGameId, isLive, type GameId } from '../shared/games';
import { PROTO, type AdminState, type AdminStats, type Avatar, type DeviceTier, type Json, type PartyView, type PlayerId, type PublicPlayer, type RoomSummary, type RoomView, type S2C, type Zone } from '../shared/protocol';
import { acctFromToken, adminAccount, adminAccountStats, adminResetPassword, ensureSchema, userBad } from './accounts';
import { BUILT_IN_ADMINS, adminUsers } from './admins';
import { deleteTownEvent, payWobux, saveTownEvent, townEventsOf } from './townEvents';
import { COIN_FALL_MS, COIN_LIE_MS, COIN_SERVER_REACH, PAY_ALL_MAX, RAIN_NEAR_SHARE, RAIN_MAX_SECS, RAIN_MAX_TOTAL, RAIN_MIN_SECS, RAIN_MIN_TOTAL, rainCoins, type RainCoin, type RainView, type TownEvent } from '../shared/townEvents';
import { JOB_SHIFTS_DAY, JOB_SLACK, JOB_STEP_MS, JOB_TOP_SPEED, isJobId, pickStops, townSpot, type JobId, type JobSpot } from '../shared/jobs';
import { payShift, shiftsLeft } from './jobs';
import { decodeMove } from '../shared/townMove';
import { nameDecide, nameDevice, nameRequeue, nameScan, namesWaiting, renameAccount, setLock } from './names';
import { NAME_MSG } from '../shared/rules';
import { adminBoard, approve, giveWobux, postAd, removeAd, removeSuggestion } from './community';
import { Daily } from './daily';
import { MAX_SESSION_SECS, visitEnd, visitStart, visitorStats } from './visits';
import { ownedOf } from './shop';
import { premiumIn, stripUnowned } from '../shared/shop';
import { iceServers, turnReport, turnUsage } from './turn';
import { Analytics } from './analytics';
import { creditPlay } from './statcaps';
import { TABLE_TICK_MS, Tables, tableGameOf } from './tables';
import { RngServer, biomeName, type RngWho } from './rng';
import { isBiome } from '../shared/rng/biomes';
import { fixState, newState, type RngState } from '../shared/rng/roll';
import { isTableGame } from '../shared/casino/bank';
import { isPlinkoBin, ROWS as PLINKO_ROWS } from '../shared/casino/plinko';
import { isSlotRig, SYM_NAMES } from '../shared/casino/slots';
import { isMachineGame, MAX_RIG_N, setRig, type MachineGame } from './casino';
import { CORS, ipOf, isObj, jsonLen, randHex, str } from './util';
import { addSlot, adminSupport, gameLocksOf, setGameLock, closeTicket, dropSlot, fundOf, recordSupport, setFund, setSupPrefs, shownName, supMeOf, supRowOf, supTagOf, supportBad, ticketById, undoSupport, MAX_GIFT_CENTS, MAX_MONTHS, type SupportIn, type SupportOut } from './support';
import { FW_GAP_MS, JOIN_MSG_GAP_MS, JOIN_MSG_LEVEL, LEVEL_NAMES, fmtCents, levelOf, lockedText, milestoneOf, needFor, sameTag, type FundView, type GameLocks, type SupLevel, type SupTag } from '../shared/support';

const ADMIN_TRIES = 5, ADMIN_LOCK = 10 * 60 * 1000;   // wrong admin passwords per address before a 10 minute lock
const CHAT_GAP = 400;
/** a phone or tablet, from its User-Agent */
const MOBILE_RE = /Mobi|Android|iPhone|iPad|iPod/i;
/** the visitor's country, which the Worker passes on from Cloudflare (two letters, or '') */
const countryOf = (req: Request): string => { const c = (req.headers.get('X-WT-Country') ?? '').toUpperCase(); return /^[A-Z0-9]{2}$/.test(c) && c !== 'XX' ? c : ''; };
const MAX_PICK = 1000, MAX_CFG = 2000, MAX_ROSTER = 4000, MAX_RES = 4000, MAX_DM = 1000, MAX_TEV = 2000;
/** while moving, the newest position is also saved to the attachment at most this often (so a wake doesn't lose it) */
const MOVE_SAVE_MS = 5000;

/** what's kept in a socket's attachment: everything that must survive hibernation. Well under the 16 KiB limit (an avatar is at most 4,000 characters). */
interface Att {
    id: PlayerId; n: number; ip: string; hello: boolean; gone?: boolean;
    name: string; user: string; av: Avatar | null; zone: Zone; afk: boolean; guest: boolean; tier: DeviceTier;
    pid: string | null; acct: string; admin: boolean; forcedName: string;
    /** an account whose username an admin hasn't approved yet (names.ts): others see a Wobbler name */
    pend: boolean;
    /** the display name an admin locked this account to ('' = none): the name it asks for is ignored */
    lockn: string;
    /** admin powers: vanished from town, showing the admin badge, frozen in place by an admin */
    hid: boolean; badge: boolean; frozen: boolean;
    /** for the analytics: when they got in (ms), their device key, on a phone or tablet, their country ('' unknown) */
    at: number; vk: string; mob: boolean; cc: string;
    /** for the analytics: where their time is going now (see DayStats.where), and since when (ms) */
    wk: string; wt: number;
    /** the newest town movement payload */
    mv: Uint8Array | null;
    /** the Wobble RNG aura they wear ('' none): set only by RngServer, after it checked they have it */
    aura: string;
    /** a guest's Wobble RNG rolling (accounts keep theirs on D1): gone when they leave */
    rg: RngState | null;
    /** their supporter rank (support.ts), read when they log in and whenever it changes; whether they want a join message */
    sup: SupTag | null; sj: boolean;
}
/** a connection in memory: its attachment plus things that may be lost on hibernation */
interface Player extends Att {
    ws: WebSocket;
    helloing: boolean;
    chatT: number; muteNote: number; aloginT: number;
    rateT: number; rateN: number;
    mvSavedT: number;
    /** counts avatar changes, so a slow shop lookup can't overwrite a newer look */
    avSeq: number;
    /** for the analytics, sent when they leave: chat lines, Wobble RNG rolls, and seconds per place (see settle).
     *  Kept in memory only, so a session that outlives a hibernation reports less. */
    chatN?: number; rollN?: number; emoteN?: number; tp?: Record<string, number>;
    /** when they last launched supporter fireworks (memory only) */
    fwT?: number;
}
interface Room {
    id: string; g: GameId; state: 'lobby' | 'playing';
    host: PlayerId; sim: PlayerId;
    members: PlayerId[]; waiting: PlayerId[]; watchers: PlayerId[]; ready: PlayerId[];
    cfg: Json; picks: Record<PlayerId, Json>; roster: Json[] | null; seed: number; at: number;
}
interface Party { id: string; leader: PlayerId; members: PlayerId[]; invited: PlayerId[] }
interface Ban { k: string; pid: string | null; ip: string | null; name: string; reason: string; at: number; until: number; kick: boolean; /** a device key (a rejected username's device) */ vk?: string }

type Msg = Record<string, unknown>;
type StoreKey = 'rooms' | 'parties' | 'bans' | 'mutes' | 'motd' | 'afails' | 'daily' | 'world' | 'nobadge';

const ATT_KEYS = ['id', 'n', 'ip', 'hello', 'gone', 'name', 'user', 'av', 'zone', 'afk', 'guest', 'tier', 'pid', 'acct', 'admin', 'forcedName', 'pend', 'lockn', 'mv', 'hid', 'badge', 'frozen', 'at', 'vk', 'mob', 'cc', 'wk', 'wt', 'aura', 'rg', 'sup', 'sj'] as const;
const isTier = (v: unknown): v is DeviceTier => v === 0 || v === 1 || v === 2;
const rk = (g: GameId, id: string): string => g + ':' + id;
const without = <T>(a: T[], x: T): T[] => a.filter(v => v !== x);
const guestName = (): string => 'Wobbler' + (1000 + Math.floor(Math.random() * 9000));
const newRoom = (g: GameId, id: string, host: PlayerId): Room => ({ id, g, state: 'lobby', host, sim: host, members: [], waiting: [], watchers: [], ready: [], cfg: {}, picks: {}, roster: null, seed: 0, at: 0 });

export interface WorldStatus {
    online: number;
    games: Record<string, { rooms: number; playing: number; players: number }>;
    /** this month's TURN usage against the limit, when a limit is set up and has been read */
    turn: { gb: number; limit: number; at: number } | null;
}

export class World extends DurableObject<Env> {
    private players = new Map<PlayerId, Player>();
    private bySock = new Map<WebSocket, Player>();
    private rooms = new Map<string, Room>();
    /** player -> the room they're in (members, waiting or watching). Rebuilt whenever rooms change. */
    private roomIdx = new Map<PlayerId, Room>();
    private parties: Record<string, Party> = {};
    private bans: Ban[] = [];
    private mutes: Record<string, number> = {};
    private motd = '';
    private afails: Record<string, { n: number; t: number }> = {};
    /** the admins (by player key) who turned their admin badge off: it stays off the next time they're admin */
    private noBadge: Record<string, 1> = {};
    /** what admins set for everyone: a world event (gravity, speed, jump) and the town clock */
    private worldEv = { grav: 1, speed: 1, jump: 1 };
    private clock: { min: number; at: number; stop: boolean } | null = null;
    /** players whose movement changed since the last flush */
    private pending = new Set<PlayerId>();
    private flushTimer: ReturnType<typeof setTimeout> | null = null;
    private dirty = new Set<StoreKey>();
    /** today's and recent days' counts for the admin panel (daily.ts), and when they were last saved */
    private daily = new Daily(null);
    private dailyT = 0;
    /** greeted players right now */
    private onlineN = 0;
    /** the New Server Fund, read from D1 once and kept in step with every gift (support.ts) */
    private fund: FundView | null = null;
    /** the games locked to a rank (read from D1 the first time someone joins) */
    private locks: GameLocks | null = null;
    /** the admins' town events still to come or on (townEvents.ts): read once, then kept here */
    private tevs: TownEvent[] | null = null;
    /** a Wobux rain (shared/townEvents.ts): the coin values still to drop and when the next one goes, the coins lying
     *  about, and its timer. Only in memory: if the World restarts, the rain just ends (it never pays more than its total). */
    private rain: { v: RainView; start: number; todo: number[]; gap: number; next: number; coins: Map<number, RainCoin>; timer: ReturnType<typeof setInterval> } | null = null;
    private coinSeq = 0;
    /** when each account last had its join message said (so reconnecting doesn't say it again) */
    private joinSaid = new Map<string, number>();
    /** the casino's tables, dealt here (tables.ts), and the timer that runs their clocks while any is open */
    private tables = new Tables({
        db: this.env.DB,
        send: (id, m) => this.sendTo(id, m),
        peersOf: (g) => { const R = this.rooms.get(rk(g, 'main')); return R ? this.peers(R) : null; },
        roomOf: (g) => { const R = this.rooms.get(rk(g, 'main')); return R ? { cfg: R.cfg, roster: R.roster } : null; },
        acctOf: (id) => (this.players.get(id)?.acct ?? '').toLowerCase(),
        nameOf: (id) => this.players.get(id)?.name ?? 'Player',
    });
    private tableTimer: ReturnType<typeof setInterval> | null = null;
    /** PostHog (analytics.ts): events are batched for a few seconds, then sent */
    private an = new Analytics(this.env, (p) => this.ctx.waitUntil(p), 5000);
    /** Wobble RNG: rolls, potions, charms and drops, decided here (rng.ts) */
    private rng = new RngServer({
        db: this.env.DB,
        storage: this.ctx.storage,
        send: (id, m) => this.sendTo(id, m),
        broadcast: (m, except) => this.broadcast(m, except ? this.players.get(except) ?? null : null),
        wear: (who, a) => {
            // every connection of the account (or the one guest connection) wears it
            for (const q of this.helloed()) {
                if (who.lu ? q.acct.toLowerCase() !== who.lu : q.id !== who.id) continue;
                if (q.aura === a) continue;
                q.aura = a; this.saveAtt(q);
                this.broadcast({ t: 'paura', id: q.id, a });
            }
        },
        keepGuest: (id) => { const q = this.players.get(id); if (q) this.saveAtt(q); },
        connsOf: (who) => this.helloed().filter(q => (who.lu ? !q.guest && q.acct.toLowerCase() === who.lu : q.id === who.id)).map(q => q.id),
        track: (who, event, props) => { const q = this.players.get(who.id); if (q) this.capture(q, event, props); },
        rolled: (who, n) => { const q = this.players.get(who.id); if (q) q.rollN = (q.rollN ?? 0) + n; },
    });

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        // "ping" -> "pong" without waking the object (keeps connections alive, lets clients measure latency)
        ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
        void ctx.blockConcurrencyWhile(async () => {
            const s = await ctx.storage.get<unknown>(['rooms', 'parties', 'bans', 'mutes', 'motd', 'afails', 'daily', 'world', 'nobadge']);
            this.daily = new Daily(s.get('daily'));
            // the old game (same Worker, same storage) kept rooms as { game: { id: room } }: those are left behind
            const saved = s.get('rooms');
            for (const R of Array.isArray(saved) ? saved as Room[] : []) if (isGameId(R.g)) this.rooms.set(rk(R.g, R.id), R);
            this.parties = (s.get('parties') as Record<string, Party> | undefined) ?? {};
            this.bans = (s.get('bans') as Ban[] | undefined) ?? [];
            this.mutes = (s.get('mutes') as Record<string, number> | undefined) ?? {};
            this.motd = (s.get('motd') as string | undefined) ?? '';
            this.afails = (s.get('afails') as Record<string, { n: number; t: number }> | undefined) ?? {};
            this.noBadge = (s.get('nobadge') as Record<string, 1> | undefined) ?? {};
            const wd = s.get('world') as { ev?: World['worldEv']; clock?: World['clock'] } | undefined;
            if (wd?.ev) this.worldEv = wd.ev;
            this.clock = wd?.clock ?? null;
            // the players: from the sockets that are still open (this runs again after every wake)
            for (const ws of ctx.getWebSockets()) this.adopt(ws);
            this.pruneAfterWake();
            this.onlineN = this.helloed().length;
        });
    }

    // ---------- connections ----------
    override async fetch(req: Request): Promise<Response> {
        if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket upgrade', { status: 426, headers: CORS });
        if (this.players.size >= MAX_PLAYERS) { this.an.capture('server', 'server_full', { players: this.players.size }, true); return new Response('Server full', { status: 503, headers: CORS }); }
        const pair = new WebSocketPair();
        const [client, server] = [pair[0], pair[1]];
        this.ctx.acceptWebSocket(server);
        let id = randHex(4);
        while (this.players.has(id)) id = randHex(4);
        const p: Player = {
            ws: server, id, n: this.freeN(), ip: ipOf(req), hello: false,
            name: '', user: '', av: null, zone: 'town', afk: false, guest: true, tier: 0, pid: null, acct: '', admin: false, forcedName: '', pend: false, lockn: '', mv: null, hid: false, badge: false, frozen: false,
            at: 0, vk: '', mob: MOBILE_RE.test(req.headers.get('User-Agent') ?? ''), cc: countryOf(req), wk: '', wt: 0, aura: '', rg: null, sup: null, sj: true,
            helloing: false, chatT: 0, muteNote: 0, aloginT: 0, rateT: 0, rateN: 0, mvSavedT: 0, avSeq: 0,
        };
        this.players.set(id, p); this.bySock.set(server, p);
        this.saveAtt(p);
        return new Response(null, { status: 101, webSocket: client });
    }

    /** for GET /api/status */
    async status(): Promise<WorldStatus> {
        const games: WorldStatus['games'] = {};
        for (const g of GAME_IDS) games[g] = { rooms: 0, playing: 0, players: 0 };
        for (const R of this.rooms.values()) { const s = games[R.g]!; s.rooms++; if (R.state === 'playing') s.playing++; s.players += R.members.length; }
        return { online: this.helloed().length, games, turn: turnUsage(this.env) };
    }

    /** a socket from before hibernation: make its player again from the attachment */
    private adopt(ws: WebSocket): Player | null {
        let a: Att | null = null;
        try { a = ws.deserializeAttachment() as Att | null; } catch { a = null; }
        if (!a || !a.id || a.gone) return null;
        const old = this.players.get(a.id);
        if (old) { old.ws = ws; this.bySock.set(ws, old); return old; }
        // (attachments from before Wobble RNG have no aura or guest rolling)
        const p: Player = { ...a, mv: a.mv ? new Uint8Array(a.mv) : null, aura: typeof a.aura === 'string' ? a.aura : '', rg: a.rg ? fixState(a.rg) : null, sup: a.sup ?? null, sj: a.sj ?? true, ws, helloing: false, chatT: 0, muteNote: 0, aloginT: 0, rateT: 0, rateN: 0, mvSavedT: 0, avSeq: 0 };
        this.players.set(p.id, p); this.bySock.set(ws, p);
        return p;
    }
    private sock(ws: WebSocket): Player | null { return this.bySock.get(ws) ?? this.adopt(ws); }
    private saveAtt(p: Player): void {
        const a: Record<string, unknown> = {};
        for (const k of ATT_KEYS) a[k] = p[k];
        try { p.ws.serializeAttachment(a); }
        catch {   // can't happen with the size caps, but never lose the connection over it: keep it without the avatar
            try { p.ws.serializeAttachment({ ...a, av: null }); } catch { /* socket closing */ }
        }
    }
    private freeN(): number {
        const used = new Set<number>(); for (const p of this.players.values()) used.add(p.n);
        let n = 1; while (used.has(n)) n++;
        return n;
    }
    private helloed(): Player[] { const out: Player[] = []; for (const p of this.players.values()) if (p.hello) out.push(p); return out; }
    private send(p: Player, msg: S2C | string): void { try { p.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); } catch { /* socket closing */ } }
    private sendTo(id: PlayerId, msg: S2C | string): void { const p = this.players.get(id); if (p?.hello) this.send(p, msg); }
    /** to every greeted player, except one */
    private broadcast(msg: S2C, except: Player | null = null): void {
        const s = JSON.stringify(msg);
        for (const p of this.players.values()) if (p.hello && p !== except) this.send(p, s);
    }
    private sendMany(ids: Iterable<PlayerId>, msg: S2C): void { const s = JSON.stringify(msg); for (const id of ids) this.sendTo(id, s); }
    private pub(p: Player): PublicPlayer {
        return { id: p.id, n: p.n, name: p.name, user: p.user, av: p.av, zone: p.zone, afk: p.afk, guest: p.guest, tier: p.tier, ...(p.hid ? { hid: true } : {}), ...(p.admin && p.badge ? { adm: true } : {}), ...(p.aura ? { aura: p.aura } : {}), ...(p.sup ? { sup: p.sup } : {}) };
    }

    // ---------- storage: written once per changed key, after the current message ----------
    private mark(k: StoreKey): void {
        if (!this.dirty.size) queueMicrotask(() => this.writeDirty());
        this.dirty.add(k);
    }
    private writeDirty(): void {
        const keys = [...this.dirty]; this.dirty.clear();
        const out: Record<string, unknown> = {};
        for (const k of keys) out[k] = k === 'rooms' ? [...this.rooms.values()] : k === 'parties' ? this.parties : k === 'bans' ? this.bans : k === 'mutes' ? this.mutes : k === 'motd' ? this.motd : k === 'daily' ? this.daily.save() : k === 'world' ? { ev: this.worldEv, clock: this.clock } : k === 'nobadge' ? this.noBadge : this.afails;
        void this.ctx.storage.put(out);
    }
    /** save the daily counts: right away, or at most once a minute */
    private touchDaily(now: number, force = false): void {
        if (force || now - this.dailyT > 60_000) { this.dailyT = now; this.mark('daily'); }
    }
    /** after a wake (or a restart that lost sockets): forget rooms and parties of players who are gone */
    private pruneAfterWake(): void {
        const live = (id: PlayerId): boolean => !!this.players.get(id)?.hello;
        let roomsChanged = false, partiesChanged = false;
        for (const [key, R] of this.rooms) {
            const before = JSON.stringify([R.members, R.waiting, R.watchers, R.host, R.sim]);
            R.members = R.members.filter(live); R.waiting = R.waiting.filter(live); R.watchers = R.watchers.filter(live);
            R.ready = R.ready.filter(id => R.members.includes(id));
            for (const id of Object.keys(R.picks)) if (!live(id)) delete R.picks[id];
            if (!R.members.length && !R.waiting.length) { this.rooms.delete(key); roomsChanged = true; continue; }
            if (!R.members.length) { const w = R.waiting; Object.assign(R, newRoom(R.g, R.id, w[0]!)); R.members = w; }
            if (!R.members.includes(R.host)) R.host = R.members[0]!;
            if (!R.members.includes(R.sim)) R.sim = R.state === 'playing' ? this.pickSim(R) : R.host;
            if (JSON.stringify([R.members, R.waiting, R.watchers, R.host, R.sim]) !== before) roomsChanged = true;
        }
        for (const P of Object.values(this.parties)) {
            const before = P.members.length + P.invited.length;
            P.members = P.members.filter(live); P.invited = P.invited.filter(live);
            if (!P.members.length) { delete this.parties[P.id]; partiesChanged = true; continue; }
            if (!P.members.includes(P.leader)) { P.leader = P.members[0]!; partiesChanged = true; }
            if (P.members.length + P.invited.length !== before) partiesChanged = true;
        }
        this.reindex();
        if (roomsChanged) this.mark('rooms');
        if (partiesChanged) this.mark('parties');
    }

    // ---------- messages ----------
    override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
        const p = this.sock(ws); if (!p || p.gone) return;
        const now = Date.now();
        this.daily.msg(now, this.onlineN); this.touchDaily(now);
        if (now - p.rateT > 1000) { p.rateT = now; p.rateN = 0; }
        if (++p.rateN > MAX_RATE) return;
        if (typeof raw !== 'string') {
            if (p.hello && raw.byteLength <= MAX_MSG_BYTES) this.move(p, new Uint8Array(raw), now);
            return;
        }
        if (raw.length > MAX_MSG_BYTES) return;
        let m: unknown; try { m = JSON.parse(raw); } catch { return; }
        if (!isObj(m) || typeof m.t !== 'string') return;
        if (m.t === 'hello') { await this.hello(p, m); return; }
        if (!p.hello) return;
        try { this.handle(p, m, now); } catch (e) { this.an.exception(e, 'ws:' + m.t, p.pid); throw e; }
    }
    override async webSocketClose(ws: WebSocket): Promise<void> { const p = this.sock(ws); if (p) this.drop(p); }
    override async webSocketError(ws: WebSocket): Promise<void> { const p = this.sock(ws); if (p) this.drop(p); }

    /** a player leaves (closed, kicked or banned) */
    private drop(p: Player, code = 1000, reason = 'bye'): void {
        if (p.gone) return;
        const was = p.hello;
        p.gone = true; p.hello = false;
        this.saveAtt(p);
        this.players.delete(p.id); this.bySock.delete(p.ws); this.pending.delete(p.id); if (this.shifts.delete(p.id)) this.broadcast({ t: 'jtool', id: p.id, j: null }, p);
        if (was) {
            this.onlineN = this.helloed().length;
            this.settle(p, Date.now());
            if (p.at) {
                const now = Date.now(), secs = Math.min(MAX_SESSION_SECS, Math.max(0, now - p.at) / 1000);
                this.daily.leave(now, secs); this.touchDaily(now);
                if (p.vk) void visitEnd(this.env.DB, p.vk, now, secs).catch((e: unknown) => console.warn('visit end failed', e));
                // seconds in each place (secs_town, secs_play_kart...), plus totals across every game so a chart can add them up
                const places: Record<string, number> = { secs_playing: 0, secs_lobby: 0, secs_watching: 0 };
                for (const [k, v] of Object.entries(p.tp ?? {})) {
                    places['secs_' + k.replace(':', '_')] = Math.round(v);
                    const total = k.startsWith('play:') ? 'secs_playing' : k.startsWith('lobby:') ? 'secs_lobby' : k.startsWith('watch:') ? 'secs_watching' : '';
                    if (total) places[total] += v;
                }
                places.secs_playing = Math.round(places.secs_playing); places.secs_lobby = Math.round(places.secs_lobby); places.secs_watching = Math.round(places.secs_watching);
                this.capture(p, 'session_ended', { seconds: Math.round(secs), chats: p.chatN ?? 0, rolls: p.rollN ?? 0, emotes: p.emoteN ?? 0, kicked: code !== 1000, ...places });
            }
            this.leaveRoom(p.id);
            this.leaveParty(p.id);
            // the account's Wobble RNG rolling goes to D1 now (once its last connection has gone)
            this.rng.gone(p.id);
            if (!p.guest && p.acct && !this.helloed().some(q => q.acct.toLowerCase() === p.acct.toLowerCase())) this.rng.left(p.acct.toLowerCase());
            for (const P of Object.values(this.parties)) if (P.invited.includes(p.id)) {
                P.invited = without(P.invited, p.id);
                if (P.members.length <= 1 && !P.invited.length) { delete this.parties[P.id]; this.sendParty(null, P.members); } else this.sendParty(P);
                this.mark('parties');
            }
            this.broadcast({ t: 'leave', id: p.id });
        }
        try { p.ws.close(code, reason); } catch { /* already closed */ }
    }

    private async hello(p: Player, m: Msg): Promise<void> {
        if (p.hello || p.helloing) return;
        p.helloing = true;
        if (m.v !== PROTO) {
            this.an.capture(str(m.pid, 40), 'session_refused', { why: 'old_version' }, true);
            this.send(p, { t: 'sys', text: 'This game is out of date · reload the page' });
            this.drop(p, 4001, 'old version');
            return;
        }
        // logged in: the account decides your username and player key · otherwise you're a guest
        // the visit is counted per device key (see visits.ts), alongside the other lookups so joining doesn't wait longer
        const vk = str(m.pid, 40), t0 = Date.now();
        const [acct, ice, vis] = await Promise.all([
            m.tok ? acctFromToken(this.env.DB, m.tok).catch(() => null) : Promise.resolve(null),
            iceServers(this.env),
            vk ? ensureSchema(this.env.DB).then(() => visitStart(this.env.DB, vk, t0)).catch((e: unknown) => { console.warn('visit start failed', e); return null; }) : Promise.resolve(null),
        ]);
        if (p.gone) return;
        p.guest = !acct; p.acct = acct ? acct.u : '';
        p.pend = acct?.nst === 'wait';
        // an older username that the filter now catches: back in the queue, shown as a Wobbler until an admin decides
        if (acct && !acct.nst && !acct.lockn && nameIsBad(acct.u)) {
            p.pend = true;
            void nameRequeue(this.env.DB, acct.lu, acct.u).catch((e: unknown) => console.warn('requeue failed', e));
        }
        p.pid = acct ? acct.pid : (str(m.pid, 40) || null);
        p.vk = vk;
        const ban = this.banFor(p);
        if (ban) {
            this.capture(p, 'session_refused', { why: ban.kick ? 'kicked' : 'banned' });
            this.send(p, { t: ban.kick ? 'kicked' : 'banned', reason: ban.reason, until: ban.until });
            this.drop(p, 4003, 'banned');
            return;
        }
        // their supporter rank, and the fund (read once, then kept here)
        const [supRow, fund, locks, tevs] = await Promise.all([
            acct ? supRowOf(this.env.DB, acct.lu).catch((e: unknown) => { console.warn('supporter read failed', e); return null; }) : Promise.resolve(null),
            this.fundNow(),
            this.locksNow(),
            this.tevsNow(),
        ]);
        if (p.gone) return;
        p.sup = supTagOf(supRow, Date.now()); p.sj = supRow ? !!supRow.joinmsg : true;
        const asked = str(m.name, MAX_NAME);
        let renamed = false;
        if (p.guest || p.pend) {   // guests are Wobbler and a number, nothing else, and so is a username an admin hasn't approved yet
            p.name = /^Wobbler\d{4}$/.test(asked) ? asked : guestName(); p.user = p.name;
            if (p.pend) void nameDevice(this.env.DB, acct!.lu, vk).catch(() => undefined);
        } else {
            p.user = acct!.u;
            p.lockn = acct!.lockn ?? '';
            p.name = p.lockn || asked || acct!.u;   // a name an admin locked wins
            if (nameIsBad(p.name)) { p.name = cleanName(p.name, acct!.u); renamed = true; }   // a bad name is swapped and the player is told
        }
        p.av = isObj(m.av) && jsonLen(m.av) <= MAX_AVATAR_JSON ? { ...(m.av as Avatar), name: p.name, user: p.user } : null;
        if (p.av) {   // shop items only for those who bought them (guests own none)
            const owned = acct && premiumIn(p.av).length ? await ownedOf(this.env.DB, acct.lu).catch(() => []) : [];
            if (p.gone) return;
            p.av = stripUnowned(p.av, owned);
        }
        p.tier = isTier(m.tier) ? m.tier : 0;
        // an admin account (ADMIN_USERS) is admin as soon as it logs in: no password to type
        // (even with its username still waiting for review: it was named by whoever runs the server, and can approve it)
        // the server's owners (BUILT_IN_ADMINS) too, but only once their username is approved.
        // Made admin before anyone hears it joined, so the admin badge is on its first appearance.
        const autoAdmin = !!acct && (adminUsers(this.env).has(acct.lu) || (BUILT_IN_ADMINS.has(acct.lu) && !p.pend));
        if (autoAdmin) this.makeAdmin(p);
        p.zone = 'town'; p.hello = true; p.helloing = false;
        p.at = Date.now(); p.vk = vk; p.wk = 'town'; p.wt = p.at;
        this.saveAtt(p);
        this.onlineN = this.helloed().length;
        this.daily.join(p.at, p.pid, p.acct, this.onlineN);
        if (vis?.visit) this.daily.visit(p.at, vis.fresh, p.mob, p.cc);
        this.capture(p, 'session_started', { new_visit: !!vis?.visit, first_visit: !!vis?.fresh, mobile: p.mob, tier: p.tier, country: p.cc || null, name_waiting: p.pend, online: this.onlineN });
        this.touchDaily(p.at, true);
        const others = this.helloed().filter(o => o !== p);
        this.send(p, {
            t: 'welcome', v: PROTO, id: p.id, n: p.n,
            you: { name: p.name, user: p.user, acct: p.acct, guest: p.guest, pid: p.pid, ...(p.sup ? { sup: p.sup } : {}) },
            players: others.map(o => this.pub(o)), rooms: this.allRooms(), room: null, party: null,
            motd: this.motd, ice, now: Date.now(),
        });
        // where everyone in town is standing right now
        try { p.ws.send(encodeMoveDown(others.filter(o => o.zone === 'town' && o.mv).map(o => ({ n: o.n, payload: o.mv! })))); } catch { /* closing */ }
        if (renamed) this.send(p, { t: 'rename', name: p.name, user: p.user, filter: true });
        if (!p.guest && !p.pend && nameIsBad(p.user)) { p.user = p.name = p.lockn || guestName(); this.saveAtt(p); }   // never show a bad username
        if (p.pend) this.send(p, { t: 'sys', text: NAME_MSG.waiting });
        if (fund) this.send(p, { t: 'fund', f: fund });
        this.send(p, { t: 'glock', l: locks });
        this.send(p, { t: 'tevs', l: tevs });
        // who's on a shift, holding their job's tool
        for (const [id, S] of this.shifts) if (id !== p.id) this.send(p, { t: 'jtool', id, j: S.j });
        if (this.rain) {
            if (this.rain.todo.length) this.send(p, { t: 'rain', r: this.rain.v });
            if (this.rain.coins.size) this.send(p, { t: 'coin', c: [...this.rain.coins.values()] });
        }
        if (!p.guest) this.send(p, { t: 'sup', me: supMeOf(supRow) });
        this.broadcast({ t: 'join', p: this.pub(p) }, p);
        this.joinMessage(p);
        // the admin account made admin above hears it (the client keeps this until its admin panel is ready to listen)
        if (autoAdmin) {
            console.log(`ADMIN_USERS: ${acct!.u} logged in as admin${p.pend ? ' (username still waiting for review)' : ''}`);
            this.send(p, { t: 'admin', ok: true, auto: true, state: this.adminState(p) });
        }
        // what admins set for everyone
        const ev = this.worldEv;
        if (ev.grav !== 1 || ev.speed !== 1 || ev.jump !== 1) this.send(p, { t: 'afx', k: 'world', ...ev });
        if (this.clock) this.send(p, { t: 'afx', k: 'time', min: this.clockNow(Date.now()), stop: this.clock.stop });
        if (p.frozen) this.send(p, { t: 'afx', k: 'freeze', on: true });
        // the weather over the Lucky Shrine, and the Wobble RNG aura the account wears (a guest starts with none)
        const biome = this.rng.biomeIfOn(Date.now());
        if (biome) this.send(p, { t: 'biome', b: biome.id, until: biome.until, nx: biome.nx });
        if (!p.guest) {
            const lu = p.acct.toLowerCase();
            void this.rng.auraOf(lu).then((a) => {
                if (!a || p.gone || !p.hello || p.acct.toLowerCase() !== lu || p.aura === a) return;
                p.aura = a; this.saveAtt(p);
                this.broadcast({ t: 'paura', id: p.id, a });
            });
        }
    }

    // ---------- supporters (support.ts, shared/support.ts) ----------
    /** the New Server Fund, read from D1 the first time it's needed */
    private async fundNow(): Promise<FundView | null> {
        if (this.fund) return this.fund;
        try { await ensureSchema(this.env.DB); this.fund = await fundOf(this.env.DB); } catch (e) { console.warn('fund read failed', e); }
        return this.fund;
    }

    /** the games locked to a rank, read from D1 the first time they're needed (none if that fails) */
    private async tevsNow(): Promise<TownEvent[]> {
        if (this.tevs) return this.tevs.filter((e) => e.end > Date.now());
        try { await ensureSchema(this.env.DB); this.tevs = await townEventsOf(this.env.DB); } catch (e) { console.warn('town events read failed', e); }
        return this.tevs ?? [];
    }

    /** where a player in town last said they were (their newest move), or null */
    // ---------- jobs around town (shared/jobs.ts, paid by jobs.ts) ----------
    /** each player's shift: the stops, the one they're on, and when the last one counted */
    private shifts = new Map<string, { j: JobId; stops: JobSpot[]; i: number; t: number }>();

    /** start a shift, count a stop (the World checks you're standing there), or quit */
    private async job(p: Player, m: Msg): Promise<void> {
        const now = Date.now();
        if (m.k === 'quit') { if (this.shifts.delete(p.id)) this.broadcast({ t: 'jtool', id: p.id, j: null }); this.sendTo(p.id, { t: 'job', s: null }); return; }
        if (p.guest || !p.acct) { this.sendTo(p.id, { t: 'job', s: null, e: 'Make a free account to work jobs and earn Gold Chips' }); return; }
        if (m.k === 'start') {
            if (!isJobId(m.j)) return;
            const left = await shiftsLeft(this.env.DB, p.acct.toLowerCase(), now);
            if (p.gone) return;
            if (!left) { this.sendTo(p.id, { t: 'job', s: null, left: 0, e: `That's all ${JOB_SHIFTS_DAY} shifts for today. Come back tomorrow!` }); return; }
            const stops = pickStops(m.j, Math.random);
            this.shifts.set(p.id, { j: m.j, stops, i: 0, t: now });
            this.sendTo(p.id, { t: 'job', s: { j: m.j, stops, i: 0 }, left });
            // everyone sees the job's tool in my hands (a broom, a watering can, a parcel) until the shift ends
            this.broadcast({ t: 'jtool', id: p.id, j: m.j });
            return;
        }
        // a stop: the one I'm on, with me standing there, not sooner than I could have got there
        const S = this.shifts.get(p.id);
        if (!S || m.k !== 'hit' || m.i !== S.i) return;
        const stop = S.stops[S.i]!, at = this.posOf(p), prev = S.i ? S.stops[S.i - 1]! : null;
        if (!at || Math.hypot(at.x - stop.x, at.z - stop.z) > stop.r + JOB_SLACK) { this.sendTo(p.id, { t: 'job', s: { j: S.j, stops: S.stops, i: S.i } }); return; }
        const soonest = Math.max(JOB_STEP_MS, prev ? (Math.hypot(stop.x - prev.x, stop.z - prev.z) / JOB_TOP_SPEED) * 1000 : 0);
        if (now - S.t < soonest) return;
        S.i++; S.t = now;
        this.broadcast({ t: 'jact', id: p.id, j: S.j });   // sweep, water or hand over the parcel, where everyone sees
        if (S.i < S.stops.length) { this.sendTo(p.id, { t: 'job', s: { j: S.j, stops: S.stops, i: S.i } }); return; }
        // done: pay it (once: the shift is gone before the pay is asked for)
        this.shifts.delete(p.id);
        this.broadcast({ t: 'jtool', id: p.id, j: null });
        const r = await payShift(this.env.DB, p.acct.toLowerCase(), S.j, now);   // the account's key is lowercase (p.acct is the name as typed)
        if ('e' in r) { this.sendTo(p.id, { t: 'job', s: null, left: 0, e: r.e }); return; }
        this.sendTo(p.id, { t: 'jobpay', j: S.j, chips: r.chips, xp: r.xp, left: r.left });
    }

    private posOf(p: Player): { x: number; y: number; z: number } | null {
        if (!p.mv || p.zone !== 'town') return null;
        const s = decodeMove(p.mv)?.samples;
        const last = s?.[s.length - 1];
        return last && [last.x, last.y, last.z].every(Number.isFinite) ? { x: last.x, y: last.y, z: last.z } : null;
    }

    /** a Wobux rain starts: `total` Wobux in coins, dropped evenly over `secs` all over town (and around the players in it) */
    private startRain(total: number, secs: number, now: number): void {
        this.stopRain();
        const todo = rainCoins(total, secs), end = now + secs * 1000;
        const v: RainView = { id: randHex(4), end, total };
        this.rain = { v, start: now, todo, gap: (secs * 1000) / todo.length, next: now, coins: new Map(), timer: setInterval(() => this.rainTick(), 250) };
        this.broadcast({ t: 'rain', r: v });
        this.rainTick();
    }

    /** the rain's clock: drop the coins that are due, take away the ones that have lain too long, and end it when
     *  everything has dropped and nothing is left lying about */
    private rainTick(): void {
        const R = this.rain; if (!R) return;
        const now = Date.now(), drop: RainCoin[] = [];
        if (R.todo.length) {
            const spots = this.helloed().map((q) => this.posOf(q)).filter((x): x is { x: number; y: number; z: number } => !!x);
            while (R.todo.length && now >= R.next && drop.length < 40) {
                // most land all over town, on open ground (a plaza path, the ring road's sidewalk, by a landmark); some
                // around someone in town, so everyone has a few close by
                let x: number, y: number, z: number;
                if (spots.length && Math.random() < RAIN_NEAR_SHARE) {
                    const at = spots[Math.floor(Math.random() * spots.length)]!, a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 14;
                    x = at.x + Math.cos(a) * r; y = at.y; z = at.z + Math.sin(a) * r;
                } else {
                    const at = townSpot(Math.random);
                    x = at.x; y = 0.5; z = at.z;
                }
                const c: RainCoin = { id: ++this.coinSeq, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, z: Math.round(z * 10) / 10, v: R.todo.shift()!, at: now };
                R.coins.set(c.id, c); drop.push(c);
                R.next += R.gap;
            }
            if (drop.length) this.broadcast({ t: 'coin', c: drop });
            if (!R.todo.length) this.broadcast({ t: 'rain', r: null });   // the last coin is down: the banner goes, the coins stay a while
        }
        for (const c of R.coins.values()) {
            if (now - c.at > COIN_FALL_MS + COIN_LIE_MS) { R.coins.delete(c.id); this.broadcast({ t: 'coinx', id: c.id, by: '' }); }
        }
        if (!R.todo.length && !R.coins.size) { clearInterval(R.timer); this.rain = null; }
    }

    /** stop a rain now: no more coins, and the ones lying about go (what nobody picked up is never paid) */
    private stopRain(): void {
        const R = this.rain; if (!R) return;
        clearInterval(R.timer); this.rain = null;
        if (R.todo.length) this.broadcast({ t: 'rain', r: null });
        for (const id of R.coins.keys()) this.broadcast({ t: 'coinx', id, by: '' });
    }

    /** someone walked into a rain coin: theirs if it's still there, they're near it and they have an account */
    private async coinPick(p: Player, idIn: unknown, now: number): Promise<void> {
        const R = this.rain, id = Math.trunc(Number(idIn));
        const c = R?.coins.get(id);
        if (!R || !c || p.zone !== 'town') return;   // gone already: someone was quicker
        if (p.guest || !p.acct) { this.send(p, { t: 'rerr', e: 'Make an account to keep Wobux' }); return; }
        if (now - c.at < 300) return;
        const at = this.posOf(p);
        if (!at || Math.hypot(at.x - c.x, at.z - c.z) > COIN_SERVER_REACH) return;
        R.coins.delete(id);   // taken now, before D1 answers, so it can never be paid twice
        this.broadcast({ t: 'coinx', id, by: p.id });
        const lu = p.acct.toLowerCase();
        const w = (await payWobux(this.env.DB, [{ lu, n: c.v }]).catch((e: unknown) => { console.warn('rain coin pay failed', e); return new Map<string, number>(); })).get(lu);
        if (w === undefined) return;
        for (const q of this.helloed()) if (!q.guest && q.acct.toLowerCase() === lu) this.send(q, { t: 'wbx', n: c.v, w, why: 'coin' });
    }

    private async locksNow(): Promise<GameLocks> {
        if (this.locks) return this.locks;
        try { await ensureSchema(this.env.DB); this.locks = await gameLocksOf(this.env.DB); } catch (e) { console.warn('locks read failed', e); }
        return this.locks ?? {};
    }

    /** a VIP+ or better arrived: the town hears (once in a while per account, so reconnecting doesn't repeat it) */
    private joinMessage(p: Player): void {
        if (p.guest || p.pend || p.hid || !p.sup || !p.sj || levelOf(p.sup) < JOIN_MSG_LEVEL) return;
        const lu = p.acct.toLowerCase(), now = Date.now();
        if (now - (this.joinSaid.get(lu) ?? 0) < JOIN_MSG_GAP_MS) return;
        this.joinSaid.set(lu, now);
        if (this.joinSaid.size > 500) for (const [k, t] of this.joinSaid) if (now - t > JOIN_MSG_GAP_MS) this.joinSaid.delete(k);
        this.broadcast({ t: 'supjoin', id: p.id, name: p.name, sup: p.sup });
    }

    /** a player's supporter request: my support, fireworks, or my glow and join message */
    private async supMsg(p: Player, m: Msg, now: number): Promise<void> {
        if (p.guest || !p.acct) { this.send(p, { t: 'sup', e: 'Make a free account to become a supporter' }); return; }
        const lu = p.acct.toLowerCase(), db = this.env.DB;
        switch (m.k) {
            case 'hi': {
                const r = await supRowOf(db, lu).catch(() => null);
                this.send(p, { t: 'sup', me: supMeOf(r) });
                this.setSup(lu, supTagOf(r, now), r ? !!r.joinmsg : true);
                return;
            }
            case 'fw': {   // fireworks where I stand, for everyone in town to see
                const lv = levelOf(p.sup);
                if (!p.sup || !lv) { this.send(p, { t: 'sup', e: 'Fireworks are a supporter perk · open Supporters in the menu' }); return; }
                if (p.zone !== 'town') return;
                const x = Number(m.x), y = Number(m.y), z = Number(m.z);
                if (![x, y, z].every(Number.isFinite) || Math.abs(x) > 800 || Math.abs(z) > 800 || y < -50 || y > 500) return;
                const wait = (p.fwT ?? 0) + FW_GAP_MS[lv] - now;
                if (wait > 0) { this.send(p, { t: 'sup', e: `Fireworks are ready again in ${Math.ceil(wait / 1000)}s` }); return; }
                p.fwT = now;
                this.broadcast({ t: 'supfw', id: p.id, x, y, z, sup: p.sup }, p);
                return;
            }
            case 'set': {   // my glow and my join message
                const glow = typeof m.glow === 'string' ? str(m.glow, 16) : undefined, join = typeof m.join === 'boolean' ? m.join : undefined;
                const r = await setSupPrefs(db, lu, glow, join, now).catch((e: unknown) => { console.warn('sup prefs', e); return { e: 'That didn\'t save · try again' }; });
                if ('e' in r) { this.send(p, { t: 'sup', e: r.e }); return; }
                this.send(p, { t: 'sup', me: supMeOf(r) });
                this.setSup(lu, supTagOf(r, now), !!r.joinmsg);
                return;
            }
        }
    }

    /** an account's supporter tag is now `sup`: every connection on it shows it, and everyone hears if it changed */
    private setSup(lu: string, sup: SupTag | null, sj: boolean): void {
        for (const q of this.helloed()) {
            if (q.guest || q.acct.toLowerCase() !== lu) continue;
            const changed = !sameTag(q.sup, sup);
            q.sup = sup; q.sj = sj; this.saveAtt(q);
            if (changed) this.broadcast({ t: 'psup', id: q.id, sup });
        }
    }

    /**
     * An admin's Supporters tab. 'add' records a gift: u (who it's for; blank = the fund only), from (who gifted it),
     * anon (show the giver as a kind stranger), c (cents), kind ('once' or 'month'), months, note.
     */
    private async adminSup(m: Msg, now: number): Promise<string> {
        const db = this.env.DB;
        await ensureSchema(db);
        const acctLu = async (u: string): Promise<string | null> => { if (!u) return ''; const a = await adminAccount(db, u); return a ? a.u.toLowerCase() : null; };
        switch (m.k) {
            case 'list': return '';
            case 'lock': {   // lock a game to a rank (lv 0 opens it)
                const g = m.g;
                if (!isGameId(g) || !isLive(g)) return 'Pick a game';
                const lv = Math.max(0, Math.min(4, Math.trunc(Number(m.lv)) || 0));
                this.locks = await setGameLock(db, g, lv);
                this.broadcast({ t: 'glock', l: this.locks ?? {} });
                return lv ? `${GAMES[g].name} is now for ${LEVEL_NAMES[lv as SupLevel]}${lv < 4 ? ' and up' : ''}` : `${GAMES[g].name} is open to everyone`;
            }
            case 'goal': {
                const goal = m.goal === undefined ? null : Math.round(Number(m.goal));
                if (goal !== null && (!Number.isFinite(goal) || goal < 100 || goal > 10_000_000)) return 'A goal from $1';
                this.fund = await setFund(db, goal, m.reset === true, now);
                this.broadcast({ t: 'fund', f: this.fund });
                if (m.reset === true) return 'The fund starts again from $0';
                return goal !== null ? `The goal is $${(goal / 100).toLocaleString('en-US')} now` : '';
            }
            case 'undo': {
                const id = Math.trunc(Number(m.id));
                const r = id > 0 ? await undoSupport(db, id) : null;
                if (!r) return 'That record is gone';
                this.fund = await fundOf(db);
                this.broadcast({ t: 'fund', f: this.fund });
                for (const lu of [r.lu, r.fromLu]) {
                    if (!lu) continue;
                    const row = await supRowOf(db, lu);
                    this.setSup(lu, supTagOf(row, now), row ? !!row.joinmsg : true);
                    this.sendAcct(lu, { t: 'sup', me: supMeOf(row) });
                }
                return 'Taken back';
            }
            case 'tdone': {   // a ticket's cash is in hand: it counts like any other gift (once only: its ref is ticket:<id>)
                const t = await ticketById(db, Math.trunc(Number(m.id)));
                if (!t) return 'That ticket is gone';
                if (t.status !== 'open') return t.status === 'done' ? 'That ticket is paid already' : 'That ticket was cancelled';
                const s: SupportIn = {
                    lu: t.forLu || t.lu, fromLu: t.forLu ? t.lu : '', cents: t.cents, kind: t.tier === 'star' ? 'month' : 'once',
                    months: t.tier === 'star' ? t.months : 0, anon: t.anon, src: 'cash', ref: `ticket:${t.id}`, note: `Ticket #${t.id}`, now,
                };
                const why = supportBad(s); if (why) return why;
                const out = await recordSupport(db, s);
                if (!out.id) { await closeTicket(db, t.id, 'done', '', 0, now); return 'That ticket was counted already'; }
                await closeTicket(db, t.id, 'done', '', out.id, now);
                await this.supported(s, out);
                const amt = fmtCents(t.cents);
                this.sendAcct(t.lu, { t: 'sup', tk: t.forLu ? `Ticket #${t.id} is paid: ${t.for} has their rank now. Thank you!` : `Ticket #${t.id} is paid. Thank you!` });
                return `Ticket #${t.id} paid: ${amt} from @${t.u}${t.forLu ? ` for @${t.for}` : ''}`;
            }
            case 'tno': {   // a ticket that won't be paid (they changed their mind, never came...)
                const id = Math.trunc(Number(m.id)), why = str(m.why, 200) || 'Cancelled by an admin';
                const t = await ticketById(db, id);
                if (!t || !(await closeTicket(db, id, 'cancelled', why, 0, now))) return 'That ticket isn\'t waiting';
                this.sendAcct(t.lu, { t: 'sup', tk: `Ticket #${id} was cancelled: ${why}` });
                return `Ticket #${id} cancelled`;
            }
            case 'slotadd': return (await addSlot(db, { day: m.day, from: m.from, to: m.to, place: m.place, note: m.note, end: m.end }, now)) || 'Time added';
            case 'slotdel': { await dropSlot(db, Math.trunc(Number(m.id))); return 'Time taken away'; }
            case 'add': {
                const u = str(m.u, 16), from = str(m.from, 16);
                const [lu, fromLu] = await Promise.all([acctLu(u), acctLu(from)]);
                if (lu === null) return `No account called ${u}`;
                if (fromLu === null) return `No account called ${from}`;
                const kind = m.kind === 'month' ? 'month' : 'once';
                const s: SupportIn = {
                    lu, fromLu, cents: Math.round(Number(m.c)), kind, months: kind === 'month' ? Math.trunc(Number(m.months) || 1) : 0,
                    anon: m.anon === true, src: 'admin', ref: null, note: str(m.note, 200), now,
                };
                if (!(s.cents >= 1 && s.cents <= MAX_GIFT_CENTS)) return `An amount from $0.01 to $${MAX_GIFT_CENTS / 100}`;
                if (kind === 'month' && !(s.months >= 1 && s.months <= MAX_MONTHS)) return `From 1 to ${MAX_MONTHS} months`;
                const why = supportBad(s); if (why) return why;
                const out = await recordSupport(db, s);
                await this.supported(s, out);
                const amt = fmtCents(s.cents);
                if (!lu) return `Recorded ${amt} for the fund`;
                return `Recorded ${amt}${kind === 'month' ? ` (${s.months} month${s.months === 1 ? '' : 's'} of MVP+)` : ''} for @${u}${fromLu ? `, gifted by @${from}${s.anon ? ' (shown as a kind stranger)' : ''}` : ''}`;
            }
        }
        return '';
    }

    /** to every connection on an account */
    private sendAcct(lu: string, msg: S2C): void {
        for (const q of this.helloed()) if (!q.guest && q.acct.toLowerCase() === lu) this.send(q, msg);
    }

    /**
     * A gift was recorded (a ticket marked paid, or cash an admin recorded by hand): ranks change on everyone's screen, the person it's
     * for gets a thank-you, the town hears, and the fund moves (with fireworks for everyone at each milestone).
     */
    private async supported(s: SupportIn, out: SupportOut): Promise<void> {
        if (!out.id) return;
        const now = s.now, db = this.env.DB;
        const was = supTagOf(out.was, now), sup = supTagOf(out.row, now);
        const gift = !!s.lu && (!!s.fromLu || s.anon);
        if (s.lu) { this.setSup(s.lu, sup, out.row ? !!out.row.joinmsg : true); this.sendAcct(s.lu, { t: 'sup', me: supMeOf(out.row) }); }
        if (s.fromLu) this.sendAcct(s.fromLu, { t: 'sup', me: supMeOf(out.giver) });
        const [name, fromName] = await Promise.all([shownName(db, s.lu), s.anon ? Promise.resolve('') : shownName(db, s.fromLu)]);
        this.fund = out.fund.after;
        // the person it's for: a thank-you of their own
        if (s.lu) this.sendAcct(s.lu, { t: 'sup', thx: { k: gift ? 'gift' : s.kind === 'month' ? 'star' : 'rank', sup, was, ...(gift ? { from: fromName } : {}), fund: this.fund } });
        // everyone: a public moment
        const up = levelOf(sup) > levelOf(was) || (!!sup?.r && sup.r !== was?.r);
        const who = name || 'A new supporter';
        if (gift) this.broadcast({ t: 'supev', e: { k: 'gift', name: who, ...(sup ? { sup } : {}), from: fromName } });
        else if (s.kind === 'month') this.broadcast({ t: 'supev', e: { k: 'star', name: who, ...(sup ? { sup } : {}) } });
        else if (s.lu && up) this.broadcast({ t: 'supev', e: { k: 'rank', name: who, ...(sup ? { sup } : {}) } });
        else this.broadcast({ t: 'supev', e: { k: 'fund', name } });
        const ms = milestoneOf(out.fund.after.raised, out.fund.after.goal);
        this.broadcast({ t: 'fund', f: this.fund, ...(ms > milestoneOf(out.fund.before.raised, out.fund.before.goal) ? { ms } : {}) });
    }

    /** who's asking, for Wobble RNG (a guest's rolling lives on their connection) */
    private rngWho(p: Player): RngWho {
        if (p.guest || !p.acct) p.rg ??= newState();
        return { id: p.id, lu: p.guest ? '' : p.acct.toLowerCase(), name: p.name, gs: p.guest ? p.rg : null, town: p.zone === 'town', afk: p.afk, hid: p.hid, admin: p.admin };
    }

    private handle(p: Player, m: Msg, now: number): void {
        switch (m.t) {
            case 'chat': case 'pchat': {
                if (p.guest) { if (now - p.muteNote > 3000) { p.muteNote = now; this.send(p, { t: 'sys', text: 'Guests can\'t chat · make a free account to talk' }); } return; }
                const text = cleanText(str(m.text, MAX_CHAT)); if (!text) return;
                if (now - p.chatT < CHAT_GAP) return;
                if (this.muteCheck(p, now)) return;
                p.chatT = now;
                this.daily.chat(now);
                p.chatN = (p.chatN ?? 0) + 1;
                if (m.t === 'chat') { this.broadcast({ t: 'chat', id: p.id, text }, p); return; }
                const P = this.partyOf(p.id);
                if (!P) { this.send(p, { t: 'perr', e: 'You\'re not in a party' }); return; }
                this.sendMany(P.members.filter(id => id !== p.id), { t: 'pchat', id: p.id, name: p.name, text });
                return;
            }
            case 'emote': { const e = str(m.e, 12); if (e) { p.emoteN = (p.emoteN ?? 0) + 1; this.broadcast({ t: 'emote', id: p.id, e }, p); } return; }
            case 'tev': { if (m.d === undefined || jsonLen(m.d) > MAX_TEV) return; this.broadcast({ t: 'tev', f: p.id, d: m.d as Json }, p); return; }
            case 'tbl': {   // a casino table: the server deals (tables.ts). Only its room's players sit; watchers just get the table.
                const R = this.roomIdx.get(p.id);
                if (!R || !isTableGame(R.g) || R.id !== 'main' || jsonLen(m.d ?? null) > MAX_DM) return;
                if (!R.members.includes(p.id)) { if (m.k === 'hi') this.tables.show(p.id, R.g); return; }
                this.tables.msg(p.id, R.g, m.k, m.d, now);
                this.tableClock();
                return;
            }
            case 'dm': {   // a small private message to one player (friend requests, town state for a newcomer)
                const to = typeof m.to === 'string' && m.to !== p.id ? this.players.get(m.to) : undefined;
                if (!to?.hello || !isObj(m.d) || jsonLen(m.d) > MAX_DM) return;
                // guests can't send anything to anyone, and nobody can friend a guest
                if (p.guest || (to.guest && /^f/.test(String(m.d.k ?? '')))) return;
                // a username waiting for an admin can't send or get friend requests (the friend list keeps usernames)
                if ((p.pend || to.pend) && /^f/.test(String(m.d.k ?? ''))) {
                    if (p.pend && now - p.muteNote > 3000) { p.muteNote = now; this.send(p, { t: 'sys', text: NAME_MSG.noFriends }); }
                    return;
                }
                this.send(to, { t: 'dm', f: p.id, d: m.d });
                return;
            }
            case 'av': void this.setAvatar(p, m.av); return;
            case 'rng': void this.rng.msg(this.rngWho(p), m, now); return;
            case 'sup': void this.supMsg(p, m, now); return;
            case 'coin': void this.coinPick(p, m.id, now); return;
            case 'zone': {
                const z = m.z;
                if (z !== 'town' && !isGameId(z)) return;
                if (z === p.zone) return;
                p.zone = z;
                if (z !== 'town') { p.mv = null; this.pending.delete(p.id); }
                this.track(p, now);
                this.saveAtt(p);
                this.broadcast({ t: 'pzone', id: p.id, z }, p);
                return;
            }
            case 'afk': {   // away from keyboard: marked for everyone, and moved out of a lobby that hasn't started
                const on = !!m.on; if (on === p.afk) return;
                p.afk = on; this.saveAtt(p);
                this.broadcast({ t: 'afk', id: p.id, on }, p);
                const R = this.roomIdx.get(p.id);
                if (on && R && !GAMES[R.g].dropIn && ((R.state === 'lobby' && R.members.includes(p.id)) || R.waiting.includes(p.id))) {
                    this.leaveRoom(p.id);
                    this.send(p, { t: 'afkout' });
                }
                return;
            }
            // parties
            case 'pinv': return this.partyInvite(p, m.to);
            case 'pjoin': return this.partyJoin(p, m.party);
            case 'pdecline': return this.partyDecline(p, m.party);
            case 'pleave': return this.leaveParty(p.id);
            case 'pkick': case 'plead': {
                const P = this.partyOf(p.id), id = m.id;
                if (!P || P.leader !== p.id || typeof id !== 'string' || id === p.id || !P.members.includes(id)) return;
                if (m.t === 'pkick') this.leaveParty(id); else { P.leader = id; this.mark('parties'); this.sendParty(P); }
                return;
            }
            // rooms
            case 'rjoin': return this.roomJoin(p, m);
            case 'job': return void this.job(p, m).catch((e) => console.warn('job', e));
            case 'rwatch': return this.roomWatch(p, m);
            case 'rleave': return this.leaveRoom(p.id);
            case 'rready': {
                const R = this.roomIdx.get(p.id);
                if (!R || R.state !== 'lobby' || !R.members.includes(p.id)) return;
                const on = !!m.on; if (on === R.ready.includes(p.id)) return;
                R.ready = without(R.ready, p.id); if (on) R.ready.push(p.id);
                this.roomChanged(R);
                return;
            }
            case 'rcfg': {
                const R = this.roomIdx.get(p.id);
                if (!R || R.host !== p.id || R.state !== 'lobby' || m.cfg === undefined || jsonLen(m.cfg) > MAX_CFG) return;
                R.cfg = m.cfg as Json; this.roomChanged(R);
                return;
            }
            case 'rpick': {
                const R = this.roomIdx.get(p.id);
                if (!R || (!R.members.includes(p.id) && !R.waiting.includes(p.id))) return;
                if (m.pick === undefined || jsonLen(m.pick) > MAX_PICK) return;
                R.picks[p.id] = m.pick as Json; this.roomChanged(R);
                return;
            }
            case 'rstart': {
                const R = this.roomIdx.get(p.id);
                if (!R || R.host !== p.id || R.state !== 'lobby' || !Array.isArray(m.roster) || m.roster.length > MAX_ROOM_PEERS || jsonLen(m.roster) > MAX_ROSTER) return;
                if (m.cfg !== undefined && jsonLen(m.cfg) > MAX_CFG) return;
                R.state = 'playing'; R.roster = m.roster as Json[]; if (m.cfg !== undefined) R.cfg = m.cfg as Json;
                R.at = Date.now(); R.ready = []; R.seed = (Math.random() * 1e9) | 0;
                R.sim = this.pickSim(R);
                this.daily.match(now, R.g); this.touchDaily(now, true);
                this.sendMany(R.members, { t: 'rstart', r: this.view(R) });
                this.roomChanged(R);
                return;
            }
            case 'rend': {
                const R = this.roomIdx.get(p.id);
                if (!R || (R.host !== p.id && R.sim !== p.id) || R.state !== 'playing') return;
                this.endMatch(R, m.res !== undefined && jsonLen(m.res) <= MAX_RES ? m.res as Json : null);
                this.roomChanged(R);
                return;
            }
            // match traffic: only between people in the same room
            case 'sig': {
                const R = this.roomIdx.get(p.id), to = m.to;
                if (!R || typeof to !== 'string' || to === p.id || this.roomIdx.get(to) !== R) return;
                this.sendTo(to, { t: 'sig', f: p.id, d: (m.d ?? null) as Json });
                return;
            }
            case 'rel': {
                const R = this.roomIdx.get(p.id); if (!R) return;
                this.daily.relay(now);
                const out = JSON.stringify({ t: 'rel', f: p.id, d: (m.d ?? null) as Json } satisfies S2C);
                if (Array.isArray(m.to)) {
                    const seen = new Set<string>();
                    for (const id of m.to.slice(0, MAX_ROOM_PEERS)) {
                        if (typeof id !== 'string' || id === p.id || seen.has(id) || this.roomIdx.get(id) !== R) continue;
                        seen.add(id); this.sendTo(id, out);
                    }
                } else {
                    for (const id of R.members) if (id !== p.id) this.sendTo(id, out);
                    for (const id of R.waiting) if (id !== p.id) this.sendTo(id, out);
                    for (const id of R.watchers) if (id !== p.id) this.sendTo(id, out);
                }
                return;
            }
            // admin
            case 'alogin': {
                if (now - p.aloginT < 1500) return;   // one try every 1.5 s
                p.aloginT = now;
                void this.adminLogin(p, m.pw);
                return;
            }
            case 'a': if (p.admin) void this.adminAct(p, m); return;
        }
    }

    // ---------- town movement ----------
    private move(p: Player, buf: Uint8Array, now: number): void {
        const d = decodeMoveUp(buf); if (!d || p.zone !== 'town') return;
        p.mv = d.payload.slice();
        this.pending.add(p.id);
        this.flushTimer ??= setTimeout(() => this.flush(), TOWN_FLUSH_MS);
        // where they stop is where they stay: keep it through hibernation (attachments cost nothing to write)
        if (d.rest || now - p.mvSavedT > MOVE_SAVE_MS) { p.mvSavedT = now; this.saveAtt(p); }
    }
    /** every town player gets one frame with everyone else who moved since the last flush */
    private flush(): void {
        this.flushTimer = null;
        const moved: Player[] = [];
        for (const id of this.pending) { const q = this.players.get(id); if (q?.hello && q.zone === 'town' && q.mv && !q.hid) moved.push(q); }
        this.pending.clear();
        if (!moved.length) return;
        const all = encodeMoveDown(moved.map(q => ({ n: q.n, payload: q.mv! })));
        const movedSet = new Set(moved);
        for (const q of this.players.values()) {
            if (!q.hello || q.zone !== 'town') continue;
            let frame = all;
            if (movedSet.has(q)) {
                if (moved.length === 1) continue;
                frame = encodeMoveDown(moved.filter(o => o !== q).map(o => ({ n: o.n, payload: o.mv! })));
            }
            try { q.ws.send(frame); } catch { /* closing */ }
        }
    }

    // ---------- presence ----------
    private async setAvatar(p: Player, avIn: unknown): Promise<void> {
        if (!isObj(avIn) || jsonLen(avIn) > MAX_AVATAR_JSON) return;
        let av = avIn;
        // shop items only for those who bought them (guests own none). Only a look wearing one waits for the lookup.
        const seq = ++p.avSeq;
        if (premiumIn(av).length) {
            const owned = p.guest || !p.acct ? [] : await ownedOf(this.env.DB, p.acct.toLowerCase()).catch(() => []);
            if (seq !== p.avSeq || p.gone || !p.hello) return;
            av = stripUnowned(av, owned);
        }
        const nn = str(av.name, MAX_NAME);
        if (p.guest || p.pend) p.name = p.forcedName || p.name;   // guests keep their number, and so does a username waiting for an admin
        else {
            p.name = p.forcedName || p.lockn || (nn && !nameIsBad(nn) ? nn : p.name);   // a bad new name keeps the old one, and a locked name stays
            p.user = p.acct;
        }
        if (p.guest || p.pend) p.user = p.name;
        p.av = { ...(av as Avatar), name: p.name, user: p.user };
        this.saveAtt(p);
        this.broadcast({ t: 'pav', id: p.id, av: p.av, name: p.name, user: p.user }, p);
    }

    // ---------- parties ----------
    private partyOf(id: PlayerId): Party | null { for (const P of Object.values(this.parties)) if (P.members.includes(id)) return P; return null; }
    private partyView(P: Party): PartyView { return { id: P.id, leader: P.leader, members: [...P.members], invited: [...P.invited] }; }
    /** the party's members get the party; `extra` (people who just left it) get null */
    private sendParty(P: Party | null, extra: PlayerId[] = []): void {
        const v = P ? JSON.stringify({ t: 'party', p: this.partyView(P) } satisfies S2C) : '';
        const none = JSON.stringify({ t: 'party', p: null } satisfies S2C);
        for (const id of P ? P.members : []) this.sendTo(id, v);
        for (const id of extra) if (!P || !P.members.includes(id)) this.sendTo(id, none);
    }
    private partyInvite(p: Player, to: unknown): void {
        if (p.guest) { this.send(p, { t: 'perr', e: 'Guests can\'t invite people · make a free account' }); return; }
        const w = typeof to === 'string' && to !== p.id ? this.players.get(to) : undefined;
        if (!w?.hello) return;
        let P = this.partyOf(p.id);
        if (P?.members.includes(w.id)) return;
        if (P && P.members.length >= MAX_PARTY) { this.send(p, { t: 'perr', e: 'Your party is full' }); return; }
        if (!P) { const id = 'p' + randHex(4); P = this.parties[id] = { id, leader: p.id, members: [p.id], invited: [] }; }
        P.invited = [...without(P.invited, w.id), w.id].slice(-16);
        this.mark('parties'); this.sendParty(P);
        this.capture(p, 'party_invite_sent', { size: P.members.length });
        this.send(w, { t: 'pinv', f: p.id, party: P.id, n: P.members.length });
    }
    private partyJoin(p: Player, party: unknown): void {
        const P = typeof party === 'string' ? this.parties[party] : undefined;
        if (!P || !P.invited.includes(p.id)) { this.send(p, { t: 'perr', e: 'That party is gone' }); return; }
        if (P.members.length >= MAX_PARTY) { this.send(p, { t: 'perr', e: 'That party is full' }); return; }
        if (this.partyOf(p.id) !== P) this.leaveParty(p.id);
        P.invited = without(P.invited, p.id);
        if (!P.members.includes(p.id)) P.members.push(p.id);
        this.mark('parties'); this.sendParty(P);
        this.capture(p, 'party_joined', { size: P.members.length });
        this.roomsOfPartyChanged(P);
    }
    private partyDecline(p: Player, party: unknown): void {
        const P = typeof party === 'string' ? this.parties[party] : undefined; if (!P || !P.invited.includes(p.id)) return;
        P.invited = without(P.invited, p.id);
        if (P.members.length <= 1 && !P.invited.length) { delete this.parties[P.id]; this.sendParty(null, P.members); } else this.sendParty(P);
        this.sendTo(P.leader, { t: 'pdecline', f: p.id });
        this.capture(p, 'party_invite_declined', {});
        this.mark('parties');
    }
    private leaveParty(id: PlayerId): void {
        const P = this.partyOf(id); if (!P) return;
        P.members = without(P.members, id);
        if (P.members.length <= 1 && !P.invited.length) { delete this.parties[P.id]; this.sendParty(null, [id, ...P.members]); }
        else {
            if (P.leader === id) P.leader = P.members[0] ?? '';
            if (!P.members.length) delete this.parties[P.id];
            this.sendParty(this.parties[P.id] ? P : null, [id]);
        }
        this.mark('parties');
        this.roomsOfPartyChanged(P, id);
    }
    /** room views carry party ids, so rooms with these players need sending again */
    private roomsOfPartyChanged(P: Party, extra?: PlayerId): void {
        const seen = new Set<Room>();
        for (const id of extra ? [...P.members, extra] : P.members) { const R = this.roomIdx.get(id); if (R && !seen.has(R)) { seen.add(R); this.sendRoom(R); } }
    }

    // ---------- rooms ----------
    private view(R: Room): RoomView {
        const parties: Record<PlayerId, string> = {};
        for (const id of [...R.members, ...R.waiting]) { const P = this.partyOf(id); if (P) parties[id] = P.id; }
        return { id: R.id, g: R.g, state: R.state, host: R.host, sim: R.sim, members: R.members, waiting: R.waiting, watchers: R.watchers, ready: R.ready, cfg: R.cfg, picks: R.picks, parties, roster: R.roster, seed: R.seed, at: R.at };
    }
    private summary(R: Room): RoomSummary { return { id: R.id, g: R.g, state: R.state, host: R.host, members: R.members, waiting: R.waiting, watchers: R.watchers.length, cfg: R.cfg, at: R.at }; }
    private allRooms(): RoomSummary[] { return [...this.rooms.values()].map(R => this.summary(R)); }
    private peers(R: Room): PlayerId[] { return [...R.members, ...R.waiting, ...R.watchers]; }
    private reindex(): void {
        this.roomIdx.clear();
        for (const R of this.rooms.values()) for (const id of this.peers(R)) this.roomIdx.set(id, R);
        // rooms changed: whoever moved between town, a lobby, a match and watching starts counting the new place
        const now = Date.now();
        for (const p of this.helloed()) this.track(p, now);
    }

    // ---------- where time goes (the analytics' DayStats.where) ----------
    /** the place a player's time is going now */
    private whereOf(p: Player): string {
        const R = this.roomIdx.get(p.id);
        if (R) return R.watchers.includes(p.id) ? `watch:${R.g}` : R.state === 'playing' && R.members.includes(p.id) ? `play:${R.g}` : `lobby:${R.g}`;
        return p.zone === 'town' ? 'town' : `play:${p.zone}`;   // a game played alone, without a room
    }
    /** count the time since `wt` toward where they were */
    private settle(p: Player, now: number): void {
        if (!p.wk || !p.wt) return;
        const secs = Math.min(MAX_SESSION_SECS, Math.max(0, now - p.wt) / 1000);
        this.daily.where(now, p.wk, secs);
        (p.tp ??= {})[p.wk] = (p.tp[p.wk] ?? 0) + secs;
        this.creditPlay(p, secs);
        p.wt = now;
    }

    /** an event for PostHog (analytics.ts). A guest's has no person profile, so logging in later can merge it. */
    private capture(p: Player, event: string, props: Record<string, unknown>): void {
        this.an.capture(p.pid, event, { ...props, guest: p.guest }, p.guest);
    }

    // ---------- play time, for the stat budgets (statcaps.ts) ----------
    /** per account: the newest write of play time, so a stat report can wait for the ones before it */
    private playWrites = new Map<string, Promise<void>>();
    /** a logged-in player spent `secs` playing (a match, or a game alone): their stats may grow by that much more */
    private creditPlay(p: Player, secs: number): void {
        if (!p.acct || !p.wk.startsWith('play:') || !(secs > 0)) return;
        const g = p.wk.slice(5); if (!isGameId(g)) return;
        const lu = p.acct.toLowerCase(), db = this.env.DB;
        const w = (this.playWrites.get(lu) ?? Promise.resolve())
            .then(() => ensureSchema(db)).then(() => creditPlay(db, lu, g, secs))
            .catch((e: unknown) => console.warn('play credit failed', e));
        this.playWrites.set(lu, w);
        void w.then(() => { if (this.playWrites.get(lu) === w) this.playWrites.delete(lu); });
    }
    /** the casino tables' clocks run while any table is open */
    private tableClock(): void {
        // (a timer keeps the object awake, which the free plan counts: it only runs while someone sits at a table)
        if (this.tables.busy && !this.tableTimer) this.tableTimer = setInterval(() => {
            this.tables.tick(Date.now());
            if (!this.tables.busy && this.tableTimer) { clearInterval(this.tableTimer); this.tableTimer = null; }
        }, TABLE_TICK_MS);
    }
    /** the accounts API: is this account seated at a table the World is dealing? (then a new page mustn't pay it out) */
    async tableHeld(lu: string): Promise<boolean> {
        if (this.tables.held(lu)) return true;
        // in a table's room as a player: about to be seated (czsit comes before the table's hello), or seated
        for (const p of this.helloed()) {
            if (!p.acct || p.acct.toLowerCase() !== lu) continue;
            const R = this.roomIdx.get(p.id);
            if (R && isTableGame(R.g) && R.members.includes(p.id)) return true;
        }
        return false;
    }
    /** the accounts API (standing up, sitting elsewhere): take this account off its table and pay it out */
    async tableRelease(lu: string): Promise<number> { return this.tables.release(lu); }
    /** the accounts API, before taking a stat report: count this account's play up to now, and wait until it's written */
    async flushPlay(lu: string): Promise<void> {
        const now = Date.now();
        for (const p of this.helloed()) if (p.acct && p.acct.toLowerCase() === lu && p.wk && p.wt) { this.settle(p, now); this.saveAtt(p); }
        await this.playWrites.get(lu);
    }
    /** if they've moved to another place: count the time where they were, and start counting the new place */
    private track(p: Player, now: number): void {
        if (!p.at) return;
        const k = this.whereOf(p);
        if (k === p.wk) return;
        this.settle(p, now);
        p.wk = k; p.wt = now;
        this.saveAtt(p);
    }
    private sendRoom(R: Room): void { this.sendMany(this.peers(R), { t: 'room', r: this.view(R) }); }
    /** something about rooms changed: the room's people get it, everyone gets the list, and it's saved */
    private roomChanged(R: Room | null): void {
        this.reindex();
        if (R && this.rooms.get(rk(R.g, R.id)) === R) this.sendRoom(R);
        this.broadcast({ t: 'rooms', list: this.allRooms() });
        this.mark('rooms');
    }
    /** who simulates the match: the strongest device; on a tie the host, then whoever joined first */
    private pickSim(R: Room): PlayerId {
        const order = R.members.includes(R.host) ? [R.host, ...without(R.members, R.host)] : R.members;
        let best = order[0] ?? R.host, bt = -1;
        for (const id of order) { const t = this.players.get(id)?.tier ?? 0; if (t > bt) { bt = t; best = id; } }
        return best;
    }
    private endMatch(R: Room, res: Json): void {
        this.sendMany([...R.members, ...R.watchers], { t: 'rend', res });
        this.sendMany(R.watchers, { t: 'room', r: null });   // nothing left to watch
        R.state = 'lobby'; R.members = [...R.members, ...R.waiting]; R.waiting = []; R.watchers = []; R.ready = []; R.roster = null; R.sim = R.host;
    }

    private roomJoin(p: Player, m: Msg): void {
        const g = m.g; if (!isGameId(g)) return;
        if (GAMES[g].shelved) { this.send(p, { t: 'rerr', e: 'That game is not available right now' }); return; }
        // a game locked to a rank: only that rank and up (admins too, to check on it)
        const need = needFor(this.locks, g);
        if (need && levelOf(p.sup) < need && !p.admin) { this.send(p, { t: 'rerr', e: `${lockedText(g, need)}. See Supporters in the menu` }); return; }
        const info = GAMES[g];
        const want = typeof m.room === 'string' ? str(m.room, 12) : '';
        const cur = this.roomIdx.get(p.id) ?? null;
        // already in it (as a player): just send it again
        if (cur && cur.g === g && !cur.watchers.includes(p.id) && (info.single || !want || want === cur.id)) { this.send(p, { t: 'room', r: this.view(cur) }); return; }
        let M: Room | null = null;
        if (info.single) M = this.rooms.get(rk(g, 'main')) ?? null;
        else if (want && want !== 'new') {
            M = this.rooms.get(rk(g, want)) ?? null;
            if (!M) { this.send(p, { t: 'rerr', e: 'That game has finished' }); return; }
        } else if (!want) {   // no pick: follow my party leader into their room, else any open lobby
            const P = this.partyOf(p.id), lr = P && P.leader !== p.id ? this.roomIdx.get(P.leader) : undefined;
            if (lr && lr.g === g && !lr.watchers.includes(P!.leader) && this.peers(lr).length < MAX_ROOM_PEERS) M = lr;
            else for (const R of this.rooms.values()) if (R.g === g && R.state === 'lobby' && R.members.length && R.members.length < info.maxPlayers && this.peers(R).length < MAX_ROOM_PEERS) { M = R; break; }
        }
        if (M && M !== cur && this.peers(M).length >= MAX_ROOM_PEERS) { this.send(p, { t: 'rerr', e: 'That room is full' }); return; }
        if (!M && [...this.rooms.values()].filter(R => R.g === g).length >= MAX_ROOMS_PER_GAME) { this.send(p, { t: 'rerr', e: 'Too many games of this going on · join or watch one' }); return; }
        if (cur && cur === M) { cur.watchers = without(cur.watchers, p.id); }   // a watcher joins the room they're watching
        else if (cur) this.leaveRoom(p.id, true);
        if (!M || !this.rooms.has(rk(M.g, M.id))) {
            let id = info.single ? 'main' : 'r' + randHex(3);
            while (this.rooms.has(rk(g, id))) id = 'r' + randHex(3);
            M = newRoom(g, id, p.id);
            this.rooms.set(rk(g, id), M);
        }
        if (M.state === 'lobby' || info.dropIn) M.members.push(p.id); else M.waiting.push(p.id);
        if (!M.members.includes(M.host)) { M.host = M.members[0] ?? p.id; if (M.state === 'lobby') M.sim = M.host; }
        if (!M.members.includes(M.sim) && M.members.length) M.sim = M.state === 'playing' ? this.pickSim(M) : M.host;
        if (m.pick !== undefined && jsonLen(m.pick) <= MAX_PICK) M.picks[p.id] = m.pick as Json;
        this.roomChanged(M);
        // the party leader went in: everyone else in the party follows (into this room)
        const P = this.partyOf(p.id);
        if (P && P.leader === p.id) for (const id of P.members) {
            if (id === p.id || M.members.includes(id) || M.waiting.includes(id)) continue;
            this.sendTo(id, { t: 'pfollow', g, f: p.id, room: M.id });
        }
    }

    private roomWatch(p: Player, m: Msg): void {
        const g = m.g; if (!isGameId(g)) return;
        const info = GAMES[g];
        const want = typeof m.room === 'string' ? str(m.room, 12) : '';
        let M: Room | null = null;
        if (info.single) M = this.rooms.get(rk(g, 'main')) ?? null;
        else if (want) M = this.rooms.get(rk(g, want)) ?? null;
        else for (const R of this.rooms.values()) if (R.g === g && R.state === 'playing') { M = R; break; }
        if (!M || M.state !== 'playing' || info.dropIn) { this.send(p, { t: 'rerr', e: 'There\'s no game on to watch right now' }); return; }
        if (M.members.includes(p.id) || M.waiting.includes(p.id)) return;
        if (M.watchers.includes(p.id)) { this.send(p, { t: 'room', r: this.view(M) }); return; }
        if (this.peers(M).length >= MAX_ROOM_PEERS) { this.send(p, { t: 'rerr', e: 'That room is full' }); return; }
        if (this.roomIdx.has(p.id)) this.leaveRoom(p.id, true);
        M.watchers.push(p.id);
        this.roomChanged(M);
        // the sim sends the newcomer a full picture of the match (rel with to: [their id])
        this.sendTo(M.sim, { t: 'rwatcher', id: p.id });
    }

    /** `quiet`: the leaver is going straight into another room, so don't send them room: null */
    private leaveRoom(id: PlayerId, quiet = false): void {
        const R = this.roomIdx.get(id); if (!R) return;
        if (R.watchers.includes(id)) {
            R.watchers = without(R.watchers, id);
            if (!quiet) this.sendTo(id, { t: 'room', r: null });
            this.roomChanged(R);
            return;
        }
        const wasHost = R.host === id, wasSim = R.sim === id;
        R.members = without(R.members, id); R.waiting = without(R.waiting, id); R.ready = without(R.ready, id); delete R.picks[id];
        if (isTableGame(R.g)) void this.tables.left(id, R.g);   // off the table, paid out
        if (R.state === 'playing' || GAMES[R.g].dropIn) this.sendMany(this.peers(R), { t: 'rleft', id });
        let alive = true;
        if (!R.members.length) {
            if (R.watchers.length) {   // nothing left to watch
                this.sendMany(R.watchers, { t: 'rend', res: null });
                this.sendMany(R.watchers, { t: 'room', r: null });
                R.watchers = [];
            }
            if (R.waiting.length) { const w = R.waiting; Object.assign(R, newRoom(R.g, R.id, w[0]!)); R.members = w; }
            else { this.rooms.delete(rk(R.g, R.id)); alive = false; }
        } else {
            if (wasHost) R.host = R.members[0]!;
            if (R.state === 'lobby') R.sim = R.host;
            else if (wasSim) R.sim = this.pickSim(R);
        }
        if (!quiet) this.sendTo(id, { t: 'room', r: null });
        this.roomChanged(alive ? R : null);
    }

    /** a connection becomes admin (an admin account logging in, or the password): the admin badge goes on, unless this
     *  player turned it off last time. Those already in town hear about the badge; one still joining shows it as it joins. */
    private makeAdmin(p: Player): void {
        const was = !!(p.admin && p.badge);
        p.admin = true;
        p.badge = !(p.pid && this.noBadge[p.pid]);
        this.saveAtt(p);
        if (p.hello && was !== p.badge) this.flagsChanged(p);
    }

    /** an admin vanished, came back, or showed the badge: everyone else hears */
    private flagsChanged(p: Player): void {
        this.broadcast({ t: 'pflag', id: p.id, hid: !!p.hid, adm: !!(p.admin && p.badge) }, p);
    }

    // ---------- moderation ----------
    private banFor(p: Player): Ban | null {
        const now = Date.now(), n = this.bans.length;
        this.bans = this.bans.filter(b => !b.until || b.until > now);
        if (this.bans.length !== n) this.mark('bans');
        return this.bans.find(b => (b.pid && b.pid === p.pid) || (b.ip && b.ip === p.ip) || (b.vk && b.vk === p.vk)) ?? null;
    }
    private mutedFor(p: Player): number {
        const u = p.pid ? this.mutes[p.pid] : 0; if (!u) return 0;
        if (u < Date.now()) { delete this.mutes[p.pid!]; this.mark('mutes'); return 0; }
        return u;
    }
    /** true when muted (and tell them, at most every few seconds) */
    private muteCheck(p: Player, now: number): boolean {
        const u = this.mutedFor(p); if (!u) return false;
        if (now - p.muteNote > 3000) { p.muteNote = now; this.send(p, { t: 'sys', text: `You're muted for ${Math.ceil((u - now) / 60000)} more minute${u - now > 60000 ? 's' : ''}` }); }
        return true;
    }
    /** the clock an admin set, moved on to now (2 game minutes a real second, like the town's own clock) */
    private clockNow(now: number): number {
        const c = this.clock; if (!c) return 0;
        return Math.floor((c.min + (c.stop ? 0 : (now - c.at) / 1000 * 2)) % 1440);
    }
    private adminState(me?: Player): AdminState {
        const now = Date.now();
        this.bans = this.bans.filter(b => !b.until || b.until > now);
        return {
            motd: this.motd, online: this.helloed().length,
            bans: this.bans.map(b => ({ k: b.k, name: b.name, until: b.until, reason: b.reason, at: b.at, net: !!b.ip, kick: b.kick })),
            players: this.helloed().map(p => ({ id: p.id, name: p.name, user: p.user, zone: p.zone, muted: this.mutedFor(p), admin: p.admin, acct: p.acct, frozen: !!p.frozen, ...(p.pend ? { pend: true } : {}) })),
            you: { hid: !!me?.hid, badge: !!me?.badge },
            world: { ...this.worldEv },
            clock: this.clock ? { min: this.clockNow(now), stop: this.clock.stop } : null,
        };
    }
    /** the analytics tab: what the World counted, the accounts in D1, and TURN */
    private async adminStats(now: number): Promise<AdminStats> {
        const zones: Record<string, number> = {};
        for (const p of this.helloed()) zones[p.zone] = (zones[p.zone] ?? 0) + 1;
        // count everyone's time so far, so the numbers are up to date
        for (const p of this.helloed()) if (p.wk && p.wt) { this.settle(p, now); this.saveAtt(p); }
        this.touchDaily(now);
        const [accounts, visitors, turn] = await Promise.all([
            adminAccountStats(this.env.DB, now).catch((e: unknown) => { console.warn('admin stats: accounts failed', e); return null; }),
            ensureSchema(this.env.DB).then(() => visitorStats(this.env.DB, now)).catch((e: unknown) => { console.warn('admin stats: visitors failed', e); return null; }),
            turnReport(this.env, now),
        ]);
        return { now, online: this.onlineN, zones, days: this.daily.last(30, now), all: this.daily.allTime(), accounts, visitors, turn };
    }
    private async checkPassword(pw: unknown): Promise<boolean> {
        const want = this.env.ADMIN_PASSWORD; if (!want || typeof pw !== 'string' || !pw) return false;
        const enc = new TextEncoder();
        const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(pw)), crypto.subtle.digest('SHA-256', enc.encode(want))]);
        return crypto.subtle.timingSafeEqual(a, b);
    }
    private async adminLogin(p: Player, pw: unknown): Promise<void> {
        if (!this.env.ADMIN_PASSWORD) { this.send(p, { t: 'admin', ok: false, e: 'Admin isn\'t set up on this server yet' }); return; }
        const now = Date.now(), key = p.ip;
        let f: { n: number; t: number } | undefined = this.afails[key];
        if (f && now - f.t > ADMIN_LOCK) { f = undefined; delete this.afails[key]; this.mark('afails'); }
        if (f && f.n >= ADMIN_TRIES) { this.send(p, { t: 'admin', ok: false, e: `Too many wrong passwords · try again in ${Math.ceil((ADMIN_LOCK - (now - f.t)) / 60000)} minutes` }); return; }
        if (await this.checkPassword(pw)) {
            if (this.afails[key]) { delete this.afails[key]; this.mark('afails'); }
            this.makeAdmin(p);
            this.send(p, { t: 'admin', ok: true, state: this.adminState(p) });
            return;
        }
        f = this.afails[key] = { n: (f?.n ?? 0) + 1, t: now }; this.mark('afails');
        const left = ADMIN_TRIES - f.n;
        this.send(p, { t: 'admin', ok: false, e: left <= 0 ? 'Wrong password · locked for 10 minutes' : `Wrong password (${left} tr${left === 1 ? 'y' : 'ies'} left)` });
    }
    /** approve or reject a username, and tell whoever is online on that account. Returns the admin's note. */
    private async decideName(u: string, ok: boolean, ban: boolean, mins: number, reason: string, now: number): Promise<string> {
        if (!u) return 'Type a username';
        const r = await nameDecide(this.env.DB, u, ok);
        if ('e' in r) return r.e;
        const online = this.helloed().filter(q => q.acct.toLowerCase() === r.u.toLowerCase());
        if (ok) {
            for (const q of online) {
                if (!q.pend) continue;
                q.pend = false; q.name = q.forcedName || r.u; q.user = r.u;
                if (q.av) q.av = { ...q.av, name: q.name, user: q.user };
                this.saveAtt(q);
                this.send(q, { t: 'rename', name: q.name, user: q.user });
                this.send(q, { t: 'sys', text: NAME_MSG.approved(q.name) });
                this.broadcast({ t: 'pav', id: q.id, av: q.av, name: q.name, user: q.user }, q);
            }
            return `Approved @${r.u}`;
        }
        // rejected: the account is logged out for good. With `ban`, the devices it played on are banned too.
        const until = ban ? (mins > 0 ? now + Math.min(mins, 60 * 24 * 365) * 60000 : 0) : 0;
        const why = reason || NAME_MSG.rejected;
        if (ban) {
            const vks = new Set([r.vk, ...online.map(q => q.vk)].filter(Boolean));
            for (const vk of vks) this.bans.push({ k: 'b' + randHex(4), pid: null, ip: null, vk, name: '@' + r.u, reason: why, at: now, until, kick: false });
            if (vks.size) this.mark('bans');
        }
        for (const q of online) {
            this.send(q, ban ? { t: 'banned', reason: why, until } : { t: 'kicked', reason: why, until: 0 });
            this.drop(q, 4003, ban ? 'banned' : 'kicked');
        }
        return `Rejected @${r.u}${ban ? (until ? ` and banned their device for ${Math.round((until - now) / 60000)} minutes` : ' and banned their device for good') : ''}`;
    }
    /** an admin changes a username: the account moves to the new name, which is approved and locked */
    private async renameUser(u: string, nu: string): Promise<string> {
        if (!u || !nu) return 'Type the username and the new one';
        // Wobble RNG rolling held here goes to D1 under the old name first, so the rename moves it too (and the
        // account can't roll until it's done, so nothing is written under the old name after)
        const release = await this.rng.renaming(u.toLowerCase());
        let r: Awaited<ReturnType<typeof renameAccount>>;
        try { r = await renameAccount(this.env.DB, u, nu, userBad); } finally { release(); }
        if ('e' in r) return r.e;
        for (const q of this.helloed().filter(x => x.acct.toLowerCase() === r.from.toLowerCase())) {
            q.acct = r.to; q.user = r.to; q.name = r.to; q.lockn = r.to; q.pend = false; q.forcedName = '';
            if (q.av) q.av = { ...q.av, name: q.name, user: q.user };
            this.saveAtt(q);
            this.send(q, { t: 'rename', name: q.name, user: q.user, acct: r.to });
            this.send(q, { t: 'sys', text: NAME_MSG.changed(r.to) });
            this.broadcast({ t: 'pav', id: q.id, av: q.av, name: q.name, user: q.user }, q);
        }
        return `@${r.from} is now @${r.to} · their name is locked`;
    }
    /** let an account pick its own display name again */
    private async unlockName(u: string): Promise<string> {
        const a = await adminAccount(this.env.DB, u); if (!a) return 'No account called that';
        await setLock(this.env.DB, a.u.toLowerCase(), '');
        for (const q of this.helloed().filter(x => x.acct.toLowerCase() === a.u.toLowerCase())) { q.lockn = ''; q.forcedName = ''; this.saveAtt(q); }
        return `@${a.u} can pick their own display name again`;
    }
    /**
     * An admin rigs an account's next slot spins or Plinko balls (casino.ts setRig; the Worker's spin and drop use it
     * up). u: the username (blank = me), n: how many, sym (slots: a symbol or 'lose') or bin (Plinko), clear.
     */
    private async rigMachine(me: Player, g: MachineGame, m: Msg): Promise<string> {
        const u = str(m.u, 16).trim() || (me.guest ? '' : me.acct);
        if (!u) return 'Type a username (guests don\'t play the machines)';
        const a = await adminAccount(this.env.DB, u);
        if (!a) return 'No account called that';
        const lu = a.u.toLowerCase(), name = g === 'slots' ? 'Slots' : 'Plinko';
        if (m.clear) { await setRig(this.env.DB, lu, g, '', 0); return `${name}: back to luck for ${a.u}`; }
        const n = typeof m.n === 'number' && Number.isInteger(m.n) ? Math.max(1, Math.min(MAX_RIG_N, m.n)) : 1;
        let val: string, what: string;
        const s = n === 1 ? 's' : '';   // "the next spin lands", "the next 2 spins land"
        if (g === 'slots') {
            if (!isSlotRig(m.sym)) return 'Pick a symbol, or lose';
            val = m.sym; what = m.sym === 'lose' ? `pay${s} nothing` : `land${s} three ${SYM_NAMES[m.sym]}`;
        } else {
            if (!isPlinkoBin(m.bin)) return `Pick a bin from 0 to ${PLINKO_ROWS}`;
            val = String(m.bin); what = `land${s} in bin ${m.bin}`;
        }
        await setRig(this.env.DB, lu, g, val, n);
        return `${name}: ${a.u}'s next ${n === 1 ? (g === 'slots' ? 'spin' : 'ball') : `${n} ${g === 'slots' ? 'spins' : 'balls'}`} ${what}`;
    }

    /** an admin action: only for a connection that logged in with the password */
    private async adminAct(me: Player, m: Msg): Promise<void> {
        const now = Date.now();
        const tp = typeof m.id === 'string' ? this.players.get(m.id) : undefined;
        const reply = (note: string): void => this.send(me, { t: 'admin', ok: true, note, state: this.adminState(me) });
        switch (m.a) {
            case 'state': reply(''); return;
            case 'stats': this.send(me, { t: 'admin', ok: true, stats: await this.adminStats(now) }); return;
            case 'announce': {
                const text = str(m.text, 240); if (!text) return;
                this.broadcast({ t: 'announce', text, secs: Math.max(3, Math.min(30, Number(m.secs) || 8)) });
                reply('Announcement sent'); return;
            }
            case 'motd': this.motd = str(m.text, 240); this.mark('motd'); reply(this.motd ? 'Message of the day saved' : 'Message of the day cleared'); return;
            case 'clear': this.broadcast({ t: 'clearchat' }); reply('Chat cleared for everyone'); return;
            case 'kick': case 'ban': {
                if (!tp?.hello || tp === me) return;
                const reason = str(m.reason, 120), mins = Math.max(0, Math.min(60 * 24 * 365, Number(m.mins) || 0)), kick = m.a === 'kick';
                const ban: Ban = { k: 'b' + randHex(4), pid: tp.pid, ip: !kick && m.net ? tp.ip : null, name: tp.name, reason, at: now, until: kick ? now + 2 * 60000 : mins ? now + mins * 60000 : 0, kick };
                if (ban.pid || ban.ip) { this.bans.push(ban); this.mark('bans'); }
                this.send(tp, { t: kick ? 'kicked' : 'banned', reason, until: ban.until });
                this.drop(tp, 4003, kick ? 'kicked' : 'banned');
                reply(kick ? `Kicked ${tp.name}` : `Banned ${tp.name}${ban.until ? ` for ${mins} minutes` : ' for good'}`); return;
            }
            case 'unban': this.bans = this.bans.filter(b => b.k !== m.k); this.mark('bans'); reply('Unbanned'); return;
            case 'mute': {
                if (!tp?.hello || !tp.pid) return;
                const mins = Math.max(1, Math.min(60 * 24 * 7, Number(m.mins) || 10));
                this.mutes[tp.pid] = now + mins * 60000; this.mark('mutes');
                this.send(tp, { t: 'sys', text: `An admin muted you for ${mins} minute${mins === 1 ? '' : 's'}` });
                reply(`Muted ${tp.name} for ${mins} minutes`); return;
            }
            case 'unmute': if (tp?.pid) { delete this.mutes[tp.pid]; this.mark('mutes'); this.send(tp, { t: 'sys', text: 'An admin unmuted you' }); } reply('Unmuted'); return;
            case 'rename': {
                if (!tp?.hello) return;
                const name = cleanName(str(m.name, MAX_NAME)); if (!name) return;
                tp.name = name; tp.forcedName = name; if (tp.guest) tp.user = name;
                // an account keeps the name: it's locked, so logging in again or the Locker can't change it back
                if (tp.acct && !tp.pend) { tp.lockn = name; await setLock(this.env.DB, tp.acct.toLowerCase(), name).catch((e: unknown) => console.warn('lock failed', e)); }
                if (tp.av) tp.av = { ...tp.av, name, user: tp.user };
                this.saveAtt(tp);
                this.send(tp, { t: 'rename', name, user: tp.user });
                this.broadcast({ t: 'pav', id: tp.id, av: tp.av, name: tp.name, user: tp.user }, tp);
                reply(tp.lockn ? `Renamed to ${name} · locked, so they can't change it back` : `Renamed to ${name}`); return;
            }
            case 'bring': {   // pull a player to where the admin is standing (the admin's client sends its position)
                if (!tp?.hello) return;
                const x = Number(m.x), y = Number(m.y), z = Number(m.z);
                if (![x, y, z].every(Number.isFinite)) return;
                this.send(tp, { t: 'tp', x, y, z, by: me.name });
                reply(`Brought ${tp.name} to you`); return;
            }
            case 'apw': {
                const u = str(m.u, 16);
                const e = await adminResetPassword(this.env.DB, u, typeof m.p === 'string' ? m.p : '').catch(() => 'That didn\'t work');
                reply(e || `New password set for ${u}`); return;
            }
            case 'ainfo': {
                const a = await adminAccount(this.env.DB, str(m.u, 16)).catch(() => null);
                const day = (t: number): string => new Date(t).toISOString().slice(0, 10);
                reply(a ? `@${a.u} · Gmail: ${a.em || 'none'}${a.em ? (a.emv ? ' (verified)' : ' (not verified)') : ''} · joined ${day(a.created)} · last seen ${day(a.last || a.created)}${a.locked ? ' · locked' : ''}` : 'No account called that');
                return;
            }
            // the community center (the Community tab): each answer carries the boards as they are now
            case 'board': case 'sok': case 'sno': case 'adpost': case 'addel': {
                const db = this.env.DB;
                let note = '';
                try {
                    await ensureSchema(db);
                    if (m.a === 'sok') note = await approve(db, m.id) || 'Approved · it\'s on the voting board';
                    else if (m.a === 'sno') note = await removeSuggestion(db, m.id) || 'Suggestion removed';
                    else if (m.a === 'adpost') note = await postAd(db, m.title, m.text, m.tone) || 'Ad pinned to the board';
                    else if (m.a === 'addel') note = await removeAd(db, m.id) || 'Ad taken down';
                    this.send(me, { t: 'admin', ok: true, board: await adminBoard(db), ...(note ? { note } : {}) });
                } catch (e) {
                    console.warn('admin community', e);
                    this.send(me, { t: 'admin', ok: true, note: 'The community boards didn\'t load · try again' });
                }
                return;
            }
            // username review (names.ts): the list, approve (u), reject (u, and ban that device for `mins`, 0 = for good, when `ban`)
            case 'names': case 'nok': case 'nno': case 'urename': case 'unlock': case 'nscan': {
                const db = this.env.DB;
                let note = '';
                try {
                    await ensureSchema(db);
                    if (m.a === 'nscan') { const n = await nameScan(db, nameIsBad); note = n ? `Found ${n} username${n === 1 ? '' : 's'} that break the rules · they're in the list now` : 'No other usernames break the rules'; }
                    else if (m.a === 'urename') note = await this.renameUser(str(m.u, 16), str(m.nu, 16));
                    else if (m.a === 'unlock') note = await this.unlockName(str(m.u, 16));
                    else if (m.a !== 'names') note = await this.decideName(str(m.u, 16), m.a === 'nok', m.ban === true, Number(m.mins) || 0, str(m.reason, 120), now);
                    this.send(me, { t: 'admin', ok: true, names: await namesWaiting(db), state: this.adminState(me), ...(note ? { note } : {}) });
                } catch (e) {
                    console.warn('admin names', e);
                    this.send(me, { t: 'admin', ok: true, note: 'The username list didn\'t load · try again' });
                }
                return;
            }
            // ---------- powers ----------
            case 'wobux': {   // give (or take) Wobux: to an online player's account (id), or to a username (u)
                const u = tp ? tp.acct : str(m.u, 16);
                const delta = Math.trunc(Number(m.n) || 0);
                if (!u) { reply(tp ? `${tp.name} is a guest · guests can't hold Wobux` : 'Type a username'); return; }
                if (!delta) { reply('Type how many'); return; }
                const r = await giveWobux(this.env.DB, u, delta).catch((e: unknown) => { console.warn('admin wobux', e); return undefined; });
                if (r === undefined) { reply('That didn\'t work · try again'); return; }
                if (!r) { reply('No account called that'); return; }
                for (const q of this.helloed()) if (q.acct && q.acct.toLowerCase() === r.u.toLowerCase()) this.send(q, { t: 'afx', k: 'wobux', n: r.n, delta });
                reply(`${delta > 0 ? 'Gave' : 'Took'} ${Math.abs(delta).toLocaleString('en-US')} Wobux ${delta > 0 ? 'to' : 'from'} @${r.u} · they have ${r.n.toLocaleString('en-US')} now`);
                return;
            }
            case 'freeze': {   // id = one player, or '*' = everyone but admins
                const on = !!m.on;
                const who = m.id === '*' ? this.helloed().filter(q => !q.admin) : tp?.hello ? [tp] : [];
                if (!who.length) { reply(m.id === '*' ? 'Nobody to freeze' : ''); return; }
                for (const q of who) { q.frozen = on; this.saveAtt(q); this.send(q, { t: 'afx', k: 'freeze', on }); }
                reply(`${on ? 'Froze' : 'Unfroze'} ${m.id === '*' ? 'everyone' : who[0]!.name}`);
                return;
            }
            case 'launch': case 'slay': {   // throw into the air / make fall apart: one player, or '*' = everyone but me
                const who = m.id === '*' ? this.helloed().filter(q => q !== me && q.zone === 'town') : tp?.hello ? [tp] : [];
                const power = Math.max(0.3, Math.min(4, Number(m.power) || 1));
                for (const q of who) this.send(q, m.a === 'launch' ? { t: 'afx', k: 'launch', power } : { t: 'afx', k: 'slay' });
                reply(who.length ? `${m.a === 'launch' ? 'Launched' : 'Respawned'} ${m.id === '*' ? `${who.length} player${who.length === 1 ? '' : 's'}` : who[0]!.name}` : 'Nobody in town to do that to');
                return;
            }
            case 'bringall': {   // everyone in town to where the admin stands, in a ring around them
                const x = Number(m.x), y = Number(m.y), z = Number(m.z);
                if (![x, y, z].every(Number.isFinite)) return;
                const who = this.helloed().filter(q => q !== me && q.zone === 'town');
                who.forEach((q, i) => { const a = i / Math.max(1, who.length) * Math.PI * 2, r = 5 + Math.floor(i / 12) * 3; this.send(q, { t: 'tp', x: x + Math.sin(a) * r, y, z: z + Math.cos(a) * r, by: me.name }); });
                reply(`Brought ${who.length} player${who.length === 1 ? '' : 's'} to you`);
                return;
            }
            case 'whisper': {   // a private note from the admin, shown big on their screen
                const text = str(m.text, 200);
                if (!tp?.hello || !text) return;
                this.send(tp, { t: 'afx', k: 'note', text, by: me.name });
                reply(`Sent to ${tp.name}`);
                return;
            }
            case 'time': {   // set the town clock for everyone (and keep it for people who join later)
                const min = Math.floor(Number(m.min));
                if (m.clear) { this.clock = null; this.mark('world'); reply('Everyone\'s clock runs on its own again'); return; }
                if (!Number.isFinite(min)) return;
                this.clock = { min: ((min % 1440) + 1440) % 1440, at: now, stop: !!m.stop };
                this.mark('world');
                this.broadcast({ t: 'afx', k: 'time', min: this.clock.min, stop: this.clock.stop });
                reply(`Set everyone's clock${this.clock.stop ? ' and stopped it' : ''}`);
                return;
            }
            case 'world': {   // a world event: gravity, speed and jump for everyone
                const k = (v: unknown, lo: number, hi: number): number => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n * 100) / 100)) : 1; };
                this.worldEv = { grav: k(m.grav, 0.1, 3), speed: k(m.speed, 0.25, 5), jump: k(m.jump, 0.25, 5) };
                this.mark('world');
                this.broadcast({ t: 'afx', k: 'world', ...this.worldEv });
                const ev = this.worldEv;
                reply(ev.grav === 1 && ev.speed === 1 && ev.jump === 1 ? 'World back to normal' : 'World event on for everyone');
                return;
            }
            case 'biome': {   // the weather over the Lucky Shrine, for everyone (Wobble RNG)
                if (!isBiome(m.b)) { reply('No such biome'); return; }
                this.rng.setBiome(m.b, now);
                reply(`${biomeName(m.b)} over the Lucky Shrine for the next 5 minutes`);
                return;
            }
            case 'casino': {   // decide a casino table's next round (tables.ts rig()): roulette's number, blackjack's deal, Hold'em's winner
                if (isMachineGame(m.g)) { reply(await this.rigMachine(me, m.g, m).catch((e: unknown) => { console.warn('admin machine rig', e); return 'That didn\'t work · try again'; })); return; }
                const g = tableGameOf(m.g);
                if (!g) { reply('No such table'); return; }
                const r: Record<string, Json> = {};
                for (const k of ['clear', 'n', 'dealer', 'bj', 'win'] as const) if (m[k] !== undefined) r[k] = m[k] as Json;
                reply(this.tables.rig(g, r));
                return;
            }
            case 'rng': {   // Wobble RNG cheats (rng.ts cheat()): my own, or gifts to an account picked by username
                const u = str(m.u, 16).trim();
                let to = this.rngWho(me);
                if (u && u.toLowerCase() !== (me.guest ? '' : me.acct.toLowerCase())) {
                    const a = await adminAccount(this.env.DB, u).catch(() => null);
                    if (!a) { reply('No account called that'); return; }
                    const lu = a.u.toLowerCase(), on = this.helloed().find(q => !q.guest && q.acct.toLowerCase() === lu);
                    to = on ? this.rngWho(on) : { id: '', lu, name: a.u, gs: null, town: false, afk: false, hid: false };
                }
                const note = await this.rng.cheat(this.rngWho(me), to, m, now).catch((e: unknown) => { console.warn('admin rng', e); return 'That didn\'t work · try again'; });
                reply(note);
                return;
            }
            case 'tev': {   // town events (townEvents.ts): 'list', 'save' (a new one, or id to change one), 'del'
                const db = this.env.DB;
                await ensureSchema(db);
                const r = m.k === 'save' ? await saveTownEvent(db, m as Record<string, unknown>, now)
                    : m.k === 'del' ? await deleteTownEvent(db, Number(m.id), now)
                        : { note: '', list: await townEventsOf(db, now) };
                if (m.k === 'save' || m.k === 'del') { this.tevs = r.list; this.broadcast({ t: 'tevs', l: r.list }); }
                this.send(me, { t: 'admin', ok: true, note: r.note, tev: r.list, rain: this.rain?.todo.length ? this.rain.v : null, state: this.adminState(me) });
                return;
            }
            case 'payall': {   // Wobux to everyone online with an account (once per account, however many tabs it has open)
                const n = Math.floor(Number(m.n));
                if (!(n >= 1 && n <= PAY_ALL_MAX)) { reply(`Pay 1 to ${PAY_ALL_MAX.toLocaleString('en-US')} Wobux each`); return; }
                const byLu = new Map<string, Player[]>();
                for (const q of this.helloed()) {
                    if (q.guest || !q.acct) continue;
                    const lu = q.acct.toLowerCase(), list = byLu.get(lu);
                    if (list) list.push(q); else byLu.set(lu, [q]);
                }
                if (!byLu.size) { reply('Nobody with an account is online'); return; }
                await ensureSchema(this.env.DB);
                const got = await payWobux(this.env.DB, [...byLu.keys()].map((lu) => ({ lu, n })));
                for (const [lu, list] of byLu) { const w = got.get(lu); if (w !== undefined) for (const q of list) this.send(q, { t: 'wbx', n, w, why: 'pay' }); }
                this.capture(me, 'admin_paid_everyone', { wobux: n, players: got.size });
                reply(`Paid ${n.toLocaleString('en-US')} Wobux to ${got.size} ${got.size === 1 ? 'player' : 'players'}`);
                return;
            }
            case 'rain': {   // a Wobux rain (stop: true ends one)
                const rainNote = (): void => { this.send(me, { t: 'admin', ok: true, note: '', rain: this.rain?.todo.length ? this.rain.v : null, state: this.adminState(me) }); };
                if (m.stop === true) { const on = !!this.rain; this.stopRain(); reply(on ? 'The rain stopped' : 'There\'s no rain going on'); rainNote(); return; }
                if (this.rain?.todo.length) { reply('A rain is already falling · stop it first'); return; }
                const total = Math.floor(Number(m.total)), secs = Math.floor(Number(m.secs));
                if (!(total >= RAIN_MIN_TOTAL && total <= RAIN_MAX_TOTAL)) { reply(`Drop ${RAIN_MIN_TOTAL} to ${RAIN_MAX_TOTAL.toLocaleString('en-US')} Wobux`); return; }
                if (!(secs >= RAIN_MIN_SECS && secs <= RAIN_MAX_SECS)) { reply(`Make it last ${RAIN_MIN_SECS} seconds to ${RAIN_MAX_SECS / 60} minutes`); return; }
                this.startRain(total, secs, now);
                this.capture(me, 'admin_wobux_rain', { wobux: total, secs });
                reply(`Wobux rain! ${total.toLocaleString('en-US')} Wobux over ${secs >= 60 ? `${Math.round(secs / 6) / 10} minutes` : `${secs} seconds`}`);
                rainNote();
                return;
            }
            case 'sup': {   // supporters (support.ts): the list ('list'), tickets ('tdone' paid, 'tno' cancel), my free times ('slotadd', 'slotdel'), cash by hand ('add'), take one back ('undo'), the fund's goal ('goal')
                const note = await this.adminSup(m, now).catch((e: unknown) => { console.warn('admin sup', e); return e instanceof Error && e.message ? e.message : 'That didn\'t work · try again'; });
                this.send(me, { t: 'admin', ok: true, note, sup: await adminSupport(this.env.DB), state: this.adminState(me) });
                return;
            }
            case 'boom': {   // fireworks everyone sees
                const x = Number(m.x), y = Number(m.y), z = Number(m.z);
                if (![x, y, z].every(Number.isFinite)) return;
                this.broadcast({ t: 'afx', k: 'boom', x, y, z });
                reply('');
                return;
            }
            case 'vanish': case 'badge': {
                if (m.a === 'vanish') me.hid = !!m.on; else me.badge = !!m.on;
                // the badge is on by default (makeAdmin): turning it off is remembered for this player's next time
                if (m.a === 'badge' && me.pid) {
                    if (me.badge) delete this.noBadge[me.pid]; else this.noBadge[me.pid] = 1;
                    this.mark('nobadge');
                }
                this.saveAtt(me);
                this.flagsChanged(me);
                // coming back: everyone gets where I am right away
                if (m.a === 'vanish' && !me.hid && me.mv && me.zone === 'town') { this.pending.add(me.id); this.flushTimer ??= setTimeout(() => this.flush(), TOWN_FLUSH_MS); }
                reply(m.a === 'vanish' ? (me.hid ? 'You\'re invisible in town' : 'You\'re visible again') : (me.badge ? 'Admin badge on' : 'Admin badge off'));
                return;
            }
            case 'endroom': case 'closeroom': {   // end any match (back to its lobby), or close the room and send everyone in it back to town
                const g = m.g;
                const R = isGameId(g) ? this.rooms.get(rk(g, str(m.room, 12))) : undefined;
                if (!R) { reply('That room is gone'); return; }
                if (m.a === 'endroom') {
                    if (R.state !== 'playing') { reply('That room isn\'t playing'); return; }
                    this.endMatch(R, null); this.roomChanged(R);
                    reply(`Ended the ${GAMES[R.g].name} match`); return;
                }
                for (const id of this.peers(R)) { this.sendTo(id, { t: 'sys', text: 'An admin closed this room' }); this.leaveRoom(id); }
                reply(`Closed the ${GAMES[R.g].name} room`); return;
            }
            case 'logout': {
                const showed = me.hid || me.badge;
                me.admin = false; me.hid = false; me.badge = false; this.saveAtt(me);
                this.rng.uncheat(me.id);
                if (showed) this.flagsChanged(me);
                this.send(me, { t: 'admin', ok: false, out: true }); return;
            }
        }
    }
}
