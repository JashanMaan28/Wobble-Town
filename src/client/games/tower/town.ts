// The tower in the town: public/tower/town.glb (made in Sculta, art/sculta/tower/town/tower.sculta), fetched a moment
// after the town is up. def.ts puts a dark stand-in and the colliders there first; this swaps the model in.
// The model's parts are merged into one mesh per material (a dozen draw calls for the whole tower), nothing casts or
// takes shadows, and the glow is all emissive (the beacon pulses, on the GPU's own time: no per-frame work here).

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TownBuildContext } from '../../town/build';

/** how brightly each glowing material shines (the bloom picks these up) */
const GLOW: Record<string, number> = { neonred: 2.4, neonpurple: 2.2, doorglow: 2.6, redspill: 1.4, bolt: 2.8, beacon: 3 };

export function placeTower(c: TownBuildContext, x: number, z: number, standIn: THREE.Object3D): void {
    new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'tower/town.glb').then((g) => {
        g.scene.updateMatrixWorld(true);
        const byMat = new Map<string, { mat: THREE.MeshStandardMaterial; geos: THREE.BufferGeometry[] }>();
        g.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
            const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
            // keep only what every part has, so they merge
            for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k);
            const e = byMat.get(mat.name) ?? { mat, geos: [] };
            e.geos.push(geo.index ? geo.toNonIndexed() : geo);
            byMat.set(mat.name, e);
        });
        const root = new THREE.Group();
        root.name = 'wobble-tower';
        root.position.set(x, 0, z);
        for (const [name, e] of byMat) {
            const geo = mergeGeometries(e.geos, false);
            for (const gg of e.geos) gg.dispose();
            if (!geo) continue;
            const mat = c.lib.own(e.mat);
            const glow = GLOW[name];
            if (glow) { mat.emissiveIntensity = glow; mat.toneMapped = name === 'redspill'; }
            const mesh = new THREE.Mesh(c.lib.own(geo), mat);
            mesh.castShadow = false; mesh.receiveShadow = false;
            mesh.matrixAutoUpdate = false;
            if (name === 'beacon') pulse(mesh, mat);
            root.add(mesh);
        }
        root.updateMatrixWorld(true);
        c.addMesh(root);
        standIn.removeFromParent();
    }).catch(() => { /* the stand-in stays */ });
}

/** the beacon throbs like a slow heartbeat while it's drawn */
function pulse(mesh: THREE.Mesh, mat: THREE.MeshStandardMaterial): void {
    mesh.onBeforeRender = () => {
        const t = performance.now() / 1000, k = Math.max(0, Math.sin(t * 2.4)) ** 3;
        mat.emissiveIntensity = 1.4 + 3.2 * k;
    };
}
