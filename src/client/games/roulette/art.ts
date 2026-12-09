// The roulette table's pictures, drawn on canvases: the betting layout printed in gold on the felt, the wheel's ring
// of numbered pockets, and the felt round them.

import { BOARD_H, BOARD_W, BOXES, DOZEN_V, GRID_V } from './board';
import { POCKETS, WHEEL, colourOf } from './rules';

const FONT = '"Lilita One", "Segoe UI", Arial, sans-serif';
export const RED = '#b5122f', BLACK = '#17151a', GREEN = '#0e8a4e', GOLD = '#e9c463';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    return [c, c.getContext('2d')!];
}

function diamond(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string): void {
    g.beginPath(); g.moveTo(x, y - h / 2); g.lineTo(x + w / 2, y); g.lineTo(x, y + h / 2); g.lineTo(x - w / 2, y); g.closePath();
    g.fillStyle = fill; g.fill(); g.lineWidth = Math.max(2, w * 0.04); g.strokeStyle = GOLD; g.stroke();
}

/**
 * The layout as it's printed on the felt, `px` pixels to one board unit: the boxes, the red and black numbers, zero,
 * the 2:1 columns, dozens and even-money bets, all ruled in gold. The rest of the canvas is see-through.
 */
export function layoutCanvas(px = 112): HTMLCanvasElement {
    const pad = 8, W = Math.round(BOARD_W * px) + pad * 2, H = Math.round(BOARD_H * px) + pad * 2, [c, g] = canvas(W, H);
    const X = (u: number) => pad + u * px, Y = (v: number) => pad + v * px;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const b of BOXES) {
        const x0 = X(b.u0), y0 = Y(b.v0), x1 = X(b.u1), y1 = Y(b.v1), w = x1 - x0, h = y1 - y0, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
        if (b.key === 'n0') {
            // zero: a green box with a pointed end
            g.beginPath(); g.moveTo(x1, y0); g.lineTo(x0 + w * 0.35, y0); g.lineTo(x0, my); g.lineTo(x0 + w * 0.35, y1); g.lineTo(x1, y1); g.closePath();
            g.fillStyle = GREEN; g.fill();
        } else if (b.key.startsWith('n')) {
            g.fillStyle = 'rgba(0, 0, 0, 0.12)'; g.fillRect(x0, y0, w, h);
            // the number on a coloured oval
            g.beginPath(); g.ellipse(mx, my, w * 0.36, h * 0.36, 0, 0, Math.PI * 2);
            g.fillStyle = b.tone === 'red' ? RED : BLACK; g.fill();
            g.lineWidth = 2; g.strokeStyle = 'rgba(233, 196, 99, 0.7)'; g.stroke();
        } else if (b.key === 'red' || b.key === 'black') {
            diamond(g, mx, my, w * 0.5, h * 0.72, b.key === 'red' ? RED : BLACK);
        }
        if (b.text) {
            g.save(); g.translate(mx, my);
            if (b.key === 'n0') g.rotate(-Math.PI / 2);
            const big = b.key.startsWith('n');
            g.font = `${Math.round(px * (big ? (b.key === 'n0' ? 0.62 : 0.44) : b.key.startsWith('col') ? 0.34 : 0.32))}px ${FONT}`;
            g.fillStyle = big ? '#fffaf0' : GOLD;
            g.fillText(b.text, 0, px * 0.03);
            g.restore();
        }
    }
    // the gold rules
    g.strokeStyle = GOLD; g.lineWidth = Math.max(3, px * 0.035); g.lineJoin = 'round';
    g.beginPath();
    for (const b of BOXES) {
        if (b.key === 'n0') continue;
        g.rect(X(b.u0), Y(b.v0), X(b.u1) - X(b.u0), Y(b.v1) - Y(b.v0));
    }
    g.stroke();
    // zero's pointed outline
    g.beginPath(); g.moveTo(X(1), Y(0)); g.lineTo(X(0.35), Y(0)); g.lineTo(X(0), Y(GRID_V / 2)); g.lineTo(X(0.35), Y(GRID_V)); g.lineTo(X(1), Y(GRID_V)); g.stroke();
    // a second, finer line round the whole layout
    g.lineWidth = Math.max(2, px * 0.016);
    g.strokeRect(X(1) - px * 0.08, Y(DOZEN_V) + px * 0.08, X(13) - X(1) + px * 0.16, Y(BOARD_H) - Y(DOZEN_V));
    return c;
}

/**
 * The wheel's ring, seen from above (a square canvas for a three.js RingGeometry laid flat): 37 sectors in their
 * colours, the numbers round the outside reading outward, the pocket floors inside, gold lines between them.
 * `inner` and `outer` are the ring's radii as fractions of the canvas's half-width; `split` where the numbers end.
 */
export function wheelCanvas(S = 1024, inner = 0.66, split = 0.79): HTMLCanvasElement {
    const [c, g] = canvas(S, S), m = S / 2, step = Math.PI * 2 / POCKETS;
    const r0 = m * inner, r1 = m * split, r2 = m;
    for (let i = 0; i < POCKETS; i++) {
        // pocket i sits at canvas angle i * step (clockwise on the canvas = clockwise seen from above on the table)
        const n = WHEEL[i]!, a = i * step, col = colourOf(n) === 'red' ? RED : colourOf(n) === 'black' ? BLACK : GREEN;
        g.beginPath(); g.arc(m, m, r2, a - step / 2, a + step / 2); g.arc(m, m, r1, a + step / 2, a - step / 2, true); g.closePath();
        g.fillStyle = col; g.fill();
        // the pocket floor: the same colour, darker
        g.beginPath(); g.arc(m, m, r1, a - step / 2, a + step / 2); g.arc(m, m, r0, a + step / 2, a - step / 2, true); g.closePath();
        g.fillStyle = col; g.fill(); g.fillStyle = 'rgba(0, 0, 0, 0.38)'; g.fill();
        g.save(); g.translate(m, m); g.rotate(a + Math.PI / 2);
        g.fillStyle = '#fffaf0'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = `${Math.round(S * 0.05)}px ${FONT}`;
        g.fillText(String(n), 0, -(r1 + r2) / 2);
        g.restore();
    }
    // gold lines between the numbers and round the edges
    g.strokeStyle = GOLD; g.lineWidth = S * 0.005;
    for (let i = 0; i < POCKETS; i++) {
        const a = (i + 0.5) * step;
        g.beginPath(); g.moveTo(m + Math.cos(a) * r1, m + Math.sin(a) * r1); g.lineTo(m + Math.cos(a) * r2, m + Math.sin(a) * r2); g.stroke();
    }
    g.lineWidth = S * 0.008;
    for (const r of [r1, r2 - S * 0.004]) { g.beginPath(); g.arc(m, m, r, 0, Math.PI * 2); g.stroke(); }
    return c;
}

/** the felt under everything: deep green with a fine weave, the table's name in gold along the croupier's side and the odds along the players' */
export function feltCanvasRoulette(w = 1024, h = 512): HTMLCanvasElement {
    const [c, g] = canvas(w, h);
    const gr = g.createRadialGradient(w * 0.45, h / 2, 20, w * 0.45, h / 2, w * 0.6);
    gr.addColorStop(0, '#1a9566'); gr.addColorStop(1, '#0a5236');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.07; g.fillStyle = '#000';
    for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
    for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 1, h);
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(233, 196, 99, 0.55)'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.font = `${Math.round(h * 0.06)}px ${FONT}`;
    g.fillText('WOBBLE ROULETTE', w * 0.03, h * 0.07);
    g.font = `${Math.round(h * 0.045)}px ${FONT}`;
    g.fillText('SINGLE ZERO  ·  STRAIGHT UP PAYS 35 TO 1', w * 0.03, h * 0.93);
    return c;
}
