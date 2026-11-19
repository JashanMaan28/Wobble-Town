// Wobbly Smash's sounds on the engine's synth, the same notes as the old game.

import type { Sound } from '../../engine';
import type { SndKind } from './game';

export function smashSound(S: Sound, k: SndKind, p = 0): void {
    switch (k) {
        case 'whoosh': S.noise(0.18, 0.09, 1400, 0.8); break;
        case 'hit': S.noise(0.07, 0.25 + p * 0.15, 2600 + p * 1500, 2); S.tone(520 + p * 300, 0.08, 'triangle', 0.12, 320 + p * 300); if (p > 0.9) { S.tone(140, 0.25, 'sawtooth', 0.09, 60); S.noise(0.3, 0.15, 400, 0.6); } break;
        case 'set': S.tone(660, 0.12, 'sine', 0.12, 960); S.noise(0.05, 0.12, 3000, 2); break;
        case 'serve': S.noise(0.06, 0.2, 3200, 2); S.tone(700, 0.06, 'triangle', 0.09); break;
        case 'wall': S.noise(0.08, 0.17, 1200, 1.2); S.tone(240, 0.1, 'square', 0.04); break;
        case 'net': S.noise(0.18, 0.17, 500, 0.7); break;
        case 'land': S.noise(0.1, 0.25, 300, 0.8); S.tone(90, 0.12, 'sine', 0.15); break;
        case 'dash': S.noise(0.15, 0.11, 1200, 1); break;
        case 'charged': S.tone(880, 0.08, 'sine', 0.09); S.tone(1320, 0.12, 'sine', 0.08, null, 0.06); break;
        case 'beep': S.tone(523, 0.15, 'square', 0.06); break;
        case 'beepHi': S.tone(1046, 0.4, 'square', 0.06); break;
        case 'whistle': S.tone(2100, 0.35, 'sine', 0.1, 2180); S.tone(2160, 0.35, 'sine', 0.08); break;
        case 'cheer': S.noise(1.0, 0.11, 1100, 0.4); S.noise(0.8, 0.05, 2400, 0.5, 0.1); break;
        case 'cheerBig': S.noise(1.6, 0.16, 1100, 0.4); S.noise(1.3, 0.05, 2400, 0.5, 0.1); break;
        case 'groan': S.noise(0.8, 0.1, 400, 0.5); break;
        case 'freeze': for (let i = 0; i < 6; i++) S.tone(1500 + i * 260, 0.25, 'sine', 0.04, null, i * 0.04); S.noise(0.4, 0.08, 6000, 3); break;
        case 'blink': S.tone(400, 0.2, 'sine', 0.1, 1600); S.tone(1600, 0.2, 'sine', 0.06, 600, 0.05); break;
        case 'power': S.tone(220, 0.35, 'sawtooth', 0.06, 440); S.tone(330, 0.35, 'sawtooth', 0.05, 660); break;
        case 'tremor': S.tone(60, 0.9, 'sawtooth', 0.15, 30); S.noise(1.0, 0.3, 180, 0.6); break;
        case 'fanfare': [523, 659, 784, 1046].forEach((f, i) => S.tone(f, 0.25, 'triangle', 0.09, null, i * 0.11)); break;
    }
}
