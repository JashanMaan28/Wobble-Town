// The WebSocket protocol between the client and the World Durable Object (GET /ws).
//
// Text frames are JSON objects with a `t` field (the unions below). Binary frames carry town
// movement (see frames.ts). The literal text 'ping' is answered with 'pong' without waking the server.
//
// What the server does NOT see: match gameplay. Players in a room connect to each other directly
// (WebRTC); the server only passes the connection setup along (`sig`) and, for a pair of players
// whose networks can't connect directly, relays their game messages (`rel`).

import type { JobId, JobShift } from './jobs';
import type { AdView, SuggestionView } from './api';
import type { GameId } from './games';
import type { BiomeId } from './rng/biomes';
import type { RollResult } from './rng/roll';
import type { RngView } from './rng/view';
import type { AdminSupport, FundView, GameLocks, SupEvent, SupMe, SupTag, SupThanks } from './support';
import type { RainCoin, RainView, TownEvent } from './townEvents';

export const PROTO = 2;

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
/** a connection's id: 8 hex characters, new on every connect */
export type PlayerId = string;
/** where a player is: walking the town, or inside a minigame */
export type Zone = 'town' | GameId;
/** rough device strength: 0 = phone/tablet, 1 = low-end laptop (Chromebook), 2 = desktop. The strongest device simulates a match. */
export type DeviceTier = 0 | 1 | 2;
/** the look of a character. The server only checks its size and the two names; the client defines the rest. */
export type Avatar = { name: string; user: string; [k: string]: Json };

export interface PublicPlayer {
    id: PlayerId;
    /** a small number standing for this player in binary frames */
    n: number;
    name: string;
    user: string;
    av: Avatar | null;
    zone: Zone;
    afk: boolean;
    guest: boolean;
    tier: DeviceTier;
    /** an admin who vanished: not drawn in town (left out when false) */
    hid?: boolean;
    /** an admin showing the admin badge on their name tag (left out when false) */
    adm?: boolean;
    /** the Wobble RNG aura they wear (shared/rng/auras.ts), checked by the server (left out when none) */
    aura?: string;
    /** their supporter rank (shared/support.ts), from what the server keeps (left out when none) */
    sup?: SupTag;
}

/** what an admin's powers do to players (S2C 'afx'): to one player, or to everyone */
export type AdminFx =
    | { k: 'freeze'; on: boolean }                                // stop moving (or move again)
    | { k: 'launch'; power: number }                              // thrown into the air
    | { k: 'slay' }                                               // fall apart and respawn
    | { k: 'time'; min: number; stop: boolean }                   // the town clock, minutes since midnight
    | { k: 'boom'; x: number; y: number; z: number }              // fireworks at a spot
    | { k: 'world'; grav: number; speed: number; jump: number }   // a world event: gravity, speed and jump for everyone
    | { k: 'note'; text: string; by: string }                     // a private message from an admin
    | { k: 'wobux'; n: number; delta: number };                   // your Wobux changed

export interface PartyView { id: string; leader: PlayerId; members: PlayerId[]; invited: PlayerId[] }

export interface RoomSummary {
    id: string; g: GameId; state: 'lobby' | 'playing';
    host: PlayerId; members: PlayerId[]; waiting: PlayerId[]; watchers: number;
    cfg: Json; at: number;
}

export interface RoomView {
    id: string; g: GameId; state: 'lobby' | 'playing';
    /** the lobby leader: picks the settings and starts the match */
    host: PlayerId;
    /** who simulates the match (bots, rounds, score). The host in a lobby; at start the server picks the strongest device. */
    sim: PlayerId;
    members: PlayerId[];
    /** arrived while a match was running: they play the next one */
    waiting: PlayerId[];
    watchers: PlayerId[];
    ready: PlayerId[];
    cfg: Json;
    picks: Record<PlayerId, Json>;
    /** party id per player, so team games can keep parties together */
    parties: Record<PlayerId, string>;
    roster: Json[] | null;
    seed: number;
    /** when the match started (server clock, ms) */
    at: number;
}

export interface IceServer { urls: string | string[]; username?: string; credential?: string }

export interface YouInfo { name: string; user: string; acct: string; guest: boolean; pid: string | null; /** my supporter rank (left out when none) */ sup?: SupTag }

// ---------- client -> server ----------
export type C2S =
    | { t: 'hello'; v: number; tok?: string; pid?: string; name?: string; av: Avatar | null; tier: DeviceTier }
    | { t: 'chat'; text: string }
    | { t: 'pchat'; text: string }
    | { t: 'emote'; e: string }
    | { t: 'av'; av: Avatar }
    | { t: 'zone'; z: Zone }
    | { t: 'afk'; on: boolean }
    /** something that happened in town that everyone there should see (a car spawned, a door...). The server only passes it on. */
    | { t: 'tev'; d: Json }
    /** a small private message to one player (friend requests, sending town state to a newcomer) */
    | { t: 'dm'; to: PlayerId; d: Json }
    /** a casino table (the server deals: server/tables.ts): sit down or ask again ('hi'), or play ('act') */
    | { t: 'tbl'; k: 'hi' | 'act'; d: Json }
    /**
     * Wobble RNG (the server rolls: server/rng.ts): my state ('hi'), up to n rolls ('roll'), wear an aura ('eq', id ''
     * takes it off), buy n potions with Wobux ('buy'), drink one ('drink'), make a charm ('craft')
     */
    | { t: 'rng'; k: 'hi' | 'roll' | 'eq' | 'buy' | 'drink' | 'craft'; id?: string; n?: number }
    /**
     * supporter perks (server checks the rank: shared/support.ts): my support ('hi'), fireworks where I stand ('fw'),
     * or my glow and join message ('set')
     */
    | { t: 'sup'; k: 'hi' | 'fw' | 'set'; x?: number; y?: number; z?: number; glow?: string; join?: boolean }
    /** pick up a Wobux rain coin I walked into (the server checks I'm near it: shared/townEvents.ts) */
    | { t: 'coin'; id: number }
    // parties
    | { t: 'pinv'; to: PlayerId }
    | { t: 'pjoin'; party: string }
    | { t: 'pdecline'; party: string }
    | { t: 'pleave' }
    | { t: 'pkick'; id: PlayerId }
    | { t: 'plead'; id: PlayerId }
    // rooms (a player is in at most one room)
    // jobs around town (shared/jobs.ts): start a shift, count the stop I'm standing at, or quit
    | { t: 'job'; k: 'start'; j: JobId } | { t: 'job'; k: 'hit'; i: number } | { t: 'job'; k: 'quit' }
    | { t: 'rjoin'; g: GameId; room?: string; pick?: Json }   // room: an id, 'new', or nothing = follow my party leader, else any open lobby, else a new one
    | { t: 'rwatch'; g: GameId; room?: string }
    | { t: 'rleave' }
    | { t: 'rready'; on: boolean }
    | { t: 'rcfg'; cfg: Json }                                // host only, lobby only
    | { t: 'rpick'; pick: Json }
    | { t: 'rstart'; roster: Json[]; cfg?: Json }             // host only
    | { t: 'rend'; res?: Json }                               // host or sim only
    // match traffic helpers
    | { t: 'sig'; to: PlayerId; d: Json }                     // WebRTC offer/answer/candidates to someone in my room
    | { t: 'rel'; to?: PlayerId[]; d: Json }                  // relay a game message to those room peers (all of them when `to` is missing)
    // admin
    | { t: 'alogin'; pw: string }
    | { t: 'a'; a: string; [k: string]: Json | undefined };

// ---------- server -> client ----------
export type S2C =
    | { t: 'welcome'; v: number; id: PlayerId; n: number; you: YouInfo; players: PublicPlayer[]; rooms: RoomSummary[]; room: RoomView | null; party: PartyView | null; motd: string; ice: IceServer[]; now: number }
    | { t: 'join'; p: PublicPlayer }
    | { t: 'leave'; id: PlayerId }
    | { t: 'pav'; id: PlayerId; av: Avatar | null; name: string; user: string }
    | { t: 'pzone'; id: PlayerId; z: Zone }
    | { t: 'afk'; id: PlayerId; on: boolean }
    | { t: 'afkout' }                                         // you were moved out of a lobby for being away
    | { t: 'chat'; id: PlayerId; text: string }
    | { t: 'pchat'; id: PlayerId; name: string; text: string }
    | { t: 'emote'; id: PlayerId; e: string }
    | { t: 'tev'; f: PlayerId; d: Json }
    | { t: 'dm'; f: PlayerId; d: Json }
    /** a casino table's dealer: the public state ('pub', s), something only I may see ('priv', d), or the credits it holds for me ('bal', c). e: the table's run (a new one starts its versions again) */
    | { t: 'tbl'; g: GameId; e: number; k: 'pub' | 'priv' | 'bal'; s?: Json; d?: Json; c?: number }
    /**
     * Wobble RNG: my rolling (v), the rolls I asked for (r), my Wobux after buying (w), or what went wrong (e).
     * From an admin's cheat: a line to show me (note), and od when my owned items changed (drops given)
     */
    | { t: 'rng'; v?: RngView; r?: RollResult[]; w?: number; e?: string; note?: string; od?: true }
    /** someone rolled a rare aura (a) or got a cosmetic drop (drop): everyone online hears about it */
    | { t: 'rngfx'; id: PlayerId; name: string; a: string; luck: number; star?: true; drop?: string }
    /** the aura someone wears now ('' = none) */
    | { t: 'paura'; id: PlayerId; a: string }
    /** the weather over the Lucky Shrine changed */
    | { t: 'biome'; b: BiomeId; until: number; nx: BiomeId }
    /** the New Server Fund (on joining, and whenever it moves). ms: a milestone it just reached (0.25, 0.5, 0.75, 1) */
    | { t: 'fund'; f: FundView; ms?: number }
    /** the games locked to a rank (on joining, and whenever an admin changes them) */
    | { t: 'glock'; l: GameLocks }
    // my job shift (null: none; e: why not), and shifts I can still be paid for today
    | { t: 'job'; s: JobShift | null; left?: number; e?: string }
    // a shift done and paid: chips (cents), Wobble Pass XP, shifts left today
    | { t: 'jobpay'; j: JobId; chips: number; xp: number; left: number }
    /** a player picked up their job's tool (j) for a shift, or put it away (null: the shift ended) */
    | { t: 'jtool'; id: PlayerId; j: JobId | null }
    /** a player counted a stop: sweep, water or hand over the parcel */
    | { t: 'jact'; id: PlayerId; j: JobId }
    /** the admins' town events still to come or on (on joining, and whenever an admin changes them): shared/townEvents.ts */
    | { t: 'tevs'; l: TownEvent[] }
    /** Wobux the admins gave me ('pay': pay everyone online; 'coin': a rain coin I picked up), and my balance after */
    | { t: 'wbx'; n: number; w: number; why: 'pay' | 'coin' }
    /** a Wobux rain started (on joining too, while one is on), or stopped (null) */
    | { t: 'rain'; r: RainView | null }
    /** rain coins dropping (on joining: the ones still lying about) */
    | { t: 'coin'; c: RainCoin[] }
    /** a rain coin is gone: picked up (by: who) or faded ('') */
    | { t: 'coinx'; id: number; by: PlayerId | '' }
    /** someone's supporter rank changed (null = none) */
    | { t: 'psup'; id: PlayerId; sup: SupTag | null }
    /** a VIP+ or better arrived in town (its join message) */
    | { t: 'supjoin'; id: PlayerId; name: string; sup: SupTag }
    /** a supporter launched fireworks (/fw) */
    | { t: 'supfw'; id: PlayerId; x: number; y: number; z: number; sup: SupTag }
    /** a public moment: someone joined the ranks, became MVP+, was gifted support, or the fund got a gift */
    | { t: 'supev'; e: SupEvent }
    /** my own support: what I have (me), a thank-you when it was recorded (thx), or what went wrong (e) */
    | { t: 'sup'; me?: SupMe; thx?: SupThanks; e?: string; /** one of my tickets changed (paid or cancelled): this says how */ tk?: string }
    | { t: 'sys'; text: string }
    | { t: 'announce'; text: string; secs: number }
    | { t: 'clearchat' }
    // parties
    | { t: 'party'; p: PartyView | null }
    | { t: 'pinv'; f: PlayerId; party: string; n: number }
    | { t: 'pdecline'; f: PlayerId }
    | { t: 'pfollow'; g: GameId; f: PlayerId; room: string }  // your party leader went into a room: follow them
    | { t: 'perr'; e: string }
    // rooms
    | { t: 'rooms'; list: RoomSummary[] }                     // every room of every game, sent whenever one changes
    | { t: 'room'; r: RoomView | null }                       // the room you're in (null = you're in none now)
    | { t: 'rstart'; r: RoomView }
    | { t: 'rend'; res: Json }
    | { t: 'rleft'; id: PlayerId }                            // someone left the match you're in or watching
    | { t: 'rwatcher'; id: PlayerId }                         // to the sim: a watcher arrived, send them a snapshot
    | { t: 'rerr'; e: string }
    | { t: 'sig'; f: PlayerId; d: Json }
    | { t: 'rel'; f: PlayerId; d: Json }
    // moderation
    | { t: 'kicked'; reason: string; until: number }
    | { t: 'banned'; reason: string; until: number }
    | { t: 'rename'; name: string; user: string; filter?: boolean; /** an admin changed my username: log in with this one now */ acct?: string }
    | { t: 'tp'; x: number; y: number; z: number; by: string }
    | ({ t: 'afx' } & AdminFx)                               // an admin power acting on you (see AdminFx)
    | { t: 'pflag'; id: PlayerId; hid: boolean; adm: boolean } // an admin vanished, came back, or showed the badge
    /** auto: an admin account (ADMIN_USERS) logged in, so the server made this connection admin without a password */
    | { t: 'admin'; ok: boolean; auto?: true; e?: string; out?: boolean; note?: string; state?: AdminState; stats?: AdminStats; board?: AdminBoard; names?: NameWaiting[]; sup?: AdminSupport; tev?: TownEvent[]; rain?: RainView | null };

/** one UTC day of what the server counted (the World keeps the last 35) */
export interface DayStats {
    /** the most players online at once */
    peak: number;
    /** different players (by player key) and different accounts that connected */
    players: number; accounts: number;
    /** connections that got in */
    joins: number;
    /** messages players sent the server: Cloudflare counts 20 of them as one request */
    msgs: number;
    /** match messages relayed through the server (players whose networks couldn't connect directly) */
    relay: number;
    /** matches started, per game */
    matches: Record<string, number>;
    /** the most players online in each UTC hour (24 entries) */
    hours: number[];
    /** visits that began (a player connecting who wasn't on in the last 30 minutes), and how many of them were someone's first */
    visits: number; newPlayers: number;
    /** visits from phones and tablets (the rest are from computers) */
    mobile: number;
    /** visits by country (two-letter code; '' when unknown) */
    countries: Record<string, number>;
    /** seconds players spent connected, counted when they leave */
    playSecs: number;
    /** chat messages sent (town and party) */
    chat: number;
    /**
     * seconds spent in each place: 'town' (walking around town), 'lobby:<game>' (in a game's lobby, waiting for a
     * match), 'play:<game>' (in a match) and 'watch:<game>' (watching one). Counted when someone moves on or leaves.
     */
    where: Record<string, number>;
}

/** what the World has counted since it started counting, past the days it keeps */
export interface AllTimeStats {
    /** the first day counted ('YYYY-MM-DD', UTC) */
    since: string;
    /** visits were counted exactly from this day on; before it, one visit per player per day (an estimate) */
    exactFrom: string;
    visits: number; matches: number; chat: number; playSecs: number;
    /** seconds in each place, as DayStats.where */
    where: Record<string, number>;
    /** the most players online at once, and when */
    peak: number; peakAt: number;
}

export interface AdminStats {
    now: number;
    online: number;
    /** people in each game right now ('town' too) */
    zones: Record<string, number>;
    /** oldest first, keyed by 'YYYY-MM-DD' (UTC); today is the last */
    days: { day: string; s: DayStats }[];
    accounts: {
        total: number;
        /** new accounts per UTC day, last 14 days, oldest first */
        newByDay: { day: string; n: number }[];
        active1d: number; active7d: number; active30d: number;
        /** logins that haven't run out */
        logins: number;
        /** hours played by everyone with an account (from the minutes stat) */
        hours: number;
        /** matches won by account holders, per game (from the w_<game> stats) */
        winsByGame: Record<string, number>;
        /** most hours played */
        top: { u: string; hours: number }[];
    } | null;
    all: AllTimeStats;
    /** every player key ever seen (guests and accounts), from D1 */
    visitors: {
        /** different players, and the visits they made (counted from `since`) */
        total: number; visits: number;
        /** seconds connected, all together */
        secs: number;
        /** players seen on two or more different days */
        returning: number;
        active1d: number; active7d: number; active30d: number;
        /** players first seen 1-30 days ago, and how many of them came back on another day */
        newRecent: number; cameBack: number;
        /** when the first one was seen (ms) */
        since: number;
    } | null;
    turn: {
        key: boolean; counting: boolean; missing: string[]; on: boolean;
        gb: number | null; limit: number | null; at: number; error: string;
    };
}

export interface AdminState {
    motd: string;
    online: number;
    bans: { k: string; name: string; until: number; reason: string; at: number; net: boolean; kick: boolean }[];
    players: { id: PlayerId; name: string; user: string; zone: Zone; muted: number; admin: boolean; acct: string; frozen: boolean; /** their username is waiting for an admin */ pend?: boolean }[];
    /** the admin asking: vanished, showing the badge */
    you: { hid: boolean; badge: boolean };
    /** what's set for everyone: a world event (1 = normal) and the clock an admin set (null = nobody did) */
    world: { grav: number; speed: number; jump: number };
    clock: { min: number; stop: boolean } | null;
}

/** the admin panel's Names tab: a new username waiting for an admin, and when the account was made */
export interface NameWaiting { u: string; t: number }

/** the admin panel's Community tab: suggestions waiting for a yes or no, the approved ones, the ads */
export interface AdminBoard {
    pending: SuggestionView[];
    open: SuggestionView[];
    ads: AdView[];
}
