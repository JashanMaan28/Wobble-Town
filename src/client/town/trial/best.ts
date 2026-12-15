// Your best Festival Dash, kept in this browser only (no server, no Wobux: it's for fun and for beating yourself).
// One key per course and layout version, so moving a gate later starts everyone's bests afresh instead of comparing
// against a different loop. Storage can be missing or throw (private windows, blocked site data): then there is
// simply no best yet.

import type { Course } from './course';
import type { BestRecord } from './run';

export interface KeyValue { getItem(k: string): string | null; setItem(k: string, v: string): void }

/** bump when the gates move */
export const COURSE_VERSION = 1;

export const bestKey = (c: Course): string => `wt.trial.${c.id}.v${COURSE_VERSION}`;

function store(): KeyValue | null {
    try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** the saved best, or null (none yet, or what's saved doesn't make sense for this course) */
export function loadBest(c: Course, kv: KeyValue | null = store()): BestRecord | null {
    if (!kv) return null;
    let raw: string | null;
    try { raw = kv.getItem(bestKey(c)); } catch { return null; }
    if (!raw) return null;
    try {
        const o = JSON.parse(raw) as Partial<BestRecord>;
        const time = o.time, splits = o.splits;
        if (typeof time !== 'number' || !Number.isFinite(time) || time <= 0 || time > c.limit) return null;
        if (!Array.isArray(splits) || splits.length !== c.gates.length) return null;
        let last = 0;
        for (const s of splits) { if (typeof s !== 'number' || !Number.isFinite(s) || s < last) return null; last = s; }
        if (Math.abs(last - time) > 1e-6) return null;
        return { time, splits: splits.slice(), at: typeof o.at === 'number' ? o.at : 0 };
    } catch { return null; }
}

/** save a best (false if it couldn't be kept) */
export function saveBest(c: Course, rec: BestRecord, kv: KeyValue | null = store()): boolean {
    if (!kv) return false;
    try { kv.setItem(bestKey(c), JSON.stringify({ time: rec.time, splits: rec.splits, at: rec.at })); return true; } catch { return false; }
}
