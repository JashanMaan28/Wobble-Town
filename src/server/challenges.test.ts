import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { account, api, played } from './testkit';
import { advance, dailyState } from './challenges';
import { ensureSchema } from './accounts';
import { wobuxOf } from './community';
import { CHALLENGE_GAMES, DAY_MS, MILESTONE_BONUS, SWEEP_BONUS, challengesFor as pick, dayKey, rewardFor, type Challenge } from '../shared/challenges';
import { DEFAULT_LOCKS } from '../shared/support';
import type { GameId } from '../shared/games';

/** the server leaves out games locked to a supporter rank (the default locks, here) */
const LOCKED = new Set(Object.keys(DEFAULT_LOCKS) as GameId[]);
const challengesFor = (day: string): Challenge[] => pick(day, LOCKED);

/** a stats report that finishes challenge `c` in one go */
function finish(c: Challenge): Record<string, number> {
    switch (c.k) {
        case 'play': return { ['p_' + c.g]: c.n };
        case 'win': return { ['w_' + c.g]: c.n };
        case 'variety': return Object.fromEntries(CHALLENGE_GAMES.slice(0, c.n).map((g) => ['p_' + g, 1]));
        case 'wins': return { wins: c.n };
        case 'kills': return { kills: c.n };
        case 'mins': return { mins: c.n };
    }
}

let n = 0;
const fresh = async (): Promise<string> => { await ensureSchema(env.DB); return 'ch' + Date.now().toString(36).slice(-6) + (n++); };
const T0 = Date.UTC(2026, 11, 9, 15);

describe('daily challenges', () => {
    it('pays 50 for a challenge, once, and a sweep bonus for the last one', async () => {
        const lu = await fresh(), day = dayKey(T0), list = challengesFor(day);
        const a = await advance(env.DB, lu, finish(list[0]!), T0);
        expect(a.got?.n).toBe(50);
        expect(a.d).toMatchObject({ day, streak: 1, best: 1, today: true, earned: 50, next: 50 });
        expect(a.d.list[0]!.done).toBe(true);
        expect(await wobuxOf(env.DB, lu)).toBe(50);
        // the same again pays nothing more
        const again = await advance(env.DB, lu, finish(list[0]!), T0 + 1000);
        expect(again.got).toBeNull();
        // stats no challenge counts change nothing
        expect((await advance(env.DB, lu, { beds: 2 }, T0)).got).toBeNull();
        await advance(env.DB, lu, finish(list[1]!), T0 + 2000);
        const last = await advance(env.DB, lu, finish(list[2]!), T0 + 3000);
        expect(last.got?.n).toBe(50 + SWEEP_BONUS);
        expect(await wobuxOf(env.DB, lu)).toBe(150 + SWEEP_BONUS);
        expect((await dailyState(env.DB, lu, T0)).list.every((c) => c.done)).toBe(true);
    });

    it('grows the streak day by day, pays more for it, and starts over after a missed day', async () => {
        const lu = await fresh();
        let total = 0;
        for (let i = 0; i < 7; i++) {
            const t = T0 + i * DAY_MS, r = await advance(env.DB, lu, finish(challengesFor(dayKey(t))[0]!), t);
            expect(r.d.streak).toBe(i + 1);
            const want = rewardFor(i + 1) + (i === 6 ? MILESTONE_BONUS : 0);
            expect(r.got?.n).toBe(want);
            total += want;
        }
        expect(await wobuxOf(env.DB, lu)).toBe(total);
        // a day off: the streak shows as broken, then starts again at 1
        const t = T0 + 8 * DAY_MS;
        expect((await dailyState(env.DB, lu, t)).streak).toBe(0);
        const r = await advance(env.DB, lu, finish(challengesFor(dayKey(t))[0]!), t);
        expect(r.d).toMatchObject({ streak: 1, best: 7 });
        expect(r.got?.n).toBe(50);
    });

    it('two reports at once pay a challenge only once', async () => {
        const lu = await fresh(), c = challengesFor(dayKey(T0))[0]!;
        const rs = await Promise.all([advance(env.DB, lu, finish(c), T0), advance(env.DB, lu, finish(c), T0)]);
        expect(rs.filter((r) => r.got).length).toBe(1);
        expect(await wobuxOf(env.DB, lu)).toBe(50);
    });

    it('moves along with the stats reports players send, and only what the server accepted', async () => {
        const { u, tok } = await account();
        const g = challengesFor(dayKey(Date.now())).find((c) => c.k === 'play')! as Extract<Challenge, { k: 'play' }>;
        const k = 'p_' + g.g;
        // a match played needs the time played: a report the World never saw is not believed, and pays nothing
        const fake = await api('stat', { tok, add: { [k]: 1 } });
        expect(fake.ok && fake.stats[k]).toBeUndefined();
        expect(fake.ok && fake.got).toBeFalsy();
        await played(u, g.g, 600);
        const a = await api('stat', { tok, add: { [k]: 1 } });
        expect(a.ok && a.stats[k]).toBe(1);
        expect(a.ok && a.daily?.list[0]!.have).toBe(1);
        if (g.n === 1) expect(a.ok && a.got?.n).toBe(50);
        // a second report straight away is too soon: neither the stat nor the challenge moves
        const b = await api('stat', { tok, add: { [k]: 1 } });
        expect(b.ok && b.stats[k]).toBe(1);
        expect(b.ok && b.got).toBeFalsy();
        const d = await api('daily', { tok });
        expect(d.ok && d.d.list).toHaveLength(3);
        expect((await api('daily', { tok: 'nope' })).ok).toBe(false);
        // the leaderboards don't take the played-match stats
        const lb = await api('lb', { k });
        expect(lb.ok && lb.k).toBe('wins');
    });
});
