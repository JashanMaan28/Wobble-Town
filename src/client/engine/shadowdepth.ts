// The shadow pass draws every caster with one shared depth material. three.js keeps one compiled program per material,
// so when that material goes from a plain mesh to an instanced one (or to one with per-instance colours) it works the
// program out again: its parameters, its cache key, the lookup. That costs as much as a few dozen draws, and the town's
// casters (houses, then a row of instanced trees, then a lamp, then instanced fences...) switch like that about twenty
// times a frame. So an instanced mesh gets its own shared depth material, one for each kind, and three's own is left to
// the plain meshes: no switch at all. A mesh three would give a depth material of its own anyway (cut-out leaves, a
// displacement map, clipping) keeps that, and one given a customDepthMaterial keeps that.

import * as THREE from 'three';

const plain = new THREE.MeshDepthMaterial(), coloured = new THREE.MeshDepthMaterial();
const given = new WeakMap<THREE.InstancedMesh, THREE.Material>();

/** would three's shadow pass give this material a depth material of its own (see WebGLShadowMap.getDepthMaterial)? */
function special(m: THREE.Material): boolean {
    const s = m as THREE.MeshStandardMaterial;
    return (m.clipShadows && (m.clippingPlanes?.length ?? 0) > 0) || (!!s.displacementMap && s.displacementScale !== 0)
        || ((!!s.alphaMap || !!s.map) && m.alphaTest > 0) || m.alphaToCoverage;
}

let installed = false;

/** once per page, before the first shadow is drawn */
export function installInstancedShadowDepth(): void {
    if (installed) return;
    installed = true;
    Object.defineProperty(THREE.InstancedMesh.prototype, 'customDepthMaterial', {
        configurable: true,
        get(this: THREE.InstancedMesh): THREE.Material | undefined {
            const own = given.get(this);
            if (own) return own;
            const m = this.material;
            if (Array.isArray(m) ? m.some(special) : special(m)) return undefined;
            return this.instanceColor ? coloured : plain;
        },
        set(this: THREE.InstancedMesh, v: THREE.Material | undefined) {
            if (v) given.set(this, v); else given.delete(this);
        },
    });
}
