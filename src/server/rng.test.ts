import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import type { World } from './world';
import { AWAY_ROLL_MS, POTIONS } from '../shared/rng/boosts';
import { GAME_IDS } from '../shared/games';
import { AURA, RAREST_FIRST } from '../shared/rng/auras';
import { BIOME_IDS } from '../shared/rng/biomes';
import { Client, account, api, freshWorld, sleep, worldStub } from './testkit';
import { cryptoRng } from './rng';

type RngMsg = Extract<import('../shared/protocol').S2C, { t: 'rng' }>;

/** ask for my rolling and wait for it */
async function hi(c: Client): Promise<RngMsg> {
    c.send({ t: 'rng', k: 'hi' });
    return c.next('rng', (m) => !!m.v && !m.r);
}
async function roll(c: Client, n = 6): Promise<RngMsg> {
    c.send({ t: 'rng', k: 'roll', n });
    return c.next('rng', (m) => !!m.r);
}
/** make the World's rolls come out as `rand` says */
const rigRolls = (w: string, rand: () => number) => runInDurableObject(worldStub(w), (o: World) => { (o as unknown as { rng: { rand: () => number } }).rng.rand = rand; });
const rowOf = (lu: string) => env.DB.prepare('SELECT rolls, st FROM rng WHERE lu = ?').bind(lu).first<{ rolls: number; st: string }>();

describe('Wobble RNG: rolling', () => {
    it('lets a guest roll, earned by time on the server clock, and keeps it on the connection only', async () => {
        const w = freshWorld();
        const [g] = await Client.join(w);
        const h = await hi(g);
        expect(h.v).toMatchObject({ guest: true, s: { rolls: 0 } });
        expect(BIOME_IDS).toContain(h.v!.biome);
        expect(h.v!.until).toBeGreaterThan(h.v!.now);
        // one roll is banked to start with, so asking for six gives one
        const a = await roll(g);
        expect(a.r).toHaveLength(1);
        expect(AURA.has(a.r![0]!.a)).toBe(true);
        expect(a.r![0]).toMatchObject({ k: 1, first: true });
        expect(a.v!.s.rolls).toBe(1);
        // straight away there's nothing in the bank
        expect((await roll(g)).r).toEqual([]);
        // a roll takes 2.2 s to earn
        await sleep(2300);
        const b = await roll(g);
        expect(b.r).toHaveLength(1);
        expect(b.v!.s.rolls).toBe(2);
        // a guest can't buy potions and gets no drops
        g.send({ t: 'rng', k: 'buy', id: 'lucky', n: 1 });
        expect((await g.next('rng', (m) => !!m.e)).e).toMatch(/Log in/);
        g.close();
    });

    it('shares one bank between all of an account\'s tabs, and keeps the rolls on D1', async () => {
        const w = freshWorld();
        const { u, tok } = await account();
        const [a] = await Client.join(w, { tok });
        const [b] = await Client.join(w, { tok });
        expect((await roll(a)).r).toHaveLength(1);
        expect((await roll(b)).r).toEqual([]);
        // leaving writes it to D1 at once
        a.close(); b.close();
        await sleep(300);
        const row = await rowOf(u.toLowerCase());
        expect(row?.rolls).toBe(1);
        expect(JSON.parse(row!.st).rolls).toBe(1);
        // and it's there next time, in another World too
        const [c] = await Client.join(freshWorld(), { tok });
        expect((await hi(c)).v).toMatchObject({ guest: false, s: { rolls: 1 } });
        c.close();
    });

    it('only puts on auras I have, and everyone sees the one I wear, also when I come back', async () => {
        const w = freshWorld();
        const { u, tok } = await account();
        const [me] = await Client.join(w, { tok });
        const [other] = await Client.join(w);
        const got = (await roll(me)).r![0]!.a;
        const notMine = [...AURA.keys()].find((id) => id !== got)!;
        me.send({ t: 'rng', k: 'eq', id: notMine });
        expect((await me.next('rng', (m) => !!m.e)).e).toMatch(/don't have/);
        me.send({ t: 'rng', k: 'eq', id: got });
        expect((await me.next('rng', (m) => !!m.v)).v!.s.eq).toBe(got);
        expect(await other.next('paura')).toEqual({ t: 'paura', id: me.id, a: got });
        // the one already on again: nothing happens (no write, nothing for the town); spamming another is refused
        me.send({ t: 'rng', k: 'eq', id: got });
        expect((await me.next('rng', (m) => !!m.v)).e).toBeUndefined();
        me.send({ t: 'rng', k: 'eq', id: '' });
        expect((await me.next('rng', (m) => !!m.e)).e).toMatch(/One at a time/);
        // putting it on isn't a write of its own: it's written with the rest when I leave
        await sleep(200);
        expect(JSON.parse((await rowOf(u.toLowerCase()))?.st ?? '{}').eq ?? '').toBe('');
        // reconnecting: the others hear which aura I wear
        me.close();
        await other.next('leave');
        await sleep(300);
        expect(JSON.parse((await rowOf(u.toLowerCase()))!.st).eq).toBe(got);
        const [again] = await Client.join(w, { tok });
        expect(await other.next('paura', (m) => m.id === again.id)).toMatchObject({ a: got });
        // taking it off
        await sleep(600);
        again.send({ t: 'rng', k: 'eq', id: '' });
        expect(await other.next('paura', (m) => m.id === again.id)).toMatchObject({ a: '' });
        again.close(); other.close();
    });
});

describe('Wobble RNG: potions and charms', () => {
    it('sells potions for Wobux, only if they are there, and drinks them', async () => {
        const w = freshWorld();
        const { u, tok } = await account();
        const [c] = await Client.join(w, { tok });
        c.send({ t: 'rng', k: 'buy', id: 'lucky', n: 2 });
        expect((await c.next('rng', (m) => !!m.e)).e).toMatch(/Not enough Wobux/);
        await env.DB.prepare('INSERT INTO wallet (lu, wobux) VALUES (?, ?) ON CONFLICT (lu) DO UPDATE SET wobux = excluded.wobux').bind(u.toLowerCase(), 100).run();
        c.send({ t: 'rng', k: 'buy', id: 'lucky', n: 2 });
        const b = await c.next('rng', (m) => m.w !== undefined);
        expect(b.w).toBe(100 - 2 * POTIONS.lucky.price);
        expect(b.v!.s.p).toEqual({ lucky: 2 });
        // an amount that's not allowed, a potion that doesn't exist
        c.send({ t: 'rng', k: 'buy', id: 'lucky', n: 0 });
        expect((await c.next('rng', (m) => !!m.e)).e).toBe('Bad request');
        c.send({ t: 'rng', k: 'buy', id: 'elixir', n: 1 });
        expect((await c.next('rng', (m) => !!m.e)).e).toBe('Bad request');
        // drinking starts it
        c.send({ t: 'rng', k: 'drink', id: 'lucky' });
        const d = await c.next('rng', (m) => !!m.v);
        expect(d.v!.s.p).toEqual({ lucky: 1 });
        expect(d.v!.s.fx.lucky).toBeGreaterThan(Date.now());
        // and the next roll has the luck
        expect((await roll(c)).r![0]!.luck).toBeGreaterThanOrEqual(1.5);
        // the shop never sells a Wobble RNG drop
        const shop = await api('buy', { tok, item: 'rng_halo' });
        expect(shop.ok ? '' : shop.e).toMatch(/isn't for sale/);
        c.close();
    });

    it('sells two potions bought at once only if both are paid for, and keeps the bag on D1 with the payment', async () => {
        const w = freshWorld();
        const { u, tok } = await account();
        const [c] = await Client.join(w, { tok });
        await env.DB.prepare('INSERT INTO wallet (lu, wobux) VALUES (?, ?) ON CONFLICT (lu) DO UPDATE SET wobux = excluded.wobux').bind(u.toLowerCase(), POTIONS.lucky.price).run();
        c.send({ t: 'rng', k: 'buy', id: 'lucky', n: 1 });
        c.send({ t: 'rng', k: 'buy', id: 'lucky', n: 1 });
        const got: RngMsg[] = [await c.next('rng', (m) => m.w !== undefined || !!m.e), await c.next('rng', (m) => m.w !== undefined || !!m.e)];
        expect(got.filter((m) => m.w === 0)).toHaveLength(1);
        expect(got.filter((m) => m.e === 'Not enough Wobux')).toHaveLength(1);
        // the bag on D1 already has it (written with the payment, not later)
        expect(JSON.parse((await rowOf(u.toLowerCase()))!.st).p).toEqual({ lucky: 1 });
        c.close();
    });

    it('refuses a charm without the auras for it', async () => {
        const [c] = await Client.join(freshWorld());
        c.send({ t: 'rng', k: 'craft', id: 'clover' });
        expect((await c.next('rng', (m) => !!m.e)).e).toMatch(/You need/);
        c.send({ t: 'rng', k: 'craft', id: 'nope' });
        expect((await c.next('rng', (m) => !!m.e)).e).toMatch(/no such charm/);
        c.close();
    });
});

describe('Wobble RNG: drops and the biome', () => {
    it('lets an account wear a drop only once it has it', async () => {
        const w = freshWorld();
        const { u, tok } = await account();
        const [me] = await Client.join(w, { tok });
        const [other] = await Client.join(w);
        me.send({ t: 'av', av: { name: 'x', user: 'y', hat: 'rng_halo' } });
        expect((await other.next('pav')).av).toMatchObject({ hat: 'none' });
        await env.DB.prepare('INSERT INTO owned (lu, item, at) VALUES (?, ?, ?)').bind(u.toLowerCase(), 'rng_halo', Date.now()).run();
        me.send({ t: 'av', av: { name: 'x', user: 'y', hat: 'rng_halo' } });
        expect((await other.next('pav')).av).toMatchObject({ hat: 'rng_halo' });
        me.close(); other.close();
    });

    it('writes a drop to my owned items before anyone hears of it, and never drops what I have', async () => {
        const w = freshWorld();
        const { u, tok } = await account();
        const [me] = await Client.join(w, { tok });
        const [other] = await Client.join(w);
        await hi(me);
        await rigRolls(w, () => 0);
        const r = (await roll(me)).r!;
        expect(r[0]!.drop).toBe('rng_starchild');
        const owned = await env.DB.prepare('SELECT item FROM owned WHERE lu = ?').bind(u.toLowerCase()).all<{ item: string }>();
        expect(owned.results.map((x) => x.item)).toContain('rng_starchild');
        // the town hears of it (the roll was the rarest aura too)
        expect(await other.next('rngfx')).toMatchObject({ id: me.id, drop: 'rng_starchild' });
        // the next one is the next rarest drop: never the same twice
        await sleep(2300);
        expect((await roll(me)).r![0]!.drop).toBe('rng_golden');
        me.close(); other.close();
    });

    it('rolls only in the town, and stops auto-rolling a while after you go away', async () => {
        const w = freshWorld();
        const [g] = await Client.join(w);
        g.send({ t: 'zone', z: GAME_IDS[0] });
        await sleep(100);
        g.send({ t: 'rng', k: 'roll', n: 1 });
        expect(await g.next('rng', (m) => !!m.r)).toMatchObject({ r: [], e: expect.stringMatching(/town/) });
        g.send({ t: 'zone', z: 'town' });
        expect((await roll(g)).r).toHaveLength(1);
        // away: auto-roll goes on for a while (the World marks you away after 3 minutes without input)...
        g.send({ t: 'afk', on: true });
        await sleep(2300);
        expect((await roll(g)).r).toHaveLength(1);
        // ...and then stops
        await runInDurableObject(worldStub(w), (o: World) => {
            const away = (o as unknown as { rng: { awaySince: Map<number, number> } }).rng.awaySince;
            for (const k of away.keys()) away.set(k, Date.now() - AWAY_ROLL_MS - 1000);
        });
        await sleep(2300);
        expect(await roll(g)).toMatchObject({ r: [], e: expect.stringMatching(/away/) });
        // back at the keyboard, it works again
        g.send({ t: 'afk', on: false });
        expect((await roll(g)).r).toHaveLength(1);
        g.close();
    });

    it('uses all 53 bits of crypto randomness', () => {
        const xs = Array.from({ length: 2000 }, cryptoRng);
        for (const x of xs) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); }
        // a 32-bit source would leave the low bits of x * 2^32 at zero
        expect(xs.some((x) => (x * 4294967296) % 1 !== 0)).toBe(true);
        const mean = xs.reduce((a, x) => a + x, 0) / xs.length;
        expect(mean).toBeGreaterThan(0.45);
        expect(mean).toBeLessThan(0.55);
    });

    it('lets an admin set the biome for everyone', async () => {
        const w = freshWorld();
        const { tok } = await account();
        const [adm] = await Client.join(w, { tok });
        const [g] = await Client.join(w);
        adm.send({ t: 'alogin', pw: 'test-admin-pw' });
        await adm.next('admin');
        adm.send({ t: 'a', a: 'biome', b: 'rift' });
        expect((await adm.next('admin', (m) => !!m.note)).note).toMatch(/The Big Wobble/);
        expect(await g.next('biome')).toMatchObject({ b: 'rift' });
        expect((await hi(g)).v!.biome).toBe('rift');
        adm.send({ t: 'a', a: 'biome', b: 'lava' });
        expect((await adm.next('admin', (m) => !!m.note)).note).toBe('No such biome');
        adm.close(); g.close();
    });
});

describe('Wobble RNG: admin cheats', () => {
    const rarest = RAREST_FIRST[0]!.id;
    const login = async (c: Client) => { c.send({ t: 'alogin', pw: 'test-admin-pw' }); await c.next('admin', (m) => m.ok); };
    const cheat = async (c: Client, args: Record<string, string | number | boolean>) => {
        c.send({ t: 'a', a: 'rng', ...args });
        const note = (await c.next('admin', (m) => m.note !== undefined && m.note !== '')).note!;
        // (my own cheats also send me my rolling, ahead of the note: drop it so later asks get fresh answers)
        if (!args.u) c.clear();
        return note;
    };

    it('rigs my next roll, quietly, and only once', async () => {
        const w = freshWorld();
        const { tok } = await account();
        const [adm] = await Client.join(w, { tok });
        const [other] = await Client.join(w);
        await login(adm);
        expect(await cheat(adm, { k: 'rig', id: rarest })).toMatch(/^Your next roll lands on /);
        const a = await roll(adm, 1);
        expect(a.r![0]!.a).toBe(rarest);
        expect(a.v!.cheat).toBeUndefined();   // used up, and nothing else is on
        await other.none('rngfx', 300);       // a cheated roll isn't told to the town
        adm.close(); other.close();
    });

    it('fast rolls fill the bank at once and keep it filling, and luck shows in my view', async () => {
        const w = freshWorld();
        const { tok } = await account();
        const [adm] = await Client.join(w, { tok });
        await login(adm);
        await cheat(adm, { k: 'fast', on: true });
        expect(await cheat(adm, { k: 'luck', n: 1000 })).toBe('Luck ×1,000 on your rolls');
        const a = await roll(adm, 6);
        expect(a.r).toHaveLength(6);
        expect(a.r![0]!.luck).toBeGreaterThanOrEqual(1000);
        expect(a.v!.cheat).toMatchObject({ fast: true, luck: 1000 });
        await sleep(800);
        expect((await roll(adm, 6)).r!.length).toBeGreaterThanOrEqual(2);
        expect(await cheat(adm, { k: 'off' })).toBe('Wobble RNG cheats off');
        expect((await hi(adm)).v!.cheat).toBeUndefined();
        adm.close();
    });

    it('does nothing for someone who isn\'t admin, and ends when the admin logs out', async () => {
        const w = freshWorld();
        const { tok } = await account();
        const [p] = await Client.join(w, { tok });
        p.send({ t: 'a', a: 'rng', k: 'rig', id: rarest });
        await p.none('admin', 200);
        expect((await hi(p)).v!.cheat).toBeUndefined();
        await login(p);
        await cheat(p, { k: 'luck', n: 100 });
        p.send({ t: 'a', a: 'logout' });
        await p.next('admin', (m) => !!m.out);
        p.clear();
        expect((await hi(p)).v!.cheat).toBeUndefined();
        p.close();
    });

    it('gives auras, potions, charms and drops to an account by username, and resets it', async () => {
        const w = freshWorld();
        const { tok } = await account();
        const T = await account();
        const [adm] = await Client.join(w, { tok });
        const [t] = await Client.join(w, { tok: T.tok });
        await login(adm);
        expect(await cheat(adm, { k: 'aura', id: rarest, n: 2, u: T.u })).toBe(`Gave ${T.u} 2 × ${AURA.get(rarest)!.name}`);
        const got = await t.next('rng', (m) => !!m.note);
        expect(got.v!.s.a[rarest]).toBe(2);
        expect(got.v!.s.best).toBe(rarest);
        await cheat(adm, { k: 'potions', id: 'all', n: 99, u: T.u });
        await cheat(adm, { k: 'charms', u: T.u });
        expect(await cheat(adm, { k: 'drops', u: T.u })).toMatch(/^Gave .* RNG drops/);
        const drops = await t.next('rng', (m) => !!m.od);
        expect(drops.v!.s.p).toMatchObject({ lucky: 99, starburst: 99 });
        expect(drops.v!.s.ch).toHaveLength(4);
        const owned = await env.DB.prepare('SELECT COUNT(*) AS n FROM owned WHERE lu = ? AND item LIKE \'rng_%\'').bind(T.u.toLowerCase()).first<{ n: number }>();
        expect(owned!.n).toBeGreaterThanOrEqual(32);
        // saved like any roll
        await sleep(200);
        expect(JSON.parse((await rowOf(T.u.toLowerCase()))!.st).a[rarest]).toBe(2);
        expect(await cheat(adm, { k: 'reset', u: T.u })).toBe(`Wobble RNG reset for ${T.u}`);
        expect((await t.next('rng', (m) => !!m.note)).v!.s).toMatchObject({ rolls: 0, a: {}, ch: [] });
        expect(await cheat(adm, { k: 'aura', id: rarest, u: 'nobody_here_xx' })).toBe('No account called that');
        adm.close(); t.close();
    });
});

describe('admin accounts (ADMIN_USERS)', () => {
    it('makes a listed account admin as it logs in, without the password, and nobody else', async () => {
        const w = freshWorld();
        const boss = await account('TestBoss');
        const plain = await account();
        // an admin account whose username is still waiting for review is admin all the same
        const fresh = await account('someone_else', true);
        const [b] = await Client.join(w, { tok: boss.tok });
        expect(await b.next('admin')).toMatchObject({ ok: true, auto: true });
        b.send({ t: 'a', a: 'rng', k: 'luck', n: 10 });
        expect((await b.next('admin', (m) => !!m.note)).note).toBe('Luck ×10 on your rolls');
        const [p, wp] = await Client.join(w, { tok: plain.tok });
        await p.none('admin', 300);
        // everyone sees the admin badge on an admin account (so it shows in the player list), from the moment it joins
        expect(wp.players.find((q) => q.id === b.id)).toMatchObject({ adm: true });
        const [f] = await Client.join(w, { tok: fresh.tok });
        expect((await p.next('join')).p).toMatchObject({ id: f.id, adm: true });
        expect(await f.next('admin')).toMatchObject({ ok: true, auto: true, state: { you: { hid: false, badge: true } } });
        await p.none('pflag', 200);   // already on as it joined: no second word about it
        b.close(); p.close(); f.close();
    });
});
