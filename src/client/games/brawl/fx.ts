// Brawl's effects, drawn the old way: glowing additive particles in one instanced mesh (the glow pass makes them
// pop), and short-lived meshes for rings, blasts, pillars, lightning bolts and each champion's special visuals.

import * as THREE from 'three';
import type { Fighter, Fx, FxHandle, ProjKind, V3 } from './model';

const V = THREE.Vector3;
const hdr = (hex: string, k: number): THREE.Color => new THREE.Color(hex).multiplyScalar(k);
const addMat = (col: THREE.Color, op = 1): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });

function makeGeo() {
    const g = {
        fist: new THREE.SphereGeometry(0.45, 12, 8), ring: new THREE.RingGeometry(1.7, 2.25, 40), fxRing: new THREE.RingGeometry(0.86, 1, 56),
        sph: new THREE.SphereGeometry(1, 20, 14), ico: new THREE.IcosahedronGeometry(1, 0), box: new THREE.BoxGeometry(1, 1, 1),
        cyl: new THREE.CylinderGeometry(1, 1, 1, 16, 1, true), cone: new THREE.ConeGeometry(1, 1, 18, 1, true), shard: new THREE.ConeGeometry(0.45, 2.6, 6),
        crescent: new THREE.TorusGeometry(2.4, 0.38, 6, 22, Math.PI), disc: new THREE.CircleGeometry(1, 32), rock: new THREE.DodecahedronGeometry(1, 0),
    };
    g.shard.rotateX(Math.PI / 2);
    return g;
}
export type BrawlGeo = ReturnType<typeof makeGeo>;

/** the shared geometry of brawl's effects and fighter extras (made once, kept for the page's life: it's small) */
let GEO: BrawlGeo | null = null;
export const brawlGeo = (): BrawlGeo => GEO ??= makeGeo();

interface Live { m: THREE.Object3D; t: number; life: number; upd?: (m: THREE.Object3D, t: number, dt: number) => void; mats: THREE.Material[] }
interface Part { p: V3; v: V3; life: number; max: number; size: number; c: THREE.Color; grav: number; drag: number; rot: number }

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class BrawlFx implements Fx {
    private G = brawlGeo();
    private live: Live[] = [];
    private parts: Part[];
    private head = 0;
    private mesh: THREE.InstancedMesh;
    private dm = new THREE.Object3D();
    private tc = new THREE.Color();

    /** `max` glowing particles at once (fewer on weak devices) */
    constructor(private parent: THREE.Object3D, readonly max = 1500) {
        this.mesh = new THREE.InstancedMesh(this.G.ico, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), max);
        this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        const c = new THREE.Color(0, 0, 0);
        for (let i = 0; i < max; i++) { this.mesh.setMatrixAt(i, ZERO); this.mesh.setColorAt(i, c); }
        parent.add(this.mesh);
        this.parts = Array.from({ length: max }, () => ({ p: new V(), v: new V(), life: 0, max: 1, size: 1, c: new THREE.Color(), grav: 0, drag: 0, rot: 0 }));
    }

    // ---------- particles ----------
    particle(p: V3, v: V3, life: number, size: number, hex: string, k: number, grav = 0, drag = 0): void {
        const q = this.parts[this.head]; this.head = (this.head + 1) % this.max;
        q.p.copy(p); q.v.copy(v); q.life = q.max = life; q.size = size; q.c.set(hex).multiplyScalar(k); q.grav = grav; q.drag = drag; q.rot = Math.random() * 3;
    }

    burst(p: V3, hex: string, n: number, spd: number, size = 0.6, life = 0.5, grav = 0, k = 2.2): void {
        const v = new V();
        for (let i = 0; i < n; i++) {
            v.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(spd * (0.4 + Math.random() * 0.8));
            this.particle(p, v, life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.8), hex, k, grav, 2);
        }
    }

    // ---------- one-off meshes ----------
    private add(m: THREE.Object3D, life: number, upd?: Live['upd'], mats: THREE.Material[] = []): THREE.Object3D {
        this.parent.add(m);
        m.traverse((o) => { const mm = (o as THREE.Mesh).material as THREE.Material | undefined; if (mm && !mats.includes(mm)) mats.push(mm); });
        this.live.push({ m, t: 0, life, upd, mats });
        return m;
    }

    ring(pos: V3, hex: string, r1: number, dur = 0.45, k = 2.2): void {
        const m = new THREE.Mesh(this.G.fxRing, addMat(hdr(hex, k))); m.position.copy(pos); m.position.y += 0.3; m.rotation.x = -Math.PI / 2;
        this.add(m, dur, (o, t) => { const e = 1 - Math.pow(1 - t, 3); o.scale.setScalar(Math.max(0.01, r1 * e)); m.material.opacity = 1 - t; });
    }

    blast(pos: V3, hex: string, r1: number, dur = 0.4, k = 1.6): void {
        const m = new THREE.Mesh(this.G.sph, addMat(hdr(hex, k), 0.8)); m.position.copy(pos);
        this.add(m, dur, (o, t) => { o.scale.setScalar(Math.max(0.01, r1 * (1 - Math.pow(1 - t, 2.5)))); m.material.opacity = 0.8 * (1 - t); });
    }

    pillar(pos: V3, hex: string, h: number, r: number, dur = 0.6, k = 1.8): void {
        const m = new THREE.Mesh(this.G.cyl, addMat(hdr(hex, k), 0.8)); m.position.copy(pos); m.position.y += h / 2;
        this.add(m, dur, (o, t) => { o.scale.set(r * (1 - t * 0.6), h * Math.min(1, t * 6), r * (1 - t * 0.6)); m.material.opacity = 0.85 * (1 - t); });
    }

    bolt(a: V3, b: V3, hex: string, dur = 0.25, w = 0.35): void {
        const g = new THREE.Group(), mat = addMat(hdr(hex, 3.5)), n = 7, pts = [a.clone()];
        const d = b.clone().sub(a), side = new V(-d.z, 0, d.x).normalize();
        for (let i = 1; i < n; i++) pts.push(a.clone().addScaledVector(d, i / n).addScaledVector(side, (Math.random() - 0.5) * 2.4).add(new V(0, (Math.random() - 0.5) * 2.4, 0)));
        pts.push(b.clone());
        for (let i = 0; i < n; i++) { const p0 = pts[i], p1 = pts[i + 1], s = new THREE.Mesh(this.G.box, mat); s.position.copy(p0).lerp(p1, 0.5); s.scale.set(w, w, p0.distanceTo(p1) + 0.2); s.lookAt(p1); g.add(s); }
        this.add(g, dur, (_o, t) => { mat.opacity = Math.random() < 0.3 ? 0.3 : 1 - t; });
    }

    // ---------- projectiles and the champions' own visuals ----------
    private handle<T extends THREE.Object3D>(m: T, mats: THREE.Material[]): T & FxHandle {
        this.parent.add(m);
        const h = m as T & FxHandle;
        h.dispose = () => { m.removeFromParent(); for (const x of mats) x.dispose(); };
        return h;
    }

    projectile(kind: ProjKind, color: string, size: number): FxHandle {
        let m: THREE.Mesh;
        if (kind === 'boulder') { m = new THREE.Mesh(this.G.rock, new THREE.MeshStandardMaterial({ color: '#8a6a4a', roughness: 0.9, flatShading: true, emissive: '#ff7a2a', emissiveIntensity: 0.25 })); m.castShadow = true; }
        else if (kind === 'shard') m = new THREE.Mesh(this.G.shard, new THREE.MeshBasicMaterial({ color: hdr(color, 2.6) }));
        else if (kind === 'crescent') m = new THREE.Mesh(this.G.crescent, addMat(hdr(color, 2.4), 0.95));
        else m = new THREE.Mesh(this.G.sph, new THREE.MeshBasicMaterial({ color: hdr(color, 3) }));
        m.scale.setScalar(size);
        return this.handle(m, [m.material as THREE.Material]);
    }

    spike(c: V3): void {
        const sp = new THREE.Mesh(this.G.shard, new THREE.MeshBasicMaterial({ color: hdr('#bff3ff', 1.6) }));
        sp.position.copy(c); sp.rotation.x = -Math.PI / 2;
        this.add(sp, 0.6, (m, t) => { const e = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8; m.scale.set(2.2, 2.2, 2.6 * Math.max(0.05, e)); m.position.y = c.y + 3 * Math.max(0.05, e); });
    }

    storm(f: Fighter, life: number): void {
        const m = new THREE.Mesh(this.G.cyl, addMat(hdr('#9fe8ff', 0.5), 0.25));
        this.add(m, life, (o, t, dt) => { o.position.copy(f.pos); o.position.y += 6; o.scale.set(16, 12, 16); o.rotation.y += 0.2 * 60 * dt; m.material.opacity = 0.22 * (1 - Math.pow(t, 4)); });
    }

    tornado(): FxHandle {
        const g = new THREE.Group(), mats: THREE.Material[] = [];
        for (let i = 0; i < 3; i++) { const mm = addMat(hdr('#b8ffd8', 1 - i * 0.2), 0.35); mats.push(mm); const c = new THREE.Mesh(this.G.cone, mm); c.scale.set(3.4 - i * 0.6, 9, 3.4 - i * 0.6); c.position.y = 4.5; c.rotation.x = Math.PI; g.add(c); }
        return this.handle(g, mats);
    }

    hurricane(f: Fighter, life: number): void {
        const g = new THREE.Group();
        for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(this.G.fxRing, addMat(hdr('#b8ffd8', 0.9), 0.3)); r.rotation.x = -Math.PI / 2; g.add(r); }
        this.add(g, life, (o, t) => { o.position.copy(f.pos); o.children.forEach((r, i) => { r.scale.setScalar(30 * (1 - ((t * 2 + i / 3) % 1))); r.position.y = 1 + i * 3; }); });
    }

    chain(from: () => V3, to: () => V3, life: number): void {
        const line = new THREE.Mesh(this.G.box, addMat(hdr('#b56cff', 2.2), 0.9));
        this.add(line, life, (m) => { const a = from(), b = to(); m.position.copy(a).lerp(b, 0.5); m.scale.set(0.25, 0.25, Math.max(0.01, a.distanceTo(b))); m.lookAt(b); });
    }

    mark(t: Fighter, life: number): void {
        const mark = new THREE.Mesh(this.G.fxRing, addMat(hdr('#ffe24a', 2.5))); mark.rotation.x = -Math.PI / 2;
        this.add(mark, life, (m, k) => { m.position.copy(t.pos); m.position.y += 0.3; m.scale.setScalar(5 * (1 - k) + 1); mark.material.opacity = 0.5 + 0.5 * Math.sin(k * 40); });
    }

    eclipse(c: V3, life: number): void {
        const dome = new THREE.Mesh(this.G.sph, new THREE.MeshBasicMaterial({ color: '#120024', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })); dome.position.copy(c);
        const rim = new THREE.Mesh(this.G.fxRing, addMat(hdr('#b56cff', 2.4))); rim.rotation.x = -Math.PI / 2; rim.position.set(0, 0.02, 0); dome.add(rim);
        this.add(dome, life, (m, t) => { const s = 14 * Math.min(1, t * 8); m.scale.set(Math.max(0.01, s), Math.max(0.01, s * 0.7), Math.max(0.01, s)); dome.material.opacity = 0.5 * (t > 0.9 ? (1 - t) * 10 : 1); });
    }

    koBeam(p: V3, center: V3, color: string): void {
        const toC = center.clone().sub(p).normalize();
        const beam = new THREE.Mesh(this.G.box, addMat(hdr(color, 2.5), 0.9)); beam.position.copy(p).addScaledVector(toC, 30); beam.scale.set(3, 3, 60); beam.lookAt(center);
        this.add(beam, 0.6, (m, t) => { beam.material.opacity = 0.9 * (1 - t); m.scale.x = m.scale.y = 3 * (1 - t) + 0.2; });
    }

    // ---------- every frame ----------
    update(dt: number): void {
        let w = 0;
        for (const e of this.live) {
            e.t += dt; const t = Math.min(1, e.t / e.life);
            if (e.upd) e.upd(e.m, t, dt);
            if (e.t < e.life) this.live[w++] = e; else { e.m.removeFromParent(); for (const m of e.mats) m.dispose(); }
        }
        this.live.length = w;
        const dm = this.dm, mesh = this.mesh;
        for (let i = 0; i < this.max; i++) {
            const q = this.parts[i];
            if (q.life <= 0) { if (q.max > 0) { mesh.setMatrixAt(i, ZERO); q.max = 0; } continue; }
            q.life -= dt;
            if (q.life <= 0) { mesh.setMatrixAt(i, ZERO); q.max = 0; continue; }
            q.v.y -= q.grav * dt; if (q.drag) q.v.multiplyScalar(Math.exp(-q.drag * dt));
            q.p.addScaledVector(q.v, dt); q.rot += dt * 5;
            const k = q.life / q.max;
            dm.position.copy(q.p); dm.rotation.set(q.rot, q.rot * 0.7, 0); dm.scale.setScalar(q.size * (0.35 + 0.65 * k)); dm.updateMatrix();
            mesh.setMatrixAt(i, dm.matrix); mesh.setColorAt(i, this.tc.copy(q.c).multiplyScalar(k));
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    /** how many effects are alive (tests and the debug hook) */
    get count(): number { return this.live.length; }

    dispose(): void {
        for (const e of this.live) { e.m.removeFromParent(); for (const m of e.mats) m.dispose(); }
        this.live = [];
        this.mesh.removeFromParent(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose();
    }
}

/** effects that draw nothing (the tests, and a fallback) */
export class NullFx implements Fx {
    particle(): void {}
    burst(): void {}
    ring(): void {}
    blast(): void {}
    pillar(): void {}
    bolt(): void {}
    projectile(): FxHandle { return nullHandle(); }
    spike(): void {}
    storm(): void {}
    tornado(): FxHandle { return nullHandle(); }
    hurricane(): void {}
    chain(): void {}
    mark(): void {}
    eclipse(): void {}
    koBeam(): void {}
}

function nullHandle(): FxHandle {
    const o = new THREE.Object3D() as THREE.Object3D & FxHandle;
    o.dispose = () => {};
    return o;
}
