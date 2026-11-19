// The stadium, as the old game built it: the court with its lines, the net, the glass side walls with lit rails,
// scrolling LED boards, the stands full of a blocky crowd that jumps when someone scores, the roof, the light
// trusses and two jumbotrons with the score. A group in metres, scaled up by SMS to studs. Low quality builds
// fewer rows of crowd.

import * as THREE from 'three';
import { canvasTex } from '../../engine/textures';
import { COL, HW, L, NET, SMS } from './rules';

export const std = (color: string, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/** the stadium light (the old SM_LIGHT) */
export const LIGHT = { top: '#060c26', bot: '#17296b', fog: '#0b1640', near: 260, far: 900, sun: '#ffffff', sunInt: 2.3, elev: 1.25, az: 0.6, hemiSky: '#d6e8ff', hemiGnd: '#24346e', hemi: 1.35, exposure: 1.1, bloom: [0.35, 0.9] as const, stars: 0.3 };

interface CrowdOne { x: number; y: number; z: number; ry: number; ph: number; sp: number }

export class Arena {
    readonly group = new THREE.Group();
    private led: THREE.CanvasTexture;
    private jumbo: THREE.CanvasTexture;
    private crowd: { n: number; base: CrowdOne[]; body: THREE.InstancedMesh; head: THREE.InstancedMesh };
    /** the crowd jumps harder for a while after a point */
    hype = 0;
    private shown = '';

    constructor(low: boolean) {
        const G = this.group;
        G.scale.setScalar(SMS);
        const plane = (w: number, d: number, m: THREE.Material, y: number) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m); p.rotation.x = -Math.PI / 2; p.position.y = y; p.receiveShadow = true; G.add(p); return p; };
        plane(110, 110, std('#16245a', { roughness: 0.85 }), 0);
        plane(HW * 2 + 2.4, L * 2 + 7, std('#c9576f', { roughness: 0.7 }), 0.004);
        plane(HW * 2, L * 2 + 5.4, std('#2fae9f', { roughness: 0.55 }), 0.007);
        plane(HW * 2, L * 2, std('#47d3c3', { roughness: 0.5 }), 0.01);
        const lineMat = std('#ffffff', { roughness: 0.4, emissive: '#ffffff', emissiveIntensity: 0.15 });
        const line = (x0: number, z0: number, x1: number, z1: number, w = 0.07) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(Math.abs(x1 - x0) + w, Math.abs(z1 - z0) + w), lineMat); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, 0.014, (z0 + z1) / 2); m.receiveShadow = true; G.add(m); };
        line(-HW, -L, -HW, L); line(HW, -L, HW, L);
        for (const s of [1, -1]) {
            line(-HW, s * L, HW, s * L); line(-HW, s * (L - 0.76), HW, s * (L - 0.76), 0.05); line(-HW, s * 2.0, HW, s * 2.0); line(0, s * 2.0, 0, s * L);
            line(-HW + 0.46, s * 2.0, -HW + 0.46, s * L, 0.05); line(HW - 0.46, s * 2.0, HW - 0.46, s * L, 0.05);
        }
        // the net
        const netTex = canvasTex(512, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(20,20,30,0.9)'; g.lineWidth = 1.4; for (let x = 0; x <= w; x += 8) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y <= h; y += 8) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } });
        netTex.repeat.x = 3; netTex.wrapT = THREE.ClampToEdgeWrapping;
        const net = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, 0.78), new THREE.MeshStandardMaterial({ map: netTex, transparent: true, side: THREE.DoubleSide, alphaTest: 0.05 }));
        net.position.set(0, NET - 0.39, 0); G.add(net);
        const low2 = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, NET - 0.78), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
        low2.position.set(0, (NET - 0.78) / 2, 0); G.add(low2);
        const tape = new THREE.Mesh(new THREE.BoxGeometry(HW * 2, 0.06, 0.03), std('#ffffff')); tape.position.set(0, NET - 0.03, 0); G.add(tape);
        for (const s of [-1, 1]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, NET + 0.1, 12), std('#e8eef5', { metalness: 0.4, roughness: 0.3 })); post.position.set(s * (HW + 0.05), (NET + 0.1) / 2, 0); post.castShadow = true; G.add(post); }
        // glass side walls with lit rails
        const WT = 3.2;
        const glass = new THREE.MeshStandardMaterial({ color: '#9fe8ff', transparent: true, opacity: 0.1, roughness: 0.1, metalness: 0.2, side: THREE.DoubleSide, depthWrite: false });
        const rail = std('#00d2ff', { emissive: '#00b8ff', emissiveIntensity: 1.2 }), frame = std('#d9e3ef', { metalness: 0.5, roughness: 0.3 });
        const frameGeo = new THREE.BoxGeometry(0.08, WT, 0.08);
        for (const s of [-1, 1]) {
            const g = new THREE.Mesh(new THREE.PlaneGeometry(L * 2 + 2, WT), glass); g.rotation.y = Math.PI / 2; g.position.set(s * (HW + 0.08), WT / 2, 0); G.add(g);
            const r = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, L * 2 + 2), rail); r.position.set(s * (HW + 0.08), WT, 0); G.add(r);
            for (let k = 0; k <= 6; k++) { const f = new THREE.Mesh(frameGeo, frame); f.position.set(s * (HW + 0.08), WT / 2, -L - 1 + k * (L * 2 + 2) / 6); G.add(f); }
        }
        // LED boards
        this.led = canvasTex(1024, 64, (g, w, h) => {
            const grd = g.createLinearGradient(0, 0, w, 0); grd.addColorStop(0, '#0a1a5c'); grd.addColorStop(0.5, '#123b9c'); grd.addColorStop(1, '#0a1a5c'); g.fillStyle = grd; g.fillRect(0, 0, w, h);
            g.font = '900 40px Segoe UI, Roboto, sans-serif'; g.textBaseline = 'middle';
            // the words, with a drawn gold star between them
            const star = (cx: number, cy: number, r: number) => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.closePath(); g.fill(); };
            let x = 20; for (const wd of ['WOBBLY SMASH', '*', 'SMASH!', '*', 'WOBBLE TOWN', '*', 'NICE RALLY', '*']) {
                if (wd === '*') { g.fillStyle = '#f1c40f'; star(x + 16, h / 2, 17); x += 62; continue; }
                g.fillStyle = wd === 'SMASH!' ? '#00d2ff' : '#ffffff'; g.fillText(wd, x, h / 2 + 2); x += g.measureText(wd).width + 30;
            }
        });
        this.led.wrapT = THREE.ClampToEdgeWrapping;
        const ledMat = new THREE.MeshBasicMaterial({ map: this.led });
        for (const s of [-1, 1]) {
            const bm = new THREE.Mesh(new THREE.PlaneGeometry(L * 2 + 6, 0.9), ledMat); bm.position.set(s * (HW + 1.49), 0.45, 0); bm.rotation.y = -s * Math.PI / 2; G.add(bm);
            const back = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.9, L * 2 + 6), std('#0a1a5c')); back.position.set(s * (HW + 1.6), 0.45, 0); G.add(back);
            const e = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2 + 4, 0.9), ledMat); e.position.set(0, 0.45, s * (L + 3.6)); e.rotation.y = s > 0 ? Math.PI : 0; G.add(e);
        }
        // stands and a blocky crowd
        const tierA = std('#1d2f78', { roughness: 0.8 }), tierB = std('#24398c', { roughness: 0.8 }), seats: [number, number, number, number][] = [], SL = L + 7;
        const rows = low ? 4 : 7, fill = low ? 0.6 : 0.82;
        for (let r = 0; r < 7; r++) {
            const y = 0.9 + r * 0.7;
            for (const s of [-1, 1]) {
                const x = s * (HW + 3.2 + r * 1.05);
                const t = new THREE.Mesh(new THREE.BoxGeometry(1.05, y, SL * 2), r % 2 ? tierA : tierB); t.position.set(x, y / 2, 0); t.receiveShadow = true; G.add(t);
                if (r < rows) for (let z = -SL + 1; z <= SL - 1; z += 0.85) if (Math.random() < fill) seats.push([x, y, z + rand(-0.1, 0.1), s > 0 ? -Math.PI / 2 : Math.PI / 2]);
                const zE = s * (L + 6.2 + r * 1.05);
                const te = new THREE.Mesh(new THREE.BoxGeometry(HW * 2 + 6 + r * 2.1, y, 1.05), r % 2 ? tierA : tierB); te.position.set(0, y / 2, zE); te.receiveShadow = true; G.add(te);
                if (r < rows) for (let x2 = -(HW + 3 + r); x2 <= HW + 3 + r; x2 += 0.85) if (Math.random() < fill) seats.push([x2 + rand(-0.1, 0.1), y, zE, s > 0 ? Math.PI : 0]);
            }
        }
        const n = seats.length, C = new THREE.Color();
        this.crowd = { n, base: [], body: new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.6, 0.32), std('#ffffff'), n), head: new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), std('#ffffff'), n) };
        const shirts = ['#00d2ff', '#ff3838', '#2f6bff', '#ffffff', '#f1c40f', '#1e90ff', '#ff6b81', '#2ecc71'], skins = ['#ffd2a8', '#e8b48a', '#c68a5e', '#8d5a3b', '#f1c27d', '#ffe0bd'];
        seats.forEach((st, i) => {
            const bias = st[2] > 1 ? COL[0] : st[2] < -1 ? COL[1] : null;
            C.set(bias && Math.random() < 0.45 ? bias : pick(shirts)); this.crowd.body.setColorAt(i, C);
            C.set(pick(skins)); this.crowd.head.setColorAt(i, C);
            this.crowd.base.push({ x: st[0], y: st[1], z: st[2], ry: st[3], ph: Math.random() * 6.28, sp: rand(0.8, 1.4) });
        });
        G.add(this.crowd.body); G.add(this.crowd.head);
        this.crowd.body.frustumCulled = this.crowd.head.frustumCulled = false;
        // roof, lights, jumbotrons
        const roof = new THREE.Mesh(new THREE.CylinderGeometry(L + 40, L + 28, 26, 32, 1, true), std('#0b1640', { roughness: 0.9, side: THREE.BackSide })); roof.position.y = 13; G.add(roof);
        const lamp = std('#fff8e0', { emissive: '#fff4cc', emissiveIntensity: 2.4 }), truss = std('#3a4a7a', { metalness: 0.6, roughness: 0.4 });
        const lampGeo = new THREE.BoxGeometry(0.9, 0.25, 0.9);
        this.jumbo = canvasTex(512, 192, () => { /* drawn by drawScore */ }, false);
        const jm = new THREE.MeshBasicMaterial({ map: this.jumbo });
        for (const s of [-1, 1]) {
            const tr = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, SL * 2), truss); tr.position.set(s * (HW + 2.7), 14, 0); G.add(tr);
            for (let z = -SL + 3; z <= SL - 3; z += 4) { const l = new THREE.Mesh(lampGeo, lamp); l.position.set(s * (HW + 2.7), 13.7, z); G.add(l); }
            const sc = new THREE.Mesh(new THREE.BoxGeometry(9, 3.4, 0.4), std('#0a0f25')); sc.position.set(0, 9.5, s * (L + 15)); G.add(sc);
            const j = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 3.1), jm); j.position.set(0, 9.5, s * (L + 15) - s * 0.22); j.rotation.y = s > 0 ? Math.PI : 0; G.add(j);
        }
        this.drawScore([0, 0]);
    }

    /** the jumbotrons */
    drawScore(sc: readonly number[]): void {
        const k = sc.join(':'); if (k === this.shown) return; this.shown = k;
        const c = this.jumbo.image as HTMLCanvasElement, g = c.getContext('2d')!, w = 512;
        g.fillStyle = '#071033'; g.fillRect(0, 0, w, 192);
        g.font = '900 30px Segoe UI, Roboto, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = '#f1c40f'; g.fillText('WOBBLY SMASH', w / 2, 30);
        g.font = '900 96px Segoe UI, Roboto, sans-serif';
        g.fillStyle = COL[0]; g.fillText(String(sc[0]), w * 0.27, 118);
        g.fillStyle = COL[1]; g.fillText(String(sc[1]), w * 0.73, 118);
        g.fillStyle = '#ffffff'; g.font = '900 40px Segoe UI, Roboto, sans-serif'; g.fillText('–', w / 2, 118);
        this.jumbo.needsUpdate = true;
    }

    private M4 = new THREE.Matrix4(); private Q = new THREE.Quaternion(); private S1 = new THREE.Vector3(1, 1, 1); private PP = new THREE.Vector3(); private E = new THREE.Euler();
    /** the crowd bobs (and jumps after a point), the LED boards scroll */
    update(dt: number, t: number): void {
        const C = this.crowd; this.hype = Math.max(0, this.hype - dt * 0.6);
        const { M4, Q, S1, PP, E } = this;
        for (let i = 0; i < C.n; i++) {
            const c = C.base[i], j = Math.max(0, Math.sin(t * 7 * c.sp + c.ph)) * (0.04 + this.hype * 0.3);
            E.set(0, c.ry, 0); Q.setFromEuler(E); PP.set(c.x, c.y + 0.3 + j, c.z); M4.compose(PP, Q, S1); C.body.setMatrixAt(i, M4);
            PP.y += 0.47; M4.compose(PP, Q, S1); C.head.setMatrixAt(i, M4);
        }
        C.body.instanceMatrix.needsUpdate = true; C.head.instanceMatrix.needsUpdate = true;
        this.led.offset.x = (t * 0.04) % 1;
    }

    dispose(): void {
        const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
        this.group.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.geometry) geos.add(m.geometry);
            if (m.material) for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
        });
        for (const g of geos) g.dispose();
        for (const m of mats) { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); }
        this.crowd.body.dispose(); this.crowd.head.dispose();
        this.group.removeFromParent();
    }
}
