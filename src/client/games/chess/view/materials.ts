// Godot's StandardMaterial3D features CAG's realms use that three doesn't have built in: world-space triplanar
// mapping (ground, tiles, water) and flat matte colours given as Godot (sRGB) colours.

import * as THREE from 'three';
import { godotify, srgb, loadTexture } from './assets';

/**
 * Godot's world triplanar mapping: position × scale, weights = |world normal| (blend sharpness 1), sampled on the
 * xy, xz and zy planes the way Godot does (its v runs down the image, hence 1 - v here).
 */
function triplanar(m: THREE.MeshStandardMaterial, scale: number): void {
    const prev = m.onBeforeCompile.bind(m);
    m.onBeforeCompile = (shader, r) => {
        prev(shader, r);
        shader.uniforms.triScale = { value: scale };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vTriPos;\nvarying vec3 vTriNormal;')
            .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
                vTriPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vTriNormal = normalize(mat3(modelMatrix) * objectNormal);`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vTriPos;\nvarying vec3 vTriNormal;\nuniform float triScale;')
            .replace('#include <map_fragment>', `
                vec3 tp = vTriPos * triScale * vec3(1.0, -1.0, 1.0);
                vec3 tw = abs(vTriNormal); tw /= max(dot(tw, vec3(1.0)), 1e-5);
                #define TRI(uv) texture2D(map, vec2((uv).x, 1.0 - (uv).y))
                vec4 sampledDiffuseColor = TRI(tp.xy) * tw.z + TRI(tp.xz) * tw.y + TRI(tp.zy * vec2(-1.0, 1.0)) * tw.x;
                #ifdef ALPHATEST
                #endif
                diffuseColor *= sampledDiffuseColor;`);
    };
    const key = m.customProgramCacheKey.bind(m);
    m.customProgramCacheKey = () => key() + '|tri';
}

const cache = new Map<string, Promise<THREE.MeshStandardMaterial>>();

/** a ground texture with world-space UVs, one repeat per 2 tiles, tinted (RealmView.Mat) */
export function groundMaterial(realm: string, texture: string, tint: number): Promise<THREE.MeshStandardMaterial> {
    const k = `${realm}/${texture}/${tint}`;
    let p = cache.get(k);
    if (!p) {
        p = loadTexture(`realms/${realm}/textures/${texture}.png`).then((map) => {
            const m = new THREE.MeshStandardMaterial({ map, color: srgb(tint, tint, tint), roughness: 1, metalness: 0 });
            triplanar(m, 0.5);
            return godotify(m);
        });
        cache.set(k, p);
    }
    return p;
}

/** bog pools: the realm's `water` mask in world space, one repeat per 16 tiles, alpha-scissored and glossy */
export function waterMaterial(realm: string): Promise<THREE.MeshStandardMaterial> {
    const k = `${realm}/water`;
    let p = cache.get(k);
    if (!p) {
        p = loadTexture(`realms/${realm}/textures/water.png`).then((map) => {
            const m = new THREE.MeshPhysicalMaterial({ map, roughness: 0.12, metalness: 0, alphaTest: 0.5, specularIntensity: 1.4 });
            triplanar(m, 1 / 16);
            return godotify(m);
        });
        cache.set(k, p);
    }
    return p;
}

const flat = new Map<string, THREE.MeshStandardMaterial>();
/** a matte colour (Godot sRGB components) */
export function matte(r: number, g: number, b: number, roughness = 0.9): THREE.MeshStandardMaterial {
    const k = `${r},${g},${b},${roughness}`;
    let m = flat.get(k);
    if (!m) { m = godotify(new THREE.MeshStandardMaterial({ color: srgb(r, g, b), roughness, metalness: 0 })); flat.set(k, m); }
    return m;
}
