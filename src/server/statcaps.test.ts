// Stats only grow as fast as the play the World saw (statcaps.ts, shared/playcap.ts): a script that never plays
// earns nothing, Wobux challenges included.

import { describe, expect, it } from 'vitest';
import { account, api, Client, played, sleep } from './testkit';

describe('stat budgets', () => {
    it('a report from someone who never played counts for nothing', async () => {
        const { tok } = await account();
        const r = await api('stat', { tok, add: { wins: 1, w_kart: 1, p_kart: 1, kills: 50, mins: 5, gum_coins: 300 } });
        expect(r.ok && r.stats).toEqual({});
        expect(r.ok && r.got).toBeFalsy();
    });

    it('time in a game the World saw earns budget for that game only, at the pace of real play', async () => {
        const { u, tok } = await account();
        await played(u, 'kart', 70);   // a bit over a minute of kart
        const a = await api('stat', { tok, add: { p_kart: 1, w_kart: 1, wins: 1, p_brawl: 1, w_brawl: 1 } });
        // kart's match and win count; brawl was never played
        expect(a.ok && a.stats).toEqual({ p_kart: 1, w_kart: 1, wins: 1 });
        // `wins` alone (with no game's win beside it) is not taken
        await played(u, 'kart', 600);
        const b = await api('stat', { tok, add: { wins: 1 } });
        expect(b.ok && b.stats.wins).toBe(1);
        // a second match in the same moment is too soon, budget or not
        const c = await api('stat', { tok, add: { p_kart: 1 } });
        expect(c.ok && c.stats.p_kart).toBe(1);
    });

    it('the World counts a player\'s time in a game as it happens', async () => {
        const { u, tok } = await account();
        const [c] = await Client.join('world', { tok });
        c.send({ t: 'zone', z: 'brawl' });
        await sleep(1500);
        // a second and a half of brawl: a few early knockouts, but not a whole match or a win
        const r = await api('stat', { tok, add: { kills: 3, p_brawl: 1, w_brawl: 1, wins: 1 } });
        expect(r.ok && r.stats).toEqual({ kills: 3 });
        c.close();
        expect(u).toBeTruthy();
    });

    it('a budget can\'t be banked forever: an hour of play at most', async () => {
        const { u, tok } = await account();
        await played(u, 'kart', 50 * 3600);   // fifty hours
        let wins = 0;
        for (let i = 0; i < 3; i++) {
            const r = await api('stat', { tok, add: { w_kart: 1 } });
            if (r.ok) wins = r.stats.w_kart ?? 0;
        }
        // the gap between reports holds even with budget to spare
        expect(wins).toBe(1);
    });
});
