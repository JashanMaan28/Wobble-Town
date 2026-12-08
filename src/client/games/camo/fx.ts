// Little effects: paint puffs behind a hider who moves during the hunt, paint splats where a seeker missed,
// the "▼ name" markers over hiders nobody found, and confetti for a find. Fewer puffs on low quality.

import * as THREE from 'three';
import { Effects, canvasTex, textSprite, disposeSprite } from '../../engine';
import { pick } from '../../engine/math';

interface Fx { m: THREE.Mesh; life: number; t: number; kind: 'puff' | 'splat'; v?: THREE.Vector3 }
interface Mark { i: number; s: THREE.Sprite }

export class CamoFx {
    private fx: Fx[] = [];
    private marks: Mark[] = [];
    private xray: Mark[] = [];
    private puffG = new THREE.BoxGeometry(0.55, 0.55, 0.55);
    private splatG = new THREE.PlaneGeometry(2.4, 2.4);
    private splatT: THREE.Texture;
    readonly confetti: Effects;
    low = false;

    constructor(private parent: THREE.Object3D) {
        this.confetti = new Effects(parent);
        this.splatT = canvasTex(64, 64, (g) => {
            g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 17, 0, 7); g.fill();
            for (let i = 0; i < 9; i++) { const a = i / 9 * 7 + Math.random(), r = 18 + Math.random() * 10; g.beginPath(); g.arc(32 + Math.cos(a) * r, 32 + Math.sin(a) * r, 3 + Math.random() * 4, 0, 7); g.fill(); }
        }, false);
    }

    puff(x: number, y: number, z: number, col: string): void {
        for (let i = 0; i < (this.low ? 1 : 2); i++) {
            const m = new THREE.Mesh(this.puffG, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9 }));
            m.position.set(x + (Math.random() - 0.5) * 1.4, y + 0.3, z + (Math.random() - 0.5) * 1.4); this.parent.add(m);
            this.fx.push({ m, life: 0.9, t: 0, kind: 'puff', v: new THREE.Vector3((Math.random() - 0.5) * 2, 2.5 + Math.random() * 2, (Math.random() - 0.5) * 2) });
        }
    }

    splat(p: THREE.Vector3, n: THREE.Vector3): void {
        const m = new THREE.Mesh(this.splatG, new THREE.MeshBasicMaterial({ map: this.splatT, color: pick(['#ff2d55', '#ffcc00', '#34c759', '#0a84ff', '#bf5af2']), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
        m.position.copy(p).addScaledVector(n, 0.05); m.lookAt(p.clone().add(n)); m.rotateZ(Math.random() * 6); this.parent.add(m);
        this.fx.push({ m, life: 7, t: 0, kind: 'splat' });
    }

    mark(i: number, name: string): void { this.marks.push({ i, s: this.label(name, '#ffd23f') }); }

    clearMarks(): void { for (const m of this.marks) disposeSprite(m.s); this.marks = []; }

    /** the admin x-ray: markers over these hiders, seen through walls (separate from the reveal's markers) */
    setXray(list: readonly { i: number; name: string }[]): void {
        for (const m of this.xray) disposeSprite(m.s);
        this.xray = list.map((h) => ({ i: h.i, s: this.label(h.name, '#7cf0ff') }));
    }

    private label(name: string, col: string): THREE.Sprite {
        const s = textSprite((g, w, h) => {
            g.font = '900 44px "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,0.75)';
            const t = '▼ ' + name; g.strokeText(t, w / 2, h / 2); g.fillStyle = col; g.fillText(t, w / 2, h / 2);
        }, 512, 72, 9, 1.27);
        s.material.depthTest = false; s.renderOrder = 10; this.parent.add(s);
        return s;
    }

    /** every frame; `where(i)` says where player i is now */
    update(dt: number, gt: number, where: (i: number) => THREE.Vector3 | null): void {
        for (let i = this.fx.length - 1; i >= 0; i--) {
            const f = this.fx[i]!; f.t += dt;
            const mat = f.m.material as THREE.MeshBasicMaterial;
            if (f.kind === 'puff') { f.m.position.addScaledVector(f.v!, dt); f.v!.multiplyScalar(1 - 2 * dt); f.m.scale.setScalar(1 + f.t * 1.5); mat.opacity = 0.9 * (1 - f.t / f.life); }
            else mat.opacity = Math.min(1, (f.life - f.t) / 1.5);
            if (f.t >= f.life) { f.m.removeFromParent(); mat.dispose(); this.fx.splice(i, 1); }
        }
        for (const mk of this.marks) { const p = where(mk.i); if (p) mk.s.position.set(p.x, p.y + 8.5 + Math.sin(gt * 5) * 0.4, p.z); }
        for (const mk of this.xray) { const p = where(mk.i); if (p) mk.s.position.set(p.x, p.y + 7 + Math.sin(gt * 5) * 0.4, p.z); }
        this.confetti.update(dt);
    }

    dispose(): void {
        for (const f of this.fx) { f.m.removeFromParent(); (f.m.material as THREE.Material).dispose(); }
        this.fx = [];
        this.clearMarks();
        this.setXray([]);
        this.confetti.dispose();
        this.puffG.dispose(); this.splatG.dispose(); this.splatT.dispose();
    }
}
