// Strike's sounds: the old game's recipes (tones and filtered noise). `vol` already has the distance in it.

import type { Sound } from '../../engine/sound';
import type { SndKind } from './model';
import { WEAPONS } from './weapons';

export function strikeSound(S: Sound, kind: SndKind, vol = 1, wid?: string): void {
    if (!S.ready) return;
    const v = vol;
    switch (kind) {
        case 'gun': {
            const w = (wid && WEAPONS[wid]) || WEAPONS.pip!;
            if (w.silent) { S.noise(0.06, 0.07 * v, 4200, 1.6); S.tone(300, 0.04, 'square', 0.02 * v, 120); return; }
            switch (w.cls) {
                case 'side': S.noise(0.09, 0.13 * v, 2300, 1.2); S.tone(190, 0.06, 'square', 0.045 * v, 70); break;
                case 'smg': S.noise(0.06, 0.1 * v, 2700, 1.4); S.tone(230, 0.04, 'square', 0.035 * v, 90); break;
                case 'shot': S.noise(0.28, 0.24 * v, 850, 0.6); S.tone(70, 0.2, 'sine', 0.13 * v, 35); break;
                case 'snip': S.noise(0.45, 0.28 * v, 1100, 0.5); S.tone(62, 0.38, 'sine', 0.17 * v, 28); break;
                case 'heavy': S.noise(0.07, 0.12 * v, 1700, 1.1); S.tone(120, 0.05, 'sawtooth', 0.04 * v, 60); break;
                default: S.noise(0.12, 0.17 * v, 1500, 0.9); S.tone(110, 0.1, 'sawtooth', 0.06 * v, 40);
            }
            break;
        }
        case 'swing': S.noise(0.15, 0.08 * v, 1800, 0.8); S.tone(500, 0.15, 'sine', 0.04 * v, 1300); break;
        case 'hitHead': S.tone(2100, 0.06, 'square', 0.05); S.noise(0.05, 0.06, 5000, 2); break;
        case 'hitTick': S.tone(1250, 0.05, 'square', 0.04); break;
        case 'killDing': S.tone(880, 0.08, 'square', 0.05); S.tone(1320, 0.14, 'square', 0.05, null, 0.07); break;
        case 'hurt': S.noise(0.12, 0.12, 380, 1); break;
        case 'reload': S.tone(480, 0.04, 'square', 0.03); S.tone(720, 0.04, 'square', 0.03, null, 0.3); break;
        case 'empty': S.tone(260, 0.03, 'square', 0.03); break;
        case 'boom': S.noise(0.8, 0.32 * v, 200, 0.5); S.tone(90, 0.55, 'sine', 0.22 * v, 38); break;
        case 'nadeBeep': S.tone(1500, 0.04, 'sine', 0.02); break;
        case 'fstep': S.noise(0.05, 0.07 * v, 600 + Math.random() * 300, 2); break;
        case 'coreBeep': S.tone(1320, 0.07, 'square', 0.035); break;
        case 'coreBeepHi': S.tone(1760, 0.07, 'square', 0.035); break;
        case 'buy': S.tone(660, 0.05, 'triangle', 0.05); S.tone(990, 0.07, 'triangle', 0.05, null, 0.05); break;
        case 'abil': S.tone(420, 0.18, 'triangle', 0.05 * v, 900); S.noise(0.12, 0.04 * v, 2000, 1); break;
        case 'flashPop': S.tone(2600, 0.25, 'sine', 0.06 * v, 900); S.noise(0.2, 0.1 * v, 3000, 0.8); break;
        case 'hornWin': [523, 659, 784].forEach((f, i) => S.tone(f, 0.22, 'triangle', 0.06, null, i * 0.09)); break;
        case 'hornLose': [392, 330, 262].forEach((f, i) => S.tone(f, 0.25, 'triangle', 0.06, null, i * 0.1)); break;
        case 'click': S.click(); break;
        case 'pop': S.pop(); break;
        case 'spawn': S.spawn(); break;
        case 'die': S.die(); break;
        case 'win': S.win(); break;
        case 'jump': S.jump(); break;
        case 'land': S.land(); break;
        case 'step': S.step(); break;
    }
}
