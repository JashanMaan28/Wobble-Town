// Instanced shadow casters get depth materials of their own, one per kind, so the shared one never switches programs
// mid-pass (shadowdepth.ts).

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { installInstancedShadowDepth } from './shadowdepth';

installInstancedShadowDepth();
const box = () => new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(), 4);

describe('instanced shadow depth', () => {
    it('gives every plain instanced mesh one shared depth material, and the coloured ones another', () => {
        const a = box(), b = box(), c = box();
        c.setColorAt(0, new THREE.Color('red'));
        expect(a.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
        expect(b.customDepthMaterial).toBe(a.customDepthMaterial);
        expect(c.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
        expect(c.customDepthMaterial).not.toBe(a.customDepthMaterial);
    });

    it('leaves plain meshes to three, and a cut-out (alpha-tested map) to the copy three makes for it', () => {
        expect(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()).customDepthMaterial).toBeUndefined();
        const leaves = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({ map: new THREE.Texture(), alphaTest: 0.5 }), 4);
        expect(leaves.customDepthMaterial).toBeUndefined();
    });

    it('keeps a depth material given to it', () => {
        const a = box(), own = new THREE.MeshDepthMaterial();
        a.customDepthMaterial = own;
        expect(a.customDepthMaterial).toBe(own);
        a.customDepthMaterial = undefined;
        expect(a.customDepthMaterial).not.toBe(own);
        expect(a.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    });
});
