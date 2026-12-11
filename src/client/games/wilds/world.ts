// The block world: one byte per cell, a height map for sky light, which chunks need meshing again, and the
// generator that grows an island from a seed: rolling meadows, forests, a desert, snowy hills and peaks,
// caves with ore veins, beaches and the sea all round. No three.js here, so tests use it as it is.
//
// Saving and sending the world: every cell that differs from the freshly generated island, four bytes each
// (cell as 24 bits, then the block). The same seed always grows the same island, so that's all anyone needs.

import { B, BLOCKS, isOpaque } from './blocks';

export const H = 64, C = 16;
/** the sea's surface */
export const SEA = 22;
export type WorldSize = 128 | 192 | 256;

export class Grid {
    readonly v: Uint8Array;
    /** per column: the highest block that blocks the sky (leaves, water and plants don't), -1 = none */
    readonly top: Int16Array;
    /** chunk keys (ci + CW * (ck + CW * cj)) whose mesh is out of date */
    readonly dirty = new Set<number>();
    /** chunks across (x and z) */
    readonly CW: number;
    readonly CH = H / C;

    constructor(readonly W: number) {
        this.v = new Uint8Array(W * W * H);
        this.top = new Int16Array(W * W).fill(-1);
        this.CW = W / C;
    }

    idx(i: number, j: number, k: number): number { return i + this.W * (k + this.W * j); }
    inside(i: number, j: number, k: number): boolean { return i >= 0 && j >= 0 && k >= 0 && i < this.W && j < H && k < this.W; }
    get(i: number, j: number, k: number): number { return this.inside(i, j, k) ? this.v[i + this.W * (k + this.W * j)]! : 0; }
    cellOf(c: number): [number, number, number] { const W = this.W; return [c % W, Math.floor(c / (W * W)), Math.floor(c / W) % W]; }

    /** change a cell; `quiet` = don't mark chunks or fix the height map (generating) */
    set(i: number, j: number, k: number, id: number, quiet = false): boolean {
        if (!this.inside(i, j, k)) return false;
        const c = this.idx(i, j, k); if (this.v[c] === id) return false;
        this.v[c] = id;
        if (!quiet) {
            const col = i + this.W * k, was = this.top[col]!;
            if (blocksSky(id) && j > was) this.top[col] = j;
            else if (j === was && !blocksSky(id)) this.fixTop(i, k);
            this.touch(i, j, k);
            // the sky light under it changed: everything below in this column is meshed again
            if (this.top[col] !== was) for (let cj = 0; cj <= Math.floor(Math.max(was, j) / C); cj++) this.mark(Math.floor(i / C), cj, Math.floor(k / C));
        }
        return true;
    }

    setCell(c: number, id: number): boolean { const [i, j, k] = this.cellOf(c); return this.set(i, j, k, id); }

    fixTop(i: number, k: number): void {
        let j = H - 1; while (j >= 0 && !blocksSky(this.v[this.idx(i, j, k)]!)) j--;
        this.top[i + this.W * k] = j;
    }

    /** the whole height map (after generating or loading) */
    fixAllTops(): void { for (let k = 0; k < this.W; k++) for (let i = 0; i < this.W; i++) this.fixTop(i, k); }

    mark(ci: number, cj: number, ck: number): void {
        if (ci >= 0 && cj >= 0 && ck >= 0 && ci < this.CW && cj < this.CH && ck < this.CW) this.dirty.add(ci + this.CW * (ck + this.CW * cj));
    }

    /** mark the chunk of a cell, and the next chunk when it's on an edge (its faces and shading change too) */
    touch(i: number, j: number, k: number): void {
        const ci = Math.floor(i / C), cj = Math.floor(j / C), ck = Math.floor(k / C);
        this.mark(ci, cj, ck);
        const li = i % C, lj = j % C, lk = k % C;
        if (li === 0) this.mark(ci - 1, cj, ck); if (li === C - 1) this.mark(ci + 1, cj, ck);
        if (lj === 0) this.mark(ci, cj - 1, ck); if (lj === C - 1) this.mark(ci, cj + 1, ck);
        if (lk === 0) this.mark(ci, cj, ck - 1); if (lk === C - 1) this.mark(ci, cj, ck + 1);
    }

    dirtyAll(): void { for (let c = 0; c < this.CW * this.CW * this.CH; c++) this.dirty.add(c); }

    /** the highest solid-ish block in a column (for spawning things on the ground), -1 = none */
    ground(i: number, k: number): number {
        if (i < 0 || k < 0 || i >= this.W || k >= this.W) return -1;
        for (let j = H - 1; j >= 0; j--) { const id = this.v[this.idx(i, j, k)]!; if (id && BLOCKS[id]?.solid) return j; if (id === B.WATER) return -1; }
        return -1;
    }

    /** is the cell open to the sky */
    sky(i: number, j: number, k: number): boolean { return i < 0 || k < 0 || i >= this.W || k >= this.W || j > this.top[i + this.W * k]!; }
}

const blocksSky = (id: number): boolean => isOpaque(id) && id !== B.LEAVES && id !== B.PINE_LEAVES;

// ---------- noise ----------
function hash(seed: number, x: number, y: number, z: number): number {
    let h = (seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}
const fade = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** smooth noise in -1..1 */
export function noise2(seed: number, x: number, z: number): number {
    const xi = Math.floor(x), zi = Math.floor(z), u = fade(x - xi), v = fade(z - zi);
    const a = hash(seed, xi, 0, zi), b = hash(seed, xi + 1, 0, zi), c = hash(seed, xi, 0, zi + 1), d = hash(seed, xi + 1, 0, zi + 1);
    return lerp(lerp(a, b, u), lerp(c, d, u), v) * 2 - 1;
}
export function noise3(seed: number, x: number, y: number, z: number): number {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
    const n = (a: number, b: number, c: number) => hash(seed, xi + a, yi + b, zi + c);
    return lerp(lerp(lerp(n(0, 0, 0), n(1, 0, 0), u), lerp(n(0, 1, 0), n(1, 1, 0), u), v),
        lerp(lerp(n(0, 0, 1), n(1, 0, 1), u), lerp(n(0, 1, 1), n(1, 1, 1), u), v), w) * 2 - 1;
}
export function fbm2(seed: number, x: number, z: number, oct = 4): number {
    let s = 0, a = 1, f = 1, t = 0;
    for (let o = 0; o < oct; o++) { s += noise2(seed + o * 101, x * f, z * f) * a; t += a; a *= 0.5; f *= 2; }
    return s / t;
}
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** a seeded random number source */
export function rng(seed: number): () => number {
    let s = seed >>> 0 || 1;
    return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

// ---------- the island ----------
export type Biome = 'beach' | 'meadow' | 'forest' | 'desert' | 'snow' | 'peak' | 'sea';

export interface Island {
    grid: Grid;
    /** the generated world, to diff against */
    base: Uint8Array;
    spawn: { x: number; y: number; z: number };
}

/** the land's height and biome at a column */
export function columnAt(seed: number, W: number, x: number, z: number): { h: number; biome: Biome } {
    const c = W / 2, r = Math.hypot(x - c, z - c) / c;
    const base = 26 + fbm2(seed, x / 64, z / 64) * 12;
    const ridge = 1 - Math.abs(fbm2(seed + 7, x / 80, z / 80, 3));
    const mountain = Math.max(0, ridge - 0.62) * 70 * smooth(-0.2, 0.3, fbm2(seed + 9, x / 120, z / 120, 2));
    let h = base + mountain - smooth(0.68, 1.0, r) * 34;
    h = Math.round(Math.max(3, Math.min(H - 6, h)));
    const t = fbm2(seed + 300, x / 140, z / 140, 3), m = fbm2(seed - 200, x / 90, z / 90, 3);
    let biome: Biome;
    if (h <= SEA - 1) biome = 'sea';
    else if (h <= SEA + 1) biome = t > 0.25 ? 'desert' : 'beach';
    else if (h >= 46) biome = 'peak';
    else if (t > 0.25) biome = 'desert';
    else if (t < -0.28) biome = 'snow';
    else if (m > 0.08) biome = 'forest';
    else biome = 'meadow';
    return { h, biome };
}

export function generate(seed: number, W: WorldSize): Island {
    const g = new Grid(W), V = g.v, WW = W * W;
    const at = (i: number, j: number, k: number) => i + W * k + WW * j;
    const heights = new Int16Array(WW), biomes: Biome[] = new Array(WW);
    // the land
    for (let k = 0; k < W; k++) for (let i = 0; i < W; i++) {
        const { h, biome } = columnAt(seed, W, i, k), col = i + W * k;
        heights[col] = h; biomes[col] = biome;
        V[at(i, 0, k)] = B.CORE;
        const dirtDepth = 3 + Math.floor(hash(seed, i, 1, k) * 2);
        for (let j = 1; j <= h; j++) {
            let id: number = B.STONE;
            const d = h - j;
            if (biome === 'sea') { const n = noise2(seed + 41, i / 9, k / 9); if (d < 2) id = n > 0.35 ? B.CLAY : n < -0.3 ? B.GRAVEL : B.SAND; else if (d < 4) id = B.SAND; }
            else if (biome === 'beach') { if (d < 4) id = B.SAND; }
            else if (biome === 'desert') { if (d < 4) id = B.SAND; else if (d < 8) id = B.SANDSTONE; }
            else if (biome === 'peak') { if (d === 0 && h >= 50) id = B.SNOW; }
            else if (d === 0) id = biome === 'snow' ? B.SNOWY_GRASS : B.GRASS;
            else if (d < dirtDepth) id = B.DIRT;
            V[at(i, j, k)] = id;
        }
        for (let j = h + 1; j <= SEA; j++) V[at(i, j, k)] = biome === 'snow' && j === SEA ? B.ICE : B.WATER;
    }
    // caves: winding tunnels and the odd big cavern, never under the sea
    for (let k = 1; k < W - 1; k++) for (let i = 1; i < W - 1; i++) {
        const col = i + W * k, h = heights[col]!;
        if (biomes[col] === 'sea' || biomes[col] === 'beach') continue;
        const roof = h - (biomes[col] === 'desert' ? 6 : 1);
        for (let j = 2; j < roof; j++) {
            const a = noise3(seed + 11, i / 18, j / 11, k / 18), b = noise3(seed + 12, i / 18, j / 11, k / 18);
            let carve = a * a + b * b < 0.014;
            if (!carve && j < 26) carve = noise3(seed + 13, i / 30, j / 16, k / 30) > 0.6;
            if (carve) V[at(i, j, k)] = B.AIR;
        }
    }
    // ore veins: little random walks through the stone
    const R = rng(seed ^ 0x5eed);
    const vein = (id: number, n: number, y0: number, y1: number, len0: number, len1: number) => {
        for (let q = 0; q < n; q++) {
            let x = Math.floor(R() * W), y = y0 + Math.floor(R() * (y1 - y0)), z = Math.floor(R() * W);
            const len = len0 + Math.floor(R() * (len1 - len0 + 1));
            for (let s = 0; s < len; s++) {
                if (g.inside(x, y, z) && V[at(x, y, z)] === B.STONE) V[at(x, y, z)] = id;
                const d = Math.floor(R() * 6);
                if (d === 0) x++; else if (d === 1) x--; else if (d === 2) y++; else if (d === 3) y--; else if (d === 4) z++; else z--;
            }
        }
    };
    const per = WW / (192 * 192);
    vein(B.COAL_ORE, Math.round(420 * per), 6, 56, 4, 9);
    vein(B.COPPER_ORE, Math.round(260 * per), 4, 42, 3, 7);
    vein(B.GOLD_ORE, Math.round(90 * per), 3, 24, 3, 5);
    vein(B.GEM_ORE, Math.round(55 * per), 2, 15, 2, 4);
    // trees and plants on top
    const put = (i: number, j: number, k: number, id: number, onlyAir = true) => {
        if (!g.inside(i, j, k)) return;
        const c = at(i, j, k); if (onlyAir && V[c] !== B.AIR) return;
        V[c] = id;
    };
    const tree = (i: number, j: number, k: number, r: number) => {
        const h = 4 + Math.floor(r * 3);
        for (let y = 0; y < h; y++) put(i, j + y, k, B.LOG, false);
        for (let y = h - 2; y <= h + 1; y++) {
            const rad = y >= h ? 1 : 2;
            for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
                if (rad === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2 && hash(seed, i + dx, j + y, k + dz) < 0.6) continue;
                put(i + dx, j + y, k + dz, B.LEAVES);
            }
        }
    };
    const pine = (i: number, j: number, k: number, r: number) => {
        const h = 6 + Math.floor(r * 4);
        for (let y = 0; y < h; y++) put(i, j + y, k, B.PINE_LOG, false);
        for (let y = 2; y <= h; y++) {
            const rad = y === h ? 0 : Math.max(0, Math.min(2, Math.floor((h - y) / 2.2) + ((h - y) % 2)));
            for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) if (Math.abs(dx) + Math.abs(dz) <= rad + 1) put(i + dx, j + y, k + dz, B.PINE_LEAVES);
        }
        put(i, j + h, k, B.PINE_LEAVES);
    };
    for (let k = 3; k < W - 3; k++) for (let i = 3; i < W - 3; i++) {
        const col = i + W * k, h = heights[col]!, b = biomes[col]!, top = V[at(i, h, k)], r = hash(seed, i, 7, k), r2 = hash(seed, i, 8, k);
        if (h + 12 >= H || V[at(i, h + 1, k)] !== B.AIR) continue;
        if (top === B.GRASS) {
            const treeP = b === 'forest' ? 0.045 : 0.006;
            if (r < treeP) { (b === 'forest' && r2 < 0.3 ? pine : tree)(i, h + 1, k, r2); continue; }
            if (r < 0.1) put(i, h + 1, k, B.TALLGRASS);
            else if (r < 0.115) put(i, h + 1, k, r2 < 0.5 ? B.FLOWER_Y : B.FLOWER_P);
            else if (r < 0.12) put(i, h + 1, k, B.BUSH);
            else if (b === 'forest' && r < 0.125) put(i, h + 1, k, B.MUSHROOM);
        } else if (top === B.SNOWY_GRASS) {
            if (r < 0.018) pine(i, h + 1, k, r2);
        } else if (top === B.SAND && b === 'desert') {
            if (r < 0.006) { const ch = 2 + Math.floor(r2 * 2); for (let y = 1; y <= ch; y++) put(i, h + y, k, B.CACTUS); }
        }
    }
    // glowcaps on cave floors
    for (let k = 1; k < W - 1; k++) for (let i = 1; i < W - 1; i++) {
        const h = heights[i + W * k]!;
        for (let j = 3; j < h - 3; j++) if (V[at(i, j, k)] === B.AIR && V[at(i, j - 1, k)] === B.STONE && hash(seed, i, j, k) < 0.012) V[at(i, j, k)] = B.MUSHROOM;
    }
    g.fixAllTops();
    // spawn: the nearest dry grass to the middle
    let spawn = { x: W / 2 + 0.5, y: H - 4, z: W / 2 + 0.5 };
    find: for (let rad = 0; rad < W / 2; rad++) for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== rad) continue;
        const i = W / 2 + dx, k = W / 2 + dz, h = heights[i + W * k]!;
        if (V[at(i, h, k)] === B.GRASS && !V[at(i, h + 1, k)] && !V[at(i, h + 2, k)] || V[at(i, h, k)] === B.GRASS && V[at(i, h + 1, k)] === B.TALLGRASS) {
            spawn = { x: i + 0.5, y: h + 1, z: k + 0.5 }; break find;
        }
    }
    return { grid: g, base: V.slice(), spawn };
}

// ---------- edits as bytes ----------
/** every cell of `cur` that differs from `base` */
export function diffWorld(cur: Uint8Array, base: Uint8Array): Uint8Array {
    let n = 0;
    for (let c = 0; c < cur.length; c++) if (cur[c] !== base[c]) n++;
    const out = new Uint8Array(4 + n * 4), d = new DataView(out.buffer);
    d.setUint32(0, n);
    let o = 4;
    for (let c = 0; c < cur.length; c++) {
        if (cur[c] === base[c]) continue;
        out[o] = c & 255; out[o + 1] = (c >> 8) & 255; out[o + 2] = (c >> 16) & 255; out[o + 3] = cur[c]!;
        o += 4;
    }
    return out;
}

/** put a diff onto a grid holding the generated world; false = it's malformed */
export function applyDiff(b: Uint8Array, g: Grid, quiet = false): boolean {
    if (b.length < 4) return false;
    const n = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0);
    if (b.length < 4 + n * 4) return false;
    const max = g.v.length;
    for (let q = 0, o = 4; q < n; q++, o += 4) {
        const c = b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16), id = b[o + 3]!;
        if (c >= max || (id && !BLOCKS[id])) continue;
        if (quiet) g.v[c] = id; else g.setCell(c, id);
    }
    if (quiet) g.fixAllTops();
    return true;
}

export function toB64(b: Uint8Array): string {
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s);
}
export function fromB64(t: string): Uint8Array | null {
    try { const s = atob(t), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; } catch { return null; }
}
