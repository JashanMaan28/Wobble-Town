// Prop Hunt's sounds: tones and filtered noise like the rest of the game, quieter with distance and panned left or
// right of the camera, so a seeker can hear which way a taunt came from. The old game's recipes.

import * as THREE from 'three';
import { clamp } from '../../engine/math';
import type { Sound } from '../../engine/sound';

export class PropSound {
    constructor(private S: Sound, private camera: THREE.Camera) {}

    /** where a sound plays: [volume, the node to connect to]; pos null = right here (your own sounds) */
    private at(pos: THREE.Vector3 | null): [number, AudioNode | null] {
        const ac = this.S.context, out = this.S.output; if (!ac || !out) return [0, null];
        if (!pos) return [1, out];
        const cam = this.camera.position, d = pos.distanceTo(cam), v = clamp(1 - d / 150, 0.07, 1);
        const r = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion), dir = pos.clone().sub(cam).normalize();
        const pan = dir.dot(r) * 0.9;
        if (!pan || !ac.createStereoPanner) return [v, out];
        const n = ac.createStereoPanner(); n.pan.value = clamp(pan, -1, 1); n.connect(out);
        setTimeout(() => { try { n.disconnect(); } catch { /* gone */ } }, 2500);
        return [v, n];
    }

    private tone(f: number, dur: number, type: OscillatorType, vol: number, f2: number | null, delay: number, dest: AudioNode | null): void {
        const ac = this.S.context; if (!ac || !dest || vol <= 0) return;
        const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
        o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
    }

    private nbuf: AudioBuffer | null = null;
    private noise(dur: number, vol: number, freq: number, q: number, delay: number, dest: AudioNode | null): void {
        const ac = this.S.context; if (!ac || !dest || vol <= 0) return;
        if (!this.nbuf) { const n = ac.sampleRate; this.nbuf = ac.createBuffer(1, n, n); const d = this.nbuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
        const t = ac.currentTime + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
        s.buffer = this.nbuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        s.connect(f); f.connect(g); g.connect(dest); s.start(t); s.stop(t + dur + 0.05);
    }

    /** turning into a prop (or back) */
    poof(pos: THREE.Vector3 | null): void { const [v, o] = this.at(pos); this.tone(500, 0.12, 'sine', 0.06 * v, 1400, 0, o); this.noise(0.15, 0.05 * v, 1800, 0.8, 0, o); }

    /** a blaster shot; kind 1 = it hit a real prop, 2 = a hider */
    shot(from: THREE.Vector3 | null, to: THREE.Vector3, kind: number): void {
        const [v, out] = this.at(from); this.tone(1100, 0.09, 'triangle', 0.05 * v, 380, 0, out); this.noise(0.07, 0.05 * v, 2600, 1.4, 0, out);
        const [v2, o2] = this.at(to);
        if (kind === 1) this.tone(210, 0.12, 'square', 0.04 * v2, 120, 0.02, o2);
        if (kind === 2) this.tone(1300, 0.08, 'square', 0.05 * v2, 1700, 0.02, o2);
    }

    /** the aim locks on */
    lock(): void { const [, o] = this.at(null); this.tone(1500, 0.07, 'square', 0.035, 1900, 0.03, o); }

    /** a hider was found */
    found(pos: THREE.Vector3 | null): void { const [v, o] = this.at(pos); [660, 880, 1320].forEach((f, k) => this.tone(f, 0.16, 'triangle', 0.06 * v, null, k * 0.07, o)); }

    /** the staff room's shutter rolls */
    shutter(pos: THREE.Vector3): void { const [v, o] = this.at(pos); this.noise(0.9, 0.08 * v, 300, 0.7, 0, o); }

    /** finding one (to the seeker) */
    ding(): void { const [, o] = this.at(null); this.tone(880, 0.08, 'square', 0.05, null, 0, o); this.tone(1320, 0.14, 'square', 0.05, null, 0.07, o); }

    /** a taunt: five silly noises */
    taunt(s: number, pos: THREE.Vector3 | null): void {
        const [v, o] = this.at(pos), T = (f: number, d: number, ty: OscillatorType, vo: number, f2: number | null = null, dl = 0) => this.tone(f, d, ty, vo * v * 1.4, f2, dl, o);
        if (s === 0) { T(180, 0.45, 'sine', 0.12, 720); T(720, 0.25, 'sine', 0.06, 300, 0.42); }
        else if (s === 1) { for (let k = 0; k < 2; k++) { T(560, 0.13, 'sawtooth', 0.06, 380, k * 0.18); this.noise(0.1, 0.05 * v, 900, 2, k * 0.18, o); } }
        else if (s === 2) { T(1200, 0.28, 'sine', 0.08, 2300); T(2300, 0.35, 'sine', 0.08, 900, 0.28); }
        else if (s === 3) { T(330, 0.32, 'square', 0.06); T(415, 0.32, 'square', 0.05); T(330, 0.32, 'square', 0.06, null, 0.38); T(415, 0.32, 'square', 0.05, null, 0.38); }
        else { for (let k = 0; k < 6; k++) T(k % 2 ? 1150 : 920, 0.07, 'triangle', 0.08, null, k * 0.08); }
    }
}
