// Prop Hunt's sounds: the old game's recipes, played through the shared Sound palette (so they share its voice cap,
// mute and hidden-tab handling, and festival tone) and placed in the world: quieter with distance and panned left or
// right of the camera, so a seeker can hear which way a taunt came from. Two identical sounds from different places
// (two hiders taunting at once, one on each side) both play: the palette tells them apart by where they come from.

import * as THREE from 'three';
import { clamp } from '../../engine/math';
import type { Sound } from '../../engine/sound';

/** how a sound is placed: its level (1 = right here) and pan (undefined = not placed, your own sounds) */
type Place = [vol: number, pan: number | undefined];

const RIGHT = new THREE.Vector3(), DIR = new THREE.Vector3();

export class PropSound {
    constructor(private S: Sound, private camera: THREE.Camera) {}

    /** where a sound plays; pos null = right here (your own sounds) */
    private at(pos: THREE.Vector3 | null): Place {
        if (!pos) return [1, undefined];
        const cam = this.camera.position, d = pos.distanceTo(cam), v = clamp(1 - d / 150, 0.07, 1);
        RIGHT.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
        const pan = d > 1e-6 ? DIR.copy(pos).sub(cam).normalize().dot(RIGHT) * 0.9 : 0;
        return [v, clamp(pan, -1, 1)];
    }

    private tone(f: number, dur: number, type: OscillatorType, vol: number, f2: number | null, delay: number, [v, pan]: Place): void {
        this.S.tone(f, dur, type, vol * v, f2, delay, pan);
    }

    private noise(dur: number, vol: number, freq: number, q: number, delay: number, [v, pan]: Place): void {
        this.S.noise(dur, vol * v, freq, q, delay, pan);
    }

    /** turning into a prop (or back) */
    poof(pos: THREE.Vector3 | null): void { const p = this.at(pos); this.tone(500, 0.12, 'sine', 0.06, 1400, 0, p); this.noise(0.15, 0.05, 1800, 0.8, 0, p); }

    /** a blaster shot; kind 1 = it hit a real prop, 2 = a hider */
    shot(from: THREE.Vector3 | null, to: THREE.Vector3, kind: number): void {
        const p = this.at(from); this.tone(1100, 0.09, 'triangle', 0.05, 380, 0, p); this.noise(0.07, 0.05, 2600, 1.4, 0, p);
        const p2 = this.at(to);
        if (kind === 1) this.tone(210, 0.12, 'square', 0.04, 120, 0.02, p2);
        if (kind === 2) this.tone(1300, 0.08, 'square', 0.05, 1700, 0.02, p2);
    }

    /** the aim locks on */
    lock(): void { this.tone(1500, 0.07, 'square', 0.035, 1900, 0.03, this.at(null)); }

    /** a hider was found */
    found(pos: THREE.Vector3 | null): void { const p = this.at(pos); [660, 880, 1320].forEach((f, k) => this.tone(f, 0.16, 'triangle', 0.06, null, k * 0.07, p)); }

    /** the seekers' shutter rolls */
    shutter(pos: THREE.Vector3): void { this.noise(0.9, 0.08, 300, 0.7, 0, this.at(pos)); }

    /** finding one (to the seeker) */
    ding(): void { const p = this.at(null); this.tone(880, 0.08, 'square', 0.05, null, 0, p); this.tone(1320, 0.14, 'square', 0.05, null, 0.07, p); }

    /** a taunt: five silly noises */
    taunt(s: number, pos: THREE.Vector3 | null): void {
        const p = this.at(pos), T = (f: number, d: number, ty: OscillatorType, vo: number, f2: number | null = null, dl = 0) => this.tone(f, d, ty, vo * 1.4, f2, dl, p);
        if (s === 0) { T(180, 0.45, 'sine', 0.12, 720); T(720, 0.25, 'sine', 0.06, 300, 0.42); }
        else if (s === 1) { for (let k = 0; k < 2; k++) { T(560, 0.13, 'sawtooth', 0.06, 380, k * 0.18); this.noise(0.1, 0.05, 900, 2, k * 0.18, p); } }
        else if (s === 2) { T(1200, 0.28, 'sine', 0.08, 2300); T(2300, 0.35, 'sine', 0.08, 900, 0.28); }
        else if (s === 3) { T(330, 0.32, 'square', 0.06); T(415, 0.32, 'square', 0.05); T(330, 0.32, 'square', 0.06, null, 0.38); T(415, 0.32, 'square', 0.05, null, 0.38); }
        else { for (let k = 0; k < 6; k++) T(k % 2 ? 1150 : 920, 0.07, 'triangle', 0.08, null, k * 0.08); }
    }
}
