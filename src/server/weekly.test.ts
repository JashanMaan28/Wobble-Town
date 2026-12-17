import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { account, api, played } from './testkit';
import { ensureSchema } from './accounts';
import { wobuxOf } from './community';
import { newPrizes, recordWeekly, settleWeeks, weekGames, weekView } from './weekly';
import { DAY_MS } from '../shared/reward';
import { WEEK_ALSO, WEEK_PRIZES, lbSeasonOf, lbSeasonStart, weeklyStat } from '../shared/weekly';

/** a week long ago, its own for each test (so tests don't settle each other's) */
let wkN = 0;
const oldWeek = (): number => lbSeasonOf(Date.UTC(2019, 0, 7)) + 3 * wkN++;

describe('weekly featured boards', () => {
    it('writes a week\'s three games down once, and leaves out games locked to a rank', async () => {
        await ensureSchema(env.DB);
        const wk = oldWeek();
        const a = await weekGames(env.DB, wk);
        expect(a).toHaveLength(3);
        expect(await weekGames(env.DB, wk)).toEqual(a);
        for (const g of a) { expect(weeklyStat(g)).toBeTruthy(); expect(g).not.toBe('defense'); }
    });

    it('pays the top five 500 to 50, everyone else 5, once, online or not; a name waiting for review isn\'t placed', async () => {
        await ensureSchema(env.DB);
        const wk = oldWeek(), t = lbSeasonStart(wk) + DAY_MS;
        const [g] = await weekGames(env.DB, wk), k = weeklyStat(g!)!.k;
        const people = await Promise.all(Array.from({ length: 7 }, () => account()));
        const waiting = await account(undefined, true);
        // scores 7 down to 1 (people[0] first); the waiting name has the most
        for (const [i, p] of people.entries()) await recordWeekly(env.DB, p.u.toLowerCase(), { [k]: 7 - i }, t);
        await recordWeekly(env.DB, waiting.u.toLowerCase(), { [k]: 50 }, t);
        // a stat that isn't this board's doesn't count
        await recordWeekly(env.DB, people[6]!.u.toLowerCase(), { mins: 30 }, t);

        const before = await Promise.all([...people, waiting].map((p) => wobuxOf(env.DB, p.u.toLowerCase())));
        const after = lbSeasonStart(wk + 1) + 1000;
        await Promise.all([settleWeeks(env.DB, after), settleWeeks(env.DB, after)]);
        await settleWeeks(env.DB, after);
        const got = (await Promise.all([...people, waiting].map((p) => wobuxOf(env.DB, p.u.toLowerCase())))).map((w, i) => w - before[i]!);
        expect(got).toEqual([...WEEK_PRIZES, WEEK_ALSO, WEEK_ALSO, WEEK_ALSO]);

        // each hears about it once
        const told = await newPrizes(env.DB, people[0]!.u.toLowerCase(), after);
        expect(told).toEqual([{ wk, g, place: 1, n: 500 }]);
        expect(await newPrizes(env.DB, people[0]!.u.toLowerCase(), after)).toEqual([]);
    });

    it('shows this week\'s boards, my place, and last week\'s winners', async () => {
        await ensureSchema(env.DB);
        const wk = oldWeek(), t = lbSeasonStart(wk) + DAY_MS;
        const [g] = await weekGames(env.DB, wk), k = weeklyStat(g!)!.k;
        const a = await account(), b = await account();
        await recordWeekly(env.DB, a.u.toLowerCase(), { [k]: 3 }, t);
        await recordWeekly(env.DB, b.u.toLowerCase(), { [k]: 1 }, t);
        const v = await weekView(env.DB, b.u.toLowerCase(), t);
        expect(v.wk).toBe(wk);
        expect(v.ends).toBe(lbSeasonStart(wk + 1));
        const board = v.boards.find((x) => x.g === g)!;
        expect(board.list).toEqual([[a.u, 3], [b.u, 1]]);
        expect(board.mine).toEqual({ v: 1, rank: 2 });
        expect(board.n).toBe(2);
        // next week: last week's winners, and fresh boards
        const next = await weekView(env.DB, b.u.toLowerCase(), lbSeasonStart(wk + 1) + DAY_MS);
        expect(next.last?.wk).toBe(wk);
        expect(next.last!.boards.find((x) => x.g === g)!.top.slice(0, 2)).toEqual([{ u: a.u, v: 3, place: 1, n: 500 }, { u: b.u, v: 1, place: 2, n: 300 }]);
        for (const x of next.boards) expect(x.list).toEqual([]);
    });

    it('takes what the stat request accepted, over HTTP', async () => {
        const { u, tok } = await account();
        const w = await api('lbweek', { tok });
        if (!w.ok) throw new Error(w.e);
        expect(w.v.boards).toHaveLength(3);
        const g = w.v.boards[0]!.g, k = w.v.boards[0]!.k;
        await played(u, g, 900);
        const s = await api('stat', { tok, add: { [k]: 1, ...(k.startsWith('w_') ? { wins: 1 } : {}) } });
        expect(s.ok).toBe(true);
        const after = await api('lbweek', { tok });
        expect(after.ok && after.v.boards[0]!.mine).toMatchObject({ v: 1 });
        expect(after.ok && after.v.boards[0]!.list.some(([name]) => name === u)).toBe(true);
        // guests see the boards, without a place
        const guest = await api('lbweek', {});
        expect(guest.ok && guest.v.boards[0]!.mine).toBeNull();
        const none = await api('lbprizes', { tok });
        expect(none.ok && none.got).toEqual([]);
        expect((await api('lbprizes', { tok: 'nope' })).ok).toBe(false);
    });

    it('the week running when the boards went to 3-day seasons pays out at the first read after', async () => {
        await ensureSchema(env.DB);
        const db = env.DB, wk = 2972;   // the week of Monday 2026-12-14, numbered the weekly way
        const [g] = await weekGames(db, wk);
        const top = await account();
        await db.prepare('INSERT INTO lb_week_score (wk, g, lu, v, t) VALUES (?, ?, ?, 9, 0)').bind(wk, g!, top.u.toLowerCase()).run();
        const before = await wobuxOf(db, top.u.toLowerCase());
        const v = await weekView(db, null, Date.UTC(2026, 11, 17, 12));
        expect(v.wk).toBe(lbSeasonOf(Date.UTC(2026, 11, 17)));
        expect(await wobuxOf(db, top.u.toLowerCase())).toBe(before + WEEK_PRIZES[0]);
    });
});
