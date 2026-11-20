// A pressable 3D button fixed to the screen (CAG's UiButton3D.cs): the model from public/chess/ui/<id>/ (or a stand-in
// slab), tilted back so its thickness shows. Hover grows it a little and brightens its glow; press sinks and shrinks
// it. Motion is short and heavy, no bounce. Hit-testing uses the rest-pose bounds projected to the screen, so the
// animation never changes what is clickable.

import * as THREE from 'three';
import type { Animations } from '../view/assets';
import { playIdle } from '../view/assets';
import { BONE, approach, hex, rot } from './style';
import { Text3D } from './text3d';
import { bounds, loadUi, ownGlowMaterials, standIn } from './uiAssets';

export const TILT = 20;

export class UiButton3D {
    readonly root = new THREE.Group();
    readonly id: string;
    /** what pressing it does (HomeScreen's action names) */
    action = '';
    /** fades in on hover */
    caption: Text3D | null = null;
    interactive = true;

    private visual = new THREE.Group();
    private box = new THREE.Box3();
    private glow: { material: THREE.MeshStandardMaterial; base: number }[] = [];
    private hover = 0;
    private press = 0;
    private hoverTarget = 0;
    private pressTarget = 0;

    private constructor(id: string) {
        this.id = id;
        this.root.name = id;
        this.visual.name = 'Visual';
        this.root.add(this.visual);
    }

    /** `standIn`: size of the slab used if the model is missing */
    static async create(id: string, anims: Animations, standInSize: THREE.Vector3, standInLabel: string | null, caption: string | null = null): Promise<UiButton3D> {
        const b = new UiButton3D(id);
        const model = (await loadUi(id, true, anims)) ?? standIn(standInSize, hex('#4a4a52'), standInLabel, true);
        rot(model, -TILT, 0, 0);
        b.visual.add(model);
        for (const m of ownGlowMaterials(model)) b.glow.push({ material: m, base: m.emissiveIntensity });
        b.box = bounds(model, b.root);
        playIdle(model, anims);
        if (caption !== null) {
            b.caption = new Text3D(caption, 0.42, BONE, { ui: true });
            b.caption.alpha = 0;
            b.caption.position.set(0, b.box.min.y - 0.32, 0.3);
            b.root.add(b.caption);
        }
        return b;
    }

    private static corner = new THREE.Vector3();

    /** screen rectangle of the button at rest, in CSS pixels */
    screenRect(camera: THREE.Camera, w: number, h: number): { x0: number; y0: number; x1: number; y1: number } {
        const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        const v = UiButton3D.corner;
        for (let i = 0; i < 8; i++) {
            v.set(i & 1 ? this.box.max.x : this.box.min.x, i & 2 ? this.box.max.y : this.box.min.y, i & 4 ? this.box.max.z : this.box.min.z);
            v.applyMatrix4(this.root.matrixWorld).project(camera);
            const px = (v.x + 1) / 2 * w, py = (1 - v.y) / 2 * h;
            r.x0 = Math.min(r.x0, px); r.x1 = Math.max(r.x1, px);
            r.y0 = Math.min(r.y0, py); r.y1 = Math.max(r.y1, py);
        }
        return r;
    }

    private visibleInTree(): boolean {
        for (let o: THREE.Object3D | null = this.root; o; o = o.parent) if (!o.visible) return false;
        return true;
    }

    hit(camera: THREE.Camera, x: number, y: number, w: number, h: number): boolean {
        if (!this.interactive || !this.visibleInTree()) return false;
        const r = this.screenRect(camera, w, h);
        return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
    }

    /** follow materials that were swapped for copies (specular.ts) */
    remap(swapped: Map<THREE.Material, THREE.Material>): void {
        for (const g of this.glow) g.material = (swapped.get(g.material) as THREE.MeshStandardMaterial | undefined) ?? g.material;
    }

    setHover(on: boolean): void { this.hoverTarget = on ? 1 : 0; }
    setPressed(on: boolean): void { this.pressTarget = on ? 1 : 0; }

    update(dt: number): void {
        this.hover = approach(this.hover, this.hoverTarget, 16, dt);
        this.press = approach(this.press, this.pressTarget, 26, dt);
        this.visual.scale.setScalar(1 + 0.035 * this.hover - 0.06 * this.press);
        this.visual.position.set(0, -0.07 * this.press, 0); // in an orthographic view only screen-plane motion shows
        for (const { material, base } of this.glow) material.emissiveIntensity = base * (1 + 1.6 * this.hover + 0.8 * this.press);
        if (this.caption) this.caption.alpha = this.hover;
    }
}
