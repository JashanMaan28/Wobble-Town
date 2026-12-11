// What a modified client can't do to anyone else in Wobble Beds: freeze them with a projectile or a push, hurt them
// from anywhere or as someone else, claim kills and loot, come back from the dead early, build or break out of reach,
// set off explosions, buy other teams' upgrades, or touch traps, arrows and block changes that aren't theirs.
// Each attack is next to the honest version of the same thing, which still works.

import { describe, expect, it } from 'vitest';
import type { Json } from '../../../shared/protocol';
import { B, HP, INTRO, RESPAWN, Y0 } from './constants';
import { BedsGame, noInput, type Hooks } from './game';
import { idx } from './grid';
import { BQ_BURST, PEER_HIT, PROJ_V } from './guard';
import { MID } from './map';
import { FL } from './netcode';
import { MAX_V, phys } from './physics';

let now = 1000;
function hooks(o: Partial<Hooks> = {}): Hooks {
    const f = () => {};
    return { send: null, isSim: () => true, simId: () => 'me', tone: f, noise: f, sfx: f, bits: f, burst: f, part: f, boom: f, feed: f, msg: f, toast: f, shake: f, hurt: f, myDeath: f, ended: f, now: () => now, ...o };
}

// three games joined by a message hub: the sim 's' (team 0, index 0), players 'a' (team 1, index 1) and 'b' (team 2, index 2)
const A_ = 1, B_ = 2;
function trio() {
    const ids = ['s', 'a', 'b'];
    const roster = [{ id: 's', name: 'S', bot: false, team: 0 }, { id: 'a', name: 'A', bot: false, team: 1 }, { id: 'b', name: 'B', bot: false, team: 2 }, { id: 'bot1', name: 'Bot', bot: true, team: 3 }];
    const q: { from: string; to: string; d: Json }[] = [];
    const games: Record<string, BedsGame> = {};
    for (const id of ids) {
        games[id] = new BedsGame({ theme: 'meadow', nTeams: 4, diff: 'normal', roster, me: id, watching: false }, hooks({
            send: (d, to) => { for (const t of ids) if (t !== id && (!to || to === t)) q.push({ from: id, to: t, d: JSON.parse(JSON.stringify(d)) }); },
            isSim: () => id === 's', simId: () => 's',
        }));
        games[id]!.clock = INTRO + 1;
        for (const e of games[id]!.ents) if (e.bot) e.bot = null;
    }
    const deliver = () => {
        for (let round = 0; round < 6 && q.length; round++) {
            for (const m of q.splice(0, q.length)) games[m.to]?.got(m.from, m.d as Record<string, Json>);
            for (const id of ids) games[id]?.step(1 / 60, noInput());
        }
    };
    let st = 0;
    const sync = () => {
        st += 50;
        for (const id of ids) {
            const g = games[id]!, list = g.ents.filter((e) => e.local).map((e) => g.stateOf(e));
            for (const t of ids) if (t !== id) games[t]!.gotStates(id, st, now, list);
        }
    };
    const put = (id: string, x: number, y: number, z: number) => { games[id]!.me!.pos.set(x, y, z); sync(); };
    return { games: games as Record<'s' | 'a' | 'b', BedsGame>, deliver, sync, put, q };
}
/** a's 'x' message about b dying */
const death = (by: number, res: number[]) => ({ k: 'x', i: B_, by, c: 'melee', f: 0, res, x: MID, y: Y0, z: MID });

describe('beds: projectiles and pushes from other games', () => {
    it('a projectile is held to the speed it can be thrown at and to the map, and a flood of them is cut off', () => {
        const { games, put } = trio(), Bg = games.b;
        put('a', MID + 0.5, Y0, MID + 0.5);
        Bg.got('a', { k: 'p', id: 777, kd: 'arrow', i: A_, p: [MID + 0.5, Y0 + 1.5, MID + 0.5], v: [1e200, 0, 0], c: 9 });
        const P = Bg.projs.find((x) => x.id === 777)!;
        expect(P.v.length()).toBeLessThanOrEqual(PROJ_V.arrow + 1e-6);
        expect(P.charge).toBe(1);
        const t0 = performance.now();
        for (let n = 0; n < 120; n++) Bg.step(1 / 60, noInput());
        expect(performance.now() - t0).toBeLessThan(2000);
        // far from where they stand: not theirs
        Bg.got('a', { k: 'p', id: 778, kd: 'fire', i: A_, p: [5, 40, 5], v: [0, 0, 1] });
        expect(Bg.projs.some((x) => x.id === 778)).toBe(false);
        // someone else's game can't throw a's
        games.s.got('b', { k: 'p', id: 779, kd: 'arrow', i: A_, p: [MID + 0.5, Y0 + 1.5, MID + 0.5], v: [0, 0, 30] });
        expect(games.s.projs.some((x) => x.id === 779)).toBe(false);
        // a flood stops at the cap
        for (let n = 0; n < 500; n++) Bg.got('a', { k: 'p', id: 1000 + n, kd: 'arrow', i: A_, p: [MID + 0.5, Y0 + 1.5, MID + 0.5], v: [0, 1, 30], c: 1 });
        expect(Bg.projs.filter((x) => x.by === A_).length).toBeLessThanOrEqual(96);
    });

    it('an honest throw keeps its speed', () => {
        const { games, put } = trio(), Bg = games.b;
        put('a', MID + 0.5, Y0, MID + 0.5);
        Bg.got('a', { k: 'p', id: 5000, kd: 'arrow', i: A_, p: [MID + 0.5, Y0 + 1.6, MID + 1], v: [0, 5, 40], c: 0.5 });
        const P = Bg.projs.find((x) => x.id === 5000)!;
        expect([P.v.x, P.v.y, P.v.z]).toEqual([0, 5, 40]);
        expect(P.charge).toBe(0.5);
    });

    it('a push is held to the hardest real hit, and the physics never take long whatever the speed', () => {
        const { games, put } = trio(), Bg = games.b, me = Bg.me!;
        put('a', MID + 0.5, Y0, MID + 0.5); put('b', MID + 2, Y0, MID + 0.5); me.spawnT = 0;
        Bg.got('a', { k: 'h', t: me.i, d: 1000, by: A_, kd: 'melee', kx: 1e9, ky: 1e9, kz: 1e9 });
        expect(me.alive).toBe(true);
        expect(me.hp).toBeCloseTo(HP - PEER_HIT.melee.d * 0.8);   // the most a melee hit does, through leather
        expect(Math.hypot(me.vel.x, me.vel.z)).toBeLessThanOrEqual(PEER_HIT.melee.kb + 1e-6);
        expect(me.vel.y).toBeLessThanOrEqual(PEER_HIT.melee.up + 1e-6);
        // the physics themselves: an absurd speed still takes no time and stays finite
        const m = { pos: { x: MID, y: Y0 + 5, z: MID }, vel: { x: 1e300, y: -1e300, z: NaN }, grounded: false, kbT: 0, slowT: 0, drawT: 0, eatT: 0, fallTop: Y0 + 5 };
        const t0 = performance.now();
        phys(Bg.grid, m, 1 / 60, 0, 0, false, false, false);
        expect(performance.now() - t0).toBeLessThan(200);
        expect(Number.isFinite(m.pos.x + m.pos.y + m.pos.z)).toBe(true);
        expect(Math.abs(m.vel.x)).toBeLessThanOrEqual(MAX_V);
    });
});

describe('beds: hits from other games', () => {
    it('a hit counts only from the attacker\'s own game, from about where they are, and never as the void or a fall', () => {
        const { games, put } = trio(), Bg = games.b, me = Bg.me!;
        put('a', MID + 0.5, Y0, MID + 0.5); put('b', MID + 2, Y0, MID + 0.5); me.spawnT = 0;
        Bg.got('s', { k: 'h', t: me.i, d: 5, by: A_, kd: 'melee' });          // the sim says a hit me
        Bg.got('a', { k: 'h', t: me.i, d: 1e3, by: me.i, kd: 'void' });       // I hit myself, into the void
        Bg.got('a', { k: 'h', t: me.i, d: 1e3, by: A_, kd: 'void' });
        Bg.got('a', { k: 'h', t: me.i, d: 1e3, by: A_, kd: 'fall' });
        expect(me.hp).toBe(HP);
        put('a', 10.5, Y0, 10.5);                                             // across the map
        Bg.got('a', { k: 'h', t: me.i, d: 4, by: A_, kd: 'melee' });
        expect(me.hp).toBe(HP);
        // the honest hit, from next to me
        put('a', MID + 0.5, Y0, MID + 0.5);
        Bg.got('a', { k: 'h', t: me.i, d: 4, by: A_, kd: 'melee', kx: 7, ky: 6.2, kz: 0 });
        expect(me.hp).toBeCloseTo(HP - 3.2);
        expect(me.vel.x).toBeCloseTo(7);
    });

    it('an arrow hit needs one of their arrows near you, does what that arrow does, and lands once', () => {
        const { games, put } = trio(), Bg = games.b, me = Bg.me!;
        put('a', MID + 0.5, Y0, MID + 0.5); put('b', MID + 6, Y0, MID + 0.5); me.spawnT = 0;
        const arrowHit = { k: 'h', t: me.i, d: 100, by: A_, kd: 'arrow', kx: 3, ky: 3.5, kz: 0 };
        Bg.got('a', arrowHit);
        expect(me.hp).toBe(HP);
        Bg.got('a', { k: 'p', id: 900, kd: 'arrow', i: A_, p: [MID + 1, Y0 + 1.5, MID + 0.5], v: [40, 0, 0], c: 0.4 });
        Bg.got('a', arrowHit);
        expect(me.hp).toBeCloseTo(HP - Math.round(2 + 5 * 0.4) * 0.8);
        Bg.got('a', arrowHit);
        expect(me.hp).toBeCloseTo(HP - Math.round(2 + 5 * 0.4) * 0.8);
    });
});

describe('beds: deaths, kills and loot', () => {
    it('a death names a killer only if they hurt the victim lately; the loot is what the victim could have picked up', () => {
        const { games, deliver } = trio(), A = games.a, S = games.s, Bg = games.b;
        // b picks up 7 iron (the sim hands it out, and everyone sees)
        const G = S.gens.find((x) => x.team === 2)!; G.r.iron = 7; S.genTake(G, S.ents[B_]!); deliver();
        expect(Bg.me!.res.iron).toBe(7);
        // b's game says a killed them, carrying a million of everything: a never came near
        for (const g of [A, S]) g.got('b', death(A_, [1e6, 1e6, 1e6, 1e6]));
        expect(A.me!.kills).toBe(0); expect(A.me!.res.iron).toBe(0);
        expect(S.ents[A_]!.kills).toBe(0);
        expect(S.ents[B_]!.alive).toBe(false);   // the death itself still counts
    });

    it('a real kill credits the killer everywhere, and they take what the victim really had', () => {
        const { games, put, sync, deliver } = trio(), A = games.a, S = games.s, Bg = games.b;
        const G = S.gens.find((x) => x.team === 2)!; G.r.iron = 7; S.genTake(G, S.ents[B_]!); deliver();
        put('a', MID + 0.5, Y0, MID + 0.5); put('b', MID + 2, Y0, MID + 0.5);
        const bOnA = A.ents[B_]!; bOnA.pos.set(MID + 2, Y0, MID + 0.5); Bg.me!.spawnT = 0;
        A.attack(A.me!, bOnA); sync(); deliver();
        expect(Bg.me!.hp).toBeLessThan(HP);
        // b's game lies about the loot: a still only gets the 7 b could have
        A.got('b', death(A_, [1e6, 0, 0, 0]));
        expect(A.me!.kills).toBe(1);
        expect(A.me!.res.iron).toBe(7);
        S.got('b', death(A_, [7, 0, 0, 0]));
        expect(S.ents[A_]!.kills).toBe(1);   // the sim saw a swing at b
    });

    it('once a life: no dying twice, and no coming back before a respawn', () => {
        const { games } = trio(), A = games.a, b = A.ents[B_]!;
        A.got('b', death(-1, [0, 0, 0, 0]));
        expect(b.alive).toBe(false); expect(b.deaths).toBe(1);
        A.got('b', { k: 'r', i: B_ });
        A.gotStates('b', 1, now, [{ ...A.stateOf(b), fl: FL.alive | FL.spawn }]);
        expect(b.alive).toBe(false);
        A.got('b', death(-1, [0, 0, 0, 0]));
        expect(b.deaths).toBe(1);
        now += RESPAWN * 1000;
        A.got('b', { k: 'r', i: B_ });
        expect(b.alive).toBe(true);
    });
});

describe('beds: the sim and the blocks', () => {
    it('block changes are taken only within reach, at a person\'s pace; beds too', () => {
        const { games, put, q } = trio(), S = games.s, T0 = S.teams[0]!, T2 = S.teams[2]!;
        put('a', MID + 0.5, Y0, MID + 0.5);
        // a good place for a block, on another island
        const far = idx(Math.floor(T0.spawn.x) + 3, Y0, Math.floor(T0.spawn.z));
        S.got('a', { k: 'bq', i: A_, a: [[far, B.WOOL + 1]] });
        expect(S.grid.v[far]).toBe(0);
        expect(q.some((m) => m.to === 'a' && (m.d as Record<string, Json>).k === 'bn')).toBe(true);
        S.got('a', { k: 'bq', i: A_, a: [[T2.bed[0]!, 0]] });
        expect(S.teams[2]!.bedAlive).toBe(true);
        // the same block, asked for from next to it, is fine
        put('a', T0.spawn.x + 3, Y0, T0.spawn.z + 2);
        S.got('a', { k: 'bq', i: A_, a: [[far, B.WOOL + 1]] });
        expect(S.grid.v[far]).toBe(B.WOOL + 1);
        put('a', MID + 0.5, Y0, MID + 0.5);
        // within reach
        const near = idx(MID, Y0, MID + 2);
        S.got('a', { k: 'bq', i: A_, a: [[near, B.WOOL + 1]] });
        expect(S.grid.v[near]).toBe(B.WOOL + 1);
        // a flood: only a burst gets through
        q.length = 0;
        const ops: number[][] = []; for (let n = 0; n < 200; n++) ops.push([near, n % 2 ? B.WOOL + 1 : 0]);
        S.got('a', { k: 'bq', i: A_, a: ops as unknown as Json });
        const bn = q.find((m) => m.to === 'a' && (m.d as Record<string, Json>).k === 'bn')!.d as { a: unknown[] };
        expect(bn.a.length).toBeGreaterThanOrEqual(200 - BQ_BURST);
        // and the bed, from next to it
        put('a', S.teams[2]!.bedPos.x, Y0, S.teams[2]!.bedPos.z + 2);
        now += 5000;
        S.got('a', { k: 'bq', i: A_, a: [[T2.bed[0]!, 0]] });
        expect(S.teams[2]!.bedAlive).toBe(false);
    });

    it('blocks a TNT of theirs breaks get through wherever they stand; an explosion with no TNT or fireball behind it does nothing', () => {
        const { games, put, deliver } = trio(), A = games.a, S = games.s, Bg = games.b, me = Bg.me!;
        for (const g of [A, S, Bg]) g.grid.set(MID + 2, Y0, MID, B.WOOL + 1);
        put('a', MID + 0.5, Y0, MID + 3);
        A.addTnt(A.me!, MID + 0.5, Y0, MID + 0.5, 0); deliver();
        expect(S.tnts.length).toBe(1);
        put('a', MID + 0.5, Y0, MID + 40);   // runs off
        for (let n = 0; n < 200; n++) for (const g of [A, S, Bg]) g.step(1 / 60, noInput());
        deliver();
        for (const g of [A, S, Bg]) expect(g.grid.get(MID + 2, Y0, MID)).toBe(0);
        // made-up explosions next to b
        put('b', MID + 10.5, Y0, MID + 10.5); me.spawnT = 0; me.vel.set(0, 0, 0);
        const at = { x: MID + 10.5, y: Y0 + 1, z: MID + 10.5 };
        Bg.got('a', { k: 'ex', ...at, kd: 'tnt', by: A_, tid: 424242 });
        Bg.got('a', { k: 'ex', ...at, kd: 'fire', by: A_, tid: 0 });
        Bg.got('s', { k: 'ex', ...at, kd: 'fire', by: A_, tid: 0 });
        expect(me.hp).toBe(HP); expect(me.vel.length()).toBe(0);
    });

    it('someone else\'s fireball knocks you back, but not while you\'re just back from a respawn', () => {
        const { games, put, deliver } = trio(), A = games.a, Bg = games.b, me = Bg.me!;
        put('a', MID + 0.5, Y0, MID + 0.5); put('b', MID + 3, Y0, MID + 0.5);
        const throwIt = () => { A.shoot(A.me!, 'fire', A.me!.pos.clone().setY(Y0 + 1.6), A.me!.pos.clone().set(17, 0, 0)); deliver(); };
        me.spawnT = 1.5;
        throwIt(); A.explode(MID + 2.5, Y0 + 1, MID + 0.5, 'fire', A_, 0); deliver();
        expect(me.hp).toBe(HP); expect(me.spawnT).toBeGreaterThan(0);
        me.spawnT = 0; me.vel.set(0, 0, 0);
        throwIt(); A.explode(MID + 2.5, Y0 + 1, MID + 0.5, 'fire', A_, 0); deliver();
        expect(me.hp).toBeLessThan(HP);
    });
});

describe('beds: upgrades, traps, arrows and pending blocks', () => {
    it('team upgrades: your own team\'s, one level at a time, with diamonds you can have', () => {
        const { games, deliver } = trio(), A = games.a, S = games.s, Bg = games.b;
        S.got('b', { k: 'up', t: 1, u: 'sharp', l: 1, by: B_ });      // b buys for a's team
        S.got('b', { k: 'up', t: 1, u: 'sharp', l: 1, by: A_ });      // as a
        S.got('a', { k: 'up', t: 1, u: 'prot', l: 3, by: A_ });       // straight to the top
        S.got('a', { k: 'up', t: 1, u: 'prot', l: 1, by: A_ });       // with no diamonds
        S.got('a', { k: 'up', t: 1, u: '__proto__', l: 1, by: A_ });
        expect(S.teams[1]!.up).toMatchObject({ sharp: 0, prot: 0 });
        // a picks up 4 diamonds and buys Sharp Blades: everyone has it
        const G = S.gens.find((x) => x.kind === 'dia')!; G.r.dia = 4; S.genTake(G, S.ents[A_]!); deliver();
        expect(A.me!.res.dia).toBe(4);
        expect(A.buyUpgrade(A.me!, 'sharp')).toBe(''); deliver();
        for (const g of [S, Bg]) expect(g.teams[1]!.up.sharp).toBe(1);
        // spent: another is out of reach
        S.got('a', { k: 'up', t: 1, u: 'prot', l: 1, by: A_ });
        expect(S.teams[1]!.up.prot).toBe(0);
    });

    it('a trap goes off only for the intruder\'s own game, on that island; arrows and pending blocks answer only to their owner', () => {
        const { games, put } = trio(), A = games.a, S = games.s, Bg = games.b, T2 = S.teams[2]!;
        for (const g of [A, S, Bg]) g.teams[2]!.up.trap = 1;
        put('a', MID + 0.5, Y0, MID + 0.5);
        S.got('b', { k: 'tr', t: 2, i: A_ });   // b says a walked in
        S.got('a', { k: 'tr', t: 2, i: A_ });   // a, from the middle
        Bg.got('a', { k: 'tr', t: 1, i: B_ });  // slowing b
        expect(S.teams[2]!.up.trap).toBe(1); expect(Bg.me!.slowT).toBe(0);
        put('a', T2.center.x, Y0, T2.center.z);
        S.got('a', { k: 'tr', t: 2, i: A_ });
        expect(S.teams[2]!.up.trap).toBe(0);
        // an arrow of a's on b's screen: only a ends it
        Bg.got('a', { k: 'p', id: 321, kd: 'arrow', i: A_, p: [T2.center.x, Y0 + 1.5, T2.center.z], v: [0, 0, 30], c: 1 });
        Bg.got('s', { k: 'pd', id: 321 });
        expect(Bg.projs.some((x) => x.id === 321)).toBe(true);
        Bg.got('a', { k: 'pd', id: 321 });
        expect(Bg.projs.some((x) => x.id === 321)).toBe(false);
        // a's block waiting on the sim: only the sim turns it down
        A.me!.inv.wool = 2; put('a', MID + 0.5, Y0, MID + 2.5);
        expect(A.place(A.me!, MID, Y0, MID, 'wool')).toBe(true);
        A.got('b', { k: 'bn', i: A_, a: [[idx(MID, Y0, MID), B.WOOL + 1]] });
        expect(A.grid.get(MID, Y0, MID)).toBe(B.WOOL + 1);
        A.got('s', { k: 'bn', i: A_, a: [[idx(MID, Y0, MID), B.WOOL + 1]] });
        expect(A.grid.get(MID, Y0, MID)).toBe(0);
    });
});
