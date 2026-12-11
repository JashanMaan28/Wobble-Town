// A modified client can send anything. These check that hits and powers from other screens are held to what the
// player could really do, and that the honest version of each still works.
import { describe, expect, it } from 'vitest';
import type { Json } from '../../../shared/protocol';
import type { RosterEntry } from '../types';
import { MAX_CURVE, MAX_SHOT_V, N_AHEAD, SmashGame, type MyInput } from './game';
import { DT, L, newShuttle, normCfg, simStep, type Shuttle } from './rules';

const idle = (): MyInput => ({ x: 0, y: 0, jump: false, swing: false, set: false, dash: false, power: false, ult: false, swingHeld: false });

/** B's screen: A (team 0, the sim) serves first; B is on team 1 */
function bScreen() {
    const roster: RosterEntry[] = [
        { id: 'A', name: 'Ann', bot: false, team: 0, idx: 0, pick: {} },
        { id: 'B', name: 'Bob', bot: false, team: 1, idx: 0, pick: {} },
    ];
    let clock = 10_000;
    const b = new SmashGame({ roster, cfg: normCfg({ size: 1, target: 7 }), me: 'B', watching: false, isSim: () => false, simId: () => 'A', serveTeam: 0 }, { send: () => {}, clock: () => clock });
    const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 1000 / 60; b.step(DT, { my: idle(), now: clock }); } };
    step(60 * 3.1);
    const A = b.ents[0];
    return { b, A, step, tick: (ms: number) => { clock += ms; } };
}

/** A's serve as A's screen would send it: from the shuttle on A's racket */
const serve = (b: SmashGame, n: number, v = [0, 6, -9]): Record<string, Json> =>
    ({ k: 'L', n, s: [b.sh.px, b.sh.py, b.sh.pz, v[0], v[1], v[2], 0], i: 0, kd: 'serve', tm: [1, 0], lt: 0, j: 0, ra: 1, at: 0 });

/** where a launch from p with velocity v goes: the first `k` steps */
function path(p: number[], v: number[], k: number): number[][] {
    const s: Shuttle = { ...newShuttle(), px: p[0], py: p[1], pz: p[2], vx: v[0], vy: v[1], vz: v[2] };
    const out: number[][] = [];
    for (let i = 0; i < k; i++) { simStep(s, DT); out.push([s.px, s.py, s.pz]); }
    return out;
}

describe('smash: launch numbers (M14)', () => {
    it('a launch numbered far past ours is ignored (2^53 would lock everyone else out); the honest next one works', () => {
        const { b } = bScreen();
        const n = b.sh.n;
        b.got('A', serve(b, 2 ** 53));
        b.got('A', serve(b, n + N_AHEAD + 1));
        expect(b.sh.n).toBe(n);
        expect(b.phase).toBe('serve');
        b.got('A', serve(b, n + 1));
        expect(b.sh.n).toBe(n + 1);
        expect(b.phase).toBe('rally');
    });
});

describe('smash: launches (M13)', () => {
    it('the shuttle can\'t be teleported: a hit must be from its flight and within the hitter\'s reach', () => {
        const { b, A } = bScreen();
        b.got('A', serve(b, 1));
        const P = b.pred, v = [0, 4, -8];
        // far from the flight (and from A), on B's side: no
        b.got('A', { k: 'L', n: 2, s: [0, 1, -8, ...v, 0], i: 0, kd: 'lob', tm: [2, 0], lt: 0 });
        expect(b.sh.n).toBe(1);
        // on the flight but over on B's side, far from A: no
        const far = Array.from({ length: P.n }, (_, i) => i).find((i) => P.zs[i] < -2)!;
        b.got('A', { k: 'L', n: 2, s: [P.xs[far], P.ys[far], P.zs[far], ...v, 0], i: 0, kd: 'lob', tm: [2, 0], lt: 0 });
        expect(b.sh.n).toBe(1);
        // the honest one: on the flight, near A
        expect(Math.hypot(P.xs[3] - A.p.x, P.zs[3] - A.p.z)).toBeLessThan(6);
        b.got('A', { k: 'L', n: 2, s: [P.xs[3], P.ys[3], P.zs[3], ...v, 0], i: 0, kd: 'lob', tm: [2, 0], lt: 0 });
        expect(b.sh.n).toBe(2);
    });

    it('a launch faster or bending harder than any real shot is cut back', () => {
        const { b } = bScreen();
        b.got('A', { ...serve(b, 1), s: [b.sh.px, b.sh.py, b.sh.pz, 0, 1e6, -1e6, 1e9] });
        expect(Math.hypot(b.sh.vx, b.sh.vy, b.sh.vz)).toBeLessThanOrEqual(MAX_SHOT_V + 1e-6);
        expect(Math.abs(b.sh.curve)).toBeLessThanOrEqual(MAX_CURVE);
    });

    it('the team that hit it is the hitter\'s; touches can\'t be pinned on the other side or wound back', () => {
        const { b, tick } = bScreen();
        b.got('A', { ...serve(b, 1), tm: [0, 3], lt: 1 });
        expect(b.lastHitTeam).toBe(0);
        expect(b.touches).toEqual([1, 0]);
        tick(400);
        const P = b.pred;
        b.got('A', { k: 'L', n: 2, s: [P.xs[3], P.ys[3], P.zs[3], 0, 8, 0, 0], i: 0, kd: 'set', tm: [0, 3], lt: 1 });
        expect(b.lastHitTeam).toBe(0);
        expect(b.touches[1]).toBe(0);
        expect(b.touches[0]).toBeGreaterThanOrEqual(1);
    });

    it('two hits that arrive out of order: the later one waits for the earlier, then both apply', () => {
        const { b, tick } = bScreen();
        b.got('A', serve(b, 1));
        const P = b.pred, p1 = [P.xs[3], P.ys[3], P.zs[3]], v1 = [0, 8, 0];
        const q = path(p1, v1, 40)[30], v2 = [0, 5, -9];
        const second = { k: 'L', n: 3, s: [...q, ...v2, 0], i: 0, kd: 'lob', tm: [3, 0], lt: 0 } as Record<string, Json>;
        tick(400);
        b.got('A', second);                     // not on the flight this screen knows yet
        expect(b.sh.n).toBe(1);
        b.got('A', { k: 'L', n: 2, s: [...p1, ...v1, 0], i: 0, kd: 'set', tm: [2, 0], lt: 0 });
        expect(b.sh.n).toBe(3);
        expect(b.sh.vz).toBeCloseTo(-9, 1);
    });

    it('hitting it again and again on your own side counts every touch, however few the hitter claims', () => {
        const { b } = bScreen();
        b.got('A', serve(b, 1));
        for (let n = 2; n <= 4; n++) {
            const P = b.pred;
            b.got('A', { k: 'L', n, s: [P.xs[3], P.ys[3], P.zs[3], 0, 8, 0, 0], i: 0, kd: 'set', tm: [1, 0], lt: 0 });
            expect(b.sh.n).toBe(n);
        }
        expect(b.touches[0]).toBe(4);           // the sim calls TOO MANY TOUCHES on this
    });
});

describe('smash: powers from the network', () => {
    it('Freeze from the owner works once, then not again before its cooldown; not someone else\'s power', () => {
        const { b, tick, step } = bScreen();
        const me = b.me!;
        b.got('A', { k: 'FX', i: 0, kd: 'freeze', x: 0, z: 5 });
        expect(me.frozenT).toBeCloseTo(1.5);
        step(120);
        expect(me.frozenT).toBeLessThanOrEqual(0);
        b.got('A', { k: 'FX', i: 0, kd: 'freeze', x: 0, z: 5 });
        expect(me.frozenT).toBeLessThanOrEqual(0);          // spammed: ignored
        b.got('A', { k: 'FX', i: 0, kd: 'blink', x: 0, z: 5 });
        b.got('B', { k: 'FX', i: 0, kd: 'tremor', x: 0, z: 5 });
        expect(me.slowT).toBe(0);
        tick(20_000);
        b.got('A', { k: 'FX', i: 0, kd: 'freeze', x: 1e9, z: -1e9 });
        expect(me.frozenT).toBeCloseTo(1.5);                 // honest: after the cooldown
        expect(Math.abs(b.ents[0].p.x)).toBeLessThan(6);
        expect(b.ents[0].p.z).toBeGreaterThanOrEqual(0); expect(b.ents[0].p.z).toBeLessThanOrEqual(L + 3);
    });
});
