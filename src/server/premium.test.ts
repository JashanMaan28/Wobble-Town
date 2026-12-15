import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { api, freshUser } from './testkit';
import { buyPremium, eventViews } from './premium';
import { ensureSchema } from './accounts';
import { EVENT_DAY } from '../shared/events';
import { GUM_SAVE_KEY, premiumEgg } from '../shared/premium';

/** a new account holding `wobux` Wobux, with World 2 open or not */
async function player(wobux: number, w2 = false): Promise<{ tok: string; lu: string }> {
    const u = freshUser('pe');
    const s = await api('signup', { u, p: 'secret123', save: { [GUM_SAVE_KEY]: JSON.stringify({ w2: w2 ? 1 : 0, top: w2 ? 14 : 0, rebirths: w2 ? 5 : 0 }) } });
    if (!s.ok) throw new Error(s.e);
    const lu = u.toLowerCase();
    if (wobux) await env.DB.prepare('INSERT INTO wallet (lu, wobux) VALUES (?, ?)').bind(lu, wobux).run();
    return { tok: s.tok, lu };
}
const wobuxOf = async (lu: string): Promise<number> => (await env.DB.prepare('SELECT wobux FROM wallet WHERE lu = ?').bind(lu).first<{ wobux: number }>())?.wobux ?? 0;

describe('timed events', () => {
    it('start once, the first time they are asked about, and last their days', async () => {
        await ensureSchema(env.DB);
        const a = await eventViews(env.DB), b = await eventViews(env.DB, Date.now() + 60_000);
        const ev = b.find((v) => v.id === 'cyber')!;
        expect(a.find((v) => v.id === 'cyber')).toEqual(ev);
        expect(ev.end - ev.start).toBe(7 * EVENT_DAY);
        const r = await api('events', {});
        expect(r.ok && r.list.find((v) => v.id === 'cyber')).toEqual(ev);
    });
});

describe('premium eggs', () => {
    it('guests can\'t buy', async () => {
        expect((await api('gegg', { tok: 'nope', egg: 'cyber1', n: 1 })).ok).toBe(false);
    });

    it('hatch for Wobux: the pets wait until the game says it saved them', async () => {
        const p = await player(200);
        const a = await api('gegg', { tok: p.tok, egg: 'cyber1', n: 3 });
        if (!a.ok) throw new Error(a.e);
        expect(a.wobux).toBe(50);
        expect(a.pets).toHaveLength(3);
        const egg = premiumEgg('cyber1')!;
        for (const h of a.pets) { expect(egg.pets.some((q) => q.id === h.k)).toBe(true); expect([0, 1, 2, 3]).toContain(h.s); }
        const w = await api('gwait', { tok: p.tok });
        expect(w.ok && w.pets.map((h) => h.id)).toEqual(a.pets.map((h) => h.id));
        await api('ggot', { tok: p.tok, ids: a.pets.map((h) => h.id) });
        const w2 = await api('gwait', { tok: p.tok });
        expect(w2.ok && w2.pets).toEqual([]);
    });

    it('refuses what I can\'t afford, counts it isn\'t sold in, and eggs that are locked; charges nothing', async () => {
        const p = await player(120);
        const a = await api('gegg', { tok: p.tok, egg: 'cyber1', n: 3 });
        expect(a.ok ? '' : a.e).toMatch(/Not enough/);
        expect((await api('gegg', { tok: p.tok, egg: 'cyber1', n: 10 })).ok).toBe(false);
        expect((await api('gegg', { tok: p.tok, egg: 'nothing', n: 1 })).ok).toBe(false);
        const l = await api('gegg', { tok: p.tok, egg: 'cyber2', n: 1 });
        expect(l.ok ? '' : l.e).toMatch(/World 2/);
        expect(await wobuxOf(p.lu)).toBe(120);
        const w = await api('gwait', { tok: p.tok });
        expect(w.ok && w.pets).toEqual([]);
    });

    it('the World 2 egg sells once World 2 is open', async () => {
        const p = await player(50, true);
        const a = await api('gegg', { tok: p.tok, egg: 'cyber2', n: 1 });
        expect(a.ok && a.wobux).toBe(0);
    });

    it('two buys at once spend the Wobux only once', async () => {
        const p = await player(60);
        const [a, b] = await Promise.all([api('gegg', { tok: p.tok, egg: 'cyber1', n: 1 }), api('gegg', { tok: p.tok, egg: 'cyber1', n: 1 })]);
        expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
        expect(await wobuxOf(p.lu)).toBe(10);
        const w = await api('gwait', { tok: p.tok });
        expect(w.ok && w.pets).toHaveLength(1);
    });

    it('isn\'t sold once its week is over, and rolls what `rand` says', async () => {
        const p = await player(500);
        const ev = (await eventViews(env.DB)).find((v) => v.id === 'cyber')!;
        const late = await buyPremium(env.DB, p.lu, 'cyber1', 1, {}, ev.end + 1);
        expect('e' in late && late.e).toMatch(/gone/);
        // 0 is the rarest of all: the secret, and a cosmic
        const r = await buyPremium(env.DB, p.lu, 'cyber1', 1, {}, ev.start + 1, () => 0);
        expect('pets' in r && r.pets[0]).toMatchObject({ k: 'nullwin', s: 3 });
        expect(await wobuxOf(p.lu)).toBe(450);
    });
});
