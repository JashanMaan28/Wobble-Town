// Wobble Tower's rounds: a countdown at the bottom, the climb against the clock, the finish order, a few seconds of
// results, then a new tower. The sim owns the round (its seed, when it starts, who finished when) and tells everyone
// the whole round whenever it changes; everyone else keeps a copy, so whoever becomes the sim next carries on.
// Pure: times are milliseconds on the shared clock (the server's online, the page's alone).

import type { Json } from '../../../shared/protocol';
import { mixSeed } from './tower';

/** seconds of countdown before a climb, and of results after one */
export const COUNTDOWN = 5;
export const POST = 10;

export interface Round {
    /** 1, 2, 3... */
    n: number;
    /** the tower's seed */
    seed: number;
    /** when the climb starts (the countdown runs before it) */
    at: number;
    /** how long the climb lasts (seconds) */
    dur: number;
    /** who finished, first first: [id, seconds into the climb] */
    fin: [string, number][];
    /** when the climb ended (0 = still going) */
    end: number;
}

export type Phase = 'wait' | 'climb' | 'post';

/** the next round (the first when prev is null): its tower comes from the match seed and its number */
export function nextRound(prev: Round | null, matchSeed: number, now: number, dur: number): Round {
    const n = (prev?.n ?? 0) + 1;
    return { n, seed: mixSeed(matchSeed, n), at: now + COUNTDOWN * 1000, dur, fin: [], end: 0 };
}

export function phaseOf(r: Round, now: number): Phase {
    if (r.end) return 'post';
    return now < r.at ? 'wait' : 'climb';
}

/** seconds of climbing left */
export const timeLeft = (r: Round, now: number): number => Math.max(0, r.dur - Math.max(0, now - r.at) / 1000);

/** someone reached the top `t` seconds into the climb. False if they already had (or the climb is over). */
export function addFinish(r: Round, id: string, t: number): boolean {
    if (r.end || r.fin.some(([w]) => w === id) || !(t >= 0) || !Number.isFinite(t)) return false;
    r.fin.push([id, Math.round(t * 100) / 100]);
    r.fin.sort((a, b) => a[1] - b[1]);
    return true;
}

/** the least time a climb of one section can take (s): there's ~30 studs of room to cross even with a bounce pad */
export const MIN_SECTION_S = 1.5;
/** how far below the roof (studs) a climber's last known position may be when their finish claim is counted */
export const TOP_SLACK = 6;
/** clock slack (s) between a climber's clock and mine */
export const CLOCK_SLACK = 1.5;

/** the fastest a tower of `sections` sections can plausibly be climbed (s) */
export const minClimb = (sections: number): number => Math.max(0, sections) * MIN_SECTION_S;

/**
 * The sim checks someone's "I reached the top `t` seconds in" before counting it: a player in this match (not a
 * watcher), for this round, no faster than the tower allows and no later than the climb has lasted so far, and
 * their last known position is up on the roof (y = null: none heard yet).
 */
export function finishClaimOk(r: Round, a: {
    player: boolean; n: number; t: number; now: number; sections: number; top: number; y: number | null;
}): boolean {
    if (!a.player || a.n !== r.n || !Number.isFinite(a.t)) return false;
    if (a.t < minClimb(a.sections)) return false;
    if (a.t > Math.max(0, (a.now - r.at) / 1000) + CLOCK_SLACK) return false;
    return a.y !== null && a.y >= a.top - TOP_SLACK;
}

/** 1 for the winner, 2 for the next... 0 = hasn't finished */
export const placeOf = (r: Round, id: string): number => r.fin.findIndex(([w]) => w === id) + 1;

/** the climb is over: the clock ran out, or everyone still climbing has finished */
export function climbOver(r: Round, now: number, climbers: readonly string[]): boolean {
    if (r.end || now < r.at) return false;
    if (timeLeft(r, now) <= 0) return true;
    return climbers.length > 0 && climbers.every((id) => placeOf(r, id) > 0);
}

/** time for the next tower (the results have been up long enough) */
export const postOver = (r: Round, now: number): boolean => !!r.end && now >= r.end + POST * 1000;

/** a round as JSON for the mesh */
export const roundJson = (r: Round): Json => ({ n: r.n, seed: r.seed, at: r.at, dur: r.dur, fin: r.fin.map(([id, t]) => [id, t]), end: r.end });

/** a round from the mesh, or null if it doesn't look like one */
export function readRound(v: unknown): Round | null {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const o = v as Record<string, unknown>;
    const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
    if (!num(o.n) || !num(o.seed) || !num(o.at) || !num(o.dur) || !num(o.end) || !Array.isArray(o.fin)) return null;
    if (o.n < 1 || o.dur <= 0 || o.dur > 3600) return null;
    const fin: [string, number][] = [];
    for (const f of o.fin.slice(0, 64)) {
        if (!Array.isArray(f) || typeof f[0] !== 'string' || !num(f[1])) return null;
        fin.push([f[0], f[1]]);
    }
    fin.sort((a, b) => a[1] - b[1]);
    return { n: Math.floor(o.n), seed: o.seed >>> 0, at: o.at, dur: o.dur, fin, end: o.end };
}

/** a climb time as m:ss.t */
export function fmtTime(s: number): string {
    const m = Math.floor(s / 60), r = s - m * 60;
    return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
}

/** a clock as m:ss */
export function fmtClock(s: number): string {
    const c = Math.ceil(s), m = Math.floor(c / 60), r = c - m * 60;
    return `${m}:${r < 10 ? '0' : ''}${r}`;
}
