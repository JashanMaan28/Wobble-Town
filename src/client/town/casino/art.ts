// The casino's pictures, drawn on canvases: the patterned carpet, the aisle runner, the damask walls, marble, the
// coffered ceiling, the big WOBBLE CASINO sign, the marquee band and the neon signs over each game.

import * as THREE from 'three';
import { canvasTex } from '../../engine/textures';

const FONT = '"Lilita One", "Segoe UI", Arial, sans-serif';

/** deep red carpet with gold medallions and little diamonds (repeats) */
export const carpetTex = (): THREE.CanvasTexture => canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#5a0c1f'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#6e1127';
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { g.beginPath(); g.arc(i * 128 + 64, j * 128 + 64, 50, 0, 7); g.fill(); }
    g.strokeStyle = '#c9952b'; g.lineWidth = 4;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        const x = i * 128 + 64, y = j * 128 + 64;
        g.beginPath(); g.arc(x, y, 34, 0, 7); g.stroke();
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; g.beginPath(); g.ellipse(x + Math.cos(a) * 22, y + Math.sin(a) * 22, 9, 4, a, 0, 7); g.stroke(); }
        g.fillStyle = '#e0b040'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill();
    }
    g.fillStyle = '#1f6b4f';
    for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]]) { g.beginPath(); g.moveTo(x!, y! - 12); g.lineTo(x! + 12, y!); g.lineTo(x!, y! + 12); g.lineTo(x! - 12, y!); g.closePath(); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,0.08)';
    for (let y = 0; y < h; y += 2) g.fillRect(0, y, w, 1);
});

/** the aisle runner: bright red with a gold border (stretched along its length) */
export const runnerTex = (): THREE.CanvasTexture => canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#a3132f'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e0b040'; g.fillRect(0, 0, 10, h); g.fillRect(w - 10, 0, 10, h);
    g.fillStyle = '#7a0e24'; g.fillRect(14, 0, 4, h); g.fillRect(w - 18, 0, 4, h);
    g.strokeStyle = 'rgba(255, 210, 90, 0.45)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(w / 2, 20); g.lineTo(w / 2 + 22, 64); g.lineTo(w / 2, 108); g.lineTo(w / 2 - 22, 64); g.closePath(); g.stroke();
});

/** burgundy damask for the walls inside */
export const damaskTex = (): THREE.CanvasTexture => canvasTex(128, 192, (g, w, h) => {
    g.fillStyle = '#4a0a1c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#5e1026';
    const motif = (x: number, y: number) => {
        g.beginPath(); g.moveTo(x, y - 40); g.bezierCurveTo(x + 30, y - 20, x + 26, y + 18, x, y + 40); g.bezierCurveTo(x - 26, y + 18, x - 30, y - 20, x, y - 40); g.fill();
        g.fillStyle = '#7a1832'; g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill(); g.fillStyle = '#5e1026';
    };
    motif(w / 2, h / 2); motif(0, 0); motif(w, 0); motif(0, h); motif(w, h);
});

/** cream marble with soft grey veins */
export const marbleTex = (): THREE.CanvasTexture => canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#f2ead8'; g.fillRect(0, 0, w, h);
    let s = 7;
    const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    g.strokeStyle = 'rgba(150, 140, 125, 0.35)';
    for (let i = 0; i < 9; i++) {
        g.lineWidth = 1 + r() * 2.5; g.beginPath();
        let x = r() * w, y = 0; g.moveTo(x, y);
        while (y < h) { x += (r() - 0.5) * 40; y += 12 + r() * 20; g.lineTo(x, y); }
        g.stroke();
    }
});

/** the ceiling: near black green with fine lines */
export const ceilingTex = (): THREE.CanvasTexture => canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#0b1f19'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(200, 170, 80, 0.35)'; g.lineWidth = 2; g.strokeRect(8, 8, w - 16, h - 16);
    g.strokeStyle = 'rgba(200, 170, 80, 0.18)'; g.strokeRect(20, 20, w - 40, h - 40);
});

/** the big sign over the doors: WOBBLE CASINO in gold on deep red, inside a frame of bulbs (bulbs are 3D) */
export const bigSignTex = (): THREE.CanvasTexture => canvasTex(1024, 220, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#7a0e24'); bg.addColorStop(1, '#3d0612');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffd24a'; g.lineWidth = 10; g.strokeRect(16, 16, w - 32, h - 32);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `128px ${FONT}`;
    g.lineWidth = 18; g.strokeStyle = '#2a0610'; g.strokeText('WOBBLE CASINO', w / 2, h / 2 + 8);
    const gold = g.createLinearGradient(0, 40, 0, 180); gold.addColorStop(0, '#fff6c8'); gold.addColorStop(0.5, '#ffd24a'); gold.addColorStop(1, '#d48a00');
    g.fillStyle = gold; g.fillText('WOBBLE CASINO', w / 2, h / 2 + 8);
}, false);

/** the band round the front of the canopy */
export const marqueeTex = (): THREE.CanvasTexture => canvasTex(1024, 64, (g, w, h) => {
    g.fillStyle = '#14080c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffd24a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `38px ${FONT}`;
    g.fillText('SLOTS  ♦  BLACKJACK  ♦  HOLD\'EM  ♦  ROULETTE  ♦  PLINKO  ♦  MINES  ♦  BLUFF', w / 2, h / 2 + 2, w - 24);
}, false);

/** a neon sign: glowing letters on nothing (the plane is see-through where there's no paint) */
export function neonTex(text: string, col: string, sub = ''): THREE.CanvasTexture {
    return canvasTex(512, sub ? 160 : 128, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        g.textAlign = 'center'; g.textBaseline = 'middle';
        const size = Math.min(92, Math.floor(880 / Math.max(6, text.length)));
        g.font = `${size}px ${FONT}`;
        const y = sub ? h * 0.4 : h / 2;
        g.shadowColor = col; g.shadowBlur = 24; g.fillStyle = col; g.fillText(text, w / 2, y);
        g.shadowBlur = 6; g.fillStyle = '#ffffff'; g.globalAlpha = 0.85; g.fillText(text, w / 2, y); g.globalAlpha = 1;
        if (sub) { g.shadowBlur = 10; g.font = `34px ${FONT}`; g.fillStyle = col; g.fillText(sub, w / 2, h * 0.82); }
    }, false);
}

/** a casino chip's face for the giant one spinning on the roof */
export const bigChipTex = (): THREE.CanvasTexture => canvasTex(512, 512, (g, w) => {
    const m = w / 2;
    g.fillStyle = '#c8102e'; g.beginPath(); g.arc(m, m, m - 4, 0, 7); g.fill();
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 8; i++) { g.save(); g.translate(m, m); g.rotate(i * Math.PI / 4); g.fillRect(-28, -m + 4, 56, 70); g.restore(); }
    g.fillStyle = '#ffd24a'; g.beginPath(); g.arc(m, m, m * 0.6, 0, 7); g.fill();
    g.fillStyle = '#7a0e24'; g.beginPath(); g.arc(m, m, m * 0.52, 0, 7); g.fill();
    g.fillStyle = '#ffd24a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `200px ${FONT}`; g.fillText('W', m, m + 12);
}, false);
