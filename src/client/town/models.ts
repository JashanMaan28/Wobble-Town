// The town's modelled props, made in Sculta (art/sculta/*.sculta) and served as static files from public/town/:
//   nature.glb    canopy, trunk, branches (the round tree), pine, ptrunk, bush, rock, mountain (the far islands)
//   street.glb    lamp_iron, lamp_cap, lamp_frame, lamp_glow, lamp_gold, bench_wood, bench_iron
//   fountain.glb  the plaza fountain, the Breaching Whale: cream, inkteal, tangerine, seafoam, ink, gold and water
//   spawn.glb     the spawn pad: pad_stone, pad_gold, pad_glow, pad_pylon, pad_crystal
//   festival.glb  the plaza's festival dressing (festival.ts): garland posts with lanterns, pennants, festoon bulbs,
//                 barrel planters, lamp-post banners and the clipped hedge block
//   storefronts.glb  the shop row's false fronts (storefronts.ts): shared trim (row_*), the upper-window kit (win_*) and
//                 each shop's crown, awning and roof sign (<kind>_*), all in a shop's own frame
//   premium.glb   Wobble Premium's lounge (premium.ts): the daily present (present_*), its stage (plinth_*), a sofa
//                 (sofa_*) and the gold portal (portal_*)
//   jobtools.glb  the jobs' tools held on a shift (town/jobs.ts, engine/avatar/tool.ts): broom_*, can_*, parcel_*, each
//                 with its grip on the origin
// Every node is already in town units (studs) and stands on its own origin. Each mesh's material is named for what it
// is; the town makes its own material for each name (townMaterial), so the files' colours don't matter.
//
// The files load once, at start. The town is built at once with simple shapes, then swaps the models in as soon as
// they arrive (whenTownModels), so the first frame never waits for a download.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const FILES = ['nature', 'street', 'fountain', 'spawn', 'festival', 'storefronts', 'shrine', 'premium', 'jobtools'] as const;
export type TownFile = typeof FILES[number];

/** one modelled mesh: its geometry (node transform applied) and the name of its material */
export interface TownPiece { geo: THREE.BufferGeometry; mat: string }

const pieces = new Map<string, TownPiece>();   // "file/node" -> piece
const waiting: (() => void)[] = [];
let loading: Promise<void> | null = null;
let loaded = false;

/** a modelled mesh by file and node name; null while loading (or if it failed) */
export function townPiece(file: TownFile, node: string): TownPiece | null {
    return pieces.get(file + '/' + node) ?? null;
}

/** the names of a file's nodes that start with `prefix` (none while loading) */
export function townNodes(file: TownFile, prefix = ''): string[] {
    const head = file + '/' + prefix, out: string[] = [];
    for (const k of pieces.keys()) if (k.startsWith(head)) out.push(k.slice(file.length + 1));
    return out;
}

/** some nodes of a file in one geometry (they must share their attributes); null if any is missing */
export function townMerged(file: TownFile, nodes: readonly string[]): THREE.BufferGeometry | null {
    const ps = nodes.map((n) => townPiece(file, n));
    if (ps.some((p) => !p)) return null;
    return merge(ps.map((p) => p!.geo));
}

/** every node of a file, merged into one geometry per material: a whole modelled piece in a few draw calls */
export function townSet(file: TownFile, include?: (name: string) => boolean): { mat: string; geo: THREE.BufferGeometry }[] {
    const by = new Map<string, THREE.BufferGeometry[]>();
    for (const [k, p] of pieces) if (k.startsWith(file + '/') && (!include || include(k.slice(file.length + 1)))) { const l = by.get(p.mat) ?? []; l.push(p.geo); by.set(p.mat, l); }
    return [...by].map(([mat, geos]) => ({ mat, geo: merge(geos) }));
}

function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
    if (geos.length === 1) return geos[0]!.clone();
    // the same attributes in every one: keep colours only if all have them, index all or none
    const color = geos.every((g) => g.getAttribute('color'));
    const indexed = geos.every((g) => g.index);
    const list = geos.map((g) => {
        const c = indexed || !g.index ? g.clone() : g.toNonIndexed();
        for (const name of Object.keys(c.attributes)) if (name !== 'position' && name !== 'normal' && !(color && name === 'color')) c.deleteAttribute(name);
        return c;
    });
    const out = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    return out ?? geos[0]!.clone();
}

/** true once the files have loaded (or failed: then the town keeps its simple shapes) */
export const townModelsLoaded = (): boolean => loaded;

/** run fn when the files have loaded (at once if they have) */
export function whenTownModels(fn: () => void): void {
    if (loaded) fn(); else waiting.push(fn);
}

/** load the files (once; later calls get the same promise). Never rejects. */
export function loadTownModels(base = import.meta.env.BASE_URL + 'town/'): Promise<void> {
    if (loading) return loading;
    const loader = new GLTFLoader();
    loading = Promise.all(FILES.map((file) => loader.loadAsync(base + file + '.glb').then((g) => {
        g.scene.updateMatrixWorld(true);
        g.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const geo = m.geometry;
            if (!m.matrixWorld.equals(new THREE.Matrix4())) geo.applyMatrix4(m.matrixWorld);
            // a node with one material is the mesh itself; with several, its parent
            const name = m.name || m.parent?.name || '';
            const mat = (Array.isArray(m.material) ? m.material[0] : m.material)?.name ?? '';
            pieces.set(file + '/' + (pieces.has(file + '/' + name) ? name + '_' + pieces.size : name), { geo, mat });
            (m.material as THREE.Material).dispose?.();
        });
    }).catch((e: unknown) => { console.warn(`town models: ${file}.glb didn't load`, e); }))).then(() => {
        loaded = true;
        for (const fn of waiting.splice(0)) fn();
    });
    return loading;
}

/** the town's own look for each material name in the files */
export function townMaterial(name: string, own: <T extends { dispose(): void }>(x: T) => T, lamp: THREE.Material): THREE.Material {
    const std = (o: THREE.MeshStandardMaterialParameters) => own(new THREE.MeshStandardMaterial(o));
    switch (name) {
        case 'stone': return std({ color: '#f1e9de', roughness: 0.42 });
        case 'step': return std({ color: '#cbbba7', roughness: 0.7 });
        case 'padstone': return std({ color: '#f4f2ee', roughness: 0.35 });
        case 'gold': return std({ color: '#f0c25a', roughness: 0.26, metalness: 1 });
        case 'iron': return std({ color: '#25272d', roughness: 0.38, metalness: 0.75 });
        case 'benchwood': return std({ color: '#b2763f', roughness: 0.62 });
        case 'water': return std({ color: '#3fc1f0', roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.82, emissive: '#1f8fd6', emissiveIntensity: 0.25, depthWrite: false });
        case 'padglow': return std({ color: '#1bb3ff', emissive: '#0e98e8', emissiveIntensity: 0.75, roughness: 0.25 });
        // the fountain's seaside-festival glazes: warm cream stone, deep ink teal, tangerine, seafoam and a near-black
        case 'cream': return std({ color: '#f5e4c8', roughness: 0.55 });
        case 'inkteal': return std({ color: '#13586a', roughness: 0.3 });
        case 'midnight': return std({ color: '#30245f', roughness: 0.36 });
        case 'brass': return std({ color: '#ffbf58', roughness: 0.29, metalness: 0.48, emissive: '#5b2d08', emissiveIntensity: 0.35 });
        case 'jade': return std({ color: '#83ffec', emissive: '#23dfbe', emissiveIntensity: 0.8, roughness: 0.22 });
        case 'tangerine': return std({ color: '#ff8a2b', roughness: 0.4 });
        case 'seafoam': return std({ color: '#8de2c6', roughness: 0.35, emissive: '#3fbf9c', emissiveIntensity: 0.12 });
        case 'ink': return std({ color: '#161c24', roughness: 0.3 });
        // the festival's own: warm paper lanterns (festival.ts turns their glow with the lamps), pennant and banner
        // cloth (white, tinted per instance), rope and planter soil
        case 'lantern': return std({ color: '#ffb067', emissive: '#ff8a2b', emissiveIntensity: 0.2, roughness: 0.75, flatShading: true });
        case 'pennant': return std({ color: '#ffffff', roughness: 0.7, side: THREE.DoubleSide, flatShading: true });
        case 'banner': return std({ color: '#ffffff', roughness: 0.75, side: THREE.DoubleSide });
        case 'rope': return std({ color: '#d8b98c', roughness: 0.95 });
        case 'soil': return std({ color: '#4a3020', roughness: 1 });
        // the storefronts' own: sunflower (cheese, sprinkles), biscuit (cone, crust) and cherry red
        case 'sunflower': return std({ color: '#ffd23f', roughness: 0.45 });
        case 'biscuit': return std({ color: '#e0a35c', roughness: 0.7, flatShading: true });
        case 'cherry': return std({ color: '#e8453c', roughness: 0.3 });
        // Wobble Premium's: royal purple wrap, gold ribbon, plum velvet and a violet glow
        case 'giftwrap': return std({ color: '#7b3fe4', roughness: 0.42, emissive: '#2a0d6b', emissiveIntensity: 0.25 });
        case 'ribbon': return std({ color: '#ffc94d', roughness: 0.22, metalness: 0.85, emissive: '#6b4300', emissiveIntensity: 0.3 });
        case 'velvet': return std({ color: '#8a2fb8', roughness: 0.85 });
        case 'premglow': return std({ color: '#d3a6ff', emissive: '#9b5cff', emissiveIntensity: 1.3, roughness: 0.3 });
        // the job tools (engine/avatar/tool.ts): a wooden broom with red ties, a teal can with brass, a taped parcel
        case 'broomwood': return std({ color: '#b07a48', roughness: 0.7 });
        case 'broomband': return std({ color: '#e8463c', roughness: 0.45 });
        case 'bristle': return std({ color: '#f0cf72', roughness: 0.9, flatShading: true });
        case 'canpaint': return std({ color: '#2fb59e', roughness: 0.35, metalness: 0.25 });
        case 'canbrass': return std({ color: '#ffc451', roughness: 0.25, metalness: 0.85 });
        case 'cardboard': return std({ color: '#c98d55', roughness: 0.85 });
        case 'parceltape': return std({ color: '#f3e2a6', roughness: 0.5 });
        case 'parcellabel': return std({ color: '#ffffff', roughness: 0.6 });
        case 'glow': return lamp;
        // the rest are tinted per instance over the vertex colours baked in Sculta (light on top, shade underneath)
        default: return std({ color: '#ffffff', vertexColors: true, roughness: name === 'rock' || name === 'mountain' ? 0.95 : 0.8 });
    }
}
