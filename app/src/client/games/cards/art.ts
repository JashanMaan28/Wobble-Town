// The card art, drawn on canvases as in the old game: rank icons, card faces and the back, the right / wrong marks, the
// rank plate over the table and the Jelly Dial. The 3D cards and the HUD share them.

export const RANK_COLS = [
    { col: '#ff9500', bg: '#fff3d1', dk: '#a85400' },
    { col: '#3d6dff', bg: '#e4ecff', dk: '#1d3a99' },
    { col: '#b44dff', bg: '#f4e4ff', dk: '#6a1fa8' },
    { col: '#12b873', bg: '#ddffe9', dk: '#0b7247' },
] as const;
const NAMES = ['Sun', 'Moon', 'Star', 'Wobble'] as const;
const FONT = '"Segoe UI", Arial, sans-serif';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    return [c, c.getContext('2d')!];
}

export function iconCanvas(r: number, S = 128): HTMLCanvasElement {
    const [c, g] = canvas(S, S), R = RANK_COLS[r]!, s = S * 0.42, x = S / 2, y = S / 2;
    g.lineJoin = 'round';
    if (r === 0) {
        g.fillStyle = R.col;
        for (let i = 0; i < 12; i++) { g.save(); g.translate(x, y); g.rotate(i * Math.PI / 6); g.beginPath(); g.moveTo(-s * 0.16, -s * 0.6); g.lineTo(0, -s * 1.02); g.lineTo(s * 0.16, -s * 0.6); g.fill(); g.restore(); }
        g.beginPath(); g.arc(x, y, s * 0.62, 0, 7); g.fill();
        g.fillStyle = '#ffd34a'; g.beginPath(); g.arc(x - s * 0.06, y - s * 0.06, s * 0.46, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.arc(x - s * 0.2, y - s * 0.22, s * 0.12, 0, 7); g.fill();
    } else if (r === 1) {
        g.fillStyle = R.col; g.beginPath(); g.arc(x, y, s * 0.92, 0, 7); g.fill();
        g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(x + s * 0.45, y - s * 0.3, s * 0.76, 0, 7); g.fill(); g.globalCompositeOperation = 'source-over';
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x - s * 0.5, y + s * 0.12, s * 0.08, 0, 7); g.fill();
        g.fillStyle = '#ffe36b'; for (const [dx, dy, rr] of [[0.55, 0.45, 0.13], [0.2, 0.75, 0.08]] as const) { g.beginPath(); g.arc(x + s * dx, y + s * dy, s * rr, 0, 7); g.fill(); }
    } else if (r === 2) {
        g.beginPath();
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? s * 0.45 : s * 1.0; if (i) g.lineTo(x + Math.cos(a) * rr, y + 4 + Math.sin(a) * rr); else g.moveTo(x + Math.cos(a) * rr, y + 4 + Math.sin(a) * rr); }
        g.closePath(); g.fillStyle = R.col; g.fill(); g.lineWidth = S * 0.045; g.strokeStyle = R.dk; g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.arc(x - s * 0.15, y - s * 0.1, s * 0.13, 0, 7); g.fill();
    } else {
        // a wobbly jelly
        g.fillStyle = '#0b7247'; g.beginPath(); g.ellipse(x, y + s * 0.78, s * 0.98, s * 0.2, 0, 0, 7); g.fill();
        const gr = g.createLinearGradient(0, y - s, 0, y + s); gr.addColorStop(0, '#7dffb4'); gr.addColorStop(1, '#12b873');
        g.fillStyle = gr; g.beginPath(); g.moveTo(x - s * 0.9, y + s * 0.75);
        g.bezierCurveTo(x - s * 1.0, y - s * 0.2, x - s * 0.55, y - s * 0.95, x, y - s * 0.9);
        g.bezierCurveTo(x + s * 0.55, y - s * 0.95, x + s * 1.0, y - s * 0.2, x + s * 0.9, y + s * 0.75);
        g.closePath(); g.fill(); g.lineWidth = S * 0.04; g.strokeStyle = '#0b7247'; g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.75)'; g.beginPath(); g.ellipse(x - s * 0.4, y - s * 0.35, s * 0.14, s * 0.3, 0.4, 0, 7); g.fill();
        g.fillStyle = '#0b4a2e'; for (const dx of [-0.28, 0.28]) { g.beginPath(); g.arc(x + s * dx, y + s * 0.05, s * 0.1, 0, 7); g.fill(); }
        g.lineWidth = S * 0.035; g.beginPath(); g.arc(x, y + s * 0.15, s * 0.28, 0.3, Math.PI - 0.3); g.stroke();
    }
    return c;
}

export function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

export function faceCanvas(r: number): HTMLCanvasElement {
    const W = 200, H = 280, [c, g] = canvas(W, H), R = RANK_COLS[r]!;
    rrect(g, 2, 2, W - 4, H - 4, 22);
    if (r === 3) { const gr = g.createLinearGradient(0, 0, W, H); ['#ffd6e8', '#fff3c4', '#d6ffe6', '#d6ecff', '#ead6ff'].forEach((col, i) => gr.addColorStop(i / 4, col)); g.fillStyle = gr; } else g.fillStyle = R.bg;
    g.fill(); g.lineWidth = 9; g.strokeStyle = R.col; g.stroke();
    rrect(g, 16, 16, W - 32, H - 32, 14); g.lineWidth = 2.5; g.strokeStyle = R.col + '88'; g.stroke();
    const ic = iconCanvas(r, 256);
    g.drawImage(ic, W / 2 - 74, 64, 148, 148);
    g.drawImage(ic, 20, 20, 44, 44);
    g.save(); g.translate(W - 20, H - 20); g.rotate(Math.PI); g.drawImage(ic, 0, 0, 44, 44); g.restore();
    g.fillStyle = R.dk; g.textAlign = 'center'; g.font = `900 30px ${FONT}`;
    g.fillText(NAMES[r]!.toUpperCase(), W / 2, 244);
    if (r === 3) { g.font = `900 19px ${FONT}`; g.fillText('WILD', W / 2, 50); }
    return c;
}

export function backCanvas(): HTMLCanvasElement {
    const W = 200, H = 280, [c, g] = canvas(W, H);
    rrect(g, 2, 2, W - 4, H - 4, 22); g.fillStyle = '#3a1c6e'; g.fill(); g.lineWidth = 9; g.strokeStyle = '#ffd84a'; g.stroke();
    g.save(); rrect(g, 18, 18, W - 36, H - 36, 12); g.clip();
    g.fillStyle = '#4c2a8a'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,216,74,0.28)'; g.lineWidth = 3;
    for (let i = -H; i < W + H; i += 22) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke(); g.beginPath(); g.moveTo(i, H); g.lineTo(i + H, 0); g.stroke(); }
    g.restore();
    g.fillStyle = '#ffd84a'; g.beginPath(); g.ellipse(W / 2, H / 2, 54, 54, 0, 0, 7); g.fill();
    g.drawImage(iconCanvas(3, 256), W / 2 - 46, H / 2 - 48, 92, 92);
    return c;
}

export function markCanvas(ok: boolean): HTMLCanvasElement {
    const [c, g] = canvas(96, 96);
    g.fillStyle = ok ? '#1fbf5f' : '#ff3355'; g.beginPath(); g.arc(48, 48, 42, 0, 7); g.fill(); g.lineWidth = 6; g.strokeStyle = '#fff'; g.stroke();
    g.lineWidth = 12; g.lineCap = 'round'; g.beginPath();
    if (ok) { g.moveTo(28, 50); g.lineTo(42, 64); g.lineTo(68, 32); } else { g.moveTo(32, 32); g.lineTo(64, 64); g.moveTo(64, 32); g.lineTo(32, 64); }
    g.stroke();
    return c;
}

export function plateCanvas(r: number): HTMLCanvasElement {
    const W = 256, H = 300, [c, g] = canvas(W, H), R = RANK_COLS[r]!;
    g.fillStyle = 'rgba(20,12,40,0.86)'; rrect(g, 8, 8, W - 16, H - 16, 40); g.fill(); g.lineWidth = 8; g.strokeStyle = R.col; g.stroke();
    g.drawImage(iconCanvas(r, 256), W / 2 - 80, 26, 160, 160);
    g.textAlign = 'center'; g.fillStyle = '#ffffff'; g.font = `900 46px ${FONT}`; g.fillText(NAMES[r]!.toUpperCase(), W / 2, 232);
    g.font = `700 22px ${FONT}`; g.fillStyle = '#ffd84a'; g.fillText('TABLE RANK', W / 2, 268);
    return c;
}

/** the Jelly Dial with k of its 6 slices red (a jelly on each) */
export function drawDial(g: CanvasRenderingContext2D, k: number, W = 256): void {
    const c = W / 2; g.clearRect(0, 0, W, W);
    g.fillStyle = '#2b1640'; g.beginPath(); g.arc(c, c, c - 2, 0, 7); g.fill();
    for (let j = 0; j < 6; j++) {
        const a0 = -Math.PI / 2 + j * Math.PI / 3, a1 = a0 + Math.PI / 3;
        g.beginPath(); g.moveTo(c, c); g.arc(c, c, c - 14, a0, a1); g.closePath();
        g.fillStyle = j < k ? (j % 2 ? '#ff3d6e' : '#ff5c86') : (j % 2 ? '#fff1d6' : '#ffffff'); g.fill();
        g.lineWidth = 4; g.strokeStyle = '#2b1640'; g.stroke();
        const am = (a0 + a1) / 2, ix = c + Math.cos(am) * (c * 0.58), iy = c + Math.sin(am) * (c * 0.58);
        if (j < k) { g.fillStyle = '#2bdc78'; g.beginPath(); g.ellipse(ix, iy + 4, 15, 12, 0, 0, 7); g.fill(); g.beginPath(); g.arc(ix, iy - 4, 10, 0, 7); g.fill(); }
        else { g.strokeStyle = '#c9b48a'; g.lineWidth = 6; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(ix - 9, iy + 1); g.lineTo(ix - 2, iy + 8); g.lineTo(ix + 10, iy - 7); g.stroke(); }
    }
    g.fillStyle = '#ffd84a'; g.beginPath(); g.arc(c, c, 20, 0, 7); g.fill(); g.lineWidth = 5; g.strokeStyle = '#2b1640'; g.stroke();
}

let icons: string[] | null = null;
/** the rank icons as pictures for the HUD */
export function iconUrls(): string[] {
    if (!icons) icons = [0, 1, 2, 3].map((r) => iconCanvas(r, 96).toDataURL());
    return icons;
}
