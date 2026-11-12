import { describe, expect, it } from 'vitest';
import { seededRng } from '../../engine/math';
import { DEFAULT_AVATAR } from '../../engine/avatar/items';
import type { LobbyPlayer } from '../types';
import {
    CHARGE_T, DT, EV, G, HW, K, L, NET, SR, buildRoster, chargeOf, firstServe, inReach, isOver, landingCall, lookShot, newShuttle, normCfg,
    pickTeams, pointNote, pointWord, scorePoint, setLaunch, simLand, simStep, smashSpeed, solveShot,
} from './rules';
import { decodeState, encodeState, InterpBuffer, emptyState } from './net';

describe('the shuttle in flight', () => {
    it('falls to a floaty terminal speed (about 12 m/s)', () => {
        const s = { ...newShuttle(), py: 200 };
        for (let i = 0; i < 60 * 20; i++) simStep(s, DT);
        expect(Math.abs(s.vy)).toBeCloseTo(Math.sqrt(G / K), 0);
        expect(Math.abs(s.vy)).toBeGreaterThan(11); expect(Math.abs(s.vy)).toBeLessThan(12.5);
    });
    it('lands on the floor and says so', () => {
        const s = { ...newShuttle(), py: 2 };
        let ev = 0, n = 0;
        while (ev !== EV.ground && n++ < 1000) ev = simStep(s, DT);
        expect(ev).toBe(EV.ground);
        expect(s.py).toBe(SR);
    });
    it('bounces off the glass side walls, losing some speed', () => {
        const s = { ...newShuttle(), px: HW - 0.2, py: 3, pz: 4, vx: 10 };
        let ev = 0;
        for (let i = 0; i < 10 && ev !== EV.wall; i++) ev = simStep(s, DT);
        expect(ev).toBe(EV.wall);
        expect(s.vx).toBeLessThan(0);
        expect(Math.abs(s.vx)).toBeLessThan(10 * 0.86);
        expect(s.px).toBeLessThanOrEqual(HW - SR);
    });
    it('is caught by the net below the tape and drops on the side it came from', () => {
        const s = { ...newShuttle(), py: NET - 0.4, pz: 0.3, vz: -10, vy: 0 };
        let ev = 0;
        for (let i = 0; i < 10 && ev !== EV.net; i++) ev = simStep(s, DT);
        expect(ev).toBe(EV.net);
        expect(s.netted).toBe(true);
        expect(s.pz).toBeGreaterThan(0);
        expect(simLand(s.px, s.py, s.pz, s.vx, s.vy, s.vz, 0).z).toBeGreaterThan(0);
    });
    it('a high shot clears the net', () => {
        const r = simLand(0, 2, 6, 0, 9, -9, 0);
        expect(r.netted).toBe(false);
        expect(r.z).toBeLessThan(0);
    });
    it('Swerve bends it sideways', () => {
        const a = simLand(0, 2, 6, 0, 9, -9, 0), b = simLand(0, 2, 6, 0, 9, -9, 11);
        expect(Math.abs(b.x - a.x)).toBeGreaterThan(1);
    });
});

describe('shots', () => {
    it('the solver puts an aimed shot near its target on their side', () => {
        for (const [tx, tz] of [[0, -5], [-3, -8], [3, -2.5], [-4, -9]]) {
            for (const kind of ['lob', 'serve', 'lift'] as const) {
                const sol = solveShot(1, 1.6, 6, 1, tx, tz, kind, 0, 0);
                const r = simLand(1, 1.6, 6, ...sol.v, 0);
                expect(r.netted).toBe(false);
                expect(Math.hypot(r.x - tx, r.z - tz)).toBeLessThan(0.8);
            }
        }
    });
    it('a smash from high up goes down fast and lands in', () => {
        const sol = solveShot(0, 3, 4, 1, 1, -5, 'smash', 1, 0);
        expect(sol.kind).toBe('smash');
        expect(Math.hypot(...sol.v)).toBeCloseTo(36, 3);
        expect(sol.v[1]).toBeLessThan(0);
        const r = simLand(0, 3, 4, ...sol.v, 0);
        expect(r.z).toBeLessThan(-0.3); expect(Math.abs(r.z)).toBeLessThan(L + 0.6);
    });
    it('a bank shot (a target past the wall) hits the glass first', () => {
        const sol = solveShot(0, 1.6, 6, 1, 2 * HW - 2, -6, 'lob', 0, 0);
        expect(simLand(0, 1.6, 6, ...sol.v, 0).wall).not.toBeNull();
    });
    it('looking: a tap arcs it up gently, a full charge from up high is a smash at full strength', () => {
        const tap = lookShot(0, 0.27, 0, 1.6, 0, false);
        expect(tap.kind).toBe('lob');
        expect(Math.hypot(...tap.v)).toBeCloseTo(10, 5);
        expect(tap.v[2]).toBeLessThan(0);   // a = 0 hits toward -z
        const full = lookShot(0, 0.6, 1, 3, 0, false);
        expect(full.kind).toBe('smash');
        expect(Math.hypot(...full.v)).toBeCloseTo(36, 5);
        expect(full.v[1]).toBeLessThan(0);   // looking down at their court: it goes down
        // charged but too low to smash: it's a drive
        expect(lookShot(0, 0.27, 1, 1.2, 0, false).kind).toBe('drive');
        // looking down hits lower
        expect(lookShot(0, 0.9, 0, 1.6, 0, false).v[1]).toBeLessThan(tap.v[1]);
    });
    it('Overdrive makes the next swing a 22% harder smash', () => {
        expect(smashSpeed(1, true)).toBeCloseTo(36 * 1.22, 5);
        const s = lookShot(0, 0.27, 0, 3, 0, true);
        expect(s.kind).toBe('smash');
        expect(Math.hypot(...s.v)).toBeCloseTo(29 * 1.22, 4);
    });
    it('swing timing: a tap has no charge, holding for CHARGE_T is full', () => {
        expect(chargeOf(0)).toBe(0);
        expect(chargeOf(0.12)).toBe(0);
        expect(chargeOf(CHARGE_T)).toBe(1);
        expect(chargeOf(5)).toBe(1);
        expect(chargeOf((0.12 + CHARGE_T) / 2)).toBeCloseTo(0.5, 5);
        expect(smashSpeed(0)).toBe(29); expect(smashSpeed(0.5)).toBeCloseTo(32.5, 5);
    });
    it('a set goes up high and comes down where it was aimed', () => {
        const v = setLaunch(0, 1.5, 5, 2, 3);
        const r = simLand(0, 1.5, 5, ...v, 0);
        expect(v[1]).toBeGreaterThan(8);
        expect(Math.hypot(r.x - 2, r.z - 3)).toBeLessThan(2);
    });
    it('reach: in front and above you, not on the other side', () => {
        expect(inReach({ px: 0, py: 2, pz: 5 }, 0, 0, 5.5, 1)).toBe(true);
        expect(inReach({ px: 0, py: 4.9, pz: 5 }, 0, 0, 5, 1)).toBe(true);
        expect(inReach({ px: 0, py: 5.3, pz: 5 }, 0, 0, 5, 1)).toBe(false);
        expect(inReach({ px: 4, py: 2, pz: 5 }, 0, 0, 5, 1)).toBe(false);
        expect(inReach({ px: 0, py: 2, pz: -0.5 }, 0, 0, 0.4, 1)).toBe(false);
    });
});

describe('points', () => {
    it('in or out', () => {
        expect(landingCall(4, 1, false)).toEqual({ winner: 1, reason: null, sub: '' });
        expect(landingCall(-4, 0, false).winner).toBe(0);
        expect(landingCall(L + 0.5, 1, false)).toEqual({ winner: 0, reason: 'OUT!', sub: 'Long' });
        expect(landingCall(L + 0.5, 0, false)).toEqual({ winner: 1, reason: 'OUT!', sub: '' });   // hit out of your own side
        expect(landingCall(0.4, 0, true)).toEqual({ winner: 1, reason: null, sub: 'Into the net' });
        expect(landingCall(L, 1, false).winner).toBe(1);   // the line is in
    });
    it('the winners serve next, and each player serves in turn', () => {
        let r = scorePoint([0, 0], 0, [0, 0], 0, 2, 11);
        expect(r).toMatchObject({ sc: [1, 0], st: 0, sv: [0, 0], over: false });
        r = scorePoint(r.sc, r.st, r.sv, 1, 2, 11);
        expect(r).toMatchObject({ sc: [1, 1], st: 1, sv: [0, 1] });
        r = scorePoint(r.sc, r.st, r.sv, 0, 2, 11);
        expect(r).toMatchObject({ st: 0, sv: [1, 1] });
        r = scorePoint(r.sc, r.st, r.sv, 1, 2, 11);
        expect(r.sv).toEqual([1, 0]);
    });
    it('first to the target, win by two, never past target + 4', () => {
        expect(isOver([11, 9], 11)).toBe(true);
        expect(isOver([11, 10], 11)).toBe(false);
        expect(isOver([13, 12], 11)).toBe(false);
        expect(isOver([15, 14], 11)).toBe(true);
        expect(isOver([7, 2], 7)).toBe(true);
        expect(pointNote([10, 8], 11)).toBe('MATCH POINT');
        expect(pointNote([10, 10], 11)).toBe('DEUCE');
        expect(pointNote([3, 2], 11)).toBe('');
    });
    it('the big words', () => {
        const base = { reason: null, winner: 0, myTeam: 0, hitterTeam: 0, lastKind: 'lob', rally: 4, wall: false };
        expect(pointWord(base)).toBe('POINT!');
        expect(pointWord({ ...base, myTeam: 1 })).toBe('POINT');
        expect(pointWord({ ...base, lastKind: 'smash' })).toBe('SMASH!');
        expect(pointWord({ ...base, lastKind: 'serve', rally: 1 })).toBe('ACE!');
        expect(pointWord({ ...base, wall: true, lastKind: 'smash' })).toBe('OFF THE WALL!');
        expect(pointWord({ ...base, reason: 'OUT!' })).toBe('OUT!');
        expect(pointWord({ ...base, hitterTeam: 1, lastKind: 'smash' })).toBe('POINT!');
    });
});

const P = (id: string, party: string | null = null, pick: Record<string, string> = {}): LobbyPlayer => ({ id, name: 'P' + id, pick, party, av: DEFAULT_AVATAR });

describe('teams and the roster', () => {
    it('keeps parties together and grows the match to fit', () => {
        for (let s = 1; s < 40; s++) {
            const { size, teams } = pickTeams(['a', 'b', 'c', 'd'], { a: 'x', b: 'x', c: null, d: null }, 1, seededRng(s));
            expect(size).toBe(2);
            const ta = teams.findIndex((t) => t.includes('a'));
            expect(teams[ta]).toContain('b');
            expect(teams[0].length + teams[1].length).toBe(4);
        }
        const big = pickTeams(['a', 'b', 'c'], { a: 'p', b: 'p', c: 'p' }, 1, seededRng(3));
        expect(big.size).toBe(3);
        expect(big.teams.find((t) => t.length === 3)).toEqual(expect.arrayContaining(['a', 'b', 'c']));
    });
    it('splits a party too big for one side', () => {
        const r = pickTeams(['a', 'b', 'c', 'd', 'e'], { a: 'p', b: 'p', c: 'p', d: 'p', e: 'p' }, 1, seededRng(9));
        expect(r.size).toBe(3);
        expect(r.teams[0].length + r.teams[1].length).toBe(5);
        expect(Math.max(r.teams[0].length, r.teams[1].length)).toBe(3);
    });
    it('builds the same roster from the same arguments, bots fill, picks kept', () => {
        const players = [P('a', null, { power: 'blink', ult: 'swerve' }), P('b')];
        const a = buildRoster({ cfg: { size: 2 }, players, seed: 42 }), b = buildRoster({ cfg: { size: 2 }, players, seed: 42 });
        expect(a).toEqual(b);
        expect(a).toHaveLength(4);
        expect(a.filter((e) => e.bot)).toHaveLength(2);
        const me = a.find((e) => e.id === 'a')!;
        expect(me.pick).toEqual({ power: 'blink', ult: 'swerve' });
        expect(a.find((e) => e.id === 'b')!.pick).toEqual({ power: 'freeze', ult: 'tremor' });
        // team 0 first, each with places 0..size-1
        expect(a.map((e) => [e.team, e.idx])).toEqual([[0, 0], [0, 1], [1, 0], [1, 1]]);
        expect(new Set(a.map((e) => e.name)).size).toBe(4);
        expect(new Set(a.map((e) => e.id)).size).toBe(4);
    });
    it('1v1, 2v2 and 3v3 alone', () => {
        for (const size of [1, 2, 3]) {
            const r = buildRoster({ cfg: { size }, players: [P('me')], seed: 5 });
            expect(r).toHaveLength(size * 2);
            expect(r.filter((e) => !e.bot)).toHaveLength(1);
        }
    });
    it('a party of three in a 1v1 lobby plays together 3v3', () => {
        const r = buildRoster({ cfg: { size: 1 }, players: [P('a', 'p'), P('b', 'p'), P('c', 'p')], seed: 11 });
        expect(r).toHaveLength(6);
        const teams = new Set(r.filter((e) => !e.bot).map((e) => e.team));
        expect(teams.size).toBe(1);
    });
    it('settings fall back to the old defaults', () => {
        expect(normCfg({})).toEqual({ size: 1, diff: 'normal', target: 11 });
        expect(normCfg({ size: 3, diff: 'hard', target: 7 })).toEqual({ size: 3, diff: 'hard', target: 7 });
        expect(normCfg({ size: 9, diff: 'x', target: 12 })).toEqual({ size: 1, diff: 'normal', target: 11 });
        expect([0, 1]).toContain(firstServe(123));
    });
});

describe('player states on the wire', () => {
    it('round-trips', () => {
        const s = { i: 3, x: 12.5, y: 4.25, z: -27.75, vx: 18.0625, vy: -3.5, vz: 0, yaw: 2.5, fl: 3, sn: 300, meter: 72 };
        const d = decodeState(encodeState(123456, [s, { ...emptyState(), i: 1 }]))!;
        expect(d.t).toBe(123456);
        expect(d.list).toHaveLength(2);
        const a = d.list[0];
        expect(a.i).toBe(3); expect(a.x).toBeCloseTo(12.5, 1); expect(a.y).toBeCloseTo(4.25, 1); expect(a.z).toBeCloseTo(-27.75, 1);
        expect(a.vx).toBeCloseTo(18.06, 1); expect(a.yaw).toBeCloseTo(2.5, 3); expect(a.fl).toBe(3); expect(a.sn).toBe(300 & 255); expect(a.meter).toBe(72);
        expect(decodeState(new Uint8Array([1, 2, 3]))).toBeNull();
        expect(decodeState(encodeState(1, [s]).slice(0, 10))).toBeNull();
    });
    it('draws between states, a little in the past', () => {
        const b = new InterpBuffer(), out = emptyState();
        for (let k = 0; k < 10; k++) b.push('p', 1000 + k * 50, 5000 + k * 50, { ...emptyState(), x: k * 10 });
        expect(b.sample(5000 + 9 * 50, out)).toBe(true);
        expect(out.x).toBeGreaterThan(5); expect(out.x).toBeLessThan(90);
    });
});
