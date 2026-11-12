// The HTTP API for accounts (POST /api/<name> with a JSON body; GET works for config and lb).
// Every answer is JSON: { ok: true, ... } or { ok: false, e: 'what went wrong, in plain words' }.

import { GAME_IDS } from './games';

export const USER_RE = /^[A-Za-z0-9_]{3,16}$/;
/** saved progress: a flat map of key -> JSON text, like localStorage. Keys must match this. */
export const SAVE_KEY_RE = /^wobbleTown\.[A-Za-z0-9_.]{1,40}$/;
export const MAX_SAVE = 64 * 1024;

/** the stats that have leaderboards, and the most one report may add (a match can't give more than this) */
export const STAT_CAP: Record<string, number> = {
    wins: 1, kills: 60, beds: 4, mins: 15,
    ...Object.fromEntries(GAME_IDS.map(g => ['w_' + g, 1])),
};
export const LB_KEYS = Object.keys(STAT_CAP);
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
}

export type ApiFail = { ok: false; e: string };
export type ApiResult<T> = ({ ok: true } & T) | ApiFail;

export interface Api {
    config: { req: {}; res: { google: string } };
    signup: { req: { u: string; p: string; em?: string; save?: Record<string, string> }; res: { tok: string; acct: AccountView } };
    login: { req: { u: string; p: string }; res: { tok: string; acct: AccountView } };
    me: { req: { tok: string }; res: { acct: AccountView } };
    logout: { req: { tok: string }; res: {} };
    save: { req: { tok: string; save: Record<string, string> }; res: { rev: number } };
    stat: { req: { tok: string; add: Record<string, number> }; res: { stats: Record<string, number> } };
    lb: { req: { k: string; tok?: string }; res: { k: string; list: [string, number][]; mine: { u: string; v: number; rank: number } | null } };
    password: { req: { tok: string; old: string; p: string }; res: {} };
    /** set, verify (cred = a Google sign-in token) or remove (neither field) the recovery Gmail */
    email: { req: { tok: string; em?: string; cred?: string }; res: { acct: AccountView } };
    /** forgotten password: sign in with Google. Without `p` it only says which account; with `p` it sets the new password and logs in. */
    recover: { req: { cred: string; p?: string }; res: { u?: string; tok?: string; acct?: AccountView } };
}
export type ApiName = keyof Api;
