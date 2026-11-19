import { describe, expect, it } from 'vitest';
import { decodeStates, encodeStates, parseMsg } from './net';
import { buildKartRoster, readEntry } from './roster';
import { RemoteKart, type KartState } from './remote';
import { KART_COLORS } from './constants';
import type { LobbyPlayer } from '../types';
import type { AvatarConfig } from '../../engine/avatar';

const st = (o: Partial<KartState> = {}): KartState => ({ ridx: 2, t: 12.345, x: -1234.567, y: 18.25, z: 456.789, h: 2.5, speed: 112.34, vx: -50.5, vz: 99.99, vy: 7.5, flags: 1 | 4 | 16, driftDir: -1, tier: 2, progress: 4567.8, lap: 1, idx: 1999, ...o });

describe('state frames', () => {
    it('round-trips kart states closely enough to draw', () => {
        const a = st(), b = st({ ridx: 7, h: -7.5, lap: -1, driftDir: 0, flags: 0 });
        const buf = encodeStates([a, b], 12345.6);
        expect(buf.byteLength).toBe(6 + 2 * 33);
        const out = decodeStates(buf)!;
        expect(out.length).toBe(2);
        const [x, y] = out;
        expect(x.ridx).toBe(2); expect(x.t).toBeCloseTo(12.345, 3);
        expect(x.x).toBeCloseTo(a.x, 2); expect(x.y).toBeCloseTo(a.y, 3); expect(x.z).toBeCloseTo(a.z, 2);
        expect(x.h).toBeCloseTo(2.5, 3); expect(x.speed).toBeCloseTo(112.34, 2); expect(x.vx).toBeCloseTo(-50.5, 2); expect(x.vz).toBeCloseTo(99.99, 2); expect(x.vy).toBeCloseTo(7.5, 2);
        expect(x.flags).toBe(21); expect(x.driftDir).toBe(-1); expect(x.tier).toBe(2); expect(x.progress).toBeCloseTo(4567.8, 1); expect(x.lap).toBe(1); expect(x.idx).toBe(1999);
        // headings are wrapped into -π..π
        expect(Math.cos(y.h)).toBeCloseTo(Math.cos(-7.5), 3); expect(Math.sin(y.h)).toBeCloseTo(Math.sin(-7.5), 3);
        expect(y.lap).toBe(-1);
    });

    it('turns away junk', () => {
        expect(decodeStates(new Uint8Array([9, 1, 0, 0, 0, 0]))).toBeNull();
        expect(decodeStates(new Uint8Array([1, 3, 0, 0, 0, 0, 1, 2]))).toBeNull();
        expect(parseMsg({ k: 'oil', id: 'a:1', p: [1, 2], i: 3 })).toBeNull();
        expect(parseMsg({ k: 'nope' })).toBeNull();
        expect(parseMsg(null)).toBeNull();
        expect(parseMsg({ k: 'fin', i: 3, t: 61.25 })).toEqual({ k: 'fin', i: 3, t: 61.25 });
        expect(parseMsg({ k: 'box', b: 4 })).toEqual({ k: 'box', b: 4 });
        const snap = parseMsg({ k: 'snap', fin: [[1, 60], ['x', 2]], left: [3, 'q'], box: [1, 2], oil: [{ id: 'a:1', p: [0, 1, 2], i: 9, life: 20 }, { id: 5 }], orb: [], over: false });
        expect(snap).toEqual({ k: 'snap', fin: [[1, 60]], left: [3], box: [1, 2], oil: [{ id: 'a:1', p: [0, 1, 2], i: 9, life: 20 }], orb: [], over: false });
    });
});

describe('roster', () => {
    const av = { name: 'x' } as unknown as AvatarConfig;
    const players = (n: number, colors: number[] = []): LobbyPlayer[] => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'Player ' + i, pick: { color: colors[i] ?? 0 }, party: null, av }));

    it('alone: you start fifth of eight, bots fill the rest with the other colours', () => {
        const r = buildKartRoster({ cfg: { racers: 8, diff: 'normal' }, players: players(1, [3]), seed: 42 });
        expect(r.length).toBe(8);
        expect(r.findIndex((e) => !e.bot)).toBe(4);
        expect(r[4].color).toBe(KART_COLORS[3][1]);
        const bots = r.filter((e) => e.bot);
        expect(new Set(bots.map((b) => b.id)).size).toBe(7);
        expect(bots.every((b) => b.color !== KART_COLORS[3][1])).toBe(true);
        expect(bots.every((b) => b.skill >= 0.9 && b.skill <= 0.97)).toBe(true);
        expect(bots.every((b) => !!b.av)).toBe(true);
    });

    it('is the same for the same seed, and the grid grows to fit the players', () => {
        const a = buildKartRoster({ cfg: { racers: 4, diff: 'hard' }, players: players(6), seed: 7 });
        const b = buildKartRoster({ cfg: { racers: 4, diff: 'hard' }, players: players(6), seed: 7 });
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
        expect(a.length).toBe(6);
        expect(a.every((e) => !e.bot)).toBe(true);
        const c = buildKartRoster({ cfg: { racers: 6 }, players: players(3), seed: 7 });
        expect(c.length).toBe(6);
        expect(c.slice(3).every((e) => !e.bot)).toBe(true);   // three bots in front, the players behind
        expect(buildKartRoster({ cfg: { racers: 8 }, players: players(10), seed: 1 }).length).toBe(8);
    });

    it('reads entries back safely', () => {
        const e = readEntry({ id: 'bot1', name: 'B', bot: true, color: 'red; x', skill: 'fast' as unknown as number });
        expect(e.color).toBe('#888888'); expect(e.skill).toBe(1);
    });
});

describe('drawing other screens\' karts', () => {
    /** a kart driving a circle of radius R at speed v: the truth at time t */
    const truth = (t: number, v = 110, R = 300) => { const w = v / R, a = w * t; return { x: Math.sin(a) * R, z: R - Math.cos(a) * R, h: a, vx: Math.cos(a) * v, vz: Math.sin(a) * v }; };
    const run = (hz: number, latency: number, jitter: number) => {
        const rk = new RemoteKart();
        rk.lead = latency;
        let maxErr = 0, maxJump = 0, last: { x: number; z: number } | null = null, nextSend = 0, seed = 1;
        const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        const queue: { at: number; s: KartState }[] = [];
        const clockSkew = 1000;   // the sender's clock is nowhere near ours
        for (let now = 0; now < 6; now += 1 / 60) {
            while (nextSend <= now) {
                const tr = truth(nextSend);
                queue.push({ at: nextSend + latency + rnd() * jitter, s: { ridx: 0, t: nextSend + clockSkew, x: tr.x, y: 0, z: tr.z, h: tr.h, speed: 110, vx: tr.vx, vz: tr.vz, vy: 0, flags: 0, driftDir: 0, tier: 0, progress: 0, lap: 0, idx: 0 } });
                nextSend += 1 / hz;
            }
            queue.sort((a, b) => a.at - b.at);
            while (queue.length && queue[0].at <= now) rk.push(queue.shift()!.s, now, 'p');
            if (!rk.last) continue;
            const p = rk.pose(now), tr = truth(now);
            if (now > 1) maxErr = Math.max(maxErr, Math.hypot(p.x - tr.x, p.z - tr.z));
            if (last && now > 1) maxJump = Math.max(maxJump, Math.hypot(p.x - last.x, p.z - last.z));
            last = p;
        }
        return { maxErr, maxJump };
    };

    it('direct links (30 a second): drawn right where the kart is, moving smoothly', () => {
        const { maxErr, maxJump } = run(30, 0.03, 0.02);
        expect(maxErr).toBeLessThan(2.5);
        expect(maxJump).toBeLessThan(110 / 60 * 1.6);
    });

    it('relay links (10 a second): still close, and no snapping', () => {
        const { maxErr, maxJump } = run(10, 0.08, 0.05);
        expect(maxErr).toBeLessThan(6);
        expect(maxJump).toBeLessThan(110 / 60 * 2);
    });

    it('drops updates that arrive out of order', () => {
        const rk = new RemoteKart();
        expect(rk.push(st({ t: 2 }), 10, 'p')).toBe(true);
        expect(rk.push(st({ t: 1.9 }), 10.01, 'p')).toBe(false);
        expect(rk.last!.t).toBe(2);
    });
});
