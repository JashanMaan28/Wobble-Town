// Graphics quality: what each tier turns on, a sensible first pick for the device, and the automatic
// step-down when frames stay slow (ported from the old game's perf patch). No DOM or three.js in the logic,
// so it can be tested; `readDeviceInfo()` at the bottom is the one part that looks at the browser.

import type { DeviceTier } from '../../shared/protocol';
import type { QualityTier } from '../state/settings';

export type { QualityTier };

export interface QualitySpec {
    /** most pixels per CSS pixel (the screen's own ratio is the other cap) */
    pixelRatio: number;
    shadows: boolean;
    /** the sun's shadow map, in texels a side (the engine caps it at what the GPU can hold) */
    shadowSize: number;
    bloom: boolean;
    /** multisampling of the bloom target */
    bloomSamples: number;
    /** fog start and end in the town; the camera's far plane stops at the end, so it is also the draw distance */
    fogNear: number;
    fogFar: number;
    /** anti-aliasing on the canvas (only read when the renderer is made) */
    antialias: boolean;
}

export const QUALITY: Record<QualityTier, QualitySpec> = {
    low: { pixelRatio: 1, shadows: false, shadowSize: 1024, bloom: false, bloomSamples: 0, fogNear: 140, fogFar: 480, antialias: false },
    medium: { pixelRatio: 1.25, shadows: true, shadowSize: 2048, bloom: true, bloomSamples: 2, fogNear: 180, fogFar: 700, antialias: true },
    high: { pixelRatio: 2, shadows: true, shadowSize: 4096, bloom: true, bloomSamples: 4, fogNear: 180, fogFar: 700, antialias: true },
};

/** never render fewer than this many pixels per CSS pixel */
export const PR_MIN = 0.6;
/** a 2 s window averaging slower than this (about 38 fps) counts as slow */
export const SLOW_MS = 26;
/** ... and faster than this (holding 60 fps) counts as smooth */
export const FAST_MS = 19;

export interface DeviceInfo {
    gpu: string;
    cores: number;
    memory: number;
    chromeOS: boolean;
    touch: boolean;
    /** the shorter side of the screen in CSS pixels */
    screenMin: number;
    mobileUA: boolean;
}

export interface DeviceGuess { tier: DeviceTier; quality: QualityTier; gpu: string }

/** the first-run quality, and the rough device strength the server uses to pick who simulates a match */
export function guessDevice(d: DeviceInfo): DeviceGuess {
    const soft = /swiftshader|llvmpipe|softpipe|software/i.test(d.gpu);
    const weakGpu = /mali|powervr|adreno|videocore|intel.*\b(hd|uhd) graphics\b/i.test(d.gpu) && !/iris/i.test(d.gpu);
    const small = d.screenMin < 500;
    const phone = d.mobileUA || (d.touch && small);
    const quality: QualityTier = soft || d.cores <= 2 || d.memory <= 2 || (d.chromeOS && (d.cores <= 4 || weakGpu)) || (d.touch && small) ? 'low'
        : weakGpu || d.cores <= 4 || d.memory <= 4 || d.chromeOS || d.touch ? 'medium' : 'high';
    const tier: DeviceTier = phone || (d.touch && !d.chromeOS && d.mobileUA) ? 0
        : d.chromeOS || soft || weakGpu || d.cores <= 4 || d.memory <= 4 ? 1 : 2;
    return { tier, quality, gpu: d.gpu };
}

/** the pixel ratio to draw at: the tier's cap, the screen's ratio and the auto-resolution cap */
export function pixelRatioFor(q: QualityTier, dpr: number, prMax: number): number {
    return Math.max(Math.min(PR_MIN, dpr || 1), Math.min(QUALITY[q].pixelRatio, dpr || 1, prMax));
}

export interface GovernorInput {
    quality: QualityTier;
    /** the player picked the quality: only the resolution may change */
    manual: boolean;
    autoRes: boolean;
    dpr: number;
    /** the pixel ratio drawn right now */
    pr: number;
}

export type GovernorAction =
    | { kind: 'res'; prMax: number }
    | { kind: 'quality'; quality: QualityTier; prMax: number };

/**
 * Watches frame times. Two slow 2-second windows in a row: draw fewer pixels on a high-DPI screen, else drop a
 * quality tier (unless the player picked it), else draw fewer pixels still. Six smooth windows: try more pixels again,
 * but not past a level that was slow just after going up.
 */
export class PerfGovernor {
    prMax = 99;
    ceil = 99;
    hold = 4000;
    private wT = 0;
    private wN = 0;
    private bad = 0;
    private good = 0;
    private upAt = -1e9;
    private upFrom = 99;
    /** the average frame time of the last window, ms */
    avg = 0;

    constructor(prMax = 99) { this.prMax = prMax > 0 ? prMax : 99; }

    /** one frame took `rawMs`; `now` is a clock in ms. Returns what to change, if anything. */
    frame(rawMs: number, now: number, s: GovernorInput): GovernorAction | null {
        if (!s.autoRes && (s.manual || s.quality === 'low')) return null;
        if (rawMs <= 0 || rawMs > 1000) return null;   // coming back to the tab
        if (this.hold > 0) { this.hold -= rawMs; this.wT = 0; this.wN = 0; return null; }
        this.wT += rawMs; this.wN++;
        if (this.wT < 2000) return null;
        const avg = this.wT / this.wN; this.wT = 0; this.wN = 0; this.avg = avg;
        if (avg > SLOW_MS) { this.good = 0; if (++this.bad >= 2) { this.bad = 0; return this.stepDown(now, s); } }
        else if (avg < FAST_MS) { this.bad = 0; if (++this.good >= 6) { this.good = 0; return this.stepUp(now, s); } }
        else { this.bad = 0; this.good = 0; }
        return null;
    }

    private stepDown(now: number, s: GovernorInput): GovernorAction | null {
        const canQ = !s.manual && s.quality !== 'low', canR = s.autoRes;
        if (now - this.upAt < 15000) this.ceil = Math.min(this.ceil, this.upFrom);   // just went up and it got slow again: don't try that again
        let act: GovernorAction;
        if (canR && s.pr > 1.01) { this.prMax = Math.max(1, s.pr * 0.75); act = { kind: 'res', prMax: this.prMax }; }
        else if (canQ) act = { kind: 'quality', quality: s.quality === 'high' ? 'medium' : 'low', prMax: this.prMax };
        else if (canR && s.pr > PR_MIN + 0.01) { this.prMax = Math.max(PR_MIN, s.pr * 0.85); act = { kind: 'res', prMax: this.prMax }; }
        else return null;
        this.hold = 2500;
        return act;
    }

    private stepUp(now: number, s: GovernorInput): GovernorAction | null {
        if (!s.autoRes) return null;
        const top = Math.min(QUALITY[s.quality].pixelRatio, s.dpr || 1);
        if (s.pr >= top - 0.001) return null;
        let next = Math.min(top, s.pr / 0.85, this.ceil);
        if (s.pr < 1 && next > 0.95) next = 1;
        if (next <= s.pr + 0.01 || next > this.ceil + 0.001) return null;
        this.upFrom = s.pr; this.prMax = next; this.upAt = now; this.hold = 2500;
        return { kind: 'res', prMax: next };
    }

    /** the player changed quality or auto-resolution: start over at full resolution */
    resetRes(): void { this.prMax = 99; this.ceil = 99; this.hold = 3000; }
}

/** what the browser says about this device (only called in the browser) */
export function readDeviceInfo(): DeviceInfo {
    let gpu = '';
    try {
        const c = document.createElement('canvas'), gl = c.getContext('webgl');
        if (gl) {
            const e = gl.getExtension('WEBGL_debug_renderer_info');
            gpu = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
            gl.getExtension('WEBGL_lose_context')?.loseContext();
        }
    } catch { /* no WebGL info */ }
    const nav = navigator as Navigator & { deviceMemory?: number };
    const ua = nav.userAgent || '';
    return {
        gpu,
        cores: nav.hardwareConcurrency || 4,
        memory: nav.deviceMemory || 8,
        chromeOS: /CrOS/.test(ua),
        touch: isTouchDevice(),
        screenMin: Math.min(screen.width || 9999, screen.height || 9999),
        mobileUA: /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints || 0) > 1),
    };
}

/** a phone or tablet: the main pointer is a finger */
export function isTouchDevice(): boolean {
    // ?touch in the address forces the touch controls on (tests, and devices that report themselves wrongly)
    try { if (new URLSearchParams(location.search).has('touch')) return true; } catch { /* no location */ }
    try { return matchMedia('(pointer: coarse)').matches || ((navigator.maxTouchPoints || 0) > 0 && !matchMedia('(any-pointer: fine)').matches); } catch { return false; }
}

let cachedTier: DeviceTier | null = null;
/** the device strength the network layer sends in `hello` */
export function deviceTier(): DeviceTier {
    if (cachedTier === null) cachedTier = guessDevice(readDeviceInfo()).tier;
    return cachedTier;
}
