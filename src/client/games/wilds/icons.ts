// Every item's picture, drawn once into one sprite sheet: blocks as little tilted cubes cut from the block
// atlas, and the other items (sticks, bars, berries, tools...) as 16px pixel drawings scaled up. The HUD shows
// them as CSS backgrounds; the held tool in 3D is the same picture on a flat card.

import { BLOCKS, I, ITEMS, TIER_COL, toolOf, isBlock } from './blocks';
import { ATLAS_N } from './mesher';

export const ICON = 32;
const COLS = 12;

export interface IconSheet {
    canvas: HTMLCanvasElement;
    url: string;
    /** item id -> cell in the sheet */
    cell: Map<number, number>;
    cols: number; rows: number;
}

export function makeIcons(atlas: HTMLCanvasElement): IconSheet {
    const ids = ITEMS.map((it, id) => it ? id : -1).filter((id) => id > 0);
    const rows = Math.ceil(ids.length / COLS);
    const cv = document.createElement('canvas'); cv.width = COLS * ICON; cv.height = rows * ICON;
    const g = cv.getContext('2d')!; g.imageSmoothingEnabled = false;
    const cell = new Map<number, number>();
    ids.forEach((id, n) => {
        cell.set(id, n);
        const x = (n % COLS) * ICON, y = Math.floor(n / COLS) * ICON;
        g.save(); g.translate(x, y);
        if (isBlock(id)) drawBlock(g, atlas, id); else drawItem(g, id);
        g.restore();
    });
    let url = '';
    try { url = cv.toDataURL('image/png'); } catch { /* a canvas we can't read: no pictures */ }
    return { canvas: cv, url, cell, cols: COLS, rows };
}

/** a CSS background for one item's picture at `size` px */
export function iconStyle(s: { url: string; cell: Map<number, number>; cols: number; rows: number }, id: number, size: number): Record<string, string> {
    const n = s.cell.get(id); if (n === undefined || !s.url) return {};
    return {
        backgroundImage: `url(${s.url})`, backgroundSize: `${s.cols * size}px ${s.rows * size}px`,
        backgroundPosition: `${-(n % s.cols) * size}px ${-Math.floor(n / s.cols) * size}px`, imageRendering: 'pixelated',
    };
}

function tileOf(atlas: HTMLCanvasElement, t: number): [HTMLCanvasElement, number, number] { return [atlas, (t % ATLAS_N) * 16, Math.floor(t / ATLAS_N) * 16]; }

function drawBlock(g: CanvasRenderingContext2D, atlas: HTMLCanvasElement, id: number): void {
    const b = BLOCKS[id]!;
    if (b.shape === 'plant') { const [a, sx, sy] = tileOf(atlas, b.tex[0]); g.drawImage(a, sx, sy, 16, 16, 2, 2, 28, 28); return; }
    // a tilted cube: top, left side, right side, each a tile squashed into place and shaded
    const face = (t: number, m: [number, number, number, number, number, number], dark: number) => {
        const [a, sx, sy] = tileOf(atlas, t);
        g.save(); g.setTransform(m[0], m[1], m[2], m[3], m[4] + g.getTransform().e, m[5] + g.getTransform().f);
        g.drawImage(a, sx, sy, 16, 16, 0, 0, 16, 16);
        if (dark) { g.fillStyle = `rgba(20,10,40,${dark})`; g.fillRect(0, 0, 16, 16); }
        g.restore();
    };
    face(b.tex[0], [0.9, 0.45, -0.9, 0.45, 16, 2], 0);
    face(b.tex[1], [0.9, 0.45, 0, 0.95, 1.6, 9.2], 0.28);
    face(b.tex[1], [0.9, -0.45, 0, 0.95, 16, 16.4], 0.12);
}

type P = (x: number, y: number, c: string) => void;
function drawItem(g: CanvasRenderingContext2D, id: number): void {
    const p: P = (x, y, c) => { g.fillStyle = c; g.fillRect(x * 2, y * 2, 2, 2); };
    const line = (x0: number, y0: number, x1: number, y1: number, c: string, w = 1) => {
        const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
        for (let s = 0; s <= n; s++) { const x = Math.round(x0 + (x1 - x0) * s / n), y = Math.round(y0 + (y1 - y0) * s / n); for (let a = 0; a < w; a++) p(x + a, y, c); }
    };
    const disc = (cx: number, cy: number, r: number, c: string, hi?: string) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + 0.5) p(cx + x, cy + y, hi && x < 0 && y < 0 && x * x + y * y < r * r * 0.4 ? hi : c); };
    const t = toolOf(id);
    if (t) {
        const col = TIER_COL[t.tier]!;
        const dark = shade(col, -50), light = shade(col, 60);
        if (t.kind === 'sword') {
            line(3, 12, 5, 10, '#6b4a30', 2); line(2, 9, 7, 14, '#3b3550'); line(5, 10, 13, 2, col, 2); line(6, 10, 13, 3, dark); p(13, 2, light); p(12, 3, light);
            return;
        }
        line(3, 13, 10, 6, '#8a5a34', 2); line(4, 13, 10, 7, '#6b4a30');
        if (t.kind === 'pick') { line(5, 4, 9, 3, col, 2); line(10, 4, 13, 7, col, 2); line(13, 8, 13, 10, dark); line(4, 5, 4, 7, dark); p(9, 4, light); p(10, 5, light); }
        else if (t.kind === 'axe') { for (let y = 2; y <= 8; y++) line(10, y, 13 - Math.abs(y - 5) / 2, y, col); line(13, 3, 13, 7, dark); p(11, 4, light); }
        else { for (let y = 1; y <= 6; y++) line(10 - (y < 3 ? 0 : 1), y, 14 - (y > 4 ? 1 : 0), y, col); line(10, 7, 12, 7, dark); p(11, 2, light); }
        return;
    }
    switch (id) {
        case I.STICK: line(4, 13, 12, 3, '#8a5a34', 2); line(5, 13, 12, 4, '#6b4a30'); break;
        case I.BERRIES: disc(6, 10, 2, '#3a64d8', '#8cb0ff'); disc(10, 10, 2, '#2a4aa8', '#6a90f0'); disc(8, 6, 2, '#3a64d8', '#8cb0ff'); line(8, 2, 10, 3, '#3caa4a'); break;
        case I.JAM: for (let y = 5; y < 15; y++) line(4, y, 11, y, y < 7 ? '#e6eef8' : '#a8388a'); line(4, 4, 11, 4, '#ffd23f'); line(3, 3, 12, 3, '#ffd23f'); p(5, 8, '#f08ad0'); p(5, 9, '#f08ad0'); break;
        case I.COAL: disc(8, 9, 4, '#2b2b36', '#55556a'); p(10, 7, '#6a6a80'); break;
        case I.COPPER: case I.GOLD: {
            const c = id === I.COPPER ? '#e8793a' : '#ffd23f';
            for (let y = 6; y < 12; y++) line(2 + (11 - y) / 2, y, 13 - (11 - y) / 2, y, c);
            line(5, 6, 10, 6, shade(c, 60)); line(2, 11, 13, 11, shade(c, -50)); break;
        }
        case I.GEM: for (let y = 3; y < 14; y++) { const w = y < 6 ? (y - 2) * 2 : (14 - y); line(8 - w / 2, y, 8 + w / 2, y, y < 6 ? '#e3b0ff' : '#c86bff'); } line(6, 4, 7, 4, '#ffffff'); break;
        case I.GOO: disc(8, 10, 4, '#3a1f5c'); disc(6, 7, 2, '#3a1f5c'); p(6, 9, '#5ef0ff'); p(10, 9, '#5ef0ff'); p(7, 11, '#7a4fb0'); break;
        case I.STEW: for (let y = 8; y < 13; y++) line(2 + (y - 8), y, 13 - (y - 8), y, '#a8754e'); line(2, 8, 13, 8, '#5ae6d2'); line(3, 7, 12, 7, '#7af0e0'); p(6, 6, '#f2e8d8'); p(10, 6, '#f2e8d8'); break;
        default: g.fillStyle = '#ff00ff'; g.fillRect(8, 8, 16, 16);
    }
}

function shade(hex: string, k: number): string {
    const n = parseInt(hex.slice(1), 16), c = (v: number) => Math.max(0, Math.min(255, v + k));
    return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}
