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

export class Sound {
    private ac: AudioContext | null = null;
    private out: GainNode | null = null;
    private nbuf: AudioBuffer | null = null;
    private eng: { o: OscillatorNode; f: BiquadFilterNode; g: GainNode } | null = null;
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

    /** a car engine hum that follows the speed (on = false fades it out) */
    engine(on: boolean, speed: number): void {
        const ac = this.ac; if (!ac || !this.out) return;
        if (on && !this.eng) {
            const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
            o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 500; g.gain.value = 0;
            o.connect(f); f.connect(g); g.connect(this.out); o.start(); this.eng = { o, f, g };
        }
        if (this.eng) {
            const t = ac.currentTime;
            this.eng.o.frequency.setTargetAtTime(38 + Math.abs(speed) * 1.6, t, 0.08);
            this.eng.g.gain.setTargetAtTime(on ? 0.035 : 0, t, 0.15);
        }
    }

    dispose(): void { try { void this.ac?.close(); } catch { /* already closed */ } this.ac = null; this.out = null; this.eng = null; }
}
