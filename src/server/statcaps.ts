// Stat budgets on D1 (the rules are in shared/playcap.ts). One row per account per stat: `cap` is the budget earned
// by playing (the World adds to it, see creditPlay), `used` what reports have taken, `t` when a report last took
// some (the gap between reports). A report is accepted by one guarded UPDATE per stat, so two reports at once can't
// both spend the same budget.

import { bankOf, burstOf, capGain } from '../shared/playcap';
import type { GameId } from '../shared/games';

export const STATCAP_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS stat_caps (lu TEXT NOT NULL, k TEXT NOT NULL, cap REAL NOT NULL, used REAL NOT NULL DEFAULT 0, t INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (lu, k)) WITHOUT ROWID`,
];

/** the World: `lu` played game `g` for `secs` seconds; their stat budgets grow (never past the bank) */
export async function creditPlay(db: D1Database, lu: string, g: GameId, secs: number): Promise<void> {
    const gain = capGain(g, secs);
    const q = Object.entries(gain).filter(([, v]) => v > 0).map(([k, v]) => db.prepare(
        `INSERT INTO stat_caps (lu, k, cap, used, t) VALUES (?1, ?2, ?3 + ?4, 0, 0)
         ON CONFLICT (lu, k) DO UPDATE SET cap = MIN(stat_caps.cap + ?3, stat_caps.used + ?5)`,
    ).bind(lu, k, v, burstOf(k), bankOf(k)));
    if (q.length) await db.batch(q);
}

/**
 * Take budget for a report: each stat in `want` (already capped per report) goes through only when the gap since the
 * stat's last report has passed and enough budget is left; then only whole units are taken. Returns what was accepted.
 */
export async function takeBudget(db: D1Database, lu: string, want: [string, number, number][], now = Date.now()): Promise<Record<string, number>> {
    // [stat, amount, gap ms]
    const q = want.map(([k, v, gap]) => db.prepare(
        `UPDATE stat_caps SET used = used + ?3, t = ?4 WHERE lu = ?1 AND k = ?2 AND cap - used >= ?3 AND ?4 - t >= ?5 RETURNING k`,
    ).bind(lu, k, v, now, gap));
    if (!q.length) return {};
    const rs = await db.batch(q);
    const out: Record<string, number> = {};
    want.forEach(([k, v], i) => { if (rs[i]!.results.length) out[k] = v; });
    return out;
}

/** what's left of each stat's budget (whole units), for the stats in `keys` */
export async function budgetOf(db: D1Database, lu: string, keys: string[]): Promise<Record<string, number>> {
    if (!keys.length) return {};
    const { results } = await db.prepare(`SELECT k, cap - used AS left FROM stat_caps WHERE lu = ? AND k IN (${keys.map(() => '?').join(',')})`)
        .bind(lu, ...keys).all<{ k: string; left: number }>();
    const out: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
    for (const r of results) out[r.k] = Math.max(0, Math.floor(r.left + 1e-9));
    return out;
}
