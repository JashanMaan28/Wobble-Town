// The first-person hand: your sleeve and what you hold, in a little scene of its own drawn over the world
// (the engine has no overlay pass, so the match draws it from the world scene's onAfterRender), with the old
// game's bob, swing, place, bow draw and eating.

import * as THREE from 'three';
import type { AvatarConfig } from '../../engine/avatar';
import { isBlockItem } from './constants';
import { itemKey, itemMesh, disposeGroup } from './looks';
import type { Ent } from './game';

export class ViewModel {
    readonly scene = new THREE.Scene();
    readonly cam = new THREE.PerspectiveCamera(70, 1, 0.01, 10);
    private root = new THREE.Group();
    private item: THREE.Group | null = null;
    private arm: THREE.Group | null = null;
    private key = '';
    private t = 0; private bob = 0;
    visible = false;
    /** no bobbing (reduced motion) */
    still = false;

    constructor(private atlas: THREE.Texture, private av: AvatarConfig) {
        this.scene.add(new THREE.HemisphereLight('#ffffff', '#555566', 1.6));
        const d = new THREE.DirectionalLight('#ffffff', 1.4); d.position.set(1, 2, 1); this.scene.add(d);
        this.scene.add(this.root);
    }

    setAvatar(av: AvatarConfig): void { if (av !== this.av) { this.av = av; this.key = ''; } }

    private build(e: Ent): void {
        const key = itemKey(e);
        if (this.key === key) return;
        this.key = key;
        disposeGroup(this.item, this.atlas); disposeGroup(this.arm, this.atlas);
        const sleeve = this.av.shirt?.style === 'tank' ? this.av.skin : this.av.shirt?.color || '#3d8bff', skin = this.av.skin || '#f1c27d';
        const arm = new THREE.Group();
        const a1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.3), new THREE.MeshLambertMaterial({ color: sleeve })); a1.position.z = 0.19; arm.add(a1);
        const a2 = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.125, 0.14), new THREE.MeshLambertMaterial({ color: skin })); a2.position.z = -0.03; arm.add(a2);
        this.arm = arm; this.root.add(arm);
        const it = itemMesh(this.atlas, e.held, e); it.scale.setScalar(e.held === 'bow' ? 0.3 : 0.34);
        this.item = it; this.root.add(it);
    }

    update(dt: number, e: Ent | null, aspect: number, show: boolean): void {
        this.visible = show && !!e && e.alive;
        if (!this.visible || !e) return;
        if (this.cam.aspect !== aspect) { this.cam.aspect = aspect; this.cam.updateProjectionMatrix(); }
        this.build(e);
        this.t += dt;
        const sp = Math.hypot(e.vel.x, e.vel.z), mv = e.grounded && sp > 0.5 && !this.still;
        if (mv) this.bob += dt * sp * 1.7;
        const bx = mv ? Math.sin(this.bob) * 0.025 : 0, by = mv ? -Math.abs(Math.cos(this.bob)) * 0.025 : (this.still ? 0 : Math.sin(this.t * 2) * 0.004);
        const sw = e.swingT > 0 ? Math.sin((1 - e.swingT / 0.25) * Math.PI) : 0;
        const draw = e.drawT > 0 ? Math.min(1, e.drawT) : 0, eat = e.eatT > 0 ? 1 : 0;
        const R = this.root;
        R.position.set(0.42 + bx - sw * 0.14 - draw * 0.24, -0.4 + by + sw * 0.1 + eat * (0.14 + Math.sin(this.t * 20) * 0.02), -0.82 - sw * 0.12 + draw * 0.1);
        R.rotation.set(-sw * 1.0 + eat * 0.6, sw * 0.5 + draw * 0.4, sw * 0.3);
        if (this.arm) { this.arm.position.set(0.06, -0.12, 0.12); this.arm.rotation.set(0.45, 0.35, 0); }
        if (this.item) {
            const k = e.held;
            if (isBlockItem(k) || k === 'tnt') { this.item.position.set(0.02, -0.02, -0.12); this.item.rotation.set(0.1, 0.7, 0); }
            else if (k === 'bow') { this.item.position.set(-0.08, -0.08, -0.15); this.item.rotation.set(0, 0.15, 0.6); const s = this.item.userData.string as THREE.Object3D | undefined; if (s) s.position.x = -draw * 0.18; }
            else if (k === 'fireball' || k === 'apple' || k === 'pearl') { this.item.position.set(0.0, -0.07, -0.08); this.item.rotation.set(0, 0, 0); this.item.scale.setScalar(0.26); }
            else { this.item.position.set(0.02, -0.1, -0.1); this.item.rotation.set(-0.55, -0.2, 0.25); }
        }
    }

    render(renderer: THREE.WebGLRenderer): void {
        if (!this.visible) return;
        renderer.clearDepth();
        renderer.render(this.scene, this.cam);
    }

    dispose(): void { disposeGroup(this.item, this.atlas); disposeGroup(this.arm, this.atlas); this.item = this.arm = null; this.key = ''; }
}
