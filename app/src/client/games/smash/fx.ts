// What flies around the court: the shuttle (with its glow, shadow, drop line, ring and trail), the gold aim ring,
// the landing mark, the wall mark for bank shots, particles, Tremor's rocks and the Rally Banner. All in the
// stadium group (metres).

import * as THREE from 'three';
import { canvasTex } from '../../engine/textures';
import { lerp } from '../../engine/math';
import { std } from './arena';
import { HW, L, SMS } from './rules';

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** a dark outline: a back-face copy of every solid mesh, a little bigger (other players in team colour, the shuttle in pink) */
export function outline(root: THREE.Object3D, color: string, t = 0.14): THREE.MeshBasicMaterial {
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
    const list: THREE.Mesh[] = [];
    root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.userData.smOut || !m.geometry) return;
        const mm = m.material as THREE.Material;
        if (mm && (mm.transparent || mm.side === THREE.DoubleSide) && !m.userData.outlineDS) return;
        list.push(m);
    });
    for (const m of list) {
        const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox();
        const bb = g.boundingBox!, sz = new THREE.Vector3(), c = new THREE.Vector3(); bb.getSize(sz); bb.getCenter(c);
        const o = new THREE.Mesh(g, mat); o.userData.smOut = true; o.castShadow = false; o.raycast = () => { /* not pickable */ };
        o.scale.set((sz.x + 2 * t) / Math.max(sz.x, 1e-3), (sz.y + 2 * t) / Math.max(sz.y, 1e-3), (sz.z + 2 * t) / Math.max(sz.z, 1e-3));
        o.position.set(c.x * (1 - o.scale.x), c.y * (1 - o.scale.y), c.z * (1 - o.scale.z));
        m.add(o);
    }
    return mat;
}

interface Part { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; r: number; g: number; b: number; grav: number }

export class CourtFx {
    readonly dot: THREE.CanvasTexture;
    readonly sh = new THREE.Group();
    private shOutline: THREE.MeshBasicMaterial;
    private shadow: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
    private shRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
    private drop: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
    readonly land: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
    readonly wallMark: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
    readonly aim: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
    private trail: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
    readonly trailMat: THREE.LineBasicMaterial;
    private trailPts: number[] = [];
    private shGlow: THREE.Sprite;
    private parts: Part[] = [];
    private pMax: number;
    private pPos: Float32Array;
    private pCol: Float32Array;
    private pg = new THREE.BufferGeometry();
    private pts: THREE.Points;
    private rocks: { m: THREE.Mesh; t: number }[] = [];
    private rockGeo = new THREE.ConeGeometry(0.5, 1.6, 6);
    private rockMat = std('#7d6a5a', { roughness: 0.9, flatShading: true });
    private flag = new THREE.Group();
    private cloth: THREE.Mesh;
    private flagT = 0;
    private owned: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];

    constructor(private G: THREE.Group, low: boolean) {
        const own = <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(x: T): T => { this.owned.push(x); return x; };
        this.dot = own(canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.5, 'rgba(255,255,255,0.8)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }, false));
        // the shuttle
        const sh = this.sh;
        const cork = new THREE.Mesh(own(new THREE.SphereGeometry(0.05, 14, 10)), own(std('#ffffff', { roughness: 0.4, emissive: '#ffffff', emissiveIntensity: 0.25 }))); cork.position.z = 0.05; sh.add(cork);
        const band = new THREE.Mesh(own(new THREE.CylinderGeometry(0.052, 0.052, 0.025, 14)), own(std('#f1c40f'))); band.rotation.x = Math.PI / 2; band.position.z = 0.02; sh.add(band);
        const skirt = new THREE.Mesh(own(new THREE.ConeGeometry(0.11, 0.17, 16, 1, true)), own(new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.92, side: THREE.DoubleSide, roughness: 0.6 })));
        skirt.rotation.x = Math.PI / 2; skirt.position.z = -0.06; sh.add(skirt);
        sh.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
        skirt.userData.outlineDS = true;
        this.shOutline = own(outline(sh, '#ff2d95', 0.022));
        sh.scale.setScalar(3.0); G.add(sh);
        const blob = (r: number, c: string, op: number) => { const m = new THREE.Mesh(own(new THREE.CircleGeometry(r, 20)), own(new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: op, depthWrite: false }))); m.rotation.x = -Math.PI / 2; G.add(m); return m; };
        this.shadow = blob(0.22, '#000', 0.35); this.shadow.position.y = 0.025;
        this.shRing = new THREE.Mesh(own(new THREE.RingGeometry(0.32, 0.44, 28)), own(new THREE.MeshBasicMaterial({ color: '#ff2d95', transparent: true, opacity: 0.8, depthWrite: false }))); this.shRing.rotation.x = -Math.PI / 2; G.add(this.shRing);
        this.drop = new THREE.Mesh(own(new THREE.CylinderGeometry(0.018, 0.018, 1, 6)), own(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false }))); G.add(this.drop);
        const ring = (a: number, b: number, c: string) => { const m = new THREE.Mesh(own(new THREE.RingGeometry(a, b, 32)), own(new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false }))); m.rotation.x = -Math.PI / 2; G.add(m); return m; };
        this.land = ring(0.3, 0.42, '#ffffff'); this.land.position.y = 0.03;
        this.wallMark = ring(0.35, 0.55, '#00e5ff'); this.wallMark.rotation.set(0, Math.PI / 2, 0); this.wallMark.material.side = THREE.DoubleSide;   // where a bank shot hits the glass
        this.aim = ring(0.55, 0.75, '#f1c40f'); this.aim.position.y = 0.035;
        const tg = own(new THREE.BufferGeometry()); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(26 * 3), 3));
        this.trailMat = own(new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55 }));
        this.trail = new THREE.Line(tg, this.trailMat); this.trail.frustumCulled = false; G.add(this.trail);
        // particles
        this.pMax = low ? 250 : 500;
        this.pPos = new Float32Array(this.pMax * 3); this.pCol = new Float32Array(this.pMax * 3);
        this.pg.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3)); this.pg.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
        this.owned.push(this.pg);
        this.pts = new THREE.Points(this.pg, own(new THREE.PointsMaterial({ size: 0.22 * SMS, map: this.dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
        this.pts.frustumCulled = false; G.add(this.pts);
        this.shGlow = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: this.dot, color: '#ffe680', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.85 }))); this.shGlow.scale.setScalar(1.1); G.add(this.shGlow);
        // the Rally Banner
        this.flag.visible = false; G.add(this.flag);
        const pole = new THREE.Mesh(own(new THREE.CylinderGeometry(0.04, 0.04, 2.6, 8)), own(std('#dfe6e9', { metalness: 0.6 }))); pole.position.y = 1.3; this.flag.add(pole);
        this.cloth = new THREE.Mesh(own(new THREE.PlaneGeometry(1.0, 0.65)), own(std('#f1c40f', { side: THREE.DoubleSide, emissive: '#7a5d00', emissiveIntensity: 0.4 }))); this.cloth.position.set(0.52, 2.2, 0); this.flag.add(this.cloth);
        this.owned.push(this.rockGeo, this.rockMat);
    }

    burst(x: number, y: number, z: number, n: number, color: string, speed = 4, up = 2, life = 0.6, grav = 9): void {
        const c = new THREE.Color(color);
        for (let i = 0; i < n && this.parts.length < this.pMax; i++) {
            const a = Math.random() * Math.PI * 2;
            this.parts.push({ x, y, z, vx: Math.cos(a) * speed * rand(0.3, 1), vy: up * rand(0.3, 1.2) + rand(-0.5, 1), vz: Math.sin(a) * speed * rand(0.3, 1), life: life * rand(0.6, 1.2), max: life, r: c.r, g: c.g, b: c.b, grav });
        }
    }

    confetti(x: number, z: number): void { for (const c of ['#f1c40f', '#00d2ff', '#ff3838', '#ffffff', '#2ecc71', '#ff9ff3']) this.burst(x, 0.3, z, 12, c, 5, 9, 1.6, 7); }

    /** Tremor: rocks burst up all over the court on `side` */
    tremor(side: number): void {
        for (let i = 0; i < 12; i++) {
            const m = new THREE.Mesh(this.rockGeo, this.rockMat); m.castShadow = true;
            m.position.set(rand(-HW + 0.6, HW - 0.6), -1, side * rand(1.2, L - 0.5)); m.rotation.set(rand(-0.3, 0.3), rand(0, 6), rand(-0.3, 0.3)); m.scale.setScalar(rand(0.6, 1.2));
            this.G.add(m); this.rocks.push({ m, t: -i * 0.04 }); this.burst(m.position.x, 0.1, m.position.z, 8, '#c8a27a', 3, 4, 0.7);
        }
    }

    /** the Rally Banner, planted where it was raised */
    banner(x: number, z: number): void { this.flag.position.set(x, 0, z); this.flag.visible = true; this.flagT = 6; }

    update(dt: number, t: number): void {
        const P = this.parts;
        for (let i = P.length - 1; i >= 0; i--) {
            const p = P[i]; p.life -= dt; if (p.life <= 0) { P[i] = P[P.length - 1]; P.pop(); continue; }
            p.vy -= p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
            if (p.y < 0.03) { p.y = 0.03; p.vy *= -0.3; p.vx *= 0.7; p.vz *= 0.7; }
        }
        for (let i = 0; i < this.pMax; i++) {
            const p = P[i];
            if (p) { this.pPos[i * 3] = p.x; this.pPos[i * 3 + 1] = p.y; this.pPos[i * 3 + 2] = p.z; const k = Math.min(1, p.life / p.max * 2); this.pCol[i * 3] = p.r * k; this.pCol[i * 3 + 1] = p.g * k; this.pCol[i * 3 + 2] = p.b * k; }
            else this.pPos[i * 3 + 1] = -100;
        }
        this.pg.attributes.position.needsUpdate = true; this.pg.attributes.color.needsUpdate = true;
        for (let i = this.rocks.length - 1; i >= 0; i--) {
            const r = this.rocks[i]; r.t += dt; const k = r.t; if (k < 0) continue;
            r.m.position.y = k < 0.2 ? lerp(-1, 0.5, k / 0.2) : k < 1.8 ? 0.5 : lerp(0.5, -1.2, (k - 1.8) / 0.6);
            if (k > 2.4) { r.m.removeFromParent(); this.rocks.splice(i, 1); }
        }
        if (this.flagT > 0) { this.flagT -= dt; this.cloth.rotation.y = Math.sin(t * 5) * 0.3; if (this.flagT <= 0) this.flag.visible = false; }
    }

    /** the shuttle, its glow, shadow, drop line, ring and trail */
    shuttle(S: { px: number; py: number; pz: number; vx: number; vy: number; vz: number; held: unknown; curve: number }, rally: boolean, smash: boolean, t: number): void {
        const sh = this.sh, sp = Math.hypot(S.vx, S.vy, S.vz);
        sh.position.set(S.px, S.py, S.pz);
        // lookAt works in world space: the group is at the origin, scaled by SMS
        if (S.held) sh.lookAt(S.px * SMS, (S.py + 1) * SMS, S.pz * SMS);
        else if (sp > 0.3) sh.lookAt((S.px + S.vx) * SMS, (S.py + S.vy) * SMS, (S.pz + S.vz) * SMS);
        this.shGlow.position.set(S.px, S.py, S.pz); this.shGlow.scale.setScalar(1.0 + Math.sin(t * 8) * 0.12);
        this.shRing.position.set(S.px, 0.03, S.pz); this.shRing.scale.setScalar(1 + Math.sin(t * 8) * 0.1);
        this.drop.visible = S.py > 0.3; this.drop.position.set(S.px, S.py / 2, S.pz); this.drop.scale.y = Math.max(0.01, S.py);
        this.shadow.position.set(S.px, 0.025, S.pz); this.shadow.scale.setScalar(1 + S.py * 0.15); this.shadow.material.opacity = Math.min(0.45, Math.max(0.12, 0.45 - S.py * 0.05));
        const TP = this.trailPts;
        if (!S.held && rally) { TP.unshift(S.px, S.py, S.pz); if (TP.length > 78) TP.length = 78; } else if (TP.length) TP.length = Math.max(0, TP.length - 6);
        const arr = this.trail.geometry.attributes.position.array as Float32Array;
        for (let i = 0; i < 26; i++) { const j = Math.min(i, TP.length / 3 - 1); if (j < 0) { arr[i * 3] = S.px; arr[i * 3 + 1] = S.py; arr[i * 3 + 2] = S.pz; } else { arr[i * 3] = TP[j * 3]; arr[i * 3 + 1] = TP[j * 3 + 1]; arr[i * 3 + 2] = TP[j * 3 + 2]; } }
        this.trail.geometry.attributes.position.needsUpdate = true;
        this.trailMat.opacity = Math.min(0.8, Math.max(0, (sp - 8) / 20)); this.trailMat.color.set(smash ? '#f1c40f' : S.curve ? '#c39bff' : '#ffffff');
    }

    clearTrail(): void { this.trailPts.length = 0; }

    /** a fresh match (rematch): no rocks, no flag, no sparks */
    reset(): void {
        for (const r of this.rocks) r.m.removeFromParent();
        this.rocks = []; this.parts = []; this.flag.visible = false; this.flagT = 0; this.trailPts.length = 0;
        this.land.material.opacity = 0;
    }

    dispose(): void {
        this.reset();
        for (const o of [this.sh, this.shadow, this.shRing, this.drop, this.land, this.wallMark, this.aim, this.trail, this.pts, this.shGlow, this.flag]) o.removeFromParent();
        for (const x of this.owned) x.dispose();
        this.owned = [];
    }
}
