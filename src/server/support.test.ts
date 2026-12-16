import { describe, expect, it } from 'vitest';
import { Client, account, api, freshWorld } from './testkit';
import { STAR_MS } from '../shared/support';
import type { AdminSupport } from '../shared/support';

/** an admin connection in a world */
async function admin(world: string): Promise<Client> {
    const [adm] = await Client.join(world);
    adm.send({ t: 'alogin', pw: 'test-admin-pw' });
    expect((await adm.next('admin')).ok).toBe(true);
    adm.clear();
    return adm;
}
/** a Supporters tab action, and its answer */
async function sup(adm: Client, args: Record<string, unknown>): Promise<{ note: string; sup: AdminSupport }> {
    adm.send({ t: 'a', a: 'sup', ...args });
    const m = await adm.next('admin', x => !!x.sup);
    return { note: m.note ?? '', sup: m.sup! };
}

describe('supporters', () => {
    it('a recorded gift gives a rank: everyone sees the tag and the moment, the supporter gets a thank-you', async () => {
        const world = freshWorld();
        const a = await account();
        const [me] = await Client.join(world, { tok: a.tok });
        const [other] = await Client.join(world);
        const adm = await admin(world);
        me.clear(); other.clear();

        const r = await sup(adm, { k: 'add', u: a.u, c: 500, kind: 'once' });
        expect(r.note).toMatch(/Recorded \$5/);
        expect(r.sup.log[0]).toMatchObject({ u: a.u, cents: 500, kind: 'once' });

        // the town: the tag on the player, and the public moment (no amount in it)
        expect((await other.next('psup', m => m.id === me.id)).sup).toEqual({ r: 'lantern' });
        const ev = await other.next('supev');
        expect(ev.e).toEqual({ k: 'rank', name: a.u, sup: { r: 'lantern' } });
        expect(JSON.stringify(ev)).not.toContain('500');
        // the supporter: their own tag, what they have now, and a thank-you
        const thx = await me.next('sup', m => !!m.thx);
        expect(thx.thx).toMatchObject({ k: 'rank', sup: { r: 'lantern' }, was: null });
        const mine = await me.next('sup', m => !!m.me && m.me.cents === 500);
        expect(mine.me!.join).toBe(true);

        // and the next time they join, everyone sees the tag straight away (and hears the join message)
        me.close();
        const [again, w] = await Client.join(world, { tok: a.tok });
        expect(w.you.sup).toEqual({ r: 'lantern' });
        const seen = await other.next('join', m => m.p.id === again.id);
        expect(seen.p.sup).toEqual({ r: 'lantern' });
    });

    it('gifts count for the person they\'re for, show the giver (or a kind stranger), and count the giver\'s gifts', async () => {
        const world = freshWorld();
        const giver = await account(), friend = await account();
        const [watch] = await Client.join(world);
        const adm = await admin(world);
        watch.clear();

        await sup(adm, { k: 'add', u: friend.u, from: giver.u, c: 300, kind: 'once' });
        expect((await watch.next('supev')).e).toEqual({ k: 'gift', name: friend.u, sup: { r: 'sparkler' }, from: giver.u });
        await sup(adm, { k: 'add', u: friend.u, from: giver.u, anon: true, c: 700, kind: 'once' });
        expect((await watch.next('supev')).e).toEqual({ k: 'gift', name: friend.u, sup: { r: 'beacon' }, from: '' });

        const v = await api('support', { tok: giver.tok });
        if (!v.ok) throw new Error(v.e);
        expect(v.v.me).toMatchObject({ cents: 0, gifted: 1000, gifts: 2 });
        expect(v.v.wall.find(x => x.u === friend.u)).toMatchObject({ r: 'beacon' });
        expect(v.v.wall.find(x => x.u === giver.u)).toBeUndefined();   // gifting isn't a rank of its own
        expect(v.v.gifters.find(x => x.u === giver.u)?.gifts).toBe(2);
    });

    it('Festival Star runs a month per payment, stacks, and counts toward the permanent rank', async () => {
        const world = freshWorld();
        const a = await account();
        const adm = await admin(world);
        const t0 = Date.now();
        await sup(adm, { k: 'add', u: a.u, c: 500, kind: 'month', months: 1 });
        await sup(adm, { k: 'add', u: a.u, c: 500, kind: 'month', months: 1 });
        const v = await api('support', { tok: a.tok });
        if (!v.ok) throw new Error(v.e);
        expect(v.v.me!.cents).toBe(1000);
        expect(v.v.me!.star).toBeGreaterThanOrEqual(t0 + 2 * STAR_MS);
        expect(v.v.me!.star).toBeLessThan(t0 + 2 * STAR_MS + 60_000);
        expect(v.v.wall.find(x => x.u === a.u)).toMatchObject({ r: 'beacon', s: 1 });
        // a Star needs an account to go on
        expect((await sup(adm, { k: 'add', u: '', c: 500, kind: 'month' })).note).toMatch(/account/);
    });

    it('a record can be taken back, and the rank and the fund go back with it', async () => {
        const world = freshWorld();
        const a = await account();
        const [me] = await Client.join(world, { tok: a.tok });
        const adm = await admin(world);
        const before = (await sup(adm, { k: 'list' })).sup.fund.raised;
        const r = await sup(adm, { k: 'add', u: a.u, c: 300, kind: 'once' });
        expect(r.sup.fund.raised).toBe(before + 300);
        await me.next('psup', m => m.id === me.id);
        const undone = await sup(adm, { k: 'undo', id: r.sup.log[0]!.id });
        expect(undone.note).toBe('Taken back');
        expect(undone.sup.fund.raised).toBe(before);
        expect((await me.next('psup', m => m.id === me.id && m.sup === null)).sup).toBe(null);
    });

    it('fireworks are for supporters, everyone in town sees them, and they wait between launches', async () => {
        const world = freshWorld();
        const plain = await account(), fan = await account();
        const adm = await admin(world);
        await sup(adm, { k: 'add', u: fan.u, c: 300, kind: 'once' });
        const [p] = await Client.join(world, { tok: plain.tok });
        const [f] = await Client.join(world, { tok: fan.tok });
        const [watch] = await Client.join(world);
        p.clear(); f.clear(); watch.clear();

        p.send({ t: 'sup', k: 'fw', x: 10, y: 0, z: 10 });
        expect((await p.next('sup', m => !!m.e)).e).toMatch(/supporter perk/);
        f.send({ t: 'sup', k: 'fw', x: 10, y: 0, z: 10 });
        expect(await watch.next('supfw')).toMatchObject({ id: f.id, x: 10, z: 10, sup: { r: 'sparkler' } });
        f.send({ t: 'sup', k: 'fw', x: 10, y: 0, z: 10 });
        expect((await f.next('sup', m => !!m.e)).e).toMatch(/ready again/);
        await watch.none('supfw');
    });

    it('glows unlock with the rank, and the town sees the new colour', async () => {
        const world = freshWorld();
        const a = await account();
        const adm = await admin(world);
        await sup(adm, { k: 'add', u: a.u, c: 500, kind: 'once' });
        const [me] = await Client.join(world, { tok: a.tok });
        const [watch] = await Client.join(world);
        me.clear(); watch.clear();
        me.send({ t: 'sup', k: 'set', glow: 'aurora' });
        expect((await me.next('sup', m => !!m.e)).e).toMatch(/Beacon/);
        me.send({ t: 'sup', k: 'set', glow: 'coral' });
        expect((await watch.next('psup', m => m.id === me.id)).sup).toEqual({ r: 'lantern', g: 'coral' });
        me.send({ t: 'sup', k: 'set', join: false });
        expect((await me.next('sup', m => !!m.me && !m.me.join)).me!.glow).toBe('coral');
    });

    it('the fund says when it reaches a milestone', async () => {
        const world = freshWorld();
        const [watch] = await Client.join(world);
        const adm = await admin(world);
        await sup(adm, { k: 'goal', goal: 2000, reset: true });
        watch.clear();
        await sup(adm, { k: 'add', u: '', c: 400, kind: 'once' });
        expect((await watch.next('supev')).e).toEqual({ k: 'fund', name: '' });
        const f1 = await watch.next('fund');
        expect(f1.f).toMatchObject({ raised: 400, goal: 2000 });
        expect(f1.ms).toBeUndefined();
        await sup(adm, { k: 'add', u: '', c: 200, kind: 'once' });
        const f2 = await watch.next('fund', m => m.f.raised === 600);
        expect(f2.ms).toBe(0.25);
    });

    it('guests can read the wall, and only accounts get perks', async () => {
        const v = await api('support', {});
        if (!v.ok) throw new Error(v.e);
        expect(v.v.me).toBe(null);
        expect(v.v.fund.goal).toBeGreaterThan(0);
        const [g] = await Client.join(freshWorld());
        g.send({ t: 'sup', k: 'fw', x: 0, y: 0, z: 0 });
        expect((await g.next('sup', m => !!m.e)).e).toMatch(/account/);
    });
});
