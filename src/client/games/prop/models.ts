// The modelled props (catalog.ts), made in Sculta (art/sculta/prop, built with art/sculta/prop/build.mjs) and served
// from public/prop/<cat>.glb. Every mesh node is named "<prop id>__<part>", one material each.
//
// A map loads only the files its props need, when it's played. Each prop's parts are joined into one geometry with
// the material colours baked into vertex colours (so all props share one material and every type stays one
// instanced mesh), then stretched to the prop's size from catalog.ts and swapped in for its stand-in. Until a file
// arrives (or if it fails) the stand-ins stay: a missing model never breaks the game.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { PropCat } from './catalog';
import { fitTo, propType, type PropType } from './props';

const loading = new Map<PropCat, Promise<string[]>>();

/** the categories (model files) a list of prop types needs */
export function catsOf(types: readonly PropType[]): PropCat[] {
    return [...new Set(types.flatMap((T) => (T.model ? [T.model.cat] : [])))];
}

/**
 * Load the files for these categories (each once) and swap their models into the prop types. Resolves with the ids
 * whose geometry changed; never rejects.
 */
export function loadPropModels(cats: readonly PropCat[], base = import.meta.env.BASE_URL + 'prop/'): Promise<string[]> {
    return Promise.all(cats.map((c) => {
        let p = loading.get(c);
        if (!p) { p = loadCat(c, base); loading.set(c, p); }
        return p;
    })).then((l) => l.flat());
}

function loadCat(cat: PropCat, base: string): Promise<string[]> {
    return new GLTFLoader().loadAsync(base + cat + '.glb').then((g) => {
        g.scene.updateMatrixWorld(true);
        const parts = new Map<string, THREE.BufferGeometry[]>();
        g.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            // a node with one material is the mesh itself; with several, its parent carries the name
            const name = m.name.includes('__') ? m.name : m.parent?.name ?? '';
            const cut = name.indexOf('__');
            if (cut <= 0) return;
            const id = name.slice(0, cut);
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            const list = parts.get(id) ?? [];
            list.push(baked(m.geometry, m.matrixWorld, mats[0] as THREE.MeshStandardMaterial));
            parts.set(id, list);
        });
        const done: string[] = [];
        for (const [id, list] of parts) {
            let T: PropType;
            try { T = propType(id); } catch { continue; }   // a model with no prop: ignore it
            if (!T.model) continue;
            const geo = fitTo(join(list), T.w, T.h, T.d);
            T.g = geo;
            done.push(id);
        }
        for (const l of parts.values()) for (const p of l) p.dispose();
        return done;
    }).catch((e: unknown) => { console.warn('prop models', cat, e); return []; });
}

/** a part in the model's frame, non-indexed, with its material's colour (times any vertex colour) on every vertex */
function baked(src: THREE.BufferGeometry, mat4: THREE.Matrix4, m: THREE.MeshStandardMaterial | undefined): THREE.BufferGeometry {
    const g = src.index ? src.toNonIndexed() : src.clone();
    g.applyMatrix4(mat4);
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position!.count, col = new Float32Array(n * 3), vc = g.attributes.color;
    const base = m?.color ? m.color.clone() : new THREE.Color(1, 1, 1);
    // something that glows keeps a little of its glow as brightness
    if (m?.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0.05) base.lerp(m.emissive, 0.5).multiplyScalar(1.3);
    for (let i = 0; i < n; i++) {
        const k = vc ? 1 : 0;
        col[i * 3] = base.r * (k ? vc!.getX(i) : 1);
        col[i * 3 + 1] = base.g * (k ? vc!.getY(i) : 1);
        col[i * 3 + 2] = base.b * (k ? vc!.getZ(i) : 1);
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', g.attributes.position!.clone());
    out.setAttribute('normal', g.attributes.normal!.clone());
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.dispose();
    return out;
}

/** join parts into one geometry (position, normal, colour) */
function join(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
    let n = 0;
    for (const g of list) n += g.attributes.position!.count;
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3);
    let o = 0;
    for (const g of list) {
        P.set(g.attributes.position!.array as Float32Array, o); N.set(g.attributes.normal!.array as Float32Array, o); C.set(g.attributes.color!.array as Float32Array, o);
        o += g.attributes.position!.count * 3;
    }
    const G = new THREE.BufferGeometry();
    G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    G.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    G.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    return G;
}
