// An offline renderer for the sound designer's layers (audio-kit.ts), in plain JavaScript, so the tests can listen
// to every scene's sounds in Node: render a cue or a tone to samples, then measure it (loudness, length, brightness,
// noisiness, pitch, a coarse spectrum) and compare scenes with each other. It follows WebAudio's own rules for the
// envelopes (linear attack, exponential fade) and uses the same biquad formulas, so what it measures is what plays.

import type { FilterKind, Layer, Wave } from './audio-kit';
import { noiseTable, pulseWave, softWave } from './audio-mix';

const TAU = Math.PI * 2;

/** one period of a wave, as a table */
const tables = new Map<Wave, Float32Array>();
function table(w: Wave): Float32Array {
    let t = tables.get(w);
    if (t) return t;
    const n = 2048;
    t = new Float32Array(n);
    if (w === 'reed' || w === 'horn' || w === 'pulse') {
        const [re, im] = w === 'pulse' ? pulseWave() : softWave(w === 'reed' ? 'square' : 'sawtooth');
        let peak = 0;
        for (let i = 0; i < n; i++) {
            let v = 0;
            for (let h = 1; h < re.length; h++) v += re[h]! * Math.cos(TAU * h * i / n) + im[h]! * Math.sin(TAU * h * i / n);
            t[i] = v; peak = Math.max(peak, Math.abs(v));
        }
        // WebAudio normalises periodic waves to a peak of 1
        for (let i = 0; i < n; i++) t[i]! /= peak || 1;
    } else {
        for (let i = 0; i < n; i++) {
            const p = i / n;
            t[i] = w === 'sine' ? Math.sin(TAU * p) : w === 'triangle' ? (p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4) : w === 'square' ? (p < 0.5 ? 1 : -1) : 2 * ((p + 0.5) % 1) - 1;
        }
    }
    tables.set(w, t);
    return t;
}

/** the RBJ cookbook biquad, as WebAudio computes it */
class Biquad {
    private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
    private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
    constructor(private type: FilterKind, private q: number, private rate: number) {}
    set(f: number): void {
        const w = TAU * Math.max(10, Math.min(this.rate * 0.49, f)) / this.rate, cs = Math.cos(w), sn = Math.sin(w);
        const q = Math.max(0.0001, this.q), alpha = sn / (2 * q);
        let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
        if (this.type === 'lowpass') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; }
        else if (this.type === 'highpass') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; }
        else if (this.type === 'bandpass') { b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; }
        else if (this.type === 'notch') { b0 = 1; b1 = -2 * cs; b2 = 1; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; }
        else { b0 = 1; b1 = 0; b2 = 0; a0 = 1; a1 = 0; a2 = 0; }
        this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    }
    run(x: number): number {
        const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
        this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
        return y;
    }
}

export interface RenderOpts {
    rate?: number;
    /** a phone: skip the layers marked as detail */
    lowEnd?: boolean;
    rand?: () => number;
}

const noiseCache = new Map<string, Float32Array>();

/** render layers to mono samples (the length of the longest layer, plus a little) */
export function renderLayers(ls: readonly Layer[], o: RenderOpts = {}): Float32Array {
    const rate = o.rate ?? 22050, rand = o.rand ?? Math.random, nyq = rate / 2;
    let len = 0;
    for (const l of ls) len = Math.max(len, (l.delay ?? 0) + l.dur);
    const out = new Float32Array(Math.ceil((len + 0.02) * rate));
    for (const l of ls) {
        if (o.lowEnd && l.detail) continue;
        if (!(l.vol > 0) || !(l.dur > 0)) continue;
        if (!l.noise && !(l.f! > 0 && l.f! < nyq * 0.95)) continue;
        const s0 = Math.round((l.delay ?? 0) * rate), n = Math.round(l.dur * rate);
        const a = Math.max(0.001, Math.min(l.attack ?? (l.noise ? 0.0015 : 0.004), l.dur * 0.8));
        const hold = Math.max(a, Math.min(l.hold ?? a, l.dur - 0.01));
        const ratio = 0.0001 / l.vol;
        let noise: Float32Array | null = null, nOff = 0;
        if (l.noise) {
            const key = `${l.noise}:${rate}`;
            // the tables come from their own fixed seed, so a render's randomness only picks where each burst starts
            let seed = 99991;
            noise = noiseCache.get(key) ?? noiseTable(l.noise, rate, () => ((seed = (seed * 16807) % 2147483647) / 2147483647));
            noiseCache.set(key, noise);
            nOff = Math.floor(rand() * 0.9 * rate);
        }
        const wt = l.noise ? null : table(l.wave ?? 'sine');
        const f = l.f ?? 0, f2 = l.f2 && l.f2 > 0 ? Math.min(l.f2, nyq * 0.95) : 0, gl = Math.min(l.dur, l.glide ?? l.dur);
        let filt: Biquad | null = null;
        const F = l.filter;
        if (F) { filt = new Biquad(F.type, F.q ?? 1, rate); filt.set(F.f); }
        const fgl = F ? Math.min(l.dur, F.glide ?? l.dur) : 0;
        let ph = 0, mph = 0;
        for (let i = 0; i < n && s0 + i < out.length; i++) {
            const t = i / rate;
            // the envelope: a linear rise, a hold, then an exponential fall to 0.0001
            const env = t < a ? l.vol * t / a : t < hold ? l.vol : l.vol * Math.pow(ratio, (t - hold) / Math.max(1e-6, l.dur - hold));
            let x: number;
            if (noise) x = noise[(nOff + i) % noise.length]!;
            else {
                let fr = f2 ? f * Math.pow(f2 / f, Math.min(1, t / gl)) : f;
                if (l.vib) fr *= Math.pow(2, l.vib.cents * Math.sin(TAU * l.vib.rate * t) / 1200);
                if (l.fm) {
                    const depth = fr * l.fm.index * Math.pow(Math.max(1e-4, l.fm.end ?? 0.1), t / l.dur);
                    mph += fr * l.fm.ratio / rate;
                    fr += depth * Math.sin(TAU * mph);
                }
                ph += fr / rate; ph -= Math.floor(ph);
                x = wt![Math.floor(ph * wt!.length) % wt!.length]!;
            }
            x *= env;
            if (l.trem) { const d = Math.min(1, l.trem.depth); x *= 1 - d / 2 + (d / 2) * Math.sin(TAU * l.trem.rate * t); }
            if (filt && F) {
                if (F.to && i % 32 === 0) filt.set(F.f * Math.pow(F.to / F.f, Math.min(1, t / fgl)));
                x = filt.run(x);
            }
            out[s0 + i]! += x;
        }
    }
    return out;
}

// ---------- measuring ----------

function fft(re: Float64Array, im: Float64Array): void {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; }
    }
    for (let len = 2; len <= n; len <<= 1) {
        const ang = -TAU / len, wr = Math.cos(ang), wi = Math.sin(ang);
        for (let i = 0; i < n; i += len) {
            let cr = 1, ci = 0;
            for (let k = 0; k < len / 2; k++) {
                const ar = re[i + k + len / 2]! * cr - im[i + k + len / 2]! * ci, ai = re[i + k + len / 2]! * ci + im[i + k + len / 2]! * cr;
                re[i + k + len / 2] = re[i + k]! - ar; im[i + k + len / 2] = im[i + k]! - ai;
                re[i + k]! += ar; im[i + k]! += ai;
                const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
            }
        }
    }
}

/** the magnitude spectrum of the whole sound (zero-padded), and the Hz per bin */
export function spectrum(x: Float32Array, rate: number): { mag: Float64Array; hz: number } {
    let n = 1;
    while (n < x.length) n <<= 1;
    n = Math.max(n, 4096);
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < x.length; i++) re[i] = x[i]!;
    fft(re, im);
    const mag = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i]!, im[i]!);
    return { mag, hz: rate / n };
}

/** coarse log-spaced bands, 80 Hz to 10 kHz */
export const BANDS = [80, 160, 320, 640, 1280, 2560, 5120, 10240] as const;

export interface Features {
    /** the loudest 10 ms, in dB */
    loud: number;
    /** the same, weighted the way ears hear (A-weighting: lows and the very top count for less) */
    loudA: number;
    peak: number;
    /** seconds from the first moment above -40 dB (of the loudest) to the last */
    dur: number;
    /** seconds to the loudest moment */
    attack: number;
    /** the brightness: the spectrum's centre of mass, Hz */
    centroid: number;
    /** 0 = a pure tone .. 1 = flat noise (spectral flatness, 100 Hz..10 kHz) */
    flat: number;
    /** the share of energy in each of BANDS' octaves */
    bands: number[];
    /** how many separate hits it has (the envelope's peaks at least 8 dB above the dip before them) */
    onsets: number;
}

/** the A-weighting curve, as a power gain */
function aWeight(f: number): number {
    const f2 = f * f, n = 12194 ** 2 * f2 * f2, d = (f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2);
    const a = n / d / 0.7943;
    return a * a;
}

export function measure(x: Float32Array, rate: number): Features {
    const win = Math.max(1, Math.round(rate * 0.01)), hop = Math.max(1, Math.round(rate * 0.0025));
    const env: number[] = [];
    let peak = 0;
    for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]!));
    for (let s = 0; s + win <= x.length; s += hop) { let e = 0; for (let i = s; i < s + win; i++) e += x[i]! * x[i]!; env.push(Math.sqrt(e / win)); }
    const top = Math.max(1e-12, ...env), floor = top * 0.01;
    let first = -1, last = -1, at = 0;
    env.forEach((v, i) => { if (v >= floor) { if (first < 0) first = i; last = i; } if (v === top) at = i; });
    // a hit: rising 8 dB over the quietest moment since the last one (and within 20 dB of the loudest); it's over once
    // it has fallen 8 dB from its own peak
    let onsets = 0, armed = true, dip = 0, hitPeak = 0;
    for (const v of env) {
        if (armed) {
            dip = Math.min(dip, v);
            if (v > top * 0.1 && v > dip * 2.5) { onsets++; armed = false; hitPeak = v; }
        } else {
            hitPeak = Math.max(hitPeak, v);
            if (v < hitPeak * 0.4) { armed = true; dip = v; }
        }
    }
    const { mag, hz } = spectrum(x, rate);
    let num = 0, den = 0, logSum = 0, linSum = 0, cnt = 0, wsum = 0;
    const bands = BANDS.map(() => 0);
    for (let i = 1; i < mag.length; i++) {
        const f = i * hz, p = mag[i]! * mag[i]!;
        num += f * p; den += p; wsum += p * aWeight(f);
        if (f >= 100 && f <= 10000) { logSum += Math.log(p + 1e-20); linSum += p; cnt++; }
        for (let b = 0; b < BANDS.length; b++) if (f >= BANDS[b]! && f < BANDS[b]! * 2) bands[b]! += p;
    }
    const tot = bands.reduce((s, v) => s + v, 0) || 1;
    return {
        loud: 20 * Math.log10(top), loudA: 20 * Math.log10(top) + 10 * Math.log10(Math.max(1e-12, wsum / Math.max(1e-30, den))), peak,
        dur: first < 0 ? 0 : (last - first) * hop / rate + win / rate,
        attack: at * hop / rate,
        centroid: den > 0 ? num / den : 0,
        flat: cnt ? Math.exp(logSum / cnt) / (linSum / cnt) : 0,
        bands: bands.map((v) => v / tot),
        onsets,
    };
}

/** the pitch a listener would name: the f0 whose first five harmonics carry the most (weighted 1/k), 60 Hz..2 kHz */
export function pitchOf(x: Float32Array, rate: number): number {
    const { mag, hz } = spectrum(x, rate);
    const at = (f: number) => { const i = f / hz, k = Math.floor(i); let m = 0; for (let d = -1; d <= 2; d++) m = Math.max(m, mag[k + d] ?? 0); return m; };
    let best = 0, bestF = 0;
    for (let f = 60; f <= 2000; f *= 1.002) {
        let s = 0;
        for (let k = 1; k <= 5; k++) if (f * k < rate / 2) s += at(f * k) / k;
        if (s > best) { best = s; bestF = f; }
    }
    return bestF;
}

/** how different two sounds are: their spectral shape, brightness, length and noisiness together (0 = the same) */
export function distance(a: Features, b: Features): number {
    let band = 0;
    for (let i = 0; i < a.bands.length; i++) band += Math.abs(Math.sqrt(a.bands[i]!) - Math.sqrt(b.bands[i]!));
    const bright = Math.abs(Math.log2(Math.max(20, a.centroid) / Math.max(20, b.centroid)));
    const len = Math.abs(Math.log2(Math.max(0.005, a.dur) / Math.max(0.005, b.dur)));
    return band + bright * 0.6 + len * 0.35 + Math.abs(a.flat - b.flat) * 1.5;
}
