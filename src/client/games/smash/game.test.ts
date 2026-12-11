import { describe, expect, it } from 'vitest';
import { DEFAULT_AVATAR } from '../../engine/avatar/items';
import type { Json } from '../../../shared/protocol';
import type { RosterEntry } from '../types';
import { smashCheats } from './cheats';
import { SmashGame, type Hooks, type MyInput, type Res } from './game';
import { DT, L, buildRoster, normCfg } from './rules';

const idle = (): MyInput => ({ x: 0, y: 0, jump: false, swing: false, set: false, dash: false, power: false, ult: false, swingHeld: false });

function solo(size: number, target = 7, hooks: Hooks = {}) {
    const roster = buildRoster({ cfg: { size, target }, players: [{ id: 'me', name: 'Me', pick: {}, party: null, av: DEFAULT_AVATAR }], seed: 77 });
    const team = roster.find((e) => e.id === 'me')!.team as number;
    const g = new SmashGame({ roster, cfg: normCfg({ size, target, diff: 'hard' }), me: 'me', watching: false, isSim: () => true, simId: () => 'me', serveTeam: team }, hooks);
    return g;
}

describe('a match', () => {
    it('counts down, then the server holds the shuttle at the back line', () => {
        const g = solo(1);
        expect(g.phase).toBe('countdown');
        for (let i = 0; i < 60 * 3.1; i++) g.step(DT, { my: idle() });
        expect(g.phase).toBe('serve');
        expect(g.sh.held).toBe(g.me);
        expect(Math.abs(g.me!.p.z)).toBeCloseTo(L - 0.6, 1);
    });

    it('I serve with a tap: the shuttle flies over to their side, the rally is on', () => {
        const g = solo(1);
        for (let i = 0; i < 60 * 3.1; i++) g.step(DT, { my: idle() });
        g.look.a = g.me!.side < 0 ? Math.PI : 0;
        g.step(DT, { my: { ...idle(), swing: true, swingHeld: true } });
        g.step(DT, { my: idle() });
        expect(g.phase).toBe('rally');
        expect(g.sh.held).toBeNull();
        expect(g.lastKind).toBe('serve');
        expect(g.pred.land.z * g.me!.side).toBeLessThan(0);
    });

    it('holding the swing charges it; full charge on a high shuttle is a smash', () => {
        const g = solo(1), me = g.me!;
        for (let i = 0; i < 60 * 3.1; i++) g.step(DT, { my: idle() });
        g.phase = 'rally'; g.sh.held = null; g.sh.down = true;   // parked while I charge
        g.look.a = me.side < 0 ? Math.PI : 0; g.look.pitch = 0.7;
        const held = { ...idle(), swingHeld: true };
        g.step(DT, { my: { ...held, swing: true } });
        for (let i = 0; i < 50; i++) g.step(DT, { my: held });
        expect(me.charging).toBe(true);
        expect(me.chargeT).toBeGreaterThan(0.75);
        // the shuttle hangs right over my head
        Object.assign(g.sh, { px: me.p.x, py: 3.2, pz: me.p.z - 0.5 * me.side, vx: 0, vy: 0, vz: 0, down: false });
        g.step(DT, { my: idle() });
        expect(g.lastKind).toBe('smash');
        expect(Math.hypot(g.sh.vx, g.sh.vy, g.sh.vz)).toBeGreaterThan(30);
        expect(me.stats.smashes).toBe(1);
    });

    it('bots rally and score, and a short match ends with results', () => {
        const ends: Res[] = [];
        let points = 0, launches = 0;
        const g = solo(2, 7, { results: (r) => ends.push(r), point: () => { points++; } });
        g.auto = true;
        const n0 = g.sh.n;
        for (let i = 0; i < 60 * 600 && !g.over; i++) { g.step(DT, { my: idle() }); if (g.sh.n !== n0) launches = g.sh.n; }
        expect(launches).toBeGreaterThan(10);
        expect(points).toBeGreaterThanOrEqual(7);
        expect(g.over).toBe(true);
        expect(ends).toHaveLength(1);
        expect(Math.max(...ends[0].sc)).toBeGreaterThanOrEqual(7);
        expect(ends[0].rows).toHaveLength(4);
        // somebody returned the shuttle at least once
        expect(ends[0].rows.reduce((a, r) => a + r.h, 0)).toBeGreaterThan(g.score[0] + g.score[1]);
    }, 20_000);

    it('3v3 alone: six players in formation', () => {
        const g = solo(3);
        expect(g.ents).toHaveLength(6);
        expect(g.size).toBe(3);
        expect(g.team(0)).toHaveLength(3);
        for (const e of g.ents) expect(Math.sign(e.p.z)).toBe(e.side);
    });

    it('the powers: freeze stops the other side, Tremor slows them, the banner speeds up my team', () => {
        const g = solo(2);
        for (let i = 0; i < 60 * 3.1; i++) g.step(DT, { my: idle() });
        const me = g.me!;
        me.power = 'freeze'; me.powerCD = 0;
        expect(g.usePower(me)).toBe(true);
        expect(g.team(1 - me.team).every((e) => e.frozenT > 1)).toBe(true);
        expect(me.powerCD).toBe(20);
        me.meter = 100; me.ult = 'tremor';
        expect(g.useUlt(me)).toBe(true);
        expect(me.meter).toBe(0);
        expect(g.team(1 - me.team).every((e) => e.slowT === 4)).toBe(true);
        me.meter = 100; me.ult = 'banner';
        expect(g.useUlt(me)).toBe(true);
        expect(g.team(me.team).every((e) => e.boostT === 6)).toBe(true);
        expect(g.useUlt(me)).toBe(false);   // empty again
    });
});

// two screens joined by a fake mesh: what one sends, the other gets
function pair() {
    const roster: RosterEntry[] = [
        { id: 'A', name: 'Ann', bot: false, team: 0, idx: 0, pick: {} },
        { id: 'B', name: 'Bob', bot: false, team: 1, idx: 0, pick: {} },
    ];
    let clock = 10_000;
    const q: { to: 'A' | 'B'; from: string; d: Json }[] = [];
    const mk = (me: 'A' | 'B') => new SmashGame({ roster, cfg: normCfg({ size: 1, target: 7 }), me, watching: false, isSim: () => me === 'A', simId: () => 'A', serveTeam: 0 }, {
        send: (d) => q.push({ to: me === 'A' ? 'B' : 'A', from: me, d: JSON.parse(JSON.stringify(d)) }),
        clock: () => clock,
    });
    const a = mk('A'), b = mk('B');
    const deliver = () => { while (q.length) { const m = q.shift()!; (m.to === 'A' ? a : b).got(m.from, m.d as Record<string, Json>); } };
    const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 1000 / 60; a.step(DT, { my: idle(), now: clock }); b.step(DT, { my: idle(), now: clock }); deliver(); } };
    return { a, b, step, deliver, tick: (ms: number) => { clock += ms; } };
}

describe('online', () => {
    it("a hit on one screen flies the same flight on the other, and the sim's point reaches both", () => {
        const { a, b, step } = pair();
        step(60 * 3.1);
        expect(a.phase).toBe('serve'); expect(b.phase).toBe('serve');
        // A serves
        a.step(DT, { my: { ...idle(), swing: true, swingHeld: true } });
        step(1);
        expect(b.phase).toBe('rally');
        expect(b.sh.n).toBe(a.sh.n);
        for (let i = 0; i < 30; i++) { step(1); expect(Math.hypot(a.sh.px - b.sh.px, a.sh.py - b.sh.py, a.sh.pz - b.sh.pz)).toBeLessThan(0.3); }
        expect(a.pred.land.z).toBeCloseTo(b.pred.land.z, 1);
        // nobody returns it: it lands, the sim waits a moment for B's hit, then scores and tells B
        step(60 * 6);
        expect(a.score[0] + a.score[1]).toBe(1);
        expect(b.score).toEqual(a.score);
    });

    it('a late launch is flown forward to where it is on the shared clock', () => {
        const { a, b, step, tick, deliver } = pair();
        step(60 * 3.1);
        a.step(DT, { my: { ...idle(), swing: true, swingHeld: true } });
        a.step(DT, { my: idle() });
        tick(200);   // the message takes 200 ms
        deliver();
        const s = b.sh;
        const r = { ...a.sh };
        for (let i = 0; i < 12; i++) a.step(DT, {});
        expect(Math.hypot(s.px - a.sh.px, s.py - a.sh.py, s.pz - a.sh.pz)).toBeLessThan(0.15);
        expect(r.n).toBe(s.n);
    });

    it('an older launch loses; a launch from someone who does not own that player is ignored', () => {
        const { a, b, step } = pair();
        step(60 * 3.1);
        a.step(DT, { my: { ...idle(), swing: true, swingHeld: true } });
        step(1);
        const n = b.sh.n, vz = b.sh.vz;
        b.got('A', { k: 'L', n: n - 1, s: [0, 1, 0, 0, 5, 5, 0], i: 0, kd: 'lob', tm: [1, 0], lt: 0 });
        expect(b.sh.vz).toBe(vz);
        b.got('B', { k: 'L', n: n + 5, s: [0, 1, 0, 0, 5, 5, 0], i: 0, kd: 'lob', tm: [1, 0], lt: 0 });
        expect(b.sh.n).toBe(n);
        // a newer one from the owner, from a point on the shuttle's flight near them, wins
        const P = b.pred;
        b.got('A', { k: 'L', n: n + 1, s: [P.xs[5], P.ys[5], P.zs[5], 0, 5, 5, 0], i: 0, kd: 'lob', tm: [2, 0], lt: 0 });
        expect(b.sh.n).toBe(n + 1);
        b.got('A', { k: 'L', n: 'x', s: 'nope' });
        b.got('A', { k: 'P', w: 7 });
        expect(b.score).toEqual([0, 0]);
    });

    it('the sim leaves: the other player takes over the bots', () => {
        const roster = buildRoster({ cfg: { size: 2 }, players: [{ id: 'A', name: 'A', pick: {}, party: null, av: DEFAULT_AVATAR }, { id: 'B', name: 'B', pick: {}, party: 'x', av: DEFAULT_AVATAR }], seed: 3 });
        let sim = 'A';
        const b = new SmashGame({ roster, cfg: normCfg({ size: 2 }), me: 'B', watching: false, isSim: () => sim === 'B', simId: () => sim, serveTeam: 0 });
        expect(b.ents.filter((e) => !e.human).every((e) => !e.local)).toBe(true);
        sim = 'B';
        b.playerLeft('A');
        b.simChanged(true);
        expect(b.ents.filter((e) => e.id !== 'B').every((e) => e.local && !e.human)).toBe(true);
        expect(b.ents.find((e) => e.id === 'A')!.name).toContain('(bot)');
    });

    it('a watcher picks up the match from a snapshot', () => {
        const { a, step } = pair();
        step(60 * 3.1);
        a.score = [3, 2];
        const w = new SmashGame({ roster: a.o.roster, cfg: a.cfg, me: '', watching: true, isSim: () => false, simId: () => 'A', serveTeam: 0 });
        w.got('A', a.snapshot() as Record<string, Json>);
        expect(w.score).toEqual([3, 2]);
        expect(w.phase).toBe('serve');
        expect(w.me).toBeNull();
        expect(w.ents.every((e) => !e.local)).toBe(true);
    });
});

describe('admin powers', () => {
    it('skip the countdown, then the sim wins the match at once; only the sim gets the point powers', () => {
        const g = solo(1);
        smashCheats(g, true).find((c) => c.id === 'skip')!.act();
        g.step(DT, { my: idle() });
        expect(g.phase).toBe('serve');
        expect(smashCheats(g, false).map((c) => c.id)).not.toContain('win');
        smashCheats(g, true).find((c) => c.id === 'win')!.act();
        expect(g.score[g.me!.team]).toBe(7);
        expect(g.phase).toBe('ending');
    });

    it('freeze opponents holds the other side', () => {
        const g = solo(1);
        g.cheat.freeze = true;
        g.step(DT, { my: idle() });
        const foe = g.ents.find((e) => e.team !== g.me!.team)!;
        expect(foe.frozenT).toBeGreaterThan(0);
    });
});
