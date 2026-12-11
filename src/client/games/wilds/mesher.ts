// Drawing the block world. The textures are painted at load time into one 8 x 8 atlas of 16px tiles, in Wobble
// Wilds' own look: soft toy blocks with a light top-left bevel and a darker bottom-right one, flat candy colours
// and only a little speckle. A second atlas holds what glows (lanterns, glowcaps, wobblite).
//
// One chunk (16³) is up to three meshes: solid blocks, plants (crossed quads), and see-through water, glass and
// ice. Only faces you can see, corner shading, and sky light: a face that can't see the sky is darker the deeper
// it is, so caves are dim (lanterns help). Only the chunks the grid marks dirty are meshed again.

import * as THREE from 'three';
import { B, BLOCKS, isOpaque } from './blocks';
import { C, H, type Grid } from './world';

export const ATLAS_N = 8;
const clampB = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
type Px = [number, number, number, number?, number?];

export interface Atlases { atlas: THREE.CanvasTexture; glow: THREE.CanvasTexture; canvas: HTMLCanvasElement }

export function makeAtlases(): Atlases {
    const S = 16 * ATLAS_N, cv = document.createElement('canvas'), gv = document.createElement('canvas');
    cv.width = gv.width = S; cv.height = gv.height = S;
    const g = cv.getContext('2d')!, img = g.createImageData(S, S), D = img.data;
    const gg = gv.getContext('2d')!, gimg = gg.createImageData(S, S), GD = gimg.data;
    for (let o = 3; o < GD.length; o += 4) GD[o] = 255;
    let seed = 777; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const px = (t: number, x: number, y: number, c: Px) => {
        const X = (t % ATLAS_N) * 16 + x, Y = Math.floor(t / ATLAS_N) * 16 + y, o = (Y * S + X) * 4;
        D[o] = clampB(c[0]); D[o + 1] = clampB(c[1]); D[o + 2] = clampB(c[2]); D[o + 3] = c[3] ?? 255;
        const k = c[4] ?? 0; GD[o] = clampB(c[0] * k); GD[o + 1] = clampB(c[1] * k); GD[o + 2] = clampB(c[2] * k);
    };
    const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const sh = (c: readonly number[], k: number): [number, number, number] => [c[0]! + k, c[1]! + k, c[2]! + k];
    const speck = (c: readonly number[], n: number): Px => { const r = rnd(); return r < 0.08 ? sh(c, -n) : r > 0.93 ? sh(c, n * 0.7) : sh(c, (rnd() - 0.5) * n * 0.35); };
    /** the toy-block bevel: brighter on the top and left rows, darker on the bottom and right */
    const bevel = (x: number, y: number, c: Px, k = 1): Px => {
        let d = 0;
        if (x === 0 || y === 0) d = 22 * k; else if (x === 15 || y === 15) d = -26 * k; else if (x === 1 || y === 1) d = 8 * k;
        return [c[0] + d, c[1] + d, c[2] + d, c[3], c[4]];
    };
    const tile = (t: number, fn: (x: number, y: number) => Px, bev = 1) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const c = fn(x, y); px(t, x, y, bev ? bevel(x, y, c, bev) : c); } };
    const solidT = (t: number, col: string, n = 14, bev = 1) => { const c = hex(col); tile(t, () => speck(c, n), bev); };

    const grass = hex('#5fd068'), dirt = hex('#a8754e'), stone = hex('#9aa3b5'), sand = hex('#f4dc9a'), snow = hex('#f4f8ff');
    solidT(0, '#5fd068', 18);
    const edge: number[] = []; for (let x = 0; x < 16; x++) edge[x] = 3 + Math.floor(rnd() * 2) + (x % 4 === 1 ? 1 : 0);
    tile(1, (x, y) => y < edge[x]! ? speck(grass, 14) : y === edge[x] ? sh(grass, -34) : speck(dirt, 16));
    solidT(2, '#a8754e', 18);
    tile(3, (x, y) => ((x * 7 + y * 3) % 11 === 0 && rnd() < 0.6) ? sh(stone, -22) : speck(stone, 12));
    solidT(4, '#f4dc9a', 12);
    tile(5, () => { const r = rnd(); return r < 0.3 ? hex('#8d8a94') as Px : r < 0.55 ? hex('#b6b2bc') as Px : r < 0.7 ? hex('#a59a8a') as Px : speck(hex('#9c98a2'), 10); });
    tile(6, (x, y) => { const w = Math.sin((x + y * 0.5) * 0.8) > 0.6; return w ? [140, 210, 255, 190] : [64, 150, 236, 170]; }, 0);
    tile(7, (x) => x % 5 === 0 ? hex('#7a4f2e') as Px : speck(hex('#9a6a3f'), 10));
    tile(8, (x, y) => { const d = Math.hypot(x - 7.5, y - 7.5); return d > 7 ? hex('#8a5a34') as Px : Math.floor(d) % 2 ? speck(hex('#e1b77e'), 6) : speck(hex('#c99a5e'), 6); });
    tile(9, () => { const r = rnd(); return r < 0.18 ? hex('#2f9a47') as Px : r > 0.9 ? hex('#7fe37f') as Px : speck(hex('#45bd5a'), 12); });
    tile(10, (x, y) => y % 4 === 3 ? hex('#b07a44') as Px : (x + Math.floor(y / 4) * 6) % 16 === 0 ? hex('#b98448') as Px : speck(hex('#e3b071'), 8));
    tile(11, (x, y) => { const cell = ((Math.floor(x / 5) + Math.floor((y + (Math.floor(x / 5) % 2) * 2) / 4) * 3) % 4); const base = [hex('#8d95a6'), hex('#a3abbb'), hex('#7f8797'), hex('#99a1b1')][cell]!; return (x % 5 === 4 || (y + (Math.floor(x / 5) % 2) * 2) % 4 === 3) ? hex('#646b7a') as Px : speck(base, 8); });
    tile(12, (x, y) => (x === 0 || y === 0 || x === 15 || y === 15) ? [232, 248, 255, 255] : (x - y === 4 || x - y === 5 || x - y === 10) ? [255, 255, 255, 170] : [210, 238, 252, 46], 0);
    tile(13, (x, y) => (y % 8 === 7 || (x + (Math.floor(y / 8) % 2) * 8) % 16 === 0) ? hex('#7d8596') as Px : speck(hex('#b4bccb'), 6));
    solidT(14, '#f4f8ff', 6);
    const sedge: number[] = []; for (let x = 0; x < 16; x++) sedge[x] = 3 + Math.floor(rnd() * 3);
    tile(15, (x, y) => y < sedge[x]! ? speck(snow, 6) : speck(dirt, 16));
    tile(16, (x, y) => (x + y) % 9 === 0 ? [236, 250, 255, 230] : [160, 214, 250, 200], 0);
    tile(17, (x) => x % 4 === 1 ? hex('#4a3322') as Px : speck(hex('#6b4a30'), 10));
    tile(18, () => { const r = rnd(); return r < 0.2 ? hex('#1f6b4a') as Px : speck(hex('#2f8a62'), 12); });
    tile(19, (x, y) => (x === 3 || x === 12) && y % 4 === 1 ? hex('#f6f0c8') as Px : x % 4 === 0 ? hex('#2f9a52') as Px : speck(hex('#4cc06a'), 8));
    tile(20, (x, y) => { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); return d > 6 ? hex('#2f9a52') as Px : speck(hex('#6cd48a'), 8); });
    tile(21, (_x, y) => y % 5 === 4 ? hex('#d9b878') as Px : speck(hex('#f0d49a'), 7));
    // ores: chunky round nuggets in the stone
    const nugs: [number, number][] = [[4, 4], [11, 5], [6, 11], [12, 12], [2, 9]];
    const ore = (t: number, col: string, glow = 0) => { const c = hex(col); tile(t, (x, y) => { const n = nugs.find(([a, b]) => Math.hypot(x + 0.5 - a, y + 0.5 - b) < 1.9); return n ? (Math.hypot(x + 0.5 - n[0] + 0.6, y + 0.5 - n[1] + 0.6) < 0.9 ? [...sh(c, 50), 255, glow] as Px : [...c, 255, glow * 0.6] as Px) : speck(stone, 12); }); };
    ore(22, '#2b2b36'); ore(23, '#e8793a'); ore(24, '#ffd23f'); ore(25, '#c86bff', 0.9);
    tile(26, () => { const r = rnd(); return r < 0.25 ? hex('#1d1a2c') as Px : r > 0.85 ? hex('#4a3f6e') as Px : speck(hex('#2e2846'), 8); });
    tile(27, (x, y) => x === 0 || y === 0 || x === 15 || y === 15 ? hex('#8a5a34') as Px : (x === 7 || y === 7) ? hex('#b07a44') as Px : speck(hex('#e3b071'), 6));
    tile(28, (x, y) => y < 3 ? speck(hex('#c99a5e'), 6) : (x === 2 || x === 13) ? hex('#7a4f2e') as Px : (y > 6 && y < 11 && x > 4 && x < 11) ? (x === 5 || x === 10 || y === 7 || y === 10 ? hex('#5a6170') as Px : hex('#c0c7d4') as Px) : speck(hex('#d4a468'), 6));
    tile(29, (x, y) => (x > 3 && x < 12 && y > 6 && y < 13) ? ((y > 9) ? [255, 150 + rnd() * 60, 40, 255, 1] : hex('#3a2a2a') as Px) : speck(hex('#b08a7a'), 10));
    tile(30, (x, y) => y % 4 === 3 ? hex('#7a5030') as Px : (x + Math.floor(y / 4) * 6) % 16 === 0 ? hex('#80563a') as Px : speck(hex('#b07e52'), 8));
    tile(31, (x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); if (e < 2) return hex('#3b3550') as Px; if (e === 2 || x === 7 || x === 8) return hex('#5a5272') as Px; return [255, 214 + rnd() * 30, 120, 255, 1]; }, 0);
    tile(32, (x, y) => { const d = Math.hypot(x - 5, y - 5); return d < 2.2 ? [255, 210, 245, 255] : [236 - y * 2, 96, 200 - x * 2, 255]; });
    const wool = (t: number, col: string) => { const c = hex(col); tile(t, (x, y) => (Math.sin(x * 1.3 + Math.floor(y / 3) * 2) > 0.7) ? sh(c, -18) : speck(c, 6)); };
    wool(33, '#fff6e6'); wool(34, '#ff9ccf'); wool(35, '#8ff0c4'); wool(36, '#8cc8ff');
    const metal = (t: number, col: string, glow = 0) => { const c = hex(col); tile(t, (x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 2 ? [...sh(c, -30), 255, glow] as Px : (x - y === 3 || x - y === 4) && e > 2 ? [...sh(c, 40), 255, glow] as Px : [...sh(c, (rnd() - 0.5) * 6), 255, glow * 0.8] as Px; }); };
    metal(37, '#e8793a'); metal(38, '#ffd23f'); metal(39, '#c86bff', 0.75);
    solidT(40, '#a9b4cc', 8); solidT(41, '#d9784e', 8);
    // plants: see-through tiles drawn as crossed quads
    const clear = (t: number) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(t, x, y, [0, 0, 0, 0]); };
    const stem = (t: number, top: number) => { for (let y = top; y < 16; y++) px(t, 7, y, hex('#3caa4a')); px(t, 6, 12, hex('#3caa4a')); px(t, 5, 11, hex('#3caa4a')); px(t, 8, 10, hex('#3caa4a')); px(t, 9, 9, hex('#3caa4a')); };
    const bloom = (t: number, col: string, cx: number, cy: number) => { const c = hex(col); for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (Math.abs(x) + Math.abs(y) <= 2) px(t, cx + x, cy + y, Math.abs(x) + Math.abs(y) === 0 ? hex('#fff3b0') : c); };
    clear(42); stem(42, 6); bloom(42, '#ffd23f', 7, 5);
    clear(43); stem(43, 6); bloom(43, '#ff7ec2', 7, 5); px(43, 6, 8, hex('#ff7ec2')); px(43, 8, 8, hex('#ff7ec2'));
    clear(44); for (let b = 0; b < 7; b++) { const x0 = 1 + b * 2 + Math.floor(rnd() * 2), hh = 6 + Math.floor(rnd() * 8); for (let y = 15; y > 15 - hh; y--) px(44, Math.min(15, x0 + Math.floor((15 - y) / 5) * (b % 2 ? 1 : -1) + 0), y, sh(grass, -10 + (15 - y) * 2)); }
    clear(45); for (let y = 9; y < 16; y++) { px(45, 7, y, hex('#f2e8d8')); px(45, 8, y, hex('#e6dac8')); } for (let y = 4; y < 9; y++) for (let x = 3; x < 13; x++) if (Math.hypot(x - 7.5, (y - 8.5) * 1.5) < 5.5) px(45, x, y, (x + y) % 4 === 0 ? [220, 255, 250, 255, 1] : [90, 230, 210, 255, 0.9]);
    clear(46); for (let y = 3; y < 16; y++) for (let x = 1; x < 15; x++) if (Math.hypot(x - 7.5, (y - 9.5) * 1.1) < 6.8 && rnd() < 0.85) px(46, x, y, speck(hex('#3aa556'), 18)); for (const [bx, by] of [[4, 7], [10, 6], [7, 11], [12, 11], [3, 12]] as const) { px(46, bx, by, hex('#5a8cff')); px(46, bx + 1, by, hex('#3a64d8')); px(46, bx, by + 1, hex('#3a64d8')); px(46, bx + 1, by + 1, hex('#2a4aa8')); }
    tile(47, (x, y) => { const d = Math.hypot(x - 7.5, y - 7.5); return d < 3 ? [255, 160, 60, 255, 1] : d < 4 ? hex('#3a2a2a') as Px : speck(hex('#b08a7a'), 8); });
    tile(48, (x, y) => (x === 0 || y === 0 || x === 15 || y === 15) ? hex('#d9b878') as Px : speck(hex('#f0d49a'), 6));
    g.putImageData(img, 0, 0); gg.putImageData(gimg, 0, 0);
    const mk = (c: HTMLCanvasElement) => {
        const tex = new THREE.CanvasTexture(c); tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    };
    return { atlas: mk(cv), glow: mk(gv), canvas: cv };
}

/** the crack overlay while you dig: 8 stages side by side */
export function makeCrackTex(): THREE.CanvasTexture {
    const cv = document.createElement('canvas'); cv.width = 16 * 8; cv.height = 16;
    const g = cv.getContext('2d')!; let seed = 31; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const lines: number[][] = []; for (let i = 0; i < 24; i++) { const a = rnd() * Math.PI * 2, x = 8 + Math.cos(a) * rnd() * 3, y = 8 + Math.sin(a) * rnd() * 3; lines.push([x, y, x + Math.cos(a) * (3 + rnd() * 6), y + Math.sin(a) * (3 + rnd() * 6)]); }
    for (let s = 0; s < 8; s++) {
        g.strokeStyle = 'rgba(30,20,50,0.7)'; g.lineWidth = 1;
        const n = Math.floor((s + 1) / 8 * lines.length);
        for (let i = 0; i < n; i++) { const l = lines[i]!; g.beginPath(); g.moveTo(s * 16 + l[0]!, l[1]!); g.lineTo(s * 16 + l[2]!, l[3]!); g.stroke(); }
    }
    const tex = new THREE.CanvasTexture(cv); tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;
    tex.repeat.set(1 / 8, 1);
    return tex;
}

/** UVs of one atlas tile on a box (the block in your hand, a dropped block) */
export function cubeGeo(id: number, size = 1): THREE.BoxGeometry {
    const b = BLOCKS[id], g = new THREE.BoxGeometry(size, size, size), uv = g.attributes.uv as THREE.BufferAttribute;
    const T = 1 / ATLAS_N, IN = 0.5 / (16 * ATLAS_N);
    // box faces: +x, -x, +y, -y, +z, -z (4 vertices each)
    const tiles = b ? [b.tex[1], b.tex[1], b.tex[0], b.tex[2], b.tex[1], b.tex[1]] : [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < uv.count; i++) {
        const t = tiles[Math.floor(i / 4)]!, tu = (t % ATLAS_N) * T, tv = Math.floor(t / ATLAS_N) * T, u = uv.getX(i), v = uv.getY(i);
        uv.setXY(i, tu + IN + u * (T - 2 * IN), 1 - (tv + IN + (1 - v) * (T - 2 * IN)));
    }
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
const AO = [0.5, 0.68, 0.84, 1];
const hash = (i: number, j: number, k: number): number => { let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function faceUV(d: readonly number[], cx: number, cy: number, cz: number): [number, number] {
    if (d[1]) return [cx, cz];
    if (d[0]! > 0) return [1 - cz, cy]; if (d[0]! < 0) return [cz, cy];
    if (d[2]! > 0) return [cx, cy]; return [1 - cx, cy];
}

export interface ChunkArrays { p: number[]; n: number[]; u: number[]; c: number[]; ix: number[] }
const newArrays = (): ChunkArrays => ({ p: [], n: [], u: [], c: [], ix: [] });

/** how lit a cell is by the sky: 1 in the open, dimmer the further under cover */
export function skyLight(g: Grid, i: number, j: number, k: number): number {
    if (i < 0 || k < 0 || i >= g.W || k >= g.W || j >= H) return 1;
    const t = g.top[i + g.W * k]!;
    if (j > t) return 1;
    return Math.max(0.28, 0.8 - (t - j) * 0.05);
}

/** the faces of one chunk: [solid, plants, see-through] */
export function meshChunk(g: Grid, key: number): [ChunkArrays, ChunkArrays, ChunkArrays] {
    const CW = g.CW, ci = key % CW, ck = Math.floor(key / CW) % CW, cj = Math.floor(key / (CW * CW));
    const out: [ChunkArrays, ChunkArrays, ChunkArrays] = [newArrays(), newArrays(), newArrays()];
    const T = 1 / ATLAS_N, IN = 0.5 / (16 * ATLAS_N), V = g.v, W = g.W;
    for (let j = cj * C; j < (cj + 1) * C; j++) for (let k = ck * C; k < (ck + 1) * C; k++) for (let i = ci * C; i < (ci + 1) * C; i++) {
        const id = V[i + W * (k + W * j)]!; if (!id) continue;
        const Bd = BLOCKS[id]; if (!Bd) continue;
        const vary = 0.95 + hash(i, j, k) * 0.08;
        if (Bd.shape === 'plant') {
            const o = out[1], t = Bd.tex[0], tu = (t % ATLAS_N) * T, tv = Math.floor(t / ATLAS_N) * T, L = (Bd.glow ? 1 : skyLight(g, i, j, k)) * vary;
            const r = 0.42, cx = i + 0.5, cz = k + 0.5;
            for (const [ax, az, bx, bz] of [[-r, -r, r, r], [-r, r, r, -r]] as const) {
                const base = o.p.length / 3;
                o.p.push(cx + ax, j, cz + az, cx + ax, j + 0.9, cz + az, cx + bx, j + 0.9, cz + bz, cx + bx, j, cz + bz);
                for (let q = 0; q < 4; q++) { o.n.push(0, 1, 0); o.c.push(L, L, L); }
                o.u.push(tu + IN, 1 - (tv + T - IN), tu + IN, 1 - (tv + IN), tu + T - IN, 1 - (tv + IN), tu + T - IN, 1 - (tv + T - IN));
                o.ix.push(base, base + 1, base + 2, base, base + 2, base + 3);
            }
            continue;
        }
        const see = Bd.shape !== 'cube', o = out[see ? 2 : 0];
        const water = Bd.shape === 'water';
        const topH = water && g.get(i, j + 1, k) !== B.WATER ? 0.88 : 1;
        for (const f of FACES) {
            const ni = i + f.d[0], nj = j + f.d[1], nk = k + f.d[2];
            if (ni < 0 || nk < 0 || ni >= W || nk >= W) continue;
            const nid = g.get(ni, nj, nk);
            if (isOpaque(nid)) continue;
            if (see && nid === id) continue;
            if (water && f.d[1] === 1 && nid && nid !== B.WATER && BLOCKS[nid]?.shape !== 'plant') continue;
            const t = Bd.tex[f.s], tu = (t % ATLAS_N) * T, tv = Math.floor(t / ATLAS_N) * T;
            const base = o.p.length / 3, ao: number[] = [];
            const ax = f.d[0] ? [1, 2] : f.d[1] ? [0, 2] : [0, 1];
            const L = Bd.glow ? 1.15 : skyLight(g, ni, nj, nk);
            for (const cc of f.c) {
                o.p.push(i + cc[0], j + (cc[1] ? topH : 0), k + cc[2]);
                o.n.push(f.d[0], f.d[1], f.d[2]);
                const uv = faceUV(f.d, cc[0], cc[1], cc[2]);
                o.u.push(tu + IN + uv[0] * (T - 2 * IN), 1 - (tv + IN + (1 - uv[1]) * (T - 2 * IN)));
                let a = 3;
                if (!see) {
                    const s1 = [0, 0, 0], s2 = [0, 0, 0];
                    s1[ax[0]!] = cc[ax[0]!] ? 1 : -1; s2[ax[1]!] = cc[ax[1]!] ? 1 : -1;
                    const A = isOpaque(g.get(ni + s1[0]!, nj + s1[1]!, nk + s1[2]!)) ? 1 : 0;
                    const Bb = isOpaque(g.get(ni + s2[0]!, nj + s2[1]!, nk + s2[2]!)) ? 1 : 0;
                    const Cc = isOpaque(g.get(ni + s1[0]! + s2[0]!, nj + s1[1]! + s2[1]!, nk + s1[2]! + s2[2]!)) ? 1 : 0;
                    a = A && Bb ? 0 : 3 - (A + Bb + Cc);
                }
                ao.push(a);
                const k2 = f.sh * AO[a]! * vary * L;
                o.c.push(k2, k2, k2);
            }
            if (ao[0]! + ao[2]! < ao[1]! + ao[3]!) o.ix.push(base, base + 1, base + 3, base + 1, base + 2, base + 3);
            else o.ix.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
    }
    return out;
}

// ---------- the meshes ----------
export interface ChunkMats { solid: THREE.Material; plant: THREE.Material; see: THREE.Material }

export class ChunkMeshes {
    readonly group = new THREE.Group();
    private chunks = new Map<number, THREE.Mesh[]>();
    shadows = false;

    constructor(private grid: Grid, private mats: ChunkMats) {}

    /** mesh what changed, nearest to (x, z) first; at most `max` chunks this time */
    flush(max = Infinity, x = 0, z = 0): number {
        const d = this.grid.dirty; if (!d.size) return 0;
        let keys = [...d];
        if (max < d.size) {
            const CW = this.grid.CW, dist = (key: number) => { const ci = key % CW, ck = Math.floor(key / CW) % CW; return Math.hypot(ci * C + 8 - x, ck * C + 8 - z); };
            keys = keys.map((k) => [k, dist(k)] as const).sort((a, b) => a[1] - b[1]).slice(0, max).map((a) => a[0]);
        }
        for (const key of keys) { d.delete(key); this.build(key); }
        return keys.length;
    }

    private build(key: number): void {
        const old = this.chunks.get(key);
        if (old) for (const m of old) { this.group.remove(m); m.geometry.dispose(); }
        const meshes: THREE.Mesh[] = [];
        const mats = [this.mats.solid, this.mats.plant, this.mats.see];
        meshChunk(this.grid, key).forEach((o, gi) => {
            if (!o.ix.length) return;
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3));
            g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3));
            g.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2));
            g.setAttribute('color', new THREE.Float32BufferAttribute(o.c, 3));
            g.setIndex(o.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(o.ix, 1) : new THREE.Uint16BufferAttribute(o.ix, 1));
            g.computeBoundingSphere();
            const m = new THREE.Mesh(g, mats[gi]);
            m.castShadow = gi === 0 && this.shadows; m.receiveShadow = this.shadows;
            if (gi === 2) m.renderOrder = 2;
            m.matrixAutoUpdate = false; m.updateMatrix();
            this.group.add(m); meshes.push(m);
        });
        if (meshes.length) this.chunks.set(key, meshes); else this.chunks.delete(key);
    }

    setShadows(on: boolean): void {
        this.shadows = on;
        for (const ms of this.chunks.values()) for (const m of ms) { m.castShadow = on && m.material === this.mats.solid; m.receiveShadow = on; }
    }

    /** hide chunks past `dist` blocks from (x, z) (weak devices draw less) */
    cull(x: number, z: number, dist: number): void {
        const CW = this.grid.CW;
        for (const [key, ms] of this.chunks) {
            const ci = key % CW, ck = Math.floor(key / CW) % CW;
            const vis = Math.hypot(ci * C + 8 - x, ck * C + 8 - z) < dist + 12;
            for (const m of ms) m.visible = vis;
        }
    }

    get count(): number { return this.chunks.size; }

    dispose(): void {
        for (const ms of this.chunks.values()) for (const m of ms) { this.group.remove(m); m.geometry.dispose(); }
        this.chunks.clear();
    }
}
