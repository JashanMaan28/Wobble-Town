import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { BOARD_WINS, TABLE_DAY_CAP } from '../shared/casino/bank';
import { api, freshUser } from './testkit';

/** a new account holding `wobux` Wobux */
async function player(wobux: number): Promise<{ tok: string; lu: string }> {
    const u = freshUser('cz');
    const s = await api('signup', { u, p: 'secret123' });
    if (!s.ok) throw new Error(s.e);
    const lu = u.toLowerCase();
    if (wobux) await env.DB.prepare('INSERT INTO wallet (lu, wobux) VALUES (?, ?)').bind(lu, wobux).run();
    return { tok: s.tok, lu };
}
async function view(tok: string) {
    const r = await api('cz', { tok });
    if (!r.ok) throw new Error(r.e);
    return r.v;
}

describe('casino credits', () => {
    it('guests can\'t play', async () => {
        const r = await api('cz', { tok: 'nope' });
        expect(r.ok).toBe(false);
    });

    it('swaps whole Wobux for credits and back', async () => {
        const p = await player(50);
        const a = await api('czx', { tok: p.tok, dir: 'in', n: 20 });
        expect(a.ok && a.v).toMatchObject({ wobux: 30, credits: 2000 });
        // not more than I have, and not part of a Wobux
        expect((await api('czx', { tok: p.tok, dir: 'in', n: 31 })).ok).toBe(false);
        expect((await api('czx', { tok: p.tok, dir: 'in', n: 1.5 })).ok).toBe(false);
        expect((await api('czx', { tok: p.tok, dir: 'out', n: 21 })).ok).toBe(false);
        const b = await api('czx', { tok: p.tok, dir: 'out', n: 5 });
        expect(b.ok && b.v).toMatchObject({ wobux: 35, credits: 1500 });
        // nothing changed by the refused ones
        expect(await view(p.tok)).toMatchObject({ wobux: 35, credits: 1500 });
    });

    it('rolls the slots on the server and keeps the books straight', async () => {
        const p = await player(10);
        await api('czx', { tok: p.tok, dir: 'in', n: 10 });
        let credits = 1000;
        for (let i = 0; i < 20; i++) {
            const r = await api('czslot', { tok: p.tok, m: 3, bet: 7 });
            if (!r.ok) throw new Error(r.e);
            expect(r.stops).toHaveLength(3);
            credits += r.pay - 7;
            expect(r.v.credits).toBe(credits);
        }
        expect((await api('czslot', { tok: p.tok, m: 3, bet: credits + 1 })).ok).toBe(false);
        expect((await api('czslot', { tok: p.tok, m: 3, bet: 0 })).ok).toBe(false);
    });

    it('drops Plinko balls on the server', async () => {
        const p = await player(5);
        await api('czx', { tok: p.tok, dir: 'in', n: 5 });
        const r = await api('czplinko', { tok: p.tok, risk: 'mid', bet: 10, n: 4 });
        if (!r.ok) throw new Error(r.e);
        expect(r.drops).toHaveLength(4);
        for (const d of r.drops) { expect(d.path).toHaveLength(12); expect(d.bin).toBe(d.path.reduce((a, b) => a + b, 0)); }
        expect(r.v.credits).toBe(500 - 40 + r.drops.reduce((a, d) => a + d.pay, 0));
        expect((await api('czplinko', { tok: p.tok, risk: 'nope' as 'mid', bet: 10, n: 1 })).ok).toBe(false);
    });

    it('a table holds my credits; a stack a browser names is never paid (the server deals: tables.test.ts)', async () => {
        const p = await player(100);
        await api('czx', { tok: p.tok, dir: 'in', n: 100 });
        const s = await api('czsit', { tok: p.tok, g: 'blackjack' });
        expect(s.ok && s.v).toMatchObject({ credits: 0, table: 'blackjack', esc: 10000 });
        // no machines while seated
        expect((await api('czslot', { tok: p.tok, m: 0, bet: 1 })).ok).toBe(false);
        // the wrong table changes nothing
        const wrong = await api('czstand', { tok: p.tok, g: 'poker', stack: 99999 } as never);
        expect(wrong.ok && wrong.back).toBe(0);
        // a made-up stack sent along is ignored: never dealt in, I get back what I sat down with
        const up = await api('czstand', { tok: p.tok, g: 'blackjack', stack: 1e12 } as never);
        expect(up.ok && up.back).toBe(10000);
        expect(up.ok && up.v).toMatchObject({ credits: 10000, table: null, capLeft: TABLE_DAY_CAP });
        // standing up twice pays once
        const twice = await api('czstand', { tok: p.tok, g: 'blackjack' });
        expect(twice.ok && twice.back).toBe(0);
    });

    it('a page closed at a table the World lost pays back the last stack the World kept', async () => {
        const p = await player(10);
        await api('czx', { tok: p.tok, dir: 'in', n: 10 });
        await api('czsit', { tok: p.tok, g: 'poker' });
        // what the World writes every few seconds while dealing (keepStack)
        await env.DB.prepare('UPDATE casino SET last = 640 WHERE lu = ?').bind(p.lu).run();
        expect(await view(p.tok)).toMatchObject({ credits: 0, table: 'poker' });
        const r = await api('cz', { tok: p.tok, settle: true });
        expect(r.ok && r.v).toMatchObject({ credits: 640, table: null });
    });

    it('the board above the cashier keeps today\'s totals and biggest wins', async () => {
        const board = async () => { const r = await api('casinoboard', {}); if (!r.ok) throw new Error(r.e); return r.b; };
        const before = await board();
        const p = await player(100);
        await api('czx', { tok: p.tok, dir: 'in', n: 100 });
        let won = 0, lost = 0, best = 0;
        for (let i = 0; i < 25; i++) {
            const r = await api('czslot', { tok: p.tok, m: 1, bet: 20 });
            if (!r.ok) throw new Error(r.e);
            const net = r.pay - 20;
            if (net > 0) won += net; else lost -= net;
            best = Math.max(best, net);
        }
        // a sitting that loses: sat with 10, the World kept 4, a new page pays it back
        await api('czsit', { tok: p.tok, g: 'roulette' });
        const esc = (await view(p.tok)).esc;
        await env.DB.prepare('UPDATE casino SET last = ? WHERE lu = ?').bind(esc - 400, p.lu).run();
        await api('cz', { tok: p.tok, settle: true });
        lost += 400;
        const after = await board();
        expect(after.day).toBe(before.day);
        expect(after.plays - before.plays).toBe(26);
        expect(after.won - before.won).toBe(won);
        expect(after.lost - before.lost).toBe(lost);
        expect(after.wins.length).toBeLessThanOrEqual(BOARD_WINS);
        for (let i = 1; i < after.wins.length; i++) expect(after.wins[i - 1]!.amt).toBeGreaterThanOrEqual(after.wins[i]!.amt);
        // a big enough win makes the list, under its name (once approved) or none
        const top = after.wins.find((w) => w.amt === best && w.g === 'slots');
        if (best > 0 && (before.wins.length < BOARD_WINS || best > before.wins.at(-1)!.amt)) expect(top).toBeTruthy();
        // only the top few are kept, and only today's
        const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM casino_wins').first<{ n: number }>();
        expect(n!.n).toBeLessThanOrEqual(BOARD_WINS);
    });
});
