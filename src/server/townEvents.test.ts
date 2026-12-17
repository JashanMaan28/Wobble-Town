import { describe, expect, it } from 'vitest';
import { Client, account, api, approveName, freshWorld, sleep } from './testkit';
import { encodeMove } from '../shared/townMove';
import { countdownText, eventClock, rainCoins } from '../shared/townEvents';
import { JOB_SPOTS } from '../shared/jobs';

/** open ground somewhere in town, where shared/jobs.ts townSpot drops coins: a plaza path, the ring road's sidewalk, or by a landmark */
function onTownGround(x: number, z: number): boolean {
    const dx = x - 28, dz = z - 130, d = Math.hypot(dx, dz);
    return (d >= 33 && d <= 77 && Math.min(Math.abs(dx), Math.abs(dz)) <= 2.6) || (d >= 109.4 && d <= 114.6)
        || JOB_SPOTS.courier.some((s) => Math.hypot(x - s.x, z - s.z) <= s.r + 0.1);
}

/** an admin connection in a world (the password) */
async function admin(world: string): Promise<Client> {
    const [adm] = await Client.join(world);
    adm.send({ t: 'alogin', pw: 'test-admin-pw' });
    expect((await adm.next('admin')).ok).toBe(true);
    adm.clear();
    return adm;
}
/** an admin action, and the admin's answer to it */
async function act(adm: Client, a: string, args: Record<string, unknown> = {}) {
    adm.send({ t: 'a', a, ...args });
    return adm.next('admin', (m) => m.note !== undefined && (m.note !== '' || !!m.tev));
}
/** stand somewhere in town */
const standAt = (c: Client, x: number, z: number): void => {
    c.move([...encodeMove({ samples: [{ dt: 0, x, y: 0.5, z, yaw: 0, st: 'idle' }], veh: 0, seat: 0, spd: 0 })], true);
};
const wobux = async (tok: string): Promise<number> => { const r = await api('me', { tok }); if (!r.ok) throw new Error(r.e); return r.acct.wobux ?? 0; };

describe('the server owners', () => {
    it('are admin as soon as they log in, but only once their username is approved', async () => {
        const world = freshWorld();
        const a = await account('the_goat_jashan', true);   // the name is still waiting for review
        const [early] = await Client.join(world, { tok: a.tok });
        await early.none('admin', 300);
        early.close();
        await approveName(a.u);
        const [me] = await Client.join(world, { tok: a.tok });
        const m = await me.next('admin');
        expect(m).toMatchObject({ ok: true, auto: true });
        // and an ordinary account isn't
        const b = await account();
        const [other] = await Client.join(world, { tok: b.tok });
        await other.none('admin', 300);
    });
});

describe('town events', () => {
    it('an admin adds, changes and deletes one; everyone hears, and a newcomer gets them on joining', async () => {
        const world = freshWorld();
        const adm = await admin(world);
        const [watch] = await Client.join(world);
        const end = Date.now() + 2 * 86_400_000;
        const add = await act(adm, 'tev', { k: 'save', title: '  Double   Wobux  Weekend ', desc: 'Every game pays double!', end });
        expect(add.note).toBe('Added “Double Wobux Weekend”');
        const ev = add.tev!.find((e) => e.title === 'Double Wobux Weekend')!;
        expect(ev).toMatchObject({ desc: 'Every game pays double!', end });
        expect((await watch.next('tevs', (m) => m.l.some((e) => e.id === ev.id))).l[0]!.title).toBe('Double Wobux Weekend');

        const [late] = await Client.join(world);
        expect((await late.next('tevs')).l.map((e) => e.id)).toContain(ev.id);

        const edit = await act(adm, 'tev', { k: 'save', id: ev.id, title: 'Triple Wobux', desc: '', end, start: Date.now() + 86_400_000 });
        expect(edit.note).toBe('Saved “Triple Wobux”');
        expect(edit.tev!.find((e) => e.id === ev.id)!.start).toBeGreaterThan(Date.now());

        const del = await act(adm, 'tev', { k: 'del', id: ev.id });
        expect(del.note).toBe('Event deleted');
        expect((await watch.next('tevs', (m) => !m.l.some((e) => e.id === ev.id))).l.some((e) => e.id === ev.id)).toBe(false);
    });

    it('needs a title, and an end after now and after its start', async () => {
        const adm = await admin(freshWorld());
        expect((await act(adm, 'tev', { k: 'save', title: '', end: Date.now() + 60_000 })).note).toBe('Give the event a title');
        expect((await act(adm, 'tev', { k: 'save', title: 'Old', end: Date.now() - 1 })).note).toBe('Pick when it ends, after now');
        expect((await act(adm, 'tev', { k: 'save', title: 'Back to front', start: Date.now() + 120_000, end: Date.now() + 60_000 })).note).toBe('It has to start before it ends');
    });

    it('count down in words', () => {
        expect(countdownText(2 * 86_400_000 + 3 * 3_600_000 + 60_000)).toBe('2 days, 3 hours, 1 minute');
        expect(countdownText(5_000)).toBe('1 minute');
        expect(countdownText(3_600_000)).toBe('1 hour');
        const e = { id: 1, title: 't', desc: '', start: 1000, end: 1000 + 3_600_000 };
        expect(eventClock(e, 0)).toBe('Starts in 1 minute');
        expect(eventClock(e, 1000)).toBe('Ends in 1 hour');
        expect(eventClock(e, e.end)).toBe('');
    });
});

describe('Wobux for everyone', () => {
    it('pays everyone online with an account, once each, and not guests', async () => {
        const world = freshWorld();
        const adm = await admin(world);
        const a = await account(), b = await account();
        const [a1] = await Client.join(world, { tok: a.tok });
        const [a2] = await Client.join(world, { tok: a.tok });   // the same account in a second tab
        const [b1] = await Client.join(world, { tok: b.tok });
        const [guest] = await Client.join(world);
        const before = await wobux(a.tok);
        const r = await act(adm, 'payall', { n: 25 });
        expect(r.note).toBe('Paid 25 Wobux to 2 players');
        expect(await a1.next('wbx')).toMatchObject({ n: 25, w: before + 25, why: 'pay' });
        expect((await a2.next('wbx')).n).toBe(25);
        expect((await b1.next('wbx')).n).toBe(25);
        await guest.none('wbx');
        expect(await wobux(a.tok)).toBe(before + 25);
        expect((await act(adm, 'payall', { n: 0 })).note).toMatch(/Pay 1 to/);
    });

    it('a Wobux rain drops coins near players and all over town; walking into one pays it, once, and never to a guest or from far away', async () => {
        const world = freshWorld();
        const adm = await admin(world);
        const a = await account();
        const [me] = await Client.join(world, { tok: a.tok });
        const [guest] = await Client.join(world);
        standAt(me, 0, 0); standAt(guest, 0, 0);
        await sleep(100);
        const before = await wobux(a.tok);
        try {
            const r = await act(adm, 'rain', { total: 20, secs: 15 });
            expect(r.note).toBe('Wobux rain! 20 Wobux over 15 seconds');
            expect((await me.next('rain')).r).toMatchObject({ total: 20 });
            const c = (await me.next('coin')).c[0]!;
            expect(c.v).toBe(1);
            // around one of us (both stand at 0, 0), or on open ground anywhere in town
            expect(Math.hypot(c.x, c.z) <= 17.5 || onTownGround(c.x, c.z), `${c.x}, ${c.z}`).toBe(true);
            await sleep(350);
            // too far away: nothing
            standAt(me, c.x + 50, c.z);
            await sleep(100);
            me.send({ t: 'coin', id: c.id });
            await me.none('coinx', 300);
            // a guest can't keep it
            standAt(guest, c.x, c.z);
            await sleep(100);
            guest.send({ t: 'coin', id: c.id });
            expect((await guest.next('rerr')).e).toBe('Make an account to keep Wobux');
            // walking into it: mine
            standAt(me, c.x + 1, c.z);
            await sleep(100);
            me.send({ t: 'coin', id: c.id });
            me.send({ t: 'coin', id: c.id });   // twice: paid once
            expect(await me.next('coinx', (m) => m.id === c.id)).toMatchObject({ by: me.id });
            expect(await me.next('wbx')).toMatchObject({ n: 1, w: before + 1, why: 'coin' });
            await me.none('wbx', 300);
            expect((await guest.next('coinx', (m) => m.id === c.id)).by).toBe(me.id);
            expect((await act(adm, 'rain', { total: 20, secs: 15 })).note).toBe('A rain is already falling · stop it first');
        } finally {
            expect((await act(adm, 'rain', { stop: true })).note).toBe('The rain stopped');
        }
        expect((await me.next('rain', (m) => m.r === null)).r).toBeNull();
        expect(await wobux(a.tok)).toBe(before + 1);
    });

    it('splits a rain into coins that add up to exactly its total', () => {
        for (const [total, secs] of [[10, 15], [500, 120], [100_000, 900], [37, 600]] as const) {
            const c = rainCoins(total, secs);
            expect(c.reduce((s, v) => s + v, 0)).toBe(total);
            expect(c.length).toBeLessThanOrEqual(Math.min(total, secs * 2, 1500));
            expect(Math.min(...c)).toBeGreaterThanOrEqual(1);
        }
    });

    it('checks what an admin asks for', async () => {
        const adm = await admin(freshWorld());
        expect((await act(adm, 'rain', { total: 5, secs: 60 })).note).toMatch(/Drop 10 to/);
        expect((await act(adm, 'rain', { total: 100, secs: 5 })).note).toMatch(/Make it last 15 seconds/);
        expect((await act(adm, 'rain', { stop: true })).note).toBe('There\'s no rain going on');
    });
});
