import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { BOARD_WINS, CASHOUT_DAY, TABLE_DAY_CAP } from '../shared/casino/bank';
import { payOf } from '../shared/casino/mines';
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
/** give an account chips (cents), the way a job does */
async function chips(lu: string, cents: number): Promise<void> {
    await env.DB.prepare('INSERT INTO casino (lu, credits) VALUES (?1, ?2) ON CONFLICT (lu) DO UPDATE SET credits = credits + ?2').bind(lu, cents).run();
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

    it('chips can\'t be bought; whole chips cash out into Wobux, 10 GC each, a few a day', async () => {
        const p = await player(50);
        const buy = await api('czx', { tok: p.tok, dir: 'in', n: 20 });
        expect(!buy.ok && buy.e).toMatch(/can't be bought/);
        expect(await view(p.tok)).toMatchObject({ wobux: 50, credits: 0, outLeft: CASHOUT_DAY });

        await chips(p.lu, 100_000);   // GC 1,000
        // not part of a Wobux, not more than I have
        expect((await api('czx', { tok: p.tok, dir: 'out', n: 1.5 })).ok).toBe(false);
        const b = await api('czx', { tok: p.tok, dir: 'out', n: 5 });
        expect(b.ok && b.v).toMatchObject({ wobux: 55, credits: 95_000, outLeft: CASHOUT_DAY - 5 });
        // the day's limit: no more than CASHOUT_DAY Wobux, all told
        const over = await api('czx', { tok: p.tok, dir: 'out', n: CASHOUT_DAY });
        expect(!over.ok && over.e).toMatch(/more Wobux today/);
        const rest = await api('czx', { tok: p.tok, dir: 'out', n: CASHOUT_DAY - 5 });
        expect(rest.ok && rest.v).toMatchObject({ wobux: 50 + CASHOUT_DAY, outLeft: 0 });
        const done = await api('czx', { tok: p.tok, dir: 'out', n: 1 });
        expect(!done.ok && done.e).toMatch(/Come back tomorrow/);
        expect(await view(p.tok)).toMatchObject({ wobux: 50 + CASHOUT_DAY, credits: 100_000 - CASHOUT_DAY * 1000 });
    });

    it('cash-out needs the chips', async () => {
        const p = await player(0);
        await chips(p.lu, 1500);   // GC 15: one Wobux's worth and a bit
        const two = await api('czx', { tok: p.tok, dir: 'out', n: 2 });
        expect(!two.ok && two.e).toBe('Not enough chips');
        expect(await view(p.tok)).toMatchObject({ wobux: 0, credits: 1500, outLeft: CASHOUT_DAY });
    });

    it('rolls the slots on the server and keeps the books straight', async () => {
        const p = await player(10);
        await chips(p.lu, 10 * 100);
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
        await chips(p.lu, 5 * 100);
        const r = await api('czplinko', { tok: p.tok, risk: 'mid', bet: 10, n: 4 });
        if (!r.ok) throw new Error(r.e);
        expect(r.drops).toHaveLength(4);
        for (const d of r.drops) { expect(d.path).toHaveLength(12); expect(d.bin).toBe(d.path.reduce((a, b) => a + b, 0)); }
        expect(r.v.credits).toBe(500 - 40 + r.drops.reduce((a, d) => a + d.pay, 0));
        expect((await api('czplinko', { tok: p.tok, risk: 'nope' as 'mid', bet: 10, n: 1 })).ok).toBe(false);
    });

    it('a table holds my credits; a stack a browser names is never paid (the server deals: tables.test.ts)', async () => {
        const p = await player(100);
        await chips(p.lu, 100 * 100);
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
        await chips(p.lu, 10 * 100);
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
        await chips(p.lu, 100 * 100);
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

    it('a Mines round counts on the board once, when it ends', async () => {
        const board = async () => { const r = await api('casinoboard', {}); if (!r.ok) throw new Error(r.e); return r.b; };
        const before = await board();
        const p = await player(10);
        await chips(p.lu, 10 * 100);
        // a mine: the bet is lost
        await api('czmines', { tok: p.tok, a: 'start', bet: 300, n: 24 });
        const lay = (await env.DB.prepare('SELECT layout FROM mines WHERE lu = ?').bind(p.lu).first<{ layout: number }>())!.layout;
        const boom = Array.from({ length: 25 }, (_, i) => i).find((i) => (lay >>> i) & 1)!;
        await api('czmines', { tok: p.tok, a: 'pick', i: boom });
        // every gem found with 24 mines: a big win
        await api('czmines', { tok: p.tok, a: 'start', bet: 100, n: 24 });
        const lay2 = (await env.DB.prepare('SELECT layout FROM mines WHERE lu = ?').bind(p.lu).first<{ layout: number }>())!.layout;
        const gem = Array.from({ length: 25 }, (_, i) => i).find((i) => !((lay2 >>> i) & 1))!;
        const r = await api('czmines', { tok: p.tok, a: 'pick', i: gem });
        if (!r.ok) throw new Error(r.e);
        const win = r.end!.pay - 100;
        const after = await board();
        expect(after.plays - before.plays).toBe(2);
        expect(after.lost - before.lost).toBe(300);
        expect(after.won - before.won).toBe(win);
        if (before.wins.length < BOARD_WINS || win > before.wins.at(-1)!.amt) expect(after.wins.some((w) => w.g === 'mines' && w.amt === win)).toBe(true);
    });
});

describe('Wobble Mines', () => {
    const mines = (tok: string, a: 'get' | 'start' | 'pick' | 'cash', o: { bet?: number; n?: number; i?: number } = {}) => api('czmines', { tok, a, ...o });
    const layoutOf = async (lu: string) => (await env.DB.prepare('SELECT layout FROM mines WHERE lu = ?').bind(lu).first<{ layout: number }>())!.layout;

    it('takes the bet, keeps the mines on the server, and pays a cash-out', async () => {
        const p = await player(10);
        await chips(p.lu, 10 * 100);
        const s = await mines(p.tok, 'start', { bet: 200, n: 3 });
        expect(s.ok && s.r).toEqual({ bet: 200, mines: 3, picks: 0 });
        expect(s.ok && s.v.credits).toBe(800);
        expect(JSON.stringify(s)).not.toContain('layout');
        // one round at a time; can't cash out before a gem
        expect((await mines(p.tok, 'start', { bet: 1, n: 3 })).ok).toBe(false);
        expect((await mines(p.tok, 'cash')).ok).toBe(false);
        const lay = await layoutOf(p.lu);
        const safe = Array.from({ length: 25 }, (_, i) => i).filter((i) => !((lay >>> i) & 1));
        const a = await mines(p.tok, 'pick', { i: safe[0] });
        const b = await mines(p.tok, 'pick', { i: safe[1] });
        expect(a.ok && a.r?.picks).toBe(1 << safe[0]!);
        expect(b.ok && b.r?.picks).toBe((1 << safe[0]!) | (1 << safe[1]!));
        // the round survives a reload
        const g = await mines(p.tok, 'get');
        expect(g.ok && g.r?.picks).toBe((1 << safe[0]!) | (1 << safe[1]!));
        const c = await mines(p.tok, 'cash');
        if (!c.ok) throw new Error(c.e);
        expect(c.r).toBeNull();
        expect(c.end).toMatchObject({ layout: lay, hit: -1, pay: payOf(200, 3, 2) });
        expect(c.v.credits).toBe(800 + payOf(200, 3, 2));
        // cashing out twice pays once
        expect((await mines(p.tok, 'cash')).ok).toBe(false);
    });

    it('a mine ends the round and pays nothing', async () => {
        const p = await player(10);
        await chips(p.lu, 10 * 100);
        await mines(p.tok, 'start', { bet: 500, n: 24 });
        const lay = await layoutOf(p.lu);
        const boom = Array.from({ length: 25 }, (_, i) => i).find((i) => (lay >>> i) & 1)!;
        const r = await mines(p.tok, 'pick', { i: boom });
        if (!r.ok) throw new Error(r.e);
        expect(r.end).toMatchObject({ hit: boom, pay: 0, layout: lay });
        expect(r.v.credits).toBe(500);
        expect((await mines(p.tok, 'get')).ok && (await mines(p.tok, 'get') as { r: unknown }).r).toBeNull();
    });

    it('finding every gem cashes out by itself', async () => {
        const p = await player(10);
        await chips(p.lu, 10 * 100);
        await mines(p.tok, 'start', { bet: 100, n: 24 });
        const lay = await layoutOf(p.lu);
        const gem = Array.from({ length: 25 }, (_, i) => i).find((i) => !((lay >>> i) & 1))!;
        const r = await mines(p.tok, 'pick', { i: gem });
        if (!r.ok) throw new Error(r.e);
        expect(r.end).toMatchObject({ hit: -1, pay: payOf(100, 24, 1) });
        expect(r.v.credits).toBe(900 + payOf(100, 24, 1));
    });

    it('refuses bad bets', async () => {
        const p = await player(1);
        await chips(p.lu, 1 * 100);
        expect((await mines(p.tok, 'start', { bet: 101, n: 3 })).ok).toBe(false);
        expect((await mines(p.tok, 'start', { bet: 10, n: 0 })).ok).toBe(false);
        expect((await mines(p.tok, 'start', { bet: 10, n: 25 })).ok).toBe(false);
        expect((await mines(p.tok, 'start', { bet: 1.5, n: 3 })).ok).toBe(false);
        expect((await mines(p.tok, 'pick', { i: 3 })).ok).toBe(false);
        expect((await api('cz', { tok: p.tok })).ok && (await view(p.tok)).credits).toBe(100);
    });
});
