// A map's backdrop: the blocky scenery round and under the arena (a lava sea with basalt spires, airships and
// floating towers, giant jungle trees and mushrooms, pyramids in the sand), modelled in Sculta (art/sculta/beds) and
// served from public/beds/<map>.glb. Only the played map's file is fetched, when its match is built; until it
// arrives (or if it can't) there's just sky. It is never part of the grid: nothing collides with it, and it sits
// outside the playable square or far down in the void.
//
// A file's nodes are "<map>__<part>", positions baked, in blocks, with Sculta's origin where people stand in the
// middle of the arena (MID, Y0, MID). On load every mesh that shares a material is merged into one, the materials
// become cheap Lambert ones and every face gets a 16-pixel noise texture once per block, so the backdrop has the
// blocks' pixel look for a handful of draw calls. Parts named "<map>__drift..." circle the arena slowly and parts
// named "<map>__bob..." float up and down; those stay one mesh each.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Y0 } from './constants';
import { MID } from './map';
import { MAP_INFO, type ThemeId } from './mapinfo';

export interface Decor {
    readonly group: THREE.Group;
    /** move the drifting and bobbing parts (t in seconds) */
    update(t: number): void;
    dispose(): void;
}

interface Mover { m: THREE.Mesh; kind: 'drift' | 'bob'; phase: number; y: number }

/** a 16 x 16 speckle with a faint edge, repeated once per block */
function noiseTex(): THREE.Texture | null {
    try {
        const cv = document.createElement('canvas'); cv.width = cv.height = 16;
        const g = cv.getContext('2d'); if (!g) return null;
        const img = g.createImageData(16, 16);
        let seed = 4242; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
            const edge = x === 0 || y === 0 || x === 15 || y === 15;
            const v = Math.round(255 * (edge ? 0.8 : 0.86 + rnd() * 0.14)), o = (y * 16 + x) * 4;
            img.data[o] = img.data[o + 1] = img.data[o + 2] = v; img.data[o + 3] = 255;
        }
        g.putImageData(img, 0, 0);
        const tex = new THREE.CanvasTexture(cv);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    } catch { return null; }
}

/** texture coordinates from the positions (in blocks), along the two axes each face lies in */
function blockUV(geo: THREE.BufferGeometry): void {
    const p = geo.attributes.position as THREE.BufferAttribute, n = geo.attributes.normal as THREE.BufferAttribute | undefined;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
        const ax = n ? Math.abs(n.getX(i)) : 0, ay = n ? Math.abs(n.getY(i)) : 1, az = n ? Math.abs(n.getZ(i)) : 0;
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        if (ax >= ay && ax >= az) { uv[i * 2] = z; uv[i * 2 + 1] = y; } else if (ay >= az) { uv[i * 2] = x; uv[i * 2 + 1] = z; } else { uv[i * 2] = x; uv[i * 2 + 1] = y; }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** a mesh's geometry in the file's frame with only what we draw: position, normal and our uv */
function bake(m: THREE.Mesh): THREE.BufferGeometry {
    const geo = m.geometry.clone();
    geo.applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    blockUV(geo);
    return geo;
}

/** an empty backdrop in `parent` (the world group, in blocks); `fill` puts a loaded file's scene into it */
export function makeDecor(parent: THREE.Object3D): Decor & { fill(scene: THREE.Object3D): void; readonly gone: boolean } {
    const group = new THREE.Group();
    group.position.set(MID, Y0, MID);
    group.name = 'decor';
    parent.add(group);
    const movers: Mover[] = [];
    const mats = new Map<string, THREE.MeshLambertMaterial>();
    let tex: THREE.Texture | null = null, gone = false;

    const material = (src: THREE.Material): THREE.MeshLambertMaterial => {
        let m = mats.get(src.name);
        if (m) return m;
        const s = src as THREE.MeshStandardMaterial;
        tex ??= noiseTex();
        m = new THREE.MeshLambertMaterial({ color: s.color ?? '#ffffff', map: tex, transparent: s.transparent, opacity: s.opacity });
        if (s.emissive && (s.emissive.r || s.emissive.g || s.emissive.b)) { m.emissive.copy(s.emissive); m.emissiveIntensity = s.emissiveIntensity ?? 1; }
        m.name = src.name;
        mats.set(src.name, m);
        return m;
    };
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
        geo.computeBoundingSphere();
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = false; mesh.receiveShadow = false;
        mesh.matrixAutoUpdate = false; mesh.updateMatrix();
        group.add(mesh);
        return mesh;
    };

    return {
        group,
        get gone() { return gone; },
        fill(scene) {
            scene.updateMatrixWorld(true);
            const still = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
            const found: THREE.Mesh[] = [];
            scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) found.push(o as THREE.Mesh); });
            for (const m of found) {
                // a node with one material is the mesh itself; with several, its parent carries the name
                const name = m.name.includes('__') ? m.name : m.parent?.name ?? '';
                if (!name.includes('__')) continue;
                const part = name.slice(name.indexOf('__') + 2);
                const src = Array.isArray(m.material) ? m.material[0]! : m.material, mat = material(src), geo = bake(m);
                if (part.startsWith('drift') || part.startsWith('bob')) {
                    // drift: turns about the arena's upright axis. bob<n>: floats up and down, in step with the other bob<n> parts
                    const kind = part.startsWith('drift') ? 'drift' : 'bob';
                    geo.computeBoundingBox();
                    const y = geo.boundingBox!.getCenter(new THREE.Vector3()).y;
                    if (kind === 'bob') geo.translate(0, -y, 0);
                    const mesh = add(geo, mat);
                    if (kind === 'bob') { mesh.position.y = y; mesh.updateMatrix(); }
                    movers.push({ m: mesh, kind, phase: (parseInt(part.slice(3), 10) || 0) * 2.1, y: kind === 'bob' ? y : 0 });
                    continue;
                }
                let s = still.get(mat.uuid);
                if (!s) still.set(mat.uuid, s = { mat, geos: [] });
                s.geos.push(geo);
            }
            // everything that stays put: one mesh per material
            for (const { mat, geos } of still.values()) {
                const merged = geos.length > 1 ? mergeGeometries(geos, false) : geos[0]!;
                if (merged) { add(merged, mat); if (merged !== geos[0]) for (const g of geos) g.dispose(); }
            }
            scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose()); } });
        },
        update(t) {
            for (const v of movers) {
                if (v.kind === 'drift') v.m.rotation.y = t * 0.012;
                else v.m.position.y = v.y + Math.sin(t * 0.6 + v.phase) * 1.2;
                v.m.updateMatrix();
            }
        },
        dispose() {
            gone = true;
            group.removeFromParent();
            group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
            for (const m of mats.values()) m.dispose();
            mats.clear(); movers.length = 0;
            tex?.dispose(); tex = null;
        },
    };
}

/** the backdrop of a map: fetches public/beds/<map>.glb (only for maps that have one) and fills in when it arrives */
export function loadDecor(map: ThemeId, parent: THREE.Object3D, base = import.meta.env.BASE_URL + 'beds/'): Decor {
    const d = makeDecor(parent);
    if (MAP_INFO[map].decor) {
        new GLTFLoader().loadAsync(base + map + '.glb')
            .then((gl) => { if (!d.gone) d.fill(gl.scene); })
            .catch((e: unknown) => { console.warn('beds decor', map, e); });
    }
    return d;
}
