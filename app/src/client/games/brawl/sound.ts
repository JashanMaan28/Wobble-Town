// Brawl's sounds, made from tones and filtered noise like everything else (the old game's recipes).
// Farther from the camera = quieter.

import type * as THREE from 'three';
import { clamp } from '../../engine/math';
import type { Sound } from '../../engine/sound';
import type { SndKind } from './model';

export function brawlSound(S: Sound, kind: SndKind, camera: THREE.Camera, pos?: THREE.Vector3): void {
    if (!S.ready) return;
    const d = pos ? camera.position.distanceTo(pos) : 0, v = clamp(1.3 - d / 90, 0.2, 1);
    switch (kind) {
        case 'hit': S.noise(0.07, 0.15 * v, 2200, 1.2); S.tone(300, 0.08, 'square', 0.035 * v, 150); break;
        case 'heavy': S.noise(0.24, 0.28 * v, 500, 0.7); S.tone(160, 0.26, 'square', 0.07 * v, 45); break;
        case 'block': S.tone(1300, 0.08, 'triangle', 0.05 * v, 900); S.noise(0.05, 0.08 * v, 5000, 2); break;
        case 'swing': S.noise(0.08, 0.05 * v, 3200, 0.8); break;
        case 'ko': S.noise(1.0, 0.32 * v, 240, 0.5); S.tone(900, 0.75, 'sawtooth', 0.06 * v, 70); break;
        case 'fire': S.noise(0.35, 0.13 * v, 700, 0.6); break;
        case 'ice': S.tone(1700, 0.25, 'sine', 0.06 * v, 2600); S.noise(0.15, 0.06 * v, 6000, 3); break;
        case 'volt': S.noise(0.14, 0.15 * v, 4200, 1.5); S.tone(80, 0.18, 'sawtooth', 0.05 * v, 60); break;
        case 'wind': S.noise(0.45, 0.13 * v, 1300, 0.35); break;
        case 'shadow': S.tone(240, 0.35, 'sine', 0.08 * v, 70); S.noise(0.2, 0.05 * v, 400, 1); break;
        case 'earth': S.noise(0.35, 0.24 * v, 160, 0.6); S.tone(70, 0.3, 'sine', 0.1 * v, 40); break;
        case 'jump': S.tone(330, 0.12, 'triangle', 0.035 * v, 620); break;
        case 'dash': S.noise(0.13, 0.09 * v, 1800, 0.7); break;
        case 'ult': S.tone(180, 1.0, 'sawtooth', 0.06 * v, 900); S.noise(1.0, 0.16 * v, 900, 0.4); break;
        case 'beep': S.tone(660, 0.12, 'square', 0.05); break;
        case 'go': S.tone(990, 0.35, 'square', 0.06); break;
    }
}
