// Drawing the block world: a little 16px texture atlas drawn at load time (8 x 8 tiles, with a second one for the
// blocks that glow: magma, glowstone), and one mesh per 16³ chunk with
// only the faces you can see, corner shading (ambient occlusion) and a touch of colour variation per block.
// Glass goes in a second, see-through mesh. Only the chunks the grid marks dirty are meshed again, and only a
// few a frame, so placing a block costs one small chunk rebuild.

import * as THREE from 'three';
import { BLOCKS, C, CH, CN } from './constants';
import { Grid, idx } from './grid';

// ---------- textures ----------
const clampB = (v: number) => Math.max(0, Math.min(255, v));

/** tiles across and down the atlas */
export const ATLAS_N = 8;

/** the block atlas */
export function makeAtlas(): THREE.CanvasTexture { return makeAtlases().atlas; }

/** the block atlas and its glow (black except where a block lights itself up), drawn together so they line up */
export function makeAtlases(): { atlas: THREE.CanvasTexture; glow: THREE.CanvasTexture } {
    const W = 16 * ATLAS_N, H = 16 * ATLAS_N, cv = document.createElement('canvas'), gv = document.createElement('canvas');
    cv.width = gv.width = W; cv.height = gv.height = H;
    const g = cv.getContext('2d')!, img = g.createImageData(W, H), D = img.data;
    const gg = gv.getContext('2d')!, gimg = gg.createImageData(W, H), GD = gimg.data;
    let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    // c = [r, g, b, alpha?, glow?]: glow (0-1) is how much of the colour shines by itself
    const px = (t: number, x: number, y: number, c: number[]) => {
        const X = (t % ATLAS_N) * 16 + x, Y = Math.floor(t / ATLAS_N) * 16 + y, o = (Y * W + X) * 4;
        D[o] = clampB(c[0]!); D[o + 1] = clampB(c[1]!); D[o + 2] = clampB(c[2]!); D[o + 3] = c[3] === undefined ? 255 : c[3];
        const k = c[4] ?? 0; GD[o] = clampB(c[0]! * k); GD[o + 1] = clampB(c[1]! * k); GD[o + 2] = clampB(c[2]! * k); GD[o + 3] = 255;
    };
    const noisy = (b: number[], n: number) => { const v = (rnd() - 0.5) * 2 * n; return [b[0]! + v, b[1]! + v, b[2]! + v]; };
    const tile = (t: number, fn: (x: number, y: number) => number[]) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(t, x, y, fn(x, y)); };
    const dirt = [134, 96, 67], grass = [98, 172, 64];
    tile(0, () => { const r = rnd(); return r < 0.12 ? [74, 140, 48] : r > 0.9 ? [120, 192, 80] : noisy(grass, 10); });
    const edge: number[] = []; for (let x = 0; x < 16; x++) edge[x] = 2 + Math.floor(rnd() * 3);
    tile(1, (x, y) => y < edge[x]! ? noisy(grass, 10) : y === edge[x] ? [80, 120, 50] : rnd() < 0.1 ? [110, 78, 52] : noisy(dirt, 9));
    tile(2, () => rnd() < 0.12 ? [108, 76, 50] : rnd() < 0.06 ? [156, 118, 86] : noisy(dirt, 9));
    tile(3, () => rnd() < 0.1 ? [100, 100, 104] : noisy([128, 128, 132], 9));
    tile(4, (x) => (x % 4 === 0 ? [74, 54, 32] : noisy([108, 80, 48], 8)));
    tile(5, (x, y) => { const d = Math.hypot(x - 7.5, y - 7.5); return d > 7 ? [92, 68, 40] : Math.floor(d) % 2 ? noisy([168, 132, 84], 5) : noisy([140, 104, 62], 5); });
    tile(6, () => rnd() < 0.16 ? [34, 84, 30] : noisy([62, 138, 46], 14));
    tile(7, () => noisy([222, 208, 150], 9));
    tile(8, () => noisy([240, 246, 252], 5));
    const sedge: number[] = []; for (let x = 0; x < 16; x++) sedge[x] = 3 + Math.floor(rnd() * 3);
    tile(9, (x, y) => y < sedge[x]! ? noisy([240, 246, 252], 5) : noisy(dirt, 9));
    tile(10, (x, y) => (x + y) % 7 === 0 ? [214, 238, 255] : noisy([150, 198, 238], 6));
    tile(11, (_x, y) => y % 5 === 4 ? [184, 162, 110] : noisy([216, 196, 142], 7));
    tile(12, () => noisy([168, 96, 66], 8));
    tile(13, (x, y) => (x === 0 || y === 0) ? [238, 240, 244] : (x === 15 || y === 15) ? [150, 154, 160] : noisy([206, 209, 214], 5));
    tile(14, (x, y) => (x === 0 || y === 0) ? [255, 240, 150] : (x === 15 || y === 15) ? [200, 150, 30] : noisy([250, 206, 60], 8));
    tile(15, (x, y) => (x === 0 || y === 0) ? [190, 255, 255] : (x === 15 || y === 15) ? [40, 160, 170] : noisy([96, 226, 232], 8));
    tile(16, (x, y) => (x === 0 || y === 0) ? [150, 255, 170] : (x === 15 || y === 15) ? [20, 130, 60] : noisy([60, 204, 104], 8));
    tile(17, () => rnd() < 0.15 ? [22, 60, 36] : noisy([42, 98, 60], 10));
    tile(18, (x, y) => ((x + y) % 4 === 0 || (x - y + 16) % 4 === 0) ? noisy([222, 222, 222], 4) : noisy([246, 246, 246], 4));
    tile(19, (x, y) => y % 4 === 3 ? [118, 86, 48] : ((x + (Math.floor(y / 4) * 5)) % 16 === 0 ? [128, 96, 56] : noisy([184, 144, 88], 8)));
    tile(20, (x, y) => (y % 8 === 7 || (x + (Math.floor(y / 8) % 2) * 8) % 16 === 0) ? [150, 146, 128] : noisy([214, 210, 186], 6));
    tile(21, (x, y) => (x === 0 || y === 0 || x === 15 || y === 15) ? [214, 240, 252, 255] : (x - y === 3 || x - y === 4 || x - y === 9) ? [255, 255, 255, 150] : [205, 232, 248, 40]);
    tile(22, () => rnd() < 0.12 ? [92, 62, 140] : noisy([30, 20, 46], 6));
    tile(23, (x, y) => (x === 0 || y === 0 || x === 15 || y === 15) ? [190, 190, 190] : noisy([236, 236, 236], 6));
    // the newer maps: netherrack, magma, basalt (top, side), glowstone, marble brick, jungle grass (top, side), mossy
    // stone, mushroom caps (red, brown) and stem, chiseled sandstone, lapis tile, cloud
    tile(24, () => { const r = rnd(); return r < 0.15 ? [72, 22, 24] : r > 0.92 ? [146, 62, 58] : noisy([112, 40, 38], 12); });
    const seeds: [number, number][] = []; for (let q = 0; q < 6; q++) seeds.push([rnd() * 16, rnd() * 16]);
    const wrapD = (x: number, y: number, sx: number, sy: number) => { const dx = Math.abs(x - sx), dy = Math.abs(y - sy); return Math.hypot(Math.min(dx, 16 - dx), Math.min(dy, 16 - dy)); };
    tile(25, (x, y) => {
        // dark plates with glowing cracks between them
        const d = seeds.map(([sx, sy]) => wrapD(x + 0.5, y + 0.5, sx, sy)).sort((a, b) => a - b);
        if (d[1]! - d[0]! < 1.3) return [255, 150 + rnd() * 50, 40, 255, 1];
        return rnd() < 0.2 ? [160, 52, 22, 255, 0.35] : [...noisy([118, 32, 16], 8), 255, 0.2];
    });
    tile(26, (x, y) => Math.floor(Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5))) % 2 ? noisy([74, 74, 80], 5) : noisy([56, 56, 62], 5));
    tile(27, (x) => x % 4 === 0 ? [46, 46, 52] : noisy([72, 72, 80], 6));
    tile(28, () => { const r = rnd(); return [...(r < 0.12 ? [176, 122, 62] : r > 0.75 ? [255, 238, 170] : noisy([240, 198, 108], 12)), 255, 0.85]; });
    tile(29, (x, y) => (y % 8 === 7 || (x + (Math.floor(y / 8) % 2) * 8) % 16 === 0) ? [196, 194, 190] : noisy([238, 236, 232], 4));
    tile(30, () => { const r = rnd(); return r < 0.15 ? [30, 98, 30] : r > 0.92 ? [96, 176, 64] : noisy([54, 138, 46], 12); });
    const jedge: number[] = []; for (let x = 0; x < 16; x++) jedge[x] = 3 + Math.floor(rnd() * 4);
    tile(31, (x, y) => y < jedge[x]! ? noisy([54, 138, 46], 10) : y === jedge[x] ? [36, 96, 30] : rnd() < 0.1 ? [110, 78, 52] : noisy(dirt, 9));
    const moss: boolean[] = []; for (let q = 0; q < 16; q++) moss[q] = rnd() < 0.45;
    tile(32, (x, y) => (x % 8 === 0 && y % 4 === 0) || y % 4 === 3 ? [88, 88, 84] : moss[Math.floor(x / 4) + 4 * Math.floor(y / 4)] && rnd() < 0.75 ? noisy([76, 124, 54], 12) : noisy([122, 122, 116], 9));
    const spots: [number, number, number][] = [[3, 4, 2.2], [11, 3, 1.6], [8, 10, 2.4], [2, 12, 1.4], [13, 12, 1.5]];
    tile(33, (x, y) => spots.some(([sx, sy, r]) => Math.hypot(x + 0.5 - sx, y + 0.5 - sy) < r) ? noisy([242, 236, 226], 4) : noisy([198, 40, 36], 9));
    tile(34, () => rnd() < 0.14 ? [118, 82, 56] : noisy([150, 110, 78], 9));
    tile(35, (x) => x % 5 === 2 ? noisy([200, 192, 174], 4) : noisy([228, 220, 202], 5));
    tile(36, (x, y) => {
        const e = Math.min(x, y, 15 - x, 15 - y);
        if (e === 0) return [184, 162, 110];
        if (e === 2) return [190, 168, 114];
        if (e >= 5 && (x === 7 || x === 8 || y === 7)) return [164, 140, 92];
        return noisy([216, 196, 142], 6);
    });
    tile(37, (x, y) => x % 8 === 0 || y % 8 === 0 ? [24, 54, 124] : rnd() < 0.05 ? [232, 192, 70] : noisy([38, 84, 172], 10));
    tile(38, (x, y) => Math.sin(x * 0.7) + Math.cos(y * 0.6 + x * 0.2) > 1 ? noisy([226, 232, 242], 3) : noisy([248, 250, 253], 3));
    g.putImageData(img, 0, 0); gg.putImageData(gimg, 0, 0);
    const mk = (c: HTMLCanvasElement) => {
        const tex = new THREE.CanvasTexture(c); tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    };
    return { atlas: mk(cv), glow: mk(gv) };
}

/** the crack overlay while you mine: 8 stages side by side */
export function makeCrackTex(): THREE.CanvasTexture {
    const cv = document.createElement('canvas'); cv.width = 16 * 8; cv.height = 16;
    const g = cv.getContext('2d')!; let seed = 99; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const lines: number[][] = []; for (let i = 0; i < 26; i++) { const a = rnd() * Math.PI * 2, x = 8 + Math.cos(a) * rnd() * 3, y = 8 + Math.sin(a) * rnd() * 3; lines.push([x, y, x + Math.cos(a) * (2 + rnd() * 6), y + Math.sin(a) * (2 + rnd() * 6)]); }
    for (let s = 0; s < 8; s++) {
        g.strokeStyle = 'rgba(0,0,0,0.75)'; g.lineWidth = 1;
        const n = Math.floor((s + 1) / 8 * lines.length);
        for (let i = 0; i < n; i++) { const l = lines[i]!; g.beginPath(); g.moveTo(s * 16 + l[0]!, l[1]!); g.lineTo(s * 16 + l[2]!, l[3]!); g.stroke(); }
    }
    const tex = new THREE.CanvasTexture(cv); tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;
    tex.repeat.set(1 / 8, 1);
    return tex;
}

/** a cube showing one atlas tile on every side (items, generator piles, the block in your hand) */
export function cubeGeo(tileN: number, size = 1): THREE.BoxGeometry {
    const g = new THREE.BoxGeometry(size, size, size), uv = g.attributes.uv as THREE.BufferAttribute;
    const T = 1 / ATLAS_N, tu = (tileN % ATLAS_N) * T, tv = Math.floor(tileN / ATLAS_N) * T, IN = 0.5 / (16 * ATLAS_N);
    for (let i = 0; i < uv.count; i++) { const u = uv.getX(i), v = uv.getY(i); uv.setXY(i, tu + IN + u * (T - 2 * IN), 1 - (tv + IN + (1 - v) * (T - 2 * IN))); }
    return g;
}

// ---------- meshing (pure: arrays out) ----------
const FACES = [
    { d: [1, 0, 0], c: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], sh: 0.8, s: 1 },
    { d: [-1, 0, 0], c: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]], sh: 0.8, s: 1 },
    { d: [0, 1, 0], c: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], sh: 1.0, s: 0 },
    { d: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], sh: 0.55, s: 2 },
    { d: [0, 0, 1], c: [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]], sh: 0.9, s: 1 },
    { d: [0, 0, -1], c: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], sh: 0.9, s: 1 },
] as const;
const AO = [0.52, 0.7, 0.85, 1];
const hash = (i: number, j: number, k: number): number => { let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function faceUV(d: readonly number[], cx: number, cy: number, cz: number): [number, number] {
    if (d[1]) return [cx, cz];
    if (d[0]! > 0) return [1 - cz, cy]; if (d[0]! < 0) return [cz, cy];
    if (d[2]! > 0) return [cx, cy]; return [1 - cx, cy];
}
const tints = new Map<string, [number, number, number]>();
/** a hex colour in linear light (what vertex colours want) */
function linear(hex: string): [number, number, number] {
    let t = tints.get(hex);
    if (!t) { const c = new THREE.Color(hex); t = [c.r, c.g, c.b]; tints.set(hex, t); }
    return t;
}

export interface ChunkArrays { p: number[]; n: number[]; u: number[]; c: number[]; ix: number[] }
const newArrays = (): ChunkArrays => ({ p: [], n: [], u: [], c: [], ix: [] });
const opq = (id: number): boolean => !!id && !!BLOCKS[id]?.opaque;

/** the faces of one chunk: [solid, glass] */
export function meshChunk(g: Grid, key: number): [ChunkArrays, ChunkArrays] {
    const ci = key % CN, ck = Math.floor(key / CN) % CN, cj = Math.floor(key / (CN * CN));
    const out: [ChunkArrays, ChunkArrays] = [newArrays(), newArrays()];
    const TU = 1 / ATLAS_N, TV = 1 / ATLAS_N, IN = 0.5 / (16 * ATLAS_N), INV = IN, V = g.v;
    for (let j = cj * C; j < (cj + 1) * C; j++) for (let k = ck * C; k < (ck + 1) * C; k++) for (let i = ci * C; i < (ci + 1) * C; i++) {
        const id = V[idx(i, j, k)]!; if (!id) continue;
        const Bd = BLOCKS[id]; if (!Bd || Bd.hidden) continue;
        const o = out[Bd.glass ? 1 : 0];
        const tint = Bd.tint ? linear(Bd.tint) : [1, 1, 1] as const;
        const vary = 0.94 + hash(i, j, k) * 0.1;
        for (const f of FACES) {
            const ni = i + f.d[0], nj = j + f.d[1], nk = k + f.d[2], nid = g.get(ni, nj, nk);
            if (opq(nid)) continue;
            if (Bd.glass && nid === id) continue;
            const t = Bd.tex[f.s], tu = (t % ATLAS_N) * TU, tv = Math.floor(t / ATLAS_N) * TV;
            const base = o.p.length / 3, ao: number[] = [];
            // the two axes along the face
            const ax = f.d[0] ? [1, 2] : f.d[1] ? [0, 2] : [0, 1];
            for (const cc of f.c) {
                o.p.push(i + cc[0], j + cc[1], k + cc[2]);
                o.n.push(f.d[0], f.d[1], f.d[2]);
                const uv = faceUV(f.d, cc[0], cc[1], cc[2]);
                o.u.push(tu + IN + uv[0] * (TU - 2 * IN), 1 - (tv + INV + (1 - uv[1]) * (TV - 2 * INV)));
                let a = 3;
                if (Bd.opaque) {
                    const s1 = [0, 0, 0], s2 = [0, 0, 0];
                    s1[ax[0]!] = cc[ax[0]!] ? 1 : -1; s2[ax[1]!] = cc[ax[1]!] ? 1 : -1;
                    const A = opq(g.get(ni + s1[0]!, nj + s1[1]!, nk + s1[2]!)) ? 1 : 0;
                    const Bb = opq(g.get(ni + s2[0]!, nj + s2[1]!, nk + s2[2]!)) ? 1 : 0;
                    const Cc = opq(g.get(ni + s1[0]! + s2[0]!, nj + s1[1]! + s2[1]!, nk + s1[2]! + s2[2]!)) ? 1 : 0;
                    a = A && Bb ? 0 : 3 - (A + Bb + Cc);
                }
                ao.push(a);
                const k2 = f.sh * AO[a]! * vary;
                o.c.push(tint[0] * k2, tint[1] * k2, tint[2] * k2);
            }
            if (ao[0]! + ao[2]! < ao[1]! + ao[3]!) o.ix.push(base, base + 1, base + 3, base + 1, base + 2, base + 3);
            else o.ix.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
    }
    return out;
}

// ---------- the meshes ----------
export class ChunkMeshes {
    readonly group = new THREE.Group();
    private chunks = new Map<number, THREE.Mesh[]>();
    shadows = true;

    constructor(private grid: Grid, private solid: THREE.Material, private glass: THREE.Material) {}

    /** mesh what changed; at most `max` chunks this time (the rest wait for the next frame) */
    flush(max = Infinity): number {
        const d = this.grid.dirty; let n = 0;
        for (const key of d) { if (n >= max) break; d.delete(key); this.build(key); n++; }
        return n;
    }

    /** every chunk at once */
    all(): void { this.grid.dirtyAll(); this.flush(); }

    private build(key: number): void {
        const old = this.chunks.get(key);
        if (old) for (const m of old) { this.group.remove(m); m.geometry.dispose(); }
        const meshes: THREE.Mesh[] = [];
        meshChunk(this.grid, key).forEach((o, gi) => {
            if (!o.ix.length) return;
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3));
            g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3));
            g.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2));
            g.setAttribute('color', new THREE.Float32BufferAttribute(o.c, 3));
            g.setIndex(o.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(o.ix, 1) : new THREE.Uint16BufferAttribute(o.ix, 1));
            g.computeBoundingSphere();
            const m = new THREE.Mesh(g, gi ? this.glass : this.solid);
            m.castShadow = !gi && this.shadows; m.receiveShadow = this.shadows;
            if (gi) m.renderOrder = 2;
            m.matrixAutoUpdate = false; m.updateMatrix();
            this.group.add(m); meshes.push(m);
        });
        if (meshes.length) this.chunks.set(key, meshes); else this.chunks.delete(key);
    }

    setShadows(on: boolean): void {
        this.shadows = on;
        for (const ms of this.chunks.values()) ms.forEach((m, gi) => { m.castShadow = on && m.material === this.solid && gi === 0; m.receiveShadow = on; });
    }

    get count(): number { return this.chunks.size; }
    get faces(): number { let n = 0; for (const ms of this.chunks.values()) for (const m of ms) n += (m.geometry.index?.count ?? 0) / 6; return n; }

    dispose(): void {
        for (const ms of this.chunks.values()) for (const m of ms) { this.group.remove(m); m.geometry.dispose(); }
        this.chunks.clear();
    }
}

export const CHUNKS = CN * CN * CH;
