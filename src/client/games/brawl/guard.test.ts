// A modified client can send anything. These check that what other games send about the fighters this game runs is
// held to what the game allows, and that the honest version of each message still works.
import { describe, expect, it } from 'vitest';
import type { Json } from '../../../shared/protocol';
import { randomAvatar } from '../../engine/avatar/items';
import type { LobbyPlayer } from '../types';
import { NullFx } from './fx';
import { HIT_MAX, NET_REACH, PUSH_MAX_STUN, PUSH_MAX_V } from './guard';
import { buildRoster, STOCKS } from './rules';
import { Brawl, type SimHooks } from './sim';
import { stageData } from './stagedata';
import champsSrc from './champs.ts?raw';
import simSrc from './sim.ts?raw';

const player = (id: string): LobbyPlayer => ({ id, name: 'P ' + id, pick: { champ: 'blaze' }, party: null, av: randomAvatar(id, () => 0.5) });

/** b's game in a match with a (a runs fighter 0, b runs fighter 1; a is the sim) */
function bView(n = 2) {
    const ids = ['a', 'b', 'c', 'd'].slice(0, n);
    const roster = buildRoster({ cfg: { count: n }, players: ids.map(player), seed: 2 });
    let now = 1000;
    const sent: { d: Json; to?: string }[] = [];
    const hooks: SimHooks = { fx: new NullFx(), snd: () => {}, msg: () => {}, feed: () => {}, hurt: () => {}, send: (d, to) => { sent.push({ d, to }); }, isSim: () => false, now: () => now };
    const S = stageData('temple', 'small');
    const B = new Brawl({ roster, mode: 'solo', stage: S, me: 'b', watching: false, sim: 'a', order: S.spawns }, hooks);
    B.phase = 'fight'; B.cd = 0;
    const fa = B.fighters[0], fb = B.fighters[1];
    fa.pos.set(0, 0, 0); fb.pos.set(4, 0, 0);
    return { B, fa, fb, sent, tick: (ms: number) => { now += ms; } };
}
const hit = (s: Record<string, Json>, o: Partial<Record<string, Json>> = {}): Record<string, Json> => ({ k: 'hit', ti: 1, ai: 0, s, d: [1, 0], ...o });

describe('brawl: hits from the network (M5)', () => {
    it('an honest hit still lands', () => {
        const { B, fb } = bView();
        B.got('a', hit({ dmg: 12, kb: 25, g: 0.3 }), 'a');
        expect(fb.pct).toBe(12);
        expect(fb.vel.x).toBeGreaterThan(10);
    });

    it('a hit for an attacker the sender does not run is ignored', () => {
        const { B, fb } = bView(3);
        B.got('c', hit({ dmg: 12, kb: 25 }), 'a');                 // c claims to be a's fighter
        B.got('b', hit({ dmg: 12, kb: 25 }), 'a');
        expect(fb.pct).toBe(0);
    });

    it('huge numbers are cut to what a real move does', () => {
        const { B, fb } = bView();
        B.got('a', hit({ dmg: 1e6, kb: 1e4, g: 50, stun: 1e9, freeze: 1e9, slow: 1e9, pull: 1e3, unblock: true }), 'a');
        expect(fb.pct).toBeLessThanOrEqual(HIT_MAX.dmg);
        expect(fb.freezeT).toBeLessThanOrEqual(HIT_MAX.freeze);
        expect(fb.stun).toBeLessThanOrEqual(HIT_MAX.freeze);
        expect(fb.slowT).toBeLessThanOrEqual(HIT_MAX.slow);
        expect(fb.vel.length()).toBeLessThan(200);
    });

    it('junk numbers (kb: "x", NaN-making directions) never put a fighter at NaN; it can still be knocked out', () => {
        const { B, fb } = bView();
        B.got('a', hit({ dmg: 'x' as unknown as number, kb: 'x', g: 'y', ang: 'z' } as Record<string, Json>, { d: ['q', null] as Json }), 'a');
        B.got('a', hit({ dmg: 5, kb: 1e308, g: 1e308 }, { d: [1e308, -1e308] }), 'a');
        for (const v of [fb.pos.x, fb.pos.y, fb.pos.z, fb.vel.x, fb.vel.y, fb.vel.z, fb.pct]) expect(Number.isFinite(v)).toBe(true);
        fb.pos.set(0, -100, 0);
        B.step(1 / 60);
        expect(fb.stocks).toBe(STOCKS - 1);
    });

    it('from too far away it misses, unless the attacker just used its ultimate (Storm Call hits the whole stage)', () => {
        const { B, fa, fb, tick } = bView();
        fa.pos.set(-(NET_REACH + 30), 0, 0);
        B.got('a', hit({ dmg: 10, kb: 5 }), 'a');
        expect(fb.pct).toBe(0);
        B.got('a', { k: 'ab', i: 0, n: 4, c: 0, y: 0, a: { d: [1, 0, 0], f: [1, 0], t: 1, p: [0, 0, 0] } }, 'a');
        tick(800);
        B.got('a', hit({ dmg: 10, kb: 5 }), 'a');
        expect(fb.pct).toBe(10);
    });

    it('a flood of hits is held to a real rate', () => {
        const { B, fb } = bView();
        for (let i = 0; i < 100; i++) B.got('a', hit({ dmg: 1, kb: 0 }), 'a');
        expect(fb.pct).toBeLessThanOrEqual(12);
    });
});

describe('brawl: pushes from the network (M6)', () => {
    const push = (o: Record<string, Json> = {}): Record<string, Json> => ({ k: 'push', ti: 1, ai: 0, v: [20, 9, 0], st: 0.25, add: 0, ...o });

    it('an honest push still moves the fighter', () => {
        const { B, fb } = bView();
        B.got('a', push(), 'a');
        expect(fb.vel.x).toBeCloseTo(20); expect(fb.stun).toBeCloseTo(0.25);
    });

    it('a push from someone who does not run the pusher, or names no pusher, is ignored', () => {
        const { B, fb } = bView(3);
        B.got('c', push(), 'a');
        B.got('a', push({ ai: -1 }), 'a');
        expect(fb.vel.length()).toBe(0);
    });

    it('speed and stun are clamped, junk is zero', () => {
        const { B, fb, tick } = bView();
        B.got('a', push({ v: [1e9, 1e9, -1e9], st: 1e9 }), 'a');
        expect(fb.vel.length()).toBeLessThanOrEqual(PUSH_MAX_V + 1e-6);
        expect(fb.stun).toBeLessThanOrEqual(PUSH_MAX_STUN);
        tick(500);
        B.got('a', push({ v: ['x', null, 'y'] as Json, st: 'z' }), 'a');
        for (const v of [fb.vel.x, fb.vel.y, fb.vel.z]) expect(Number.isFinite(v)).toBe(true);
    });

    it('the sender puts who pushed in the message', () => {
        const roster = buildRoster({ cfg: { count: 2 }, players: [player('a'), player('b')], seed: 2 });
        const sent: Json[] = [];
        const S = stageData('temple', 'small');
        const A = new Brawl({ roster, mode: 'solo', stage: S, me: 'a', watching: false, sim: 'a', order: S.spawns },
            { fx: new NullFx(), snd: () => {}, msg: () => {}, feed: () => {}, hurt: () => {}, send: (d) => { sent.push(d); }, isSim: () => true, now: () => 1000 });
        A.push(A.fighters[0], A.fighters[1], A.fighters[0].pos.clone().set(5, 1, 0), 0.2);
        expect(sent).toContainEqual(expect.objectContaining({ k: 'push', ti: 1, ai: 0 }));
    });
});

describe('brawl: moves, KOs (low)', () => {
    const ab = (n: number): Record<string, Json> => ({ k: 'ab', i: 0, n, c: 0, y: 0, a: { d: [1, 0, 0], f: [1, 0], t: -1, p: [0, 0, 0] } });

    it('an ultimate can\'t be replayed again within its lock; abilities not faster than their cooldown', () => {
        const { B, fa, tick } = bView();
        const ults = () => fa.ultLock;
        B.got('a', ab(4), 'a');
        const first = ults();
        expect(first).toBeGreaterThan(0);
        fa.act = null; tick(1000); B.t = 1;
        B.got('a', ab(4), 'a');
        expect(ults()).toBe(first);                     // refused: no second ultimate a second later
        tick(4000); fa.act = null; B.t = 10;
        B.got('a', ab(4), 'a');
        expect(ults()).toBeCloseTo(14.5);               // honest: the next one after the lock
        // Fireball (2.2 s cooldown): twice in a row, only the first plays
        fa.act = null;
        B.got('a', ab(0), 'a');
        const p = B.proj.length;
        fa.act = null; B.timers = []; tick(100);
        B.got('a', ab(0), 'a');
        expect(fa.act).toBeNull();
        expect(B.proj.length).toBe(p);
        B.got('a', { ...ab(9) }, 'a');                   // no such move
        B.got('c', ab(0), 'a');                          // not theirs
    });

    it('a KO is credited only to an enemy that really hit the fighter; lives never go up; once a life', () => {
        const { B, fa, fb, tick } = bView();
        B.got('a', { k: 'ko', i: 0, by: 1, st: 99 }, 'a');
        expect(fa.dead).toBe(true);
        expect(fa.stocks).toBe(STOCKS);                 // asked for 99: kept at what it had
        expect(fb.kos).toBe(0);                         // b never hit a: no KO for b
        B.got('a', { k: 'ko', i: 0, by: 1, st: 2 }, 'a');
        expect(fa.falls).toBe(1);                       // the same life: ignored
        // b really hits a, then a's game says b knocked it out
        tick(3000); fa.dead = false; fa.inv = 0;
        B.applyHit(fb, fa, { dmg: 10, kb: 20 }, fb.pos.clone());
        B.got('a', { k: 'ko', i: 0, by: 1, st: 1 }, 'a');
        expect(fb.kos).toBe(1);
        expect(fa.stocks).toBe(1);
        // credit to itself or from a stranger: nothing
        tick(3000);
        B.got('a', { k: 'ko', i: 0, by: 0, st: 0 }, 'a');
        expect(fa.kos).toBe(0);
        B.got('c', { k: 'ko', i: 1, by: 0, st: 0 }, 'a');
        expect(fb.dead).toBe(false);
    });

    it('the clamp for hits covers every number the moves use', () => {
        let n = 0;
        for (const src of [champsSrc, simSrc]) {
            for (const m of src.matchAll(/\b(dmg|kb|g|ang|stun|freeze|slow|pull):\s*(\d+(?:\.\d+)?)\s*(\*\s*k)?/g)) {
                const k = m[1] as keyof typeof HIT_MAX, v = Number(m[2]) * (m[3] ? 1.3 : 1);   // the punch combo times m1Dmg (at most 1.3)
                expect(v, `${k}: ${m[2]}`).toBeLessThanOrEqual(HIT_MAX[k]);
                n++;
            }
        }
        expect(n).toBeGreaterThan(100);
        // Earthquake's three waves come from a table: [radius, kb, g]
        expect(26).toBeLessThanOrEqual(HIT_MAX.kb); expect(0.7).toBeLessThanOrEqual(HIT_MAX.g);
    });
});
