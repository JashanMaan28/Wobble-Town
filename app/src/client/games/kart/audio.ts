// Kart sounds on the engine's synth: boosts, item boxes, bumps, screeches, the countdown beeps, the
// race music (a 64-step chiptune loop that speeds up on the final lap) and the wind that rises with speed.

import type { Sound } from '../../engine/sound';

export class KartAudio {
    private timer: ReturnType<typeof setInterval> | 0 = 0;
    private next = 0;
    private step = 0;
    /** the final lap: the music goes faster */
    fast = false;
    private wind: { s: AudioBufferSourceNode; f: BiquadFilterNode; g: GainNode } | null = null;

    constructor(readonly s: Sound) {}

    boost(): void { this.s.noise(0.5, 0.12, 900, 0.6); this.s.tone(300, 0.4, 'sawtooth', 0.04, 900); }
    box(): void { [988, 1319, 1568].forEach((f, i) => this.s.tone(f, 0.1, 'square', 0.035, null, i * 0.05)); }
    tick(): void { this.s.tone(1200, 0.03, 'square', 0.02); }
    hit(): void { this.s.tone(500, 0.5, 'square', 0.05, 120); this.s.noise(0.3, 0.1, 700, 0.8); }
    bump(v = 1): void { this.s.noise(0.12, 0.14 * v, 260, 1); this.s.tone(110, 0.12, 'square', 0.05 * v, 60); }
    screech(tier: number): void { this.s.noise(0.13, 0.025, 2400 + tier * 600, 3); }
    beep(hi: boolean): void { this.s.tone(hi ? 1046 : 523, hi ? 0.5 : 0.25, 'square', 0.07); }
    shoot(): void { this.s.tone(700, 0.18, 'triangle', 0.06, 1400); }
    drop(): void { this.s.tone(200, 0.2, 'sine', 0.06, 90); }
    pop(): void { this.s.tone(1500, 0.15, 'sine', 0.06, 400); }
    tier(t: number): void { this.s.tone(500 + t * 280, 0.09, 'square', 0.045); }
    finalLap(): void { this.s.tone(880, 0.15, 'square', 0.06); this.s.tone(1175, 0.3, 'square', 0.06, null, 0.15); }

    // ---------- music ----------
    // The old game scheduled notes on the audio clock. The engine's synth only takes "play this in d seconds",
    // so the same scheduling runs on performance.now(), which keeps pace with the audio clock.
    startMusic(): void {
        if (this.timer || !this.s.ready) return;
        this.next = performance.now() / 1000 + 0.1; this.step = 0;
        this.timer = setInterval(() => this.pump(), 40);
    }
    stopMusic(): void { if (this.timer) clearInterval(this.timer); this.timer = 0; this.fast = false; }
    get playing(): boolean { return !!this.timer; }

    private pump(): void {
        if (!this.s.ready) return;
        const now = performance.now() / 1000, spb = 60 / (this.fast ? 156 : 142) / 4;
        if (this.next < now) this.next = now + 0.02;
        while (this.next < now + 0.12) { this.note(this.step, this.next - now); this.step = (this.step + 1) % 64; this.next += spb; }
    }

    private note(st: number, d: number): void {
        const S = this.s, i = st & 15, bar = (st >> 4) & 3, r = [110, 87.31, 130.81, 98][bar], third = bar === 0 ? 1.1892 : 1.2599;
        if (i % 4 === 0) S.tone(140, 0.12, 'sine', 0.12, 45, d);
        if (i === 4 || i === 12) S.noise(0.12, 0.05, 1800, 0.8, d);
        if (i % 2 === 1) S.noise(0.03, 0.018, 8000, 1, d);
        if ([0, 3, 6, 8, 10, 11, 14].includes(i)) S.tone(r, 0.14, 'square', 0.032, null, d);
        const arp = [1, 1.4983, 2, 2 * third, 3, 2 * third, 2, 1.4983];
        if (i % 2 === 0) S.tone(r * 2 * arp[(i >> 1) & 7], 0.11, 'triangle', 0.022, null, d);
        if (i === 0 || i === 8) S.tone(r * 4 * (i === 8 ? third : 1), 0.45, 'sawtooth', 0.01, null, d);
    }

    // ---------- wind ----------
    // A looping filtered noise that follows the speed. The engine's synth has no looping sound, so this reaches
    // its audio context directly (it's private there; if that ever changes the wind is just silent).
    windSet(level: number): void {
        const inner = this.s as unknown as { ac?: AudioContext | null; out?: GainNode | null };
        const ac = inner.ac, out = inner.out;
        if (!ac || !out) return;
        if (!this.wind && level > 0) {
            try {
                const n = ac.sampleRate, buf = ac.createBuffer(1, n, n), d = buf.getChannelData(0);
                for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
                const s = ac.createBufferSource(); s.buffer = buf; s.loop = true;
                const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.6; const g = ac.createGain(); g.gain.value = 0;
                s.connect(f); f.connect(g); g.connect(out); s.start(); this.wind = { s, f, g };
            } catch { return; }
        }
        if (this.wind) { const t = ac.currentTime; this.wind.g.gain.setTargetAtTime(level * 0.09, t, 0.15); this.wind.f.frequency.setTargetAtTime(400 + level * 1600, t, 0.15); }
    }

    dispose(): void {
        this.stopMusic();
        if (this.wind) { try { this.wind.s.stop(); this.wind.g.disconnect(); } catch { /* already gone */ } this.wind = null; }
        this.s.engine(false, 0);
    }
}
