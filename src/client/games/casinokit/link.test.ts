// The casino tables' link: online only the server deals (a player's message can't change anyone's table), alone this
// browser runs the same dealer.

import { describe, expect, it } from 'vitest';
import { TableLink, SERVER } from './link';
import type { MatchContext } from '../types';
import { RouletteHost } from '../roulette/host';
import { isRoulettePub, type RoulettePub } from '../roulette/sim';

type Handler = (...a: unknown[]) => void;

/** a context with a fake mesh and net: `peer(from, d)` is a player's message, `server(m)` the server's */
function online() {
    const on: Record<string, Handler[]> = {};
    const sent: { k: string; d: unknown }[] = [];
    const meshOn: Handler[] = [];
    const net = {
        serverNow: () => 5_000_000,
        on: (ev: string, f: Handler) => { (on[ev] ??= []).push(f); return () => {}; },
        table: (k: string, d: unknown) => sent.push({ k, d }),
    };
    const mesh = { on: (_: string, f: Handler) => { meshOn.push(f); return () => {}; }, send: () => {} };
    const ctx = { me: 'me', watching: false, net, mesh, isSim: () => true, simId: () => 'me', nameOf: (id: string) => id } as unknown as MatchContext;
    return {
        ctx, sent,
        peer: (from: string, d: unknown) => { for (const f of meshOn) f(from, d); },
        server: (m: unknown) => { for (const f of on.table ?? []) f(m); },
    };
}

const fakePub = (v: number, stack: number): RoulettePub => {
    const H = new RouletteHost(undefined, { rng: () => 0.5, nameOf: (id) => id });
    H.hello('me', { w: stack, want: 0 }, 1);
    const p = H.takePub()!;
    p.v = v;
    return p;
};

describe('TableLink', () => {
    it('online: sends hellos and actions to the server, and never deals itself', () => {
        const O = online();
        const got: RoulettePub[] = [];
        let made = 0;
        const L = new TableLink<RoulettePub>(O.ctx, 'roulette', { isPub: isRoulettePub, onPub: (p) => got.push(p) }, () => { made++; return new RouletteHost(undefined, { rng: Math.random, nameOf: (id) => id }); });
        L.hello({ w: 1e11, want: 0 });
        L.act({ a: 'put', b: { red: 100 } });
        expect(made).toBe(0);
        expect(O.sent.map((s) => s.k)).toEqual(['hi', 'act']);
        L.frame(0.1);
        expect(got).toHaveLength(0);
    });

    it('online: a table state from another player is ignored; only the server\'s counts, for this table, newest first', () => {
        const O = online();
        const got: { p: RoulettePub; from: string }[] = [];
        new TableLink<RoulettePub>(O.ctx, 'roulette', { isPub: isRoulettePub, onPub: (p, from) => got.push({ p, from }) }, () => { throw new Error('no dealing online'); });
        // the attack: a player's fake states wiping my stack
        O.peer('cheat', { k: 'pub', s: fakePub(99, 1e12) });
        O.peer('cheat', { k: 'pub', s: fakePub(100, 0) });
        expect(got).toHaveLength(0);
        // the server's, for another table: not mine
        O.server({ g: 'poker', e: 1, k: 'pub', s: fakePub(1, 5) });
        expect(got).toHaveLength(0);
        O.server({ g: 'roulette', e: 1, k: 'pub', s: fakePub(2, 500) });
        O.server({ g: 'roulette', e: 1, k: 'pub', s: fakePub(1, 400) });   // older: dropped
        expect(got.map((x) => [x.p.v, x.from])).toEqual([[2, SERVER]]);
        // a restarted table starts its versions again
        O.server({ g: 'roulette', e: 2, k: 'pub', s: fakePub(1, 600) });
        expect(got).toHaveLength(2);
    });

    it('online: the credits the server holds for me come through onBalance (bad numbers dropped)', () => {
        const O = online();
        const bal: number[] = [];
        new TableLink<RoulettePub>(O.ctx, 'roulette', { isPub: isRoulettePub, onPub: () => {}, onBalance: (c) => bal.push(c) }, () => { throw new Error('x'); });
        O.server({ g: 'roulette', e: 1, k: 'bal', c: 1234 });
        O.server({ g: 'roulette', e: 1, k: 'bal', c: -5 });
        O.server({ g: 'roulette', e: 1, k: 'bal', c: 'lots' });
        expect(bal).toEqual([1234]);
    });

    it('alone: runs the dealer here, with the same rules', async () => {
        const ctx = { me: 'me', watching: false, net: null, mesh: null, nameOf: (id: string) => id } as unknown as MatchContext;
        const got: RoulettePub[] = [];
        const L = new TableLink<RoulettePub>(ctx, 'roulette', { isPub: isRoulettePub, onPub: (p) => got.push(p) }, () => new RouletteHost(undefined, { rng: () => 0.3, nameOf: (id) => id }), () => 1000);
        L.hello({ w: 5000, want: 2 });
        await Promise.resolve();
        expect(got.at(-1)!.seats[2]).toMatchObject({ id: 'me', stack: 5000 });
        L.act({ a: 'put', b: { red: 700 } });
        await Promise.resolve();
        expect(got.at(-1)!.seats[2]!.stack).toBe(4300);
    });
});
