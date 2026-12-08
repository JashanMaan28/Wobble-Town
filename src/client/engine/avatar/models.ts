// Avatar items modelled in Blender (art/blender/accessories.py): public/avatar/{hair,hat,face,neck,shoulder,back}.glb.
// Each item is one or more meshes named "<id>__<group>", already in the avatar's own space (hair, hats and face
// items in head-pivot space; neck, shoulder and back items in body space), so they're added to the avatar as they
// are. The groups:
//   tint   a greyscale texture multiplied by the player's colour (hair, hat, back or accessory colour)
//   gloss  the same, shiny (hair)
//   fixed  a full-colour texture
//   metal  a full-colour texture, shiny
//   glow   a full-colour texture that also glows
// The meshes are Draco-compressed (the decoder is public/draco/). The files load once, at start; avatars built before then get their models as soon as they arrive.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

export type ModelCat = 'hair' | 'hat' | 'face' | 'neck' | 'shoulder' | 'back';
export type ModelGroup = 'tint' | 'gloss' | 'fixed' | 'metal' | 'glow';

export interface ModelPart { geo: THREE.BufferGeometry; map: THREE.Texture | null; group: ModelGroup }

/** how each group looks (roughness, metalness) */
export const GROUP_LOOK: Record<ModelGroup, { roughness: number; metalness: number }> = {
    tint: { roughness: 0.75, metalness: 0 }, gloss: { roughness: 0.4, metalness: 0 }, fixed: { roughness: 0.62, metalness: 0 }, metal: { roughness: 0.35, metalness: 0.25 }, glow: { roughness: 0.4, metalness: 0 },
};

const CATS: readonly ModelCat[] = ['hair', 'hat', 'face', 'neck', 'shoulder', 'back'];

/** the groups the player's colour tints */
export const tinted = (g: ModelGroup): boolean => g === 'tint' || g === 'gloss';
const models = new Map<string, ModelPart[]>();     // "cat/id" -> parts
const waiting: (() => void)[] = [];
let loading: Promise<void> | null = null;
let loaded = false;

/** the parts of a modelled item; null while the files are still loading (or the item doesn't exist) */
export function modelParts(cat: ModelCat, id: string): ModelPart[] | null {
    return models.get(cat + '/' + id) ?? null;
}

/** true once the files have loaded (or failed: then there are simply no models) */
export const modelsLoaded = (): boolean => loaded;

/** run fn when the files have loaded (at once if they have) */
export function whenModelsLoaded(fn: () => void): void {
    if (loaded) fn(); else waiting.push(fn);
}

/** load the item files (once; later calls get the same promise). Never rejects. */
export function loadAvatarModels(base = import.meta.env.BASE_URL + 'avatar/'): Promise<void> {
    if (loading) return loading;
    const draco = new DRACOLoader().setDecoderPath(import.meta.env.BASE_URL + 'draco/');
    const loader = new GLTFLoader().setDRACOLoader(draco);
    loading = Promise.all(CATS.map((cat) => loader.loadAsync(base + cat + '.glb').then((g) => {
        g.scene.updateMatrixWorld(true);
        g.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            // the exporter names the node "<id>__<group>"; a mesh with one material is that node itself
            const name = m.name.includes('__') ? m.name : m.parent?.name ?? '';
            const [id, group] = name.split('__') as [string, ModelGroup];
            if (!id || !(group in GROUP_LOOK)) return;
            const geo = m.geometry;
            if (!m.matrixWorld.equals(new THREE.Matrix4())) geo.applyMatrix4(m.matrixWorld);
            const map = (m.material as THREE.MeshStandardMaterial).map ?? null;
            if (map) map.anisotropy = 4;
            const key = cat + '/' + id;
            const list = models.get(key) ?? [];
            list.push({ geo, map, group });
            models.set(key, list);
        });
    }).catch((e: unknown) => { console.warn(`avatar models: ${cat}.glb didn't load`, e); }))).then(() => {
        loaded = true;
        draco.dispose();
        for (const fn of waiting.splice(0)) fn();
    });
    return loading;
}
