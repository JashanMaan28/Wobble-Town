// Wobble Wings' sounds, the old game's tones and noise bursts, made with the engine's synth.

import type { Sound } from '../../engine';
import type { WingsSound } from './rules';

export function playSound(S: Sound, s: WingsSound | 'warn', mine: boolean, dist: number): void {
    switch (s) {
        case 'gun': if (dist < 500) S.noise(0.05, mine ? 0.07 : 0.03, 1800 + Math.random() * 500, 1.5); break;
        case 'missile': S.noise(0.6, 0.18, 700, 0.6); S.tone(300, 0.5, 'sawtooth', 0.06, 900); break;
        case 'flare': if (dist < 700) S.noise(0.4, 0.12, 2400, 0.8); break;
        case 'hit': S.tone(1400, 0.04, 'square', 0.03); break;
        case 'hurt': S.noise(0.08, 0.12, 400, 1); break;
        case 'lockTick': S.tone(800, 0.04, 'square', 0.03); break;
        case 'locked': S.tone(1200, 0.25, 'square', 0.05); break;
        case 'splash': S.tone(880, 0.12, 'triangle', 0.08); S.tone(1320, 0.18, 'triangle', 0.08, null, 0.1); break;
        case 'repair': S.tone(660, 0.2, 'triangle', 0.08, 990); break;
        case 'boost': S.tone(500, 0.25, 'sine', 0.08, 1400); break;
        case 'fight': S.tone(523, 0.15, 'square', 0.06); S.tone(1046, 0.4, 'square', 0.06, null, 0.15); break;
        case 'warn': S.tone(1500, 0.08, 'square', 0.05); break;
    }
}

/** an explosion: louder the closer it is (k = 1 right here, 0 at 900 m) */
export function boomSound(S: Sound, big: boolean, k: number): void {
    if (k <= 0.05) return;
    S.noise(big ? 1.6 : 0.6, (big ? 0.55 : 0.25) * k, 110, 0.6);
    S.tone(70, big ? 0.9 : 0.4, 'sawtooth', 0.25 * k, 35);
    S.noise(0.35, 0.4 * k, 900, 0.8);
}
