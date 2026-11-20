// Instanced ground cover (CAG's Foliage.cs): thousands of copies of the realm's cover (grass, ferns, reeds) and sprigs
// (flowers, glowcaps) as instanced meshes, placed by noise (lush patches, flower drifts of one colour) and fading with
// distance from the board. On the board only a sparse fringe grows along tile seams. Wind sway and per-copy tint run
// in the material. Uses FastNoiseLite (OpenSimplex2S, 2-octave FBm), the library Godot's FastNoiseLite wraps.

import * as THREE from 'three';
import FastNoiseLite from 'fastnoise-lite';
import { godotify, loadModel } from './assets';
import { GROUND_Y, onRoad } from './realmView';
import type { RealmStyle } from './realms';
import type { BoardShape, Rng } from './space';
import { smoothstep } from './tween';

export const REACH = 7.5;
const GRASS_SPACING = 0.16;
const FLOWER_SPACING = 0.3;

interface Copy { m: THREE.Matrix4; tint: [number, number, number, number] }

/** the foliage's shared clock (seconds), read by every foliage material */
export const foliageTime = { value: 0 };

export async function buildFoliage(board: THREE.Object3D, s: BoardShape, realm: RealmStyle, rng: Rng, reach = REACH): Promise<void> {
    const R = () => rng.next(0, 10000) / 10000;
    const patches = noise(rng, 0.32);
    const drifts = noise(rng, 0.45);
    const hues = noise(rng, 0.12);

    const grass: Copy[] = [];
    const flowers: Copy[] = [];

    for (let x = -reach; x < s.width + reach; x += GRASS_SPACING) {
        for (let z = -s.height - reach; z < reach; z += GRASS_SPACING) {
            const px = x + (R() - 0.5) * GRASS_SPACING, pz = z + (R() - 0.5) * GRASS_SPACING;
            const d = distanceOutside(px, pz, s);
            if (d <= 0.05) continue;
            const lush = smoothstep(0.3, 0.72, N(patches, px, pz));
            const fade = 1 - smoothstep(reach * 0.55, reach, d);
            const density = Math.max(lush, 0.1) * fade * realm.coverDensity * (onRoad(realm, s, px, pz) ? 0.06 : 1);
            if (R() >= density) continue;
            const scale = (1.1 + 1.5 * lush) * (0.85 + 0.3 * R()) * realm.coverScale;
            const yaw = R(), phase = R();
            grass.push({ m: place(px, pz, GROUND_Y, scale, yaw, phase, 8), tint: grassTint(R(), lush) });
        }
    }

    for (let x = -reach; x < s.width + reach; x += FLOWER_SPACING) {
        for (let z = -s.height - reach; z < reach; z += FLOWER_SPACING) {
            const px = x + (R() - 0.5) * FLOWER_SPACING, pz = z + (R() - 0.5) * FLOWER_SPACING;
            const d = distanceOutside(px, pz, s);
            if (d <= 0.15 || d > reach * 0.7) continue;
            if (N(drifts, px, pz) < 0.62 || R() >= 0.45 || onRoad(realm, s, px, pz)) continue;
            const scale = 1 + 0.4 * R(), yaw = R(), phase = R();
            flowers.push({ m: place(px, pz, GROUND_Y, scale, yaw, phase, 6), tint: petalAt(realm, hues, px, pz) });
        }
    }

    for (const [a, b] of seams(s)) {
        if (R() >= 0.3) continue;
        for (let n = 1 + Math.trunc(R() * 2.5); n > 0; n--) {
            const t = R();
            const k = 0.08 + 0.84 * t;
            const jx = R() - 0.5, jz = R() - 0.5;
            const px = a[0] + (b[0] - a[0]) * k + jx * 0.05, pz = a[1] + (b[1] - a[1]) * k + jz * 0.05;
            if (!realm.coverOnBoard || R() < 0.12) {
                const yaw = R(), phase = R();
                flowers.push({ m: place(px, pz, 0, 0.8, yaw, phase, 4), tint: petalAt(realm, hues, px, pz) });
            } else {
                const scale = (0.75 + 0.5 * R()) * realm.coverScale, yaw = R(), phase = R();
                grass.push({ m: place(px, pz, 0, scale, yaw, phase, 6), tint: grassTint(R(), 0.5) });
            }
        }
    }

    await add(board, `realms/${realm.id}/${realm.cover}/${realm.cover}.glb`, grass, null);
    await add(board, `realms/${realm.id}/${realm.sprigs}/${realm.sprigs}.glb`, flowers, 'petal');
}

/** one instanced mesh per surface of the model; surfaces named `petalSlot` take the per-copy colour */
async function add(board: THREE.Object3D, path: string, copies: Copy[], petalSlot: string | null): Promise<void> {
    if (copies.length === 0) return;
    const g = await loadModel(path);
    if (!g) return;
    // Godot used the first mesh's surfaces without its node transform
    let first: THREE.Object3D | null = null;
    g.scene.traverse((o) => { if (!first && (o as THREE.Mesh).isMesh) first = o.userData.node === o.name ? o : o.parent; });
    if (!first) return;
    const meshes: THREE.Mesh[] = [];
    (first as THREE.Object3D).traverse((o) => { if ((o as THREE.Mesh).isMesh && o.userData.node === (first as THREE.Object3D).userData.node) meshes.push(o as THREE.Mesh); });
    let height = 0.01;
    for (const m of meshes) { m.geometry.computeBoundingBox(); height = Math.max(height, m.geometry.boundingBox!.max.y); }

    const custom = new Float32Array(copies.length * 4);
    copies.forEach((c, i) => custom.set(c.tint, i * 4));
    for (const src of meshes) {
        const imported = src.material as THREE.MeshStandardMaterial;
        const isPetal = petalSlot !== null && imported.name === petalSlot;
        const mat = foliageMaterial(imported.map, petalSlot === null || isPetal, height);
        const geo = src.geometry.clone();
        geo.setAttribute('custom', new THREE.InstancedBufferAttribute(custom, 4));
        const im = new THREE.InstancedMesh(geo, mat, copies.length);
        copies.forEach((c, i) => im.setMatrixAt(i, c.m));
        im.instanceMatrix.needsUpdate = true;
        im.castShadow = false;
        im.receiveShadow = true;
        im.frustumCulled = false;
        board.add(im);
    }
}

/** Godot's foliage shader: sway grows with height, slow gusts roll across; atlas × tint; matte, no specular */
function foliageMaterial(map: THREE.Texture | null, useTint: boolean, modelHeight: number): THREE.Material {
    const m = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
    m.onBeforeCompile = (shader) => {
        shader.uniforms.fTime = foliageTime;
        shader.uniforms.useTint = { value: useTint ? 1 : 0 };
        shader.uniforms.modelHeight = { value: modelHeight };
        shader.uniforms.sway = { value: modelHeight * 0.3 };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
                attribute vec4 custom;
                varying vec3 vTint;
                uniform float fTime, modelHeight, sway;`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vTint = custom.rgb;
                {
                    float h = clamp(transformed.y / modelHeight, 0.0, 1.0);
                    vec3 o = vec3(modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0));
                    float t = fTime * 1.4 + custom.a * 6.2832 + o.x * 0.6 + o.z * 0.45;
                    float gust = 0.6 + 0.4 * sin(fTime * 0.35 + o.x * 0.15);
                    transformed.x += sin(t) * sway * gust * h * h;
                    transformed.z += cos(t * 0.77) * sway * 0.6 * gust * h * h;
                }`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vTint;\nuniform float useTint;')
            .replace('#include <map_fragment>', `#include <map_fragment>
                diffuseColor.rgb *= mix(vec3(1.0), vTint, useTint);`);
    };
    m.customProgramCacheKey = () => 'chess-foliage';
    return godotify(m);
}

/** Godot Basis.FromEuler (YXZ) scaled, at (x, y, z) */
function place(x: number, z: number, y: number, scale: number, yaw01: number, phase01: number, tilt: number): THREE.Matrix4 {
    const e = new THREE.Euler(
        THREE.MathUtils.degToRad((phase01 - 0.5) * 2 * tilt),
        yaw01 * Math.PI * 2,
        THREE.MathUtils.degToRad(((yaw01 * 7) % 1 - 0.5) * 2 * tilt),
        'YXZ');
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(scale, scale, scale));
}

/** slight brightness/hue shift per tuft; lush patches a touch deeper. Alpha = sway phase. Raw (linear) values, as Godot. */
function grassTint(r: number, lush: number): [number, number, number, number] {
    const b = 0.86 + 0.24 * r - 0.08 * lush;
    return [b * (0.94 + 0.1 * (1 - r)), b, b * (0.9 + 0.08 * r), r];
}

function petalAt(realm: RealmStyle, hues: FastNoiseLite, x: number, z: number): [number, number, number, number] {
    const cs = realm.sprigColors;
    const i = Math.min(cs.length - 1, Math.max(0, Math.trunc(N(hues, x, z) * cs.length)));
    const c = cs[i];
    return [c[0], c[1], c[2], (x * 3.7 + z) % 1];
}

/** tile seams in world xz: each tile's east/north edge, plus west/south where no tile neighbours it */
function* seams(s: BoardShape): Generator<[[number, number], [number, number]]> {
    for (let x = 0; x < s.width; x++) {
        for (let y = 0; y < s.height; y++) {
            const c = { x, y };
            if (!s.contains(c) || s.isObstacle(c)) continue;
            const x0 = x, x1 = x + 1, z0 = -y, z1 = -y - 1;
            yield [[x1, z0], [x1, z1]];
            yield [[x0, z1], [x1, z1]];
            if (!s.contains({ x: x - 1, y })) yield [[x0, z0], [x0, z1]];
            if (!s.contains({ x, y: y - 1 })) yield [[x0, z0], [x1, z0]];
        }
    }
}

function distanceOutside(px: number, pz: number, s: { width: number; height: number }): number {
    const dx = Math.max(Math.max(-px, px - s.width), 0);
    const dz = Math.max(Math.max(pz, -s.height - pz), 0);
    return dx > 0 || dz > 0 ? Math.sqrt(dx * dx + dz * dz) : -1;
}

function noise(rng: Rng, frequency: number): FastNoiseLite {
    const n = new FastNoiseLite(rng.next(0, 2147483647));
    n.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2S);
    n.SetFrequency(frequency);
    n.SetFractalType(FastNoiseLite.FractalType.FBm);
    n.SetFractalOctaves(2);
    return n;
}

const N = (n: FastNoiseLite, x: number, z: number): number => n.GetNoise(x, z) * 0.5 + 0.5;
