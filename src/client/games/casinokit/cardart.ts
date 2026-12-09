// Playing card pictures, drawn on canvases: the faces (rank in the corners, the suit big in the middle, a crowned
// letter on the picture cards), the casino's back, and the chips. The 3D cards and the HUD's cards share them, so a
// card looks the same on the felt and on screen.

import { isRed, rankOf, rankText, suitOf, type Card } from './cards';

const FONT = '"Lilita One", "Segoe UI", Arial, sans-serif';
export const CARD_W = 200, CARD_H = 280;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    return [c, c.getContext('2d')!];
}

function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** one suit symbol, centred on (x, y), s tall */
export function drawSuit(g: CanvasRenderingContext2D, suit: number, x: number, y: number, s: number, col: string): void {
    g.save(); g.translate(x, y); g.scale(s / 100, s / 100); g.fillStyle = col; g.beginPath();
    if (suit === 1) {          // heart
        g.moveTo(0, 42); g.bezierCurveTo(-60, 0, -55, -48, -25, -48); g.bezierCurveTo(-10, -48, 0, -38, 0, -26);
        g.bezierCurveTo(0, -38, 10, -48, 25, -48); g.bezierCurveTo(55, -48, 60, 0, 0, 42);
    } else if (suit === 2) {   // diamond
        g.moveTo(0, -50); g.quadraticCurveTo(18, -18, 38, 0); g.quadraticCurveTo(18, 18, 0, 50); g.quadraticCurveTo(-18, 18, -38, 0); g.quadraticCurveTo(-18, -18, 0, -50);
    } else if (suit === 0) {   // spade
        g.moveTo(0, -50); g.bezierCurveTo(-10, -30, -55, -10, -48, 16); g.bezierCurveTo(-42, 36, -14, 36, -6, 20);
        g.lineTo(-14, 48); g.lineTo(14, 48); g.lineTo(6, 20); g.bezierCurveTo(14, 36, 42, 36, 48, 16); g.bezierCurveTo(55, -10, 10, -30, 0, -50);
    } else {                   // club
        g.arc(0, -24, 21, 0, Math.PI * 2); g.moveTo(-18, 10); g.arc(-22, 8, 21, 0, Math.PI * 2); g.moveTo(43, 8); g.arc(22, 8, 21, 0, Math.PI * 2);
        g.moveTo(-6, 12); g.lineTo(-14, 48); g.lineTo(14, 48); g.lineTo(6, 12);
    }
    g.fill(); g.restore();
}

const RED = '#d4163c', BLACK = '#1d2350', GOLD = '#e7b416';

export function faceCanvas(c: Card): HTMLCanvasElement {
    const W = CARD_W, H = CARD_H, [cv, g] = canvas(W, H), suit = suitOf(c), r = rankOf(c), col = isRed(c) ? RED : BLACK, txt = rankText(c);
    rrect(g, 3, 3, W - 6, H - 6, 18); g.fillStyle = '#fffdf7'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#c9c2b0'; g.stroke();
    // the corners
    g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${txt.length > 1 ? 44 : 52}px ${FONT}`;
    g.fillText(txt, 34, 38); drawSuit(g, suit, 34, 78, 34, col);
    g.save(); g.translate(W - 34, H - 38); g.rotate(Math.PI); g.fillText(txt, 0, 0); drawSuit(g, suit, 0, 40, 34, col); g.restore();
    if (r >= 9 && r <= 11) {
        // J, Q, K: a gold frame, a crown and the letter
        rrect(g, 58, 50, W - 116, H - 100, 12); g.fillStyle = isRed(c) ? '#ffe3ea' : '#e5e9ff'; g.fill(); g.lineWidth = 4; g.strokeStyle = GOLD; g.stroke();
        g.fillStyle = GOLD; g.beginPath(); g.moveTo(72, 110); g.lineTo(78, 72); g.lineTo(90, 96); g.lineTo(100, 66); g.lineTo(110, 96); g.lineTo(122, 72); g.lineTo(128, 110); g.closePath(); g.fill();
        g.fillStyle = col; g.font = `92px ${FONT}`; g.fillText(txt, W / 2, 168);
        drawSuit(g, suit, W / 2, 214, 30, col);
    } else if (r === 12) {
        drawSuit(g, suit, W / 2, H / 2, 120, col);
        g.fillStyle = GOLD; g.beginPath(); g.arc(W / 2, H / 2 + (suit === 1 ? -6 : 0), 9, 0, Math.PI * 2); g.fill();
    } else {
        drawSuit(g, suit, W / 2, H / 2 - 10, 92, col);
        g.font = `40px ${FONT}`; g.fillText(txt, W / 2, H / 2 + 72);
    }
    return cv;
}

export function backCanvas(): HTMLCanvasElement {
    const W = CARD_W, H = CARD_H, [cv, g] = canvas(W, H);
    rrect(g, 3, 3, W - 6, H - 6, 18); g.fillStyle = '#8c1029'; g.fill(); g.lineWidth = 6; g.strokeStyle = '#fffdf7'; g.stroke();
    g.save(); rrect(g, 18, 18, W - 36, H - 36, 10); g.clip();
    g.fillStyle = '#a3132f'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255, 216, 74, 0.45)'; g.lineWidth = 3;
    for (let i = -H; i < W + H; i += 20) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke(); g.beginPath(); g.moveTo(i, H); g.lineTo(i + H, 0); g.stroke(); }
    g.restore();
    rrect(g, 18, 18, W - 36, H - 36, 10); g.lineWidth = 4; g.strokeStyle = GOLD; g.stroke();
    g.fillStyle = '#1d2350'; g.beginPath(); g.arc(W / 2, H / 2, 46, 0, Math.PI * 2); g.fill();
    g.lineWidth = 5; g.strokeStyle = GOLD; g.stroke();
    g.fillStyle = GOLD; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `54px ${FONT}`; g.fillText('W', W / 2, H / 2 + 3);
    return cv;
}

// ---------- chips ----------

/** the chip values in cents, smallest first, and their colours [face, stripes] */
export const CHIPS: readonly { c: number; face: string; edge: string; label: string }[] = [
    { c: 1, face: '#d9dde6', edge: '#7a8199', label: '1¢' },
    { c: 10, face: '#ff8fc0', edge: '#ffffff', label: '10¢' },
    { c: 100, face: '#ffffff', edge: '#2f9bff', label: '1' },
    { c: 500, face: '#e8243c', edge: '#ffffff', label: '5' },
    { c: 2500, face: '#1f9e4a', edge: '#ffffff', label: '25' },
    { c: 10000, face: '#1d1d24', edge: '#ffd84a', label: '100' },
    { c: 50000, face: '#7b3fe0', edge: '#ffffff', label: '500' },
    { c: 100000, face: '#ffc928', edge: '#8a5a00', label: '1K' },
];

/** an amount as chips: [chip index, how many] from the biggest down (at most `max` chips; the rest goes on the biggest) */
export function chipsFor(cents: number, max = 24): [number, number][] {
    const out: [number, number][] = [];
    let left = Math.max(0, Math.round(cents)), n = 0;
    for (let k = CHIPS.length - 1; k >= 0 && left > 0; k--) {
        const v = CHIPS[k]!.c, m = Math.floor(left / v);
        if (m > 0) { out.push([k, m]); left -= m * v; n += m; }
    }
    // too many to stack: keep the biggest few
    if (n > max) { let keep = max; for (const p of out) { p[1] = Math.min(p[1], keep); keep -= p[1]; } return out.filter((p) => p[1] > 0); }
    return out;
}

/** a chip's face, seen from above */
export function chipCanvas(k: number, S = 128): HTMLCanvasElement {
    const ch = CHIPS[k]!, [cv, g] = canvas(S, S), m = S / 2;
    g.fillStyle = ch.face; g.beginPath(); g.arc(m, m, m - 2, 0, Math.PI * 2); g.fill();
    g.fillStyle = ch.edge;
    for (let i = 0; i < 8; i++) { g.save(); g.translate(m, m); g.rotate(i * Math.PI / 4); g.fillRect(-S * 0.06, -m + 2, S * 0.12, S * 0.16); g.restore(); }
    g.strokeStyle = ch.edge; g.lineWidth = S * 0.03; g.setLineDash([S * 0.05, S * 0.04]); g.beginPath(); g.arc(m, m, m * 0.66, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    g.fillStyle = k === 5 ? '#ffd84a' : k === 7 ? '#5a3a00' : ch.c === 100 ? '#2f9bff' : '#ffffff';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${ch.label.length > 2 ? S * 0.26 : S * 0.34}px ${FONT}`;
    g.fillText(ch.label, m, m + S * 0.02);
    return cv;
}

// the HUD's pictures, drawn once each
const urls = new Map<string, string>();
export function cardUrl(c: Card | null): string {
    const k = c === null ? 'back' : String(c);
    let u = urls.get(k);
    if (!u) { u = (c === null ? backCanvas() : faceCanvas(c)).toDataURL(); urls.set(k, u); }
    return u;
}
export function chipUrl(k: number): string {
    const key = 'chip' + k;
    let u = urls.get(key);
    if (!u) { u = chipCanvas(k).toDataURL(); urls.set(key, u); }
    return u;
}
