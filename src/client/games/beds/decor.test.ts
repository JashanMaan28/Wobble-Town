// The map backdrops (public/beds/<map>.glb, built from art/sculta/beds): each one loads into a handful of merged
// meshes, stays out of the space people play in, and is light enough for a Chromebook.

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { N, VOID_Y } from './constants';
import { makeDecor } from './decor';
import { MAP_INFO, THEME_IDS } from './mapinfo';

/** a backdrop file, parsed (read from disk: the tests run in Node, whose types the client doesn't have) */
async function parse(map: string): Promise<GLTF> {
    const fs = await import(/* @vite-ignore */ 'node:' + 'fs') as { readFileSync(p: URL): Uint8Array };
    const b = fs.readFileSync(new URL(`../../../../public/beds/${map}.glb`, import.meta.url));
    const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    return new Promise((ok, no) => new GLTFLoader().parse(ab, '', ok, no));
}

describe('map backdrops', () => {
    it('every map that says it has one loads into a few merged meshes, outside the playable space', async () => {
        const withDecor = THEME_IDS.filter((m) => MAP_INFO[m].decor);
        expect(withDecor.length).toBeGreaterThanOrEqual(4);
        for (const map of withDecor) {
            const gl = await parse(map);
            const world = new THREE.Group(), d = makeDecor(world);
            d.fill(gl.scene);
            d.update(12.5);
            world.updateMatrixWorld(true);
            const meshes: THREE.Mesh[] = [];
            d.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
            // few draw calls, cheap materials, the block-pixel texture coordinates
            expect(meshes.length, map).toBeGreaterThan(2);
            expect(meshes.length, map).toBeLessThanOrEqual(20);
            let tris = 0;
            const p = new THREE.Vector3();
            for (const m of meshes) {
                expect(m.material, map).toBeInstanceOf(THREE.MeshLambertMaterial);
                expect(m.geometry.attributes.uv, map).toBeTruthy();
                expect(m.castShadow).toBe(false);
                tris += (m.geometry.index?.count ?? m.geometry.attributes.position!.count) / 3;
                // in grid blocks: nothing inside the arena's square above where you fall out
                const pos = m.geometry.attributes.position!, idx = m.geometry.index;
                const n = idx ? idx.count : pos.count;
                for (let t = 0; t < n; t += 3) {
                    let x0 = Infinity, x1 = -Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
                    for (let k = 0; k < 3; k++) {
                        p.fromBufferAttribute(pos, idx ? idx.getX(t + k) : t + k).applyMatrix4(m.matrixWorld);
                        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
                    }
                    if (y1 > VOID_Y && x1 > -1 && x0 < N + 1 && z1 > -1 && z0 < N + 1) throw new Error(`${map}: ${(m.material as THREE.Material).name || 'a part'} reaches into the arena near ${x0.toFixed(0)}, ${y1.toFixed(0)}, ${z0.toFixed(0)}`);
                }
            }
            expect(tris, map).toBeLessThan(16000);
            d.dispose();
            expect(world.children.length).toBe(0);
        }
    });
});
