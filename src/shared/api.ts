// The HTTP API for accounts (POST /api/<name> with a JSON body; GET works for config and lb).
// Every answer is JSON: { ok: true, ... } or { ok: false, e: 'what went wrong, in plain words' }.

import type { PassGot, PassTrack, PassView } from './pass';
import type { CasinoBoard, CasinoView } from './casino/bank';
import type { Risk } from './casino/plinko';
import type { MinesEnd, MinesRound } from './casino/mines';
import type { RewardView } from './reward';
import type { DailyView, Payout } from './challenges';
import { GAME_IDS, hasWins, isLive, type GameId } from './games';
import type { EventView } from './events';
import type { WeekPrize, WeekView } from './weekly';
import type { PremiumHatch } from './premium';
import type { PresentView, SupportView, TicketTier, TicketView } from './support';

export const USER_RE = /^[A-Za-z0-9_]{3,16}$/;
/** saved progress: a flat map of key -> JSON text, like localStorage. Keys must match this. */
export const SAVE_KEY_RE = /^wobbleTown\.[A-Za-z0-9_.]{1,40}$/;
export const MAX_SAVE = 64 * 1024;

/** the stats that have leaderboards, and the most one report may add (a match can't give more than this) */
export const STAT_CAP: Record<string, number> = {
    wins: 1, kills: 60, beds: 4, mins: 15,
    ...Object.fromEntries(GAME_IDS.map(g => ['w_' + g, 1])),
    // a match played (the game runner reports it once a match has gone on a minute): daily challenges count these
    ...Object.fromEntries(GAME_IDS.map(g => ['p_' + g, 1])),
    // Wobble Gum: eggs opened, coins earned (as a score: 100 x log10 of the coins, see gumCoinScore), highest rebirth
    gum_eggs: 3000, gum_coins: 300, gum_rebirth: 5,
};
/** Wobble Gum's coins run past what a stat can count, so its board keeps 100 x log10 of them (to within 2.3%) */
export const gumCoinScore = (coins: number): number => coins >= 1 ? Math.floor(100 * Math.log10(coins)) : 0;
export const gumCoinsOfScore = (v: number): number => v > 0 ? Math.pow(10, v / 100) : 0;
/** the game a stat belongs to: its wins (w_kart) or a game's own stat (gum_coins); null for the overall ones */
export function statGame(k: string): GameId | null {
    const id = k.startsWith('w_') ? k.slice(2) : k.startsWith('gum_') ? 'gum' : null;
    return id && (GAME_IDS as readonly string[]).includes(id) ? id as GameId : null;
}
/** a stat that has a board: overall ones always; a game's only while it's on, and wins only for games that have winners */
const shownStat = (k: string): boolean => {
    const g = statGame(k);
    return !g || (k.startsWith('w_') ? hasWins(g) : isLive(g));
};
/** the leaderboards: Wobux first (read from the wallet; players never report it), then the stats (none for hidden games) */
export const LB_KEYS = ['wobux', ...Object.keys(STAT_CAP).filter(k => !k.startsWith('p_') && shownStat(k))];
export const LB_SIZE = 50;

export interface AccountView {
    /** the username, as the player typed it */
    u: string;
    /** a stable player key (bans and mutes use it) */
    pid: string;
    /** recovery Gmail, and whether Google verified it */
    em: string; emv: boolean;
    /** goes up every time the saved progress changes */
    rev: number;
    save: Record<string, string>;
    stats: Record<string, number>;
    created: number;
    /** Wobux: the town-wide premium currency, kept by the server (never in `save`, which players can write).
     *  A view saved by an older version has none: read it as `acct.wobux ?? 0`. */
    wobux: number;
    /** the avatar shop items this account bought (src/shared/shop.ts). Older saved views have none: `acct.owned ?? []`. */
    owned: string[];
    /** true while an admin hasn't checked the username yet (others see a Wobbler name until then) */
    review?: boolean;
    /** the display name an admin locked this account to: the game shows it whatever the player picks */
    lock?: string;
}

// ---------- the community center: the suggestion box, the voting board and the ads board ----------
/** the most one suggestion may say, and the least */
export const MAX_SUGGESTION = 200, MIN_SUGGESTION = 6;
/** suggestions one account may have waiting for an admin at once */
export const MAX_PENDING_PER_ACCOUNT = 3;
export const MAX_AD_TITLE = 48, MAX_AD_TEXT = 200;
/** ads on the board at once */
export const MAX_ADS = 12;
export const AD_TONES = ['sun', 'sky', 'leaf', 'berry', 'grape', 'tang'] as const;
export type AdTone = (typeof AD_TONES)[number];

/** a suggestion: who wrote it (their username), what it says, its votes, when it was written */
export interface SuggestionView { id: number; u: string; text: string; votes: number; at: number }
/** an ad an admin pinned to the board */
export interface AdView { id: number; title: string; text: string; tone: AdTone; at: number }
export interface BoardView {
    ads: AdView[];
    /** the approved suggestions, most votes first */
    open: SuggestionView[];
    /** the ones I voted for (empty for guests) */
    voted: number[];
    /** how many of mine are waiting for an admin */
    pending: number;
}

export type ApiFail = { ok: false; e: string };
export type ApiResult<T> = ({ ok: true } & T) | ApiFail;

export interface Api {
    config: { req: {}; res: { google: string } };
    signup: { req: { u: string; p: string; em?: string; save?: Record<string, string>; /** agreed to the community rules (shared/rules.ts): the server refuses a sign-up without it */ agree?: boolean }; res: { tok: string; acct: AccountView } };
    login: { req: { u: string; p: string }; res: { tok: string; acct: AccountView } };
    me: { req: { tok: string }; res: { acct: AccountView } };
    logout: { req: { tok: string }; res: {} };
    save: { req: { tok: string; save: Record<string, string> }; res: { rev: number } };
    /** report stats. It also moves today's challenges along: `daily` is where they stand, `got` what finishing some paid and `wobux` my balance after */
    stat: { req: { tok: string; add: Record<string, number> }; res: { stats: Record<string, number>; daily?: DailyView; got?: Payout; wobux?: number; /** my Wobble Pass XP, when this report earned some */ px?: number } };
    /** today's challenges and my streak (shared/challenges.ts) */
    daily: { req: { tok: string }; res: { d: DailyView } };
    lb: { req: { k: string; tok?: string }; res: { k: string; list: [string, number][]; mine: { u: string; v: number; rank: number } | null } };
    /** this week's featured boards (shared/weekly.ts), my place on each, and last week's winners */
    lbweek: { req: { tok?: string }; res: { v: WeekView } };
    /** weekly prizes I won and haven't heard about yet (they're in the wallet already); reading them marks them heard */
    lbprizes: { req: { tok: string }; res: { got: WeekPrize[]; wobux: number } };
    password: { req: { tok: string; old: string; p: string }; res: {} };
    /** set, verify (cred = a Google sign-in token) or remove (neither field) the recovery Gmail */
    email: { req: { tok: string; em?: string; cred?: string }; res: { acct: AccountView } };
    /** forgotten password: sign in with Google. Without `p` it only says which account; with `p` it sets the new password and logs in. */
    recover: { req: { cred: string; p?: string }; res: { u?: string; tok?: string; acct?: AccountView } };
    /** the community center's boards (anyone; with a token it also says what I voted for) */
    board: { req: { tok?: string }; res: BoardView };
    /** drop a suggestion in the box: it waits for an admin before anyone can vote on it */
    suggest: { req: { tok: string; text: string }; res: { pending: number } };
    /** vote for an approved suggestion (on), or take the vote back */
    vote: { req: { tok: string; id: number; on: boolean }; res: { id: number; votes: number; on: boolean } };
    // ---------- the casino (credits: shared/casino/bank.ts) ----------
    /** my Wobux and credits. `settle`: a table still holding my credits (the page was closed mid-game) pays them back */
    cz: { req: { tok: string; settle?: boolean }; res: { v: CasinoView } };
    /** swap whole Wobux for credits ('in') or credits for whole Wobux ('out') */
    /** buy an avatar shop item with Wobux: the account afterwards (fewer Wobux, the item owned) */
    buy: { req: { tok: string; item: string }; res: { acct: AccountView } };
    /** my daily login reward: where the streak stands, or (claim) collect today's: `got` Wobux and the account afterwards */
    reward: { req: { tok: string; claim?: boolean }; res: { v: RewardView; got: number; acct?: AccountView } };
    /** every timed event's window (shared/events.ts), and the server's clock */
    events: { req: {}; res: { list: EventView[]; now: number } };
    /** buy and hatch `n` of a Wobble Gum premium egg (shared/premium.ts): the server rolls the pets */
    gegg: { req: { tok: string; egg: string; n: number }; res: { pets: PremiumHatch[]; wobux: number } };
    /** premium pets the game hasn't saved yet */
    gwait: { req: { tok: string }; res: { pets: PremiumHatch[] } };
    /** the game has saved these premium pets */
    ggot: { req: { tok: string; ids: number[] }; res: {} };
    czx: { req: { tok: string; dir: 'in' | 'out'; n: number }; res: { v: CasinoView } };
    /** one spin of slot machine `m`: the server picks the stops */
    czslot: { req: { tok: string; m: number; bet: number }; res: { stops: number[]; pay: number; v: CasinoView } };
    /** drop `n` Plinko balls of `bet` each: the server picks the paths */
    czplinko: { req: { tok: string; risk: Risk; bet: number; n: number }; res: { drops: { path: number[]; bin: number; pay: number }[]; v: CasinoView } };
    /** Wobble Mines (shared/casino/mines.ts): my round in play ('get'), a new one ('start': bet, n mines), turn tile i
     *  over ('pick') or take the winnings ('cash'). `r`: the round in play afterwards; `end`: how it ended, if it did */
    czmines: { req: { tok: string; a: 'get' | 'start' | 'pick' | 'cash'; bet?: number; n?: number; i?: number }; res: { r: MinesRound | null; end?: MinesEnd; v: CasinoView } };
    /** sit at a table: all my credits go on it */
    czsit: { req: { tok: string; g: string }; res: { v: CasinoView } };
    /** stand up: the stack the server dealt me comes back as credits */
    czstand: { req: { tok: string; g: string }; res: { back: number; v: CasinoView } };
    /** the board above the cashier: today's biggest wins and what everyone won and lost (anyone may read it) */
    casinoboard: { req: {}; res: { b: CasinoBoard } };
    /** the Supporters screen (shared/support.ts): the New Server Fund, the Wall of Thanks, and with a token my own support */
    support: { req: { tok?: string }; res: { v: SupportView } };
    /** make a support ticket: a rank (or months of MVP+) for me or a friend, paid in cash at the time picked */
    supTicket: { req: { tok: string; tier: TicketTier; months?: number; for?: string; anon?: boolean; slot?: number; note?: string }; res: { t: TicketView } };
    /** pick another time for my waiting ticket (slot), or cancel it */
    supTicketSet: { req: { tok: string; id: number; slot?: number; cancel?: boolean }; res: { t: TicketView } };
    /** Wobble Premium's daily present: where it stands, or (open) open it: the avatar item it held (null: I own them all) */
    supGift: { req: { tok: string; open?: boolean }; res: { v: PresentView; item?: string | null; acct?: AccountView } };
    /** the Wobble Pass (server/pass.ts): where it stands, or (claim) claim one level's reward (lv, track) or everything ready */
    pass: { req: { tok: string; claim?: boolean; lv?: number; track?: PassTrack }; res: { v: PassView; got?: PassGot[]; acct?: AccountView } };
}
export type ApiName = keyof Api;
