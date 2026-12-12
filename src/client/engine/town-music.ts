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

export class TownMusic {
    private bus?: GainNode;
    private keys?: PeriodicWave;
    private level = 0;
    private next = 0;
    private beat = 0;
    private silentAt = 0;

    update(sound: Sound, volume: number): void {
        const context = sound.context, output = sound.output;
        if (!context || !output || context.state !== 'running') return;
        const now = context.currentTime;
        const level = volume * (sound.scene === 'town' ? 0.8 : sound.scene === 'title' || sound.scene === 'menu' ? 1 : 0);
        if (level !== this.level) {
            if (!this.bus) {
                this.bus = context.createGain();
                this.bus.gain.value = 0;
                this.bus.connect(output);
                this.keys = context.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0.24, 0.09, 0.04, 0.015]));
            }
            this.bus.gain.setTargetAtTime(level, now, level === 0 ? 0.07 : this.level === 0 ? 0.55 : 0.12);
            if (!level) this.silentAt = now + 0.6;
            this.level = level;
        }
        if (!level) {
            if (this.bus && now >= this.silentAt) this.dispose();
            return;
        }
        if (this.next < now) this.next = now + 0.035;
        if (this.next > now + 0.3) return;
        const bar = Math.floor(this.beat / 4), pulse = this.beat % 4;
        const chord = chords[bar % chords.length]!;
        if (pulse === 0) {
            chord.forEach((pitch, index) => this.note(context, pitch, this.next + index * 0.085, index ? 0.005 : 0.009, 0.48, 4.8));
        }
        const melody = phrases[bar]![pulse];
        if (melody) {
            const time = this.next + (pulse % 2 ? 0.058 : 0.018);
            this.note(context, melody, time, pulse ? 0.012 : 0.015, 0.032, 2.8);
            this.note(context, melody, time + BEAT * 0.75, 0.0024, 0.085, 1.9);
        } else if (pulse === 2 && bar % 4 !== 3) {
            this.note(context, chord[1] + 12, this.next + 0.06, 0.007, 0.06, 2.5);
        }
        this.beat = (this.beat + 1) % (phrases.length * 4);
        this.next += BEAT;
    }

    private note(context: AudioContext, pitch: number, start: number, peak: number, attack: number, duration: number): void {
        const voice = context.createOscillator(), envelope = context.createGain();
        if (attack < 0.1 && this.keys) voice.setPeriodicWave(this.keys);
        voice.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
        envelope.gain.setValueAtTime(0, start);
        const amplitude = peak * 2.5;
        envelope.gain.linearRampToValueAtTime(amplitude, start + attack);
        envelope.gain.exponentialRampToValueAtTime(amplitude * 0.001, start + duration);
        voice.connect(envelope).connect(this.bus!);
        voice.start(start);
        voice.stop(start + duration);
    }

    dispose(): void {
        this.bus?.disconnect();
        this.bus = undefined;
        this.keys = undefined;
        this.level = 0;
        this.next = 0;
        this.beat -= this.beat % 4;
    }
}
