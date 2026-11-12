// Wobbly Soccer's sounds on the engine's synth: the old game's notes, one for one (its Sound object).

import type { Sound } from '../../engine';
import type { SndKind } from './fx';

export function soccerSound(S: Sound, k: SndKind, v = 0): void {
    switch (k) {
        case 'kick': { const p = Math.min(1, v / 12); S.tone(160, 0.12, 'sine', 0.15 + p * 0.35, 45); S.noise(0.05, 0.08 + p * 0.2, 2500, 0.8); break; }
        case 'bounce': { const p = Math.min(1, v / 12); S.tone(110, 0.09, 'sine', 0.04 + p * 0.18, 55); break; }
        case 'bump': S.tone(85, 0.12, 'sine', 0.18, 40); break;
        case 'jump': S.tone(200 + v * 120, 0.2 + v * 0.15, 'triangle', 0.08 + v * 0.06, 500 + v * 700); if (v > 0.95) S.noise(0.3, 0.12, 700, 0.7); break;
        case 'charged': S.tone(1320, 0.12, 'sine', 0.07); S.tone(1760, 0.16, 'sine', 0.06, null, 0.06); break;
        case 'beep': S.tone(523, 0.14, 'square', 0.05); break;
        case 'beepHi': S.tone(1046, 0.14, 'square', 0.05); break;
        case 'whistle': S.tone(2350, 0.14, 'sine', 0.12); S.tone(2350, 0.4, 'sine', 0.12, 2200, 0.17); break;
        case 'dig': S.noise(0.14 + v * 0.1, 0.25 + v * 0.1, 500, 0.8); S.tone(260 - v * 60, 0.14 + v * 0.08, 'triangle', 0.1, 620 + v * 500); break;
        case 'digFull': S.tone(660, 0.1, 'sine', 0.06); S.tone(880, 0.12, 'sine', 0.05, null, 0.05); break;
        case 'goal': [523, 659, 784, 1046].forEach((f, i) => S.tone(f, 0.25, 'square', 0.06, null, i * 0.09)); S.noise(1.6, 0.22, 1200, 0.5, 0.05); break;
        case 'fanfare': [523, 659, 784, 1046, 784, 1046].forEach((f, i) => S.tone(f, 0.32, 'triangle', 0.12, null, i * 0.13)); S.noise(2.2, 0.18, 1000, 0.5); break;
        case 'tapBlue': S.tone(560, 0.04, 'square', 0.03); break;
        case 'tapRed': S.tone(440, 0.04, 'square', 0.03); break;
        case 'duelWin': soccerSound(S, 'kick', 14); soccerSound(S, 'charged'); break;
    }
}
