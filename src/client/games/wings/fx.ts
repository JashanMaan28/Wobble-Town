// Effects (the old wgMakeFx / wgExplode / wgFxStep): tracers as one instanced mesh, fire and smoke as two pools of
// soft points, fireballs, and pieces of plane that tumble down trailing smoke.

import * as THREE from 'three';
import { makeCanvas } from '../../engine';
import type { FxSys } from './rules';

const V3 = THREE.Vector3;

interface Part { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; r: number; g: number; b: number; grav: number }
interface Pool { o: THREE.Points; g: THREE.BufferGeometry; P: Float32Array; C: Float32Array; n: number; cs: number; list: Part[] }
interface Boom { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; max: number; s: number }
interface Debris { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3; t: number }

const MAX_BUL = 700;

export class WingsFx {
    private bul: THREE.InstancedMesh;
    private pools: Record<FxSys, Pool>;
    private ball = new THREE.SphereGeometry(1, 14, 10);
    private box = new THREE.BoxGeometry(1, 1, 1);
    private dot: THREE.CanvasTexture;
    private booms: Boom[] = [];
    private debris: Debris[] = [];
    private mats = new Map<string, THREE.MeshStandardMaterial>();
    private O = new THREE.Object3D();
    private col = new THREE.Color();

    constructor(private parent: THREE.Object3D, lite: boolean, private height: (x: number, z: number) => number) {
        this.bul = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.5, 9), new THREE.MeshBasicMaterial({ color: '#ffe680' }), MAX_BUL);
        this.bul.frustumCulled = false; this.bul.count = 0; parent.add(this.bul);
        const c = makeCanvas(64, 64), g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.5, 'rgba(255,255,255,0.7)'); r.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = r; g.fillRect(0, 0, 64, 64);
        this.dot = new THREE.CanvasTexture(c);
        this.pools = { fire: this.pool(lite ? 600 : 1400, true, 9), smoke: this.pool(lite ? 400 : 900, false, 16) };
    }

    private pool(n: number, add: boolean, size: number): Pool {
        const cs = add ? 3 : 4, g = new THREE.BufferGeometry(), P = new Float32Array(n * 3), C = new Float32Array(n * cs);
        for (let i = 0; i < n; i++) P[i * 3 + 1] = -9999;
        g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, cs));
        const o = new THREE.Points(g, new THREE.PointsMaterial({ size, map: this.dot, vertexColors: true, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true }));
        o.frustumCulled = false; this.parent.add(o);
        return { o, g, P, C, n, cs, list: [] };
    }

    part(sys: FxSys, p: THREE.Vector3, v: THREE.Vector3, life: number, col: string, grav = 0): void {
        const S = this.pools[sys]; if (S.list.length >= S.n) S.list.shift();
        const c = this.col.set(col);
        S.list.push({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, life, max: life, r: c.r, g: c.g, b: c.b, grav });
    }

    burst(p: THREE.Vector3, n: number, col: string | string[], spd: number, life: number, sys: FxSys = 'fire', grav = 0): void {
        const v = new V3();
        for (let i = 0; i < n; i++) {
            v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(spd * (0.3 + Math.random() * 0.8));
            this.part(sys, p, v, life * (0.6 + Math.random() * 0.6), Array.isArray(col) ? col[(Math.random() * col.length) | 0]! : col, grav);
        }
    }

    private mat(c: string): THREE.MeshStandardMaterial {
        let m = this.mats.get(c);
        if (!m) this.mats.set(c, m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));
        return m;
    }

    /** a plane (big) or a missile (small) blows up: fireball, sparks, smoke, and for a plane flying pieces */
    explode(p: THREE.Vector3, col: string, big: boolean): void {
        const mat = new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
        const m = new THREE.Mesh(this.ball, mat); m.position.copy(p); this.parent.add(m);
        this.booms.push({ m, mat, t: 0, max: big ? 0.7 : 0.35, s: big ? 34 : 14 });
        this.burst(p, big ? 150 : 40, ['#ffd23f', '#ff7a1a', '#ff3b1a', '#ffffff'], big ? 90 : 50, big ? 1.1 : 0.6);
        this.burst(p, big ? 70 : 20, ['#6b6b6b', '#8a8a8a', '#565656'], big ? 30 : 18, big ? 2.6 : 1.4, 'smoke', -6);
        if (big) for (let i = 0; i < 10; i++) {
            const d = new THREE.Mesh(this.box, this.mat(i % 3 ? col : '#2b2e35'));
            d.scale.set(1 + Math.random() * 3, 0.6 + Math.random(), 1 + Math.random() * 4);
            d.position.copy(p); this.parent.add(d);
            this.debris.push({ m: d, v: new V3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(110), w: new V3(Math.random() * 8, Math.random() * 8, Math.random() * 8), t: 0 });
        }
    }

    /** move everything on; `bullets` are drawn as tracers */
    update(dt: number, bullets: readonly { p: THREE.Vector3; v: THREE.Vector3 }[]): void {
        for (const S of Object.values(this.pools)) {
            const L = S.list, d = Math.pow(0.5, dt);
            for (let i = L.length - 1; i >= 0; i--) {
                const p = L[i]!; p.life -= dt; if (p.life <= 0) { L.splice(i, 1); continue; }
                p.vy -= p.grav * dt; p.vx *= d; p.vy *= d; p.vz *= d; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
            }
            for (let i = 0; i < S.n; i++) {
                const p = L[i];
                if (p) {
                    S.P[i * 3] = p.x; S.P[i * 3 + 1] = p.y; S.P[i * 3 + 2] = p.z;
                    const c = i * S.cs;
                    if (S.cs === 3) { const k = Math.min(1, p.life / p.max * 1.6); S.C[c] = p.r * k; S.C[c + 1] = p.g * k; S.C[c + 2] = p.b * k; }
                    else { S.C[c] = p.r; S.C[c + 1] = p.g; S.C[c + 2] = p.b; S.C[c + 3] = Math.min(1, p.life / p.max * 1.5) * 0.55; }
                } else S.P[i * 3 + 1] = -9999;
            }
            (S.g.attributes.position as THREE.BufferAttribute).needsUpdate = true; (S.g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
        }
        for (let i = this.booms.length - 1; i >= 0; i--) {
            const b = this.booms[i]!; b.t += dt; const k = b.t / b.max;
            b.m.scale.setScalar(b.s * (0.3 + k)); b.mat.opacity = 1 - k;
            if (k >= 1) { b.m.removeFromParent(); b.mat.dispose(); this.booms.splice(i, 1); }
        }
        const up = new V3(0, 6, 0);
        for (let i = this.debris.length - 1; i >= 0; i--) {
            const d = this.debris[i]!; d.t += dt; d.v.y -= 60 * dt; d.m.position.addScaledVector(d.v, dt); d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt;
            if (Math.random() < 0.5) this.part('smoke', d.m.position, up, 1.2, '#5a5a5a');
            if (d.t > 3 || d.m.position.y < this.height(d.m.position.x, d.m.position.z)) { d.m.removeFromParent(); this.debris.splice(i, 1); }
        }
        // tracers
        const O = this.O; let n = 0;
        for (const b of bullets) { if (n >= MAX_BUL) break; O.position.copy(b.p); O.lookAt(b.p.x + b.v.x, b.p.y + b.v.y, b.p.z + b.v.z); O.updateMatrix(); this.bul.setMatrixAt(n++, O.matrix); }
        this.bul.count = n; this.bul.instanceMatrix.needsUpdate = true;
    }

    clear(): void {
        for (const S of Object.values(this.pools)) S.list.length = 0;
        for (const b of this.booms) { b.m.removeFromParent(); b.mat.dispose(); }
        for (const d of this.debris) d.m.removeFromParent();
        this.booms = []; this.debris = [];
        this.bul.count = 0;
    }

    dispose(): void {
        this.clear();
        this.bul.removeFromParent(); this.bul.geometry.dispose(); (this.bul.material as THREE.Material).dispose(); this.bul.dispose();
        for (const S of Object.values(this.pools)) { S.o.removeFromParent(); S.g.dispose(); (S.o.material as THREE.Material).dispose(); }
        this.dot.dispose(); this.ball.dispose(); this.box.dispose();
        for (const m of this.mats.values()) m.dispose();
    }
}
