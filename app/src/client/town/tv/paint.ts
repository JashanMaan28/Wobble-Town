// Drawing the TV's broadcast graphics in the kit's glossy cartoon look (app/art/refs/ui-hud.png): pills and panels
// with a thick navy edge, a lighter top, a darker bottom, a little white glint and a lip under them; heavy rounded
// lettering ("Lilita One", the kit's --wk-font-d) with a dark edge; sticker icons; spark marks beside big words.
// The colours are the --wk-* variables of styles/kit.css, read once (a canvas can't use CSS variables); the fallbacks
// mirror kit.css for when it isn't loaded yet.

import type { Kit } from './channel';
import { iconInner } from '../../icons/svg';

const FALLBACK: Kit = {
    ink: '#1d2350', ink2: '#4a5488', white: '#ffffff', plate: 'rgba(24, 28, 70, 0.84)', plate2: 'rgba(24, 28, 70, 0.6)', onPlate2: '#c9d0f2',
    sun: '#ffc928', sky: '#35b4ff', leaf: '#58d93f', berry: '#ff4f8b', grape: '#a45cff', tang: '#ff8a2b', blue: '#2f9bff', red: '#ff4848',
    paper: '#fff7e3',
    font: "'Fredoka Variable', 'Fredoka', 'Nunito', 'Trebuchet MS', system-ui, sans-serif",
    fontD: "'Lilita One', 'Fredoka Variable', 'Fredoka', 'Trebuchet MS', system-ui, sans-serif",
};
const VARS: Record<keyof Kit, string> = {
    ink: '--wk-ink', ink2: '--wk-ink-2', white: '--wk-white', plate: '--wk-plate', plate2: '--wk-plate-2', onPlate2: '--wk-on-plate-2',
    sun: '--wk-sun', sky: '--wk-sky', leaf: '--wk-leaf', berry: '--wk-berry', grape: '--wk-grape', tang: '--wk-tang', blue: '--wk-blue', red: '--wk-red',
    paper: '--wk-paper', font: '--wk-font', fontD: '--wk-font-d',
};

export function readKit(): Kit {
    const k = { ...FALLBACK };
    try {
        const cs = getComputedStyle(document.documentElement);
        for (const key of Object.keys(VARS) as (keyof Kit)[]) { const v = cs.getPropertyValue(VARS[key]).trim(); if (v) k[key] = v; }
    } catch { /* no styles yet */ }
    return k;
}

/** the heavy typeface is ready (the graphics redraw several times a second, so they pick it up as soon as it is) */
export function loadDisplayFont(): Promise<unknown> {
    try { return document.fonts?.load('32px "Lilita One"') ?? Promise.resolve(); } catch { return Promise.resolve(); }
}

/** a CSS variable's colour by name ('--wk-sun'), from the kit */
export function kitColor(k: Kit, v: string): string {
    const e = (Object.keys(VARS) as (keyof Kit)[]).find((key) => VARS[key] === v);
    return e ? k[e] : k.white;
}

const fonts = new Map<string, string>();
/** the kit's lettering at a size (cached: the same string every time). 700 and up is the heavy display face; lighter weights are the sentence face. */
export function font(k: Kit, px: number, weight = 700): string {
    const key = weight + '|' + px;
    let f = fonts.get(key);
    if (!f) { f = weight >= 700 ? `400 ${px}px ${k.fontD}` : `${weight} ${px}px ${k.font}`; fonts.set(key, f); }
    return f;
}

function round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    g.beginPath();
    g.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2));
}

/** the shine on a glossy shape: a light band along the top and a dark one along the bottom (cached per height) */
const shines = new Map<string, CanvasGradient>();
function shine(g: CanvasRenderingContext2D, y: number, h: number): CanvasGradient {
    const key = y + '|' + h;
    let s = shines.get(key);
    if (!s) {
        s = g.createLinearGradient(0, y, 0, y + h);
        s.addColorStop(0, 'rgba(255, 255, 255, 0.5)'); s.addColorStop(0.4, 'rgba(255, 255, 255, 0.08)'); s.addColorStop(0.62, 'rgba(255, 255, 255, 0)');
        s.addColorStop(0.8, 'rgba(0, 0, 40, 0.06)'); s.addColorStop(1, 'rgba(0, 0, 40, 0.3)');
        if (shines.size > 200) shines.clear();
        shines.set(key, s);
    }
    return s;
}

/** a glossy panel or pill: a lip under it, the fill, the shine, a glint at the top left, a thick dark edge */
export function panel(g: CanvasRenderingContext2D, k: Kit, x: number, y: number, w: number, h: number, fill: string, r = h / 2, line = 4, gloss = true): void {
    const rr = Math.min(r, h / 2, w / 2);
    g.fillStyle = k.ink; round(g, x, y + line + 2, w, h, rr); g.fill();
    round(g, x, y, w, h, rr);
    g.fillStyle = fill; g.fill();
    if (gloss) {
        g.fillStyle = shine(g, y, h); g.fill();
        g.fillStyle = 'rgba(255, 255, 255, 0.85)';
        g.beginPath(); g.ellipse(x + Math.max(rr * 0.75, 14), y + Math.max(5, h * 0.17), Math.min(14, w * 0.08), Math.max(2.5, h * 0.06), 0, 0, Math.PI * 2); g.fill();
        round(g, x, y, w, h, rr);
    }
    g.lineWidth = line; g.strokeStyle = k.ink; g.stroke();
}

/** text with a dark edge and a drop under it (readable over anything); returns its width */
export function text(g: CanvasRenderingContext2D, k: Kit, s: string, x: number, y: number, px: number, color: string, align: CanvasTextAlign = 'left', weight = 700, edge = true): number {
    g.font = font(k, px, weight);
    g.textAlign = align; g.textBaseline = 'middle';
    if (edge) {
        g.lineJoin = 'round'; g.lineWidth = Math.max(4, px * (weight >= 700 ? 0.26 : 0.2)); g.strokeStyle = k.ink;
        if (px >= 20) { const d = Math.max(2, px * 0.07); g.fillStyle = k.ink; g.strokeText(s, x, y + d); g.fillText(s, x, y + d); }
        g.strokeText(s, x, y);
    }
    g.fillStyle = color; g.fillText(s, x, y);
    return g.measureText(s).width;
}

export function measure(g: CanvasRenderingContext2D, k: Kit, s: string, px: number, weight = 700): number {
    g.font = font(k, px, weight);
    return g.measureText(s).width;
}

/** the little burst marks beside a big word: three rays fanning out to the left (or the right, flipped) */
export function spark(g: CanvasRenderingContext2D, k: Kit, x: number, y: number, size: number, flip = false): void {
    const s = size / 52, f = flip ? -1 : 1;
    g.lineCap = 'round';
    for (const [w, col] of [[12, k.ink], [5.5, k.sun]] as const) {
        g.lineWidth = w * s; g.strokeStyle = col; g.beginPath();
        for (const [ax, ay, bx, by] of [[28, 18, 15, 7], [30, 26, 11, 26], [28, 34, 15, 45]] as const) {
            g.moveTo(x + f * (ax - 40) * s, y + (ay - 26) * s); g.lineTo(x + f * (bx - 40) * s, y + (by - 26) * s);
        }
        g.stroke();
    }
}

/** a big word with spark marks either side */
export function shout(g: CanvasRenderingContext2D, k: Kit, s: string, x: number, y: number, px: number, color: string): void {
    const w = text(g, k, s, x, y, px, color, 'center');
    spark(g, k, x - w / 2 - px * 0.12, y, px * 0.75);
    spark(g, k, x + w / 2 + px * 0.12, y, px * 0.75, true);
}

/** a five-pointed star with a dark edge (KOs on the brawl channel) */
export function star(g: CanvasRenderingContext2D, k: Kit, x: number, y: number, r: number, fill: string): void {
    g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    g.closePath(); g.lineJoin = 'round'; g.lineWidth = Math.max(2, r * 0.35); g.strokeStyle = k.ink; g.stroke(); g.fillStyle = fill; g.fill();
}

/** icons from the icon set as pictures a canvas can draw: a solid shape with a dark edge, like the HUD's stickers */
const pics = new Map<string, HTMLImageElement>();
function pic(raw: string, fill: string, ink: string): HTMLImageElement {
    const key = fill + '|' + raw;
    let im = pics.get(key);
    if (!im) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -20 296 296"><g fill="${fill}" stroke="${ink}" stroke-width="26" stroke-linejoin="round" paint-order="stroke fill">${iconInner(raw)}</g></svg>`;
        im = new Image();
        im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        pics.set(key, im);
    }
    return im;
}

/** draw an icon (raw SVG from the icon set) centred on x, y; nothing until its picture has loaded (the next redraw has it) */
export function icon(g: CanvasRenderingContext2D, k: Kit, raw: string, x: number, y: number, size: number, fill = k.white): void {
    const a = pic(raw, k.ink, k.ink), b = pic(raw, fill, k.ink);
    if (!a.complete || !b.complete || !b.naturalWidth) return;
    const d = Math.max(2, size * 0.06);
    g.drawImage(a, x - size / 2, y - size / 2 + d, size, size);
    g.drawImage(b, x - size / 2, y - size / 2, size, size);
}
