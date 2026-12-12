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

/** one wing of light: a fan of long feathers, brightest at the root (the root is at the left edge, halfway down) */
export const wingTexture = (): THREE.Texture => tex('wing', 256, (g, s) => {
    const h = s / 2;
    for (let i = 0; i < 9; i++) {
        const a = -0.95 + i * 0.2, len = s * (0.95 - Math.abs(i - 3) * 0.06);
        const gr = g.createLinearGradient(0, h, Math.cos(a) * len, h + Math.sin(a) * len);
        gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.save(); g.translate(4, h); g.rotate(a);
        g.beginPath(); g.ellipse(len / 2, 0, len / 2, 9 + i * 0.6, 0, 0, Math.PI * 2); g.fill();
        g.restore();
    }
}, 128);

/** emblems drawn flat for some centrepieces: a crescent moon, an eye, a snowflake, a sun's rays */
export const emblemTexture = (kind: 'moon' | 'eye' | 'flake' | 'rays' | 'nebula'): THREE.Texture => tex('emblem:' + kind, 256, (g, s) => {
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
