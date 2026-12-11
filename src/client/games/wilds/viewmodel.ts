// The first-person hand: your sleeve and what you hold, in a little scene of its own drawn over the world
// (from the world scene's onAfterRender), with a walking bob, a swing when you dig or hit, and a dip when you
// build or eat.

import * as THREE from 'three';
import type { AvatarConfig } from '../../engine/avatar';
import { isBlock } from './blocks';
import { disposeLook, heldMesh } from './looks';
import type { IconSheet } from './icons';

export class ViewModel {
    readonly scene = new THREE.Scene();
    readonly cam = new THREE.PerspectiveCamera(70, 1, 0.01, 10);
    private root = new THREE.Group();
    private item: THREE.Group | null = null;
    private arm: THREE.Group;
    private held = -1;
    private t = 0; private bob = 0;
    swingT = 0; useT = 0;
    visible = false;
    still = false;
    private amb = new THREE.HemisphereLight('#ffffff', '#555566', 1.6);

    constructor(av: AvatarConfig, private atlas: THREE.Texture, private glow: THREE.Texture, private icons: IconSheet | null) {
        this.scene.add(this.amb);
        const d = new THREE.DirectionalLight('#ffffff', 1.2); d.position.set(1, 2, 1); this.scene.add(d);
        this.scene.add(this.root);
        const sleeve = av.shirt?.style === 'tank' ? av.skin : av.shirt?.color || '#3d8bff', skin = av.skin || '#f1c27d';
        this.arm = new THREE.Group();
        const a1 = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.32), new THREE.MeshLambertMaterial({ color: sleeve })); a1.position.z = 0.2; this.arm.add(a1);
        const a2 = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.135, 0.14), new THREE.MeshLambertMaterial({ color: skin })); a2.position.z = -0.03; this.arm.add(a2);
        this.arm.position.set(0.06, -0.12, 0.12); this.arm.rotation.set(0.45, 0.35, 0);
        this.root.add(this.arm);
    }

    /** how bright the world is around you (the hand gets dark in caves and at night) */
    set light(k: number) { this.amb.intensity = 0.4 + k * 1.3; }

    update(dt: number, held: number, speed: number, grounded: boolean, aspect: number, show: boolean): void {
        this.visible = show;
        if (!show) return;
        if (this.cam.aspect !== aspect) { this.cam.aspect = aspect; this.cam.updateProjectionMatrix(); }
        if (held !== this.held) {
            this.held = held; disposeLook(this.item); this.item = null;
            if (held) {
                const it = heldMesh(held, this.atlas, this.glow, this.icons);
                if (isBlock(held)) { it.scale.setScalar(0.22); it.position.set(0.0, -0.02, -0.14); it.rotation.set(0.15, 0.75, 0); }
                else { it.scale.setScalar(0.26); it.position.set(0.02, 0.08, -0.12); it.rotation.set(0.2, 1.5, 0.15); }
                this.item = it; this.root.add(it);
            }
        }
        this.arm.visible = true;
        this.t += dt;
        if (this.swingT > 0) this.swingT = Math.max(0, this.swingT - dt);
        if (this.useT > 0) this.useT = Math.max(0, this.useT - dt);
        const mv = grounded && speed > 0.5 && !this.still;
        if (mv) this.bob += dt * speed * 1.7;
        const bx = mv ? Math.sin(this.bob) * 0.025 : 0, by = mv ? -Math.abs(Math.cos(this.bob)) * 0.025 : (this.still ? 0 : Math.sin(this.t * 2) * 0.004);
        const sw = this.swingT > 0 ? Math.sin((1 - this.swingT / 0.25) * Math.PI) : 0;
        const us = this.useT > 0 ? Math.sin((1 - this.useT / 0.2) * Math.PI) : 0;
        this.root.position.set(0.42 + bx - sw * 0.14, -0.4 + by + sw * 0.1 - us * 0.08, -0.82 - sw * 0.12 + us * 0.05);
        this.root.rotation.set(-sw * 1.0 - us * 0.3, sw * 0.5, sw * 0.3);
    }

    render(renderer: THREE.WebGLRenderer): void {
        if (!this.visible) return;
        renderer.clearDepth();
        renderer.render(this.scene, this.cam);
    }

    dispose(): void { disposeLook(this.item); this.item = null; disposeLook(this.arm); }
}
