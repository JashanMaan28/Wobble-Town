// The Wobble Pass on D1 (the rules and rewards are in shared/pass.ts): each account's XP per season, and every reward
// it has claimed. XP comes in from the stat reports, daily challenges, the daily login and jobs (addXp). Supporters
// earn a little more, and the supporter track is theirs while they have a rank; claiming it later still pays every
// level they reached.
//
// A claim is one batch per reward: the claim row goes in with this claim's own id (INSERT OR IGNORE: a level claimed
// once stays claimed), and the reward is paid only where that row carries the id, so two claims at once pay once.

import { PASS_LEVELS, PASS_MAX_XP, SUPPORTER_XP_BOOST, claimable, levelOfXp, rewardAt, seasonEnds, seasonOf, type PassGot, type PassTrack, type PassView } from '../shared/pass';
import { levelOf } from '../shared/support';
import { MAX_CREDITS } from '../shared/casino/bank';
import { supRowOf, supTagOf } from './support';
import { ownedOf } from './shop';

export const PASS_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS pass (lu TEXT NOT NULL, season INTEGER NOT NULL, xp INTEGER NOT NULL, PRIMARY KEY (lu, season)) WITHOUT ROWID`,
    `CREATE TABLE IF NOT EXISTS pass_claim (
        lu TEXT NOT NULL, season INTEGER NOT NULL, lv INTEGER NOT NULL, track TEXT NOT NULL, at INTEGER NOT NULL,
        PRIMARY KEY (lu, season, lv, track)
    ) WITHOUT ROWID`,
];

/** a random claim id: a positive whole number below 2^53 */
function claimId(): number {
    const [a, b] = crypto.getRandomValues(new Uint32Array(2));
    return (a! & 0xfffff) * 2 ** 32 + b! + 1;
}

async function isSupporter(db: D1Database, lu: string, now: number): Promise<boolean> {
    return levelOf(supTagOf(await supRowOf(db, lu), now)) >= 1;
}

/** give XP for this season (supporters get the boost); returns the XP afterwards */
export async function addXp(db: D1Database, lu: string, n: number, now = Date.now()): Promise<number> {
    const base = Math.max(0, Math.floor(n));
    if (!base) return 0;
    const got = (await isSupporter(db, lu, now)) ? Math.round(base * (1 + SUPPORTER_XP_BOOST)) : base;
    const r = await db.prepare(`INSERT INTO pass (lu, season, xp) VALUES (?1, ?2, MIN(?4, ?3))
        ON CONFLICT (lu, season) DO UPDATE SET xp = MIN(?4, xp + ?3) RETURNING xp`).bind(lu, seasonOf(now), got, PASS_MAX_XP).first<{ xp: number }>();
    return r?.xp ?? 0;
}

/** XP from a stat report's accepted stats: a match played and a win, per game */
export function xpForStats(accepted: Record<string, number>, perMatch: number, perWin: number): number {
    let n = 0;
    for (const [k, v] of Object.entries(accepted)) {
        if (k.startsWith('p_')) n += v * perMatch;
        else if (k.startsWith('w_')) n += v * perWin;
    }
    return n;
}

export async function passView(db: D1Database, lu: string, now = Date.now()): Promise<PassView> {
    const season = seasonOf(now);
    const [x, c] = await db.batch([
        db.prepare('SELECT xp FROM pass WHERE lu = ? AND season = ?').bind(lu, season),
        db.prepare('SELECT lv, track FROM pass_claim WHERE lu = ? AND season = ?').bind(lu, season),
    ]);
    const xp = (x!.results[0] as { xp: number } | undefined)?.xp ?? 0;
    const rows = c!.results as { lv: number; track: PassTrack }[];
    return {
        season, ends: seasonEnds(season), xp, prem: await isSupporter(db, lu, now),
        free: rows.filter((r) => r.track === 'free').map((r) => r.lv).sort((a, b) => a - b),
        premClaimed: rows.filter((r) => r.track === 'prem').map((r) => r.lv).sort((a, b) => a - b),
    };
}

/**
 * Claim rewards: one level on one track, or (no `lv`) everything I can claim now. Returns what was paid and the pass
 * afterwards; anything already claimed (here or by another request at the same time) is skipped.
 */
export async function claimPass(db: D1Database, lu: string, want: { lv?: unknown; track?: unknown }, now = Date.now()): Promise<{ e: string } | { v: PassView; got: PassGot[] }> {
    const v = await passView(db, lu, now);
    let list = claimable(v);
    if (want.lv !== undefined) {
        const lv = Number(want.lv), track = want.track === 'prem' ? 'prem' : 'free';
        if (!Number.isInteger(lv) || lv < 1 || lv > PASS_LEVELS) return { e: 'Pick a level' };
        if (track === 'prem' && !v.prem) return { e: 'The supporter track is for supporters. See Supporters in the menu' };
        if (lv > levelOfXp(v.xp).lv) return { e: `Reach level ${lv} first` };
        list = list.filter((c) => c.lv === lv && c.track === track);
        if (!list.length) return { e: 'You claimed that one already' };
    }
    if (!list.length) return { v, got: [] };
    const owned = new Set(await ownedOf(db, lu));
    const got: (PassGot & { id: number })[] = [];
    const q: D1PreparedStatement[] = [db.prepare('INSERT OR IGNORE INTO wallet (lu, wobux) VALUES (?, 0)').bind(lu)];
    for (const { track, lv } of list) {
        const r = rewardAt(track, lv), id = claimId();
        const mine = `EXISTS (SELECT 1 FROM pass_claim WHERE lu = ?1 AND season = ${v.season} AND lv = ${lv} AND track = '${track}' AND at = ${id})`;
        q.push(db.prepare('INSERT OR IGNORE INTO pass_claim (lu, season, lv, track, at) VALUES (?1, ?2, ?3, ?4, ?5)').bind(lu, v.season, lv, track, id));
        const dup = r.k === 'item' && owned.has(r.id);
        if (r.k === 'wobux' || dup) {
            q.push(db.prepare(`UPDATE wallet SET wobux = MIN(1000000000, wobux + ?2) WHERE lu = ?1 AND ${mine}`).bind(lu, r.n));
        } else if (r.k === 'chips') {
            q.push(db.prepare(`INSERT INTO casino (lu, credits) SELECT ?1, MIN(?3, ?2) WHERE ${mine}
                ON CONFLICT (lu) DO UPDATE SET credits = MIN(?3, credits + ?2)`).bind(lu, r.n * 100, MAX_CREDITS));
        } else {
            q.push(db.prepare(`INSERT OR IGNORE INTO owned (lu, item, at) SELECT ?1, ?2, ?3 WHERE ${mine}`).bind(lu, r.id, now));
            owned.add(r.id);
        }
        got.push({ track, lv, r, ...(dup ? { dup: true } : {}), id });
    }
    await db.batch(q);
    // what actually went in with our ids (a claim at the same moment may have taken some)
    const { results } = await db.prepare('SELECT lv, track, at FROM pass_claim WHERE lu = ? AND season = ?').bind(lu, v.season).all<{ lv: number; track: string; at: number }>();
    const ours = new Set(results.map((r) => `${r.lv}:${r.track}:${r.at}`));
    return { v: await passView(db, lu, now), got: got.filter((g) => ours.has(`${g.lv}:${g.track}:${g.id}`)).map(({ id: _id, ...g }) => g) };
}
