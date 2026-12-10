// Track scenery made in Sculta (art/sculta/kart/<set>, built into public/kart/<set>.glb): trees, barns, shops, palms,
// chalets, cones, signs... Each set loads the first time a track needs it and is kept for the page (the meshes share
// these geometries and materials: never dispose them). The scenery asks for its sets when a track is built and plants
// the props as instanced meshes when they arrive, so a race never waits for them.
//
// A prop is in its own frame: standing on y = 0 round its origin, its front facing +Z (Sculta's -Y), long pieces
// (fences, barriers, rails) running along X, 6 studs long.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type PropSet = 'common' | 'farm' | 'woods' | 'city' | 'beach' | 'alpine';

export interface PropPart { geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[] }
export interface Prop { id: string; parts: PropPart[]; box: THREE.Box3 }

const props = new Map<string, Prop>();
const sets = new Map<PropSet, Promise<boolean>>();

/** a prop by id ('oak', 'cone'...), or 'id:m' for its mirror image; null if its set isn't loaded */
export function prop(id: string): Prop | null {
    const p = props.get(id);
    if (p || !id.endsWith(':m')) return p ?? null;
    const base = props.get(id.slice(0, -2));
    if (!base) return null;
    const m: Prop = { id, parts: base.parts.map((q) => ({ geo: mirrorX(q.geo), mat: q.mat })), box: base.box.clone() };
    props.set(id, m);
    return m;
}

/** a copy of a geometry flipped left to right, with its triangles turned so they still face out */
function mirrorX(g: THREE.BufferGeometry): THREE.BufferGeometry {
    const c = g.clone();
    c.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
    const idx = c.index;
    if (idx) { for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, a); } idx.needsUpdate = true; }
    else {
        for (const name of Object.keys(c.attributes)) {
            const at = c.attributes[name] as THREE.BufferAttribute, n = at.itemSize;
            for (let i = 0; i < at.count; i += 3) for (let k = 0; k < n; k++) { const v = at.getComponent(i + 1, k); at.setComponent(i + 1, k, at.getComponent(i + 2, k)); at.setComponent(i + 2, k, v); }
            at.needsUpdate = true;
        }
    }
    return c;
}

/** load a set (once per page). Resolves false if it couldn't be loaded; never rejects. */
export function loadPropSet(set: PropSet, base = import.meta.env.BASE_URL + 'kart/'): Promise<boolean> {
    let p = sets.get(set);
    if (p) return p;
    p = new GLTFLoader().loadAsync(base + set + '.glb').then((g) => {
        g.scene.updateMatrixWorld(true);
        const found: THREE.Mesh[] = [];
        g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) found.push(o as THREE.Mesh); });
        for (const m of found) {
            const name = m.name.includes('__') ? m.name : m.parent?.name ?? '';
            const cut = name.indexOf('__');
            if (cut <= 0) continue;
            const id = name.slice(0, cut);
            const geo = m.geometry.clone();
            geo.applyMatrix4(m.matrixWorld);
            geo.computeBoundingBox(); geo.computeBoundingSphere();
            let pr = props.get(id);
            if (!pr) props.set(id, pr = { id, parts: [], box: new THREE.Box3() });
            pr.parts.push({ geo, mat: m.material });
            pr.box.union(geo.boundingBox!);
        }
        return true;
    }).catch((e: unknown) => { console.warn('kart props', set, e); return false; });
    sets.set(set, p);
    return p;
}

/** where one copy of a prop goes: position, turn about y, size */
export interface Placing { x: number; y: number; z: number; ry: number; s: number }

/**
 * Plant every copy of a prop at once: one instanced mesh per part. The meshes are marked `userData.shared`, so whoever
 * frees the scene leaves the prop's geometry and materials alone.
 */
export function plant(id: string, at: readonly Placing[], into: THREE.Object3D, shadows: boolean): THREE.InstancedMesh[] {
    const pr = prop(id);
    if (!pr || !at.length) return [];
    const d = new THREE.Object3D(), out: THREE.InstancedMesh[] = [];
    for (const part of pr.parts) {
        const im = new THREE.InstancedMesh(part.geo, part.mat, at.length);
        at.forEach((p, n) => { d.position.set(p.x, p.y, p.z); d.rotation.set(0, p.ry, 0); d.scale.setScalar(p.s); d.updateMatrix(); im.setMatrixAt(n, d.matrix); });
        im.instanceMatrix.needsUpdate = true;
        im.computeBoundingSphere();
        im.castShadow = shadows; im.receiveShadow = true;
        im.userData.shared = true;
        into.add(im); out.push(im);
    }
    return out;
}
