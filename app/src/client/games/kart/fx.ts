// Kart particles: one instanced mesh of little cubes for smoke, sparks, dust and confetti, and one of thin
// wind streaks hanging in the air ahead of the kart you follow (you blast through them at speed).

import * as THREE from 'three';

interface P { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number; size: number; color: THREE.Color; grav: number; grow: number; rot: number }
interface S { p: THREE.Vector3; h: number; life: number; len: number }

export class KartFx {
    readonly mesh: THREE.InstancedMesh;
    readonly streaks: THREE.InstancedMesh;
    private list: P[] = [];
    private sList: S[] = [];
    private dmy = new THREE.Object3D();
    private zero = new THREE.Matrix4().makeScale(0, 0, 0);
    private drawn = 0;

    constructor(parent: THREE.Object3D, readonly max = 1000, readonly sMax = 160) {
        this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false }), max);
        this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        const c = new THREE.Color('#fff');
        for (let i = 0; i < max; i++) { this.mesh.setMatrixAt(i, this.zero); this.mesh.setColorAt(i, c); }
        parent.add(this.mesh);
        this.streaks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.07, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false }), sMax);
        this.streaks.frustumCulled = false; this.streaks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        for (let i = 0; i < sMax; i++) this.streaks.setMatrixAt(i, this.zero);
        parent.add(this.streaks);
    }

    add(p: THREE.Vector3, v: THREE.Vector3, life: number, size: number, color: string, grav = 0, grow = 0): void {
        if (this.list.length >= this.max) this.list.shift();
        this.list.push({ p: p.clone(), v, life, max: life, size, color: new THREE.Color(color), grav, grow, rot: Math.random() * 3 });
    }

    /** `rate` 0..1+ = how fast the followed kart goes (0 = no streaks), at `pos` heading `h` */
    update(dt: number, follow: { pos: THREE.Vector3; h: number; speed: number } | null, rate: number): void {
        const dmy = this.dmy, z = this.zero;
        let w = 0;
        for (const q of this.list) { q.life -= dt; if (q.life > 0) { q.v.y -= q.grav * dt; q.p.addScaledVector(q.v, dt); q.rot += dt * 4; this.list[w++] = q; } }
        this.list.length = w;
        // only the slots in use (and the ones that just went out of use) need writing
        const upto = Math.max(w, this.drawn);
        for (let i = 0; i < upto; i++) {
            const q = this.list[i];
            if (!q) { this.mesh.setMatrixAt(i, z); continue; }
            const k = q.life / q.max, s = q.size * (q.grow ? 1 + (1 - k) * q.grow : k);
            dmy.position.copy(q.p); dmy.rotation.set(q.rot, q.rot * 0.7, 0); dmy.scale.setScalar(s); dmy.updateMatrix();
            this.mesh.setMatrixAt(i, dmy.matrix); this.mesh.setColorAt(i, q.color);
        }
        this.drawn = w;
        this.mesh.count = w;
        this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
        // wind streaks: thin lines hanging in the air ahead of you; you blast through them
        if (follow && rate > 0) {
            const sp = Math.abs(follow.speed), n = Math.floor(rate * 90 * dt + Math.random());
            const f = new THREE.Vector3(Math.sin(follow.h), 0, Math.cos(follow.h)), r = new THREE.Vector3(Math.cos(follow.h), 0, -Math.sin(follow.h));
            for (let k = 0; k < n; k++) {
                if (this.sList.length >= this.sMax) this.sList.shift();
                const ang = Math.random() * Math.PI * 2, rad = 4 + Math.random() * 10;
                const p = follow.pos.clone().addScaledVector(f, 40 + Math.random() * 50).addScaledVector(r, Math.cos(ang) * rad * 1.6).add(new THREE.Vector3(0, 3 + Math.sin(ang) * rad * 0.7, 0));
                this.sList.push({ p, h: follow.h, life: 0.6, len: 4 + sp * 0.08 });
            }
        }
        w = 0; for (const s of this.sList) { s.life -= dt; if (s.life > 0) this.sList[w++] = s; } this.sList.length = w;
        for (let i = 0; i < this.sMax; i++) {
            const s = this.sList[i];
            if (!s) { this.streaks.setMatrixAt(i, z); continue; }
            dmy.position.copy(s.p); dmy.rotation.set(0, s.h, 0); dmy.scale.set(1, 1, s.len * Math.min(1, s.life * 4)); dmy.updateMatrix(); this.streaks.setMatrixAt(i, dmy.matrix);
        }
        this.streaks.instanceMatrix.needsUpdate = true;
        this.streaks.count = this.sList.length;
    }

    get count(): number { return this.list.length; }

    clear(): void { this.list.length = 0; this.sList.length = 0; }

    dispose(): void {
        for (const m of [this.mesh, this.streaks]) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }
    }
}
