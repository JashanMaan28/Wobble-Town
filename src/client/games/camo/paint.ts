// A hider's paint as data: one colour per cell (6 body parts x 6 sides x 8 x 8 cells, plus one colour for hair,
// hats and back things), how it goes over the network, and how copies stay in step. No three.js.
//
// Over the mesh a whole coat is a palette (at most 64 colours) and one character per cell, about 2.4 KB. While
// someone paints, only the cells that changed go out (reliable, in order), grouped by colour as runs of cells.
// Every coat has a version that goes up with each change, so a copy that missed a change (or a newcomer)
// notices and asks the owner for the whole coat again.

import { ACC, DIM, FC, G, NC, PC } from './constants';

export const WHITE = '#ffffff';
export const white = (): string[] => new Array<string>(NC).fill(WHITE);

const A64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const A64I = new Map([...A64].map((c, i) => [c, i]));
const HEX6 = /^[0-9a-f]{6}$/;

/** cell number -> body part (0 head, 1 torso, 2 left arm, 3 right arm, 4 left leg, 5 right leg; 6 = hair, hats, back things) */
export const partOf = (idx: number): number => idx === ACC ? 6 : (idx / PC) | 0;
/** the cell number of part p, side f, column i, row j */
export const cellIndex = (p: number, f: number, i: number, j: number): number => p * PC + f * FC + j * G + i;

/** where a cell's centre is on its part's box (part-local, before scaling), written to out */
export function cellLocal(p: number, f: number, i: number, j: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const [W, H, D] = DIM[p]!, u = (i + 0.5) / G, v = (j + 0.5) / G;
    let x: number, y: number, z: number;
    switch (f) {
        case 0: x = W / 2; y = (v - 0.5) * H; z = (0.5 - u) * D; break;
        case 1: x = -W / 2; y = (v - 0.5) * H; z = (u - 0.5) * D; break;
        case 2: x = (u - 0.5) * W; y = H / 2; z = (0.5 - v) * D; break;
        case 3: x = (u - 0.5) * W; y = -H / 2; z = (v - 0.5) * D; break;
        case 4: x = (u - 0.5) * W; y = (v - 0.5) * H; z = D / 2; break;
        default: x = (0.5 - u) * W; y = (v - 0.5) * H; z = -D / 2;
    }
    out.x = x; out.y = y; out.z = z;
    return out;
}

/** the colour the old game puffed out of a moving hider: the middle of the torso's front */
export const PUFF_CELL = PC + 4 * FC + (G / 2) * G + G / 2;

// ---------- painting a lot at once ----------
const range = (a: number, n: number): number[] => Array.from({ length: n }, (_, k) => a + k);

/** every cell of body part p (6 = hair, hats and back things, one cell) */
export const partCells = (p: number): number[] => p === 6 ? [ACC] : range(p * PC, PC);

/** every cell on the same side of the same part as cell idx */
export const sideCells = (idx: number): number[] => idx === ACC ? [ACC] : range(idx - (idx % FC), FC);

/** the cells of a group of parts (GROUPS in constants: head, torso, arms, legs, all) */
export function groupCells(parts: readonly number[], acc: boolean): number[] {
    const out: number[] = [];
    for (const p of parts) out.push(...partCells(p));
    if (acc) out.push(ACC);
    return out;
}

/** what a fill tool covers when you click cell idx: 'side' = that side of the part, 'part' = the whole part */
export const fillCells = (kind: 'side' | 'part', idx: number): number[] => kind === 'side' ? sideCells(idx) : partCells(partOf(idx));

/** paint cells in place; true when anything changed */
export function paintCells(P: string[], cells: readonly number[], col: string): boolean {
    let ch = false;
    for (const i of cells) if (i >= 0 && i < NC && P[i] !== col) { P[i] = col; ch = true; }
    return ch;
}

/** the last few coats, to undo a stroke or a fill */
export class PaintUndo {
    private st: string[][] = [];
    constructor(private max = 30) {}
    get size(): number { return this.st.length; }
    /** keep a copy of the coat as it is before a change */
    push(P: readonly string[]): void { this.st.push(P.slice()); if (this.st.length > this.max) this.st.shift(); }
    /** put the last kept coat back into P; false when there's nothing to undo */
    undo(P: string[]): boolean {
        const s = this.st.pop(); if (!s) return false;
        for (let i = 0; i < NC; i++) P[i] = s[i]!;
        return true;
    }
    clear(): void { this.st.length = 0; }
}

// ---------- the whole coat ----------
export interface PaintFull { p: string[]; s: string }

function near(pal: string[], c: string): number {
    const n = parseInt(c.slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
    let best = 0, bd = Infinity;
    pal.forEach((h, i) => { const m = parseInt(h, 16), d = (r - (m >> 16 & 255)) ** 2 + (g - (m >> 8 & 255)) ** 2 + (b - (m & 255)) ** 2; if (d < bd) { bd = d; best = i; } });
    return best;
}

/** a palette and one character per cell; past 64 colours a cell takes the nearest one already in the palette */
export function encodePaint(P: readonly string[]): PaintFull {
    const pal: string[] = [], map = new Map<string, number>();
    let s = '';
    for (const c of P) {
        let k = map.get(c);
        if (k === undefined) {
            if (pal.length < 64) { k = pal.length; map.set(c, k); pal.push(c.slice(1)); }
            else { k = near(pal, c); map.set(c, k); }
        }
        s += A64[k];
    }
    return { p: pal, s };
}

/** a coat from the network, or null when it isn't one */
export function decodePaint(d: unknown): string[] | null {
    if (!d || typeof d !== 'object') return null;
    const o = d as { p?: unknown; s?: unknown };
    if (!Array.isArray(o.p) || typeof o.s !== 'string' || o.s.length !== NC || o.p.length > 64) return null;
    const pal = o.p.map((h) => '#' + (String(h).toLowerCase().replace(/[^0-9a-f]/g, '') + '000000').slice(0, 6));
    const out = new Array<string>(NC);
    for (let i = 0; i < NC; i++) { const k = A64I.get(o.s[i]!); out[i] = k !== undefined ? pal[k] ?? WHITE : WHITE; }
    return out;
}

// ---------- changes ----------
/** cells that changed, grouped by their new colour: [hex without '#', runs] where each run is 3 characters (start, start, length - 1) */
export type PaintChanges = [string, string][];

/** what changed from a to b (null when nothing did) */
export function diffPaint(a: readonly string[], b: readonly string[]): PaintChanges | null {
    const by = new Map<string, number[]>();
    for (let i = 0; i < NC; i++) if (a[i] !== b[i]) { const c = b[i]!; let l = by.get(c); if (!l) by.set(c, l = []); l.push(i); }
    if (!by.size) return null;
    const out: PaintChanges = [];
    for (const [c, idx] of by) {
        let s = '';
        for (let k = 0; k < idx.length;) {
            const st = idx[k]!; let n = 1;
            while (k + n < idx.length && idx[k + n] === st + n && n < 64) n++;
            s += A64[st >> 6]! + A64[st & 63]! + A64[n - 1]!;
            k += n;
        }
        out.push([c.slice(1), s]);
    }
    return out;
}

/** apply changes in place; false (and nothing changed) when they're malformed */
export function applyChanges(P: string[], d: unknown): boolean {
    if (!Array.isArray(d) || d.length > NC) return false;
    const todo: [string, number, number][] = [];
    for (const e of d) {
        if (!Array.isArray(e) || e.length !== 2 || typeof e[0] !== 'string' || typeof e[1] !== 'string' || !HEX6.test(e[0]) || e[1].length % 3) return false;
        const s = e[1];
        for (let k = 0; k < s.length; k += 3) {
            const a = A64I.get(s[k]!), b = A64I.get(s[k + 1]!), n = A64I.get(s[k + 2]!);
            if (a === undefined || b === undefined || n === undefined) return false;
            const st = a * 64 + b;
            if (st + n >= NC) return false;
            todo.push(['#' + e[0], st, n + 1]);
        }
    }
    for (const [c, st, n] of todo) for (let i = st; i < st + n; i++) P[i] = c;
    return true;
}

// ---------- keeping copies in step ----------
/** one copy of someone's coat: which round it belongs to and how many changes it has seen */
export interface PaintCopy { paint: string[]; round: number; ver: number }

export const newCopy = (round: number): PaintCopy => ({ paint: white(), round, ver: 0 });

/** a whole coat arrived: take it unless it's older than what we have. true = taken */
export function takeFull(c: PaintCopy, round: number, ver: number, paint: string[]): boolean {
    if (round < c.round || (round === c.round && ver < c.ver)) return false;
    c.paint = paint; c.round = round; c.ver = ver;
    return true;
}

/**
 * Changes arrived. 'ok' = applied; 'old' = we already have them (or they're from a past round); 'gap' = we missed
 * something in between (or it's a round we haven't started): ask the owner for the whole coat.
 */
export function takeChanges(c: PaintCopy, round: number, ver: number, d: unknown): 'ok' | 'old' | 'gap' | 'bad' {
    if (round < c.round || (round === c.round && ver <= c.ver)) return 'old';
    if (round > c.round || ver !== c.ver + 1) return 'gap';
    if (!applyChanges(c.paint, d)) return 'bad';
    c.ver = ver;
    return 'ok';
}
