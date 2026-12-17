import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { Client, account, api, freshWorld } from './testkit';
import { SUPPORT_SCHEMA, gameLocksOf, setGameLock } from './support';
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

    it('MVP+ runs a month per payment, stacks, and counts toward the permanent rank', async () => {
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
        expect((await me.next('sup', m => !!m.e)).e).toMatch(/MVP/);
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

/** a time I'm free, an hour from now; returns its id */
async function freeAt(adm: Client, place: string, inMs = 3_600_000): Promise<number> {
    const r = await sup(adm, { k: 'slotadd', day: '2026-12-18', from: '12:00', to: '12:30', place, note: '', end: Date.now() + inMs });
    expect(r.note).toBe('Time added');
    return r.sup.slots.find(x => x.place === place)!.id;
}

describe('support tickets (cash, in person)', () => {
    it('a player makes a ticket for a rank at a time I\'m free, and sees it waiting', async () => {
        const adm = await admin(freshWorld());
        const place = 'Library ' + Math.random().toString(36).slice(2, 6);
        const slot = await freeAt(adm, place);
        const a = await account();
        const v = await api('support', { tok: a.tok });
        if (!v.ok) throw new Error(v.e);
        expect(v.v.slots.some(x => x.id === slot && x.place === place)).toBe(true);
        const t = await api('supTicket', { tok: a.tok, tier: 'lantern', slot, note: 'by the lockers' });
        if (!t.ok) throw new Error(t.e);
        expect(t.t).toMatchObject({ tier: 'lantern', cents: 500, status: 'open', for: '', note: 'by the lockers', slot: { id: slot, place } });
        const again = await api('support', { tok: a.tok });
        expect(again.ok && again.v.tickets[0]!.id).toBe(t.t.id);
        // and the admin sees it waiting
        const list = await sup(adm, { k: 'list' });
        expect(list.sup.tickets.find(x => x.id === t.t.id)).toMatchObject({ u: a.u, status: 'open' });
    });

    it('a rank you\'re close to costs the difference; one you have can\'t be asked for', async () => {
        const adm = await admin(freshWorld());
        const a = await account();
        await sup(adm, { k: 'add', u: a.u, c: 300, kind: 'once' });
        const slot = await freeAt(adm, 'Hall');
        const up = await api('supTicket', { tok: a.tok, tier: 'lantern', slot });
        expect(up.ok && up.t.cents).toBe(200);
        const have = await api('supTicket', { tok: a.tok, tier: 'sparkler', slot });
        expect(!have.ok && have.e).toMatch(/already a VIP/);
        const star = await api('supTicket', { tok: a.tok, tier: 'star', months: 2, slot });
        expect(star.ok && star.t).toMatchObject({ cents: 1000, months: 2 });
    });

    it('at most 3 can wait at once; cancelling one makes room', async () => {
        const slot = await freeAt(await admin(freshWorld()), 'Hall');
        const a = await account();
        const ids: number[] = [];
        for (const tier of ['sparkler', 'lantern', 'beacon'] as const) { const t = await api('supTicket', { tok: a.tok, tier, slot }); if (!t.ok) throw new Error(t.e); ids.push(t.t.id); }
        const four = await api('supTicket', { tok: a.tok, tier: 'star', slot });
        expect(!four.ok && four.e).toMatch(/3 tickets waiting/);
        const c = await api('supTicketSet', { tok: a.tok, id: ids[0]!, cancel: true });
        expect(c.ok && c.t).toMatchObject({ status: 'cancelled', why: 'You cancelled it' });
        expect((await api('supTicket', { tok: a.tok, tier: 'star', slot })).ok).toBe(true);
        // someone else's ticket isn't mine to touch
        const b = await account();
        const nope = await api('supTicketSet', { tok: b.tok, id: ids[1]!, cancel: true });
        expect(!nope.ok && nope.e).toMatch(/gone/);
    });

    it('marking a gift ticket paid gives the friend their rank, thanks the giver, moves the fund, and only counts once', async () => {
        const world = freshWorld();
        const giver = await account(), friend = await account();
        const [g] = await Client.join(world, { tok: giver.tok });
        const [f] = await Client.join(world, { tok: friend.tok });
        const adm = await admin(world);
        const slot = await freeAt(adm, 'Hall');
        const t = await api('supTicket', { tok: giver.tok, tier: 'sparkler', for: friend.u, anon: true, slot });
        if (!t.ok) throw new Error(t.e);
        expect(t.t).toMatchObject({ for: friend.u, anon: true, cents: 300 });
        const before = (await sup(adm, { k: 'list' })).sup.fund.raised;
        g.clear(); f.clear();

        const paid = await sup(adm, { k: 'tdone', id: t.t.id });
        expect(paid.note).toMatch(new RegExp(`Ticket #${t.t.id} paid: \\$3 from @${giver.u} for @${friend.u}`));
        expect(paid.sup.fund.raised).toBe(before + 300);
        expect(paid.sup.tickets.find(x => x.id === t.t.id)!.status).toBe('done');
        expect((await f.next('psup', m => m.id === f.id)).sup).toEqual({ r: 'sparkler' });
        expect((await f.next('sup', m => !!m.thx)).thx).toMatchObject({ k: 'gift', from: '' });   // a kind stranger
        expect((await g.next('sup', m => !!m.tk)).tk).toMatch(/is paid/);
        expect((await sup(adm, { k: 'tdone', id: t.t.id })).note).toMatch(/paid already/);

        // taking the record back puts the ticket back in the waiting list
        const log = paid.sup.log.find(l => l.note === `Ticket #${t.t.id}`)!;
        expect(log).toMatchObject({ src: 'cash', cents: 300 });
        const undone = await sup(adm, { k: 'undo', id: log.id });
        expect(undone.sup.tickets.find(x => x.id === t.t.id)!.status).toBe('open');
        expect(undone.sup.fund.raised).toBe(before);
    });

    it('a declined ticket tells its maker why', async () => {
        const world = freshWorld();
        const a = await account();
        const [me] = await Client.join(world, { tok: a.tok });
        const adm = await admin(world);
        const t = await api('supTicket', { tok: a.tok, tier: 'beacon', slot: await freeAt(adm, 'Hall') });
        if (!t.ok) throw new Error(t.e);
        me.clear();
        expect((await sup(adm, { k: 'tno', id: t.t.id, why: 'You never came by' })).note).toBe(`Ticket #${t.t.id} cancelled`);
        expect((await me.next('sup', m => !!m.tk)).tk).toBe(`Ticket #${t.t.id} was cancelled: You never came by`);
        const v = await api('support', { tok: a.tok });
        expect(v.ok && v.v.tickets[0]).toMatchObject({ status: 'cancelled', why: 'You never came by' });
        expect((await sup(adm, { k: 'tno', id: t.t.id })).note).toMatch(/isn't waiting/);
    });

    it('times that are over can\'t be picked; a time taken away leaves the ticket asking for another', async () => {
        const adm = await admin(freshWorld());
        const place = 'Gym ' + Math.random().toString(36).slice(2, 6);
        expect((await sup(adm, { k: 'slotadd', day: '2026-12-18', from: '12:30', to: '12:00', place, end: Date.now() + 60_000 })).note).toMatch(/after the start/);
        expect((await sup(adm, { k: 'slotadd', day: '2026-12-18', from: '12:00', to: '12:30', place, end: Date.now() - 1 })).note).toMatch(/passed/);
        expect((await sup(adm, { k: 'slotadd', day: '2026-12-18', from: '12:00', to: '12:30', place: '', end: Date.now() + 60_000 })).note).toMatch(/where/);
        const slot = await freeAt(adm, place);
        await freeAt(adm, place + ' too');   // another time stays up, so the taken one reads as passed
        const a = await account();
        const t = await api('supTicket', { tok: a.tok, tier: 'sparkler', slot });
        if (!t.ok) throw new Error(t.e);
        await sup(adm, { k: 'slotdel', id: slot });
        const v = await api('support', { tok: a.tok });
        expect(v.ok && v.v.tickets.find(x => x.id === t.t.id)!.slot).toBe(null);
        expect(v.ok && v.v.slots.some(x => x.id === slot)).toBe(false);
        const bad = await api('supTicketSet', { tok: a.tok, id: t.t.id, slot });
        expect(!bad.ok && bad.e).toMatch(/passed/);
    });

    it('always meets at one of my times: no ticket without one', async () => {
        await freeAt(await admin(freshWorld()), 'Hall');
        const a = await account();
        const none = await api('supTicket', { tok: a.tok, tier: 'sparkler' });
        expect(!none.ok && none.e).toMatch(/Pick one of the times/);
        const made = await api('supTicket', { tok: a.tok, tier: 'sparkler', slot: (await api('support', { tok: a.tok }) as { ok: true; v: { slots: { id: number }[] } }).v.slots[0]!.id });
        if (!made.ok) throw new Error(made.e);
        const clear = await api('supTicketSet', { tok: a.tok, id: made.t.id, slot: 0 });
        expect(!clear.ok && clear.e).toMatch(/Pick one of the times/);
    });

    it('needs an account whose username an admin approved', async () => {
        const guest = await api('supTicket', { tok: 'nope', tier: 'sparkler' });
        expect(guest.ok).toBe(false);
        const waiting = await account(undefined, true);
        const r = await api('supTicket', { tok: waiting.tok, tier: 'sparkler' });
        expect(!r.ok && r.e).toMatch(/waiting for a yes/);
    });
});

describe('supporter games', () => {
    it('everyone hears which games are locked when they join, and Wilds and Defense aren\'t', async () => {
        const [c] = await Client.join(freshWorld());
        const l = (await c.next('glock')).l;
        expect(l.wilds).toBeUndefined();
        expect(l.defense).toBeUndefined();
    });

    it('the games that started out locked are opened once, and an admin can still lock them again', async () => {
        const db = env.DB;
        // as the first version left them
        await db.batch([
            db.prepare(`INSERT INTO support_lock (g, lv) VALUES ('wilds', 1), ('defense', 2) ON CONFLICT (g) DO UPDATE SET lv = excluded.lv`),
            db.prepare(`DELETE FROM once_done WHERE k = 'openlocks'`),
        ]);
        await db.batch(SUPPORT_SCHEMA.map((q) => db.prepare(q)));
        expect(await gameLocksOf(db)).toEqual({});
        // an admin locks one again: it stays locked, the opening doesn't happen twice
        await setGameLock(db, 'defense', 2);
        await db.batch(SUPPORT_SCHEMA.map((q) => db.prepare(q)));
        expect(await gameLocksOf(db)).toEqual({ defense: 2 });
        await setGameLock(db, 'defense', 0);
    });

    it('a locked game turns away ranks below it, lets its rank in, and opens again when unlocked', async () => {
        const world = freshWorld();
        const adm = await admin(world);
        const a = await account();
        const [me] = await Client.join(world, { tok: a.tok });
        const [guest] = await Client.join(world);
        try {
            const r = await sup(adm, { k: 'lock', g: 'soccer', lv: 3 });
            expect(r.note).toBe('Wobbly Soccer is now for MVP and up');
            expect((await guest.next('glock', m => m.l.soccer === 3)).l.soccer).toBe(3);

            // a guest and a VIP+ are both below MVP
            guest.send({ t: 'rjoin', g: 'soccer' });
            expect((await guest.next('rerr')).e).toBe('Wobbly Soccer is for MVP and up. See Supporters in the menu');
            await sup(adm, { k: 'add', u: a.u, c: 500, kind: 'once' });
            await me.next('psup', m => m.id === me.id);
            me.send({ t: 'rjoin', g: 'soccer' });
            expect((await me.next('rerr')).e).toMatch(/for MVP and up/);

            // another $5 makes them an MVP: in they go
            await sup(adm, { k: 'add', u: a.u, c: 500, kind: 'once' });
            await me.next('psup', m => m.id === me.id && m.sup?.r === 'beacon');
            me.send({ t: 'rjoin', g: 'soccer' });
            expect((await me.next('room')).r).toBeTruthy();

            // opened again: anyone can play
            expect((await sup(adm, { k: 'lock', g: 'soccer', lv: 0 })).note).toBe('Wobbly Soccer is open to everyone');
            expect((await guest.next('glock', m => m.l.soccer === undefined)).l.soccer).toBeUndefined();
            guest.clear();
            guest.send({ t: 'rjoin', g: 'soccer' });
            expect((await guest.next('room')).r).toBeTruthy();
        } finally {
            await sup(adm, { k: 'lock', g: 'soccer', lv: 0 });
        }
    });

    it('only a game that\'s on can be locked', async () => {
        const adm = await admin(freshWorld());
        expect((await sup(adm, { k: 'lock', g: 'nope', lv: 2 })).note).toBe('Pick a game');
    });
});

describe('Wobble Premium: the daily present', () => {
    it('is for supporters, opens once a day, and gives an avatar item they didn\'t have', async () => {
        const adm = await admin(freshWorld());
        const a = await account();
        const no = await api('supGift', { tok: a.tok, open: true });
        expect(!no.ok && no.e).toMatch(/for supporters/);

        await sup(adm, { k: 'add', u: a.u, c: 300, kind: 'once' });
        const v = await api('supGift', { tok: a.tok });
        expect(v.ok && v.v).toMatchObject({ ready: true, streak: 0, total: 0 });

        const before = await api('me', { tok: a.tok });
        if (!before.ok) throw new Error(before.e);
        const got = await api('supGift', { tok: a.tok, open: true });
        if (!got.ok) throw new Error(got.e);
        expect(typeof got.item).toBe('string');
        expect(got.acct!.owned).toContain(got.item);
        // never Wobux: the server's money stays out of it
        expect(got.acct!.wobux).toBe(before.acct.wobux);
        expect(before.acct.owned).not.toContain(got.item);
        expect(got.v).toMatchObject({ ready: false, streak: 1, total: 1 });
        expect(got.v.next).toBeGreaterThan(0);

        const twice = await api('supGift', { tok: a.tok, open: true });
        expect(!twice.ok && twice.e).toMatch(/already/);
        const after = await api('supGift', { tok: a.tok });
        expect(after.ok && after.v).toMatchObject({ ready: false, total: 1 });
    });

    it('needs an account', async () => {
        const r = await api('supGift', { tok: 'nope', open: true });
        expect(r.ok).toBe(false);
    });
});
