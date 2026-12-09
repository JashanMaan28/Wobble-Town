// What moves in the casino, every frame: bulbs chasing round the sign and the canopy, the giant chip turning on the
// roof, the searchlights sweeping the sky at night, neon buzzing (and now and then flickering), the chandeliers
// turning, and the machines' screens and balls (machines.ts). Most of it only runs while you're near enough to see.

import * as THREE from 'three';
import type { CasinoLive } from './build';

const NEAR = 190;

export function animateCasino(L: CasinoLive, dt: number, t: number, cam: THREE.Vector3, dayK: number): void {
    const dx = cam.x - L.centre.x, dz = cam.z - L.centre.z, d2 = dx * dx + dz * dz;
    // the chip and the beams are seen from across town
    L.chip.rotation.y = t * 0.6;
    const night = 1 - dayK;
    for (const b of L.beams) {
        b.mat.opacity = 0.16 * night;
        b.m.visible = night > 0.02;
        const a = b.base + Math.sin(t * 0.23 + b.base) * 0.9;
        b.m.rotation.set(0.42 + Math.sin(t * 0.31 + b.base * 2) * 0.18, a, 0, 'YXZ');
    }
    if (d2 > NEAR * NEAR) return;
    // chasing bulbs: every third (or second) bulb lit, stepping along four times a second
    const step = Math.floor(t * 4);
    for (const s of L.bulbs) {
        const n = s.phase.length, gap = Math.max(...s.phase.slice(0, 4)) + 1;
        for (let i = 0; i < n; i++) s.m.setColorAt(i, (s.phase[i]! + step) % gap === 0 ? s.off : s.on);
        if (s.m.instanceColor) s.m.instanceColor.needsUpdate = true;
    }
    for (const nn of L.neon) {
        // a gentle hum, and a stutter for a moment every so often
        const k = Math.sin(t * 0.7 + nn.seed) > 0.985 && Math.sin(t * 40 + nn.seed) > 0 ? 0.35 : 0.93 + Math.sin(t * 9 + nn.seed) * 0.07;
        nn.mat.color.copy(nn.col).multiplyScalar(k);
    }
    for (const c of L.spin) c.rotation.y += dt * 0.08;
    const inside = d2 < 75 * 75;
    for (const l of L.lamps) l.visible = inside;
    L.machines.update(dt, t, inside);
}
