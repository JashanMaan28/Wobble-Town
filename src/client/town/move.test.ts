import { describe, expect, it } from 'vitest';
import { TOWN_RENDER_DELAY_MS, TOWN_SAMPLE_MS, TOWN_SEND_MS } from '../../shared/games';
import { decodeMove, encodeMove, type MoveBatch } from '../../shared/townMove';
import { MoveBuffer, MoveSender, type Pose } from './move';

const pose = (): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, st: 'idle', speed: 0, teleported: false });

/** a player walking along x at 16 studs a second, sending 3 samples every 250 ms */
function walker(startX: number, n: number) {
    const batches: MoveBatch[] = [];
    let x = startX;
    for (let k = 0; k < n; k++) {
        const samples = [];
        for (let i = 0; i < 3; i++) { x += 16 * TOWN_SAMPLE_MS / 1000; samples.push({ dt: i ? TOWN_SAMPLE_MS : 0, x, y: 0, z: 0, yaw: 0, st: 'walk' as const }); }
        batches.push({ samples, veh: -1, seat: 0, spd: 0 });
    }
    return batches;
}

describe('the remote interpolation buffer', () => {
    it('draws them in the past, moving smoothly between samples', () => {
        const b = new MoveBuffer();
        const bs = walker(0, 12);
        bs.forEach((m, i) => b.push(decodeMove(encodeMove(m))!, 1000 + i * TOWN_SEND_MS));
        const out = pose();
        let prev = -1, maxStep = 0;
        for (let t = 1000 + TOWN_RENDER_DELAY_MS; t < 1000 + 11 * TOWN_SEND_MS; t += 16) {
            b.sample(t, out);
            if (prev >= 0) maxStep = Math.max(maxStep, out.x - prev);
            expect(out.x).toBeGreaterThanOrEqual(prev - 1e-6);   // never backwards
            prev = out.x;
        }
        expect(maxStep).toBeLessThan(16 * 0.016 * 2.5);   // no jumps
        expect(out.st).toBe('walk');
        expect(out.speed).toBeGreaterThan(10);
    });

    it('smooths out jittery arrival times', () => {
        const b = new MoveBuffer();
        const bs = walker(0, 20);
        const jitter = [0, 90, -40, 120, 10, -60, 70, 0, 100, -30, 50, 0, 80, -50, 20, 0, 60, -20, 0, 40];
        bs.forEach((m, i) => b.push(m, 1000 + i * TOWN_SEND_MS + jitter[i]!));
        const out = pose();
        let prev = -1, maxStep = 0;
        for (let t = 1000 + 600; t < 1000 + 19 * TOWN_SEND_MS; t += 16) {
            b.sample(t, out);
            if (prev >= 0) { maxStep = Math.max(maxStep, Math.abs(out.x - prev)); expect(out.x).toBeGreaterThanOrEqual(prev - 1e-6); }
            prev = out.x;
        }
        expect(maxStep).toBeLessThan(1.2);
    });

    it('holds still through a pause instead of gliding across it', () => {
        const b = new MoveBuffer();
        // walk, stop (one rest frame), stand for 3 s, walk again from where they stopped
        walker(0, 4).forEach((m, i) => b.push(m, 1000 + i * TOWN_SEND_MS));
        const stopX = 4 * 3 * 16 * TOWN_SAMPLE_MS / 1000;
        b.push({ samples: [{ dt: 0, x: stopX, y: 0, z: 0, yaw: 0, st: 'idle' }], veh: -1, seat: 0, spd: 0 }, 2000);
        const out = pose();
        b.sample(4000, out);
        expect(out.x).toBeCloseTo(stopX);
        expect(out.st).toBe('idle');
        walker(stopX, 4).forEach((m, i) => b.push(m, 5000 + i * TOWN_SEND_MS));
        // just after the new batch arrives they're still standing at the stop
        b.sample(5000 + 100, out);
        expect(out.x).toBeCloseTo(stopX, 1);
        b.sample(5000 + 3 * TOWN_SEND_MS + TOWN_RENDER_DELAY_MS, out);
        expect(out.x).toBeGreaterThan(stopX + 3);
    });

    it('snaps across a teleport', () => {
        const b = new MoveBuffer();
        b.push({ samples: [{ dt: 0, x: 0, y: 0, z: 0, yaw: 0, st: 'idle' }, { dt: 83, x: 0.5, y: 0, z: 0, yaw: 0, st: 'walk' }, { dt: 83, x: 200, y: 0, z: 0, yaw: 0, st: 'idle' }], veh: -1, seat: 0, spd: 0 }, 1000);
        const out = pose();
        const xs: number[] = [];
        for (let t = 1000 + TOWN_RENDER_DELAY_MS - 200; t < 1000 + TOWN_RENDER_DELAY_MS + 50; t += 10) xs.push(b.sample(t, out)!.x);
        expect(xs.some((x) => x > 1 && x < 199)).toBe(false);
        expect(xs[xs.length - 1]).toBe(200);
    });
});

describe('sending my movement', () => {
    it('sends nothing while I stand still, batches while I walk, and one rest frame when I stop', () => {
        const s = new MoveSender();
        const frames: { n: number; rest: boolean; at: number }[] = [];
        let x = 0;
        for (let t = 0; t < 6000; t += 16) {
            const walking = t >= 2000 && t < 3500;
            if (walking) x += 16 * 0.016;
            s.sample(t, x, 0, 0, 0, walking ? 'walk' : 'idle');
            const f = s.tick(t);
            if (f) frames.push({ n: f.payload.samples.length, rest: f.rest, at: t });
        }
        // one frame on start (so others see me), then a rest frame, then quiet until I walk
        const before = frames.filter((f) => f.at < 2000);
        expect(before.length).toBeLessThanOrEqual(2);
        const during = frames.filter((f) => f.at >= 2000 && f.at < 3500);
        expect(during.length).toBeGreaterThanOrEqual(5);
        expect(during.every((f) => !f.rest && f.n >= 2 && f.n <= 5)).toBe(true);
        const after = frames.filter((f) => f.at >= 3500);
        expect(after[after.length - 1]!.rest).toBe(true);
        expect(after.filter((f) => f.rest).length).toBe(1);
        expect(frames[frames.length - 1]!.at).toBeLessThan(4300);   // quiet after that
        // the gap between sends is TOWN_SEND_MS
        for (let i = 1; i < during.length; i++) expect(during[i]!.at - during[i - 1]!.at).toBeGreaterThanOrEqual(TOWN_SEND_MS);
    });

    it('sends again at once when asked (someone joined)', () => {
        const s = new MoveSender();
        for (let t = 0; t < 3000; t += 16) { s.sample(t, 5, 0, 5, 0, 'idle'); s.tick(t); }
        s.resend();
        let got = null;
        for (let t = 3000; t < 3400 && !got; t += 16) { s.sample(t, 5, 0, 5, 0, 'idle'); got = s.tick(t); }
        expect(got?.payload.samples[0]).toMatchObject({ x: 5, z: 5 });
    });

    it('sends the vehicle tail with every batch, and the same number of batches as walking', () => {
        const s = new MoveSender(), walk = new MoveSender();
        let n = 0, nw = 0, last = null;
        for (let t = 0; t < 5000; t += 16) {
            s.sample(t, t * 0.03, 0, 0, 0, 'drive'); walk.sample(t, t * 0.016, 0, 0, 0, 'walk');
            const f = s.tick(t, 1, 0, 45, 0, 0), g = walk.tick(t);
            if (f) { n++; last = f; }
            if (g) nw++;
        }
        expect(n).toBe(nw);
        const d = decodeMove(encodeMove(last!.payload))!;
        expect([d.veh, d.seat, d.spd]).toEqual([1, 0, 45]);
    });
});

describe('vehicles in the buffer', () => {
    it('keeps the tail with each sample, and the newest claim', () => {
        const b = new MoveBuffer(), out = pose();
        const ride: MoveBatch = { samples: [{ dt: 0, x: 1, y: 0, z: 0, yaw: 0, st: 'walk' }, { dt: 83, x: 2, y: 0, z: 0, yaw: 0, st: 'ride' }], veh: 2, seat: 3, spd: 0 };
        b.push(decodeMove(encodeMove(ride))!, 1000);
        expect(b.latest).toEqual({ st: 'ride', veh: 2, seat: 3 });
        b.sample(1000 + TOWN_RENDER_DELAY_MS + 200, out);
        expect([out.st, out.veh, out.seat]).toEqual(['ride', 2, 3]);
        b.push(decodeMove(encodeMove({ samples: [{ dt: 0, x: 3, y: 0, z: 0, yaw: 0, st: 'fly' }], veh: 50, seat: 0, spd: 90, pitch: 0.2, roll: -0.4 }))!, 1100);
        expect(b.latest.veh).toBe(50);
        b.sample(1100 + TOWN_RENDER_DELAY_MS + 500, out);
        expect(out.st).toBe('fly');
        expect(out.spd).toBe(90);
        expect(out.roll).toBeCloseTo(-0.4);
    });
});
