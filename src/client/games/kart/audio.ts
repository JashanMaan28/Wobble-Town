// Kart sounds on the engine's synth: boosts, item boxes, bumps, screeches, the countdown beeps, the
// race music (a 64-step chiptune loop that speeds up on the final lap) and the wind that rises with speed.

import type { Sound, SoundLoop } from '../../engine/sound';

export class KartAudio {
    private wind: SoundLoop | null = null;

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
    finalLap(): void {
        if (this.s.music.raceTempo) this.s.music.raceTempo = 156;
        this.s.tone(880, 0.15, 'square', 0.06);
        this.s.tone(1175, 0.3, 'square', 0.06, null, 0.15);
    }
    startMusic(): void { this.s.music.raceTempo = 142; }
    stopMusic(): void { this.s.music.raceTempo = 0; }

    // ---------- wind ----------
    // A looping filtered noise that follows the speed, on the synth's public loop(): nothing until audio has
    // started (it tries again next frame), and muting or hiding the tab silences it with everything else.
    windSet(level: number): void {
        if (!this.wind) {
            if (!(level > 0)) return;
            this.wind = this.s.loop({ type: 'noise', filter: { type: 'bandpass', freq: 400 + level * 1600, q: 0.6 }, gain: level * 0.09 });
            return;
        }
        this.wind.set({ gain: Math.max(0, level) * 0.09, filterFreq: 400 + Math.max(0, level) * 1600 });
    }

    dispose(): void {
        this.stopMusic();
        this.wind?.stop(); this.wind = null;
        this.s.engine(false, 0);
    }
}
