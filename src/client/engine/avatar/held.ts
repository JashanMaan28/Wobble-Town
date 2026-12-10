// Something held in the right hand: for now the phone (the town's phone, ui/phone). A chunky little handset built
// from a few boxes, made once and shared by every avatar; each avatar gets its own group on its right arm the first
// time it holds it. While held, the arm comes up in front of the chest as if looking at the screen.

import * as THREE from 'three';
import { ease, lerp } from '../math';
import type { AvatarMesh } from './build';

/** 0 nothing, 1 the phone */
export type Held = number;

let parts: { geo: THREE.BufferGeometry; mat: THREE.Material; at: [number, number, number] }[] | null = null;

function phoneParts() {
    if (parts) return parts;
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    const mat = (color: string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.1, ...o });
    parts = [
        // the case, its screen (facing the holder: -z when the arm is up), a camera bump on the back and a home button
        { geo: box(0.82, 1.5, 0.16), mat: mat('#25283a'), at: [0, 0, 0] },
        { geo: box(0.7, 1.24, 0.02), mat: mat('#6fd3ff', { emissive: '#3aa8ff', emissiveIntensity: 0.9, roughness: 0.2 }), at: [0, 0.05, -0.085] },
        { geo: box(0.24, 0.24, 0.06), mat: mat('#111320'), at: [-0.2, 0.5, 0.1] },
        { geo: box(0.18, 0.05, 0.02), mat: mat('#c9d4ff'), at: [0, -0.64, -0.085] },
    ];
    return parts;
}

const phones = new WeakMap<AvatarMesh, THREE.Group>();
/** how far forward the arm holding it is raised (radians, negative = forward) */
const ARM_X = -1.15;

function phoneOn(av: AvatarMesh): THREE.Group {
    let g = phones.get(av);
    if (g) return g;
    g = new THREE.Group();
    for (const p of phoneParts()) {
        const m = new THREE.Mesh(p.geo, p.mat);
        m.position.set(...p.at);
        m.castShadow = false;
        g.add(m);
    }
    // in the right arm's space (shoulder at the origin, the hand at y = -2). The arm is raised ARM_X rad forward, so this
    // puts the phone upright at chest height just above the hand, screen toward the face, nudged in toward the middle.
    g.position.set(0.25, -1.6, 0.6);
    g.rotation.set(-ARM_X, 0, -0.2);
    av.armR.add(g);
    phones.set(av, g);
    return g;
}

/** states in which the arm holds the phone up (otherwise the phone stays put away) */
const UP = new Set(['idle', 'walk', 'jump', 'fall', 'sit', 'swim']);

/** after animateAvatar: show or hide what's held and raise the arm holding it */
export function poseHeld(av: AvatarMesh, held: Held, st: string, dt: number): void {
    const g = phones.get(av);
    const up = held === 1 && UP.has(st);
    if (!up) { if (g) g.visible = false; return; }
    const ph = phoneOn(av);
    ph.visible = true;
    const f = ease(0.35, dt);
    av.armR.rotation.x = lerp(av.armR.rotation.x, ARM_X, f);
    av.armR.rotation.z = lerp(av.armR.rotation.z, 0.35, f);
}
