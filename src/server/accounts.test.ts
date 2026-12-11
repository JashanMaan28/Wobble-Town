import { afterEach, describe, expect, it, vi } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { MAX_SAVE } from '../shared/api';
import { api, approveName, freshIp, freshUser, played } from './testkit';
import { acctFromToken, ensureSchema } from './accounts';
import { iceServers, resetIceCache, turnUsage } from './turn';

const P = 'secret123';

describe('accounts', () => {
    it('signs up, logs in, says who you are, and logs out', async () => {
        const u = freshUser('Sam');
        const s = await api('signup', { u, p: P, save: { 'wobbleTown.coins': '12', 'bad key': 'x', 'wobbleTown.n': 5 as unknown as string } });
        if (!s.ok) throw new Error(s.e);
        expect(s.tok).toMatch(/^[0-9a-f]{48}$/);
        expect(s.acct).toMatchObject({ u, em: '', emv: false, rev: 1, save: { 'wobbleTown.coins': '12' }, stats: {} });
        expect(s.acct.pid).toMatch(/^[0-9a-f]{20}$/);
        expect(await api('signup', { u: u.toUpperCase(), p: P })).toEqual({ ok: false, e: 'That username is taken' });
        expect(await api('signup', { u: 'ab', p: P })).toEqual({ ok: false, e: 'Usernames are 3-16 letters, numbers or _' });
        expect(await api('signup', { u: 'Wobbler12', p: P })).toEqual({ ok: false, e: 'That username isn\'t allowed' });
        expect(await api('signup', { u: 'shitlord', p: P })).toEqual({ ok: false, e: 'That username isn\'t allowed' });
        expect(await api('signup', { u: freshUser(), p: '123' })).toEqual({ ok: false, e: 'Passwords need at least 6 characters' });
        expect(await api('signup', { u: freshUser(), p: P, em: 'me@yahoo.com' })).toEqual({ ok: false, e: 'Only Gmail addresses (@gmail.com) work for recovery' });

        const l = await api('login', { u: u.toLowerCase(), p: P });
        if (!l.ok) throw new Error(l.e);
        expect(l.acct.u).toBe(u);
        const me = await api('me', { tok: l.tok });
        expect(me.ok && me.acct.pid).toBe(s.acct.pid);
        expect((await acctFromToken(env.DB, l.tok))?.u).toBe(u);
        expect(await api('logout', { tok: l.tok })).toEqual({ ok: true });
        expect(await api('me', { tok: l.tok })).toEqual({ ok: false, e: 'Logged out' });
        expect((await api('me', { tok: s.tok })).ok).toBe(true);   // the other session still works
        // GET works for config
        expect(await (await exports.default.fetch('http://wt/api/config')).json()).toEqual({ ok: true, google: 'test-client' });
        expect((await exports.default.fetch('http://wt/api/nothing')).status).toBe(404);
    });

    it('locks an account after six wrong passwords', async () => {
        const u = freshUser();
        await api('signup', { u, p: P });
        for (let i = 0; i < 5; i++) expect(await api('login', { u, p: 'wrong!!' })).toEqual({ ok: false, e: 'Wrong username or password' });
        expect(await api('login', { u, p: 'wrong!!' })).toEqual({ ok: false, e: 'Too many wrong passwords · this account is locked for 10 minutes' });
        const r = await api('login', { u, p: P });
        expect(r.ok === false && r.e).toMatch(/^This account is locked for 10 minutes/);
    });

    it('limits wrong passwords and signups per address', async () => {
        const ip = freshIp();
        for (let i = 0; i < 15; i++) await api('login', { u: 'nobody_' + i, p: 'x' }, ip);
        expect(await api('login', { u: 'nobody', p: 'x' }, ip)).toEqual({ ok: false, e: 'Too many wrong passwords from here · wait 10 minutes' });
        const ip2 = freshIp();
        for (let i = 0; i < 8; i++) expect((await api('signup', { u: freshUser('s'), p: P }, ip2)).ok).toBe(true);
        expect(await api('signup', { u: freshUser('s'), p: P }, ip2)).toEqual({ ok: false, e: 'Too many new accounts from here · try again later' });
    });

    it('saves progress with key and size checks', async () => {
        const s = await api('signup', { u: freshUser(), p: P });
        if (!s.ok) throw new Error(s.e);
        const r = await api('save', { tok: s.tok, save: { 'wobbleTown.a': '1', 'nope': '2' } });
        expect(r).toEqual({ ok: true, rev: 2 });
        const me = await api('me', { tok: s.tok });
        expect(me.ok && me.acct.save).toEqual({ 'wobbleTown.a': '1' });
        expect(await api('save', { tok: s.tok, save: { 'wobbleTown.big': 'x'.repeat(MAX_SAVE) } })).toEqual({ ok: false, e: 'Your saved data is too big' });
        expect(await api('save', { tok: 'f'.repeat(48), save: {} })).toEqual({ ok: false, e: 'Logged out' });
    });

    it('caps stats per report, spaces them out, and ranks the leaderboard in SQL', async () => {
        const mk = async (): Promise<{ u: string; tok: string }> => { const u = freshUser('lb'); const r = await api('signup', { u, p: P }); if (!r.ok) throw new Error(r.e); await approveName(u); return { u, tok: r.tok }; };
        const a = await mk(), b = await mk(), c = await mk();
        // stats only grow as fast as play the World saw (statcaps.ts): nothing played, nothing counted
        const none = await api('stat', { tok: a.tok, add: { wins: 1, kills: 10, w_brawl: 1 } });
        expect(none.ok && none.stats).toEqual({});
        for (const x of [a, b, c]) await played(x.u, 'brawl', 600);
        const r1 = await api('stat', { tok: a.tok, add: { wins: 5, kills: 100, w_brawl: 1, bogus: 3, beds: -2 } });
        expect(r1).toMatchObject({ ok: true, stats: { wins: 1, kills: 60, w_brawl: 1 } });
        expect(r1.ok && r1.stats).toEqual({ wins: 1, kills: 60, w_brawl: 1 });
        expect(r1.ok && r1.daily?.list).toHaveLength(3);   // daily challenges move with every report
        const r2 = await api('stat', { tok: a.tok, add: { wins: 1, kills: 10 } });   // wins again within 20 s: not counted; kills within 3 s: not counted
        expect(r2.ok && r2.stats).toEqual({ wins: 1, kills: 60, w_brawl: 1 });
        await api('stat', { tok: b.tok, add: { kills: 30 } });
        await api('stat', { tok: c.tok, add: { kills: 60 } });
        const lb = await api('lb', { k: 'kills', tok: c.tok });
        if (!lb.ok) throw new Error(lb.e);
        const mine = lb.list.filter(([u]) => [a.u, b.u, c.u].includes(u));
        expect(mine).toEqual([[a.u, 60], [c.u, 60], [b.u, 30]]);   // a tie goes to whoever got there first
        expect(lb.mine).toMatchObject({ u: c.u, v: 60 });
        expect(lb.mine!.rank).toBe(lb.list.findIndex(([u]) => u === c.u) + 1);
        const bad = await api('lb', { k: 'nope' });
        expect(bad.ok && bad.k).toBe('wins');
    });

    it('changes the password, and recovers it through a verified Gmail', async () => {
        const u = freshUser();
        const s = await api('signup', { u, p: P });
        if (!s.ok) throw new Error(s.e);
        expect(await api('password', { tok: s.tok, old: 'nope', p: 'another1' })).toEqual({ ok: false, e: 'Your current password is wrong' });
        expect(await api('password', { tok: s.tok, old: P, p: 'another1' })).toEqual({ ok: true });
        expect((await api('login', { u, p: 'another1' })).ok).toBe(true);
        const gm = `${u.toLowerCase()}@gmail.com`;
        expect(await api('email', { tok: s.tok, em: gm })).toEqual({ ok: false, e: 'Verify it with Google instead' });
        const e = await api('email', { tok: s.tok, cred: 'test:' + gm.replace('@', '+x@') });
        expect(e.ok && e.acct).toMatchObject({ em: gm, emv: true });
        const other = await api('signup', { u: freshUser(), p: P });
        if (!other.ok) throw new Error(other.e);
        expect(await api('email', { tok: other.tok, cred: 'test:' + gm })).toEqual({ ok: false, e: 'That Gmail already protects another account' });
        expect(await api('recover', { cred: 'test:' + gm })).toEqual({ ok: true, u });
        const r = await api('recover', { cred: 'test:' + gm, p: 'brandnew1' });
        expect(r.ok && r.acct?.u).toBe(u);
        expect((await api('login', { u, p: 'brandnew1' })).ok).toBe(true);
        expect(await api('recover', { cred: 'test:nobody123@gmail.com' })).toEqual({ ok: false, e: 'No account is protected by that Gmail' });
        const rm = await api('email', { tok: s.tok });
        expect(rm.ok && rm.acct).toMatchObject({ em: '', emv: false });
    });

    it('ensureSchema can run again', async () => {
        await ensureSchema(env.DB);
        const t = await env.DB.prepare('SELECT name FROM sqlite_master WHERE type = \'index\' AND name = \'stats_lb\'').first();
        expect(t).toEqual({ name: 'stats_lb' });
    });
});

describe('ICE servers', () => {
    afterEach(() => { vi.restoreAllMocks(); resetIceCache(); });
    const turnEnv = { ...env, TURN_KEY_ID: 'kid', TURN_KEY_API_TOKEN: 'tok' } as Env;

    it('is STUN only without a TURN key', async () => {
        expect(await iceServers(env)).toEqual([{ urls: 'stun:stun.cloudflare.com:3478' }]);
    });
    it('adds TURN credentials, drops port 53, and caches them', async () => {
        const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
            iceServers: [
                { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
                { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:53?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'u1', credential: 'c1' },
            ],
        }, { status: 201 }));
        const list = await iceServers(turnEnv);
        expect(list).toEqual([
            { urls: 'stun:stun.cloudflare.com:3478' },   // the STUN entry isn't repeated
            { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'u1', credential: 'c1' },
        ]);
        expect(f.mock.calls[0]![0]).toBe('https://rtc.live.cloudflare.com/v1/turn/keys/kid/credentials/generate-ice-servers');
        await iceServers(turnEnv);
        expect(f).toHaveBeenCalledTimes(1);
    });
    // with a usage limit set up: every TURN decision first reads this month's usage from Cloudflare's analytics
    const capEnv = { ...turnEnv, CF_ACCOUNT_ID: 'a'.repeat(32), CF_ANALYTICS_TOKEN: 'atok', TURN_MONTHLY_GB_LIMIT: '100' } as Env;
    const net = (usedGb: number | 'broken') => vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
        if (String(url).includes('/graphql')) return usedGb === 'broken' ? new Response('{"errors":[{"message":"not allowed"}]}', { status: 403 })
            : Response.json({ data: { viewer: { accounts: [{ callsTurnUsageAdaptiveGroups: usedGb ? [{ sum: { egressBytes: usedGb * 1e9 } }] : [] }] } }, errors: null });
        return Response.json({ iceServers: [{ urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u1', credential: 'c1' }] }, { status: 201 });
    });
    const hasTurn = (l: { urls: string | string[] }[]) => l.some(s => [s.urls].flat().some(u => u.startsWith('turn')));
    it('hands out TURN while usage this month is under the limit, and counts no rows as nothing used', async () => {
        net(40);
        expect(hasTurn(await iceServers(capEnv))).toBe(true);
        expect(turnUsage(capEnv)).toMatchObject({ gb: 40, limit: 100 });
        resetIceCache(); vi.restoreAllMocks(); net(0);
        expect(hasTurn(await iceServers(capEnv))).toBe(true);
    });
    it('stops handing out TURN at the limit, and starts again in a new month', async () => {
        const f = net(100);
        const t = Date.UTC(2026, 10, 20, 12);
        expect(await iceServers(capEnv, t)).toEqual([{ urls: 'stun:stun.cloudflare.com:3478' }]);
        expect(f.mock.calls.every(c => String(c[0]).includes('/graphql'))).toBe(true);   // no credentials were even asked for
        vi.restoreAllMocks(); net(0);
        expect(hasTurn(await iceServers(capEnv, Date.UTC(2026, 11, 1, 0, 5)))).toBe(true);
    });
    it('turns TURN off when the usage cannot be read, so a bill cannot creep in unseen', async () => {
        net('broken');
        expect(await iceServers(capEnv)).toEqual([{ urls: 'stun:stun.cloudflare.com:3478' }]);
    });
    it('falls back to STUN when the TURN call fails', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('no', { status: 500 }));
        expect(await iceServers(turnEnv)).toEqual([{ urls: 'stun:stun.cloudflare.com:3478' }]);
    });
});
