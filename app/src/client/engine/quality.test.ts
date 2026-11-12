import { describe, expect, it } from 'vitest';
import { PerfGovernor, guessDevice, pixelRatioFor, type DeviceInfo, type GovernorInput } from './quality';

const desktop: DeviceInfo = { gpu: 'ANGLE (NVIDIA GeForce RTX 3060)', cores: 12, memory: 16, chromeOS: false, touch: false, screenMin: 1080, mobileUA: false };

describe('device guess', () => {
    it('starts phones and Chromebooks low, desktops high', () => {
        expect(guessDevice(desktop)).toMatchObject({ tier: 2, quality: 'high' });
        expect(guessDevice({ ...desktop, touch: true, screenMin: 390, mobileUA: true, gpu: 'Adreno 640' })).toMatchObject({ tier: 0, quality: 'low' });
        expect(guessDevice({ ...desktop, chromeOS: true, cores: 4, memory: 4, gpu: 'Mali-G72' })).toMatchObject({ tier: 1, quality: 'low' });
        expect(guessDevice({ ...desktop, gpu: 'Intel(R) UHD Graphics 620', cores: 8 })).toMatchObject({ tier: 1, quality: 'medium' });
        expect(guessDevice({ ...desktop, gpu: 'SwiftShader' }).quality).toBe('low');
    });

    it('caps the pixel ratio by tier and screen', () => {
        expect(pixelRatioFor('high', 3, 99)).toBe(2);
        expect(pixelRatioFor('medium', 2, 99)).toBe(1.25);
        expect(pixelRatioFor('low', 2, 99)).toBe(1);
        expect(pixelRatioFor('high', 2, 0.3)).toBe(0.6);   // never below 0.6
    });
});

describe('adapting to slow frames', () => {
    const feed = (g: PerfGovernor, ms: number, secs: number, s: GovernorInput, t0 = 0) => {
        const acts = [];
        let now = t0;
        for (let i = 0; i < secs * 1000 / ms; i++) { now += ms; const a = g.frame(ms, now, s); if (a) acts.push(a); }
        return { acts, now };
    };

    it('draws fewer pixels first on a high-DPI screen, then drops a quality tier', () => {
        const g = new PerfGovernor();
        const s: GovernorInput = { quality: 'high', manual: false, autoRes: true, dpr: 2, pr: 2 };
        const r1 = feed(g, 40, 10, s);
        expect(r1.acts[0]).toEqual({ kind: 'res', prMax: 1.5 });
        const g2 = new PerfGovernor();
        const r2 = feed(g2, 40, 10, { ...s, dpr: 1, pr: 1 });
        expect(r2.acts[0]).toMatchObject({ kind: 'quality', quality: 'medium' });
    });

    it('never changes a quality the player picked, only the resolution', () => {
        const g = new PerfGovernor();
        const r = feed(g, 40, 20, { quality: 'high', manual: true, autoRes: true, dpr: 1, pr: 1 });
        expect(r.acts.every((a) => a.kind === 'res')).toBe(true);
        expect(r.acts[0]).toEqual({ kind: 'res', prMax: 0.85 });
        const off = new PerfGovernor();
        expect(feed(off, 40, 20, { quality: 'high', manual: true, autoRes: false, dpr: 1, pr: 1 }).acts).toEqual([]);
    });

    it('leaves smooth games alone and steps back up after a long smooth stretch', () => {
        const g = new PerfGovernor(1.2);
        expect(feed(g, 16, 6, { quality: 'high', manual: false, autoRes: true, dpr: 2, pr: 2 }).acts).toEqual([]);
        const up = feed(g, 16, 20, { quality: 'high', manual: false, autoRes: true, dpr: 2, pr: 1.2 });
        expect(up.acts[0]?.kind).toBe('res');
        expect((up.acts[0] as { prMax: number }).prMax).toBeGreaterThan(1.2);
    });

    it('ignores the long frame after coming back to the tab', () => {
        const g = new PerfGovernor();
        g.hold = 0;
        expect(g.frame(5000, 5000, { quality: 'high', manual: false, autoRes: true, dpr: 1, pr: 1 })).toBeNull();
    });
});
