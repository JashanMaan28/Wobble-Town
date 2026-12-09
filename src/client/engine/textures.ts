// Every texture is drawn on a canvas: no image files to download.

import * as THREE from 'three';
import { pick, type Rng } from './math';

export type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    return c;
}

export function canvasTex(w: number, h: number, draw: Draw, repeat = true): THREE.CanvasTexture {
    const c = makeCanvas(w, h);
    draw(c.getContext('2d')!, w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
    t.anisotropy = 4;
    return t;
}

export function speckle(g: CanvasRenderingContext2D, w: number, h: number, n: number, cols: readonly string[], size = 2, rng: Rng = Math.random): void {
    for (let i = 0; i < n; i++) { g.fillStyle = pick(cols, rng); g.fillRect(rng() * w, rng() * h, size, size); }
}

/** the town's surface textures */
export function makeTownTextures(rng: Rng) {
    return {
        asphalt: canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#4a4c52'; g.fillRect(0, 0, w, h); speckle(g, w, h, 2600, ['#55575d', '#404248', '#5d5f66', '#3b3d42'], 2, rng); }),
        sidewalk: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#cfd2d6'; g.fillRect(0, 0, w, h); speckle(g, w, h, 500, ['#c4c7cb', '#d8dbdf'], 2, rng); g.strokeStyle = '#a9adb2'; g.lineWidth = 3; g.strokeRect(0, 0, w, h); }),
        // grass: soft patches of lighter and darker green under fine speckle, so a big lawn doesn't read as one flat colour
        grass: canvasTex(512, 512, (g, w, h) => {
            g.fillStyle = '#5c9e44'; g.fillRect(0, 0, w, h);
            for (let i = 0; i < 70; i++) {
                const x = rng() * w, y = rng() * h, r = 30 + rng() * 90, col = pick(['rgba(122,186,82,', 'rgba(74,138,56,', 'rgba(140,190,90,', 'rgba(88,150,60,'], rng);
                for (const [dx, dy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]] as const) {
                    const grd = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
                    grd.addColorStop(0, col + '0.45)'); grd.addColorStop(1, col + '0)');
                    g.fillStyle = grd; g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
                }
            }
            speckle(g, w, h, 9000, ['#6cb553', '#4f9440', '#7cc25e', '#568f3f', '#88c867'], 2, rng);
        }),
        // plaza paving: running-bond stone setts in warm creams, each a slightly different shade
        paving: canvasTex(256, 256, (g, w, h) => {
            g.fillStyle = '#b9a996'; g.fillRect(0, 0, w, h);
            const bw = 32, bh = 16;
            for (let y = 0; y < h / bh; y++) for (let x = -1; x < w / bw; x++) {
                g.fillStyle = pick(['#efe2d1', '#e8d9c5', '#f3e8da', '#e2d2bd', '#eadcca'], rng);
                g.fillRect(x * bw + (y % 2) * bw / 2 + 1, y * bh + 1, bw - 2, bh - 2);
            }
            speckle(g, w, h, 1400, ['rgba(120,100,80,0.18)', 'rgba(255,255,255,0.25)'], 2, rng);
        }),
        // a mown lawn: broad stripes of two greens
        lawn: canvasTex(256, 256, (g, w, h) => {
            for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#5fa847' : '#6cb752'; g.fillRect(0, i * h / 8, w, h / 8); }
            speckle(g, w, h, 4000, ['#64ad4b', '#57a043', '#73bd58', '#5aa346'], 2, rng);
        }),
        brick: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#c9c4bd'; g.fillRect(0, 0, w, h); for (let y = 0; y < 8; y++) for (let x = -1; x < 4; x++) { g.fillStyle = ['#b5523b', '#a84a35', '#bd5a42'][(x + y * 3 + 9) % 3]!; g.fillRect(x * 32 + (y % 2) * 16 + 2, y * 16 + 2, 28, 12); } }),
        plaster: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); speckle(g, w, h, 600, ['#f0f0f0', '#f7f7f7', '#e9e9e9'], 2, rng); }),
        wood: canvasTex(128, 128, (g, w) => { for (let i = 0; i < 8; i++) { g.fillStyle = ['#b07a4a', '#a56f41', '#ba8655'][i % 3]!; g.fillRect(0, i * 16, w, 15); } g.fillStyle = 'rgba(0,0,0,0.25)'; for (let i = 0; i < 8; i++) g.fillRect(((i * 53) % 128), i * 16, 2, 15); }),
        tile: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#eef0f2'; g.fillRect(0, 0, w, h); g.strokeStyle = '#c3c8cd'; g.lineWidth = 2; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, h); g.moveTo(0, i * 32); g.lineTo(w, i * 32); g.stroke(); } }),
        checker: canvasTex(128, 128, (g) => { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.fillStyle = (x + y) % 2 ? '#222' : '#f4f4f4'; g.fillRect(x * 32, y * 32, 32, 32); } }),
        carpet: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#2a1f4d'; g.fillRect(0, 0, w, h); for (let i = 0; i < 60; i++) { g.fillStyle = pick(['#ff4fd8', '#33e1ff', '#ffd23f', '#7cff6b'], rng); g.beginPath(); g.arc(rng() * w, rng() * h, 2 + rng() * 3, 0, 7); g.fill(); } }),
        roof: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#5b5f66'; g.fillRect(0, 0, w, h); speckle(g, w, h, 900, ['#62666d', '#555960'], 2, rng); }),
        shingle: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#7b3f2e'; g.fillRect(0, 0, w, h); for (let y = 0; y < 8; y++) for (let x = 0; x < 5; x++) { g.fillStyle = (x + y) % 2 ? '#86493a' : '#713a2a'; g.fillRect(x * 32 + (y % 2) * 16 - 16, y * 16, 30, 14); } }),
        lava: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#ff3d00'; g.fillRect(0, 0, w, h); for (let i = 0; i < 40; i++) { g.fillStyle = pick(['#ff9100', '#ffd600', '#ff6d00'], rng); g.beginPath(); g.arc(rng() * w, rng() * h, 4 + rng() * 10, 0, 7); g.fill(); } }),
    };
}
export type TownTextures = ReturnType<typeof makeTownTextures>;

/** a shop sign: big bold name, optional smaller line under it */
export function signTex(text: string, sub: string, bg: string, fg = '#ffffff'): THREE.CanvasTexture {
    return canvasTex(512, 96, (g, w, h) => {
        g.fillStyle = bg; g.fillRect(0, 0, w, h);
        g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, h - 10, w, 10);
        g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = '900 46px "Segoe UI", Arial, sans-serif'; g.fillText(text, w / 2, sub ? 38 : h / 2);
        if (sub) { g.font = '600 22px "Segoe UI", Arial, sans-serif'; g.globalAlpha = 0.85; g.fillText(sub, w / 2, 74); }
    }, false);
}
