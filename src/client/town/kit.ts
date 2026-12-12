// Low-poly town props in the style of art/refs/town-layout-topdown.png: chunky round trees and pines, lantern lamps,
// slatted benches, flower bushes, hedges, striped café umbrellas, flags, rocks and clouds. Each part of each prop is
// one InstancedMesh for the whole town (a handful of draw calls), coloured per instance. These are looks only: the
// builder adds whatever boxes you bump into.

import * as THREE from 'three';
import type { TownBuildContext } from './build';
import { townMaterial, townMerged, townModelsLoaded, townPiece, whenTownModels, type TownFile } from './models';
import { foliageMaterial } from './foliage';
import { festivalHedge } from './festival';

interface Prop { kind: 'tree' | 'pine' | 'lamp' | 'bench' | 'bush' | 'rock'; x: number; y: number; z: number; s: number; yaw: number; base: THREE.Color | null; spin: number[] }

/** the simple shapes' parts the models replace */
const SIMPLE = new Set(['trunk', 'blob', 'pine', 'lampBase', 'lampPost', 'lampHead', 'lampCap', 'benchSlat', 'benchLeg', 'rock']);

interface Part { geo: THREE.BufferGeometry; mat: THREE.Material; shadow: boolean; m: THREE.Matrix4[]; col: THREE.Color[] | null }

/** how far from the camera each part is still drawn (trees and clouds: as far as you can see) */
const FAR: Record<string, number> = { 'm:bush': 260, 'm:rock': 260, rock: 260, 'm:lampIron': 260, 'm:lampGlow': 260, 'm:lampGold': 260, lampBase: 260, lampPost: 260, lampHead: 260, lampCap: 260, 'm:benchWood': 220, 'm:benchIron': 220, benchSlat: 220, benchLeg: 220, hedge: 260, umbPole: 220, umbTable: 220, blossom: 160, flagPole: 300, flag: 300 };
const farFor = (key: string) => FAR[key] ?? (key.startsWith('umb') ? 220 : Infinity);

const flatMat = (color: string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...o });

// ---------- the street furniture's shapes, for whoever builds the boxes and seats round them ----------

/** a box to bump into (world coordinates, x0 < x1 and so on); `cam: false` lets the camera through */
export interface PropBox { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; cam?: boolean }

/**
 * The park bench in its own frame: you sit facing +z, its back is toward -z. These match street.sculta's bench as it
 * comes out of street.glb (the seat slats' tops at 1.63, the backrest leaning from z -0.98 at the bottom to -1.42 at
 * the top, the iron ends' back uprights up to 3.85), and the six-part avatar's sit pose (engine/avatar): the hips drop
 * to the seat point with the thighs straight out, half a leg (0.5) thick either side of it, and the torso 1 deep.
 */
export const BENCH = {
    /** half its length, end to end */
    halfLen: 3.1,
    /** how far the seat and legs reach in front of its centre, and the backrest and back legs behind it */
    front: 1.05, back: 1.45,
    /** the seat slats' tops */
    seatTop: 1.63,
    /** the backrest strip: from this far behind the centre back to `back`, from the ground up to `backTop` */
    backFront: 0.95, backTop: 3.9,
    /** the seat point is half a leg above the slats (so the thighs rest on them instead of through them)... */
    thigh: 0.5,
    /** ...and this far back from the centre, so the torso's back (0.5 behind the hips) meets the backrest */
    sitBack: 0.45,
    /** the model's turn against its frame (street.glb's bench already has its back toward -z) */
    modelTurn: 0,
} as const;

/** turn a bench-frame offset (lx along its length, lz toward the way you face) by yaw about (x, z) */
function benchAt(x: number, z: number, yaw: number, lx: number, lz: number): [number, number] {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return [x + lx * c + lz * s, z - lx * s + lz * c];
}

/**
 * The boxes round one rectangle of a prop's frame (lx0..lx1 along, lz0..lz1 across), turned by yaw about (x, z).
 * On the quarter turns that's the one box; at any other angle the rectangle is cut into strips no wider than `cell`
 * each way, each in its own box, so the boxes hug a slanted bench instead of filling the square round it.
 */
function turnedBoxes(x: number, z: number, yaw: number, lx0: number, lx1: number, lz0: number, lz1: number, y0: number, y1: number, cam: boolean | undefined, cell = 0.8): PropBox[] {
    const quarter = Math.abs(Math.sin(2 * yaw)) < 1e-6;
    const nx = quarter ? 1 : Math.max(1, Math.ceil((lx1 - lx0) / cell)), nz = quarter ? 1 : Math.max(1, Math.ceil((lz1 - lz0) / cell));
    const out: PropBox[] = [];
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
        const ax = lx0 + (lx1 - lx0) * i / nx, bx = lx0 + (lx1 - lx0) * (i + 1) / nx;
        const az = lz0 + (lz1 - lz0) * k / nz, bz = lz0 + (lz1 - lz0) * (k + 1) / nz;
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
        for (const [lx, lz] of [[ax, az], [bx, az], [ax, bz], [bx, bz]] as const) {
            const [wx, wz] = benchAt(x, z, yaw, lx, lz);
            x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz);
        }
        // (rounded, so a quarter turn's box comes out exact instead of a hair off)
        const r = (v: number) => Math.round(v * 1e6) / 1e6;
        out.push({ x0: r(x0), y0, z0: r(z0), x1: r(x1), y1, z1: r(z1), ...(cam === undefined ? {} : { cam }) });
    }
    return out;
}

/** where you sit on a bench and the boxes you bump into */
export interface BenchLayout { seat: { x: number; y: number; z: number; yaw: number }; boxes: PropBox[] }

/**
 * A bench at (x, y, z) that you face `yaw` on (0 = +z): the seat point, the seat block (as high as the slats, so you
 * jump up onto it rather than step) and the backrest strip behind it, as tall as the iron ends (the camera sees
 * through the slats). Any yaw: off the quarter turns the boxes follow the slant.
 */
export function benchLayout(x: number, z: number, yaw: number, y = 0): BenchLayout {
    const B = BENCH, [sx, sz] = benchAt(x, z, yaw, 0, -B.sitBack);
    return {
        seat: { x: sx, y: y + B.seatTop + B.thigh, z: sz, yaw },
        boxes: [
            ...turnedBoxes(x, z, yaw, -B.halfLen, B.halfLen, -B.backFront, B.front, y, y + B.seatTop, undefined),
            ...turnedBoxes(x, z, yaw, -B.halfLen, B.halfLen, -B.back, -B.backFront, y, y + B.backTop, false),
        ],
    };
}

/** the lamp post (street.glb): a flared base 0.8 across at the foot up to 1.5, then a thin post to the lantern at 9.4 */
export const LAMP = { base: 0.72, baseTop: 1.5, post: 0.35, top: 9.4 } as const;

/** the boxes round a lamp post at (x, y, z): its base (too tall to step onto), then the post up to the lantern */
export function lampBoxes(x: number, z: number, y = 0): PropBox[] {
    const L = LAMP;
    return [
        { x0: x - L.base, y0: y, z0: z - L.base, x1: x + L.base, y1: y + L.baseTop, z1: z + L.base },
        { x0: x - L.post, y0: y + L.baseTop, z0: z - L.post, x1: x + L.post, y1: y + L.top, z1: z + L.post },
    ];
}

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
    // Trees, pines, bushes, rocks, lamps and benches are modelled (models.ts). Each call works out everything random
    // about the prop first (so the shared seed is used the same way whether the models are here or not), keeps it,
    // and draws it: with the models if they've loaded, or with simple shapes that upgrade() swaps out later.
    private trunkP() { return this.part('trunk', () => [new THREE.CylinderGeometry(0.45, 0.65, 1, 6), flatMat('#7a5232')]); }
    private blobP() { return this.part('blob', () => [new THREE.IcosahedronGeometry(1, 0), flatMat('#ffffff')]); }
    private coneP() { return this.part('pine', () => [new THREE.ConeGeometry(1, 1, 7), flatMat('#ffffff')]); }

    /** a part made from a modelled mesh (null if it isn't there) */
    private modelP(key: string, file: TownFile, nodes: readonly string[], shadow = true): Part | null {
        const have = this.parts.get('m:' + key);
        if (have) return have;
        const geo = townMerged(file, nodes);
        if (!geo) return null;
        const name = townPiece(file, nodes[0]!)!.mat;
        // leaves and needles share the foliage look (foliage.ts): softer baked shade, normals leaning to the sky
        const mat = name === 'leaf' || name === 'needle' ? this.foliage() : townMaterial(name, (x) => x, this.lamp);
        const p: Part = { geo: this.c.lib.own(geo), mat: mat === this.lamp || mat === this.leafMat ? mat : this.c.lib.own(mat), shadow, m: [], col: null };
        this.parts.set('m:' + key, p);
        return p;
    }

    private leafMat: THREE.Material | null = null;
    /** the one foliage material every leafy part of this kit shares */
    private foliage(): THREE.Material { return this.leafMat ??= this.c.lib.own(foliageMaterial()); }

    /** a round tree (green, or pink for a cherry) */
    tree(x: number, z: number, s: number, rnd: () => number, cherry = false, y = 0): void {
        const yaw = rnd() * 6.28;
        const base = new THREE.Color().setHSL(cherry ? 0.94 + rnd() * 0.02 : 0.23 + rnd() * 0.07, cherry ? 0.72 : 0.64, cherry ? 0.73 : 0.35 + rnd() * 0.07);
        const spin = [rnd(), rnd(), rnd(), rnd()];
        this.prop({ kind: 'tree', x, y, z, s, yaw, base, spin });
    }

    /** a pine */
    pine(x: number, z: number, s: number, rnd: () => number, y = 0): void {
        const yaw = rnd() * 6.28;
        const base = new THREE.Color().setHSL(0.37 + rnd() * 0.04, 0.48, 0.29 + rnd() * 0.05);
        this.prop({ kind: 'pine', x, y, z, s, yaw, base, spin: [] });
    }

    /** a lamp post with a glowing lantern (the lantern uses the town's lamp material, so it lights up at night) */
    lampPost(x: number, z: number, y = 0): void {
        this.prop({ kind: 'lamp', x, y, z, s: 1, yaw: 0, base: null, spin: [] });
    }

    /** a park bench: wooden slats on cast-iron legs; you face `yaw` when you sit on it, its back behind you (looks only: benchLayout() gives its seat and boxes) */
    bench(x: number, z: number, yaw: number, y = 0): void {
        this.prop({ kind: 'bench', x, y, z, s: 1, yaw, base: null, spin: [] });
    }

    /** a round bush with a few blossoms on it */
    bush(x: number, z: number, s: number, flower: string | null, rnd: () => number, y = 0): void {
        const yaw = rnd() * 6, base = new THREE.Color().setHSL(0.27, 0.58, 0.32 + rnd() * 0.06);
        this.prop({ kind: 'bush', x, y, z, s, yaw, base, spin: [] });
        if (!flower) return;
        const p = this.part('blossom', () => [new THREE.IcosahedronGeometry(1, 0), flatMat('#ffffff'), false]);
        for (let i = 0; i < 4; i++) { const a = rnd() * 6.28, r = s * (0.4 + rnd() * 0.7); this.put(p, x + Math.cos(a) * r, y + s * (1.3 + rnd() * 0.4), z + Math.sin(a) * r, a, 0.32 * s, 0.32 * s, 0.32 * s, flower); }
    }

    /** a grey boulder */
    rock(x: number, y: number, z: number, s: number, rnd: () => number, color = '#8e8a84'): void {
        const yaw = rnd() * 6, sy = 0.6 + rnd() * 0.4, sz = 0.8 + rnd() * 0.4;
        this.prop({ kind: 'rock', x, y, z, s, yaw, base: new THREE.Color(color).offsetHSL(0, 0, (rnd() - 0.5) * 0.08), spin: [sy, sz] });
    }

    private props: Prop[] = [];
    /** the simple shapes' instanced meshes, taken out when the models arrive */
    private simple: THREE.InstancedMesh[] = [];
    private upgraded = false;

    private prop(p: Prop): void {
        this.props.push(p);
        if (!this.upgraded && townModelsLoaded()) this.upgraded = true;
        if (this.upgraded && this.drawModel(p)) return;
        this.drawSimple(p);
    }

    private drawSimple(p: Prop): void {
        const { x, y, z, s, yaw } = p;
        if (p.kind === 'tree') {
            this.put(this.trunkP(), x, y + 3.5 * s, z, yaw, s, 7 * s, s);
            const blobs: [number, number, number, number, number][] = [[0, 8.6, 0, 4.6, 0], [1.9, 7.4, 0.9, 3.2, -0.03], [-1.7, 7.6, -1.1, 3.4, -0.02], [0.4, 11.4, 0.3, 3.1, 0.07]];
            blobs.forEach(([bx, by, bz, r, dl], i) => {
                const [px, pz] = this.at(x, z, yaw, bx * s, bz * s);
                this.put(this.blobP(), px, y + by * s, pz, yaw + p.spin[i]!, r * s, r * s * 0.9, r * s, this.tmp.copy(p.base!).offsetHSL(0, 0, dl));
            });
        } else if (p.kind === 'pine') {
            this.put(this.trunkP(), x, y + 2 * s, z, yaw, 0.8 * s, 4 * s, 0.8 * s);
            for (const [cy, r, h, dl] of [[6.2, 4.4, 6, 0], [9.6, 3.4, 5, 0.04], [12.6, 2.3, 4.2, 0.08]] as const) this.put(this.coneP(), x, y + cy * s, z, yaw + cy, r * s, h * s, r * s, this.tmp.copy(p.base!).offsetHSL(0, 0, dl));
        } else if (p.kind === 'lamp') {
            const black = () => flatMat('#26272b', { roughness: 0.5 });
            this.put(this.part('lampBase', () => [new THREE.CylinderGeometry(0.55, 0.7, 1.2, 8), black()]), x, y + 0.6, z, 0, 1, 1, 1);
            this.put(this.part('lampPost', () => [new THREE.CylinderGeometry(0.2, 0.28, 1, 8), black()]), x, y + 4.8, z, 0, 1, 8.4, 1);
            this.put(this.part('lampHead', () => [new THREE.CylinderGeometry(0.75, 0.5, 1.6, 6), this.lamp, false]), x, y + 9.8, z, 0, 1, 1, 1);
            this.put(this.part('lampCap', () => [new THREE.ConeGeometry(1.05, 0.9, 6), black()]), x, y + 11.05, z, 0, 1, 1, 1);
        } else if (p.kind === 'bench') {
            const wood = this.part('benchSlat', () => [new THREE.BoxGeometry(6, 0.3, 0.55), flatMat('#a0683a')]);
            // (the same shape as the model: slats topped at BENCH.seatTop, the backrest just behind the sitter's back)
            for (const lz of [-0.65, 0, 0.65]) { const [px, pz] = this.at(x, z, yaw, 0, lz); this.put(wood, px, y + BENCH.seatTop - 0.15, pz, yaw, 1, 1, 1); }
            for (const ly of [2.4, 3.2]) { const [px, pz] = this.at(x, z, yaw, 0, -1.15); this.put(wood, px, y + ly, pz, yaw, 1, 1, 0.7); }
            const leg = this.part('benchLeg', () => [new THREE.BoxGeometry(0.3, 1, 2.2), flatMat('#26272b')]);
            for (const lx of [-2.5, 2.5]) { const [px, pz] = this.at(x, z, yaw, lx, -0.1); this.put(leg, px, y + 0.75, pz, yaw, 1, 1.5, 1); }
        } else if (p.kind === 'bush') {
            this.put(this.blobP(), x, y + s * 0.8, z, yaw, s * 1.4, s, s * 1.4, p.base!);
        } else {
            const pr = this.part('rock', () => [new THREE.DodecahedronGeometry(1, 0), flatMat('#ffffff', { roughness: 1 })]);
            this.put(pr, x, y, z, yaw, s, s * p.spin[0]!, s * p.spin[1]!, p.base!);
        }
    }

    /** draw a prop with the models; false if they aren't all there */
    private drawModel(p: Prop): boolean {
        const { x, y, z, s, yaw } = p;
        if (p.kind === 'tree') {
            const trunk = this.modelP('trunk', 'nature', ['trunk', 'branches']), canopy = this.modelP('canopy', 'nature', ['canopy']);
            if (!trunk || !canopy) return false;
            const squash = 0.92 + p.spin[0]! * 0.16;
            this.put(trunk, x, y, z, yaw, s, s, s, '#8a5f3d');
            this.put(canopy, x, y, z, yaw, s, s * squash, s, p.base!);
        } else if (p.kind === 'pine') {
            const trunk = this.modelP('ptrunk', 'nature', ['ptrunk']), top = this.modelP('pine', 'nature', ['pine']);
            if (!trunk || !top) return false;
            this.put(trunk, x, y, z, yaw, s, s, s, '#7a5232');
            this.put(top, x, y, z, yaw, s, s, s, p.base!);
        } else if (p.kind === 'lamp') {
            const iron = this.modelP('lampIron', 'street', ['lamp_iron', 'lamp_cap', 'lamp_frame']);
            const glow = this.modelP('lampGlow', 'street', ['lamp_glow'], false), gold = this.modelP('lampGold', 'street', ['lamp_gold'], false);
            if (!iron || !glow || !gold) return false;
            for (const part of [iron, glow, gold]) this.put(part, x, y, z, 0, 1, 1, 1);
        } else if (p.kind === 'bench') {
            const wood = this.modelP('benchWood', 'street', ['bench_wood']), iron = this.modelP('benchIron', 'street', ['bench_iron']);
            if (!wood || !iron) return false;
            // (street.glb's bench already has its back toward -z, behind someone facing yaw 0: see BENCH)
            this.put(wood, x, y, z, yaw + BENCH.modelTurn, 1, 1, 1); this.put(iron, x, y, z, yaw + BENCH.modelTurn, 1, 1, 1);
        } else if (p.kind === 'bush') {
            const bush = this.modelP('bush', 'nature', ['bush']);
            if (!bush) return false;
            this.put(bush, x, y - 0.05 * s, z, yaw, s * 0.95, s * 0.85, s * 0.95, p.base!);
        } else {
            const rock = this.modelP('rock', 'nature', ['rock']);
            if (!rock) return false;
            this.put(rock, x, y, z, yaw, s * 0.85, s * 0.85 * p.spin[0]! * 1.3, s * 0.85 * p.spin[1]!, p.base!);
        }
        return true;
    }

    /** the models have arrived: take the simple shapes out and draw every prop with the models */
    upgrade(): void {
        if (this.upgraded || !townModelsLoaded()) return;
        const probe = this.props.find((p) => p.kind === 'tree');
        if (probe && !townPiece('nature', 'canopy')) return;
        this.upgraded = true;
        for (const im of this.simple) { this.c.uncull?.(im); im.removeFromParent(); im.dispose(); }
        this.simple = [];
        for (const k of [...this.parts.keys()]) if (SIMPLE.has(k)) this.parts.delete(k);
        for (const p of this.props) if (!this.drawModel(p)) this.drawSimple(p);
        this.flush();
    }

    /**
     * A clipped hedge piece, centred at (x, z), length along its yaw. A plain box until the models load, then the
     * lumpy hedge block from festival.glb in the foliage look; each piece a slightly different green.
     */
    hedge(x: number, z: number, len: number, yaw: number, h = 1.6, y = 0): void {
        const k = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453, v = k - Math.floor(k);   // a steady per-piece wobble (no seed used)
        this.put(this.part('hedge', () => [new THREE.BoxGeometry(1, 1, 1), flatMat('#ffffff')]), x, y + h / 2, z, yaw, len, h, 1.6, this.tmp.setHSL(0.3 + v * 0.03, 0.62, 0.22 + v * 0.05));
    }
    private hedges: THREE.InstancedMesh | null = null;
    /** swap the hedge boxes for the modelled block */
    private upgradeHedges(): void {
        const im = this.hedges, geo = im && festivalHedge();
        if (!im || !geo) return;
        im.geometry = this.c.lib.own(geo);
        im.material = this.foliage();
        this.hedges = null;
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

    /** a puffy white cloud */
    cloud(x: number, y: number, z: number, s: number, rnd: () => number): void {
        const p = this.part('cloud', () => [new THREE.IcosahedronGeometry(1, 1), flatMat('#ffffff', { roughness: 1, emissive: '#ffffff', emissiveIntensity: 0.25 }), false]);
        for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28, r = s * (0.8 + rnd() * 0.6); this.put(p, x + Math.cos(a) * r * 1.6, y + rnd() * s * 0.4, z + Math.sin(a) * r * 0.8, a, s * (0.9 + rnd() * 0.5), s * 0.7, s * (0.8 + rnd() * 0.4)); }
        this.put(p, x, y + s * 0.5, z, 0, s * 1.5, s * 0.9, s * 1.2);
    }

    /** make the instanced meshes (call once, after everything is put) */
    flush(): void {
        for (const [key, p] of this.parts) {
            if (!p.m.length) continue;
            const im = new THREE.InstancedMesh(p.geo, p.mat, p.m.length);
            p.m.forEach((m, i) => im.setMatrixAt(i, m));
            if (p.col) p.col.forEach((col, i) => im.setColorAt(i, col));
            im.castShadow = p.shadow; im.receiveShadow = true;
            im.computeBoundingSphere();
            this.c.addMesh(im);
            this.c.cull?.(im, farFor(key));
            if (!this.upgraded && SIMPLE.has(key)) this.simple.push(im);
            if (key === 'hedge') { this.hedges = im; whenTownModels(() => this.upgradeHedges()); }
            p.m = []; p.col = null;
        }
        if (!this.upgraded && !this.waiting) { this.waiting = true; whenTownModels(() => this.upgrade()); }
    }
    private waiting = false;
}
