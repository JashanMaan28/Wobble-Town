// Low-poly town props in the style of art/refs/town-layout-topdown.png: chunky round trees and pines, lantern lamps,
// slatted benches, flower bushes, hedges, striped café umbrellas, flags, rocks and clouds. Each part of each prop is
// one InstancedMesh for the whole town (a handful of draw calls), coloured per instance. These are looks only: the
// builder adds whatever boxes you bump into.

import * as THREE from 'three';
import type { TownBuildContext } from './build';

interface Part { geo: THREE.BufferGeometry; mat: THREE.Material; shadow: boolean; m: THREE.Matrix4[]; col: THREE.Color[] | null }

const flatMat = (color: string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...o });

/** a cone canopy in alternating stripes (vertex colours), apex up */
function stripedCanopy(r: number, h: number, n: number, a: string, b: string): THREE.BufferGeometry {
    const pos: number[] = [], col: number[] = [], ca = new THREE.Color(a), cb = new THREE.Color(b);
    for (let i = 0; i < n; i++) {
        const t0 = i / n * Math.PI * 2, t1 = (i + 1) / n * Math.PI * 2, k = i % 2 ? ca : cb;
        pos.push(0, h, 0, Math.cos(t1) * r, 0, Math.sin(t1) * r, Math.cos(t0) * r, 0, Math.sin(t0) * r);
        for (let v = 0; v < 3; v++) col.push(k.r, k.g, k.b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
}

export class Kit {
    private parts = new Map<string, Part>();
    private d = new THREE.Object3D();
    private tmp = new THREE.Color();

    constructor(private c: TownBuildContext, private lamp: THREE.Material) {}

    private part(key: string, make: () => [THREE.BufferGeometry, THREE.Material, boolean?]): Part {
        let p = this.parts.get(key);
        if (!p) { const [geo, mat, shadow = true] = make(); p = { geo: this.c.lib.own(geo), mat: this.c.lib.own(mat), shadow, m: [], col: null }; this.parts.set(key, p); }
        return p;
    }

    /** one instance of a part: position, yaw, scale, optional colour */
    put(p: Part, x: number, y: number, z: number, ry: number, sx: number, sy: number, sz: number, color?: string | THREE.Color): void {
        const d = this.d;
        d.position.set(x, y, z); d.rotation.set(0, ry, 0); d.scale.set(sx, sy, sz); d.updateMatrix();
        p.m.push(d.matrix.clone());
        if (color !== undefined) {
            if (!p.col) p.col = p.m.slice(0, -1).map(() => new THREE.Color('#ffffff'));
            p.col.push(typeof color === 'string' ? new THREE.Color(color) : color.clone());
        } else if (p.col) p.col.push(new THREE.Color('#ffffff'));
    }

    /** turn a local offset (lx, lz) by yaw about (x, z) */
    private at(x: number, z: number, yaw: number, lx: number, lz: number): [number, number] {
        const c = Math.cos(yaw), s = Math.sin(yaw);
        return [x + lx * c + lz * s, z - lx * s + lz * c];
    }

    // ---------- the props ----------
    private trunkP() { return this.part('trunk', () => [new THREE.CylinderGeometry(0.45, 0.65, 1, 6), flatMat('#7a5232')]); }
    private blobP() { return this.part('blob', () => [new THREE.IcosahedronGeometry(1, 0), flatMat('#ffffff')]); }
    private coneP() { return this.part('pine', () => [new THREE.ConeGeometry(1, 1, 7), flatMat('#ffffff')]); }

    /** a round tree (green, or pink for a cherry): a trunk and four chunky blobs, lighter on top */
    tree(x: number, z: number, s: number, rnd: () => number, cherry = false, y = 0): void {
        const yaw = rnd() * 6.28;
        this.put(this.trunkP(), x, y + 3.5 * s, z, yaw, s, 7 * s, s);
        const base = new THREE.Color().setHSL(cherry ? 0.94 + rnd() * 0.02 : 0.28 + rnd() * 0.05, cherry ? 0.7 : 0.62, cherry ? 0.72 : 0.25 + rnd() * 0.06);
        const blobs: [number, number, number, number, number][] = [[0, 8.6, 0, 4.6, 0], [1.9, 7.4, 0.9, 3.2, -0.03], [-1.7, 7.6, -1.1, 3.4, -0.02], [0.4, 11.4, 0.3, 3.1, 0.07]];
        for (const [bx, by, bz, r, dl] of blobs) {
            const [px, pz] = this.at(x, z, yaw, bx * s, bz * s);
            this.put(this.blobP(), px, y + by * s, pz, yaw + rnd(), r * s, r * s * 0.9, r * s, this.tmp.copy(base).offsetHSL(0, 0, dl));
        }
    }

    /** a pine: a trunk and three stacked cones */
    pine(x: number, z: number, s: number, rnd: () => number, y = 0): void {
        const yaw = rnd() * 6.28;
        this.put(this.trunkP(), x, y + 2 * s, z, yaw, 0.8 * s, 4 * s, 0.8 * s);
        const base = new THREE.Color().setHSL(0.36 + rnd() * 0.04, 0.55, 0.18 + rnd() * 0.05);
        for (const [cy, r, h, dl] of [[6.2, 4.4, 6, 0], [9.6, 3.4, 5, 0.04], [12.6, 2.3, 4.2, 0.08]] as const) this.put(this.coneP(), x, y + cy * s, z, yaw + cy, r * s, h * s, r * s, this.tmp.copy(base).offsetHSL(0, 0, dl));
    }

    /** a black lamp post with a glowing lantern (the lantern uses the town's lamp material, so it lights up at night) */
    lampPost(x: number, z: number, y = 0): void {
        const black = () => flatMat('#26272b', { roughness: 0.5 });
        this.put(this.part('lampBase', () => [new THREE.CylinderGeometry(0.55, 0.7, 1.2, 8), black()]), x, y + 0.6, z, 0, 1, 1, 1);
        this.put(this.part('lampPost', () => [new THREE.CylinderGeometry(0.2, 0.28, 1, 8), black()]), x, y + 4.8, z, 0, 1, 8.4, 1);
        this.put(this.part('lampHead', () => [new THREE.CylinderGeometry(0.75, 0.5, 1.6, 6), this.lamp, false]), x, y + 9.8, z, 0, 1, 1, 1);
        this.put(this.part('lampCap', () => [new THREE.ConeGeometry(1.05, 0.9, 6), black()]), x, y + 11.05, z, 0, 1, 1, 1);
    }

    /** a park bench: wooden slats on black legs; you face `yaw` when you sit on it */
    bench(x: number, z: number, yaw: number, y = 0): void {
        const wood = this.part('benchSlat', () => [new THREE.BoxGeometry(6, 0.3, 0.55), flatMat('#a0683a')]);
        for (const lz of [-0.65, 0, 0.65]) { const [px, pz] = this.at(x, z, yaw, 0, lz); this.put(wood, px, y + 1.6, pz, yaw, 1, 1, 1); }
        for (const ly of [2.4, 3.2]) { const [px, pz] = this.at(x, z, yaw, 0, -1.05); this.put(wood, px, y + ly, pz, yaw, 1, 1, 0.7); }
        const leg = this.part('benchLeg', () => [new THREE.BoxGeometry(0.3, 1, 2.2), flatMat('#26272b')]);
        for (const lx of [-2.5, 2.5]) { const [px, pz] = this.at(x, z, yaw, lx, -0.1); this.put(leg, px, y + 0.75, pz, yaw, 1, 1.5, 1); }
    }

    /** a round bush with a few blossoms on it */
    bush(x: number, z: number, s: number, flower: string | null, rnd: () => number, y = 0): void {
        this.put(this.blobP(), x, y + s * 0.8, z, rnd() * 6, s * 1.4, s, s * 1.4, new THREE.Color().setHSL(0.3, 0.6, 0.24 + rnd() * 0.05));
        if (!flower) return;
        const p = this.part('blossom', () => [new THREE.IcosahedronGeometry(1, 0), flatMat('#ffffff'), false]);
        for (let i = 0; i < 4; i++) { const a = rnd() * 6.28, r = s * (0.4 + rnd() * 0.7); this.put(p, x + Math.cos(a) * r, y + s * (1.3 + rnd() * 0.4), z + Math.sin(a) * r, a, 0.32 * s, 0.32 * s, 0.32 * s, flower); }
    }

    /** a trimmed hedge block, centred at (x, z), length along its yaw */
    hedge(x: number, z: number, len: number, yaw: number, h = 1.6, y = 0): void {
        this.put(this.part('hedge', () => [new THREE.BoxGeometry(1, 1, 1), flatMat('#3f8f36')]), x, y + h / 2, z, yaw, len, h, 1.6);
    }

    /** a red-and-white café umbrella over a round table */
    umbrella(x: number, z: number, y = 0, a = '#e53935', b = '#ffffff'): void {
        this.put(this.part('umbPole', () => [new THREE.CylinderGeometry(0.15, 0.15, 1, 6), flatMat('#dddddd')]), x, y + 3.6, z, 0, 1, 7.2, 1);
        this.put(this.part('umb' + a, () => [stripedCanopy(4.2, 1.6, 12, a, b), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, flatShading: true, side: THREE.DoubleSide })]), x, y + 6.4, z, 0, 1, 1, 1);
        this.put(this.part('umbTable', () => [new THREE.CylinderGeometry(1.6, 1.6, 0.25, 12), flatMat('#ffffff')]), x, y + 2.8, z, 0, 1, 1, 1);
    }

    /** a pennant on a pole */
    flag(x: number, z: number, color: string, h = 10, y = 0): void {
        this.put(this.part('flagPole', () => [new THREE.CylinderGeometry(0.12, 0.15, 1, 6), flatMat('#e8e8e8', { metalness: 0.4 })]), x, y + h / 2, z, 0, 1, h, 1);
        const g = () => { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(3.4, 0.9); s.lineTo(0, 1.8); s.closePath(); return new THREE.ShapeGeometry(s); };
        this.put(this.part('flag', () => [g(), new THREE.MeshStandardMaterial({ color: '#ffffff', side: THREE.DoubleSide, roughness: 0.7 }), false]), x + 0.12, y + h - 2, z, 0, 1, 1, 1, color);
    }

    /** a grey boulder */
    rock(x: number, y: number, z: number, s: number, rnd: () => number, color = '#8e8a84'): void {
        const p = this.part('rock', () => [new THREE.DodecahedronGeometry(1, 0), flatMat('#ffffff', { roughness: 1 })]);
        this.put(p, x, y, z, rnd() * 6, s, s * (0.6 + rnd() * 0.4), s * (0.8 + rnd() * 0.4), new THREE.Color(color).offsetHSL(0, 0, (rnd() - 0.5) * 0.08));
    }

    /** a puffy white cloud */
    cloud(x: number, y: number, z: number, s: number, rnd: () => number): void {
        const p = this.part('cloud', () => [new THREE.IcosahedronGeometry(1, 1), flatMat('#ffffff', { roughness: 1, emissive: '#ffffff', emissiveIntensity: 0.25 }), false]);
        for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28, r = s * (0.8 + rnd() * 0.6); this.put(p, x + Math.cos(a) * r * 1.6, y + rnd() * s * 0.4, z + Math.sin(a) * r * 0.8, a, s * (0.9 + rnd() * 0.5), s * 0.7, s * (0.8 + rnd() * 0.4)); }
        this.put(p, x, y + s * 0.5, z, 0, s * 1.5, s * 0.9, s * 1.2);
    }

    /** make the instanced meshes (call once, after everything is put) */
    flush(): void {
        for (const p of this.parts.values()) {
            if (!p.m.length) continue;
            const im = new THREE.InstancedMesh(p.geo, p.mat, p.m.length);
            p.m.forEach((m, i) => im.setMatrixAt(i, m));
            if (p.col) p.col.forEach((col, i) => im.setColorAt(i, col));
            im.castShadow = p.shadow; im.receiveShadow = true;
            im.computeBoundingSphere();
            this.c.addMesh(im);
            p.m = []; p.col = null;
        }
    }
}
