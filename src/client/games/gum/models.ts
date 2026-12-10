// World 2's modelled pieces, made in Sculta (art/sculta/gum, built with art/sculta/gum/build.mjs) and served from
// public/gum/:
//   pets.glb   one model per World 2 pet and egg, nodes "<id>__<part>" (egg_<id> for the eggs)
//   isles.glb  one model per World 2 island ("<island>__<part>"), its platform ("plat_<island>__<part>"), the
//              checkpoint platform (plat_rest) and the portal to World 2 (portal); nodes named "...__col_<n>" are
//              colliders: their boxes become walls and are never drawn (art/sculta/gum/check_cols.mjs checks
//              every island's are where its solid-looking parts are)
// Each model is in its own frame (three.js: y up; an island's +x is the way to the next one, +z across it).
//
// The files load once, when Wobble Gum starts. Until they arrive (or if they fail) the game draws simple shapes, and
// swaps the models in when they come.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { isCollider } from './isles';

export interface GumModel {
    /** the model's meshes, to clone (geometry and materials are shared: never dispose them) */
    root: THREE.Group;
    /** colliders, as boxes in the model's frame */
    cols: THREE.Box3[];
}

const models = new Map<string, GumModel>();
let loading: Promise<void> | null = null;
let version = 0;
const waiting: (() => void)[] = [];

/** a model by id (an island id, plat_<island>, a pet id, egg_<id>, portal); null while loading or if it isn't there */
export const gumModel = (id: string): GumModel | null => models.get(id) ?? null;
/** goes up each time models arrive, so whoever drew a stand-in knows to swap it */
export const gumModelsVersion = (): number => version;
/** run fn when the models have loaded (at once if they have) */
export function whenGumModels(fn: () => void): void { if (version) fn(); else waiting.push(fn); }

/** load the files (once). Never rejects: a file that fails just leaves its stand-ins. */
export function loadGumModels(base = import.meta.env.BASE_URL + 'gum/'): Promise<void> {
    if (loading) return loading;
    const loader = new GLTFLoader();
    loading = Promise.all(['pets', 'isles'].map((f) => loader.loadAsync(base + f + '.glb').then((g) => {
        g.scene.updateMatrixWorld(true);
        const found: THREE.Mesh[] = [];
        g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) found.push(o as THREE.Mesh); });
        for (const m of found) {
            // a node with one material is the mesh itself; with several, its parent carries the name
            const name = m.name.includes('__') ? m.name : m.parent?.name ?? '';
            const cut = name.indexOf('__');
            if (cut <= 0) continue;
            const id = name.slice(0, cut), part = name.slice(cut + 2);
            let md = models.get(id);
            if (!md) models.set(id, md = { root: new THREE.Group(), cols: [] });
            const geo = m.geometry.clone();
            geo.applyMatrix4(m.matrixWorld);
            if (isCollider(part)) { geo.computeBoundingBox(); md.cols.push(geo.boundingBox!.clone()); geo.dispose(); continue; }
            // each part turns about its own middle (the portal's swirl spins in place), so centre it there
            geo.computeBoundingBox();
            const mid = geo.boundingBox!.getCenter(new THREE.Vector3());
            geo.translate(-mid.x, -mid.y, -mid.z);
            const mesh = new THREE.Mesh(geo, m.material);
            mesh.position.copy(mid);
            mesh.name = part; mesh.castShadow = true; mesh.receiveShadow = true;
            md.root.add(mesh);
        }
    }).catch((e: unknown) => { console.warn('gum models', f, e); }))).then(() => {
        version++;
        for (const fn of waiting.splice(0)) fn();
    });
    return loading;
}

/** a copy of a model to place in the world (shares geometry and materials with the original) */
export function placeModel(id: string): THREE.Group | null {
    const md = models.get(id);
    return md ? md.root.clone(true) : null;
}
