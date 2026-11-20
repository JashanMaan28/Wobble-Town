// A small WebAudio synth: every sound is made from tones and filtered noise, no recordings.
// Browsers only allow audio after a click or key press; the engine calls unlock() on the first one.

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

/** the top speed of each of a car's gears (the town car tops out at 72) */
const CAR_GEARS = [17, 34, 53, 76] as const;

/** a soft clip: rounds the saws off and adds grit the harder it's driven */
const ENGINE_CURVE = (() => {
    const n = 1024, c = new Float32Array(n), k = 2.4;
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
    return c;
})();

export class Sound {
    private ac: AudioContext | null = null;
    private out: GainNode | null = null;
    private nbuf: AudioBuffer | null = null;
    private eng: EngineVoice | null = null;
    private vol: number;

    constructor(volume = 0.7) { this.vol = volume; }

    /** start (or resume) audio; call from a user gesture */
    unlock(): void {
        try {
            if (!this.ac) {
                const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
                if (!AC) return;
                this.ac = new AC(); this.out = this.ac.createGain(); this.out.connect(this.ac.destination);
            }
            if (this.ac.state === 'suspended') void this.ac.resume();
            this.out!.gain.value = this.vol;
        } catch { this.ac = null; }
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
        else { osc = ac.createOscillator(); osc.type = o.type; osc.frequency.value = o.freq ?? 220; src = osc; }
        let filter: BiquadFilterNode | null = null;
        if (o.filter) { filter = ac.createBiquadFilter(); filter.type = o.filter.type; filter.frequency.value = o.filter.freq; filter.Q.value = o.filter.q ?? 1; src.connect(filter); filter.connect(g); }
        else src.connect(g);
        g.connect(out); src.start();
        g.gain.setTargetAtTime(o.gain, ac.currentTime, 0.1);
        let stopped = false;
        return {
            set: (p) => {
                if (stopped) return;
                const t = ac.currentTime;
                if (p.gain !== undefined) g.gain.setTargetAtTime(p.gain, t, 0.1);
                if (p.freq !== undefined && osc) osc.frequency.setTargetAtTime(p.freq, t, 0.08);
                if (p.filterFreq !== undefined && filter) filter.frequency.setTargetAtTime(p.filterFreq, t, 0.08);
            },
            stop: () => {
                if (stopped) return; stopped = true;
                try { g.gain.setTargetAtTime(0, ac.currentTime, 0.08); src.stop(ac.currentTime + 0.5); } catch { /* already closed */ }
            },
        };
    }

    private noiseBuffer(ac: AudioContext): AudioBuffer {
        if (!this.nbuf) { const n = ac.sampleRate; this.nbuf = ac.createBuffer(1, n, n); const d = this.nbuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
        return this.nbuf;
    }

    setVolume(v: number): void { this.vol = v; if (this.out) this.out.gain.value = v; }

    /** pause audio while the tab is hidden */
    suspend(on: boolean): void { if (this.ac) void (on ? this.ac.suspend() : this.ac.resume()); }

    tone(f: number, dur: number, type: OscillatorType = 'sine', vol = 0.1, f2: number | null = null, delay = 0): void {
        const ac = this.ac; if (!ac || !this.out) return;
        const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
        o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(this.out); o.start(t); o.stop(t + dur + 0.05);
    }

    noise(dur: number, vol = 0.1, freq = 1000, q = 1, delay = 0): void {
        const ac = this.ac; if (!ac || !this.out) return;
        const t = ac.currentTime + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
        s.buffer = this.noiseBuffer(ac); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        s.connect(f); f.connect(g); g.connect(this.out); s.start(t); s.stop(t + dur + 0.05);
    }

    step(): void { this.noise(0.05, 0.05, 900 + Math.random() * 400, 2); }
    jump(): void { this.tone(260, 0.16, 'triangle', 0.06, 520); }
    land(): void { this.noise(0.08, 0.08, 300, 1); }
    click(): void { this.tone(700, 0.04, 'square', 0.03); }
    pop(): void { this.tone(900, 0.06, 'sine', 0.05, 1300); }
    die(): void { this.tone(520, 0.35, 'square', 0.05, 90); this.noise(0.4, 0.12, 500, 0.8); }
    spawn(): void { [523, 784, 1046].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.05, null, i * 0.06)); }
    win(): void { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.09, null, i * 0.12)); }
    horn(): void { this.tone(370, 0.35, 'square', 0.06); this.tone(466, 0.35, 'square', 0.05); }
    door(): void { this.tone(180, 0.12, 'square', 0.04, 120); }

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

    dispose(): void { try { void this.ac?.close(); } catch { /* already closed */ } this.ac = null; this.out = null; this.eng = null; }
}
