// Little effects: confetti (the obby finish, wins). Pieces come from a pool, so nothing is made per frame.

import * as THREE from 'three';

const COLS = ['#ff2d55', '#ffcc00', '#34c759', '#0a84ff', '#bf5af2'];

interface Piece { m: THREE.Mesh; vx: number; vy: number; vz: number; life: number; w: number }

export class Effects {
    private geo = new THREE.PlaneGeometry(0.5, 0.3);
    private mats = COLS.map((c) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    private live: Piece[] = [];
    private pool: Piece[] = [];

    constructor(private parent: THREE.Object3D) {}

    confetti(x: number, y: number, z: number, n = 60): void {
        for (let i = 0; i < n; i++) {
            const p = this.pool.pop() ?? { m: new THREE.Mesh(this.geo, this.mats[0]), vx: 0, vy: 0, vz: 0, life: 0, w: 0 };
            p.m.material = this.mats[(Math.random() * this.mats.length) | 0]!;
            p.m.position.set(x, y + 6, z);
            p.vx = (Math.random() - 0.5) * 30; p.vy = 20 + Math.random() * 25; p.vz = (Math.random() - 0.5) * 30;
            p.life = 3; p.w = Math.random() * 10;
            this.parent.add(p.m);
            this.live.push(p);
        }
    }

    update(dt: number): void {
        for (let i = this.live.length - 1; i >= 0; i--) {
            const f = this.live[i]!;
            f.life -= dt; f.vy -= 40 * dt;
            const drag = 1 - 1.2 * dt;
            f.vx *= drag; f.vy *= drag; f.vz *= drag;
            f.m.position.x += f.vx * dt; f.m.position.y += f.vy * dt; f.m.position.z += f.vz * dt;
            f.m.rotation.x += f.w * dt; f.m.rotation.y += f.w * 0.7 * dt;
            if (f.life <= 0) { f.m.removeFromParent(); this.live[i] = this.live[this.live.length - 1]!; this.live.pop(); this.pool.push(f); }
        }
    }

    dispose(): void {
        for (const p of this.live) p.m.removeFromParent();
        this.live = []; this.pool = [];
        this.geo.dispose();
        for (const m of this.mats) m.dispose();
    }
}
