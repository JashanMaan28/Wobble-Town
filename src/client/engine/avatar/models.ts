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
//
// The shop's items (shared/shop.ts) are modelled in Sculta (art/sculta/avatar) and come from public/avatar/plus/*.glb.
// They have no textures: each mesh keeps the material Sculta gave it (colour, metal, roughness, glow) and its baked
// vertex shading, and the same groups say how the player's colour applies (a "tint" mesh takes it; a trailing number,
// as in "fixed2", only keeps names unique). Packages (pkg.glb) are whole characters: "<id>__<part>__<group>", modelled
// in body space, where part is head, torso, arml, armr, legl, legr or hat; the loader moves each to its joint.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

export type ModelCat = 'hair' | 'hat' | 'face' | 'neck' | 'shoulder' | 'back' | 'pkg';
/**
 * The pieces of a package, each hung on its own joint. Each replaces that piece of the blocky body, except 'hat',
 * which is worn over the player's own head (a glass helmet, a hood) so their face still shows.
 */
export type PkgPart = 'head' | 'torso' | 'arml' | 'armr' | 'legl' | 'legr' | 'hat';
export const PKG_PARTS: readonly PkgPart[] = ['head', 'torso', 'arml', 'armr', 'legl', 'legr', 'hat'];
/** where each package part's joint is in body space (three.js: y up, the face looks down +z) */
const PKG_JOINT: Record<PkgPart, [number, number, number]> = { head: [0, 4, 0], torso: [0, 0, 0], arml: [1.5, 4, 0], armr: [-1.5, 4, 0], legl: [0.5, 2, 0], legr: [-0.5, 2, 0], hat: [0, 4, 0] };
export type ModelGroup = 'tint' | 'gloss' | 'fixed' | 'metal' | 'glow';

export interface ModelPart {
    geo: THREE.BufferGeometry; map: THREE.Texture | null; group: ModelGroup;
    /** a Sculta item's own material (colour, metal, glow, vertex shading): copied, and tinted for 'tint' parts */
    src?: THREE.MeshStandardMaterial;
    tag?: string;
}

/** how each group looks (roughness, metalness) */
export const GROUP_LOOK: Record<ModelGroup, { roughness: number; metalness: number }> = {
    tint: { roughness: 0.75, metalness: 0 }, gloss: { roughness: 0.4, metalness: 0 }, fixed: { roughness: 0.62, metalness: 0 }, metal: { roughness: 0.35, metalness: 0.25 }, glow: { roughness: 0.4, metalness: 0 },
};

const CATS: readonly ModelCat[] = ['hair', 'hat', 'face', 'neck', 'shoulder', 'back'];
/** the Sculta files (public/avatar/plus/) */
const PLUS_CATS: readonly ModelCat[] = ['hat', 'face', 'neck', 'shoulder', 'back', 'pkg'];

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

/** one part of a package (in its joint's space); null while loading, or when the package has no such part */
export function packageParts(id: string, part: PkgPart): ModelPart[] | null {
    return models.get(`pkg/${id}/${part}`) ?? null;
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
    const add = (key: string, p: ModelPart) => { const list = models.get(key) ?? []; list.push(p); models.set(key, list); };
    const blender = CATS.map((cat) => loader.loadAsync(base + cat + '.glb').then((g) => {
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
            add(cat + '/' + id, { geo, map, group });
        });
    }).catch((e: unknown) => { console.warn(`avatar models: ${cat}.glb didn't load`, e); }));
    const plus = PLUS_CATS.map((cat) => loader.loadAsync(base + 'plus/' + cat + '.glb').then((g) => {
        g.scene.updateMatrixWorld(true);
        g.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const name = m.name.includes('__') ? m.name : m.parent?.name ?? '';
            const bits = name.split('__');
            const group = (bits[bits.length - 1] ?? '').replace(/\d+$/, '') as ModelGroup;
            if (!(group in GROUP_LOOK) || bits.length !== (cat === 'pkg' ? 3 : 2)) return;
            // Sculta may share one mesh between nodes: copy before moving it
            let geo = m.geometry;
            const mw = m.matrixWorld.clone();
            const part = bits[1] as PkgPart;
            if (cat === 'pkg') { const j = PKG_JOINT[part]; if (!j) return; mw.premultiply(new THREE.Matrix4().makeTranslation(-j[0], -j[1], -j[2])); }
            if (!mw.equals(new THREE.Matrix4())) geo = geo.clone().applyMatrix4(mw);
            const src = m.material as THREE.MeshStandardMaterial;
            add(cat === 'pkg' ? `pkg/${bits[0]}/${part}` : `${cat}/${bits[0]}`, { geo, map: null, group, src, tag: bits.at(-1) });
        });
    }).catch((e: unknown) => { console.warn(`avatar models: plus/${cat}.glb didn't load`, e); }));
    loading = Promise.all([...blender, ...plus]).then(() => {
        loaded = true;
        draco.dispose();
        for (const fn of waiting.splice(0)) fn();
    });
    return loading;
}
