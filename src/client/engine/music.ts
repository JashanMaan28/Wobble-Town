import { isGameId } from '../../shared/games';
import type { Layer } from './audio-kit';
import { hz, kartBeat, matchBeat, themes } from './score';
import type { Sound } from './sound';

const BEAT = 60 / 68;
const chords = [
    [50, 57, 61, 66], [49, 57, 59, 64], [47, 54, 57, 62], [43, 54, 59, 62],
    [40, 55, 59, 66], [45, 55, 59, 64], [50, 54, 61, 64], [50, 57, 59, 66],
    [43, 54, 59, 62], [45, 52, 59, 61], [42, 52, 57, 61], [47, 54, 57, 62],
    [40, 55, 59, 62], [43, 54, 57, 62], [45, 52, 55, 62], [45, 52, 59, 61],
] as const;

const phrases = [
    [0, 76, 74, 0], [73, 0, 0, 69], [71, 0, 74, 73], [71, 0, 0, 0],
    [0, 67, 69, 71], [0, 69, 0, 64], [66, 0, 0, 0], [],
    [71, 0, 74, 78], [76, 0, 73, 0], [69, 0, 0, 66], [0, 71, 0, 69],
    [67, 0, 66, 64], [62, 0, 0, 0], [0, 64, 69, 0], [],
    [66, 0, 69, 0], [71, 73, 0, 0], [74, 0, 0, 78], [0, 76, 74, 0],
    [71, 0, 67, 0], [69, 0, 0, 0], [], [0, 0, 66, 69],
    [74, 0, 0, 71], [0, 73, 76, 0], [78, 0, 76, 73], [74, 0, 0, 0],
    [0, 71, 69, 67], [66, 0, 62, 0], [64, 0, 0, 0], [],
];

export class Soundtrack {
    raceTempo = 0;
    private track = '';
    private bus?: GainNode;
    private fading?: { bus: GainNode; until: number };
    private keys?: PeriodicWave;
    private level = 0;
    private next = 0;
    private beat = 0;
    private townBeat = 0;
    private duckUntil = 0;

    constructor(private sound: Sound, private play: (context: AudioContext, layers: Layer[], bus: GainNode) => void) {}

    duck(now: number, duration: number): void {
        this.duckUntil = Math.max(this.duckUntil, now + duration);
    }

    update(volume: number): void {
        const { context, output, scene } = this.sound;
        if (!this.sound.wanted || !context || !output || context.state !== 'running') return;
        const now = context.currentTime;
        const track = volume <= 0 || (scene === 'kart' && !this.raceTempo) ? '' : isGameId(scene) ? scene : 'town';
        if (this.fading && now >= this.fading.until) {
            this.fading.bus.disconnect();
            this.fading = undefined;
        }
        if (track !== this.track) {
            if (this.bus) {
                this.fading?.bus.disconnect();
                this.bus.gain.setTargetAtTime(0, now, 0.065);
                this.fading = { bus: this.bus, until: now + 0.52 };
                this.bus = undefined;
            }
            this.track = track;
            if (track === 'town') this.townBeat -= this.townBeat % 4;
            this.level = 0;
            this.next = now + 0.035;
            this.beat = 0;
        }
        if (!track) return;
        if (!this.bus) {
            this.bus = context.createGain();
            this.bus.gain.value = 0;
            this.bus.connect(output);
        }
        const theme = track !== 'town' && track !== 'kart' ? themes[track] : null;
        const level = volume * (theme?.level ?? (scene === 'town' ? 0.8 : 1)) * (now < this.duckUntil ? 0.28 : 1);
        if (level !== this.level) {
            this.bus.gain.setTargetAtTime(level, now, level < this.level ? 0.032 : 0.18);
            this.level = level;
        }
        if (this.next < now) this.next = now + 0.035;
        if (this.next > now + 0.24) return;
        if (track === 'town') {
            this.keys ??= context.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0.24, 0.09, 0.04, 0.015]));
            this.town(context);
            this.townBeat = (this.townBeat + 1) % (phrases.length * 4);
            this.next += BEAT;
        } else {
            const tempo = theme?.bpm ?? this.raceTempo;
            const layers = theme ? matchBeat(theme, this.beat) : kartBeat(this.beat, tempo);
            for (const layer of layers) layer.delay = (layer.delay ?? 0) + this.next - now;
            if (layers.length) this.play(context, layers, this.bus);
            this.beat = (this.beat + 1) % 128;
            this.next += 60 / tempo;
        }
    }

    private town(context: AudioContext): void {
        const bar = Math.floor(this.townBeat / 4), pulse = this.townBeat % 4;
        const chord = chords[bar % chords.length]!;
        if (pulse === 0) {
            chord.forEach((pitch, index) => this.note(context, pitch, this.next + index * 0.085, index ? 0.005 : 0.009, 0.48, 4.8, [0, -0.36, 0.28, -0.14][index]));
        }
        const melody = phrases[bar]![pulse];
        if (melody) {
            const time = this.next + (pulse % 2 ? 0.058 : 0.018);
            this.note(context, melody, time, pulse ? 0.012 : 0.015, 0.032, 2.8, 0.12);
            this.note(context, melody, time + BEAT * 0.75, 0.0024, 0.085, 1.9, -0.4);
        } else if (pulse === 2 && bar % 4 !== 3) {
            this.note(context, chord[1] + 12, this.next + 0.06, 0.007, 0.06, 2.5, -0.2);
        }
    }

    private note(context: AudioContext, pitch: number, start: number, peak: number, attack: number, duration: number, pan: number): void {
        const voice = context.createOscillator(), envelope = context.createGain();
        if (attack < 0.1 && this.keys) voice.setPeriodicWave(this.keys);
        voice.frequency.value = hz(pitch);
        envelope.gain.setValueAtTime(0, start);
        const amplitude = peak * 2.5;
        envelope.gain.linearRampToValueAtTime(amplitude, start + attack);
        envelope.gain.exponentialRampToValueAtTime(amplitude * 0.001, start + duration);
        voice.connect(envelope);
        if (pan && context.createStereoPanner) {
            const position = context.createStereoPanner();
            position.pan.value = pan;
            envelope.connect(position).connect(this.bus!);
        } else envelope.connect(this.bus!);
        voice.start(start);
        voice.stop(start + duration);
    }

    dispose(): void {
        this.bus?.disconnect();
        this.fading?.bus.disconnect();
        this.fading = undefined;
        this.bus = undefined;
        this.keys = undefined;
        this.track = '';
        this.raceTempo = this.duckUntil = this.townBeat = 0;
    }
}
