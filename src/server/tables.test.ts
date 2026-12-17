// The casino's tables, dealt by the server (tables.ts): seated with the credits the casino holds (never what a browser
// says), stacks moved only by the dealer, paid out by the server, one seat per account.

import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import type { S2C } from '../shared/protocol';
import { api, Client, freshUser, sleep } from './testkit';

type Tbl = Extract<S2C, { t: 'tbl' }>;
/** the API's calls to the World go to this one */
const W = 'world';

async function player(wobux: number): Promise<{ u: string; tok: string }> {
    const u = freshUser('tb');
    const s = await api('signup', { u, p: 'secret123' });
    if (!s.ok) throw new Error(s.e);
    await env.DB.prepare('INSERT INTO wallet (lu, wobux) VALUES (?, ?)').bind(u.toLowerCase(), wobux).run();
    await env.DB.prepare('INSERT INTO casino (lu, credits) VALUES (?1, ?2) ON CONFLICT (lu) DO UPDATE SET credits = credits + ?2').bind(u.toLowerCase(), wobux * 100).run();
    return { u, tok: s.tok };
}

/** into table g's room (starting it if nobody has) */
async function atTable(g: 'roulette' | 'poker' | 'blackjack', tok: string, start: boolean): Promise<Client> {
    const [c] = await Client.join(W, { tok });
    c.send({ t: 'rjoin', g });
    await c.next('room', (m) => !!m.r);
    if (start) { c.send({ t: 'rstart', roster: [] }); await c.next('rstart'); }
    return c;
}
const pubOf = async (c: Client, ok: (s: Record<string, unknown>) => boolean = () => true): Promise<Record<string, unknown>> =>
    (await c.next('tbl', (m) => m.k === 'pub' && ok(m.s as Record<string, unknown>), 4000)).s as Record<string, unknown>;
const balOf = async (c: Client, c0?: number): Promise<number> => (await c.next('tbl', (m) => m.k === 'bal' && (c0 === undefined || m.c === c0), 4000) as Tbl).c!;
const mySeat = (s: Record<string, unknown>, id: string): { stack: number } | undefined =>
    (s.seats as ({ id: string; stack: number } | null)[]).find((x) => x?.id === id) ?? undefined;

describe('casino tables dealt by the server', () => {
    it('seats me with the credits the casino holds, not what my browser claims, and moves them with my bets', async () => {
        const p = await player(100);
        expect((await api('czsit', { tok: p.tok, g: 'roulette' })).ok).toBe(true);
        const c = await atTable('roulette', p.tok, true);
        // a browser saying it has a billion is seated with its 10,000 cents
        c.send({ t: 'tbl', k: 'hi', d: { w: 1e11, want: 0, nm: 'liar' } });
        expect(await balOf(c)).toBe(10000);
        const s = await pubOf(c, (x) => !!mySeat(x, c.id));
        expect(mySeat(s, c.id)!.stack).toBe(10000);
        // a bet comes off the credits the server holds; taking it back puts it on again
        c.send({ t: 'tbl', k: 'act', d: { a: 'put', b: { red: 500 } } });
        expect(await balOf(c, 9500)).toBe(9500);
        c.send({ t: 'tbl', k: 'act', d: { a: 'take', k: 'red' } });
        expect(await balOf(c, 10000)).toBe(10000);
        // a new page doesn't pay out a table I'm still playing at
        const mid = await api('cz', { tok: p.tok, settle: true });
        expect(mid.ok && mid.v).toMatchObject({ table: 'roulette', credits: 0 });
        // standing up pays what the server holds: a bet left on the layout is lost
        c.send({ t: 'tbl', k: 'act', d: { a: 'put', b: { black: 300 } } });
        await balOf(c, 9700);
        const up = await api('czstand', { tok: p.tok, g: 'roulette' });
        expect(up.ok && up.back).toBe(9700);
        expect(up.ok && up.v).toMatchObject({ credits: 9700, table: null });
        // and only once
        expect(await api('czstand', { tok: p.tok, g: 'roulette' })).toMatchObject({ ok: true, back: 0 });
        c.close();
    });

    it('poker: an all-in buy-in is what I sat down with, and a rebuy can only spend what the server holds', async () => {
        const p = await player(50);
        await api('czsit', { tok: p.tok, g: 'poker' });
        const c = await atTable('poker', p.tok, true);
        c.send({ t: 'tbl', k: 'hi', d: { w: 1e9, want: 0, buy: 0, nm: 'shark' } });
        const s = await pubOf(c, (x) => !!mySeat(x, c.id));
        expect(mySeat(s, c.id)!.stack).toBe(5000);
        c.send({ t: 'tbl', k: 'act', d: { k: 'rebuy', w: 1e9 } });   // not busted: nothing happens
        await c.none('tbl', 300).catch(() => {});
        c.close();
        // leaving the room (here: the connection) pays out what's held
        for (let i = 0; i < 40; i++) { const v = await api('cz', { tok: p.tok }); if (v.ok && !v.v.table) break; await sleep(100); }
        const after = await api('cz', { tok: p.tok });
        expect(after.ok && after.v).toMatchObject({ table: null, credits: 5000 });
    });

    it('reading my credits between sitting down and the table seating me leaves them on the table', async () => {
        const p = await player(40);
        // in the room first (a drop-in or the host), then the cashier puts my credits on the table
        const c = await atTable('blackjack', p.tok, true);
        expect((await api('czsit', { tok: p.tok, g: 'blackjack' })).ok).toBe(true);
        // an account change on the page reads my credits (with settle) before the table has my hello: no payback
        const mid = await api('cz', { tok: p.tok, settle: true });
        expect(mid.ok && mid.v).toMatchObject({ table: 'blackjack', credits: 0 });
        // so the table seats me with them, and a lost bet stays lost
        c.send({ t: 'tbl', k: 'hi', d: { w: 1e9, want: 0 } });
        expect(await balOf(c, 4000)).toBe(4000);
        c.send({ t: 'tbl', k: 'act', d: { k: 'bet', c: 1500 } });
        expect(await balOf(c, 2500)).toBe(2500);
        const up = await api('czstand', { tok: p.tok, g: 'blackjack' });
        expect(up.ok && up.v).toMatchObject({ credits: 2500, table: null });
        c.close();
    });

    it('only people seated through the cashier play; one seat per account; watchers and guests only look', async () => {
        const p = await player(20);
        // never sat down at the cashier: the table won't seat me
        const c = await atTable('blackjack', p.tok, true);
        c.send({ t: 'tbl', k: 'hi', d: { w: 2000, want: 1 } });
        const why = await c.next('tbl', (m) => m.k === 'priv', 4000);
        expect(why.d).toEqual({ err: 'not-seated' });
        // a guest in the room gets nothing to sit with either
        const [g] = await Client.join(W, {});
        g.send({ t: 'rjoin', g: 'blackjack' });
        await g.next('room', (m) => !!m.r);
        g.send({ t: 'tbl', k: 'hi', d: { w: 1e9 } });
        await g.none('tbl', 300).catch(() => {});
        expect(g.msgs.some((m) => m.t === 'tbl' && m.k === 'bal')).toBe(false);
        c.close(); g.close();
    });
});

describe('an admin rigging a table', () => {
    it('lands the next roulette spin on the admin\'s number, and only admins can', async () => {
        const p = await player(100);
        expect((await api('czsit', { tok: p.tok, g: 'roulette' })).ok).toBe(true);
        const c = await atTable('roulette', p.tok, true);
        c.send({ t: 'tbl', k: 'hi', d: { want: 0, nm: 'p' } });
        await balOf(c);
        // not an admin: nothing happens
        c.send({ t: 'a', a: 'casino', g: 'roulette', n: 3 });
        await c.none('admin', 200);
        const [adm] = await Client.join(W);
        adm.send({ t: 'alogin', pw: 'test-admin-pw' });
        await adm.next('admin', (m) => m.ok);
        const note = async (args: Record<string, unknown>) => { adm.send({ t: 'a', a: 'casino', ...args }); return (await adm.next('admin', (m) => !!m.note)).note; };
        expect(await note({ g: 'darts', n: 1 })).toBe('No such table');
        expect(await note({ g: 'blackjack', dealer: 'bust' })).toBe('Nobody is playing at that table right now');
        expect(await note({ g: 'roulette', n: 99 })).toBe('Pick a number from 0 to 36');
        expect(await note({ g: 'roulette', n: 17 })).toBe('Roulette: the next spin lands on 17');
        c.send({ t: 'tbl', k: 'act', d: { a: 'put', b: { red: 500 } } });
        c.send({ t: 'tbl', k: 'act', d: { a: 'go' } });
        const s = await pubOf(c, (x) => x.ph === 'spin');
        expect((s.sp as { n: number }).n).toBe(17);
        await api('czstand', { tok: p.tok, g: 'roulette' });
        c.close(); adm.close();
    });
});

describe('an admin rigging the machines', () => {
    it('rigs one player\'s next slot spins and Plinko balls, used up as they play, and gives them back on a failed play', async () => {
        const p = await player(100);
        const [adm] = await Client.join(W);
        adm.send({ t: 'alogin', pw: 'test-admin-pw' });
        await adm.next('admin', (m) => m.ok);
        const note = async (args: Record<string, unknown>) => { adm.send({ t: 'a', a: 'casino', ...args }); return (await adm.next('admin', (m) => !!m.note)).note; };
        expect(await note({ g: 'slots', u: 'nobody_xx_here', sym: 'seven' })).toBe('No account called that');
        expect(await note({ g: 'slots', u: p.u, sym: 'pear' })).toBe('Pick a symbol, or lose');
        expect(await note({ g: 'slots', u: p.u, sym: 'seven', n: 2 })).toBe(`Slots: ${p.u}'s next 2 spins land three Lucky 7`);
        for (let k = 0; k < 2; k++) {
            const r = await api('czslot', { tok: p.tok, m: 0, bet: 10 });
            expect(r.ok && r.pay).toBe(10 * 300);
        }
        // used up: back to luck (a seven jackpot twice more in a row would be one in millions)
        const after = await Promise.all([1, 2, 3].map(() => api('czslot', { tok: p.tok, m: 0, bet: 1 })));
        expect(after.filter((r) => r.ok && r.pay === 300).length).toBeLessThan(3);
        // Plinko: three balls, two rigged into the edge bin
        expect(await note({ g: 'plinko', u: p.u, bin: 12, n: 2 })).toBe(`Plinko: ${p.u}'s next 2 balls land in bin 12`);
        const d = await api('czplinko', { tok: p.tok, risk: 'low', bet: 10, n: 3 });
        expect(d.ok && d.drops.slice(0, 2).map((x) => x.bin)).toEqual([12, 12]);
        // a play that fails (more than they have) doesn't use the rig up
        expect(await note({ g: 'plinko', u: p.u, bin: 0, n: 1 })).toMatch(/^Plinko: /);
        expect((await api('czplinko', { tok: p.tok, risk: 'low', bet: 100_000, n: 1 })).ok).toBe(false);
        const ok = await api('czplinko', { tok: p.tok, risk: 'low', bet: 1, n: 1 });
        expect(ok.ok && ok.drops[0]!.bin).toBe(0);
        expect(await note({ g: 'slots', u: p.u, clear: true })).toBe(`Slots: back to luck for ${p.u}`);
        adm.close();
    });
});
