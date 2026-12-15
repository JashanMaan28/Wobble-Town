import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SHOP_ITEMS } from '../../../shared/shop';
import { buildDrop } from './procedural';
import { randomAvatar } from './items';

const DROP_IDS = SHOP_ITEMS.filter((i) => i.drop).map((i) => i.id);

function build(id: string) {
    const parent = new THREE.Group(), meshes: THREE.Mesh[] = [], keys: string[] = [];
    const add = (p: THREE.Object3D, m: THREE.Mesh) => { p.add(m); meshes.push(m); return m; };
    const mats = new Map<string, THREE.Material>();
    const mat = (k: string, make: () => THREE.Material) => { keys.push(k); let m = mats.get(k); if (!m) { m = make(); mats.set(k, m); } return m; };
    const ok = buildDrop(id, parent, add, mat, 0.2);
    return { ok, parent, meshes, keys };
}

describe('Wobble RNG drops drawn in code', () => {
    it('keeps the original seven fallbacks available without the model bundles', () => {
        for (const id of ['rng_pendant', 'rng_halo', 'rng_visor', 'rng_wisp', 'rng_wings', 'rng_crown', 'rng_rift']) {
            expect(DROP_IDS).toContain(id);
            const { ok, meshes, keys } = build(id);
            expect(ok, id).toBe(true);
            expect(meshes.length, id).toBeGreaterThan(0);
            // every material goes through the avatar's counted cache, so it's freed with the avatar
            expect(keys.length, id).toBe(meshes.length);
            expect(keys.every((k) => k.startsWith('drop|')), id).toBe(true);
            for (const m of meshes) {
                const pos = m.geometry.getAttribute('position');
                expect(pos.count, id).toBeGreaterThan(0);
                for (let i = 0; i < pos.array.length; i++) expect(Number.isFinite(pos.array[i]), id).toBe(true);
            }
        }
        expect(build('fedora').ok).toBe(false);
        expect(build('halo').ok).toBe(false);
    });

    it('shares its geometry between avatars', () => {
        const a = build('rng_crown'), b = build('rng_crown');
        expect(a.meshes.map((m) => m.geometry)).toEqual(b.meshes.map((m) => m.geometry));
    });

    it('sits where it is worn: hats over the head, back items behind the body', () => {
        const box = (id: string) => { const { parent } = build(id); parent.updateMatrixWorld(true); return new THREE.Box3().setFromObject(parent); };
        // the head's top is at y 1.33 of the head pivot; the body's back is at z -0.5
        expect(box('rng_halo').min.y).toBeGreaterThan(1.33);
        expect(box('rng_crown').max.y).toBeGreaterThan(1.6);
        expect(box('rng_rift').max.z).toBeLessThan(-0.5);
        expect(box('rng_wings').max.z).toBeLessThan(0);
        expect(box('rng_pendant').max.z).toBeGreaterThan(0.5);
    });

    it('is never handed out at random', () => {
        for (let i = 0; i < 300; i++) {
            const a = randomAvatar('x');
            for (const v of [a.hat, a.faceAcc, a.neck, a.shoulder, a.back]) expect(DROP_IDS).not.toContain(v);
        }
    });
});
