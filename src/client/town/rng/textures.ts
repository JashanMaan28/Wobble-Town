// The little pictures Wobble RNG's auras are drawn with: one soft white shape per kind of spark, a glow, a wing of
// light and a few emblems. All drawn once on canvases and shared; the shaders tint them.

import * as THREE from 'three';
import type { Spark } from '../../../shared/rng/auras';
import { makeCanvas } from '../../engine/textures';

const cache = new Map<string, THREE.Texture>();

function tex(key: string, size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, h = size): THREE.Texture {
    const have = cache.get(key);
    if (have) return have;
    const c = makeCanvas(size, h);
    const g = c.getContext('2d')!;
    draw(g, size);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    cache.set(key, t);
    return t;
}

/** a soft round glow behind a shape, so every spark has a halo of its own */
function haze(g: CanvasRenderingContext2D, s: number, k = 0.5): void {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, `rgba(255,255,255,${k})`); r.addColorStop(0.35, `rgba(255,255,255,${k * 0.35})`); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
}

function starPath(g: CanvasRenderingContext2D, cx: number, cy: number, n: number, r0: number, r1: number, rot = -Math.PI / 2): void {
    g.beginPath();
    for (let i = 0; i < n * 2; i++) { const r = i % 2 ? r1 : r0, a = rot + i * Math.PI / n; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    g.closePath();
}

// ---------------------------------------------------------------- the painted particles
// Hand-painted in PhotoCraft (art/photocraft/aura-particles.pcraft) with a different brush for each: airbrush
// glows, pressure-tapered ink flares, a watercolour bubble, oil-bristle and pencil-veined leaves, rake-and-dry-
// bristle flames, sponge-holed smoke, an ink lightning bolt, sparkle-brush glitter and spatter spray. White on
// clear, 4 x 4 cells of 256 px in public/rng/particles.png.
//
// Every texture starts as the canvas drawing below (so nothing waits on the network, and tests in Node still
// build); once the painting loads, each is redrawn from its cell, faded to clear at the cell's edge.

/** what's painted in each cell of the atlas, left to right, top to bottom */
export const PAINTED = ['dot', 'spark', 'star', 'square', 'heart', 'flake', 'bubble', 'petal', 'ring', 'flame', 'smoke', 'bolt', 'glitter', 'spray', 'blossom', 'streak'] as const;
export type Painted = typeof PAINTED[number];

const PAINT_PX = 128;
let atlasImg: HTMLImageElement | null = null;
let atlasAsked = false;
/** textures waiting for the painting, and how to redraw each from it */
const onPainted: (() => void)[] = [];

function askAtlas(): void {
    if (atlasAsked || typeof Image === 'undefined') return;
    atlasAsked = true;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { atlasImg = img; for (const f of onPainted.splice(0)) f(); };
    img.src = (import.meta.env?.BASE_URL ?? '/') + 'rng/particles.png';
}

/** draw cell `i` of the painting into g (s x s), faded out towards its edge so neighbours never bleed in */
function drawCell(g: CanvasRenderingContext2D, i: number, s: number): void {
    if (!atlasImg) return;
    g.clearRect(0, 0, s, s);
    g.drawImage(atlasImg, (i % 4) * 256, Math.floor(i / 4) * 256, 256, 256, 0, 0, s, s);
    g.globalCompositeOperation = 'destination-in';
    const r = g.createRadialGradient(s / 2, s / 2, s * 0.36, s / 2, s / 2, s * 0.5);
    r.addColorStop(0, 'rgba(0,0,0,1)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
    g.globalCompositeOperation = 'source-over';
}

/** a painted particle (falls back to `draw` until the painting has loaded) */
function painted(key: string, cell: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.Texture {
    const have = cache.get(key);
    if (have) return have;
    const c = makeCanvas(PAINT_PX, PAINT_PX);
    const g = c.getContext('2d')!;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    cache.set(key, t);
    const redraw = () => { drawCell(g, cell, PAINT_PX); t.needsUpdate = true; };
    if (atlasImg) redraw();
    else {
        g.save(); g.scale(PAINT_PX / 64, PAINT_PX / 64); draw(g, 64); g.restore();
        onPainted.push(redraw);
        askAtlas();
    }
    return t;
}

/** one of the painted particles (white on clear) */
export function paintTexture(kind: Painted): THREE.Texture {
    const i = PAINTED.indexOf(kind);
    if (i < 9) return sparkTexture(kind as Spark);
    return painted('paint:' + kind, i, (g, s) => {
        const c = s / 2;
        haze(g, s, kind === 'smoke' ? 0.35 : 0.5);
        g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineCap = 'round';
        if (kind === 'flame') { g.beginPath(); g.moveTo(c, 6); g.quadraticCurveTo(c + 22, c + 10, c, s - 8); g.quadraticCurveTo(c - 22, c + 10, c, 6); g.fill(); }
        else if (kind === 'bolt') { g.lineWidth = 3; g.beginPath(); g.moveTo(c - 4, 4); g.lineTo(c + 6, 22); g.lineTo(c - 6, 34); g.lineTo(c + 4, s - 4); g.stroke(); }
        else if (kind === 'streak') { g.lineWidth = 6; g.beginPath(); g.moveTo(c, 6); g.lineTo(c, s - 10); g.stroke(); }
        else if (kind === 'blossom') { for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; g.beginPath(); g.ellipse(c + Math.cos(a) * 12, c + Math.sin(a) * 12, 11, 8, a, 0, Math.PI * 2); g.fill(); } }
        else if (kind === 'glitter' || kind === 'spray') { for (let k = 0; k < 9; k++) { g.beginPath(); g.arc(c + Math.cos(k * 2.4) * k * 2.6, c + Math.sin(k * 2.4) * k * 2.6, 2.5, 0, Math.PI * 2); g.fill(); } }
    });
}

// ---------------------------------------------------------------- the flipbooks
// Particles that play an animation rather than sitting still, painted frame by frame in PhotoCraft
// (art/photocraft/aura-flipbooks.pcraft): a row of 8 frames, 128 px each, per kind in public/rng/flipbooks.png.
// Each is a strip of its 8 frames (1024 x 128) that the shaders step through: a 'loop' plays on and on (a flame
// licking, glitter twinkling, a blossom tumbling); a 'life' plays once over the particle's life (smoke billowing
// out, spray bursting, a bubble growing and popping).

/** the rows of the flipbook sheet, top to bottom */
export const FLIPS = ['flame', 'smoke', 'bolt', 'glitter', 'spray', 'bubble', 'blossom', 'star'] as const;
export type Flip = typeof FLIPS[number];
export const FLIP_FRAMES = 8;
/**
 * how each plays. fps: frames a second (a loop). life: once over the particle's life instead. blend: how far each
 * frame melts into the next (0 snaps, for the bolt's flicker). upright: never spun (a flame always burns up).
 */
export interface FlipInfo { fps: number; life: boolean; blend: number; upright: boolean }
export const FLIP_INFO: Record<Flip, FlipInfo> = {
    flame: { fps: 13, life: false, blend: 1, upright: true },
    smoke: { fps: 6, life: true, blend: 1, upright: false },
    bolt: { fps: 15, life: false, blend: 0, upright: false },
    glitter: { fps: 9, life: false, blend: 1, upright: false },
    spray: { fps: 10, life: true, blend: 1, upright: false },
    bubble: { fps: 8, life: true, blend: 0.5, upright: false },
    blossom: { fps: 7, life: false, blend: 0.7, upright: false },
    star: { fps: 10, life: false, blend: 1, upright: false },
};
export const isFlip = (k: string): k is Flip => (FLIPS as readonly string[]).includes(k);

let flipImg: HTMLImageElement | null = null;
let flipAsked = false;
const onFlips: (() => void)[] = [];
function askFlips(): void {
    if (flipAsked || typeof Image === 'undefined') return;
    flipAsked = true;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { flipImg = img; for (const f of onFlips.splice(0)) f(); };
    img.src = (import.meta.env?.BASE_URL ?? '/') + 'rng/flipbooks.png';
}

/** draw row `row` of the flipbook sheet into g as 8 frames of s, each faded out to its edge like the painted cells */
function drawStrip(g: CanvasRenderingContext2D, row: number, s: number): void {
    if (!flipImg) return;
    const w = s * FLIP_FRAMES;
    g.clearRect(0, 0, w, s);
    g.drawImage(flipImg, 0, row * 128, 128 * FLIP_FRAMES, 128, 0, 0, w, s);
    // all the frames' fades at once ('destination-in' clears whatever its one draw doesn't cover, so a fade a
    // frame would wipe the frames before it)
    const m = makeCanvas(w, s), mg = m.getContext('2d')!;
    for (let f = 0; f < FLIP_FRAMES; f++) {
        const cx = f * s + s / 2, r = mg.createRadialGradient(cx, s / 2, s * 0.38, cx, s / 2, s * 0.5);
        r.addColorStop(0, 'rgba(0,0,0,1)'); r.addColorStop(1, 'rgba(0,0,0,0)');
        mg.fillStyle = r; mg.fillRect(f * s, 0, s, s);
    }
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(m, 0, 0);
    g.globalCompositeOperation = 'source-over';
}

/** sprite copies of a flipbook, each showing its own frame; told when the sheet arrives (a copy's version is its own) */
const flipCopies = new Map<Flip, THREE.Texture[]>();

/** a flipbook: a strip of 8 frames (white on clear), with how it plays in userData.flip. Shows the still painting until the sheet loads. */
export function flipTexture(kind: Flip): THREE.Texture {
    const key = 'flip:' + kind, have = cache.get(key);
    if (have) return have;
    const s = 128, c = makeCanvas(s * FLIP_FRAMES, s), g = c.getContext('2d')!;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    // (the strip's frames sit side by side: mipmaps would smear each into its neighbours once it's small)
    t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
    t.userData.flip = FLIP_INFO[kind];
    cache.set(key, t);
    const redraw = () => {
        drawStrip(g, FLIPS.indexOf(kind), s);
        t.needsUpdate = true;
        for (const k of flipCopies.get(kind) ?? []) k.needsUpdate = true;
    };
    if (flipImg) redraw();
    else {
        // meanwhile, the still painting in every frame (itself a drawing until its own atlas arrives)
        const still = kind === 'star' ? sparkTexture('spark') : kind === 'bubble' ? sparkTexture('bubble') : paintTexture(kind);
        const fill = () => { g.clearRect(0, 0, s * FLIP_FRAMES, s); for (let f = 0; f < FLIP_FRAMES; f++) g.drawImage(still.image as CanvasImageSource, f * s, 0, s, s); t.needsUpdate = true; };
        fill();
        if (!atlasImg) onPainted.push(() => { if (!flipImg) fill(); });
        onFlips.push(redraw);
        askFlips();
    }
    return t;
}

/** a copy of a flipbook for one sprite, showing one frame at a time: step it with setFlipFrame */
export function flipSprite(kind: Flip): THREE.Texture {
    const t = flipTexture(kind).clone();
    t.repeat.set(1 / FLIP_FRAMES, 1);
    const list = flipCopies.get(kind) ?? [];
    list.push(t); flipCopies.set(kind, list);
    return t;
}
/** show frame `f` (wrapped) of a sprite's flipbook copy */
export function setFlipFrame(t: THREE.Texture, f: number): void {
    const n = FLIP_FRAMES, i = ((Math.floor(f) % n) + n) % n;
    t.offset.x = i / n;
}
/** let go of a sprite's flipbook copy */
export function dropFlipSprite(t: THREE.Texture): void {
    for (const list of flipCopies.values()) { const i = list.indexOf(t); if (i >= 0) list.splice(i, 1); }
    t.dispose();
}

/** the picture for one kind of spark (white on clear; painted, 128 x 128) */
export function sparkTexture(kind: Spark): THREE.Texture {
    return painted('spark:' + kind, PAINTED.indexOf(kind), (g, s) => {
        const c = s / 2;
        g.fillStyle = '#fff'; g.strokeStyle = '#fff';
        switch (kind) {
            case 'dot': haze(g, s, 1); break;
            case 'spark': {
                haze(g, s, 0.55);
                // a four-pointed flare, long and thin
                starPath(g, c, c, 4, c * 0.95, c * 0.12, 0); g.fill();
                break;
            }
            case 'star': haze(g, s, 0.45); starPath(g, c, c, 5, c * 0.8, c * 0.36); g.fill(); break;
            case 'square': {
                haze(g, s, 0.4);
                g.beginPath(); if (g.roundRect) g.roundRect(c - 15, c - 15, 30, 30, 6); else g.rect(c - 15, c - 15, 30, 30); g.fill();
                break;
            }
            case 'heart': {
                haze(g, s, 0.4);
                g.beginPath(); g.moveTo(c, c + 18);
                g.bezierCurveTo(c - 30, c - 2, c - 14, c - 26, c, c - 10);
                g.bezierCurveTo(c + 14, c - 26, c + 30, c - 2, c, c + 18); g.fill();
                break;
            }
            case 'flake': {
                haze(g, s, 0.4);
                g.lineWidth = 4; g.lineCap = 'round';
                for (let i = 0; i < 6; i++) {
                    const a = i * Math.PI / 3, x = Math.cos(a), y = Math.sin(a);
                    g.beginPath(); g.moveTo(c, c); g.lineTo(c + x * 26, c + y * 26); g.stroke();
                    for (const k of [12, 19]) {
                        const bx = c + x * k, by = c + y * k;
                        for (const d of [-0.7, 0.7]) { g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + Math.cos(a + d) * 7, by + Math.sin(a + d) * 7); g.stroke(); }
                    }
                }
                break;
            }
            case 'bubble': {
                haze(g, s, 0.25);
                g.lineWidth = 4; g.beginPath(); g.arc(c, c, 22, 0, Math.PI * 2); g.stroke();
                g.beginPath(); g.arc(c - 8, c - 8, 5, 0, Math.PI * 2); g.fill();
                break;
            }
            case 'petal': {
                haze(g, s, 0.35);
                g.beginPath(); g.ellipse(c, c, 10, 24, 0.6, 0, Math.PI * 2); g.fill();
                break;
            }
            case 'ring': haze(g, s, 0.3); g.lineWidth = 5; g.beginPath(); g.arc(c, c, 21, 0, Math.PI * 2); g.stroke(); break;
        }
    });
}

/** a big soft glow (white in the middle, clear at the edge) */
export const glowTexture = (): THREE.Texture => tex('glow', 128, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.2, 'rgba(255,255,255,0.55)'); r.addColorStop(0.5, 'rgba(255,255,255,0.15)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
});

/**
 * one wing of light (512 x 256, laid out on a 256 x 128 grid): a bright leading edge rising from the root (low on the
 * left) to the tip (top right), long feathers hanging from it, longest towards the tip, and a row of short ones over
 * them. The root itself is clear and the light grows along the wing, so it never paints over the shoulders it grows
 * from. Painted feather by feather in PhotoCraft (art/photocraft/aura-wing.pcraft, public/rng/wing.png); the drawing
 * below stands in until that loads.
 */
const drawWing = (g: CanvasRenderingContext2D) => {
    const edge = (u: number): [number, number] => {
        const v = 1 - u;
        return [v * v * 4 + 2 * v * u * 90 + u * u * 180, v * v * 82 + 2 * v * u * 4 + u * u * 14];
    };
    const feather = (u: number, len: number, w: number, k: number) => {
        const [x, y] = edge(u), th = (100 - 45 * u) * Math.PI / 180, dx = Math.cos(th), dy = Math.sin(th);
        const gr = g.createLinearGradient(x, y, x + dx * len, y + dy * len);
        gr.addColorStop(0, `rgba(255,255,255,${0.9 * k})`); gr.addColorStop(0.65, `rgba(255,255,255,${0.5 * k})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.save(); g.translate(x + dx * len / 2, y + dy * len / 2); g.rotate(th);
        g.globalAlpha = Math.min(1, u * 4);
        g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, len / 2, w / 2, 0, 0, Math.PI * 2); g.fill();
        // a soft line round each feather, so they read apart
        g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 0.3; g.lineWidth = 1.2; g.stroke();
        g.restore();
    };
    // the long feathers, then the short ones over their roots
    for (let u = 0.04; u <= 1.001; u += 0.065) feather(u, 28 + 70 * Math.pow(u, 0.8), 10 + 4 * u, 1);
    for (let u = 0.06; u <= 0.97; u += 0.05) feather(u, (28 + 70 * Math.pow(u, 0.8)) * 0.42, 9 + 3 * u, 0.8);
    // the bright leading edge
    const lg = g.createLinearGradient(0, 0, 256, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.25, 'rgba(255,255,255,0.95)'); lg.addColorStop(0.75, 'rgba(255,255,255,0.2)'); lg.addColorStop(0.8, 'rgba(255,255,255,0)');
    g.strokeStyle = lg; g.lineWidth = 3.5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(4, 82); g.quadraticCurveTo(90, 4, 180, 14); g.stroke();
};

/** fade the wing out at its root and at the picture's edges (a plane shows a hard edge there) */
const trimWing = (g: CanvasRenderingContext2D, root: boolean) => {
    g.globalCompositeOperation = 'destination-out';
    const fades: (readonly number[])[] = [[256, 0, 240, 0, 240, 0, 16, 128], [0, 128, 0, 116, 0, 116, 256, 12], [0, 0, 0, 6, 0, 0, 256, 6]];
    if (root) fades.push([0, 0, 22, 0, 0, 0, 22, 128]);
    for (const [x0, y0, x1, y1, x, y, w, h] of fades) {
        const e = g.createLinearGradient(x0, y0, x1, y1); e.addColorStop(0, 'rgba(0,0,0,1)'); e.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = e; g.fillRect(x, y, w, h);
    }
    g.globalCompositeOperation = 'source-over';
};

export const wingTexture = (): THREE.Texture => {
    const had = cache.has('wing4');
    const t = tex('wing4', 512, (g) => { g.save(); g.scale(2, 2); drawWing(g); trimWing(g, false); g.restore(); }, 256);
    if (!had && typeof Image !== 'undefined') {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
            const g = (t.image as HTMLCanvasElement).getContext('2d')!;
            g.clearRect(0, 0, 512, 256);
            g.drawImage(img, 0, 0, 512, 256);
            g.save(); g.scale(2, 2); trimWing(g, true); g.restore();
            t.needsUpdate = true;
        };
        img.src = (import.meta.env?.BASE_URL ?? '/') + 'rng/wing.png';
    }
    return t;
};

/** every kind of spark on one picture, 3 x 3 in the order of SPARK_CELLS (for the aura that is all of them at once) */
export const SPARK_CELLS: readonly Spark[] = ['dot', 'spark', 'star', 'square', 'heart', 'flake', 'bubble', 'petal', 'ring'];
export const sparkAtlas = (): THREE.Texture => {
    const draw = (g: CanvasRenderingContext2D) => {
        g.clearRect(0, 0, 192, 192);
        SPARK_CELLS.forEach((k, i) => g.drawImage(sparkTexture(k).image as CanvasImageSource, (i % 3) * 64, Math.floor(i / 3) * 64, 64, 64));
    };
    const had = cache.has('spark:atlas');
    const t = tex('spark:atlas', 192, draw);
    // (redrawn once the painted sparks it's made of arrive: they're redrawn first, being asked for first)
    if (!had && !atlasImg) onPainted.push(() => { draw((t.image as HTMLCanvasElement).getContext('2d')!); t.needsUpdate = true; });
    return t;
};

export type Emblem = 'moon' | 'eye' | 'flake' | 'rays' | 'burst' | 'nebula' | 'gear' | 'heart';

/** emblems drawn flat for some centrepieces: a crescent moon, an eye, a snowflake, a sun's rays, a cloud, a gear, a heart */
export const emblemTexture = (kind: Emblem): THREE.Texture => tex('emblem:' + kind, 256, (g, s) => {
    const c = s / 2;
    g.fillStyle = '#fff'; g.strokeStyle = '#fff';
    if (kind === 'moon') {
        haze(g, s, 0.35);
        g.beginPath(); g.arc(c, c, 80, 0, Math.PI * 2); g.fill();
        g.globalCompositeOperation = 'destination-out';
        g.beginPath(); g.arc(c + 38, c - 24, 74, 0, Math.PI * 2); g.fill();
        g.globalCompositeOperation = 'source-over';
    } else if (kind === 'eye') {
        haze(g, s, 0.3);
        g.lineWidth = 10;
        g.beginPath(); g.moveTo(c - 110, c); g.quadraticCurveTo(c, c - 95, c + 110, c); g.quadraticCurveTo(c, c + 95, c - 110, c); g.stroke();
        g.beginPath(); g.arc(c, c, 36, 0, Math.PI * 2); g.fill();
        g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(c, c, 14, 0, Math.PI * 2); g.fill(); g.globalCompositeOperation = 'source-over';
        for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.lineWidth = 4; g.beginPath(); g.moveTo(c + Math.cos(a) * 54, c + Math.sin(a) * 54); g.lineTo(c + Math.cos(a) * 66, c + Math.sin(a) * 66); g.stroke(); }
    } else if (kind === 'flake') {
        haze(g, s, 0.3);
        g.lineWidth = 9; g.lineCap = 'round';
        for (let i = 0; i < 6; i++) {
            const a = i * Math.PI / 3, x = Math.cos(a), y = Math.sin(a);
            g.beginPath(); g.moveTo(c, c); g.lineTo(c + x * 110, c + y * 110); g.stroke();
            for (const k of [45, 80]) for (const d of [-0.6, 0.6]) {
                const bx = c + x * k, by = c + y * k;
                g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + Math.cos(a + d) * 28, by + Math.sin(a + d) * 28); g.stroke();
            }
        }
    } else if (kind === 'rays') {
        for (let i = 0; i < 16; i++) {
            const a = i / 16 * Math.PI * 2, gr = g.createLinearGradient(c, c, c + Math.cos(a) * c, c + Math.sin(a) * c);
            gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr;
            g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a - 0.07) * c, c + Math.sin(a - 0.07) * c); g.lineTo(c + Math.cos(a + 0.07) * c, c + Math.sin(a + 0.07) * c); g.fill();
        }
    } else if (kind === 'burst') {
        // rays that start well out from the middle, long and short by turns: a sunburst to stand in front of
        for (let i = 0; i < 24; i++) {
            const a = i / 24 * Math.PI * 2, r0 = c * 0.3, r1 = c * (i % 2 ? 0.72 : 0.98), w = i % 2 ? 0.05 : 0.075;
            const gr = g.createLinearGradient(c + Math.cos(a) * r0, c + Math.sin(a) * r0, c + Math.cos(a) * r1, c + Math.sin(a) * r1);
            gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr;
            for (const [ww, al] of [[1.6, 0.25], [1, 0.45], [0.4, 1]] as const) {
                const v = w * ww;
                g.globalAlpha = al;
                g.beginPath(); g.moveTo(c + Math.cos(a - v * 0.2) * r0, c + Math.sin(a - v * 0.2) * r0); g.lineTo(c + Math.cos(a - v) * r1, c + Math.sin(a - v) * r1);
                g.lineTo(c + Math.cos(a + v) * r1, c + Math.sin(a + v) * r1); g.lineTo(c + Math.cos(a + v * 0.2) * r0, c + Math.sin(a + v * 0.2) * r0); g.fill();
            }
            g.globalAlpha = 1;
        }
        g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 3; g.beginPath(); g.arc(c, c, c * 0.3, 0, Math.PI * 2); g.stroke();
    } else if (kind === 'gear') {
        haze(g, s, 0.3);
        g.beginPath();
        for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2, r = i % 4 < 2 ? 100 : 80; g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); }
        g.closePath(); g.fill();
        g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(c, c, 38, 0, Math.PI * 2); g.fill(); g.globalCompositeOperation = 'source-over';
    } else if (kind === 'heart') {
        haze(g, s, 0.3);
        g.beginPath(); g.moveTo(c, c + 82);
        g.bezierCurveTo(c - 130, c - 4, c - 62, c - 112, c, c - 42);
        g.bezierCurveTo(c + 62, c - 112, c + 130, c - 4, c, c + 82); g.fill();
    } else {
        // a cloud of glowing puffs
        let seed = 7;
        const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        for (let i = 0; i < 40; i++) {
            const x = c + (rnd() - 0.5) * 170, y = c + (rnd() - 0.5) * 120, r = 20 + rnd() * 40;
            const gr = g.createRadialGradient(x, y, 0, x, y, r);
            gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        }
    }
});

/**
 * a title over a player's head: the aura's name in its colour, and under it a little pill with its tier and its
 * odds ("RARE · 1 in 2,048") in the tier's colour, so anyone can see how lucky the wearer got
 */
export function titleCanvas(name: string, col: string, odds: string, rainbow: boolean, tier = '', tierCol = '#ffffff'): HTMLCanvasElement {
    const c = makeCanvas(512, 128);
    const g = c.getContext('2d')!;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.font = '400 46px "Lilita One", "Fredoka Variable", "Trebuchet MS", Arial, sans-serif';
    g.shadowColor = col; g.shadowBlur = 18;
    g.lineWidth = 10; g.strokeStyle = '#1d2350'; g.strokeText(name, 256, 38);
    if (rainbow) {
        const gr = g.createLinearGradient(80, 0, 432, 0);
        ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#b197fc', '#ff8cc6'].forEach((k, i, a) => gr.addColorStop(i / (a.length - 1), k));
        g.fillStyle = gr;
    } else g.fillStyle = col;
    g.fillText(name, 256, 38);
    g.shadowBlur = 0;
    if (odds) {
        const text = tier ? `${tier.toUpperCase()}  ·  ${odds}` : odds;
        g.font = '700 25px "Fredoka Variable", "Fredoka", "Trebuchet MS", Arial, sans-serif';
        const w = Math.min(500, (g.measureText?.(text)?.width ?? text.length * 13) + 34);
        // the pill: dark, edged in the tier's colour
        g.fillStyle = 'rgba(20,24,58,0.82)'; g.strokeStyle = tierCol; g.lineWidth = 3;
        g.beginPath();
        if (g.roundRect) g.roundRect(256 - w / 2, 74, w, 40, 20); else g.rect(256 - w / 2, 74, w, 40);
        g.fill(); g.stroke();
        g.fillStyle = tierCol; g.fillText(text, 256, 95);
    }
    return c;
}
