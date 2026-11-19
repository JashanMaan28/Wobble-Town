// Wobble Bluff's sounds, as the old game made them with the synth.

import type { Sound } from '../../engine/sound';

export type CardSound = 'card' | 'deal' | 'call' | 'flip' | 'good' | 'bad' | 'tick' | 'whistle' | 'splat' | 'safe' | 'turn' | 'win' | 'over';

export function playCardSound(S: Sound, k: CardSound): void {
    switch (k) {
        case 'card': S.noise(0.09, 0.07, 2600, 1.2); S.noise(0.06, 0.05, 1800, 1.5, 0.07); break;
        case 'deal': for (let i = 0; i < 6; i++) S.noise(0.05, 0.05, 2400 + i * 120, 1.5, i * 0.08); break;
        case 'call': S.tone(320, 0.22, 'sawtooth', 0.06, 640); S.tone(640, 0.25, 'square', 0.04, 320, 0.14); break;
        case 'flip': S.noise(0.05, 0.06, 3200, 2); break;
        case 'good': [660, 880, 1100].forEach((f, i) => S.tone(f, 0.14, 'triangle', 0.05, null, i * 0.07)); break;
        case 'bad': S.tone(330, 0.3, 'square', 0.04, 160); break;
        case 'tick': S.tone(1500, 0.025, 'square', 0.025); break;
        case 'whistle': S.tone(1500, 0.85, 'sine', 0.05, 260); break;
        case 'splat': S.noise(0.5, 0.3, 240, 0.6); S.tone(120, 0.4, 'square', 0.06, 45); S.noise(0.3, 0.15, 900, 0.8, 0.08); break;
        case 'safe': S.spawn(); break;
        case 'turn': S.tone(880, 0.12, 'sine', 0.05, 1320); break;
        case 'win': S.win(); break;
        case 'over': S.spawn(); break;
    }
}
