import { describe, expect, it } from 'vitest';
import { FESTIVAL, VoiceGate, boardwalkImpulse, cents, deviceMix, jitter, loudnessComp, noiseTable, placeKey, pulseWave, roomImpulse, softWave } from './audio-mix';

const cfg = { maxVoices: 10, softVoices: 4, lowEnd: false };

describe('VoiceGate', () => {
    it('drops the same recipe started twice in the same moment', () => {
        const g = new VoiceGate(cfg);
        expect(g.admit(0, 'a', 0, 0.1)).not.toBeNull();
        expect(g.admit(0.01, 'a', 0.01, 0.1)).toBeNull();
        expect(g.admit(0.01, 'b', 0.01, 0.1)).not.toBeNull();
    });

    it('lets a scheduled run of the same note through (different start times)', () => {
        const g = new VoiceGate(cfg);
        for (let i = 0; i < 4; i++) expect(g.admit(0, 'n', i * 0.1, 0.1)).not.toBeNull();
    });

    it('flags a quick repeat so it can be varied, but not a slow one', () => {
        const g = new VoiceGate(cfg);
        expect(g.admit(0, 'k', 0, 0.1)!.repeat).toBe(false);
        expect(g.admit(0.2, 'k', 0.2, 0.1)!.repeat).toBe(true);
        expect(g.admit(1.5, 'k', 1.5, 0.1)!.repeat).toBe(false);
    });

    it('a wider window rate-limits a preset', () => {
        const g = new VoiceGate(cfg);
        expect(g.admit(0, 'step', 0, 0.03, 0.06)).not.toBeNull();
        expect(g.admit(0.04, 'step', 0.04, 0.03, 0.06)).toBeNull();
        expect(g.admit(0.07, 'step', 0.07, 0.03, 0.06)).not.toBeNull();
    });

    it('turns new sounds down as the mix crowds, skips quiet ones when full, and everything past 1.5x', () => {
        const g = new VoiceGate(cfg);
        expect(g.admit(0, 'x0', 0, 0.1)!.gain).toBe(1);
        g.add(1, 7);
        const crowded = g.admit(0, 'x1', 0, 0.1)!;
        expect(crowded.gain).toBeLessThan(1);
        expect(crowded.gain).toBeGreaterThanOrEqual(0.55);
        g.add(1, 3);
        expect(g.admit(0, 'quiet', 0, 0.02)).toBeNull();
        expect(g.admit(0, 'loud', 0, 0.1)).not.toBeNull();
        g.add(1, 5);
        expect(g.admit(0, 'loud2', 0, 0.2)).toBeNull();
        // once those voices have ended there's room again
        expect(g.admit(1.01, 'later', 1.01, 0.02)).not.toBeNull();
        expect(g.active(1.01)).toBe(0);
    });

    it("doesn't grow its memory without end", () => {
        const g = new VoiceGate(cfg);
        for (let i = 0; i < 2000; i++) g.admit(i * 0.01, 'k' + i, i * 0.01, 0.1);
        expect((g as unknown as { last: Map<string, number> }).last.size).toBeLessThan(600);
    });
});

describe('the palette', () => {
    it('soft waves: a reed has no even harmonics, and both fall faster than the raw 1/n buzz', () => {
        for (const kind of ['square', 'sawtooth'] as const) {
            const [re, im] = softWave(kind);
            expect(re.every((v) => v === 0)).toBe(true);
            for (let h = 2; h < im.length; h++) {
                if (kind === 'square' && h % 2 === 0) { expect(im[h]).toBe(0); continue; }
                expect(im[h]! / im[1]!).toBeLessThan(1 / h);
            }
        }
    });

    it('trims only high tones, and never by much', () => {
        expect(loudnessComp(440)).toBe(1);
        expect(loudnessComp(1800)).toBe(1);
        expect(loudnessComp(3000)).toBeLessThan(1);
        expect(loudnessComp(20000)).toBe(0.7);
        expect(loudnessComp(NaN)).toBe(1);
    });

    it('cents and jitter', () => {
        expect(cents(1200)).toBeCloseTo(2);
        expect(cents(-1200)).toBeCloseTo(0.5);
        for (let i = 0; i < 50; i++) { const j = jitter(10); expect(j).toBeGreaterThan(cents(-10.001)); expect(j).toBeLessThan(cents(10.001)); }
        expect(jitter(30, () => 0.5)).toBe(1);
    });

    it('the festival scale is G major pentatonic, rising', () => {
        expect(FESTIVAL[0]).toBeCloseTo(196);
        expect(FESTIVAL[5]).toBeCloseTo(392);
        expect(FESTIVAL[6]).toBeCloseTo(440, 0);
        for (let i = 1; i < FESTIVAL.length; i++) expect(FESTIVAL[i]!).toBeGreaterThan(FESTIVAL[i - 1]!);
    });

    it('the boardwalk echo fades out, starts without a click and stays in range', () => {
        let s = 1;
        const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
        const [l, r] = boardwalkImpulse(8000, 0.9, rand);
        expect(l.length).toBe(7200);
        expect(Math.abs(l[0]!)).toBeLessThan(1e-6);
        const energy = (a: Float32Array, from: number, to: number) => { let e = 0; for (let i = from; i < to; i++) e += a[i]! * a[i]!; return e; };
        expect(energy(l, 0, 1800)).toBeGreaterThan(energy(l, 5400, 7200) * 20);
        expect(Math.max(...l.map(Math.abs), ...r.map(Math.abs))).toBeLessThanOrEqual(1);
        expect(l.some((v, i) => v !== r[i])).toBe(true);
    });

    it('guesses a small device from cores, memory or a phone', () => {
        expect(deviceMix({ hardwareConcurrency: 16, deviceMemory: 16, userAgent: 'Windows' }).lowEnd).toBe(false);
        expect(deviceMix({ hardwareConcurrency: 4 }).lowEnd).toBe(true);
        expect(deviceMix({ hardwareConcurrency: 8, deviceMemory: 2 }).lowEnd).toBe(true);
        expect(deviceMix({ hardwareConcurrency: 6, userAgent: 'iPhone' }).lowEnd).toBe(true);
        expect(deviceMix({}).maxVoices).toBe(48);
        const lo = deviceMix({ hardwareConcurrency: 2 });
        expect(lo.maxVoices).toBeLessThan(48);
    });
});

describe('noise colours, the pulse and rooms', () => {
    const seeded = (s = 1) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
    /** how much of a signal's energy changes from one sample to the next: high for white, low for brown */
    const roughness = (d: Float32Array) => { let a = 0, b = 0; for (let i = 1; i < d.length; i++) { a += (d[i]! - d[i - 1]!) ** 2; b += d[i]! ** 2; } return a / b; };

    it('each colour stays in range and sounds its colour', () => {
        const n = 8000, t = Object.fromEntries((['white', 'pink', 'brown', 'crackle', 'grit'] as const).map((c) => [c, noiseTable(c, n, seeded())]));
        for (const [c, d] of Object.entries(t)) { expect(d.length).toBe(n); expect(Math.max(...d.map(Math.abs)), c).toBeLessThanOrEqual(1); }
        expect(roughness(t.white!)).toBeGreaterThan(roughness(t.pink!));
        expect(roughness(t.pink!)).toBeGreaterThan(roughness(t.brown!));
        // crackle is sparse: most of it is near silence between grains
        expect(t.crackle!.filter((v) => Math.abs(v) < 0.05).length).toBeGreaterThan(n * 0.6);
        // grit holds each value for three samples
        expect(t.grit![0]).toBe(t.grit![1]); expect(t.grit![1]).toBe(t.grit![2]);
        // pink and brown carry no DC
        for (const c of ['pink', 'brown']) expect(Math.abs(t[c]!.reduce((s, v) => s + v, 0) / n), c).toBeLessThan(0.05);
    });

    it('the pulse is a narrow square: even partials present, falling off', () => {
        const [re, im] = pulseWave();
        expect(im.every((v) => v === 0)).toBe(true);
        expect(re[2]).not.toBe(0); expect(re[4]).toBeCloseTo(0, 6);
        expect(Math.abs(re[1]!)).toBeGreaterThan(Math.abs(re[3]!));
    });

    it('a room: its early reflections, a tail that dies away, a flutter if it has one', () => {
        const rate = 8000, rand = seeded(3);
        const [l, r] = roomImpulse(rate, { name: 't', rt60: 0.5, early: [[0.05, 0.6]], damp: 0.5, flutter: { gap: 0.03, n: 4, gain: 0.4 } }, rand);
        expect(l[0]).toBe(0);
        expect(l.length).toBeGreaterThan(rate * 0.5);
        expect(Math.max(...l.map(Math.abs), ...r.map(Math.abs))).toBeLessThanOrEqual(0.95);
        // the reflection stands out above the tail around it
        const at = Math.floor(0.05 * rate), near = (i: number) => Math.max(Math.abs(l[i]!), Math.abs(l[i + 1]!), Math.abs(l[i + 2]!));
        expect(near(at)).toBeGreaterThan(Math.abs(l[at + 40]!) * 1.5);
        const e = (a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += l[i]! ** 2; return s; };
        expect(e(0, l.length / 4)).toBeGreaterThan(e(l.length * 3 / 4, l.length) * 10);
        // a big open space waits before it answers
        const [sky] = roomImpulse(rate, { name: 'sky', rt60: 1, pre: 0.05, damp: 0.9 }, rand);
        expect(sky.slice(0, Math.floor(0.05 * rate)).every((v) => v === 0)).toBe(true);
    });
});

describe('placeKey', () => {
    it('leaves unplaced sounds alone', () => {
        expect(placeKey(undefined, 0.05)).toBe('');
        expect(placeKey(NaN, 0.05)).toBe('');
    });
    it('tells sides and distances apart, but not tiny differences', () => {
        expect(placeKey(-0.8, 0.05)).not.toBe(placeKey(0.8, 0.05));
        expect(placeKey(0.8, 0.05)).not.toBe(placeKey(0.8, 0.012));
        expect(placeKey(0.8, 0.05)).toBe(placeKey(0.81, 0.051));
        expect(placeKey(0, 0.05)).not.toBe('');
        expect(placeKey(5, 0.05)).toBe(placeKey(1, 0.05));
    });
});
