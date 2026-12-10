import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { api } from './testkit';
import { claimReward, rewardState } from './rewards';
import { DAY_MS, nextStreak } from '../shared/reward';

let n = 0;
async function player(): Promise<{ tok: string; lu: string }> {
    const u = 'dr' + Date.now().toString(36).slice(-6) + (n++);
    const s = await api('signup', { u, p: 'secret123' });
    if (!s.ok) throw new Error(s.e);
    return { tok: s.tok, lu: u.toLowerCase() };
}
const wobux = async (lu: string): Promise<number> => (await env.DB.prepare('SELECT wobux FROM wallet WHERE lu = ?').bind(lu).first<{ wobux: number }>())?.wobux ?? 0;

describe('the streak', () => {
    it('goes up a day at a time, round after day 7, and starts again after a missed day', () => {
        expect(nextStreak(null, 0, 100)).toBe(1);
        expect(nextStreak(99, 1, 100)).toBe(2);
        expect(nextStreak(99, 7, 100)).toBe(1);
        expect(nextStreak(97, 4, 100)).toBe(1);
        expect(nextStreak(100, 3, 100)).toBe(3);
    });
});

describe('daily rewards', () => {
    it('guests get nothing', async () => {
        expect((await api('reward', { tok: 'nope', claim: true })).ok).toBe(false);
    });

    it('pays 10 a day, 50 on the 7th day in a row, once a day', async () => {
        const p = await player(), t0 = Date.UTC(2026, 0, 5, 12);
        expect((await rewardState(env.DB, p.lu, t0)).day).toBe(1);
        let total = 0;
        for (let d = 0; d < 7; d++) {
            const r = await claimReward(env.DB, p.lu, t0 + d * DAY_MS);
            expect(r.v).toMatchObject({ day: d + 1, claimed: true });
            expect(r.got).toBe(d === 6 ? 50 : 10);
            total += r.got;
            expect((await claimReward(env.DB, p.lu, t0 + d * DAY_MS + 1000)).got).toBe(0);   // not twice the same day
        }
        expect(total).toBe(110);
        expect(await wobux(p.lu)).toBe(110);
        // day 8 goes round to day 1; a missed day starts again too
        expect((await claimReward(env.DB, p.lu, t0 + 7 * DAY_MS)).v.day).toBe(1);
        expect((await claimReward(env.DB, p.lu, t0 + 8 * DAY_MS)).v.day).toBe(2);
        expect((await claimReward(env.DB, p.lu, t0 + 11 * DAY_MS)).v.day).toBe(1);
    });

    it('two claims in the same millisecond pay once', async () => {
        const p = await player(), t = Date.now();
        const got = await Promise.all([claimReward(env.DB, p.lu, t), claimReward(env.DB, p.lu, t)]);
        expect(got[0]!.got + got[1]!.got).toBe(10);
        expect(await wobux(p.lu)).toBe(10);
    });

    it('two claims at once pay once', async () => {
        const p = await player();
        const [a, b] = await Promise.all([api('reward', { tok: p.tok, claim: true }), api('reward', { tok: p.tok, claim: true })]);
        const got = [a, b].map((r) => (r.ok ? r.got : 0));
        expect(got.reduce((x, y) => x + y, 0)).toBe(10);
        expect(await wobux(p.lu)).toBe(10);
        const s = await api('reward', { tok: p.tok });
        expect(s.ok && s.v).toMatchObject({ day: 1, claimed: true });
    });
});
