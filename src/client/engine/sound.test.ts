// Sound against a fake AudioContext: what it builds, what it skips, and how it behaves when muted or hidden.
// (How it actually sounds is checked by rendering in a browser; this is the bookkeeping.)

import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KartAudio } from '../games/kart/audio';
import { PropSound } from '../games/prop/sound';
import { Sound } from './sound';

class Param {
    value: number; calls: string[] = [];
    /** the highest value any automation asked for */
    peak = 0;
    constructor(v = 0) { this.value = v; }
    private to(v: number) { this.value = v; this.peak = Math.max(this.peak, v); }
    setValueAtTime(v: number) { this.calls.push('set'); this.to(v); return this; }
    linearRampToValueAtTime(v: number) { this.calls.push('lin'); this.to(v); return this; }
    exponentialRampToValueAtTime(v: number) {
        if (!(v > 0)) throw new RangeError('exponential ramp to ' + v);
        this.calls.push('exp'); this.to(v); return this;
    }
    setTargetAtTime(v: number) { this.calls.push('target'); this.to(v); return this; }
    cancelScheduledValues() { this.calls.push('cancel'); return this; }
}
class Node {
    outs: unknown[] = [];
    constructor(public ctx: FakeAC, public kind: string) { ctx.nodes.push(this); }
    connect<T>(n: T): T { this.outs.push(n); return n; }
    disconnect() { this.outs = []; }
}
class Osc extends Node {
    type = 'sine'; frequency = new Param(440); detune = new Param(0); wave: unknown = null; started = 0; stopped = 0;
    setPeriodicWave(w: unknown) { this.wave = w; this.type = 'custom'; }
    start() { this.started++; this.ctx.starts++; }
    stop() { this.stopped++; }
}
class Src extends Osc { buffer: unknown = null; loop = false; offset = -1; override start(_t?: number, off?: number) { super.start(); this.offset = off ?? 0; } }
class FakeAC {
    static last: FakeAC | null = null;
    /** like a real context: the state changes only when resume()/suspend() settles, not when it's called */
    static lag = false;
    /** resume() is refused (no click yet) */
    static refuse = false;
    nodes: Node[] = []; starts = 0; currentTime = 0; sampleRate = 8000; state = 'suspended'; resumes = 0; suspends = 0;
    destination = new Node(this, 'dest');
    constructor() { FakeAC.last = this; }
    gain() { const n = new Node(this, 'gain') as Node & { gain: Param }; n.gain = new Param(1); return n; }
    createGain() { return this.gain(); }
    createOscillator() { return new Osc(this, 'osc'); }
    createBufferSource() { return new Src(this, 'src'); }
    createBiquadFilter() { const n = new Node(this, 'filter') as Node & Record<string, unknown>; Object.assign(n, { type: 'lowpass', frequency: new Param(), Q: new Param(), gain: new Param() }); return n; }
    createDynamicsCompressor() { const n = new Node(this, 'comp') as Node & Record<string, unknown>; Object.assign(n, { threshold: new Param(), knee: new Param(), ratio: new Param(), attack: new Param(), release: new Param() }); return n; }
    createStereoPanner() { const n = new Node(this, 'pan') as Node & { pan: Param }; n.pan = new Param(); return n; }
    createConvolver() { return Object.assign(new Node(this, 'conv'), { buffer: null }); }
    createWaveShaper() { return Object.assign(new Node(this, 'shaper'), { curve: null, oversample: 'none' }); }
    createPeriodicWave(re: Float32Array, im: Float32Array) { return { re, im }; }
    createBuffer(ch: number, n: number) { const d = Array.from({ length: ch }, () => new Float32Array(n)); return { length: n, getChannelData: (i: number) => d[i]! }; }
    resume() { this.resumes++; return this.become('running', FakeAC.refuse); }
    suspend() { this.suspends++; return this.become('suspended', false); }
    private become(state: string, refuse: boolean): Promise<void> {
        if (refuse) return Promise.reject(new Error('not allowed'));
        if (!FakeAC.lag) { this.state = state; return Promise.resolve(); }
        return Promise.resolve().then(() => { this.state = state; });
    }
    close() { this.state = 'closed'; return Promise.resolve(); }
    count(kind: string) { return this.nodes.filter((n) => n.kind === kind).length; }
}

const desktop = { maxVoices: 48, softVoices: 14, lowEnd: false };
const g = globalThis as unknown as { window?: unknown };
let saved: unknown;
beforeEach(() => { saved = g.window; g.window = { AudioContext: FakeAC }; FakeAC.last = null; FakeAC.lag = false; FakeAC.refuse = false; });
afterEach(() => { g.window = saved; });

const started = (vol = 0.7, mix = desktop) => { const s = new Sound(vol, { mix }); s.unlock(); return { s, ac: FakeAC.last! }; };

/** does audio from this node get to `to` (following connections)? */
const reaches = (from: unknown, to: unknown, seen = new Set<unknown>()): boolean => {
    if (from === to) return true;
    const outs = (from as Node | null)?.outs;
    if (!outs || seen.has(from)) return false;
    seen.add(from);
    return outs.some((n) => reaches(n, to, seen));
};
/** let promise callbacks run */
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const panners = (ac: FakeAC) => ac.nodes.filter((n) => n.kind === 'pan').map((n) => (n as Node & { pan: Param }).pan.value);
const oscs = (ac: FakeAC) => ac.nodes.filter((n): n is Osc => n.kind === 'osc');
/** the loudest an oscillator voice gets (its envelope gain node is the first thing it connects to) */
const peak = (o: Osc) => (o.outs[0] as Node & { gain: Param }).gain.peak;

describe('Sound', () => {
    it('is silent and harmless before the first click', () => {
        const s = new Sound(0.7, { mix: desktop });
        expect(s.ready).toBe(false); expect(s.context).toBeNull(); expect(s.output).toBeNull(); expect(s.now()).toBe(0);
        s.tone(440, 0.1); s.noise(0.1); s.step(); s.win(); s.engine(true, 10); s.setVolume(0.3); s.suspend(true);
        expect(s.loop({ type: 'noise', gain: 0.1 })).toBeNull();
        expect(FakeAC.last).toBeNull();
    });

    it('unlock builds the mix once and starts it', () => {
        const { s, ac } = started();
        expect(s.ready).toBe(true); expect(ac.state).toBe('running');
        expect(ac.count('comp')).toBe(1); expect(ac.count('conv')).toBe(1);
        s.unlock();
        expect(FakeAC.last).toBe(ac); expect(ac.count('comp')).toBe(1);
        expect((s.output as unknown as { gain: Param }).gain.value).toBeCloseTo(0.7);
    });

    it("Kart's wind runs on the public loop, not the synth's insides", () => {
        const { s, ac } = started();
        const k = new KartAudio(s);
        k.windSet(0);
        expect(ac.count('src')).toBe(0);
        k.windSet(0.5);
        const wind = ac.nodes.filter((n): n is Src => n.kind === 'src' && (n as Src).loop);
        expect(wind.length).toBe(1);
        expect(reaches(wind[0]!, ac.destination)).toBe(true);
        k.windSet(1); k.windSet(0);
        expect(ac.nodes.filter((n) => n.kind === 'src' && (n as Src).loop).length).toBe(1);
        k.dispose();
        expect(wind[0]!.stopped).toBe(1);
        // before the first click there's no audio: the wind just waits
        const quiet = new KartAudio(new Sound(0.7, { mix: desktop }));
        expect(() => { quiet.windSet(0.7); quiet.dispose(); }).not.toThrow();
    });

    it('a low-end device gets no echo', () => {
        const { ac } = started(0.7, { maxVoices: 24, softVoices: 8, lowEnd: true });
        expect(ac.count('conv')).toBe(0);
    });

    it('every preset plays without throwing, and makes some sound', () => {
        const { s, ac } = started();
        const presets = ['step', 'jump', 'land', 'click', 'pop', 'die', 'spawn', 'win', 'horn', 'door'] as const;
        for (const p of presets) {
            const before = ac.starts;
            ac.currentTime += 1;
            expect(() => s[p]()).not.toThrow();
            expect(ac.starts, p).toBeGreaterThan(before);
        }
    });

    it('square and sawtooth tones play as the soft festival waves', () => {
        const { s, ac } = started();
        s.tone(1500, 0.05, 'square', 0.03); s.tone(90, 0.3, 'sawtooth', 0.1, 40); s.tone(440, 0.1, 'triangle', 0.05);
        const oscs = ac.nodes.filter((n): n is Osc => n.kind === 'osc');
        expect(oscs.filter((o) => o.wave).length).toBe(2);
        expect(oscs.some((o) => o.type === 'triangle')).toBe(true);
    });

    it('drops an identical sound fired twice at once, keeps a chord', () => {
        const { s, ac } = started();
        const n0 = ac.starts;
        s.tone(660, 0.1, 'square', 0.05); s.tone(660, 0.1, 'square', 0.05);
        expect(ac.starts - n0).toBe(1);
        s.tone(880, 0.1, 'square', 0.05);
        expect(ac.starts - n0).toBe(2);
        s.noise(0.05, 0.05, 2400, 1.5); s.noise(0.05, 0.05, 2400, 1.5);
        expect(ac.starts - n0).toBe(3);
        // the same recipe at another time (an arpeggio, a scheduled beat) still plays
        s.tone(660, 0.1, 'square', 0.05, null, 0.12);
        expect(ac.starts - n0).toBe(4);
    });

    it('rate-limits footsteps and button clicks', () => {
        const { s, ac } = started();
        const n0 = ac.starts;
        s.step(); s.step(); s.click(); s.click();
        const once = ac.starts - n0;
        ac.currentTime += 0.2; s.step(); s.click();
        expect(ac.starts - n0).toBe(once * 2);
    });

    it('caps the voices: a burst of hundreds of sounds stays bounded', () => {
        const { s, ac } = started();
        for (let i = 0; i < 300; i++) s.tone(200 + i * 7, 0.5, 'triangle', 0.06);
        expect(ac.starts).toBeLessThanOrEqual(72 + 1);
        expect(ac.starts).toBeGreaterThan(40);
    });

    it('ignores a silent or broken request instead of throwing', () => {
        const { s } = started();
        expect(() => { s.tone(440, 0.1, 'sine', 0); s.tone(0, 0.1); s.tone(440, 0); s.noise(0.1, 0); s.tone(NaN, 0.1); s.tone(440, 0.1, 'custom'); }).not.toThrow();
    });

    it('muting suspends the audio and skips new sounds; unmuting brings it back', async () => {
        const { s, ac } = started();
        s.setVolume(0);
        await settle();
        expect(ac.state).toBe('suspended');
        const n0 = ac.starts; s.tone(440, 0.1); s.pop(); s.win();
        expect(ac.starts).toBe(n0);
        s.unlock();
        await settle();
        expect(ac.state).toBe('suspended');
        s.setVolume(0.5);
        await settle();
        expect(ac.state).toBe('running');
        s.pop();
        expect(ac.starts).toBeGreaterThan(n0);
    });

    it("a hidden tab doesn't save sounds up to blurt out on return, and a click doesn't wake it", async () => {
        const { s, ac } = started();
        s.suspend(true);
        await settle();
        expect(ac.state).toBe('suspended');
        const n0 = ac.starts;
        for (let i = 0; i < 20; i++) s.tone(300 + i * 10, 0.1, 'square', 0.03, null, i * 0.05);
        expect(ac.starts).toBe(n0);
        s.unlock();
        await settle();
        expect(ac.state).toBe('suspended');
        s.suspend(false);
        await settle();
        expect(ac.state).toBe('running');
    });

    it('a muted engine context still takes the engine and loops (they just stay quiet)', () => {
        const { s } = started(0);
        expect(() => { s.engine(true, 30, { throttle: 1 }); s.engine(false, 0); }).not.toThrow();
        const l = s.loop({ type: 'sine', freq: 220, gain: 0.05 });
        expect(l).not.toBeNull(); l!.set({ freq: 330 }); l!.stop();
    });

    it('noise bursts start from different places in the noise', () => {
        const { s, ac } = started();
        for (let i = 0; i < 6; i++) s.noise(0.05, 0.05, 1000 + i * 200, 1);
        const offs = ac.nodes.filter((n): n is Src => n.kind === 'src' && (n as Src).offset >= 0).map((n) => n.offset);
        expect(new Set(offs).size).toBeGreaterThan(3);
    });

    it('a placed sound is panned, and the same sound from two places plays twice', () => {
        const { s, ac } = started();
        const n0 = ac.starts;
        s.tone(660, 0.1, 'square', 0.05, null, 0, -0.8); s.tone(660, 0.1, 'square', 0.05, null, 0, 0.8);
        expect(ac.starts - n0).toBe(2);
        expect(panners(ac).sort()).toEqual([-0.8, 0.8]);
        // the same sound from the same place at once is still a duplicate
        s.tone(660, 0.1, 'square', 0.05, null, 0, 0.8);
        expect(ac.starts - n0).toBe(2);
        // from the same side but much farther away: a different sound
        s.tone(660, 0.1, 'square', 0.012, null, 0, 0.8);
        expect(ac.starts - n0).toBe(3);
        s.noise(0.1, 0.05, 900, 2, 0, -0.5); s.noise(0.1, 0.05, 900, 2, 0, 0.5);
        expect(ac.starts - n0).toBe(5);
        // and an unplaced sound's duplicates work as before
        s.tone(440, 0.1); s.tone(440, 0.1);
        expect(ac.starts - n0).toBe(6);
    });

    it('a placed sound keeps its level on a quick repeat (its loudness is its distance)', () => {
        const { s, ac } = started();
        const levels: number[] = [];
        for (let i = 0; i < 4; i++) {
            ac.currentTime += 0.1;
            s.tone(300, 0.05, 'sine', 0.04, null, 0, 0.5);
            levels.push(peak(oscs(ac).at(-1)!));
        }
        expect(new Set(levels).size).toBe(1);
    });

    it('Prop Hunt plays through the shared palette: muted is silent, a crowd is capped', () => {
        const { s, ac } = started();
        const cam = new THREE.PerspectiveCamera(); cam.updateMatrixWorld();
        const P = new PropSound(s, cam);
        const left = new THREE.Vector3(-20, 0, 0), right = new THREE.Vector3(20, 0, 0);
        s.setVolume(0);
        const n0 = ac.starts;
        P.taunt(0, left); P.poof(right); P.shot(null, left, 2); P.ding(); P.lock(); P.found(right); P.shutter(left);
        expect(ac.starts).toBe(n0);
        s.setVolume(0.7);
        for (let i = 0; i < 400; i++) P.shot(new THREE.Vector3(i - 200, 0, -10), new THREE.Vector3(200 - i, 0, -10), 1 + (i & 1));
        expect(ac.starts - n0).toBeLessThanOrEqual(72 + 1);
    });

    it("Prop Hunt keeps direction, distance and rhythm: two taunts at once, one each side", () => {
        const { s, ac } = started();
        const cam = new THREE.PerspectiveCamera(); cam.updateMatrixWorld();
        const P = new PropSound(s, cam);
        const n0 = ac.starts;
        P.taunt(4, new THREE.Vector3(-20, 0, 0)); P.taunt(4, new THREE.Vector3(20, 0, 0));
        // six beeps each, none merged
        expect(ac.starts - n0).toBe(12);
        const pans = panners(ac);
        expect(pans.filter((p) => p < -0.5).length).toBe(6); expect(pans.filter((p) => p > 0.5).length).toBe(6);
        // a far taunt plays quieter than a near one on the same side
        ac.currentTime += 2;
        P.taunt(2, new THREE.Vector3(5, 0, -5)); const near = oscs(ac).at(-1)!;
        ac.currentTime += 2;
        P.taunt(2, new THREE.Vector3(100, 0, -100)); const far = oscs(ac).at(-1)!;
        expect(peak(far)).toBeLessThan(peak(near) * 0.5);
        // your own sounds stay centred
        const before = panners(ac).length; ac.currentTime += 2; P.ding(); P.lock();
        expect(panners(ac).length).toBe(before);
    });

    it('notes scheduled for later die on mute instead of playing when the sound comes back', () => {
        const { s, ac } = started();
        s.tone(523, 0.3, 'triangle', 0.05, null, 0.5);
        const late = oscs(ac).at(-1)!;
        expect(reaches(late, ac.destination)).toBe(true);
        s.setVolume(0);
        ac.currentTime += 0.1;
        s.setVolume(0.7);
        expect(reaches(late, ac.destination)).toBe(false);
        // new sounds after unmuting play normally
        s.tone(660, 0.1, 'triangle', 0.05);
        expect(reaches(oscs(ac).at(-1)!, ac.destination)).toBe(true);
    });

    it('and the same for a hidden tab (the rest of a jingle stays unplayed)', () => {
        const { s, ac } = started();
        s.win();
        const jingle = oscs(ac).slice();
        s.suspend(true);
        ac.currentTime += 0.1;
        s.suspend(false);
        expect(jingle.some((o) => reaches(o, ac.destination))).toBe(false);
        // and a new win right away isn't taken for a duplicate of the dropped one
        const n0 = ac.starts; s.win();
        expect(ac.starts).toBeGreaterThan(n0);
    });

    it('a quick mute and unmute (state changes settle later) ends up running, not stuck silent', async () => {
        const { s, ac } = started();
        await settle();
        FakeAC.lag = true;
        s.setVolume(0); s.setVolume(0.6);
        await settle();
        expect(ac.state).toBe('running');
        s.setVolume(0); s.setVolume(0.6); s.setVolume(0);
        await settle();
        expect(ac.state).toBe('suspended');
        // unmuting then hiding at once: suspended, not playing in a hidden tab
        s.setVolume(0.6); s.suspend(true);
        await settle();
        expect(ac.state).toBe('suspended');
        s.suspend(false);
        await settle();
        expect(ac.state).toBe('running');
    });

    it("a refused resume (no click yet) isn't retried over and over", async () => {
        FakeAC.refuse = true;
        const { s, ac } = started();
        await settle();
        expect(ac.resumes).toBe(1);
        s.setVolume(0.5); s.suspend(false);
        await settle();
        expect(ac.resumes).toBeLessThanOrEqual(3);
        FakeAC.refuse = false;
        s.unlock();
        await settle();
        expect(ac.state).toBe('running');
    });

    it('dispose closes the context and goes quiet', () => {
        const { s, ac } = started();
        s.dispose();
        expect(ac.state).toBe('closed'); expect(s.ready).toBe(false);
        expect(() => { s.pop(); s.tone(440, 0.1); }).not.toThrow();
    });
});
