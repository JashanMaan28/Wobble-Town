// Sound against a fake AudioContext: what it builds, what it skips, and how it behaves when muted or hidden.
// (How it actually sounds is checked by rendering every scene offline in audio-scenes.test.ts; this is the bookkeeping.)

import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KartAudio } from '../games/kart/audio';
import { PropSound } from '../games/prop/sound';
import { Sound, VOLUME_HEADROOM, volumeGain } from './sound';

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
    disconnect(destination?: Node) { this.outs = destination ? this.outs.filter(target => target !== destination) : []; }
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
    it('fades town music out on the starting grid and respects the independent music slider', () => {
        const { s: sound, ac: clock } = started();
        const music = sound.music;
        sound.setScene('title');
        music.update(0);
        const baseline = oscs(clock).length;
        music.update(0.3);
        const chord = oscs(clock).slice(baseline);
        expect(chord).toHaveLength(4);
        expect(chord.every(voice => reaches(voice, sound.output) && voice.stopped === 1)).toBe(true);
        sound.setScene('kart');
        music.update(0.3);
        clock.currentTime = 1;
        music.update(0.3);
        expect(chord.some(voice => reaches(voice, sound.output))).toBe(false);
        expect(oscs(clock)).toHaveLength(baseline + chord.length);
        sound.setScene('town');
        music.update(0.3);
        const resumed = oscs(clock).at(-1)!;
        expect(reaches(resumed, sound.output)).toBe(true);
        music.update(0);
        clock.currentTime = 2;
        music.update(0);
        expect(reaches(resumed, sound.output)).toBe(false);
        expect(reaches(sound.output, clock.destination)).toBe(true);
    });

    it('crossfades match scores, ducks for wins and leaves effect voices available', () => {
        const { s: sound, ac: clock } = started(0.7, { maxVoices: 1, softVoices: 1, lowEnd: true });
        sound.setScene('soccer');
        sound.music.update(0.5);
        const first = oscs(clock)[0];
        const bus = (first.outs[0] as Node).outs[0] as Node & { gain: Param };
        expect(bus.gain.value).toBe(0.5);
        const before = clock.starts;
        sound.win();
        expect(clock.starts).toBeGreaterThan(before);
        sound.music.update(0.5);
        expect(bus.gain.value).toBeLessThan(0.2);
        clock.currentTime = 1.6;
        sound.music.update(0.5);
        expect(bus.gain.value).toBe(0.5);
        sound.setScene('chess');
        sound.music.update(0.5);
        expect(bus.gain.value).toBe(0);
        const current = oscs(clock).at(-1)!;
        expect(reaches(current, sound.output)).toBe(true);
        expect(reaches(current, bus)).toBe(false);
        clock.currentTime += 0.6;
        sound.music.update(0.5);
        expect(reaches(first, sound.output)).toBe(false);
        sound.music.dispose();
        expect(reaches(current, sound.output)).toBe(false);
    });

    it('starts Kart after a late unlock, follows the music slider and stops at results', () => {
        const sound = new Sound(), kart = new KartAudio(sound);
        sound.setScene('kart');
        kart.startMusic();
        sound.music.update(1);
        expect(sound.ready).toBe(false);
        sound.unlock();
        const clock = FakeAC.last!;
        sound.music.update(0);
        expect(clock.starts).toBe(0);
        sound.music.update(0.4);
        expect(clock.starts).toBeGreaterThan(0);
        const score = oscs(clock);
        expect(sound.music.raceTempo).toBe(142);
        kart.finalLap();
        expect(sound.music.raceTempo).toBe(156);
        sound.suspend(true);
        const count = clock.starts;
        clock.currentTime += 20;
        sound.music.update(0.4);
        expect(clock.starts).toBe(count);
        sound.suspend(false);
        sound.music.update(0.4);
        expect(clock.starts - count).toBeGreaterThan(0);
        expect(clock.starts - count).toBeLessThan(12);
        kart.stopMusic();
        const end = clock.starts;
        sound.music.update(0.4);
        clock.currentTime += 1;
        sound.music.update(0.4);
        expect(clock.starts).toBe(end);
        expect(score.some(voice => reaches(voice, sound.output))).toBe(false);
    });

    it('lets a long noise envelope finish even when it starts near the buffer end', () => {
        const sound = new Sound(0.7, { rand: () => 0.95 });
        sound.unlock();
        sound.layers([{ noise: 'pink', dur: 1.4, vol: 0.04 }]);
        const burst = FakeAC.last!.nodes.find(node => node.kind === 'src') as Src;
        expect(burst.offset).toBeGreaterThan(0.8);
        expect(burst.loop).toBe(true);
        expect(burst.stopped).toBe(1);
    });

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
        // the saved 0.7 plays through the volume curve: 6 dB under the old straight 0.7
        expect((s.output as unknown as { gain: Param }).gain.value).toBeCloseTo(volumeGain(0.7));
        expect(20 * Math.log10(volumeGain(0.7) / 0.7)).toBeLessThan(-5.5);
    });

    it('the volume slider is a gentle power curve: subtler everywhere, silent at 0, still in order', () => {
        expect(volumeGain(0)).toBe(0);
        expect(volumeGain(-1)).toBe(0); expect(volumeGain(Number.NaN)).toBe(0);
        expect(volumeGain(1)).toBeCloseTo(VOLUME_HEADROOM);
        expect(volumeGain(2)).toBeCloseTo(VOLUME_HEADROOM);
        let prev = 0;
        for (let v = 0.05; v <= 1.0001; v += 0.05) { const g = volumeGain(v); expect(g).toBeGreaterThan(prev); expect(g).toBeLessThan(v); prev = g; }
        // the top of the slider is at least 4 dB under full scale; halving the slider is about 9 dB, not 6
        expect(20 * Math.log10(volumeGain(1))).toBeLessThan(-4);
        expect(20 * Math.log10(volumeGain(0.5) / volumeGain(1))).toBeLessThan(-8.5);
        // a change of setting moves the master gain along the same curve
        const { s } = started();
        s.setVolume(0.4);
        expect((s.output as unknown as { gain: Param }).gain.value).toBeCloseTo(volumeGain(0.4));
    });

    it('raw layers play as described, dry when asked, and obey mute and the duplicate check', () => {
        const { s, ac } = started();
        const ls = [{ noise: 'pink' as const, dur: 0.05, vol: 0.01, filter: { type: 'lowpass' as const, f: 800 } }];
        const n0 = ac.starts;
        s.layers(ls, { key: 'feet', dry: true, pan: 0.1 });
        expect(ac.starts - n0).toBe(1);
        // no oscillator: a noise recipe isn't turned into the scene's mallet
        expect(oscs(ac).length).toBe(0);
        // the same key at once is a duplicate
        s.layers(ls, { key: 'feet', dry: true });
        expect(ac.starts - n0).toBe(1);
        ac.currentTime += 1;
        s.layers(ls, { key: 'feet' });
        expect(ac.starts - n0).toBe(2);
        s.setVolume(0);
        ac.currentTime += 1;
        s.layers(ls, { key: 'feet' });
        expect(ac.starts - n0).toBe(2);
        expect(() => s.layers([])).not.toThrow();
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

    it('each scene picks its own instrument for a wave: a reed on the boardwalk, a chiptune pulse at the track', () => {
        const { s, ac } = started();
        const waveOf = (play: () => void) => { const n0 = ac.nodes.length; play(); return ac.nodes.slice(n0).filter((n): n is Osc => n.kind === 'osc'); };
        // the town: a square is a soft reed (odd sine partials only)
        const reed = waveOf(() => s.tone(440, 0.1, 'square', 0.05)).find((o) => o.wave) as Osc & { wave: { re: Float32Array; im: Float32Array } };
        expect(reed.wave.im[1]).toBeGreaterThan(0); expect(reed.wave.im[2]).toBe(0);
        // kart: a narrow pulse (cosine partials, the second one present)
        s.setScene('kart'); ac.currentTime += 1;
        const pulse = waveOf(() => s.tone(440, 0.1, 'square', 0.05)).find((o) => o.wave) as Osc & { wave: { re: Float32Array; im: Float32Array } };
        expect(pulse.wave.re[2]).not.toBe(0);
        // chess: a sawtooth plays as felt-softened horn, not a raw saw
        s.setScene('chess'); ac.currentTime += 1;
        expect(waveOf(() => s.tone(220, 0.2, 'sawtooth', 0.05)).some((o) => o.type === 'sawtooth')).toBe(false);
        // smash: a sawtooth is a plucked synth with a filter that closes as it rings
        s.setScene('smash'); ac.currentTime += 1;
        const n0 = ac.nodes.length; s.tone(220, 0.2, 'sawtooth', 0.05);
        const f = ac.nodes.slice(n0).find((n) => n.kind === 'filter') as Node & { frequency: Param };
        expect(f.frequency.calls).toContain('exp');
    });

    it('drops an identical sound fired twice at once, keeps a chord', () => {
        const { s, ac } = started();
        const plays = (f: () => void) => { const n0 = ac.starts; f(); return ac.starts - n0; };
        expect(plays(() => s.tone(660, 0.1, 'square', 0.05))).toBeGreaterThan(0);
        expect(plays(() => s.tone(660, 0.1, 'square', 0.05))).toBe(0);
        expect(plays(() => s.tone(880, 0.1, 'square', 0.05))).toBeGreaterThan(0);
        expect(plays(() => s.noise(0.05, 0.05, 2400, 1.5))).toBeGreaterThan(0);
        expect(plays(() => s.noise(0.05, 0.05, 2400, 1.5))).toBe(0);
        // the same recipe at another time (an arpeggio, a scheduled beat) still plays
        expect(plays(() => s.tone(660, 0.1, 'square', 0.05, null, 0.12))).toBeGreaterThan(0);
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
        // every layer counts as a voice: the cap stops new sounds within one sound's layers of 72
        expect(ac.starts).toBeLessThanOrEqual(72 + 8);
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

    it('a placed sound is panned (one panner for all its layers), and the same sound from two places plays twice', () => {
        const { s, ac } = started();
        s.tone(660, 0.1, 'square', 0.05, null, 0, -0.8); s.tone(660, 0.1, 'square', 0.05, null, 0, 0.8);
        expect(panners(ac).sort()).toEqual([-0.8, 0.8]);
        // the same sound from the same place at once is still a duplicate
        const n0 = ac.starts;
        s.tone(660, 0.1, 'square', 0.05, null, 0, 0.8);
        expect(ac.starts).toBe(n0); expect(panners(ac).length).toBe(2);
        // from the same side but much farther away: a different sound
        s.tone(660, 0.1, 'square', 0.012, null, 0, 0.8);
        expect(panners(ac).length).toBe(3);
        s.noise(0.1, 0.05, 900, 2, 0, -0.5); s.noise(0.1, 0.05, 900, 2, 0, 0.5);
        expect(panners(ac).length).toBe(5);
        // and an unplaced sound's duplicates work as before, with no panner
        const n1 = ac.starts;
        s.tone(440, 0.1); const one = ac.starts - n1; s.tone(440, 0.1);
        expect(one).toBeGreaterThan(0); expect(ac.starts - n1).toBe(one); expect(panners(ac).length).toBe(5);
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
        expect(ac.starts - n0).toBeLessThanOrEqual(72 + 8);
    });

    it("Prop Hunt keeps direction, distance and rhythm: two taunts at once, one each side", () => {
        const { s, ac } = started();
        const cam = new THREE.PerspectiveCamera(); cam.updateMatrixWorld();
        const P = new PropSound(s, cam);
        P.taunt(4, new THREE.Vector3(-20, 0, 0)); P.taunt(4, new THREE.Vector3(20, 0, 0));
        // six beeps each, none merged (one panner per beep)
        const pans = panners(ac);
        expect(pans.length).toBe(12);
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

    it('setScene moves the one-shots into the scene\'s room, fading the last one out (the menus have none)', () => {
        const { s, ac } = started();
        const convs = () => ac.nodes.filter((n) => n.kind === 'conv');
        // a room's send is the gain feeding its lowpass, which feeds its convolver
        const sendOf = (conv: Node) => ac.nodes.find((n) => n.kind === 'gain' && n.outs.some((f) => (f as Node).outs.includes(conv))) as Node & { gain: Param };
        expect(s.scene).toBe('town'); expect(convs().length).toBe(1);
        const boardwalk = convs()[0]!;
        expect(sendOf(boardwalk).gain.value).toBeGreaterThan(0);
        s.setScene('menu');
        expect(s.scene).toBe('menu'); expect(convs().length).toBe(1); expect(sendOf(boardwalk).gain.value).toBe(0);
        s.setScene('kart');
        expect(convs().length).toBe(2);
        const track = convs()[1]!;
        expect(sendOf(track).gain.value).toBeGreaterThan(0); expect(sendOf(boardwalk).gain.value).toBe(0);
        // back to town: the boardwalk is still built, so it's reused
        s.setScene('town');
        expect(convs().length).toBe(2); expect(sendOf(boardwalk).gain.value).toBeGreaterThan(0); expect(sendOf(track).gain.value).toBe(0);
        // the same scene again changes nothing
        const n = ac.nodes.length; s.setScene('town'); expect(ac.nodes.length).toBe(n);
    });

    it('only a few rooms stay built however many scenes are visited', () => {
        const { s, ac } = started();
        for (const id of ['kart', 'chess', 'smash', 'poker', 'gum', 'strike', 'wilds', 'defense', 'kart', 'roulette']) s.setScene(id);
        const live = ac.nodes.filter((n) => n.kind === 'conv' && n.outs.length > 0);
        expect(live.length).toBeLessThanOrEqual(3);
        const source = ac.nodes.find(node => node.kind === 'filter' && (node as unknown as { type: string }).type === 'highshelf' && node.outs.length > 1);
        expect(source?.outs).toHaveLength(live.length + 1);
        expect(ac.nodes.filter((n) => n.kind === 'conv').length).toBeGreaterThan(3);
    });

    it('music only (the title screen): the music plays, everything else is shut off until it ends', () => {
        const { s, ac } = started();
        s.setScene('title');
        const l = s.loop({ type: 'noise', gain: 0.05 })!;
        const src = ac.nodes.filter((n): n is Src => n.kind === 'src' && (n as Src).loop).at(-1)!;
        const world = (src.outs[0] as Node).outs[0] as Node & { gain: Param };
        expect(world.gain.value).toBe(1);
        s.musicOnly = true;
        expect(s.musicOnly).toBe(true);
        // the loops (ambience, engines) are cut at the gate; one-shots (feet, other players, buttons) aren't even made
        expect(world.gain.value).toBe(0);
        const n = ac.nodes.length;
        s.tone(440, 0.1); s.noise(0.1); s.click(); s.pop(); s.spawn();
        s.layers([{ wave: 'sine', f: 500, dur: 0.1, vol: 0.05 }], { dry: true });
        expect(ac.nodes.length).toBe(n);
        // the music still plays, and doesn't go through the gate
        const music = s.music;
        music.update(0.3);
        const voices = oscs(ac).filter((o) => ac.nodes.indexOf(o) >= n);
        expect(voices.length).toBeGreaterThan(0);
        expect(voices.every((v) => reaches(v, s.output) && !reaches(v, world))).toBe(true);
        // off the title: everything's back
        s.musicOnly = false;
        expect(world.gain.value).toBe(1);
        const m = ac.nodes.length;
        s.tone(440, 0.1);
        expect(ac.nodes.length).toBeGreaterThan(m);
        expect(oscs(ac).at(-1) && reaches(oscs(ac).at(-1), world)).toBe(true);
        l.stop(); music.dispose();
    });

    it('music only, set before the first click, holds once audio starts', () => {
        const s = new Sound(0.7, { mix: desktop });
        s.musicOnly = true;
        s.unlock();
        const n = FakeAC.last!.nodes.length;
        s.click();
        expect(FakeAC.last!.nodes.length).toBe(n);
    });

    it('the scene colours the one-shots, not the loops or the engine', () => {
        const { s, ac } = started();
        const shelf = (type: string) => ac.nodes.find((n) => n.kind === 'filter' && (n as unknown as { type: string }).type === type && (n as unknown as { frequency: Param }).frequency.value === (type === 'lowshelf' ? 180 : 4000)) as unknown as { gain: Param };
        s.setScene('poker');
        expect(shelf('lowshelf').gain.value).toBeGreaterThan(0); expect(shelf('highshelf').gain.value).toBeLessThan(0);
        s.setScene('smash');
        expect(shelf('highshelf').gain.value).toBeGreaterThan(0);
        // a loop still goes straight to the volume (through the world gate), whatever the scene
        const l = s.loop({ type: 'noise', gain: 0.05 })!;
        const src = ac.nodes.filter((n): n is Src => n.kind === 'src' && (n as Src).loop).at(-1)!;
        expect(((src.outs[0] as Node).outs[0] as Node).outs[0]).toBe(s.output);
        l.stop();
    });

    it('a scene chosen before the first click is the one that plays; an unknown one plays as the town', () => {
        const s = new Sound(0.7, { mix: desktop });
        s.setScene('chess');
        expect(s.scene).toBe('chess');
        s.unlock();
        const ac = FakeAC.last!;
        expect(ac.count('conv')).toBe(1);
        s.setScene('somewhere-new');
        expect(s.scene).toBe('town');
        expect(() => { s.click(); s.pop(); s.win(); }).not.toThrow();
    });

    it("the shared cues follow the scene: the menu's click is a soft button, the kart's a plastic switch", () => {
        const { s, ac } = started();
        const pitches = (play: () => void) => { const n0 = ac.nodes.length; play(); return oscs({ nodes: ac.nodes.slice(n0) } as FakeAC).map((o) => o.frequency.value); };
        s.setScene('menu');
        const soft = pitches(() => s.click());
        // a dull body under a muffled press: nothing pitched up high
        expect(soft.length).toBeGreaterThan(0); expect(Math.max(...soft)).toBeLessThan(400);
        s.setScene('kart'); ac.currentTime += 1;
        const dash = pitches(() => s.click());
        expect(Math.max(...dash)).toBeGreaterThan(1000);
        // and every scene's cues all play
        for (const id of ['title', 'menu', 'town', 'kart', 'strike', 'soccer', 'prop', 'camo', 'cards', 'smash', 'wings', 'beds', 'chess', 'gum', 'defense', 'blackjack', 'poker', 'roulette', 'tower', 'wilds', 'brawl']) {
            s.setScene(id);
            for (const p of ['step', 'jump', 'land', 'click', 'pop', 'die', 'spawn', 'win', 'horn', 'door'] as const) {
                ac.currentTime += 1;
                const before = ac.starts;
                expect(() => s[p](), `${id} ${p}`).not.toThrow();
                expect(ac.starts, `${id} ${p}`).toBeGreaterThan(before);
            }
        }
    });

    it('a low-end device never builds a room in any scene', () => {
        const { s, ac } = started(0.7, { maxVoices: 24, softVoices: 8, lowEnd: true });
        for (const id of ['kart', 'chess', 'smash', 'menu', 'town']) s.setScene(id);
        expect(ac.count('conv')).toBe(0);
    });

    it('dispose closes the context and goes quiet', () => {
        const { s, ac } = started();
        s.dispose();
        expect(ac.state).toBe('closed'); expect(s.ready).toBe(false);
        expect(() => { s.pop(); s.tone(440, 0.1); s.setScene('kart'); s.click(); }).not.toThrow();
    });
});
