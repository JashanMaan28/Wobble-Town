// Godot's per-light specular amount (Light3D.light_specular: 0.5 unless set; 0 makes a purely diffuse light, as CAG's
// moon and the UI's cool rim are). three has no such setting, so the main page draws its lit models with its own
// copies of their materials whose shader scales each light's highlight by `light.userData.specular` (default 0.5),
// read in the order three's renderer lists the lights. The cached models the match uses keep their own materials.

import * as THREE from 'three';

const SPEC_DEFAULT = 0.5;
type Kind = 'Dir' | 'Spot' | 'Point';
const COUNT: Record<Kind, string> = { Dir: 'NUM_DIR_LIGHTS', Spot: 'NUM_SPOT_LIGHTS', Point: 'NUM_POINT_LIGHTS' };
const uniforms: Record<Kind, Map<number, { value: Float32Array }>> = { Dir: new Map(), Spot: new Map(), Point: new Map() };

function uniform(kind: Kind, n: number): { value: Float32Array } {
    let u = uniforms[kind].get(n);
    if (!u) { u = { value: new Float32Array(n).fill(SPEC_DEFAULT) }; uniforms[kind].set(n, u); }
    return u;
}

let key = '';
const found: THREE.Light[] = [];
/** the amounts for the scene about to be drawn (once per render call) */
function sync(r: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera): void {
    const k = `${r.info.render.frame}|${scene.uuid}|${camera.layers.mask}`;
    if (k === key) return;
    key = k;
    found.length = 0;
    scene.traverseVisible((o) => { if ((o as THREE.Light).isLight && o.layers.test(camera.layers)) found.push(o as THREE.Light); });
    // three's WebGLLights order: shadow-casting lights first, otherwise as found (Array.sort is stable)
    found.sort((a, b) => (b.castShadow ? 2 : 0) - (a.castShadow ? 2 : 0));
    const lists: Record<Kind, number[]> = { Dir: [], Spot: [], Point: [] };
    for (const l of found) {
        const v = typeof l.userData.specular === 'number' ? (l.userData.specular as number) : SPEC_DEFAULT;
        if ((l as THREE.DirectionalLight).isDirectionalLight) lists.Dir.push(v);
        else if ((l as THREE.SpotLight).isSpotLight) lists.Spot.push(v);
        else if ((l as THREE.PointLight).isPointLight) lists.Point.push(v);
    }
    for (const kind of ['Dir', 'Spot', 'Point'] as const) {
        for (const [n, u] of uniforms[kind]) for (let i = 0; i < n; i++) u.value[i] = lists[kind][i] ?? SPEC_DEFAULT;
    }
}

const CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

function patch(shader: THREE.WebGLProgramParametersWithUniforms): void {
    const p = shader as unknown as { numDirLights: number; numSpotLights: number; numPointLights: number };
    const n: Record<Kind, number> = { Dir: p.numDirLights, Spot: p.numSpotLights, Point: p.numPointLights };
    let decl = '';
    let loops = THREE.ShaderChunk.lights_fragment_begin;
    for (const kind of ['Point', 'Spot', 'Dir'] as const) {
        if (!(n[kind] > 0)) continue;
        shader.uniforms[`godotSpec${kind}`] = uniform(kind, n[kind]);
        decl += `uniform float godotSpec${kind}[ ${COUNT[kind]} ];\n`;
        const loop = loops.indexOf(`for ( int i = 0; i < ${COUNT[kind]}; i ++ )`);
        const at = loop < 0 ? -1 : loops.indexOf(CALL, loop);
        if (at < 0) continue;
        loops = loops.slice(0, at)
            + `{ vec3 godotSpec = reflectedLight.directSpecular; ${CALL} reflectedLight.directSpecular = godotSpec + ( reflectedLight.directSpecular - godotSpec ) * godotSpec${kind}[ i ]; }`
            + loops.slice(at + CALL.length);
    }
    if (!decl) return;
    shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${decl}void main() {`)
        .replace('#include <lights_fragment_begin>', loops);
}

/** a copy of a lit material that honours each light's specular amount (other materials come back as they are) */
function variant(m: THREE.Material): THREE.Material {
    if (!(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return m;
    const c = m.clone();
    c.onBeforeCompile = (shader, r) => {
        m.onBeforeCompile(shader, r); // the original's own patches (Godot's spot cone, triplanar ground)
        patch(shader);
    };
    c.customProgramCacheKey = () => m.customProgramCacheKey() + '|godotSpec';
    c.onBeforeRender = (r, scene, camera) => sync(r, scene, camera);
    return c;
}

/**
 * Swap every lit material under `roots` for its specular-aware copy (one copy per original). Returns old → new, so
 * code that kept a material (a button's glow) can follow it.
 */
export function useLightSpecular(roots: THREE.Object3D[], done = new Map<THREE.Material, THREE.Material>()): Map<THREE.Material, THREE.Material> {
    const swap = (m: THREE.Material): THREE.Material => {
        if (m.userData.godotSpec) return m;
        let v = done.get(m);
        if (!v) {
            v = variant(m);
            v.userData.godotSpec = true;
            done.set(m, v);
        }
        return v;
    };
    for (const root of roots) {
        root.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
        });
    }
    return done;
}
