import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { BET_SECS, MAX_BET, RES_SECS, arenaPayout, arenaProfit, type ArenaMine, type ArenaPub } from '../shared/arena';
import { TABLE_DAY_CAP } from '../shared/casino/bank';
import type { PlayerId, S2C } from '../shared/protocol';
import { ensureSchema } from './accounts';
import { Arena, STALE_BET_MS, placeBet, refundStale, settleBets, type ArenaWorld } from './arena';
import { Client, api, freshUser, freshWorld } from './testkit';

/** a new account holding `credits` casino credits (cents) */
async function player(credits: number): Promise<{ tok: string; lu: string }> {
    const u = freshUser('ar');
    const s = await api('signup', { u, p: 'secret123' });
    if (!s.ok) throw new Error(s.e);
    const lu = u.toLowerCase();
    await ensureSchema(env.DB);
    await env.DB.prepare('INSERT INTO casino (lu, credits) VALUES (?, ?) ON CONFLICT (lu) DO UPDATE SET credits = excluded.credits').bind(lu, credits).run();
    return { tok: s.tok, lu };
}
const creditsOf = async (lu: string): Promise<number> => (await env.DB.prepare('SELECT credits FROM casino WHERE lu = ?').bind(lu).first<{ credits: number }>())!.credits;
const betOf = (m: number, lu: string) => env.DB.prepare('SELECT f, amt, st FROM arena_bet WHERE m = ? AND lu = ?').bind(m, lu).first<{ f: number; amt: number; st: number }>();

/** a seeded random source, so a test's fighters, sides and match are always the same */
function seeded(a: number): () => number {
    return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** an Arena with a fake World: who's who, and everything it sends */
function harness(accts: Record<PlayerId, string>, seed = 7) {
    const sent: [PlayerId, S2C][] = [];
    const away = new Set<PlayerId>();
    const w: ArenaWorld = { db: env.DB, send: (id, m) => sent.push([id, m]), acctOf: (id) => accts[id] ?? '', away: (id) => away.has(id), prepare: () => ensureSchema(env.DB) };
    const A = new Arena(w, seeded(seed));
    const of = (id: PlayerId) => sent.filter(([to]) => to === id).map(([, m]) => m);
    const pubs = (id: PlayerId) => of(id).flatMap((m) => (m.t === 'arena' && m.k === 'pub' ? [m.s] : []));
    const mine = (id: PlayerId) => of(id).flatMap((m) => (m.t === 'arena' && m.k === 'me' ? [m.d] : []));
    return { A, sent, away, of, pubs, mine, lastPub: (id: PlayerId): ArenaPub => pubs(id).at(-1)!, lastMine: (id: PlayerId): ArenaMine => mine(id).at(-1)! };
}

/** run the arena's clock from `t` until `done` (or a simulated 10 minutes), 200 ms a tick; returns the time reached */
async function run(A: Arena, t: number, done: () => boolean): Promise<number> {
    for (let i = 0; i < 3000 && !done(); i++) { t += 200; A.tick(t); if (i % 50 === 0) await Promise.resolve(); }
    return t;
}

describe('arena money (D1)', () => {
    it('a winning bet pays 2:1 less a 5% rake on the winnings', () => {
        expect(arenaPayout(100)).toBe(195);
        expect(arenaPayout(1)).toBe(1);   // a cent's winnings round down to nothing
        expect(arenaProfit(10_000)).toBe(9_500);
    });

    it('takes a bet exactly when the credits are there', async () => {
        const p = await player(1000), m = 1_000_000 + Math.floor(Math.random() * 1e6);
        expect(await placeBet(env.DB, p.lu, m, 1, 400)).toEqual({ ok: true });
        expect(await placeBet(env.DB, p.lu, m, 1, 250)).toEqual({ ok: true });
        expect(await creditsOf(p.lu)).toBe(350);
        expect(await betOf(m, p.lu)).toMatchObject({ f: 1, amt: 650, st: 0 });
        // not more than I have: nothing taken, nothing written
        expect(await placeBet(env.DB, p.lu, m, 1, 351)).toHaveProperty('e');
        expect(await creditsOf(p.lu)).toBe(350);
        expect(await betOf(m, p.lu)).toMatchObject({ amt: 650 });
    });

    it('takes no bet while my credits are on a table', async () => {
        const p = await player(1000), m = 2_000_000 + Math.floor(Math.random() * 1e6);
        await env.DB.prepare("UPDATE casino SET tbl = 'roulette' WHERE lu = ?").bind(p.lu).run();
        expect(await placeBet(env.DB, p.lu, m, 0, 100)).toHaveProperty('e');
        expect(await betOf(m, p.lu)).toBeNull();
    });

    it('settles once: winners get stake plus winnings (within the day\'s table cap), losers nothing', async () => {
        const a = await player(10_000), b = await player(10_000), c = await player(TABLE_DAY_CAP * 2), m = 3_000_000 + Math.floor(Math.random() * 1e6);
        await placeBet(env.DB, a.lu, m, 0, 4000);
        await placeBet(env.DB, b.lu, m, 1, 3000);
        await placeBet(env.DB, c.lu, m, 0, TABLE_DAY_CAP * 2);
        const bets = new Map([[a.lu, { f: 0 as const, amt: 4000 }], [b.lu, { f: 1 as const, amt: 3000 }], [c.lu, { f: 0 as const, amt: TABLE_DAY_CAP * 2 }]]);
        const paid = await settleBets(env.DB, m, 0, bets);
        expect(paid.get(a.lu)).toBe(arenaPayout(4000));
        expect(paid.get(b.lu)).toBe(0);
        // c's winnings stop at the day's cap
        expect(paid.get(c.lu)).toBe(TABLE_DAY_CAP * 2 + TABLE_DAY_CAP);
        expect(await creditsOf(a.lu)).toBe(6000 + arenaPayout(4000));
        expect(await creditsOf(b.lu)).toBe(7000);
        expect(await creditsOf(c.lu)).toBe(TABLE_DAY_CAP * 3);
        expect((await betOf(m, a.lu))!.st).toBe(1);
        expect((await betOf(m, b.lu))!.st).toBe(1);
        // a second settle pays nothing more
        await settleBets(env.DB, m, 0, bets);
        expect(await creditsOf(a.lu)).toBe(6000 + arenaPayout(4000));
    });

    it('gives back bets on a match the server lost, and only those', async () => {
        const p = await player(1000), now = Date.now();
        const old = now - STALE_BET_MS - 60_000, live = now - 1000;
        await placeBet(env.DB, p.lu, old, 0, 300);
        await placeBet(env.DB, p.lu, live, 1, 200);
        expect(await creditsOf(p.lu)).toBe(500);
        await refundStale(env.DB, p.lu, now);
        expect(await creditsOf(p.lu)).toBe(800);
        expect((await betOf(old, p.lu))!.st).toBe(2);
        expect((await betOf(live, p.lu))!.st).toBe(0);
        // the casino read does it too (and nothing twice)
        await refundStale(env.DB, p.lu, now);
        expect(await creditsOf(p.lu)).toBe(800);
    });
});

describe('the arena room', () => {
    it('opens betting when someone walks in, and stops when the room empties', async () => {
        const { A, lastPub } = harness({});
        const t0 = 1_700_000_000_000;
        A.enter('v1', t0);
        expect(A.busy).toBe(true);
        const p = lastPub('v1');
        expect(p).toMatchObject({ ph: 'bet', left: BET_SECS * 1000, pot: [0, 0], blue: null, win: null });
        expect(p.f[0].nm).not.toBe(p.f[1].nm);
        A.exit('v1');
        A.tick(t0 + BET_SECS * 1000 + 1);
        expect(A.busy).toBe(false);
    });

    it('takes bets only from people in the room, with an account, on one fighter, within the limit', async () => {
        const a = await player(5000), b = await player(50);
        const { A, lastMine, lastPub, mine } = harness({ pa: a.lu, pb: b.lu });
        const t0 = Date.now();
        A.enter('pa', t0); A.enter('guest', t0);
        // not in the room yet
        await A.bet('pb', 0, 10, t0);
        expect(mine('pb')).toHaveLength(0);
        A.enter('pb', t0);
        await A.bet('guest', 0, 10, t0);
        expect(lastMine('guest').err).toMatch(/account/);
        await A.bet('pa', 0, 1200, t0);
        expect(lastMine('pa')).toMatchObject({ f: 0, amt: 1200 });
        expect(lastPub('pb').pot).toEqual([1200, 0]);
        await A.bet('pa', 1, 100, t0);
        expect(lastMine('pa').err).toMatch(/one fighter/);
        await A.bet('pa', 0, MAX_BET, t0);
        expect(lastMine('pa').err).toMatch(/most/);
        await A.bet('pa', 0, 300, t0);
        expect(lastMine('pa')).toMatchObject({ f: 0, amt: 1500 });
        await A.bet('pb', 1, 51, t0);
        expect(lastMine('pb').err).toMatch(/credits/);
        await A.bet('pb', 1, 1.5, t0);
        expect(lastMine('pb').err).toBe('Bad bet');
        expect(await creditsOf(a.lu)).toBe(3500);
        expect(await creditsOf(b.lu)).toBe(50);
        // closed at kickoff
        await A.bet('pb', 1, 10, t0 + BET_SECS * 1000);
        expect(lastMine('pb').err).toMatch(/closed/);
        expect(lastPub('pa')).toMatchObject({ pot: [1500, 0], n: [1, 0] });
    });

    it('plays the match out at kickoff, streams it, and pays the winners', async () => {
        const a = await player(10_000), b = await player(10_000);
        const H = harness({ pa: a.lu, pb: b.lu }, 11);
        const { A } = H;
        let t = Date.now();
        A.enter('pa', t); A.enter('pb', t);
        await A.bet('pa', 0, 2000, t);
        await A.bet('pb', 1, 1000, t);
        t = await run(A, t, () => A.match?.ph === 'play');
        const kick = H.lastPub('pa');
        expect(kick.ph).toBe('play');
        expect(kick.blue === 0 || kick.blue === 1).toBe(true);
        // a late arrival gets the screen and a frame straight away
        A.enter('late', t);
        t = await run(A, t, () => A.match?.ph === 'res');
        const end = H.lastPub('pa');
        expect(end.ph).toBe('res');
        expect(end.win === 0 || end.win === 1).toBe(true);
        expect(Math.max(...end.sc!)).toBe(3);
        // the match came in Wobbly Soccer's frames and events
        const frames = H.of('late').filter((m) => m.t === 'arena' && m.k === 'f');
        expect(frames.length).toBeGreaterThan(20);
        expect(H.of('pa').some((m) => m.t === 'arena' && m.k === 'ev' && (m.e as { k?: string }).k === 'over')).toBe(true);
        // the settling is written; then each bettor hears what came back
        while (A.match?.paying) await A.match.paying;
        const win = end.win!, winner = win === 0 ? a : b, loser = win === 0 ? b : a, stake = win === 0 ? 2000 : 1000, lost = win === 0 ? 1000 : 2000;
        expect(await creditsOf(winner.lu)).toBe(10_000 - stake + arenaPayout(stake));
        expect(await creditsOf(loser.lu)).toBe(10_000 - lost);
        expect(H.lastMine(win === 0 ? 'pa' : 'pb')).toMatchObject({ paid: arenaPayout(stake) });
        expect(H.lastMine(win === 0 ? 'pb' : 'pa')).toMatchObject({ paid: 0 });
        // the next match's betting opens after the result
        t = await run(A, t, () => A.match?.ph === 'bet');
        expect(H.lastPub('pa').m).toBeGreaterThan(end.m);
        expect(t - (end.m)).toBeGreaterThan(RES_SECS * 1000);
    });

    it('plays out a match with bets on it even when everyone walks out, then stops', async () => {
        const a = await player(1000);
        const { A } = harness({ pa: a.lu }, 3);
        let t = Date.now();
        A.enter('pa', t);
        await A.bet('pa', 1, 500, t);
        A.exit('pa');
        t = await run(A, t, () => A.match?.ph === 'res' || !A.busy);
        expect(A.match?.ph).toBe('res');
        while (A.match?.paying) await A.match.paying;
        await run(A, t, () => !A.busy);
        expect(A.busy).toBe(false);
        expect([500, 500 + arenaPayout(500)]).toContain(await creditsOf(a.lu));
    });

    it('doesn\'t keep running for people who are away', async () => {
        const H = harness({});
        const t0 = Date.now();
        H.A.enter('v', t0);
        H.away.add('v');
        H.A.tick(t0 + BET_SECS * 1000 + 1);
        expect(H.A.busy).toBe(false);
    });

    it('draws sides at random: neither fighter is always blue', async () => {
        const seen = new Set<number>();
        for (let seed = 1; seed <= 12 && seen.size < 2; seed++) {
            const H = harness({}, seed), t0 = Date.now();
            H.A.enter('v', t0);
            H.A.tick(t0 + BET_SECS * 1000 + 1);
            seen.add(H.lastPub('v').blue!);
        }
        expect([...seen].sort()).toEqual([0, 1]);
    });
});

describe('the arena through the World', () => {
    it('streams the room to whoever walks in and takes their bets', async () => {
        const world = freshWorld(), a = await player(3000);
        const [c] = await Client.join(world, { tok: a.tok });
        const [g] = await Client.join(world);
        c.send({ t: 'arena', k: 'in' });
        const p = await c.next('arena', (m) => m.k === 'pub');
        expect(p.k === 'pub' && p.s.ph).toBe('bet');
        c.send({ t: 'arena', k: 'bet', f: 1, c: 700 });
        const me = await c.next('arena', (m) => m.k === 'me');
        expect(me.k === 'me' && me.d).toMatchObject({ f: 1, amt: 700 });
        const pot = await c.next('arena', (m) => m.k === 'pub' && m.s.pot[1] === 700);
        expect(pot).toBeTruthy();
        expect(await creditsOf(a.lu)).toBe(2300);
        // a guest walks in: they see the screen, but can't bet
        g.send({ t: 'arena', k: 'in' });
        const gp = await g.next('arena', (m) => m.k === 'pub');
        expect(gp.k === 'pub' && gp.s.pot).toEqual([0, 700]);
        g.send({ t: 'arena', k: 'bet', f: 0, c: 10 });
        const ge = await g.next('arena', (m) => m.k === 'me');
        expect(ge.k === 'me' && ge.d.err).toMatch(/account/);
        // out of the room: nothing more
        g.send({ t: 'arena', k: 'out' });
        await new Promise((r) => setTimeout(r, 100));
        g.clear();
        c.send({ t: 'arena', k: 'bet', f: 1, c: 100 });
        await c.next('arena', (m) => m.k === 'me' && m.d.amt === 800);
        await g.none('arena', 300);
        c.close(); g.close();
    });
});
