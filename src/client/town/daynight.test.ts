// The sun's shadow stays put on the ground as you walk: its centre is snapped to the shadow map's texel grid.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { keyDir, snapToTexels } from './daynight';

function sunAt(min: number, size: number) {
    const sun = new THREE.DirectionalLight();
    Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70 });
    sun.shadow.mapSize.set(size, size);
    return { sun, kd: keyDir(min, new THREE.Vector3()), texel: 140 / size };
}

/** where the shadow map's texel grid lands in the world, seen from the sun (the light space the shadow camera uses) */
function gridOffset(focus: THREE.Vector3, kd: THREE.Vector3, sun: THREE.DirectionalLight): [number, number] {
    const at = snapToTexels(focus, kd, sun.shadow, new THREE.Vector3());
    const cam = new THREE.OrthographicCamera(-70, 70, 70, -70, 1, 400);
    cam.position.copy(at).addScaledVector(kd, 150); cam.lookAt(at); cam.updateMatrixWorld();
    // a fixed point on the ground, in the shadow camera's view: its fraction of a texel must not change as you walk
    const p = new THREE.Vector3(3.3, 0, -7.1).applyMatrix4(cam.matrixWorldInverse);
    return [p.x, p.y];
}

describe('the sun shadow', () => {
    for (const [min, size] of [[9 * 60, 2048], [15 * 60, 4096], [12 * 60, 1024]] as const) {
        it(`keeps its texels still on the ground as you walk (${min / 60}:00, ${size})`, () => {
            const { sun, kd, texel } = sunAt(min, size);
            const frac = (v: number) => ((v / texel) % 1 + 1) % 1;
            const [x0, y0] = gridOffset(new THREE.Vector3(0, 0, 0), kd, sun);
            for (const f of [[0.013, 0, 0.02], [1.7, 0, -3.21], [-12.345, 0.5, 6.789], [40.1, 2, 33.3]] as const) {
                const [x, y] = gridOffset(new THREE.Vector3(...f), kd, sun);
                const d = (a: number, b: number) => { const k = Math.abs(frac(a) - frac(b)); return Math.min(k, 1 - k); };
                expect(d(x, x0)).toBeLessThan(1e-3);
                expect(d(y, y0)).toBeLessThan(1e-3);
            }
        });
    }

    it('stays within half a texel of you across the light', () => {
        const { sun, kd, texel } = sunAt(14 * 60, 2048);
        for (let i = 0; i < 50; i++) {
            const f = new THREE.Vector3(Math.sin(i) * 90, (i % 5) * 0.5, Math.cos(i * 1.3) * 90);
            const at = snapToTexels(f, kd, sun.shadow, new THREE.Vector3());
            const off = at.clone().sub(f);
            // only across the light: nothing along it
            expect(Math.abs(off.dot(kd))).toBeLessThan(1e-6);
            expect(off.length()).toBeLessThanOrEqual(texel * Math.SQRT1_2 + 1e-6);
        }
    });
});
