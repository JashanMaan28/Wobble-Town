// The casino's sounds, made with the engine's synth: cards, chips, the wheel, wins and losses.

import type { Sound } from '../../engine/sound';

export type CasinoSound = 'deal' | 'flip' | 'chip' | 'chips' | 'win' | 'bigwin' | 'lose' | 'push' | 'turn' | 'tick' | 'ball' | 'click' | 'coin' | 'jackpot' | 'reel' | 'stop';

export function casinoSound(S: Sound, k: CasinoSound): void {
    switch (k) {
        case 'deal': S.noise(0.07, 0.06, 2600, 1.3); S.noise(0.05, 0.04, 1900, 1.5, 0.05); break;
        case 'flip': S.noise(0.05, 0.06, 3400, 2); break;
        case 'chip': case 'chips': {
            const impacts = k === 'chip' ? [0] : [0, 0.036, 0.095, 0.121, 0.183];
            impacts.forEach((delay, index) => {
                S.noise(0.034, 0.065, 1960 + index * 107, 1.4, delay);
                S.tone(1020 - index * 39, 0.041, 'sine', 0.026, 910, delay);
            });
            break;
        }
        case 'win': S.tone(349, 0.26, 'triangle', 0.035); S.tone(523, 0.3, 'sine', 0.04, null, 0.065); break;
        case 'bigwin': S.win(); break;
        case 'lose': S.tone(330, 0.28, 'triangle', 0.05, 200); break;
        case 'push': S.tone(600, 0.12, 'sine', 0.05); S.tone(600, 0.12, 'sine', 0.04, null, 0.14); break;
        case 'turn': S.tone(880, 0.12, 'sine', 0.05, 1320); break;
        case 'tick': S.noise(0.026, 0.043, 1360, 3); break;
        case 'ball': S.noise(0.04, 0.04, 2300, 1); S.tone(690, 0.042, 'sine', 0.027, 460); break;
        case 'click': S.noise(0.038, 0.05, 760, 1.6); break;
        case 'coin': S.tone(1046, 0.12, 'sine', 0.028); S.tone(1568, 0.19, 'sine', 0.018, null, 0.04); break;
        case 'jackpot': S.win(); S.noise(0.42, 0.045, 1100, 0.7, 0.18); break;
        case 'reel': S.noise(0.05, 0.03, 1400, 2); break;
        case 'stop': S.tone(220, 0.08, 'square', 0.05, 140); S.noise(0.06, 0.06, 700, 1); break;
    }
}
