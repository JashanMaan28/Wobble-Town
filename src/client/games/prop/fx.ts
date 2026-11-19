// Effects and small meshes: sparks, the blaster's foam beam, confetti, the foam blaster (in a seeker's hand and in
// first person), and the outline round the prop you'd copy. Sparks and beams come from pools, so a firefight makes
// nothing new.

import * as THREE from 'three';
import { Effects } from '../../engine/fx';

interface Spark { m: THREE.Mesh; vx: number; vy: number; vz: number; life: number; w: number }
interface Beam { m: THREE.Mesh; core: THREE.Mesh; life: number; max: number }

export class PropFx {
    private sparkGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    private beamGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
    private sparkMats = new Map<string, THREE.MeshBasicMaterial>();
    private sparks: Spark[] = [];
    private sparkPool: Spark[] = [];
    private beams: Beam[] = [];
    private beamPool: Beam[] = [];
    private confettiFx: Effects;

    constructor(private parent: THREE.Object3D, private max: number) {
        this.beamGeo.translate(0, 0.5, 0);
        this.confettiFx = new Effects(parent);
    }

    private sparkMat(c: string): THREE.MeshBasicMaterial {
        let m = this.sparkMats.get(c);
        if (!m) { m = new THREE.MeshBasicMaterial({ color: c }); this.sparkMats.set(c, m); }
        return m;
    }

    /** little cubes flying out of a point */
    burst(p: THREE.Vector3, color: string, n = 8, speed = 12): void {
        const mat = this.sparkMat(color);
        for (let i = 0; i < n && this.sparks.length < this.max; i++) {
            const s = this.sparkPool.pop() ?? { m: new THREE.Mesh(this.sparkGeo, mat), vx: 0, vy: 0, vz: 0, life: 0, w: 8 };
            s.m.material = mat; s.m.position.copy(p);
            s.vx = (Math.random() - 0.5) * speed; s.vy = Math.random() * speed * 0.8; s.vz = (Math.random() - 0.5) * speed;
            s.life = 0.25 + Math.random() * 0.2;
            this.parent.add(s.m); this.sparks.push(s);
        }
    }

    /** the foam beam from the blaster to where it hit */
    beam(from: THREE.Vector3, to: THREE.Vector3, color: string, width = 0.07): void {
        const d = to.clone().sub(from), L = d.length(); if (L < 0.01) return;
        let b = this.beamPool.pop();
        if (!b) {
            const m = new THREE.Mesh(this.beamGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
            const core = new THREE.Mesh(this.beamGeo, new THREE.MeshBasicMaterial({ color: '#fff6d8', transparent: true, opacity: 0.8, depthWrite: false }));
            core.scale.set(0.4, 1, 0.4); m.add(core);
            b = { m, core, life: 0, max: 0.06 };
        }
        (b.m.material as THREE.MeshBasicMaterial).color.set(color);
        b.m.position.copy(from); b.m.scale.set(width, L, width);
        b.m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
        b.life = b.max = 0.06;
        this.parent.add(b.m); this.beams.push(b);
    }

    confetti(p: THREE.Vector3): void { this.confettiFx.confetti(p.x, p.y, p.z); }

    update(dt: number): void {
        for (let i = this.sparks.length - 1; i >= 0; i--) {
            const f = this.sparks[i]!;
            f.life -= dt; f.vy -= 40 * dt;
            const k = 1 - 1.2 * dt; f.vx *= k; f.vy *= k; f.vz *= k;
            f.m.position.x += f.vx * dt; f.m.position.y += f.vy * dt; f.m.position.z += f.vz * dt;
            f.m.rotation.x += f.w * dt; f.m.rotation.y += f.w * 0.7 * dt;
            if (f.life <= 0) { f.m.removeFromParent(); this.sparks[i] = this.sparks[this.sparks.length - 1]!; this.sparks.pop(); this.sparkPool.push(f); }
        }
        for (let i = this.beams.length - 1; i >= 0; i--) {
            const b = this.beams[i]!; b.life -= dt;
            const k = Math.max(0, b.life / b.max);
            (b.m.material as THREE.MeshBasicMaterial).opacity = 0.7 * k; (b.core.material as THREE.MeshBasicMaterial).opacity = 0.8 * k;
            if (b.life <= 0) { b.m.removeFromParent(); this.beams.splice(i, 1); this.beamPool.push(b); }
        }
        this.confettiFx.update(dt);
    }

    dispose(): void {
        for (const s of this.sparks) s.m.removeFromParent();
        for (const b of [...this.beams, ...this.beamPool]) { b.m.removeFromParent(); (b.m.material as THREE.Material).dispose(); (b.core.material as THREE.Material).dispose(); }
        this.sparks = []; this.sparkPool = []; this.beams = []; this.beamPool = [];
        for (const m of this.sparkMats.values()) m.dispose();
        this.sparkGeo.dispose(); this.beamGeo.dispose();
        this.confettiFx.dispose();
    }
}

/** the foam blaster in a seeker's right hand (hangs from the arm, pointing along it) */
export function gunMesh(): THREE.Group {
    const g = new THREE.Group();
    const o = new THREE.MeshStandardMaterial({ color: '#ff8a2b', roughness: 0.45 }), b = new THREE.MeshStandardMaterial({ color: '#3b8cff', roughness: 0.45 }), y = new THREE.MeshStandardMaterial({ color: '#ffd23f', roughness: 0.5 });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, yy: number, z: number) => { const mm = new THREE.Mesh(geo, m); mm.position.set(x, yy, z); mm.castShadow = true; g.add(mm); };
    add(new THREE.BoxGeometry(0.4, 1.3, 0.5), o, 0, -2.3, 0.15); add(new THREE.CylinderGeometry(0.16, 0.16, 1.1, 10), b, 0, -3.3, 0.22); add(new THREE.BoxGeometry(0.3, 0.3, 0.55), y, 0, -2.0, 0.5);
    return g;
}

/** the blaster you see in first person (points down -z, in camera space) */
export function viewModel(): THREE.Group {
    const g = new THREE.Group(), M = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 });
    const add = (geo: THREE.BufferGeometry, c: string, x: number, y: number, z: number, rx = 0) => { const m = new THREE.Mesh(geo, M(c)); m.position.set(x, y, z); m.rotation.x = rx; g.add(m); };
    add(new THREE.BoxGeometry(0.16, 0.17, 0.5), '#ff8a2b', 0, 0, 0);
    add(new THREE.CylinderGeometry(0.045, 0.045, 0.36, 12), '#3b8cff', 0, 0.03, -0.4, Math.PI / 2);
    add(new THREE.BoxGeometry(0.09, 0.2, 0.11), '#ffd23f', 0, -0.16, 0.1, 0.35);
    add(new THREE.BoxGeometry(0.17, 0.06, 0.3), '#3b8cff', 0, 0.11, 0.02);
    add(new THREE.SphereGeometry(0.05, 10, 8), '#ff5f7e', 0, 0.03, -0.6);
    return g;
}

/** free a group made by gunMesh or viewModel */
export function disposeGroup(g: THREE.Object3D): void {
    g.removeFromParent();
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
}

/** the yellow outline round the prop a hider is aiming at */
export function outline(): THREE.LineSegments {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: '#ffe14a', depthTest: false, transparent: true }));
    box.dispose();
    l.renderOrder = 20;
    return l;
}
