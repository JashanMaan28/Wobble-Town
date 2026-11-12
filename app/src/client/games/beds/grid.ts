// The block world: one byte per cell, and which chunks need meshing again. No three.js scene here, so the
// rules, the bots and the tests use it as it is; the scene meshes the dirty chunks (mesher.ts).
//
// A watcher gets the world as a compact snapshot: every cell that differs from the freshly generated map, four
// bytes each (cell as 24 bits, then the block). Sent reliably; the mesh splits big messages by itself.

import { BLOCKS, C, CH, CN, H, N } from './constants';

export const idx = (i: number, j: number, k: number): number => i + N * (k + N * j);
export const inside = (i: number, j: number, k: number): boolean => i >= 0 && j >= 0 && k >= 0 && i < N && j < H && k < N;
export const cellOf = (c: number): [number, number, number] => [c % N, Math.floor(c / (N * N)), Math.floor(c / N) % N];
export const CELLS = N * N * H;

export class Grid {
    readonly v = new Uint8Array(CELLS);
    /** chunk keys (ci + CN * (ck + CN * cj)) whose mesh is out of date */
    readonly dirty = new Set<number>();

    get(i: number, j: number, k: number): number { return inside(i, j, k) ? this.v[idx(i, j, k)]! : 0; }
    /** solid height of a cell for collisions (0 = nothing there) */
    solidH(i: number, j: number, k: number): number { const id = this.get(i, j, k); return id ? BLOCKS[id]?.h ?? 1 : 0; }

    /** change a cell; `quiet` = don't mark chunks (building the map) */
    set(i: number, j: number, k: number, id: number, quiet = false): boolean {
        if (!inside(i, j, k)) return false;
        const c = idx(i, j, k); if (this.v[c] === id) return false;
        this.v[c] = id;
        if (!quiet) this.touch(i, j, k);
        return true;
    }

    setCell(c: number, id: number): boolean { if (c < 0 || c >= CELLS) return false; const [i, j, k] = cellOf(c); return this.set(i, j, k, id); }

    /** mark the chunk of a cell, and the next chunk when it's on an edge (its faces and shading change too) */
    touch(i: number, j: number, k: number): void {
        const ci = Math.floor(i / C), cj = Math.floor(j / C), ck = Math.floor(k / C);
        const mark = (a: number, b: number, d: number) => { if (a >= 0 && b >= 0 && d >= 0 && a < CN && b < CH && d < CN) this.dirty.add(a + CN * (d + CN * b)); };
        mark(ci, cj, ck);
        const li = i % C, lj = j % C, lk = k % C;
        if (li === 0) mark(ci - 1, cj, ck); if (li === C - 1) mark(ci + 1, cj, ck);
        if (lj === 0) mark(ci, cj - 1, ck); if (lj === C - 1) mark(ci, cj + 1, ck);
        if (lk === 0) mark(ci, cj, ck - 1); if (lk === C - 1) mark(ci, cj, ck + 1);
    }

    /** every chunk out of date (after building the map) */
    dirtyAll(): void { for (let c = 0; c < CN * CN * CH; c++) this.dirty.add(c); }

    hasNeighbor(i: number, j: number, k: number): boolean {
        return !!(this.get(i + 1, j, k) || this.get(i - 1, j, k) || this.get(i, j + 1, k) || this.get(i, j - 1, k) || this.get(i, j, k + 1) || this.get(i, j, k - 1));
    }
}

// ---------- the snapshot ----------
export const SNAP_TAG = 0xb5;
const SNAP_HEAD = 5;

/** every cell of `cur` that differs from `base`, as one binary message */
export function encodeWorld(cur: Uint8Array, base: Uint8Array): Uint8Array {
    let n = 0;
    for (let c = 0; c < cur.length; c++) if (cur[c] !== base[c]) n++;
    const out = new Uint8Array(SNAP_HEAD + n * 4), d = new DataView(out.buffer);
    d.setUint8(0, SNAP_TAG); d.setUint32(1, n);
    let o = SNAP_HEAD;
    for (let c = 0; c < cur.length; c++) {
        if (cur[c] === base[c]) continue;
        out[o] = c & 255; out[o + 1] = (c >> 8) & 255; out[o + 2] = (c >> 16) & 255; out[o + 3] = cur[c]!;
        o += 4;
    }
    return out;
}

export const isWorldSnap = (b: Uint8Array): boolean => b.length >= SNAP_HEAD && b[0] === SNAP_TAG;

/** apply a snapshot onto a grid holding the generated map; false when it's malformed. With `base` (the generated
 *  map) the grid may hold anything: cells the snapshot doesn't list go back to the map first (a snapshot sent again) */
export function applyWorld(b: Uint8Array, g: Grid, base?: Uint8Array): boolean {
    if (!isWorldSnap(b)) return false;
    const n = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(1);
    if (b.length < SNAP_HEAD + n * 4) return false;
    if (base) {
        const listed = new Set<number>();
        for (let q = 0, o = SNAP_HEAD; q < n; q++, o += 4) listed.add(b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16));
        for (let c = 0; c < g.v.length; c++) if (g.v[c] !== base[c] && !listed.has(c)) g.setCell(c, base[c]!);
    }
    for (let q = 0, o = SNAP_HEAD; q < n; q++, o += 4) {
        const c = b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16), id = b[o + 3]!;
        if (c >= CELLS || (id && !BLOCKS[id])) continue;
        g.setCell(c, id);
    }
    return true;
}
