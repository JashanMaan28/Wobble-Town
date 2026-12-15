// A small WebAudio synth: every sound is made from tones and filtered noise, no recordings.
// Browsers only allow audio after a click or key press; the engine calls unlock() on the first one.
//
// Every place has its own sound (audio-scenes.ts): setScene('kart') and a click becomes a plastic dash switch, a pop
// an item capsule, the room a grandstand's slap-back, and the game's own tone() and noise() recipes play on chiptune
// and crunchy noise; setScene('chess') and the same calls become boxwood pieces, felt and a small study. A game's
// tunes keep their notes and rhythm in every scene: only the instrument changes. Sounds are described as layers
// (audio-kit.ts) and built into nodes here; piled-up duplicates are dropped, a crowd of voices is capped, and a
// limiter keeps it all from clipping. Nothing hums in the background: every sound here is something happening.

import type { Layer, NoiseColor, Wave } from './audio-kit';
import { Soundtrack } from './music';
import { VoiceGate, deviceMix, jitter, loudnessComp, noiseTable, placeKey, pulseWave, roomImpulse, softWave, type MixConfig, type RoomSpec } from './audio-mix';
import { DEFAULT_SCENE, cueCtx, sceneProfile, type CueName, type SceneProfile } from './audio-scenes';

export interface LoopOptions {
    /** 'noise' = hiss you shape with the filter; anything else is a tone of that wave shape */
    type: 'noise' | OscillatorType;
    /** the tone's pitch in Hz (ignored for noise) */
    freq?: number;
    filter?: { type: BiquadFilterType; freq: number; q?: number };
    /** loudness, 0..1 (most sounds here are 0.03 to 0.1) */
    gain: number;
    /** where it comes from, -1 left .. 1 right (left out: straight ahead, and set({ pan }) does nothing) */
    pan?: number;
}
export interface SoundLoop {
    set(p: { gain?: number; freq?: number; filterFreq?: number; pan?: number }): void;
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

/** a scene's room: its send level and the convolver it feeds */
interface Room { send: GainNode; nodes: AudioNode[]; idleSince: number }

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

/** how many rooms stay built: the current one and a couple to come back to without rebuilding */
const ROOM_CACHE = 3;

/** the hall: a long, wide, dark tail for the few sounds that ask for it (LayerOpts.hall): a huge moment, not a place */
const HALL: RoomSpec = { name: 'hall', rt60: 2.7, pre: 0.025, damp: 0.6, bright: 0.75, width: 1, early: [[0.031, 0.3], [0.057, 0.22], [0.089, 0.16]] };

/** some promises (old browsers, test fakes) aren't promises: swallow a rejection without caring */
const quiet = (p: unknown): void => { if (p && typeof (p as Promise<void>).catch === 'function') (p as Promise<void>).catch(() => { /* not allowed yet */ }); };

/** how far below full scale the loudest volume setting sits (-4.4 dB): the game should sit under other apps, not over them */
export const VOLUME_HEADROOM = 0.6;

/**
 * The volume slider (0..1, as saved in Settings) as a gain. Ears hear level logarithmically, so the slider follows a
 * power curve: the default 0.7 plays 6 dB quieter than it used to (a gain of 0.35 rather than 0.7), and the bottom
 * half of the slider is usable for quiet listening instead of jumping from silent to loud. Saved settings keep their
 * value; they simply sound subtler. 0 is silence.
 */
export function volumeGain(v: number): number {
    const x = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
    return VOLUME_HEADROOM * Math.pow(x, 1.5);
}

/** how raw layers (Sound.layers) are played */
export interface LayerOpts {
    /** -1 left .. 1 right; undefined = straight ahead */
    pan?: number;
    /** the duplicate check's key (the same key twice within `window` seconds plays once); default: one per call */
    key?: string;
    window?: number;
    /** skip the scene's room (and colour): a close, dry sound such as your own feet on grass */
    dry?: boolean;
    /** a lowpass over the whole sound, Hz: something far away */
    lp?: number;
    /** how much of it also goes to the hall (a long, wide tail, whatever the scene): 0..1. Skipped on a low-end device */
    hall?: number;
    /** one deliberate big sound (a chord of many partials), not a pile-up: its layers don't count against the voice cap */
    free?: boolean;
}

export class Sound {
    ambienceVolume = 0.65;
    readonly music = new Soundtrack(this, (context, layers, bus) => this.play(context, layers, 1, 0, bus, false));
    private ac: AudioContext | null = null;
    /** the player's volume: everything ends up here (games connect their own nodes to it via `output`) */
    private out: GainNode | null = null;
    /**
     * Everything but the music passes through here on its way to `out`: the one-shots, their rooms, the loops and the
     * engine. Shut while only the music should play (the title screen); the music connects to `out` itself.
     */
    private world: GainNode | null = null;
    private onlyMusic = false;
    /** the one-shot sounds' bus: through the scene's colour, into `out` dry and into the scene's room */
    private sfx: GainNode | null = null;
    /** the scene's colour on the one-shots: a low shelf and a high shelf */
    private tilt: [BiquadFilterNode, BiquadFilterNode] | null = null;
    /** where the rooms' sends take the one-shots from */
    private wetFrom: AudioNode | null = null;
    private rooms = new Map<string, Room>();
    /**
     * Where one-shots actually connect: a gate in front of `sfx`. Going quiet (muted, tab hidden) swaps in a fresh one
     * and fades the old one out for good, so notes already scheduled for later (the rest of a jingle, music queued a
     * beat ahead) die with it instead of playing when the sound comes back.
     */
    private bus: GainNode | null = null;
    /** the same, for dry raw layers: straight into `out`, past the scene's colour and room (retired with `bus`) */
    private dryBus: GainNode | null = null;
    /** the hall's convolver input (built the first time a sound asks for it) and the gate in front of it (retired with `bus`) */
    private hallIn: GainNode | null = null;
    private hallBus: GainNode | null = null;
    /** retired buses, fading out until audio is wanted again, when they're cut off for good */
    private retired: GainNode[] = [];
    /** a resume() or suspend() still settling, and whether it was asked to run */
    private pending: { want: boolean } | null = null;
    private nbufs: Partial<Record<NoiseColor, AudioBuffer>> = {};
    private waves: Partial<Record<'reed' | 'horn' | 'pulse', PeriodicWave>> = {};
    private eng: EngineVoice | null = null;
    private vol: number;
    private hidden = false;
    private foot: 0 | 1 = 0;
    private prof: SceneProfile = sceneProfile(DEFAULT_SCENE);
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
            this.out!.gain.value = volumeGain(this.vol);
            this.syncRunning();
        } catch { this.ac = null; this.out = null; this.world = null; this.sfx = null; this.bus = null; this.dryBus = null; this.hallIn = null; this.hallBus = null; this.tilt = null; this.wetFrom = null; this.rooms.clear(); }
    }

    /**
     * Only the music: everything else (the town's ambience, feet, engines, other players, the buttons) is shut off
     * and new sounds are dropped, until this is turned off again. The title screen.
     */
    get musicOnly(): boolean { return this.onlyMusic; }
    set musicOnly(on: boolean) {
        if (on === this.onlyMusic) return;
        this.onlyMusic = on;
        if (on) this.gate.reset();
        const w = this.world, ac = this.ac;
        if (!w || !ac) return;
        try { w.gain.cancelScheduledValues(ac.currentTime); w.gain.setTargetAtTime(on ? 0 : 1, ac.currentTime, 0.02); } catch { w.gain.value = on ? 0 : 1; }
    }

    /**
     * Which place's sound to use: a game's id, 'town', 'title' or 'menu' (an unknown id sounds like the town).
     * Changes the shared cues, how tone() and noise() are voiced, the room and the mix's colour; sounds already playing
     * finish as they were, and their echo dies away in the old room.
     */
    setScene(id: string): void {
        const p = sceneProfile(id);
        if (p === this.prof) return;
        this.prof = p;
        if (this.ac) { try { this.applyScene(this.ac, false); } catch { /* closed */ } }
    }

    /** the scene playing (an unknown id reads as the one it fell back to) */
    get scene(): string { return this.prof.id; }

    /**
     * The mix: one-shots → sfx → scene colour → (dry + the scene's room) → world → out (the volume) → rumble cut →
     * soft top → limiter → speakers. Loops and the engine join at world, so they stay dry; the music and games' own
     * nodes connect to out (`output`), past the world gate that musicOnly shuts.
     */
    private build(ac: AudioContext): void {
        const out = ac.createGain(), sfx = ac.createGain(), world = ac.createGain();
        out.gain.value = volumeGain(this.vol);
        world.gain.value = this.onlyMusic ? 0 : 1;
        world.connect(out);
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
        let wet: AudioNode = sfx;
        try {
            const lo = ac.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 180; lo.gain.value = 0;
            const hi = ac.createBiquadFilter(); hi.type = 'highshelf'; hi.frequency.value = 4000; hi.gain.value = 0;
            sfx.connect(lo); lo.connect(hi); hi.connect(world);
            this.tilt = [lo, hi]; wet = hi;
        } catch { sfx.connect(world); }
        this.out = out; this.world = world; this.sfx = sfx; this.wetFrom = wet;
        this.bus = ac.createGain(); this.bus.connect(sfx);
        this.dryBus = ac.createGain(); this.dryBus.connect(world);
        this.applyScene(ac, true);
    }

    /** turn the mix to the current scene: its colour, and its room (fading the last one's send out) */
    private applyScene(ac: AudioContext, instant: boolean): void {
        const p = this.prof, t = ac.currentTime;
        const to = (prm: AudioParam, v: number) => { if (instant) prm.value = v; else { prm.cancelScheduledValues(t); prm.setTargetAtTime(v, t, 0.12); } };
        if (this.tilt) { to(this.tilt[0].gain, p.tilt.low); to(this.tilt[1].gain, p.tilt.high); }
        if (this.mix.lowEnd) return;
        const want = p.room?.name ?? null;
        for (const [name, rm] of this.rooms) if (name !== want && rm.idleSince < 0) { to(rm.send.gain, 0); rm.idleSince = t; }
        if (!p.room) return;
        let rm = this.rooms.get(p.room.name);
        if (!rm) { const made = this.makeRoom(ac, p.room); if (!made) return; rm = made; this.rooms.set(p.room.name, rm); }
        rm.idleSince = -1;
        to(rm.send.gain, p.send);
        // keep only a few rooms built: drop the one that's been idle longest (its echo has long since died)
        while (this.rooms.size > ROOM_CACHE) {
            let oldest: string | null = null, when = Infinity;
            for (const [name, r] of this.rooms) if (r.idleSince >= 0 && r.idleSince < when) { when = r.idleSince; oldest = name; }
            if (!oldest) break;
            const retired = this.rooms.get(oldest)!;
            this.wetFrom?.disconnect(retired.send);
            for (const node of retired.nodes) node.disconnect();
            this.rooms.delete(oldest);
        }
    }

    private makeRoom(ac: AudioContext, spec: RoomSpec): Room | null {
        if (!this.wetFrom || !this.world) return null;
        try {
            const [l, r] = roomImpulse(ac.sampleRate, spec);
            const buf = ac.createBuffer(2, l.length, ac.sampleRate);
            buf.getChannelData(0).set(l); buf.getChannelData(1).set(r);
            const conv = ac.createConvolver(); conv.buffer = buf;
            const send = ac.createGain(); send.gain.value = 0;
            const tone = ac.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 2800 + (spec.bright ?? 0.8) * 5000;
            this.wetFrom.connect(send); send.connect(tone); tone.connect(conv); conv.connect(this.world);
            return { send, nodes: [send, tone, conv], idleSince: -1 };
        } catch { return null; /* no echo: fine */ }
    }

    /** whether audio should be running: visible and not muted */
    get wanted(): boolean { return !this.hidden && this.vol > 0.001; }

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
        const ac = this.ac, old = this.bus, oldDry = this.dryBus, sfx = this.sfx, out = this.world; if (!ac || !old || !sfx) return;
        const t = ac.currentTime;
        try {
            const bus = ac.createGain(); bus.connect(sfx); this.bus = bus;
            if (oldDry && out) { const dry = ac.createGain(); dry.connect(out); this.dryBus = dry; }
        } catch { return; /* closed: nothing will play anyway */ }
        const hall = this.hallBus; this.hallBus = null;
        for (const g of [old, oldDry, hall]) {
            if (!g) continue;
            try {
                g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.008); g.gain.setValueAtTime(0, t + 0.05);
                this.retired.push(g);
            } catch { try { g.disconnect(); } catch { /* gone */ } }
        }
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
    /** connect your nodes here: it carries the player's volume setting (and isn't shut by musicOnly: the music's here) */
    get output(): GainNode | null { return this.out; }
    /** the audio clock in seconds (0 before audio starts): schedule music against this, not performance.now() */
    now(): number { return this.ac?.currentTime ?? 0; }

    /**
     * A sound that keeps going until you stop it (wind, an engine, a hum): a tone or filtered noise.
     * Change it while it plays with set(); stop() fades it out. Returns null before audio has started.
     * Loops stay dry and the same in every scene: they're the world's steady sounds, not a scene's instruments.
     */
    loop(o: LoopOptions): SoundLoop | null {
        const ac = this.ac, out = this.world; if (!ac || !out) return null;
        const g = ac.createGain(); g.gain.value = 0;
        let src: AudioScheduledSourceNode, osc: OscillatorNode | null = null;
        if (o.type === 'noise') { const s = ac.createBufferSource(); s.buffer = this.noiseBuffer(ac, 'white'); s.loop = true; src = s; }
        else { osc = ac.createOscillator(); this.shape(ac, osc, o.type === 'square' ? 'reed' : o.type === 'sawtooth' ? 'horn' : o.type === 'custom' ? 'sine' : o.type); osc.frequency.value = o.freq ?? 220; src = osc; }
        let filter: BiquadFilterNode | null = null;
        if (o.filter) { filter = ac.createBiquadFilter(); filter.type = o.filter.type; filter.frequency.value = o.filter.freq; filter.Q.value = o.filter.q ?? 1; src.connect(filter); filter.connect(g); }
        else src.connect(g);
        let pan: StereoPannerNode | null = null;
        if (o.pan !== undefined && ac.createStereoPanner) { pan = ac.createStereoPanner(); pan.pan.value = Math.max(-1, Math.min(1, o.pan || 0)); g.connect(pan); pan.connect(out); }
        else g.connect(out);
        src.start();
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
                    if (p.pan !== undefined && pan && Number.isFinite(p.pan)) pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, p.pan)), t, 0.1);
                } catch { /* closed */ }
            },
            stop: () => {
                if (stopped) return; stopped = true;
                try { g.gain.setTargetAtTime(0, ac.currentTime, 0.08); src.stop(ac.currentTime + 0.5); } catch { /* already closed */ }
            },
        };
    }

    /** a second of noise of a colour, made once */
    private noiseBuffer(ac: BaseAudioContext, color: NoiseColor = 'white'): AudioBuffer {
        let b = this.nbufs[color];
        if (!b) { const n = ac.sampleRate; b = ac.createBuffer(1, n, n); b.getChannelData(0).set(noiseTable(color, n)); this.nbufs[color] = b; }
        return b;
    }

    /** set an oscillator's wave: 'reed' and 'horn' are the soft square and saw, 'pulse' a narrow chiptune square */
    private shape(ac: BaseAudioContext, o: OscillatorNode, type: Wave | OscillatorType): void {
        if (type === 'reed' || type === 'horn' || type === 'pulse') {
            try {
                let w = this.waves[type];
                if (!w) { const [re, im] = type === 'pulse' ? pulseWave() : softWave(type === 'reed' ? 'square' : 'sawtooth'); w = ac.createPeriodicWave(re, im); this.waves[type] = w; }
                o.setPeriodicWave(w); return;
            } catch { o.type = type === 'horn' ? 'sawtooth' : 'square'; return; }
        }
        o.type = type === 'custom' ? 'sine' : type;
    }

    setVolume(v: number): void {
        const was = this.wanted;
        this.vol = v;
        const g = volumeGain(v);
        if (this.out && this.ac) { try { this.out.gain.setTargetAtTime(g, this.ac.currentTime, 0.02); } catch { this.out.gain.value = g; } }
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

    /** the context, if a one-shot may play right now (started, visible, not muted, not music only) */
    private live(): AudioContext | null {
        return this.ac && this.bus && this.wanted && !this.onlyMusic ? this.ac : null;
    }

    /** a sound's turn: null when it's a duplicate of one that just played or the mix is full */
    private admit(key: string, window: number, vol = 0.1, delay = 0): { ac: AudioContext; gain: number; repeat: boolean } | null {
        const ac = this.live(); if (!ac) return null;
        const a = this.gate.admit(ac.currentTime, key, ac.currentTime + delay, vol, window);
        return a ? { ac, ...a } : null;
    }

    private panner(ac: AudioContext, pan: number, bus: AudioNode): AudioNode {
        if (!pan || !Number.isFinite(pan) || !ac.createStereoPanner) return bus;
        const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(bus);
        return p;
    }

    /** play a sound's layers: one panner per place it comes from (most sounds: none) */
    private play(ac: AudioContext, ls: readonly Layer[], gain: number, pan?: number, bus: AudioNode = this.bus!, countVoices = true): void {
        const pans = new Map<number, AudioNode>(), base = pan !== undefined && Number.isFinite(pan) ? pan : 0;
        const dest = (off: number | undefined): AudioNode => {
            const k = Math.round(Math.max(-1, Math.min(1, base + (off ?? 0))) * 100) / 100;
            if (!k) return bus;
            let n = pans.get(k);
            if (!n) { n = this.panner(ac, k, bus); pans.set(k, n); }
            return n;
        };
        for (const l of ls) {
            if (l.detail && this.mix.lowEnd) continue;
            try { this.layer(ac, l, l.vol * gain, dest(l.pan), countVoices); } catch { /* a closed context or a bad value: skip it */ }
        }
    }

    /** one layer: [modulators] → source → envelope → [flutter] → [filter] → its place on the bus */
    private layer(ac: AudioContext, l: Layer, vol: number, out: AudioNode, countVoice: boolean): void {
        const nyq = ac.sampleRate / 2;
        if (!(vol > 0) || !(l.dur > 0)) return;
        if (!l.noise && !(l.f! > 0 && l.f! < nyq * 0.95)) return;
        const t = ac.currentTime + Math.max(0, l.delay ?? 0), end = t + l.dur, stopAt = end + 0.05;
        const lfo = (rate: number, depth: number, to: AudioParam): void => {
            const o = ac.createOscillator(), d = ac.createGain();
            o.frequency.value = rate; d.gain.value = depth; o.connect(d); d.connect(to); o.start(t); o.stop(stopAt);
        };
        let src: AudioScheduledSourceNode, pitch: OscillatorNode | null = null, offset = 0;
        if (l.noise) {
            const s = ac.createBufferSource(); s.buffer = this.noiseBuffer(ac, l.noise); src = s;
            // start somewhere random in the second of noise, so no two bursts are the same grain
            offset = this.rand() * 0.9;
            s.loop = offset + l.dur > 1;
        } else {
            const f = l.f!, f2 = l.f2 && l.f2 > 0 ? Math.min(l.f2, nyq * 0.95) : 0, gl = t + Math.min(l.dur, l.glide ?? l.dur);
            // modulators are made before the oscillator they bend
            let mod: OscillatorNode | null = null, depth: GainNode | null = null;
            if (l.fm && l.fm.index > 0 && l.fm.ratio > 0) {
                mod = ac.createOscillator(); depth = ac.createGain();
                mod.frequency.setValueAtTime(f * l.fm.ratio, t);
                if (f2) mod.frequency.exponentialRampToValueAtTime(f2 * l.fm.ratio, gl);
                depth.gain.setValueAtTime(f * l.fm.index, t);
                depth.gain.exponentialRampToValueAtTime(Math.max(0.01, f * l.fm.index * (l.fm.end ?? 0.1)), end);
                mod.connect(depth);
            }
            pitch = ac.createOscillator();
            if (l.vib && l.vib.cents > 0) lfo(l.vib.rate, l.vib.cents, pitch.detune);
            this.shape(ac, pitch, l.wave ?? 'sine');
            pitch.frequency.setValueAtTime(f, t);
            if (f2) pitch.frequency.exponentialRampToValueAtTime(f2, gl);
            if (mod && depth) { depth.connect(pitch.frequency); mod.start(t); mod.stop(stopAt); }
            src = pitch;
        }
        const g = ac.createGain();
        const a = Math.max(0.001, Math.min(l.attack ?? (l.noise ? 0.0015 : 0.004), l.dur * 0.8));
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vol, t + a);
        const hold = Math.max(a, Math.min(l.hold ?? a, l.dur - 0.01));
        if (hold > a) g.gain.setValueAtTime(vol, t + hold);
        g.gain.exponentialRampToValueAtTime(0.0001, end);
        src.connect(g);
        let tail: AudioNode = g;
        if (l.trem && l.trem.depth > 0) {
            const tg = ac.createGain(), d = Math.min(1, l.trem.depth);
            tg.gain.value = 1 - d / 2; lfo(l.trem.rate, d / 2, tg.gain);
            tail.connect(tg); tail = tg;
        }
        if (l.filter) {
            const fl = ac.createBiquadFilter(), clampF = (v: number) => Math.max(20, Math.min(nyq * 0.9, v));
            fl.type = l.filter.type; fl.Q.value = l.filter.q ?? 1;
            fl.frequency.setValueAtTime(clampF(l.filter.f), t);
            if (l.filter.to && l.filter.to > 0) fl.frequency.exponentialRampToValueAtTime(clampF(l.filter.to), t + Math.min(l.dur, l.filter.glide ?? l.dur));
            tail.connect(fl); tail = fl;
        }
        tail.connect(out);
        if (l.noise) (src as AudioBufferSourceNode).start(t, offset); else src.start(t);
        src.stop(stopAt);
        if (countVoice) this.gate.add(end);
    }

    // ---------- the raw recipes every game uses ----------

    /**
     * A tone: pitch f (gliding to f2), dur seconds, wave type, level vol, after delay seconds, and optionally placed in
     * the stereo field (pan -1 = left .. 1 = right) for a sound that comes from somewhere in the world. The scene picks
     * the instrument for each wave type; the pitch, glide and timing are always the ones asked for.
     */
    tone(f: number, dur: number, type: OscillatorType = 'sine', vol = 0.1, f2: number | null = null, delay = 0, pan?: number): void {
        if (!(vol > 0) || !(f > 0) || !(dur > 0)) return;
        const a = this.admit(`t${type}${Math.round(f)}:${Math.round(f2 ?? 0)}:${Math.round(dur * 100)}${placeKey(pan, vol)}`, 0.03, vol, delay);
        if (!a) return;
        let p = 1, v = vol * a.gain * loudnessComp(Math.max(f, f2 ?? 0));
        // the same blip again within a moment: nudge its pitch and level so a rapid run doesn't sound like a machine
        // (a placed sound keeps its level: how loud it is says how far away it is)
        if (a.repeat && delay === 0) { p = jitter(9, this.rand); if (pan === undefined) v *= 0.85 + this.rand() * 0.15; }
        // saws carry the most energy: level them with the rest
        if (type === 'sawtooth') v *= 0.85;
        const wave = type === 'square' || type === 'sawtooth' || type === 'triangle' ? type : 'sine';
        this.play(a.ac, this.prof.tone[wave]({ f: f * p, f2: f2 ? f2 * p : null, dur, vol: v, delay }, this.rand), 1, pan);
    }

    /**
     * A burst of noise centred on freq (q = how narrow), dur seconds, level vol, after delay seconds, and optionally
     * panned like tone(). The scene picks its grain (hiss, air, crumbs, crunch) but keeps the centre and length.
     */
    noise(dur: number, vol = 0.1, freq = 1000, q = 1, delay = 0, pan?: number): void {
        if (!(vol > 0) || !(dur > 0)) return;
        const a = this.admit(`n${Math.round(freq / 40)}:${Math.round(q * 10)}:${Math.round(dur * 100)}${placeKey(pan, vol)}`, 0.03, vol, delay);
        if (!a) return;
        // very high hiss is the harshest part of a noise burst: ease it a little
        const v = vol * a.gain * (freq > 3500 ? 0.8 : 1);
        this.play(a.ac, this.prof.noise({ dur, vol: v, freq, q, delay }, this.rand), 1, pan);
    }

    /**
     * Raw layers (audio-kit.ts), played exactly as described: no scene instrument re-voices them, so a recipe made of
     * filtered noise stays filtered noise (footsteps, rustles, splashes) instead of turning into the scene's mallet
     * or kalimba. They still go through the duplicate check, the voice cap, mute and the master chain; `dry` keeps
     * them out of the scene's room.
     */
    layers(ls: readonly Layer[], o: LayerOpts = {}): void {
        if (!ls.length) return;
        let top = 0, end = 0;
        for (const l of ls) { if (l.vol > top) top = l.vol; end = Math.max(end, (l.delay ?? 0) + l.dur); }
        if (!(top > 0) || !(end > 0)) return;
        const key = o.key ?? `L${ls.length}:${Math.round(top * 1e5)}:${Math.round(end * 100)}${placeKey(o.pan, top)}`;
        const a = this.admit(key, o.window ?? 0.03, top);
        if (!a) return;
        let bus: AudioNode = o.dry && this.dryBus ? this.dryBus : this.bus!;
        if ((o.lp && o.lp > 0) || (o.hall && o.hall > 0)) bus = this.group(a.ac, bus, o.lp, o.hall);
        this.play(a.ac, ls, a.gain, o.pan, bus, !o.free);
    }

    /** one sound's own way to the bus: through a lowpass (far away) and with a send to the hall */
    private group(ac: AudioContext, bus: AudioNode, lp?: number, hall?: number): AudioNode {
        try {
            const g = ac.createGain();
            let tail: AudioNode = g;
            if (lp && lp > 0 && lp < ac.sampleRate * 0.4) {
                const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(60, lp); f.Q.value = 0.5;
                g.connect(f); tail = f;
            }
            tail.connect(bus);
            const send = hall && hall > 0 ? this.hallSend(ac) : null;
            if (send) { const sg = ac.createGain(); sg.gain.value = Math.min(1, hall!); tail.connect(sg); sg.connect(send); }
            return g;
        } catch { return bus; }
    }

    /** where a sound's hall send goes (null on a low-end device, or if it can't be built) */
    private hallSend(ac: AudioContext): AudioNode | null {
        if (this.mix.lowEnd || !this.world) return null;
        try {
            if (!this.hallIn) {
                const [l, r] = roomImpulse(ac.sampleRate, HALL);
                const buf = ac.createBuffer(2, l.length, ac.sampleRate);
                buf.getChannelData(0).set(l); buf.getChannelData(1).set(r);
                const conv = ac.createConvolver(); conv.buffer = buf;
                const tone = ac.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 5200;
                const wet = ac.createGain(); wet.gain.value = 0.5;
                const inp = ac.createGain();
                inp.connect(tone); tone.connect(conv); conv.connect(wet); wet.connect(this.world);
                this.hallIn = inp;
            }
            if (!this.hallBus) { this.hallBus = ac.createGain(); this.hallBus.connect(this.hallIn); }
            return this.hallBus;
        } catch { return null; }
    }

    // ---------- the shared sounds (each scene makes its own) ----------

    private cue(name: CueName, window: number, vol: number): void {
        const a = this.admit(name, window, vol); if (!a) return;
        if (name === 'win' || name === 'die' || name === 'horn') this.music.duck(a.ac.currentTime, name === 'win' ? 1.4 : 0.55);
        const foot = name === 'step' ? (this.foot = this.foot ? 0 : 1) : 0;
        const p = this.prof;
        this.play(a.ac, p.cues[name](cueCtx(p, this.rand, a.repeat, foot)), a.gain);
    }

    /** a footstep on whatever the scene's floor is (left and right feet a touch apart) */
    step(): void { this.cue('step', 0.06, 0.03); }
    /** a jump */
    jump(): void { this.cue('jump', 0.08, 0.05); }
    /** landing */
    land(): void { this.cue('land', 0.06, 0.06); }
    /** a button or a small action: the scene's most tactile little sound */
    click(): void { this.cue('click', 0.03, 0.03); }
    /** something good and small (in the menus: a page flick) */
    pop(): void { this.cue('pop', 0.025, 0.05); }
    /** knocked out */
    die(): void { this.cue('die', 0.3, 0.05); }
    /** appearing */
    spawn(): void { this.cue('spawn', 0.15, 0.05); }
    /** a win */
    win(): void { this.cue('win', 0.6, 0.08); }
    /** a horn (rounds start with it too) */
    horn(): void { this.cue('horn', 0.18, 0.06); }
    /** a door */
    door(): void { this.cue('door', 0.1, 0.05); }


    /**
     * The engine of whatever you're driving, called every frame (on = false fades it out and stops it).
     * A car runs through four gears: the revs climb with the speed, drop on each shift, and it gets louder and rougher
     * when you're on the throttle. A kart is one buzzy gear; a plane is a propeller drone that follows its throttle.
     * Without `throttle` the load is guessed from how fast the speed is climbing.
     */
    engine(on: boolean, speed: number, opts: EngineOpts = {}): void {
        const ac = this.ac; if (!ac || !this.world) return;
        const kind = opts.kind ?? 'car';
        if (this.eng && (!on || this.eng.kind !== kind)) this.stopEngine(on ? 0.05 : 0.15);
        if (!on) return;
        if (!this.eng) this.eng = this.buildEngine(ac, this.world, kind);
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
        this.music.dispose();
        try { if (this.ac) quiet(this.ac.close()); } catch { /* already closed */ }
        this.ac = null; this.out = null; this.world = null; this.sfx = null; this.bus = null; this.dryBus = null; this.hallIn = null; this.hallBus = null; this.eng = null; this.waves = {}; this.nbufs = {}; this.gate.reset();
        this.tilt = null; this.wetFrom = null; this.rooms.clear();
        this.retired = []; this.pending = null;
    }
}
