// The network layer as the rest of the client sees it. The engine, the town, the UI and the
// minigames use only these interfaces; `createNet()` in ./index.ts returns the implementation.
//
// Nothing here knows about React or three.js.

import type { JobId } from '../../shared/jobs';
import type { GameId } from '../../shared/games';
import type { S2C, AdminBoard, AdminFx, AdminState, AdminStats, Avatar, NameWaiting, DeviceTier, IceServer, Json, PartyView, PlayerId, PublicPlayer, RoomSummary, RoomView, YouInfo, Zone } from '../../shared/protocol';
import type { AdminSupport, FundView, GameLocks, SupMe } from '../../shared/support';
import type { RainCoin, RainView, TownEvent } from '../../shared/townEvents';
import type { AccountView, Api, ApiName, ApiResult } from '../../shared/api';
import type { DailyView, Payout } from '../../shared/challenges';

export type NetStatus = 'off' | 'connecting' | 'on' | 'retry';

/** returned by every `on(...)`: call it to stop listening */
export type Off = () => void;

export interface NetEvents {
    status: (status: NetStatus) => void;
    /** connected and greeted: `players`, `rooms`, `room`, `party` and `you` are filled in */
    welcome: () => void;
    join: (p: PublicPlayer) => void;
    leave: (p: PublicPlayer) => void;
    /** a player's avatar, name, zone or afk flag changed (the object in `players` is already updated) */
    player: (p: PublicPlayer) => void;
    /** a town movement payload (see shared/townMove.ts) from another player */
    move: (id: PlayerId, payload: Uint8Array) => void;
    chat: (from: PlayerId, text: string, party: boolean) => void;
    emote: (from: PlayerId, emote: string) => void;
    system: (text: string) => void;
    announce: (text: string, secs: number) => void;
    clearChat: () => void;
    townEvent: (from: PlayerId, d: Json) => void;
    dm: (from: PlayerId, d: Json) => void;
    /** a casino table's dealer (the server) said something: see the 'tbl' message in shared/protocol.ts */
    table: (m: { g: GameId; e: number; k: 'pub' | 'priv' | 'bal'; s?: Json; d?: Json; c?: number }) => void;
    party: (p: PartyView | null) => void;
    partyInvite: (from: PlayerId, party: string, size: number) => void;
    partyDecline: (from: PlayerId) => void;
    /** my party leader went into a room: the UI should follow (rooms.join(g, room)) */
    partyFollow: (g: GameId, from: PlayerId, room: string) => void;
    /** a party or room request failed; the text is ready to show */
    error: (text: string) => void;
    rooms: (list: RoomSummary[]) => void;
    /** the room I'm in changed (or I left it: null). `prev` is what it was. */
    room: (r: RoomView | null, prev: RoomView | null) => void;
    matchStart: (r: RoomView) => void;
    matchEnd: (res: Json) => void;
    /** someone left the match I'm in or watching */
    peerLeft: (id: PlayerId) => void;
    /** only for the sim: a watcher arrived and needs a snapshot of the match */
    watcher: (id: PlayerId) => void;
    afkOut: () => void;
    kicked: (banned: boolean, reason: string, until: number) => void;
    renamed: (name: string, user: string, byFilter: boolean) => void;
    teleport: (x: number, y: number, z: number, by: string) => void;
    /** an admin power acting on me (frozen, launched, the clock, a world event, fireworks...) */
    adminFx: (fx: AdminFx) => void;
    admin: (m: AdminMsg) => void;
    account: (acct: AccountView | null) => void;
    /** today's challenges moved (a stats report, or I asked); `got`: what finishing some just paid */
    daily: (d: DailyView, got: Payout | null) => void;
    /** my Wobble Pass XP went up (a stat report earned some) */
    px: (xp: number) => void;
    /** Wobble RNG: my rolling, the rolls I asked for, my Wobux after buying, or what went wrong (server/rng.ts) */
    rng: (m: Extract<S2C, { t: 'rng' }>) => void;
    /** someone rolled a rare aura or got a drop (not me: I hear my own rolls in 'rng') */
    rngFx: (m: Extract<S2C, { t: 'rngfx' }>) => void;
    /** the aura someone wears changed ('' = none): me too (the object in `players` is already updated for others) */
    aura: (id: PlayerId, a: string) => void;
    /** the weather over the Lucky Shrine */
    biome: (m: Extract<S2C, { t: 'biome' }>) => void;
    /** the New Server Fund moved (ms: a milestone it just reached) */
    fund: (m: Extract<S2C, { t: 'fund' }>) => void;
    /** the games locked to a rank */
    glock: (m: Extract<S2C, { t: 'glock' }>) => void;
    job: (m: Extract<S2C, { t: 'job' | 'jobpay' }>) => void;
    /** someone's job tool: picked up or put away (jtool), or used at a stop (jact) */
    jtool: (m: Extract<S2C, { t: 'jtool' | 'jact' }>) => void;
    /** the admins' town events still to come or on */
    tevs: (l: TownEvent[]) => void;
    /** Wobux the admins gave me, and a Wobux rain: it starting and stopping, its coins dropping and going */
    live: (m: Extract<S2C, { t: 'wbx' | 'rain' | 'coin' | 'coinx' }>) => void;
    /** my own support: what I have, a thank-you, or an error (shared/support.ts) */
    sup: (m: Extract<S2C, { t: 'sup' }>) => void;
    /** a VIP+ or better arrived in town */
    supJoin: (m: Extract<S2C, { t: 'supjoin' }>) => void;
    /** a supporter launched fireworks */
    supFw: (m: Extract<S2C, { t: 'supfw' }>) => void;
    /** a public supporter moment (a new rank, a gift, MVP+, a gift to the fund) */
    supEv: (m: Extract<S2C, { t: 'supev' }>) => void;
}

export interface Emitter<E> {
    on<K extends keyof E>(ev: K, fn: E[K]): Off;
}

// ---------- match traffic: every player in a room, connected to every other ----------
export type LinkState = 'connecting' | 'direct' | 'relay';

export interface MeshSend {
    /** one player or several; missing = everyone else in the room */
    to?: PlayerId | PlayerId[];
    /**
     * true (the default): arrives, in order (events: a hit, a round ending).
     * false: may be dropped or arrive late, never resent (positions sent many times a second).
     */
    reliable?: boolean;
}

export interface MeshEvents {
    /** `data` is what the sender passed to send(): a JSON value, or a Uint8Array */
    message: (from: PlayerId, data: Json | Uint8Array) => void;
    link: (id: PlayerId, state: LinkState | 'closed') => void;
}

/**
 * The connections between me and everyone else in my room (members, waiting and watchers).
 * It exists from the moment I join a room until I leave it, so links are already up when the match starts.
 * A link is 'direct' (WebRTC) or, when the two networks can't reach each other, 'relay' (through the server).
 * Either way send() and 'message' behave the same.
 */
export interface Mesh extends Emitter<MeshEvents> {
    readonly room: string;
    readonly links: ReadonlyMap<PlayerId, LinkState>;
    send(data: Json | Uint8Array, opts?: MeshSend): void;
    /** resolves when every link is direct or relay (links fall back to relay after a few seconds, so this always resolves) */
    ready(): Promise<void>;
    /** round-trip time to a peer in ms, or 0 when unknown */
    ping(id: PlayerId): number;
}

export interface Rooms {
    /** every room of every game */
    readonly list: readonly RoomSummary[];
    /** the room I'm in (as a member, waiting, or watching), or null */
    readonly current: RoomView | null;
    /** the mesh for `current`, or null */
    readonly mesh: Mesh | null;
    readonly isHost: boolean;
    readonly isSim: boolean;
    readonly isWatching: boolean;
    /** room: an id, 'new', or nothing (follow my party leader, else any open lobby, else a new room) */
    join(g: GameId, room?: string, pick?: Json): void;
    watch(g: GameId, room?: string): void;
    leave(): void;
    ready(on: boolean): void;
    setCfg(cfg: Json): void;
    setPick(pick: Json): void;
    start(roster: Json[], cfg?: Json): void;
    end(res?: Json): void;
}

export interface Party {
    readonly current: PartyView | null;
    invite(id: PlayerId): void;
    accept(party: string): void;
    decline(party: string): void;
    leave(): void;
    kick(id: PlayerId): void;
    makeLeader(id: PlayerId): void;
}

export interface Accounts {
    /** the logged-in account, or null for a guest */
    readonly current: AccountView | null;
    readonly token: string;
    call<K extends ApiName>(name: K, body: Api[K]['req']): Promise<ApiResult<Api[K]['res']>>;
    signup(u: string, p: string, em?: string, agree?: boolean): Promise<string>;   // '' = ok, else the error text · agree: ticked the community rules
    login(u: string, p: string): Promise<string>;
    logout(): Promise<void>;
    /** saved progress: set a key (debounced upload); read with `current.save[key]` */
    saveKey(key: string, value: string): void;
    /** (added) saved progress for a key: the account's when logged in, else this browser's guest progress (which signup uploads) */
    load(key: string): string | null;
    addStats(add: Record<string, number>): void;
}

/** the World's answer to an admin login or action (S2C 'admin' without its t) */
export interface AdminMsg { ok: boolean; auto?: true; e?: string; out?: boolean; note?: string; state?: AdminState; stats?: AdminStats; board?: AdminBoard; names?: NameWaiting[]; sup?: AdminSupport; tev?: TownEvent[]; rain?: RainView | null }

export interface NetClient extends Emitter<NetEvents> {
    readonly status: NetStatus;
    /** my connection id, or null when offline */
    readonly id: PlayerId | null;
    readonly you: YouInfo | null;
    /** the New Server Fund and my own support, as the World last said (they can arrive before the UI listens) */
    readonly fund: FundView | null;
    /** the games locked to a rank, as the World last said */
    readonly locks: GameLocks;
    /** the admins' town events, as the World last said */
    readonly townEvents: TownEvent[];
    /** a Wobux rain still dropping coins, and the coins lying about, as the World last said */
    readonly rain: { r: RainView | null; coins: RainCoin[] };
    readonly supMe: SupMe | null;
    /** this connection is admin: the World's last word on it (auto when an admin account logged in), or null. The World
     *  says it right after the welcome, which can be before the admin panel listens, so the panel starts from this. */
    readonly admin: AdminMsg | null;
    /** everyone else online, by id */
    readonly players: ReadonlyMap<PlayerId, PublicPlayer>;
    readonly motd: string;
    readonly iceServers: readonly IceServer[];
    /** round-trip time to the server in ms */
    readonly ping: number;
    /** server clock (ms) estimated from the welcome: use for things everyone must agree on */
    serverNow(): number;

    /** connect (and keep reconnecting with backoff). `hello` is read again on every reconnect. */
    connect(hello: () => { name: string; av: Avatar | null; tier: DeviceTier }): void;
    disconnect(): void;

    nameOf(id: PlayerId): string;
    avatarOf(id: PlayerId): Avatar | null;

    sendMove(payload: Uint8Array, rest: boolean): void;
    chat(text: string): void;
    partyChat(text: string): void;
    emote(e: string): void;
    setAvatar(av: Avatar): void;
    setZone(z: Zone): void;
    setAfk(on: boolean): void;
    townEvent(d: Json): void;
    dm(to: PlayerId, d: Json): void;
    /** to the casino table I'm at (the server deals) */
    table(k: 'hi' | 'act', d: Json): void;
    /** to Wobble RNG (the server rolls): see the 'rng' message in shared/protocol.ts */
    rng(k: 'hi' | 'roll' | 'eq' | 'buy' | 'drink' | 'craft', id?: string, n?: number): void;
    /** supporter perks (the server checks the rank): see the 'sup' message in shared/protocol.ts */
    sup(k: 'hi' | 'fw' | 'set', args?: { x?: number; y?: number; z?: number; glow?: string; join?: boolean }): void;
    /** pick up a Wobux rain coin I walked into (the server checks) */
    coinPick(id: number): void;
    /** jobs around town (shared/jobs.ts): start a shift, count the stop I'm at, or quit */
    job(m: { k: 'start'; j: JobId } | { k: 'hit'; i: number } | { k: 'quit' }): void;

    readonly rooms: Rooms;
    readonly party: Party;
    readonly accounts: Accounts;

    adminLogin(pw: string): void;
    adminAct(action: string, args?: Record<string, Json>): void;
}
