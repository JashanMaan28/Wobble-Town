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

/** the picture for one kind of spark (white on clear, 64 x 64) */
export function sparkTexture(kind: Spark): THREE.Texture {
    return tex('spark:' + kind, 64, (g, s) => {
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
 * one wing of light (256 x 128): a bright leading edge rising from the root (low on the left) to the tip (top right),
 * long feathers hanging from it, longest towards the tip, and a row of short ones over them. The root itself is
 * clear and the light grows along the wing, so it never paints over the shoulders it grows from.
 */
export const wingTexture = (): THREE.Texture => tex('wing3', 256, (g) => {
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
    // nothing may touch the picture's edges (a plane shows a hard edge there)
    g.globalCompositeOperation = 'destination-out';
    for (const [x0, y0, x1, y1, x, y, w, h] of [[256, 0, 240, 0, 240, 0, 16, 128], [0, 128, 0, 116, 0, 116, 256, 12], [0, 0, 0, 6, 0, 0, 256, 6]] as const) {
        const e = g.createLinearGradient(x0, y0, x1, y1); e.addColorStop(0, 'rgba(0,0,0,1)'); e.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = e; g.fillRect(x, y, w, h);
    }
    g.globalCompositeOperation = 'source-over';
}, 128);

/** every kind of spark on one picture, 3 x 3 in the order of SPARK_CELLS (for the aura that is all of them at once) */
export const SPARK_CELLS: readonly Spark[] = ['dot', 'spark', 'star', 'square', 'heart', 'flake', 'bubble', 'petal', 'ring'];
export const sparkAtlas = (): THREE.Texture => tex('spark:atlas', 192, (g) => {
    SPARK_CELLS.forEach((k, i) => g.drawImage(sparkTexture(k).image as CanvasImageSource, (i % 3) * 64, Math.floor(i / 3) * 64, 64, 64));
});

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

/** a title over a player's head: the aura's name in its colour, and (for the rarest) its odds under it */
export function titleCanvas(name: string, col: string, odds: string, rainbow: boolean): HTMLCanvasElement {
    const c = makeCanvas(512, 112);
    const g = c.getContext('2d')!;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.font = '400 46px "Lilita One", "Fredoka Variable", "Trebuchet MS", Arial, sans-serif';
    g.shadowColor = col; g.shadowBlur = 18;
    g.lineWidth = 10; g.strokeStyle = '#1d2350'; g.strokeText(name, 256, 40);
    if (rainbow) {
        const gr = g.createLinearGradient(80, 0, 432, 0);
        ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#b197fc', '#ff8cc6'].forEach((k, i, a) => gr.addColorStop(i / (a.length - 1), k));
        g.fillStyle = gr;
    } else g.fillStyle = col;
    g.fillText(name, 256, 40);
    g.shadowBlur = 0;
    if (odds) {
        g.font = '600 26px "Fredoka Variable", "Fredoka", "Trebuchet MS", Arial, sans-serif';
        g.lineWidth = 7; g.strokeStyle = '#1d2350'; g.strokeText(odds, 256, 88);
        g.fillStyle = '#ffffff'; g.fillText(odds, 256, 88);
    }
    return c;
}
