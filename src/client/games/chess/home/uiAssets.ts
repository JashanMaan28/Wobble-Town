// Main-page models from public/chess/ui/<id>/<id>.glb (CAG's UiAssets.cs), with plain stand-ins if one is missing.
// Surfaces whose material is named `team` take the White team colour; `emissive` surfaces can be given their own
// material so one button's glow changes alone.

import * as THREE from 'three';
import { instance, loadModel, type Animations } from '../view/assets';
import { IVORY, BONE, matte, type Rgb } from './style';
import { Text3D } from './text3d';

let team: THREE.MeshStandardMaterial | null = null;

export const uiPath = (id: string): string => `ui/${id}/${id}.glb`;

/** every mesh under a root, the root included */
export function meshes(root: THREE.Object3D): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); });
    return out;
}

/** the model with its idle playing, or null if it doesn't exist. `ui`: screen-fixed, casts no shadows */
export async function loadUi(id: string, ui: boolean, anims: Animations): Promise<THREE.Object3D | null> {
    const g = await loadModel(uiPath(id));
    if (!g) return null;
    const model = instance(g, anims);
    prepare(model, ui);
    return model;
}

/** `team` surfaces → ivory; UI models cast no shadows */
export function prepare(model: THREE.Object3D, ui: boolean): void {
    team ??= matte(IVORY);
    for (const m of meshes(model)) {
        if (!Array.isArray(m.material) && m.material.name === 'team') m.material = team;
        if (ui) { m.castShadow = false; m.receiveShadow = false; }
    }
}


/** own copies of every `emissive` surface material, so one model's glow can change alone */
export function ownGlowMaterials(model: THREE.Object3D): THREE.MeshStandardMaterial[] {
    const list: THREE.MeshStandardMaterial[] = [];
    for (const m of meshes(model)) {
        if (Array.isArray(m.material) || m.material.name !== 'emissive') continue;
        const own = (m.material as THREE.MeshStandardMaterial).clone();
        m.material = own;
        list.push(own);
    }
    return list;
}

/** bounds of every mesh under `root`, in `space`'s local coordinates */
export function bounds(root: THREE.Object3D, space: THREE.Object3D): THREE.Box3 {
    space.updateWorldMatrix(true, true);
    const inv = space.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    for (const m of meshes(root)) {
        if (m instanceof Text3D) continue;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        tmp.copy(m.geometry.boundingBox!).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
        box.union(tmp);
    }
    if (box.isEmpty()) box.set(new THREE.Vector3(), new THREE.Vector3(0.01, 0.01, 0.01));
    return box;
}

/** stand-in: a stone slab with the button's name on it, until the model is built */
export function standIn(size: THREE.Vector3, color: Rgb, label: string | null, ui: boolean): THREE.Object3D {
    const root = new THREE.Group();
    const slab = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), matte(color));
    slab.castShadow = !ui;
    slab.receiveShadow = true;
    root.add(slab);
    if (label !== null) {
        const text = new Text3D(label, size.y * 0.45, BONE, { ui });
        text.position.set(0, 0, size.z / 2 + 0.02);
        root.add(text);
    }
    return root;
}
