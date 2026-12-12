// A small WebAudio synth: every sound is made from tones and filtered noise, no recordings.
// Browsers only allow audio after a click or key press; the engine calls unlock() on the first one.
//
// The sound of the town is a seaside festival at golden hour: wooden mallets, steel-pan chimes, kalimba ticks, a reed
// for the buzzy notes, breezy whooshes and a wash of surf for the big wins, all with a short echo off the boardwalk.
// tone() and noise() keep their recipes from every game but play through that palette: a 'square' becomes a soft
// reed, a 'sawtooth' a mellow horn, piled-up duplicates are dropped, and a limiter keeps a crowd of sounds from
// clipping. Nothing hums in the background: every sound here is something happening.

import { VoiceGate, boardwalkImpulse, deviceMix, jitter, loudnessComp, placeKey, softWave, FESTIVAL, type MixConfig } from './audio-mix';

export interface LoopOptions {
    /** 'noise' = hiss you shape with the filter; anything else is a tone of that wave shape */
    type: 'noise' | OscillatorType;
    /** the tone's pitch in Hz (ignored for noise) */
    freq?: number;
    filter?: { type: BiquadFilterType; freq: number; q?: number };
    /** loudness, 0..1 (most sounds here are 0.03 to 0.1) */
    gain: number;
}
export interface SoundLoop {
    set(p: { gain?: number; freq?: number; filterFreq?: number }): void;
    stop(): void;
}

/** what's making the engine noise: a car (four gears), a kart (one buzzy gear) or a plane (a propeller) */
export type EngineKind = 'car' | 'kart' | 'plane';
export interface EngineOpts {
    /** how hard you're on the gas, 0..1 (guessed from the speed when left out) */
    throttle?: number;
    /** how hard you're steering, -1..1 (a car's tyres squeal in hard turns at speed) */
    steer?: number;
    kind?: EngineKind;
}

interface EngineVoice {
    kind: EngineKind;
    saw1: OscillatorNode; saw2: OscillatorNode; sub: OscillatorNode; lfo: OscillatorNode;
    lfoDepth: GainNode; drive: GainNode; lp: BiquadFilterNode; nf: BiquadFilterNode; ng: GainNode;
    sq: BiquadFilterNode; sg: GainNode; shift: GainNode; g: GainNode;
    srcs: AudioScheduledSourceNode[];
    gear: number; load: number; slip: number; lastSpeed: number; lastT: number;
}

/** one oscillator voice: a pitch (gliding to f2), a quick attack, an optional hold, then a fade */
interface VoiceSpec {
    f: number; dur: number; vol: number;
    /** glide to this pitch over `glide` seconds (default: the whole note) */
    f2?: number | null; glide?: number;
    /** 'reed' / 'horn' are the soft square and saw */
    type?: OscillatorType | 'reed' | 'horn';
    delay?: number; attack?: number;
    /** stay at full level until this long after the start, then fade (default: start fading at once) */
    hold?: number;
    /** a lowpass on the voice */
    lp?: number;
    /** vibrato depth in cents (at 6 Hz) */
    vib?: number;
    pan?: number;
}

/** one burst of filtered noise */
interface BurstSpec {
    dur: number; vol: number; freq: number;
    q?: number; delay?: number; filter?: BiquadFilterType;
    /** sweep the filter to this frequency over the burst (a whoosh) */
    sweep?: number;
    /** fade in over this long (a swell); default is a 1.5 ms click-free start */
    attack?: number;
    pan?: number;
}

/** the top speed of each of a car's gears (the town car tops out at 72) */
const CAR_GEARS = [17, 34, 53, 76] as const;

/** a soft clip: rounds the saws off and adds grit the harder it's driven */
const ENGINE_CURVE = (() => {
    const n = 1024, c = new Float32Array(n), k = 2.4;
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
    return c;
})();

/** undoes the master compressor's automatic make-up gain (-4.68 dB) */
const LIMITER_TRIM = Math.pow(10, -4.68 / 20);

/** straight up to 0.6, then a smooth knee that never quite reaches 1 */
const SOFT_CLIP = (() => {
    const n = 2048, c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const x = i / (n - 1) * 2 - 1, a = Math.abs(x);
        c[i] = Math.sign(x) * (a <= 0.6 ? a : 0.6 + 0.4 * Math.tanh((a - 0.6) / 0.4));
    }
    return c;
})();

/** the festival scale by name: G3 = FESTIVAL[0], each step up is the next pentatonic note */
const N = (i: number): number => FESTIVAL[Math.max(0, Math.min(FESTIVAL.length - 1, i))]!;

/** some promises (old browsers, test fakes) aren't promises: swallow a rejection without caring */
const quiet = (p: unknown): void => { if (p && typeof (p as Promise<void>).catch === 'function') (p as Promise<void>).catch(() => { /* not allowed yet */ }); };

export class Sound {
    private ac: AudioContext | null = null;
    /** the player's volume: everything ends up here (games connect their own nodes to it via `output`) */
    private out: GainNode | null = null;
    /** the one-shot sounds' bus: into `out` dry and through the boardwalk echo */
    private sfx: GainNode | null = null;
    /**
     * Where one-shots actually connect: a gate in front of `sfx`. Going quiet (muted, tab hidden) swaps in a fresh one
     * and fades the old one out for good, so notes already scheduled for later (the rest of a jingle, music queued a
     * beat ahead) die with it instead of playing when the sound comes back.
     */
    private bus: GainNode | null = null;
    /** retired buses, fading out until audio is wanted again, when they're cut off for good */
    private retired: GainNode[] = [];
    /** a resume() or suspend() still settling, and whether it was asked to run */
    private pending: { want: boolean } | null = null;
    private nbuf: AudioBuffer | null = null;
    private waves: Partial<Record<'square' | 'sawtooth', PeriodicWave>> = {};
    private eng: EngineVoice | null = null;
    private vol: number;
    private hidden = false;
    private foot = 0;
    private readonly mix: MixConfig;
    private readonly gate: VoiceGate;
    private readonly rand: () => number;

    constructor(volume = 0.7, opts: { mix?: MixConfig; rand?: () => number } = {}) {
        this.vol = volume;
        this.mix = opts.mix ?? deviceMix();
        this.gate = new VoiceGate(this.mix);
        this.rand = opts.rand ?? Math.random;
    }

    /** start (or resume) audio; call from a user gesture */
    unlock(): void {
        try {
            if (!this.ac) {
                const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
                if (!AC) return;
                this.ac = new AC();
                this.build(this.ac);
            }
            this.out!.gain.cancelScheduledValues(this.ac.currentTime);
            this.out!.gain.value = this.vol;
            this.syncRunning();
        } catch { this.ac = null; this.out = null; this.sfx = null; this.bus = null; }
    }

    /**
     * The mix: one-shots → sfx → (dry + boardwalk echo) → out (the volume) → rumble cut → soft top → limiter → speakers.
     * Loops, the engine and games' own nodes connect to out directly, so they stay dry.
     */
    private build(ac: AudioContext): void {
        const out = ac.createGain(), sfx = ac.createGain();
        out.gain.value = this.vol;
        let tail: AudioNode = out;
        try {
            const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 28; hp.Q.value = 0.6;
            const top = ac.createBiquadFilter(); top.type = 'highshelf'; top.frequency.value = 6500; top.gain.value = -3;
            const lim = ac.createDynamicsCompressor();
            lim.threshold.value = -15; lim.knee.value = 10; lim.ratio.value = 4; lim.attack.value = 0.004; lim.release.value = 0.2;
            // WebAudio compressors add their own make-up gain (+4.7 dB at these settings, measured in Chromium; Firefox
            // and Safari share the algorithm): take it back off so a quiet sound plays at the level it asked for
            const trim = ac.createGain();
            // it also starts out clamped and takes about 100 ms to open up, which would swallow the very first click:
            // start the trim high and let it settle as the compressor does
            trim.gain.setValueAtTime(LIMITER_TRIM * 4, ac.currentTime); trim.gain.setTargetAtTime(LIMITER_TRIM, ac.currentTime, 0.035);
            // and a soft clip last, so even a pile-up never hard-clips
            const clip = ac.createWaveShaper(); clip.curve = SOFT_CLIP;
            out.connect(hp); hp.connect(top); top.connect(lim); lim.connect(trim); trim.connect(clip); tail = clip;
        } catch { tail = out; }
        tail.connect(ac.destination);
        sfx.connect(out);
        if (!this.mix.lowEnd) {
            try {
                const [l, r] = boardwalkImpulse(ac.sampleRate, 0.9, this.rand);
                const buf = ac.createBuffer(2, l.length, ac.sampleRate);
                buf.getChannelData(0).set(l); buf.getChannelData(1).set(r);
                const conv = ac.createConvolver(); conv.buffer = buf;
                const send = ac.createGain(); send.gain.value = 0.16;
                const tone = ac.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 4200;
                sfx.connect(send); send.connect(tone); tone.connect(conv); conv.connect(out);
            } catch { /* no echo: fine */ }
        }
        this.out = out; this.sfx = sfx;
        this.bus = ac.createGain(); this.bus.connect(sfx);
    }

    /** whether audio should be running: visible and not muted */
    private get wanted(): boolean { return !this.hidden && this.vol > 0.001; }

    /**
     * Running when visible and not muted; suspended otherwise (a muted or hidden tab costs no audio work).
     * The context's state only changes once resume() / suspend() settles, so a quick mute-unmute (dragging the volume
     * to zero and back) would read 'running' mid-suspend and stay stuck silent, and a quick hide during a resume would
     * keep playing in a hidden tab. So one change at a time: while one settles, later calls wait, and once it settles
     * the state is checked again if what's wanted has changed since. A refused resume (no click yet) isn't retried
     * until the next unlock.
     */
    private syncRunning(): void {
        const ac = this.ac; if (!ac) return;
        const want = this.wanted;
        if (want) this.dropRetired();
        if (this.pending) return;
        let p: unknown = null;
        try {
            if (want && ac.state !== 'running' && ac.state !== 'closed') p = ac.resume();
            else if (!want && ac.state === 'running') p = ac.suspend();
        } catch { /* not allowed yet */ }
        if (!p || typeof (p as Promise<void>).then !== 'function') return;
        const mine = { want };
        this.pending = mine;
        const settle = (): void => {
            if (this.pending !== mine) return;
            this.pending = null;
            if (this.ac === ac && this.wanted !== mine.want) this.syncRunning();
        };
        (p as Promise<void>).then(settle, settle);
    }

    /**
     * Going quiet: retire the one-shot bus. What's sounding on it fades out over the few milliseconds before the
     * context actually suspends, and it's disconnected once audio is wanted again, so whatever was scheduled on it for
     * later never plays; new one-shots get a fresh bus. (The engine and loops are steady sounds driven every frame:
     * left alone.)
     */
    private flushPending(): void {
        const ac = this.ac, old = this.bus, sfx = this.sfx; if (!ac || !old || !sfx) return;
        const t = ac.currentTime;
        try { const bus = ac.createGain(); bus.connect(sfx); this.bus = bus; } catch { return; /* closed: nothing will play anyway */ }
        try {
            old.gain.cancelScheduledValues(t); old.gain.setTargetAtTime(0, t, 0.008); old.gain.setValueAtTime(0, t + 0.05);
            this.retired.push(old);
        } catch { try { old.disconnect(); } catch { /* gone */ } }
        // the dropped sounds no longer count against the mix
        this.gate.reset();
    }

    /** cut off the retired buses, and with them every sound still scheduled on them */
    private dropRetired(): void {
        for (const g of this.retired) { try { g.disconnect(); } catch { /* gone */ } }
        this.retired = [];
    }

    get ready(): boolean { return !!this.ac; }

    /** the audio graph, for games that build their own sounds (null until the first click or key press) */
    get context(): AudioContext | null { return this.ac; }
    /** connect your nodes here: it carries the player's volume setting */
    get output(): GainNode | null { return this.out; }
    /** the audio clock in seconds (0 before audio starts): schedule music against this, not performance.now() */
    now(): number { return this.ac?.currentTime ?? 0; }

    /**
     * A sound that keeps going until you stop it (wind, an engine, a hum): a tone or filtered noise.
     * Change it while it plays with set(); stop() fades it out. Returns null before audio has started.
     */
    loop(o: LoopOptions): SoundLoop | null {
        const ac = this.ac, out = this.out; if (!ac || !out) return null;
        const g = ac.createGain(); g.gain.value = 0;
        let src: AudioScheduledSourceNode, osc: OscillatorNode | null = null;
        if (o.type === 'noise') { const s = ac.createBufferSource(); s.buffer = this.noiseBuffer(ac); s.loop = true; src = s; }
        else { osc = ac.createOscillator(); this.shape(ac, osc, o.type); osc.frequency.value = o.freq ?? 220; src = osc; }
        let filter: BiquadFilterNode | null = null;
        if (o.filter) { filter = ac.createBiquadFilter(); filter.type = o.filter.type; filter.frequency.value = o.filter.freq; filter.Q.value = o.filter.q ?? 1; src.connect(filter); filter.connect(g); }
        else src.connect(g);
        g.connect(out); src.start();
        g.gain.setTargetAtTime(o.gain, ac.currentTime, 0.1);
        let stopped = false;
        return {
            set: (p) => {
                if (stopped) return;
                try {
                    const t = ac.currentTime;
                    if (p.gain !== undefined && Number.isFinite(p.gain)) g.gain.setTargetAtTime(p.gain, t, 0.1);
                    if (p.freq !== undefined && osc && p.freq > 0) osc.frequency.setTargetAtTime(p.freq, t, 0.08);
                    if (p.filterFreq !== undefined && filter && p.filterFreq > 0) filter.frequency.setTargetAtTime(p.filterFreq, t, 0.08);
                } catch { /* closed */ }
            },
            stop: () => {
                if (stopped) return; stopped = true;
                try { g.gain.setTargetAtTime(0, ac.currentTime, 0.08); src.stop(ac.currentTime + 0.5); } catch { /* already closed */ }
            },
        };
    }

    private noiseBuffer(ac: BaseAudioContext): AudioBuffer {
        if (!this.nbuf) { const n = ac.sampleRate; this.nbuf = ac.createBuffer(1, n, n); const d = this.nbuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
        return this.nbuf;
    }

    /** set an oscillator's wave: square and sawtooth get the festival's soft versions */
    private shape(ac: BaseAudioContext, o: OscillatorNode, type: OscillatorType | 'reed' | 'horn'): void {
        const soft = type === 'square' || type === 'reed' ? 'square' : type === 'sawtooth' || type === 'horn' ? 'sawtooth' : null;
        if (soft) {
            try {
                let w = this.waves[soft];
                if (!w) { const [re, im] = softWave(soft); w = ac.createPeriodicWave(re, im); this.waves[soft] = w; }
                o.setPeriodicWave(w); return;
            } catch { o.type = soft; return; }
        }
        o.type = type === 'custom' ? 'sine' : type as OscillatorType;
    }

    setVolume(v: number): void {
        const was = this.wanted;
        this.vol = v;
        if (this.out && this.ac) { try { this.out.gain.setTargetAtTime(v, this.ac.currentTime, 0.02); } catch { this.out.gain.value = v; } }
        if (was && !this.wanted) this.flushPending();
        this.syncRunning();
    }

    /**
     * Pause audio while the tab is hidden. Sounds asked for meanwhile are dropped, and so are the ones already
     * scheduled for later: nothing is saved up to blurt out on return.
     */
    suspend(on: boolean): void {
        const was = this.wanted;
        this.hidden = on;
        if (was && !this.wanted) this.flushPending();
        this.syncRunning();
    }

    /** the context, if a one-shot may play right now (started, visible, not muted) */
    private live(): AudioContext | null {
        return this.ac && this.bus && this.wanted ? this.ac : null;
    }

    /** a preset's turn: null when it's a duplicate of one that just played or the mix is full */
    private admit(key: string, window: number, vol = 0.1, delay = 0): { ac: AudioContext; gain: number; repeat: boolean } | null {
        const ac = this.live(); if (!ac) return null;
        const a = this.gate.admit(ac.currentTime, key, ac.currentTime + delay, vol, window);
        return a ? { ac, ...a } : null;
    }

    private panner(ac: AudioContext, pan: number | undefined): AudioNode {
        const bus = this.bus!;
        if (!pan || !Number.isFinite(pan) || !ac.createStereoPanner) return bus;
        const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(bus);
        return p;
    }

    /** play one oscillator voice on the sfx bus */
    private voice(ac: AudioContext, s: VoiceSpec): void {
        if (!(s.vol > 0) || !(s.f > 0) || !(s.dur > 0)) return;
        const t = ac.currentTime + (s.delay ?? 0), end = t + s.dur;
        const o = ac.createOscillator(), g = ac.createGain();
        this.shape(ac, o, s.type ?? 'sine');
        o.frequency.setValueAtTime(s.f, t);
        if (s.f2 && s.f2 > 0) o.frequency.exponentialRampToValueAtTime(s.f2, t + Math.min(s.dur, s.glide ?? s.dur));
        const a = Math.max(0.001, Math.min(s.attack ?? 0.006, s.dur * 0.3));
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(s.vol, t + a);
        const hold = Math.max(a, Math.min(s.hold ?? a, s.dur - 0.01));
        if (hold > a) g.gain.setValueAtTime(s.vol, t + hold);
        g.gain.exponentialRampToValueAtTime(0.0001, end);
        let src: AudioNode = o;
        if (s.lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = s.lp; f.Q.value = 0.5; src.connect(f); src = f; }
        let lfo: OscillatorNode | null = null;
        if (s.vib && !this.mix.lowEnd) {
            lfo = ac.createOscillator(); lfo.frequency.value = 6; const d = ac.createGain(); d.gain.value = s.vib;
            lfo.connect(d); d.connect(o.detune); lfo.start(t); lfo.stop(end + 0.05);
        }
        src.connect(g); g.connect(this.panner(ac, s.pan));
        o.start(t); o.stop(end + 0.05);
        this.gate.add(end);
    }

    /** play one burst of filtered noise on the sfx bus */
    private burst(ac: AudioContext, s: BurstSpec): void {
        if (!(s.vol > 0) || !(s.dur > 0)) return;
        const t = ac.currentTime + (s.delay ?? 0), end = t + s.dur;
        const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
        src.buffer = this.noiseBuffer(ac);
        f.type = s.filter ?? 'bandpass'; f.frequency.setValueAtTime(s.freq, t); f.Q.value = s.q ?? 1;
        if (s.sweep && s.sweep > 0) f.frequency.exponentialRampToValueAtTime(s.sweep, end);
        const a = Math.max(0.0015, Math.min(s.attack ?? 0.0015, s.dur * 0.8));
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(s.vol, t + a);
        g.gain.exponentialRampToValueAtTime(0.0001, end);
        src.connect(f); f.connect(g); g.connect(this.panner(ac, s.pan));
        // start somewhere random in the second of noise, so no two bursts are the same grain
        src.start(t, this.rand() * 0.9); src.stop(end + 0.05);
        this.gate.add(end);
    }

    // ---------- the festival's instruments ----------

    /** a wooden mallet (a marimba bar): a round note with a bright overtone that dies fast */
    private mallet(ac: AudioContext, f: number, vol: number, delay = 0, dur = 0.32, pan?: number): void {
        this.voice(ac, { f, dur, vol, delay, attack: 0.003, pan });
        this.voice(ac, { f: f * 4, dur: dur * 0.22, vol: vol * 0.16, delay, attack: 0.002, pan });
    }

    /** a steel pan: the note bends in from a touch sharp, with an octave and a fifth ringing on top */
    private pan(ac: AudioContext, f: number, vol: number, delay = 0, dur = 0.5, pan?: number): void {
        this.voice(ac, { f: f * 1.012, f2: f, glide: 0.04, dur, vol, delay, attack: 0.004, pan });
        this.voice(ac, { f: f * 2.006, dur: dur * 0.6, vol: vol * 0.32, delay, attack: 0.003, pan });
        if (!this.mix.lowEnd) this.voice(ac, { f: f * 3.01, dur: dur * 0.3, vol: vol * 0.1, delay, attack: 0.002, pan });
    }

    /** a kalimba tine: a short, soft pluck with a glassy overtone */
    private pluck(ac: AudioContext, f: number, vol: number, delay = 0, dur = 0.08, pan?: number): void {
        this.voice(ac, { f, dur, vol, delay, type: 'triangle', attack: 0.002, pan });
        this.voice(ac, { f: f * 5.9, dur: dur * 0.35, vol: vol * 0.07, delay, attack: 0.001, pan });
    }

    // ---------- the raw recipes every game uses ----------

    /**
     * A tone: pitch f (gliding to f2), dur seconds, wave type, level vol, after delay seconds, and optionally placed in
     * the stereo field (pan -1 = left .. 1 = right) for a sound that comes from somewhere in the world.
     */
    tone(f: number, dur: number, type: OscillatorType = 'sine', vol = 0.1, f2: number | null = null, delay = 0, pan?: number): void {
        if (!(vol > 0) || !(f > 0) || !(dur > 0)) return;
        const a = this.admit(`t${type}${Math.round(f)}:${Math.round(f2 ?? 0)}:${Math.round(dur * 100)}${placeKey(pan, vol)}`, 0.03, vol, delay);
        if (!a) return;
        let p = 1, v = vol * a.gain * loudnessComp(Math.max(f, f2 ?? 0));
        // the same blip again within a moment: nudge its pitch and level so a rapid run doesn't sound like a machine
        // (a placed sound keeps its level: how loud it is says how far away it is)
        if (a.repeat && delay === 0) { p = jitter(9, this.rand); if (pan === undefined) v *= 0.85 + this.rand() * 0.15; }
        // the soft saw keeps more of its weight in the fundamental than a raw one: level it back to the old loudness
        if (type === 'sawtooth') v *= 0.85;
        this.voice(a.ac, { f: f * p, f2: f2 ? f2 * p : null, dur, vol: v, type, delay, attack: Math.min(0.006, dur * 0.25), pan });
    }

    /**
     * A burst of noise through a bandpass at freq (q = how narrow), dur seconds, level vol, after delay seconds, and
     * optionally panned like tone().
     */
    noise(dur: number, vol = 0.1, freq = 1000, q = 1, delay = 0, pan?: number): void {
        if (!(vol > 0) || !(dur > 0)) return;
        const a = this.admit(`n${Math.round(freq / 40)}:${Math.round(q * 10)}:${Math.round(dur * 100)}${placeKey(pan, vol)}`, 0.03, vol, delay);
        if (!a) return;
        // very high hiss is the harshest part of a noise burst: ease it a little
        const v = vol * a.gain * (freq > 3500 ? 0.8 : 1);
        this.burst(a.ac, { dur, vol: v, freq, q, delay, pan });
    }

    // ---------- the shared sounds ----------

    /** a footstep on the boardwalk: a soft wooden tok and a little sand, left and right feet a touch apart */
    step(): void {
        const a = this.admit('step', 0.06, 0.03); if (!a) return;
        const r = this.rand, foot = (this.foot ^= 1), side = foot ? 0.12 : -0.12;
        const f = 150 + foot * 16 + r() * 14;
        this.voice(a.ac, { f, f2: f * 0.62, dur: 0.055, vol: 0.012 * a.gain * (0.85 + r() * 0.3), attack: 0.002, pan: side });
        this.burst(a.ac, { dur: 0.045, vol: 0.018 * a.gain * (0.8 + r() * 0.4), freq: 620 + foot * 90 + r() * 160, q: 1, pan: side });
    }

    /** a jump: a breezy fwip and a little rising mallet note */
    jump(): void {
        const a = this.admit('jump', 0.08, 0.05); if (!a) return;
        const j = jitter(25, this.rand);
        this.burst(a.ac, { dur: 0.13, vol: 0.022 * a.gain, freq: 700 * j, sweep: 2600 * j, q: 0.9, attack: 0.02 });
        this.voice(a.ac, { f: 300 * j, f2: 620 * j, glide: 0.08, dur: 0.15, vol: 0.045 * a.gain, attack: 0.004 });
        this.voice(a.ac, { f: 1200 * j, f2: 2480 * j, glide: 0.08, dur: 0.05, vol: 0.006 * a.gain, attack: 0.002 });
    }

    /** landing: a soft thump into sand */
    land(): void {
        const a = this.admit('land', 0.06, 0.06); if (!a) return;
        const r = this.rand();
        this.voice(a.ac, { f: 150 + r * 15, f2: 72, dur: 0.1, vol: 0.024 * a.gain, attack: 0.002 });
        this.burst(a.ac, { dur: 0.08, vol: 0.032 * a.gain, freq: 260 + r * 60, q: 0.9 });
        this.burst(a.ac, { dur: 0.06, vol: 0.012 * a.gain, freq: 1500, q: 0.8, delay: 0.01 });
    }

    /** a button: a kalimba tick */
    click(): void {
        const a = this.admit('click', 0.03, 0.03); if (!a) return;
        this.pluck(a.ac, N(14) * jitter(a.repeat ? 30 : 12, this.rand), 0.03 * a.gain, 0, 0.06);
    }

    /** something good and small: a bubbly bloop with a little chime on top */
    pop(): void {
        const a = this.admit('pop', 0.025, 0.05); if (!a) return;
        const j = jitter(a.repeat ? 40 : 15, this.rand);
        this.voice(a.ac, { f: 420 * j, f2: 1050 * j, glide: 0.05, dur: 0.08, vol: 0.045 * a.gain, attack: 0.003 });
        this.pluck(a.ac, N(15) * j, 0.014 * a.gain, 0.035, 0.07);
    }

    /** knocked out: a sad accordion sliding down two notes, a wobble, and a puff of air */
    die(): void {
        const a = this.admit('die', 0.3, 0.05); if (!a) return;
        const g = a.gain;
        this.voice(a.ac, { f: N(6), f2: N(5) * 0.97, glide: 0.18, dur: 0.22, vol: 0.04 * g, type: 'reed', lp: 1800, attack: 0.01, hold: 0.12 });
        this.voice(a.ac, { f: N(4) * 0.97, f2: N(1) * 0.94, glide: 0.4, dur: 0.5, vol: 0.042 * g, type: 'reed', lp: 1400, attack: 0.012, hold: 0.25, vib: 30, delay: 0.2 });
        this.burst(a.ac, { dur: 0.32, vol: 0.05 * g, freq: 420, sweep: 160, q: 0.7, attack: 0.03, delay: 0.05 });
        this.voice(a.ac, { f: 95, f2: 60, dur: 0.12, vol: 0.04 * g, delay: 0.62, attack: 0.002 });
    }

    /** appearing: a quick run up the steel pans with a glint of breeze */
    spawn(): void {
        const a = this.admit('spawn', 0.15, 0.05); if (!a) return;
        const g = a.gain;
        [10, 12, 13, 15].forEach((n, i) => this.pan(a.ac, N(n), 0.034 * g, i * 0.05, 0.3, (i - 1.5) * 0.12));
        this.burst(a.ac, { dur: 0.25, vol: 0.008 * g, freq: 5000, sweep: 8000, q: 1.5, attack: 0.08, delay: 0.05 });
    }

    /** a win: a steel-pan tune over mallets, then the surf washes in */
    win(): void {
        const a = this.admit('win', 0.6, 0.08); if (!a) return;
        const g = a.gain, ac = a.ac;
        const tune: [number, number, number][] = [[10, 0, 0.3], [12, 0.11, 0.3], [13, 0.22, 0.3], [12, 0.36, 0.25], [13, 0.47, 0.3], [15, 0.6, 0.9]];
        for (const [n, t, d] of tune) this.pan(ac, N(n), 0.055 * g, t, d, n === 15 ? 0 : (n - 12.5) * 0.08);
        // the mallets underneath: the root, then a held chord under the last note
        this.mallet(ac, N(5), 0.045 * g, 0, 0.4);
        this.mallet(ac, N(8), 0.035 * g, 0.36, 0.3);
        [N(5), N(7), N(8)].forEach((f, i) => this.mallet(ac, f, 0.028 * g, 0.6 + i * 0.012, 0.8, (i - 1) * 0.25));
        // the surf
        this.burst(ac, { dur: 1.2, vol: 0.03 * g, freq: 500, sweep: 1600, q: 0.5, filter: 'lowpass', attack: 0.45, delay: 0.55 });
        [17, 18, 19].forEach((n, i) => this.pluck(ac, N(n), 0.01 * g, 0.75 + i * 0.07, 0.12, (i - 1) * 0.4));
    }

    /** a horn: a cheerful ferry toot (rounds start with it too) */
    horn(): void {
        const a = this.admit('horn', 0.18, 0.06); if (!a) return;
        const g = a.gain;
        this.voice(a.ac, { f: N(3) * 0.98, f2: N(3), glide: 0.05, dur: 0.42, vol: 0.038 * g, type: 'horn', lp: 1300, attack: 0.02, hold: 0.32 });
        this.voice(a.ac, { f: 370 * 0.98, f2: 370, glide: 0.05, dur: 0.42, vol: 0.03 * g, type: 'horn', lp: 1300, attack: 0.025, hold: 0.32 });
        this.voice(a.ac, { f: N(3) / 2, dur: 0.42, vol: 0.022 * g, attack: 0.03, hold: 0.3 });
    }

    /** a door: a wooden thunk and the latch */
    door(): void {
        const a = this.admit('door', 0.1, 0.05); if (!a) return;
        const g = a.gain, r = this.rand();
        this.voice(a.ac, { f: 150 + r * 12, f2: 78, dur: 0.11, vol: 0.05 * g, attack: 0.002 });
        this.burst(a.ac, { dur: 0.09, vol: 0.06 * g, freq: 200, q: 0.9 });
        this.pluck(a.ac, 1650 + r * 120, 0.012 * g, 0.06, 0.03);
    }


    /**
     * The engine of whatever you're driving, called every frame (on = false fades it out and stops it).
     * A car runs through four gears: the revs climb with the speed, drop on each shift, and it gets louder and rougher
     * when you're on the throttle. A kart is one buzzy gear; a plane is a propeller drone that follows its throttle.
     * Without `throttle` the load is guessed from how fast the speed is climbing.
     */
    engine(on: boolean, speed: number, opts: EngineOpts = {}): void {
        const ac = this.ac; if (!ac || !this.out) return;
        const kind = opts.kind ?? 'car';
        if (this.eng && (!on || this.eng.kind !== kind)) this.stopEngine(on ? 0.05 : 0.15);
        if (!on) return;
        if (!this.eng) this.eng = this.buildEngine(ac, this.out, kind);
        const E = this.eng, t = ac.currentTime, dt = Math.min(0.1, Math.max(0.001, t - E.lastT));
        const sp = Math.abs(speed);
        const guess = Math.max(0, Math.min(1, (sp - E.lastSpeed) / dt / 14));
        const thr = Math.max(0, Math.min(1, opts.throttle ?? guess));
        E.lastT = t; E.lastSpeed = sp;
        E.load += (thr - E.load) * (1 - Math.exp(-dt * 9));
        const load = E.load;

        let rpm: number, f: number, cut: number, vol: number, hiss: number, hissF: number, chop: number;
        if (kind === 'car') {
            const tops = CAR_GEARS;
            if (E.gear < tops.length - 1 && sp > tops[E.gear]! * 0.94) { E.gear++; this.shiftBlip(E, t, load); }
            else if (E.gear > 0 && sp < tops[E.gear - 1]! * 0.6) E.gear--;
            // the clutch slips when you rev from a standstill, so the revs rise before the car moves
            rpm = Math.max(sp / tops[E.gear]!, 0.1 + load * (sp < 6 ? 0.32 : 0.06));
            f = 24 + rpm * 175;
            cut = 160 + rpm * 700 + load * 1100;
            vol = 0.013 + load * 0.015 + rpm * 0.006;
            hiss = 0.002 + load * 0.009; hissF = 300 + rpm * 1500; chop = 0.42 - rpm * 0.25;
        } else if (kind === 'kart') {
            rpm = Math.max(Math.min(1.15, sp / 85), 0.1 + load * 0.2);
            f = 38 + rpm * 240;
            cut = 300 + rpm * 1500 + load * 900;
            vol = 0.013 + load * 0.011 + rpm * 0.008;
            hiss = 0.002 + load * 0.006; hissF = 600 + rpm * 2200; chop = 0.35 - rpm * 0.2;
        } else {
            rpm = 0.2 + thr * 0.7 + Math.min(1, sp / 110) * 0.15;
            f = 22 + rpm * 75;
            cut = 500 + rpm * 1400;
            vol = 0.012 + rpm * 0.016;
            hiss = 0.004 + Math.min(1, sp / 110) * 0.03; hissF = 500 + sp * 9; chop = 0.55;
        }
        const tc = 0.06;
        E.saw1.frequency.setTargetAtTime(f, t, tc);
        E.saw2.frequency.setTargetAtTime(f, t, tc);
        E.sub.frequency.setTargetAtTime(f * 0.5, t, tc);
        // the putt-putt: the level wobbles at half the firing rate (most at idle); a propeller chops at the blade rate
        E.lfo.frequency.setTargetAtTime(kind === 'plane' ? f * 2 : f * 0.5, t, tc);
        E.lfoDepth.gain.setTargetAtTime(chop, t, 0.1);
        E.drive.gain.setTargetAtTime(0.55 + load * 0.75, t, 0.08);
        E.lp.frequency.setTargetAtTime(cut, t, 0.08);
        E.nf.frequency.setTargetAtTime(hissF, t, 0.08);
        E.ng.gain.setTargetAtTime(hiss, t, 0.1);
        E.g.gain.setTargetAtTime(vol, t, 0.12);
        // tyres squeal when you turn hard at speed
        const slip = kind === 'car' ? Math.abs(opts.steer ?? 0) * Math.max(0, Math.min(1, (sp - 30) / 30)) : 0;
        E.sg.gain.setTargetAtTime(slip * slip * 0.02, t, slip > E.slip ? 0.05 : 0.15);
        E.sq.frequency.setTargetAtTime(1700 + slip * 600 + Math.sin(t * 23) * 90, t, 0.05);
        E.slip = slip;
    }

    /** the engine's nodes: two detuned saws and a sub through a soft clip and a lowpass, plus exhaust hiss and tyre squeal */
    private buildEngine(ac: AudioContext, out: GainNode, kind: EngineKind): EngineVoice {
        const osc = (type: OscillatorType, f: number, detune = 0) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; return o; };
        const gain = (v: number) => { const g = ac.createGain(); g.gain.value = v; return g; };
        const saw1 = osc(kind === 'plane' ? 'triangle' : 'sawtooth', 40), saw2 = osc('sawtooth', 40, kind === 'kart' ? 14 : 9), sub = osc(kind === 'kart' ? 'square' : 'triangle', 20);
        const mix = gain(1), drive = gain(0.6), am = gain(0.75), lfo = osc('sine', 20), lfoDepth = gain(0.3);
        saw1.connect(mix); saw2.connect(gain(0.55)).connect(mix); sub.connect(gain(kind === 'kart' ? 0.3 : 0.8)).connect(mix);
        lfo.connect(lfoDepth).connect(am.gain);
        const shaper = ac.createWaveShaper(); shaper.curve = ENGINE_CURVE; shaper.oversample = '2x';
        const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; lp.Q.value = 0.9;
        const body = ac.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = kind === 'kart' ? 220 : 110; body.Q.value = 1.1; body.gain.value = 5;
        const shift = gain(1), g = gain(0);
        mix.connect(drive).connect(am).connect(shaper).connect(lp).connect(body).connect(shift).connect(g).connect(out);
        const noise = ac.createBufferSource(); noise.buffer = this.noiseBuffer(ac); noise.loop = true;
        const nf = ac.createBiquadFilter(); nf.type = 'bandpass'; nf.Q.value = 1.3; const ng = gain(0);
        noise.connect(nf).connect(ng).connect(shift);
        const sq = ac.createBiquadFilter(); sq.type = 'bandpass'; sq.Q.value = 9; sq.frequency.value = 1800; const sg = gain(0);
        noise.connect(sq).connect(sg).connect(out);
        const srcs = [saw1, saw2, sub, lfo, noise];
        for (const s of srcs) s.start();
        return { kind, saw1, saw2, sub, lfo, lfoDepth, drive, lp, nf, ng, sq, sg, shift, g, srcs, gear: 0, load: 0, slip: 0, lastSpeed: 0, lastT: ac.currentTime };
    }

    /** a gear change: the power cuts for a moment, with a little thunk */
    private shiftBlip(E: EngineVoice, t: number, load: number): void {
        const p = E.shift.gain;
        p.cancelScheduledValues(t); p.setValueAtTime(1, t); p.linearRampToValueAtTime(0.35, t + 0.05); p.linearRampToValueAtTime(1, t + 0.2);
        if (load > 0.4) this.noise(0.07, 0.025, 160, 1.2, 0.04);
    }

    private stopEngine(fade: number): void {
        const E = this.eng, ac = this.ac; this.eng = null;
        if (!E || !ac) return;
        const t = ac.currentTime;
        try {
            E.g.gain.cancelScheduledValues(t); E.g.gain.setTargetAtTime(0, t, fade); E.sg.gain.setTargetAtTime(0, t, fade);
            for (const s of E.srcs) s.stop(t + fade * 6 + 0.05);
        } catch { /* already closed */ }
    }


    dispose(): void {
        try { if (this.ac) quiet(this.ac.close()); } catch { /* already closed */ }
        this.ac = null; this.out = null; this.sfx = null; this.bus = null; this.eng = null; this.waves = {}; this.gate.reset();
        this.retired = []; this.pending = null;
    }
}
