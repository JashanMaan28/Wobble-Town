import { describe, expect, it } from 'vitest';
import type { RoomSummary } from '../../../shared/protocol';
import { liveKey, liveMatches, matchAge } from './board';
import { CHANNELS, IDLE_OFF, Idle, NEAR, TV, TV_KEY, loadChannel, saveChannel, stepChannel, watched, type GateInput } from './logic';
import { Every, screenSpec } from './schedule';

function memStore(init: Record<string, string> = {}) {
    const m = new Map(Object.entries(init));
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m };
}

describe('channels', () => {
    it('cycles round the dial both ways', () => {
        expect(stepChannel(0, 1)).toBe(1);
        expect(stepChannel(CHANNELS.length - 1, 1)).toBe(0);
        expect(stepChannel(0, -1)).toBe(CHANNELS.length - 1);
        let c = 2;
        for (let i = 0; i < CHANNELS.length; i++) c = stepChannel(c, 1);
        expect(c).toBe(2);
    });
    it('remembers the last channel, and ignores junk', () => {
        const s = memStore();
        expect(loadChannel(s)).toBe(0);
        saveChannel(s, 3);
        expect(s.m.get(TV_KEY)).toBe('3');
        expect(loadChannel(s)).toBe(3);
        for (const bad of ['9', '-1', '1.5', 'x', '']) expect(loadChannel(memStore({ [TV_KEY]: bad }))).toBe(0);
        expect(loadChannel(null)).toBe(0);
        const throws = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
        expect(loadChannel(throws)).toBe(0);
        expect(() => saveChannel(throws, 1)).not.toThrow();
    });
    it('channel 4 is the live board', () => {
        expect(CHANNELS.map((c) => c.id)).toEqual(['soccer', 'brawl', 'kart', 'live']);
    });
});

describe('the near and visible gate', () => {
    const sofa: GateInput = { busy: false, dx: 0, dz: 8.6, y: 2.2, camZ: TV.z + 17, inView: true };
    it('runs from the sofa', () => { expect(watched(sofa)).toBe(true); });
    it('stops when far, behind the wall, off screen, high up or in a game', () => {
        expect(watched({ ...sofa, dx: NEAR, dz: 1 })).toBe(false);
        expect(watched({ ...sofa, camZ: TV.z - 1 })).toBe(false);
        expect(watched({ ...sofa, inView: false })).toBe(false);
        expect(watched({ ...sofa, y: 60 })).toBe(false);
        expect(watched({ ...sofa, busy: true })).toBe(false);
    });
    it('switches off once, after a while away, and wakes up when seen', () => {
        const I = new Idle();
        expect(I.tick(true, 0.016)).toBe('on');
        let offs = 0;
        for (let t = 0; t < IDLE_OFF + 5; t += 0.5) if (I.tick(false, 0.5) === 'off') offs++;
        expect(offs).toBe(1);
        expect(I.tick(false, 1)).toBe('idle');
        expect(I.tick(true, 0.016)).toBe('on');
        expect(I.t).toBe(0);
        // never on: nothing to switch off
        const J = new Idle();
        let n = 0;
        for (let t = 0; t < 60; t++) if (J.tick(false, 1) === 'off') n++;
        expect(n).toBe(0);
    });
});

describe('the update schedule', () => {
    it('fires at its rate at 60 fps', () => {
        const e = new Every(1 / 24);
        let n = 0;
        for (let i = 0; i < 600; i++) if (e.due(1 / 60)) n++;
        expect(n).toBeGreaterThanOrEqual(239);
        expect(n).toBeLessThanOrEqual(241);
    });
    it('at most once a frame, and no burst after a stall', () => {
        const e = new Every(1 / 24);
        expect(e.due(0)).toBe(true);
        expect(e.due(0)).toBe(false);
        expect(e.due(5)).toBe(true);
        expect(e.due(1 / 60)).toBe(false);
        // slower frames than the period: once a frame
        let n = 0;
        for (let i = 0; i < 30; i++) if (e.due(1 / 10)) n++;
        expect(n).toBe(30);
    });
    it('now() makes it due', () => {
        const e = new Every(1);
        e.due(0);
        expect(e.due(0.1)).toBe(false);
        e.now();
        expect(e.due(0)).toBe(true);
    });
    it('sizes follow the tier, bigger up close', () => {
        const lo = screenSpec('low', false), hi = screenSpec('high', false);
        expect(lo.w * lo.h).toBeLessThan(hi.w * hi.h);
        expect(lo.samples).toBe(0);
        for (const q of ['low', 'medium', 'high'] as const) {
            const a = screenSpec(q, false), b = screenSpec(q, true);
            expect(b.w).toBeGreaterThan(a.w);
            expect(a.w / a.h).toBeCloseTo(16 / 9, 2);
            expect(a.fps).toBeLessThanOrEqual(30);
        }
    });
});

describe('the live board', () => {
    const room = (id: string, o: Partial<RoomSummary>): RoomSummary => ({ id, g: 'kart', state: 'playing', host: 'a', members: ['a'], waiting: [], watchers: 0, cfg: {}, at: 1000, ...o });
    it('lists matches being played, biggest first then oldest, and marks mine', () => {
        const L = liveMatches([
            room('1', { members: ['a'], at: 500 }),
            room('2', { state: 'lobby', members: ['b', 'c', 'd'] }),
            room('3', { g: 'brawl', members: ['b', 'c'], at: 900, watchers: 2 }),
            room('4', { members: ['me'], at: 100 }),
            room('5', { members: [] }),
        ], 'me');
        expect(L.map((r) => r.room)).toEqual(['3', '4', '1']);
        expect(L[1]!.mine).toBe(true);
        expect(L[0]!.watchers).toBe(2);
    });
    it('reuses its array and keys changes', () => {
        const out: ReturnType<typeof liveMatches> = [];
        const a = liveMatches([room('1', {})], null, out);
        expect(a).toBe(out);
        const k1 = liveKey(a, 0, true);
        expect(liveKey(liveMatches([room('1', { watchers: 1 })], null, out), 0, true)).not.toBe(k1);
        expect(liveKey(a, 1, true)).not.toBe(liveKey(a, 0, true));
    });
    it('writes how long a match has been on', () => {
        expect(matchAge(1000 + 187_000, 1000)).toBe('3:07');
        expect(matchAge(0, 5000)).toBe('0:00');
    });
});
