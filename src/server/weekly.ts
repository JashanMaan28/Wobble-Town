// Weekly featured boards on D1 (the rules are in shared/weekly.ts).
//
// lb_weeks: a week's three games, written the first time anyone asks (games locked to a supporter rank left out),
// so they never change halfway through; `settled` is '' until the week's prizes are paid, then the id of the batch
// that paid them. lb_week_score: each account's score on each featured board, fed by the `stat` request with what it
// accepted (accounts.ts). lb_prize: what each account won, and whether they've heard yet.
//
// Paying a week is one batch: the week is marked with a random id only if it's still unpaid, and every statement
// after checks that the id is its own, so two requests racing pay once. Prizes go straight into the wallet, online
// or not. Places go to usernames that are shown (NAME_SHOWN): one still waiting for review wins the same as anyone
// else past fifth.

import { GAME_IDS, type GameId } from '../shared/games';
import {
    WEEK_ALSO, WEEK_PRIZES, WEEK_TOP, featuredFor, lbSeasonEnd, lbSeasonOf, weeklyStat,
    type WeekBoard, type WeekPrize, type WeekView, type WeekWinners,
} from '../shared/weekly';
import { NAME_SHOWN } from './names';
import { randHex } from './util';

export const WEEKLY_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS lb_weeks (wk INTEGER PRIMARY KEY, games TEXT NOT NULL, settled TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE IF NOT EXISTS lb_week_score (wk INTEGER NOT NULL, g TEXT NOT NULL, lu TEXT NOT NULL, v INTEGER NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (wk, g, lu)) WITHOUT ROWID`,
    `CREATE INDEX IF NOT EXISTS lb_week_score_top ON lb_week_score (wk, g, v DESC, t)`,
    `CREATE TABLE IF NOT EXISTS lb_prize (wk INTEGER NOT NULL, g TEXT NOT NULL, lu TEXT NOT NULL, place INTEGER NOT NULL, n INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (wk, g, lu)) WITHOUT ROWID`,
    `CREATE INDEX IF NOT EXISTS lb_prize_lu ON lb_prize (lu, seen)`,
];

/** weeks whose games are written down (they never change), per isolate */
const known = new Map<number, GameId[]>();

const parseGames = (s: string): GameId[] => {
    try { const v = JSON.parse(s) as unknown; return Array.isArray(v) ? v.filter((g): g is GameId => (GAME_IDS as readonly unknown[]).includes(g)) : []; }
    catch { return []; }
};

/** week `wk`'s featured games: written down the first time anyone asks */
export async function weekGames(db: D1Database, wk: number): Promise<GameId[]> {
    const hit = known.get(wk);
    if (hit) return hit;
    let row = await db.prepare('SELECT games FROM lb_weeks WHERE wk = ?').bind(wk).first<{ games: string }>();
    if (!row) {
        const { results } = await db.prepare('SELECT g FROM support_lock WHERE lv > 0').all<{ g: GameId }>();
        const games = featuredFor(wk, new Set(results.map((r) => r.g)));
        await db.prepare('INSERT OR IGNORE INTO lb_weeks (wk, games) VALUES (?, ?)').bind(wk, JSON.stringify(games)).run();
        row = await db.prepare('SELECT games FROM lb_weeks WHERE wk = ?').bind(wk).first<{ games: string }>();
    }
    const games = parseGames(row?.games ?? '[]');
    if (known.size > 8) known.clear();
    known.set(wk, games);
    return games;
}

/** adds what a stats report had accepted to this week's featured boards */
export async function recordWeekly(db: D1Database, lu: string, accepted: Record<string, number>, now = Date.now()): Promise<void> {
    const wk = lbSeasonOf(now);
    const q: D1PreparedStatement[] = [];
    for (const g of await weekGames(db, wk)) {
        const st = weeklyStat(g); if (!st) continue;
        const v = Math.floor(Number(accepted[st.k] ?? 0)); if (!(v > 0)) continue;
        q.push(db.prepare(`INSERT INTO lb_week_score (wk, g, lu, v, t) VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT (wk, g, lu) DO UPDATE SET v = lb_week_score.v + excluded.v, t = excluded.t`).bind(wk, g, lu, v, now));
    }
    if (q.length) await db.batch(q);
}

/** what each place wins, as SQL */
const PRIZE_SQL = `CASE r.place ${WEEK_PRIZES.map((n, i) => `WHEN ${i + 1} THEN ${n}`).join(' ')} ELSE ${WEEK_ALSO} END`;

/** pays every week that's over and not paid yet (at most a few at a time). Safe to call from anywhere, any time. */
export async function settleWeeks(db: D1Database, now = Date.now()): Promise<void> {
    const { results } = await db.prepare(`SELECT wk FROM lb_weeks WHERE wk < ? AND settled = '' ORDER BY wk LIMIT 4`).bind(lbSeasonOf(now)).all<{ wk: number }>();
    for (const { wk } of results) {
        const tag = randHex(8);
        const mine = `(SELECT settled FROM lb_weeks WHERE wk = ?1) = ?2`;
        await db.batch([
            db.prepare(`UPDATE lb_weeks SET settled = ?2 WHERE wk = ?1 AND settled = ''`).bind(wk, tag),
            // places among the usernames that are shown (0 for the rest: they win what everyone past fifth does)
            db.prepare(`INSERT OR IGNORE INTO lb_prize (wk, g, lu, place, n)
                SELECT r.wk, r.g, r.lu, r.place, ${PRIZE_SQL} FROM (
                    SELECT s.wk, s.g, s.lu,
                        CASE WHEN ${NAME_SHOWN} THEN ROW_NUMBER() OVER (PARTITION BY s.g, ${NAME_SHOWN} ORDER BY s.v DESC, s.t ASC) ELSE 0 END AS place
                    FROM lb_week_score s JOIN accounts a ON a.lu = s.lu LEFT JOIN name_review n ON n.lu = s.lu
                    WHERE s.wk = ?1 AND s.v > 0
                ) r WHERE ${mine}`).bind(wk, tag),
            db.prepare('INSERT OR IGNORE INTO wallet (lu, wobux) SELECT DISTINCT lu, 0 FROM lb_prize WHERE wk = ?1').bind(wk),
            db.prepare(`UPDATE wallet SET wobux = MIN(1000000000, wobux + (SELECT SUM(p.n) FROM lb_prize p WHERE p.wk = ?1 AND p.lu = wallet.lu))
                WHERE lu IN (SELECT lu FROM lb_prize WHERE wk = ?1) AND ${mine}`).bind(wk, tag),
        ]);
    }
    if (results.length && Math.random() < 0.1) await db.prepare('DELETE FROM lb_week_score WHERE wk < ?').bind(lbSeasonOf(now) - 4).run();
}

/** this week's boards, my place on each, and last week's winners */
export async function weekView(db: D1Database, lu: string | null, now = Date.now()): Promise<WeekView> {
    await settleWeeks(db, now);
    const wk = lbSeasonOf(now), games = await weekGames(db, wk);
    const q: D1PreparedStatement[] = [];
    for (const g of games) {
        q.push(db.prepare(`SELECT a.u AS u, s.v AS v FROM lb_week_score s JOIN accounts a ON a.lu = s.lu LEFT JOIN name_review n ON n.lu = s.lu
            WHERE s.wk = ? AND s.g = ? AND s.v > 0 AND ${NAME_SHOWN} ORDER BY s.v DESC, s.t ASC LIMIT ?`).bind(wk, g, WEEK_TOP));
        q.push(db.prepare(`SELECT COUNT(*) AS n FROM lb_week_score WHERE wk = ? AND g = ? AND v > 0`).bind(wk, g));
        if (lu) q.push(db.prepare(`SELECT s.v AS v, (SELECT COUNT(*) FROM lb_week_score o LEFT JOIN name_review n ON n.lu = o.lu
                WHERE o.wk = s.wk AND o.g = s.g AND (o.v > s.v OR (o.v = s.v AND o.t < s.t)) AND ${NAME_SHOWN}) AS ahead
            FROM lb_week_score s WHERE s.wk = ? AND s.g = ? AND s.lu = ?`).bind(wk, g, lu));
    }
    const lastWk = wk - 1;
    q.push(db.prepare('SELECT games FROM lb_weeks WHERE wk = ?').bind(lastWk));
    q.push(db.prepare(`SELECT p.g AS g, a.u AS u, p.place AS place, p.n AS n, COALESCE(s.v, 0) AS v FROM lb_prize p
        JOIN accounts a ON a.lu = p.lu LEFT JOIN lb_week_score s ON s.wk = p.wk AND s.g = p.g AND s.lu = p.lu
        WHERE p.wk = ? AND p.place BETWEEN 1 AND ? ORDER BY p.g, p.place`).bind(lastWk, WEEK_PRIZES.length));
    const rs = q.length ? await db.batch(q) : [];
    let i = 0;
    const boards: WeekBoard[] = games.map((g) => {
        const st = weeklyStat(g) ?? { k: 'w_' + g, unit: 'Wins' };
        const top = (rs[i++]!.results as { u: string; v: number }[]).map((r): [string, number] => [r.u, r.v]);
        const n = (rs[i++]!.results[0] as { n: number } | undefined)?.n ?? 0;
        let mine: WeekBoard['mine'] = null;
        if (lu) {
            const r = rs[i++]!.results[0] as { v: number; ahead: number } | undefined;
            mine = r && r.v > 0 ? { v: r.v, rank: r.ahead + 1 } : { v: 0, rank: 0 };
        }
        return { g, k: st.k, unit: st.unit, list: top, mine, n };
    });
    const lastRow = rs[i++]?.results[0] as { games: string } | undefined;
    const won = (rs[i++]?.results ?? []) as { g: GameId; u: string; place: number; n: number; v: number }[];
    let last: WeekView['last'] = null;
    if (lastRow) {
        const lb: WeekWinners[] = parseGames(lastRow.games).map((g) => ({
            g, unit: weeklyStat(g)?.unit ?? 'Wins',
            top: won.filter((w) => w.g === g).map((w) => ({ u: w.u, v: w.v, place: w.place, n: w.n })),
        }));
        last = { wk: lastWk, boards: lb };
    }
    return { wk, ends: lbSeasonEnd(wk), boards, last };
}

/** prizes I won and haven't heard about: read once (the next read won't have them) */
export async function newPrizes(db: D1Database, lu: string, now = Date.now()): Promise<WeekPrize[]> {
    await settleWeeks(db, now);
    const { results } = await db.prepare('SELECT wk, g, place, n FROM lb_prize WHERE lu = ? AND seen = 0 ORDER BY wk, place').bind(lu).all<WeekPrize>();
    // only the weeks just read: a week paid in between gets told next time
    if (results.length) await db.prepare('UPDATE lb_prize SET seen = 1 WHERE lu = ? AND seen = 0 AND wk <= ?').bind(lu, Math.max(...results.map((r) => r.wk))).run();
    return results;
}
