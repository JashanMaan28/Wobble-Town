import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { Client, account, api, freshWorld } from './testkit';
import { XP, XP_PER_LEVEL, rewardAt, seasonOf } from '../shared/pass';
import { DAILY_REWARDS, SUPPORTER_DAILY_X } from '../shared/reward';

/** set an account's Pass XP this season */
async function setXp(u: string, xp: number): Promise<void> {
    await env.DB.prepare('INSERT INTO pass (lu, season, xp) VALUES (?1, ?2, ?3) ON CONFLICT (lu, season) DO UPDATE SET xp = ?3').bind(u.toLowerCase(), seasonOf(), xp).run();
}
/** make an account a VIP, the way an admin does */
async function makeVip(u: string): Promise<void> {
    const [adm] = await Client.join(freshWorld());
    adm.send({ t: 'alogin', pw: 'test-admin-pw' });
    expect((await adm.next('admin')).ok).toBe(true);
    adm.send({ t: 'a', a: 'sup', k: 'add', u, c: 300, kind: 'once' });
    await adm.next('admin', (x) => !!x.sup);
}

describe('the Wobble Pass', () => {
    it('claims every free reward reached, once; the supporter track waits for a rank', async () => {
        const a = await account();
        await setXp(a.u, XP_PER_LEVEL * 3 + 10);   // level 3
        const v = await api('pass', { tok: a.tok });
        expect(v.ok && v.v).toMatchObject({ prem: false, free: [], premClaimed: [] });

        const prem = await api('pass', { tok: a.tok, claim: true, lv: 1, track: 'prem' });
        expect(!prem.ok && prem.e).toMatch(/for supporters/);
        const ahead = await api('pass', { tok: a.tok, claim: true, lv: 4, track: 'free' });
        expect(!ahead.ok && ahead.e).toMatch(/Reach level 4/);

        const all = await api('pass', { tok: a.tok, claim: true });
        if (!all.ok) throw new Error(all.e);
        expect(all.got!.map((g) => `${g.track}${g.lv}`)).toEqual(['free1', 'free2', 'free3']);
        expect(all.v.free).toEqual([1, 2, 3]);
        // level 2 is Wobux, 1 and 3 are chips
        expect(all.acct!.wobux).toBe((rewardAt('free', 2) as { n: number }).n);
        const cz = await api('cz', { tok: a.tok });
        expect(cz.ok && cz.v.credits).toBe(((rewardAt('free', 1) as { n: number }).n + (rewardAt('free', 3) as { n: number }).n) * 100);

        const again = await api('pass', { tok: a.tok, claim: true });
        expect(again.ok && again.got).toEqual([]);
        const one = await api('pass', { tok: a.tok, claim: true, lv: 2, track: 'free' });
        expect(!one.ok && one.e).toMatch(/claimed that one already/);
    });

    it('a supporter claims the supporter track too, all the way back to level 1, and an owned item turns into Wobux', async () => {
        const a = await account();
        await makeVip(a.u);
        await setXp(a.u, XP_PER_LEVEL * 5);
        // the level 5 supporter item is owned already
        const item = rewardAt('prem', 5);
        if (item.k !== 'item') throw new Error('level 5 is an item');
        await env.DB.prepare('INSERT INTO owned (lu, item, at) VALUES (?, ?, 0)').bind(a.u.toLowerCase(), item.id).run();
        const r = await api('pass', { tok: a.tok, claim: true });
        if (!r.ok) throw new Error(r.e);
        expect(r.v.prem).toBe(true);
        expect(r.v.premClaimed).toEqual([1, 2, 3, 4, 5]);
        expect(r.got!.find((g) => g.track === 'prem' && g.lv === 5)).toMatchObject({ dup: true });
        let wobux = 0;
        for (let l = 1; l <= 5; l++) for (const t of ['free', 'prem'] as const) {
            const rw = rewardAt(t, l);
            if (rw.k === 'wobux' || (rw.k === 'item' && t === 'prem' && l === 5)) wobux += rw.n;
        }
        expect(r.acct!.wobux).toBe(wobux);
    });

    it('XP comes from matches, wins and the daily login; supporters get double daily Wobux and more XP', async () => {
        const a = await account();
        const day = await api('reward', { tok: a.tok, claim: true });
        expect(day.ok && day.got).toBe(DAILY_REWARDS[0]);
        expect((await api('pass', { tok: a.tok }) as { ok: true; v: { xp: number } }).v.xp).toBe(XP.login);

        const b = await account();
        await makeVip(b.u);
        const v = await api('reward', { tok: b.tok });
        expect(v.ok && v.v.x).toBe(SUPPORTER_DAILY_X);
        const got = await api('reward', { tok: b.tok, claim: true });
        expect(got.ok && got.got).toBe(DAILY_REWARDS[0]! * SUPPORTER_DAILY_X);
        expect((await api('pass', { tok: b.tok }) as { ok: true; v: { xp: number } }).v.xp).toBe(Math.round(XP.login * 1.25));
    });

    it('needs an account', async () => {
        expect((await api('pass', { tok: 'nope' })).ok).toBe(false);
    });
});
