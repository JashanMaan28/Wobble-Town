// The player's progress: one small JSON object, saved through the minigame's ctx.save (on the account when
// logged in, in the browser for a guest). `readSave` checks everything it reads, so a broken or edited
// save becomes a valid one rather than a crash. Bump SAVE_VERSION and add a step to `migrate` to change
// the format.

import { MAX_LEVEL, MAX_STARS } from '../core/stats';
import { STARTERS, UNITS } from '../content/index';
import { TRAIT_BY_ID } from '../content/traits';
import { MASTERY } from '../content/mastery';

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'save';
export const TEAM_SIZE = 6;
/** gems a new player starts with: one 10-pull */
export const START_GEMS = 450;

/** one unit the player owns (duplicates become stars, then Echoes) */
export interface Owned {
    /** level 1..50 and XP toward the next */
    lv: number;
    xp: number;
    /** stars 1..5 */
    st: number;
    /** trait id, or null */
    tr: string | null;
    /** takedowns, for mastery */
    td: number;
    /** the perk chosen in each mastery tier: 0, 1, or -1 for none yet */
    pk: number[];
    /** mastery tier 1 gems paid */
    mg: boolean;
    aw: boolean;
}

export interface QuestState { key: number; prog: Record<string, number>; done: string[] }

export interface Save {
    v: number;
    gems: number;
    gold: number;
    crystals: number;
    echoes: number;
    /** awakening materials by id */
    mats: Record<string, number>;
    units: Record<string, Owned>;
    team: (string | null)[];
    /** pulls since the last Epic+, Legendary+ and Mythic */
    pity: { e: number; l: number; m: number };
    pulls: number;
    /** act id -> 1 Normal cleared, 2 Hard cleared */
    clears: Record<string, number>;
    /** act id -> feats earned, one bit per feat */
    feats: Record<string, number>;
    /** act id -> most Heat curses won with */
    heat: Record<string, number>;
    /** world id -> best Infinite wave */
    inf: Record<string, number>;
    /** today's Infinite goals paid, per world: one bit per goal */
    infDay: { key: number; got: Record<string, number> };
    daily: QuestState;
    weekly: QuestState;
    /** challenge rotations cleared: "rotation:slot" */
    chal: string[];
    /** matches played, for the first-time hints */
    played: number;
}

export function newOwned(): Owned {
    return { lv: 1, xp: 0, st: 1, tr: null, td: 0, pk: MASTERY.map(() => -1), mg: false, aw: false };
}

export function newSave(): Save {
    const units: Record<string, Owned> = {};
    for (const id of STARTERS) units[id] = newOwned();
    const team: (string | null)[] = Array.from({ length: TEAM_SIZE }, (_, i) => STARTERS[i] ?? null);
    return {
        v: SAVE_VERSION, gems: START_GEMS, gold: 0, crystals: 0, echoes: 0, mats: {}, units, team,
        pity: { e: 0, l: 0, m: 0 }, pulls: 0, clears: {}, feats: {}, heat: {}, inf: {},
        infDay: { key: 0, got: {} }, daily: { key: 0, prog: {}, done: [] }, weekly: { key: 0, prog: {}, done: [] },
        chal: [], played: 0,
    };
}

const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : d);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const BIG = 1e9;

function numMap(v: unknown, hi: number): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [k, x] of Object.entries(obj(v))) if (k.length <= 40) { const n = num(x, 0, hi, -1); if (n >= 0) out[k] = n; }
    return out;
}

function quests(v: unknown): QuestState {
    const o = obj(v);
    return { key: num(o.key, 0, BIG, 0), prog: numMap(o.prog, BIG), done: Array.isArray(o.done) ? o.done.filter((x): x is string => typeof x === 'string').slice(0, 20) : [] };
}

/** older formats to the current one, one step at a time */
function migrate(o: Record<string, unknown>): Record<string, unknown> {
    // version 1 is the first; future steps go here: if (o.v === 1) { ...; o.v = 2; }
    return o;
}

/** a save from text: anything missing or wrong is replaced by its default */
export function readSave(text: string | null): Save {
    const d = newSave();
    if (!text) return d;
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return d; }
    const o = migrate(obj(raw));
    const units: Record<string, Owned> = {};
    for (const [id, v] of Object.entries(obj(o.units))) {
        if (!UNITS.has(id)) continue; // a unit that no longer exists
        const u = obj(v);
        const pk = Array.isArray(u.pk) ? u.pk : [];
        const tr = typeof u.tr === 'string' && TRAIT_BY_ID[u.tr] ? u.tr : null;
        units[id] = {
            lv: num(u.lv, 1, MAX_LEVEL, 1), xp: num(u.xp, 0, BIG, 0), st: num(u.st, 1, MAX_STARS, 1), tr, td: num(u.td, 0, BIG, 0),
            pk: MASTERY.map((_t, i) => num(pk[i], -1, 1, -1)), mg: u.mg === true, aw: u.aw === true && UNITS.get(id)!.awaken !== undefined,
        };
    }
    for (const id of STARTERS) units[id] ??= newOwned();
    const teamIn = Array.isArray(o.team) ? o.team : [];
    const team: (string | null)[] = [];
    for (let i = 0; i < TEAM_SIZE; i++) {
        const id = teamIn[i];
        team.push(typeof id === 'string' && units[id] && !team.includes(id) ? id : null);
    }
    const pity = obj(o.pity), infDay = obj(o.infDay);
    return {
        v: SAVE_VERSION,
        gems: num(o.gems, 0, BIG, d.gems), gold: num(o.gold, 0, BIG, 0), crystals: num(o.crystals, 0, BIG, 0), echoes: num(o.echoes, 0, BIG, 0),
        mats: numMap(o.mats, BIG), units, team,
        pity: { e: num(pity.e, 0, 1000, 0), l: num(pity.l, 0, 1000, 0), m: num(pity.m, 0, 1000, 0) },
        pulls: num(o.pulls, 0, BIG, 0),
        clears: numMap(o.clears, 3), feats: numMap(o.feats, 255), heat: numMap(o.heat, 9), inf: numMap(o.inf, 100000),
        infDay: { key: num(infDay.key, 0, BIG, 0), got: numMap(infDay.got, 255) },
        daily: quests(o.daily), weekly: quests(o.weekly),
        chal: Array.isArray(o.chal) ? o.chal.filter((x): x is string => typeof x === 'string' && x.length < 40).slice(-12) : [],
        played: num(o.played, 0, BIG, 0),
    };
}

export const writeSave = (s: Save): string => JSON.stringify(s);
