import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { api } from './testkit';

let n = 0;
/** a new account holding `wobux` Wobux */
async function player(wobux: number): Promise<{ tok: string; lu: string }> {
    const u = 'sh' + Date.now().toString(36).slice(-6) + (n++);
    const s = await api('signup', { u, p: 'secret123' });
    if (!s.ok) throw new Error(s.e);
    const lu = u.toLowerCase();
    if (wobux) await env.DB.prepare('INSERT INTO wallet (lu, wobux) VALUES (?, ?)').bind(lu, wobux).run();
    return { tok: s.tok, lu };
}

describe('avatar shop', () => {
    it('guests can\'t buy', async () => {
        expect((await api('buy', { tok: 'nope', item: 'party' })).ok).toBe(false);
    });

    it('buys an item once, for its price', async () => {
        const p = await player(1000);
        const a = await api('buy', { tok: p.tok, item: 'fedora' });   // 400
        expect(a.ok && a.acct).toMatchObject({ wobux: 600, owned: ['fedora'] });
        // not twice
        const b = await api('buy', { tok: p.tok, item: 'fedora' });
        expect(b.ok ? '' : b.e).toMatch(/already own/);
        const me = await api('me', { tok: p.tok });
        expect(me.ok && me.acct).toMatchObject({ wobux: 600, owned: ['fedora'] });
    });

    it('refuses what I can\'t afford and what isn\'t for sale, and charges nothing', async () => {
        const p = await player(500);
        const a = await api('buy', { tok: p.tok, item: 'dreadcowl' });
        expect(a.ok ? '' : a.e).toMatch(/Not enough/);
        expect((await api('buy', { tok: p.tok, item: 'tophat' })).ok).toBe(false);   // a free item
        expect((await api('buy', { tok: p.tok, item: 'nothing' })).ok).toBe(false);
        const me = await api('me', { tok: p.tok });
        expect(me.ok && me.acct).toMatchObject({ wobux: 500, owned: [] });
    });

    it('two buys at once spend the Wobux only once', async () => {
        const p = await player(500);
        const [a, b] = await Promise.all([api('buy', { tok: p.tok, item: 'fedora' }), api('buy', { tok: p.tok, item: 'fedora' })]);
        expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
        const me = await api('me', { tok: p.tok });
        expect(me.ok && me.acct).toMatchObject({ wobux: 100, owned: ['fedora'] });
    });
});
