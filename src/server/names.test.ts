import { describe, expect, it } from 'vitest';
import { PROTO } from '../shared/protocol';
import { NAME_MSG } from '../shared/rules';
import { Client, account, api, approveName, freshUser, freshWorld, played } from './testkit';

const P = 'secret123';

/** an admin connection in its own World */
async function admin(w: string): Promise<Client> {
    const [adm] = await Client.join(w, { name: 'Wobbler1111' });
    adm.send({ t: 'alogin', pw: 'test-admin-pw' });
    await adm.next('admin', m => m.ok);
    return adm;
}

describe('username review', () => {
    it('needs the community rules ticked to sign up', async () => {
        expect(await api('signup', { u: freshUser(), p: P, agree: false })).toEqual({ ok: false, e: NAME_MSG.mustAgree });
    });

    it('keeps a new username off the boards and the suggestion box until an admin approves it', async () => {
        const u = freshUser('nr');
        const s = await api('signup', { u, p: P });
        if (!s.ok) throw new Error(s.e);
        expect(s.acct.review).toBe(true);
        await played(u, 'brawl', 600);
        await api('stat', { tok: s.tok, add: { kills: 60 } });
        const before = await api('lb', { k: 'kills' });
        expect(before.ok && before.list.some(([x]) => x === u)).toBe(false);
        expect(await api('suggest', { tok: s.tok, text: 'More hats in the shop please' })).toEqual({ ok: false, e: NAME_MSG.noSuggest });
        await approveName(u);
        const me = await api('me', { tok: s.tok });
        expect(me.ok && me.acct.review).toBeUndefined();
        const after = await api('lb', { k: 'kills' });
        expect(after.ok && after.list.some(([x]) => x === u)).toBe(true);
    });

    it('shows a waiting player as a Wobbler, and by their username once approved', async () => {
        const w = freshWorld();
        const A = await account(freshUser('wa'), true);
        const adm = await admin(w);
        const [other] = await Client.join(w, { name: 'Wobbler2222' });
        const [a, wa] = await Client.join(w, { tok: A.tok, name: 'Nice Name' });
        expect(wa.you.name).toMatch(/^Wobbler\d{4}$/);
        expect(wa.you.user).toBe(wa.you.name);
        expect(wa.you.acct).toBe(A.u);
        expect((await a.next('sys', m => m.text === NAME_MSG.waiting)).text).toBe(NAME_MSG.waiting);
        const joined = await other.next('join', m => m.p.id === a.id);
        expect(joined.p.name).toBe(wa.you.name);
        // a new display name doesn't get through while waiting either
        a.send({ t: 'av', av: { name: 'Sneaky' } });
        expect((await other.next('pav', m => m.id === a.id)).name).toBe(wa.you.name);
        // friend requests wait too
        other.send({ t: 'dm', to: a.id, d: { k: 'freq' } });
        await a.none('dm');

        adm.send({ t: 'a', a: 'names' });
        const list = await adm.next('admin', m => !!m.names);
        expect(list.names!.some(n => n.u === A.u)).toBe(true);
        adm.send({ t: 'a', a: 'nok', u: A.u });
        expect((await adm.next('admin', m => !!m.note)).note).toBe(`Approved @${A.u}`);
        expect(await a.next('rename')).toMatchObject({ name: A.u, user: A.u });
        expect((await a.next('sys', m => m.text === NAME_MSG.approved(A.u))).text).toContain('Thanks so much for waiting');
        expect(await other.next('pav', m => m.id === a.id && m.name === A.u)).toMatchObject({ user: A.u });
        for (const c of [a, adm, other]) c.close();
    });

    it('rejects a username: logged out with an apology, can\'t log back in, and "reject and ban" bans the device', async () => {
        const w = freshWorld();
        const B = await account(freshUser('wb'), true);
        const adm = await admin(w);
        const [b] = await Client.join(w, { tok: B.tok, pid: 'dev-rejected' });
        await b.next('sys', m => m.text === NAME_MSG.waiting);
        adm.send({ t: 'a', a: 'nno', u: B.u, ban: true, mins: 60 });
        expect(await b.next('banned')).toMatchObject({ reason: NAME_MSG.rejected });
        await b.waitClosed();
        expect(await api('me', { tok: B.tok })).toEqual({ ok: false, e: 'Logged out' });
        expect(await api('login', { u: B.u, p: P })).toEqual({ ok: false, e: NAME_MSG.rejectedLogin });
        // the same device comes back as a guest: still banned
        const again = await Client.open(w);
        again.send({ t: 'hello', v: PROTO, av: null, tier: 0, pid: 'dev-rejected' });
        expect(await again.next('banned')).toMatchObject({ reason: NAME_MSG.rejected });
        // and the name stays taken
        expect(await api('signup', { u: B.u, p: P })).toEqual({ ok: false, e: 'That username is taken' });
        adm.close();
    });

    it('can reject an older username, which never waited', async () => {
        const w = freshWorld();
        const C = await account(freshUser('wc'));
        const adm = await admin(w);
        const [c, wc] = await Client.join(w, { tok: C.tok });
        expect(wc.you.name).toBe(C.u);
        adm.send({ t: 'a', a: 'nno', u: C.u });
        expect(await c.next('kicked')).toMatchObject({ reason: NAME_MSG.rejected });
        expect(await api('login', { u: C.u, p: P })).toEqual({ ok: false, e: NAME_MSG.rejectedLogin });
        adm.close();
    });
});

describe('changing and locking names', () => {
    it('changes a username: everything moves, the name is locked, and the old name stays taken', async () => {
        const w = freshWorld();
        const A = await account(freshUser('old'), true);
        await played(A.u, 'brawl', 600);
        await api('stat', { tok: A.tok, add: { kills: 7 } });
        const adm = await admin(w);
        const [a] = await Client.join(w, { tok: A.tok });
        const nu = freshUser('New');
        adm.send({ t: 'a', a: 'urename', u: A.u, nu: 'ADOIF_HTLR' });
        expect((await adm.next('admin', m => !!m.note)).note).toBe('That username isn\'t allowed');
        adm.send({ t: 'a', a: 'urename', u: A.u, nu });
        expect((await adm.next('admin', m => !!m.note)).note).toBe(`@${A.u} is now @${nu} · their name is locked`);
        expect(await a.next('rename', m => m.acct === nu)).toMatchObject({ name: nu, user: nu });
        expect((await a.next('sys', m => m.text === NAME_MSG.changed(nu))).text).toContain(`log in as ${nu}`);
        // the same login still works, with the stats, under the new name
        const me = await api('me', { tok: A.tok });
        expect(me.ok && me.acct).toMatchObject({ u: nu, lock: nu, stats: { kills: 7 } });
        expect(me.ok && me.acct.review).toBeUndefined();
        expect((await api('login', { u: nu, p: P })).ok).toBe(true);
        expect(await api('login', { u: A.u, p: P })).toEqual({ ok: false, e: 'Wrong username or password' });
        expect(await api('signup', { u: A.u, p: P })).toEqual({ ok: false, e: 'That username is taken' });
        a.close();
        // they can't change it back: the name they ask for is ignored, on joining and in the Locker
        const [a2, w2] = await Client.join(w, { tok: A.tok, name: 'MyOldName' });
        expect(w2.you.name).toBe(nu);
        const [other] = await Client.join(w, { name: 'Wobbler3333' });
        a2.send({ t: 'av', av: { name: 'MyOldName' } });
        expect((await other.next('pav', m => m.id === a2.id)).name).toBe(nu);
        // until an admin unlocks it
        adm.send({ t: 'a', a: 'unlock', u: nu });
        await adm.next('admin', m => !!m.note);
        a2.send({ t: 'av', av: { name: 'FreshName' } });
        expect((await other.next('pav', m => m.id === a2.id && m.name === 'FreshName')).name).toBe('FreshName');
        for (const c of [a2, other, adm]) c.close();
    });

    it('a rename from the Manage tab sticks after logging in again', async () => {
        const w = freshWorld();
        const B = await account(freshUser('rn'));
        const adm = await admin(w);
        const [b, wb] = await Client.join(w, { tok: B.tok, name: 'Whatever' });
        adm.send({ t: 'a', a: 'rename', id: wb.id, name: 'Sunny' });
        await b.next('rename');
        b.close();
        const [, again] = await Client.join(w, { tok: B.tok, name: 'Whatever' });
        expect(again.you.name).toBe('Sunny');
        adm.close();
    });
});

describe('older usernames the filter now catches', () => {
    it('queues them when they join (shown as a Wobbler), and a scan queues the rest', async () => {
        const { env } = await import('cloudflare:workers');
        const now = Date.now(), tag = now.toString(36).slice(-5);
        // accounts from before review, made straight in the database (sign-up would refuse these names now)
        const mk = async (u: string): Promise<void> => {
            await env.DB.prepare('INSERT INTO accounts (lu, u, pid, h, s, it, created, last) VALUES (?, ?, ?, \'x\', \'x\', 1, ?, ?)').bind(u.toLowerCase(), u, 'p' + u, now, now).run();
        };
        const scanned = 'pusyniger' + tag;
        await mk(scanned);
        await mk('Sunny' + tag);
        const w = freshWorld();
        const adm = await admin(w);
        adm.send({ t: 'a', a: 'nscan' });
        const r = await adm.next('admin', m => !!m.note && !!m.names);
        expect(r.note).toMatch(/^Found \d+ username/);
        expect(r.names!.some(n => n.u === scanned)).toBe(true);
        expect(r.names!.some(n => n.u === 'Sunny' + tag)).toBe(false);
        adm.close();
    });
});
