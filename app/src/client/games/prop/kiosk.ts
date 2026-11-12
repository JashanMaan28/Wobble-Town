// The props on the Prop Hunt stall in town: a crate, barrels, a lamp, cones, a plant, a teddy and a duck, some of
// them with googly eyes. Loaded after the town is up (def.ts), so the prop meshes aren't in the main bundle.

import * as THREE from 'three';
import type { TownBuildContext } from '../../town/town';
import { ext } from './geom';
import { propMesh, propTypes, typeIndex } from './props';

export function buildKiosk(c: TownBuildContext, cx: number, cz: number): void {
    const types = propTypes();
    const eyeW = c.lib.own(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 })), eyeB = c.lib.own(new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.3 }));
    const wg = c.lib.own(new THREE.SphereGeometry(0.42, 14, 10)), bg = c.lib.own(new THREE.SphereGeometry(0.2, 10, 8));
    const show = (id: string, x: number, y: number, z: number, yaw: number, eyes: number) => {
        const t = typeIndex(id), T = types[t]!, m = propMesh(t); m.position.set(cx + x, y, cz + z); m.rotation.y = yaw;
        const [hx, hz] = ext(T, yaw, 1); c.world.solid(cx + x - hx, y, cz + z - hz, cx + x + hx, y + T.h, cz + z + hz, null);
        if (eyes) for (const s of [-1, 1]) {
            const w = new THREE.Mesh(wg, eyeW), b = new THREE.Mesh(bg, eyeB);
            w.position.set(s * 0.6, T.h * eyes, T.d / 2 + 0.05); b.position.set(s * 0.6 + 0.06, T.h * eyes - 0.08, T.d / 2 + 0.38); m.add(w); m.add(b);
        }
        c.addMesh(m);
    };
    show('crate', -6, 0, -3, 0, 0.62); show('crate', -6, 4, -3, 0.25, 0); show('barrel', 6, 0, -4, 0, 0); show('barrel', 8.6, 0, -2.2, 0, 0.7);
    show('lamp', -9, 0, 5, 0, 0); show('cone', -4, 0, 7, 0.3, 0); show('cone', 4, 0, 7, -0.4, 0.55); show('plant', 9, 0, 5, 1, 0); show('teddy', 0, 0, -5, 0, 0); show('duck', 2.6, 0, -6, -0.3, 0);
}
