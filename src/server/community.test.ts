import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { MAX_ADS, MAX_PENDING_PER_ACCOUNT, MAX_SUGGESTION } from '../shared/api';
import type { AdminBoard } from '../shared/protocol';
import { Client, account, api, approveName, freshUser, freshWorld } from './testkit';

/** an admin connection to a world of its own */
async function admin(): Promise<Client> {
    const [adm] = await Client.join(freshWorld());
    adm.send({ t: 'alogin', pw: 'test-admin-pw' });
    expect((await adm.next('admin')).ok).toBe(true);
    return adm;
}
/** an admin action, and the boards it answers with */
async function act(adm: Client, a: string, args: Record<string, unknown> = {}): Promise<{ note?: string; board: AdminBoard }> {
    adm.send({ t: 'a', a, ...args });
    const m = await adm.next('admin', x => !!x.board);
    return { note: m.note, board: m.board! };
}

describe('wobux', () => {
    it('every account starts with none, and the server says so', async () => {
        const s = await api('signup', { u: freshUser('wbx'), p: 'secret123' });
        if (!s.ok) throw new Error(s.e);
        expect(s.acct.wobux).toBe(0);
        // a balance the server holds is what the account shows
        await env.DB.prepare('INSERT INTO wallet (lu, wobux) VALUES (?, 25)').bind(s.acct.u.toLowerCase()).run();
        const me = await api('me', { tok: s.tok });
        expect(me.ok && me.acct.wobux).toBe(25);
        // and saving progress can't touch it
        await api('save', { tok: s.tok, save: { 'wobbleTown.wobux': '99999' } });
        const again = await api('me', { tok: s.tok });
        expect(again.ok && again.acct.wobux).toBe(25);
    });

    it('has a leaderboard: richest first, a tie by name, and my rank', async () => {
        const tag = freshUser('').slice(0, 9);   // letters the name filter is fine with
        const mk = async (u: string, n: number): Promise<{ u: string; tok: string }> => {
            const s = await api('signup', { u, p: 'secret123' });
            if (!s.ok) throw new Error(s.e);
            await approveName(u);   // a username waiting for an admin stays off the boards
            if (n) await env.DB.prepare('INSERT INTO wallet (lu, wobux) VALUES (?, ?)').bind(u.toLowerCase(), n).run();
            return { u, tok: s.tok };
        };
        // far more than anyone else in the test database, so these three are the top of the board
        const rich = await mk('wbR' + tag, 999_000_002);
        const tieB = await mk('wbTb' + tag, 999_000_001);
        const tieA = await mk('wbTa' + tag, 999_000_001);
        const broke = await mk('wbZ' + tag, 0);
        const lb = await api('lb', { k: 'wobux', tok: tieB.tok });
        if (!lb.ok) throw new Error(lb.e);
        expect(lb.k).toBe('wobux');
        expect(lb.list.slice(0, 3)).toEqual([[rich.u, 999_000_002], [tieA.u, 999_000_001], [tieB.u, 999_000_001]]);
        expect(lb.mine).toEqual({ u: tieB.u, v: 999_000_001, rank: 3 });
        expect(lb.list.some(([u]) => u === broke.u)).toBe(false);
        const none = await api('lb', { k: 'wobux', tok: broke.tok });
        expect(none.ok && none.mine).toEqual({ u: broke.u, v: 0, rank: 0 });
        // players can't report Wobux as a stat
        await api('stat', { tok: broke.tok, add: { wobux: 50 } });
        const me = await api('me', { tok: broke.tok });
        expect(me.ok && me.acct.wobux).toBe(0);
        // and the other boards don't change
        const wins = await api('lb', { k: 'wins' });
        expect(wins.ok && wins.k).toBe('wins');
    });
});

describe('community center', () => {
    it('suggestions wait for an admin, then everyone with an account can vote', async () => {
        const A = await account(), B = await account();
        const idea = `More hats please ${Date.now()}`;
        // guests can read the boards but not write or vote
        expect((await api('board', {})).ok).toBe(true);
        expect(await api('suggest', { tok: '', text: idea })).toEqual({ ok: false, e: 'Make an account to use the suggestion box' });

        expect(await api('suggest', { tok: A.tok, text: 'hi' })).toEqual({ ok: false, e: 'Write a little more than that' });
        expect(await api('suggest', { tok: A.tok, text: 'x'.repeat(MAX_SUGGESTION + 1) })).toEqual({ ok: false, e: `Keep it under ${MAX_SUGGESTION} characters` });
        expect(await api('suggest', { tok: A.tok, text: 'this is shit honestly' })).toEqual({ ok: false, e: 'Please keep it friendly' });
        expect(await api('suggest', { tok: A.tok, text: idea })).toEqual({ ok: true, pending: 1 });
        expect(await api('suggest', { tok: A.tok, text: idea.toUpperCase() })).toEqual({ ok: false, e: 'You already suggested that' });

        // not on the board yet
        const b0 = await api('board', { tok: A.tok });
        if (!b0.ok) throw new Error(b0.e);
        expect(b0.open.some(s => s.text === idea)).toBe(false);
        expect(b0.pending).toBe(1);

        const adm = await admin();
        const { board } = await act(adm, 'board');
        const s = board.pending.find(x => x.text === idea)!;
        expect(s).toMatchObject({ u: A.u, votes: 0 });
        // nobody can vote on it while it waits
        expect(await api('vote', { tok: B.tok, id: s.id, on: true })).toEqual({ ok: false, e: 'That suggestion is gone' });

        const ok = await act(adm, 'sok', { id: s.id });
        expect(ok.note).toBe('Approved · it\'s on the voting board');
        expect(ok.board.pending.some(x => x.id === s.id)).toBe(false);
        expect(ok.board.open.some(x => x.id === s.id)).toBe(true);
        expect((await act(adm, 'sok', { id: s.id })).note).toBe('That suggestion is gone');

        // votes: one each, and taking it back
        expect(await api('vote', { tok: B.tok, id: s.id, on: true })).toEqual({ ok: true, id: s.id, votes: 1, on: true });
        expect(await api('vote', { tok: B.tok, id: s.id, on: true })).toEqual({ ok: true, id: s.id, votes: 1, on: true });
        expect(await api('vote', { tok: A.tok, id: s.id, on: true })).toEqual({ ok: true, id: s.id, votes: 2, on: true });
        expect(await api('vote', { tok: '', id: s.id, on: true })).toEqual({ ok: false, e: 'Make an account to vote' });
        const bb = await api('board', { tok: B.tok });
        if (!bb.ok) throw new Error(bb.e);
        expect(bb.voted).toContain(s.id);
        expect(bb.open.find(x => x.id === s.id)!.votes).toBe(2);
        expect(await api('vote', { tok: B.tok, id: s.id, on: false })).toEqual({ ok: true, id: s.id, votes: 1, on: false });
        const bb2 = await api('board', { tok: B.tok });
        expect(bb2.ok && bb2.voted.includes(s.id)).toBe(false);
        expect(bb2.ok && bb2.pending).toBe(0);

        // the most votes come first
        const other = `Night races ${Date.now()}`;
        expect((await api('suggest', { tok: B.tok, text: other })).ok).toBe(true);
        const o = (await act(adm, 'board')).board.pending.find(x => x.text === other)!;
        await act(adm, 'sok', { id: o.id });
        for (const t of [A.tok, B.tok]) await api('vote', { tok: t, id: o.id, on: true });
        const order = (await act(adm, 'board')).board.open.map(x => x.id);
        expect(order.indexOf(o.id)).toBeLessThan(order.indexOf(s.id));

        // taking one off the board takes its votes with it
        expect((await act(adm, 'sno', { id: s.id })).note).toBe('Suggestion removed');
        expect(await api('vote', { tok: A.tok, id: s.id, on: true })).toEqual({ ok: false, e: 'That suggestion is gone' });
        expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM votes WHERE sid = ?').bind(s.id).first<{ n: number }>())!.n).toBe(0);
        await act(adm, 'sno', { id: o.id });
        adm.close();
    });

    it('one account can only have a few suggestions waiting', async () => {
        const A = await account();
        for (let i = 0; i < MAX_PENDING_PER_ACCOUNT; i++) expect(await api('suggest', { tok: A.tok, text: `Idea number ${i} ${Date.now()}` })).toEqual({ ok: true, pending: i + 1 });
        const r = await api('suggest', { tok: A.tok, text: `One more idea ${Date.now()}` });
        expect(r).toEqual({ ok: false, e: `You have ${MAX_PENDING_PER_ACCOUNT} suggestions waiting for an admin · wait until they're read` });
        // an admin saying no frees a place
        const adm = await admin();
        const mine = (await act(adm, 'board')).board.pending.filter(x => x.u === A.u);
        expect(mine).toHaveLength(MAX_PENDING_PER_ACCOUNT);
        for (const s of mine) await act(adm, 'sno', { id: s.id });
        expect((await api('suggest', { tok: A.tok, text: `Now there is room ${Date.now()}` })).ok).toBe(true);
        for (const s of (await act(adm, 'board')).board.pending.filter(x => x.u === A.u)) await act(adm, 'sno', { id: s.id });
        adm.close();
    });

    it('admins pin ads to the board and take them down', async () => {
        const adm = await admin();
        // start from an empty board (other tests share the database)
        for (const a of (await act(adm, 'board')).board.ads) await act(adm, 'addel', { id: a.id });
        expect((await act(adm, 'adpost', { title: '', text: 'x' })).note).toBe('Give the ad a title');
        const r = await act(adm, 'adpost', { title: 'Kart cup Friday!', text: 'Meet at the arch at 4', tone: 'berry' });
        expect(r.note).toBe('Ad pinned to the board');
        const ad = r.board.ads[0]!;
        expect(ad).toMatchObject({ title: 'Kart cup Friday!', text: 'Meet at the arch at 4', tone: 'berry' });
        // a tone that isn't one of the kit's is swapped for sun
        expect((await act(adm, 'adpost', { title: 'Odd', tone: 'red; x' })).board.ads[0]).toMatchObject({ title: 'Odd', text: '', tone: 'sun' });
        // players see them, newest first
        const b = await api('board', {});
        expect(b.ok && b.ads.map(a => a.title).slice(0, 2)).toEqual(['Odd', 'Kart cup Friday!']);
        for (let i = 2; i < MAX_ADS; i++) await act(adm, 'adpost', { title: 'Ad ' + i });
        expect((await act(adm, 'adpost', { title: 'Too many' })).note).toBe(`The board holds ${MAX_ADS} ads · take one down first`);
        const all = (await act(adm, 'board')).board.ads;
        expect(all).toHaveLength(MAX_ADS);
        for (const a of all) await act(adm, 'addel', { id: a.id });
        expect((await act(adm, 'addel', { id: ad.id })).note).toBe('That ad is gone');
        expect((await act(adm, 'board')).board.ads).toEqual([]);
        adm.close();
    });

    it('only admins can change the boards', async () => {
        const [c] = await Client.join(freshWorld());
        c.send({ t: 'a', a: 'adpost', title: 'Free stuff' });
        await c.none('admin', 200);
        expect((await api('board', {})).ok && (await api('board', {}) as { ads: { title: string }[] }).ads.some(a => a.title === 'Free stuff')).toBe(false);
        c.close();
    });
});
