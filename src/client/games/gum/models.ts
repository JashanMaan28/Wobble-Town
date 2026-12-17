// World 2's and World 3's modelled pieces, made in Sculta (art/sculta/gum, built with art/sculta/gum/build.mjs) and
// served from public/gum/ (pets3.glb and isles3.glb are World 3's, laid out as World 2's are below, with the portal to
// World 3 (portal3) and the gems lying about (gem, biggem) in them):
//   pets.glb   one model per World 2 pet and egg, nodes "<id>__<part>" (egg_<id> for the eggs)
//   isles.glb  one model per World 2 island ("<island>__<part>"), its platform ("plat_<island>__<part>"), the
//              checkpoint platform (plat_rest) and the portal to World 2 (portal); nodes named "...__col_<n>" are
//              colliders: their boxes become walls and are never drawn (art/sculta/gum/check_cols.mjs checks
//              every island's are where its solid-looking parts are)
// Each model is in its own frame (three.js: y up; an island's +x is the way to the next one, +z across it).
//
// The files are Draco-compressed (art/sculta/gum/draco.mjs), decoded with the decoder in public/draco/ like the avatar's.
// They load once, when Wobble Gum starts: World 2's first, then World 3's pets (and gems). World 3's islands are by
// far the biggest file, so they wait until someone has World 2 open (its last island has the portal to World 3; see
// loadGumIsles3). Until a file arrives (or if it fails) the game draws simple shapes, and swaps its models in when it
// comes.

import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { isCollider } from './isles';

export interface GumModel {
    /** the model's meshes, to clone (geometry and materials are shared: never dispose them) */
    root: THREE.Group;
    /** colliders, as boxes in the model's frame */
    cols: THREE.Box3[];
}

const models = new Map<string, GumModel>();
let loading: Promise<void> | null = null, isles3: Promise<void> | null = null;
let version = 0, loader: GLTFLoader | null = null;
const waiting = new Set<() => void>();
const base = (): string => import.meta.env.BASE_URL + 'gum/';

/** a model by id (an island id, plat_<island>, a pet id, egg_<id>, portal); null while loading or if it isn't there */
export const gumModel = (id: string): GumModel | null => models.get(id) ?? null;
/** goes up each time a file's models arrive, so whoever drew a stand-in knows to swap it */
export const gumModelsVersion = (): number => version;
/** run fn when models arrive: at once if some have, and again each time another file comes. Returns a stop. */
export function whenGumModels(fn: () => void): () => void {
    waiting.add(fn);
    if (version) fn();
    return () => { waiting.delete(fn); };
}

/** load World 2's files and World 3's pets (once; World 3's islands come with loadGumIsles3). Never rejects: a file
 *  that fails just leaves its stand-ins. Resolves when they're all in. */
export function loadGumModels(at = base()): Promise<void> {
    loading ??= Promise.all(['pets', 'isles'].map((f) => loadFile(at, f))).then(() => loadFile(at, 'pets3'));
    return loading;
}

/** World 3's islands, its platforms and the portal to it (once, after the rest) */
export function loadGumIsles3(at = base()): Promise<void> {
    isles3 ??= loadGumModels(at).then(() => loadFile(at, 'isles3'));
    return isles3;
}

function loadFile(at: string, f: string): Promise<void> {
    loader ??= new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath(import.meta.env.BASE_URL + 'draco/'));
    return loader.loadAsync(at + f + '.glb').then((g) => {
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
        version++;
        for (const fn of [...waiting]) fn();
    }).catch((e: unknown) => { console.warn('gum models', f, e); });
}

/** a copy of a model to place in the world (shares geometry and materials with the original) */
export function placeModel(id: string): THREE.Group | null {
    const md = models.get(id);
    return md ? md.root.clone(true) : null;
}
