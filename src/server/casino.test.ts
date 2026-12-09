import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { TABLE_DAY_CAP } from '../shared/casino/bank';
import { api } from './testkit';

let n = 0;
/** a new account holding `wobux` Wobux */
async function player(wobux: number): Promise<{ tok: string; lu: string }> {
    const u = 'cz' + Date.now().toString(36).slice(-6) + (n++);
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

    it('a table holds my credits and pays back what I stand up with, within the cap', async () => {
        const p = await player(100);
        await api('czx', { tok: p.tok, dir: 'in', n: 100 });
        const s = await api('czsit', { tok: p.tok, g: 'blackjack' });
        expect(s.ok && s.v).toMatchObject({ credits: 0, table: 'blackjack', esc: 10000 });
        // no machines while seated
        expect((await api('czslot', { tok: p.tok, m: 0, bet: 1 })).ok).toBe(false);
        // the wrong table changes nothing
        const wrong = await api('czstand', { tok: p.tok, g: 'poker', stack: 99999 });
        expect(wrong.ok && wrong.back).toBe(0);
        const up = await api('czstand', { tok: p.tok, g: 'blackjack', stack: 12345 });
        expect(up.ok && up.back).toBe(12345);
        expect(up.ok && up.v).toMatchObject({ credits: 12345, table: null, capLeft: TABLE_DAY_CAP - 2345 });
        // standing up twice pays once
        const twice = await api('czstand', { tok: p.tok, g: 'blackjack', stack: 12345 });
        expect(twice.ok && twice.back).toBe(0);
        // a made-up stack is cut to the day's cap
        await api('czsit', { tok: p.tok, g: 'roulette' });
        const greedy = await api('czstand', { tok: p.tok, g: 'roulette', stack: 1e12 });
        expect(greedy.ok && greedy.back).toBe(12345 + TABLE_DAY_CAP - 2345);
    });

    it('a page closed at the table pays back the last stack it reported', async () => {
        const p = await player(10);
        await api('czx', { tok: p.tok, dir: 'in', n: 10 });
        await api('czsit', { tok: p.tok, g: 'poker' });
        await api('cztick', { tok: p.tok, g: 'poker', stack: 640 });
        expect(await view(p.tok)).toMatchObject({ credits: 0, table: 'poker' });
        const r = await api('cz', { tok: p.tok, settle: true });
        expect(r.ok && r.v).toMatchObject({ credits: 640, table: null });
    });
});
