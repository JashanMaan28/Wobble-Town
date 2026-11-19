import { describe, expect, it } from 'vitest';
import { decodeMoveDown, decodeMoveUp, encodeMoveDown, encodeMoveUp, MAX_MOVE_PAYLOAD } from './frames';
import { decodeMove, encodeMove, type MoveBatch } from './townMove';

describe('movement frames', () => {
    it('round-trips a client frame', () => {
        const payload = new Uint8Array([1, 2, 3, 4]);
        const got = decodeMoveUp(encodeMoveUp(payload, true));
        expect(got?.rest).toBe(true);
        expect([...got!.payload]).toEqual([1, 2, 3, 4]);
        expect(decodeMoveUp(encodeMoveUp(payload, false))?.rest).toBe(false);
    });
    it('rejects frames that are too big, too small or the wrong type', () => {
        expect(decodeMoveUp(new Uint8Array([1, 0]))).toBeNull();
        expect(decodeMoveUp(new Uint8Array(3 + MAX_MOVE_PAYLOAD))).toBeNull();
        expect(decodeMoveUp(new Uint8Array([9, 0, 1]))).toBeNull();
    });
    it('round-trips a combined server frame', () => {
        const entries = [{ n: 7, payload: new Uint8Array([9, 9]) }, { n: 300, payload: new Uint8Array([1]) }];
        const got = decodeMoveDown(encodeMoveDown(entries));
        expect(got.map(e => [e.n, [...e.payload]])).toEqual([[7, [9, 9]], [300, [1]]]);
    });
    it('ignores a truncated tail', () => {
        const buf = encodeMoveDown([{ n: 1, payload: new Uint8Array([5, 5, 5]) }]);
        expect(decodeMoveDown(buf.subarray(0, buf.length - 1))).toEqual([]);
    });
});

describe('town movement payload', () => {
    const batch: MoveBatch = {
        samples: [
            { dt: 0, x: 1.5, y: 0, z: -20.25, yaw: 0.5, st: 'walk' },
            { dt: 84, x: 2.5, y: 0.5, z: -21, yaw: -3.1, st: 'jump' },
            { dt: 84, x: 3.5, y: 0, z: -22, yaw: 3.1, st: 'idle' },
        ],
        veh: -1, seat: 0, spd: 0,
    };
    it('round-trips samples and the vehicle tail', () => {
        const got = decodeMove(encodeMove(batch))!;
        expect(got.samples.length).toBe(3);
        expect(got.samples[1]!.x).toBeCloseTo(2.5);
        expect(got.samples[1]!.yaw).toBeCloseTo(-3.1, 3);
        expect(got.samples.map(s => s.st)).toEqual(['walk', 'jump', 'idle']);
        expect(got.samples.map(s => s.dt)).toEqual([0, 84, 84]);
        expect(got.veh).toBe(-1);
        const car = decodeMove(encodeMove({ ...batch, veh: 3, seat: 2, spd: -40 }))!;
        expect([car.veh, car.seat, car.spd]).toEqual([3, 2, -40]);
        expect([car.pitch, car.roll]).toEqual([0, 0]);
    });
    it('carries a plane\'s pitch and roll, and still reads the short tail', () => {
        const pl = decodeMove(encodeMove({ ...batch, veh: 50, spd: 88, pitch: 0.42, roll: -0.97 }))!;
        expect([pl.veh, pl.spd]).toEqual([50, 88]);
        expect(pl.pitch).toBeCloseTo(0.42, 2);
        expect(pl.roll).toBeCloseTo(-0.97, 2);
        expect(decodeMove(encodeMove({ ...batch, pitch: 9, roll: -9 }))!.roll).toBeCloseTo(-1.27, 2);
        const full = encodeMove(batch), short = full.slice(0, full.length - 2);
        const got = decodeMove(short)!;
        expect(got.samples.length).toBe(3);
        expect([got.veh, got.pitch, got.roll]).toEqual([-1, 0, 0]);
    });
    it('fits the server limit and rejects junk', () => {
        const big = { ...batch, samples: Array.from({ length: 9 }, () => batch.samples[0]!) };
        expect(encodeMove(big).length).toBeLessThanOrEqual(MAX_MOVE_PAYLOAD);
        expect(decodeMove(new Uint8Array([3, 1, 2]))).toBeNull();
        expect(decodeMove(new Uint8Array(0))).toBeNull();
    });
});
