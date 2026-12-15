// The Festival Dash start and finish arch, modelled in Sculta (art/sculta/footrace.sculta -> public/town/footrace.glb).
// It loads on its own, apart from the town's other files (models.ts), the first time the town is built; until it
// lands a pair of plain posts and a bar stand in. Every node is merged into one geometry per material, so the whole
// arch is about ten draw calls, and each material name gets its look here in the festival colours (festival.css).

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const FOOTRACE_FILE = 'footrace.glb';

/** the arch's geometry by material name (node transforms applied, three.js Y-up), or null if it didn't load */
export type ArchParts = Map<string, THREE.BufferGeometry>;

let loading: Promise<ArchParts | null> | null = null;

/** load footrace.glb (once; later calls get the same promise). Never rejects: null if it couldn't be loaded. */
export function loadFootrace(base: string = (import.meta.env?.BASE_URL ?? '/') + 'town/'): Promise<ArchParts | null> {
    if (loading) return loading;
    loading = new GLTFLoader().loadAsync(base + FOOTRACE_FILE).then((g) => {
        g.scene.updateMatrixWorld(true);
        const byMat = new Map<string, THREE.BufferGeometry[]>();
        g.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material | undefined;
            const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
            geo.applyMatrix4(m.matrixWorld);
            for (const a of Object.keys(geo.attributes)) if (a !== 'position' && a !== 'normal') geo.deleteAttribute(a);
            if (!geo.getAttribute('normal')) geo.computeVertexNormals();
            const name = mat?.name ?? '';
            const list = byMat.get(name) ?? [];
            list.push(geo);
            byMat.set(name, list);
            m.geometry.dispose();
            mat?.dispose();
        });
        const parts: ArchParts = new Map();
        for (const [name, geos] of byMat) {
            const merged = geos.length === 1 ? geos[0]! : mergeGeometries(geos, false);
            if (geos.length > 1) for (const x of geos) x.dispose();
            if (merged) { merged.computeBoundingSphere(); parts.set(name, merged); }
        }
        return parts.size ? parts : null;
    }).catch((e: unknown) => { console.warn(`festival dash: ${FOOTRACE_FILE} didn't load`, e); return null; });
    return loading;
}

/** the look for each material name in footrace.glb */
export function archMaterial(name: string): THREE.MeshStandardMaterial {
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
    switch (name) {
        case 'inkteal': return std({ color: '#13586a', roughness: 0.3 });
        case 'cream': return std({ color: '#f5e4c8', roughness: 0.55 });
        case 'tangerine': return std({ color: '#ff8a2b', roughness: 0.4 });
        case 'gold': return std({ color: '#f0c25a', roughness: 0.26, metalness: 1 });
        case 'ink': return std({ color: '#161c24', roughness: 0.35 });
        case 'string': return std({ color: '#d8b98c', roughness: 0.95 });
        // pennants and balloons: the bunting's colours, a little glossy
        case 'coral': return std({ color: '#ff5a6e', roughness: 0.35, side: THREE.DoubleSide });
        case 'sun': return std({ color: '#ffd23f', roughness: 0.35, side: THREE.DoubleSide });
        case 'foam': return std({ color: '#5fd3b0', roughness: 0.35, side: THREE.DoubleSide });
        case 'sea': return std({ color: '#3fb6e8', roughness: 0.35, side: THREE.DoubleSide });
        default: return std({ color: '#f5e4c8', roughness: 0.6 });
    }
}
