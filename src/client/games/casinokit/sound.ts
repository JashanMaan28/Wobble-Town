// The casino's sounds, made with the engine's synth: cards, chips, the wheel, wins and losses.

import type { Sound } from '../../engine/sound';

export type CasinoSound = 'deal' | 'flip' | 'chip' | 'chips' | 'win' | 'bigwin' | 'lose' | 'push' | 'turn' | 'tick' | 'ball' | 'click' | 'coin' | 'jackpot' | 'reel' | 'stop';

export function casinoSound(S: Sound, k: CasinoSound): void {
    switch (k) {
        case 'deal': S.noise(0.07, 0.06, 2600, 1.3); S.noise(0.05, 0.04, 1900, 1.5, 0.05); break;
        case 'flip': S.noise(0.05, 0.06, 3400, 2); break;
        case 'chip': S.tone(2100, 0.04, 'square', 0.025); S.tone(3200, 0.05, 'triangle', 0.03, null, 0.03); break;
        case 'chips': for (let i = 0; i < 5; i++) S.tone(2000 + (i % 3) * 600, 0.04, 'triangle', 0.025, null, i * 0.045); break;
        case 'win': [660, 880, 1100, 1320].forEach((f, i) => S.tone(f, 0.16, 'triangle', 0.06, null, i * 0.07)); break;
        case 'bigwin': S.win(); for (let i = 0; i < 10; i++) S.tone(1800 + (i % 4) * 300, 0.06, 'triangle', 0.03, null, 0.2 + i * 0.07); break;
        case 'lose': S.tone(330, 0.28, 'triangle', 0.05, 200); break;
        case 'push': S.tone(600, 0.12, 'sine', 0.05); S.tone(600, 0.12, 'sine', 0.04, null, 0.14); break;
        case 'turn': S.tone(880, 0.12, 'sine', 0.05, 1320); break;
        case 'tick': S.tone(1500, 0.025, 'square', 0.02); break;
        case 'ball': S.noise(0.04, 0.05, 4200, 3); S.tone(2600, 0.03, 'triangle', 0.02); break;
        case 'click': S.tone(1200, 0.03, 'square', 0.02); break;
        case 'coin': S.tone(1320, 0.08, 'square', 0.03); S.tone(1980, 0.18, 'square', 0.03, null, 0.07); break;
        case 'jackpot': S.win(); for (let i = 0; i < 24; i++) S.tone(1320 + (i % 2) * 660, 0.07, 'square', 0.025, null, 0.6 + i * 0.06); break;
        case 'reel': S.noise(0.05, 0.03, 1400, 2); break;
        case 'stop': S.tone(220, 0.08, 'square', 0.05, 140); S.noise(0.06, 0.06, 700, 1); break;
    }
}
