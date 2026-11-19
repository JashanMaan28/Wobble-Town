// Effects in block units (inside the scaled world group): block bits, sparks, smoke and the explosion flash.
// All particles are one instanced mesh. Low quality keeps fewer of them.

import * as THREE from 'three';
import { BLOCKS } from './constants';
import type { Grid } from './grid';

interface Part { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; r: number; g: number; b: number; grav: number; glow: number }
interface Boom { m: THREE.Mesh; t: number; max: number; s: number }

const BIT_COL: Record<string, string> = { wool: '#eeeeee', planks: '#b8904f', brick: '#d6d2bb', glass: '#d9f2ff', obsidian: '#2b1b42', bed: '#ffffff' };
const MAP_COL: Record<number, string> = { 1: '#62ac40', 2: '#86603f', 3: '#808084' };

export class BedsFx {
    readonly im: THREE.InstancedMesh;
    private list: Part[] = [];
    private booms: Boom[] = [];
    private max: number;
    private M = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private p = new THREE.Vector3(); private c = new THREE.Color();
    private boomGeo = new THREE.SphereGeometry(1, 14, 10);
    /** fewer particles (low quality) */
    low = false;

    constructor(private parent: THREE.Object3D, private grid: Grid, cap = 700) {
        this.max = cap;
        this.im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#ffffff' }), cap);
        this.im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
        this.im.count = 0; this.im.frustumCulled = false;
        parent.add(this.im);
    }

    part(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, col: string, grav = 18, glow = 0): void {
        const L = this.list, cap = this.low ? this.max / 3 : this.max;
        if (L.length >= cap) L.shift();
        this.c.set(col);
        L.push({ x, y, z, vx, vy, vz, life, max: life, size, r: this.c.r, g: this.c.g, b: this.c.b, grav, glow });
    }

    burst(x: number, y: number, z: number, n: number, col: string | string[], spd = 3, life = 0.6, size = 0.12, grav = 18): void {
        if (this.low) n = Math.ceil(n / 2);
        for (let q = 0; q < n; q++) {
            const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, s = spd * (0.3 + Math.random() * 0.7), r = Math.sqrt(1 - u * u);
            this.part(x, y, z, Math.cos(a) * r * s, u * s + spd * 0.4, Math.sin(a) * r * s, life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.8), Array.isArray(col) ? col[(Math.random() * col.length) | 0]! : col, grav);
        }
    }

    bits(i: number, j: number, k: number, id: number): void {
        const Bd = BLOCKS[id]; if (!Bd) return;
        const col = Bd.tint || BIT_COL[Bd.kind] || MAP_COL[id] || '#999999';
        for (let q = 0; q < (this.low ? 6 : 14); q++) this.part(i + Math.random(), j + Math.random(), k + Math.random(), (Math.random() - 0.5) * 4, Math.random() * 4 + 1, (Math.random() - 0.5) * 4, 0.5 + Math.random() * 0.4, 0.1 + Math.random() * 0.08, col);
    }

    boom(x: number, y: number, z: number, r: number): void {
        const m = new THREE.Mesh(this.boomGeo, new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        m.position.set(x, y, z); this.parent.add(m); this.booms.push({ m, t: 0, max: 0.45, s: r * 1.1 });
        this.burst(x, y, z, 40, ['#ffd23f', '#ff7a1a', '#ff3b1a', '#ffffff'], r * 4, 0.6, 0.18, 4);
        for (let q = 0; q < (this.low ? 10 : 26); q++) this.part(x + (Math.random() - 0.5) * r, y + (Math.random() - 0.5) * r, z + (Math.random() - 0.5) * r, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 1 + Math.random(), 0.35 + Math.random() * 0.3, Math.random() < 0.5 ? '#6b6b6b' : '#8a8a8a', -1.5);
    }

    step(dt: number): void {
        const L = this.list, g = this.grid;
        for (let n = L.length - 1; n >= 0; n--) {
            const P = L[n]!; P.life -= dt; if (P.life <= 0) { L.splice(n, 1); continue; }
            P.vy -= P.grav * dt; P.x += P.vx * dt; P.y += P.vy * dt; P.z += P.vz * dt;
            if (P.grav > 0 && g.solidH(Math.floor(P.x), Math.floor(P.y), Math.floor(P.z)) >= 1) { P.y = Math.floor(P.y) + 1.01; P.vy *= -0.3; P.vx *= 0.6; P.vz *= 0.6; }
        }
        let k = 0;
        for (const P of L) {
            const f = Math.min(1, P.life / P.max * 2);
            this.p.set(P.x, P.y, P.z); this.s.setScalar(P.size * (P.grav < 0 ? (2 - f) : f)); this.M.compose(this.p, this.q, this.s); this.im.setMatrixAt(k, this.M);
            this.c.setRGB(P.r, P.g, P.b); if (P.glow) this.c.multiplyScalar(1 + P.glow * f); this.im.setColorAt(k, this.c); k++;
        }
        this.im.count = k; this.im.instanceMatrix.needsUpdate = true; if (this.im.instanceColor) this.im.instanceColor.needsUpdate = true;
        for (let n = this.booms.length - 1; n >= 0; n--) {
            const b = this.booms[n]!; b.t += dt; const kk = b.t / b.max;
            b.m.scale.setScalar(b.s * (0.3 + kk)); (b.m.material as THREE.MeshBasicMaterial).opacity = 1 - kk;
            if (kk >= 1) { b.m.removeFromParent(); (b.m.material as THREE.Material).dispose(); this.booms.splice(n, 1); }
        }
    }

    get count(): number { return this.list.length; }

    dispose(): void {
        for (const b of this.booms) { b.m.removeFromParent(); (b.m.material as THREE.Material).dispose(); }
        this.booms = []; this.list = [];
        this.im.removeFromParent(); this.im.geometry.dispose(); (this.im.material as THREE.Material).dispose(); this.im.dispose();
        this.boomGeo.dispose();
    }
}
