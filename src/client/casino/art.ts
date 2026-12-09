// The slot machine's symbols, drawn on canvases: the 3D machines' screens and the slot screen's reels share them.

import type { Sym } from '../../shared/casino/slots';

const FONT = '"Lilita One", "Segoe UI", Arial, sans-serif';

function canvas(S: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas'); c.width = c.height = S;
    return [c, c.getContext('2d')!];
}

const shine = (g: CanvasRenderingContext2D, x: number, y: number, r: number) => { g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.ellipse(x, y, r, r * 0.6, -0.6, 0, 7); g.fill(); };

/** one symbol on a transparent square */
export function drawSym(g: CanvasRenderingContext2D, s: Sym, S: number): void {
    const u = S / 100;
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = '#1d2350'; g.lineWidth = 4 * u;
    switch (s) {
        case 'cherry': {
            g.strokeStyle = '#2f7d32'; g.lineWidth = 4 * u;
            g.beginPath(); g.moveTo(34 * u, 62 * u); g.quadraticCurveTo(40 * u, 30 * u, 62 * u, 18 * u); g.moveTo(66 * u, 64 * u); g.quadraticCurveTo(62 * u, 36 * u, 62 * u, 18 * u); g.stroke();
            g.fillStyle = '#3fae44'; g.beginPath(); g.ellipse(72 * u, 20 * u, 14 * u, 7 * u, -0.4, 0, 7); g.fill();
            for (const [x, y] of [[32, 70], [66, 72]] as const) {
                g.fillStyle = '#e01b3c'; g.beginPath(); g.arc(x * u, y * u, 17 * u, 0, 7); g.fill(); g.strokeStyle = '#1d2350'; g.stroke(); shine(g, (x - 6) * u, (y - 6) * u, 5 * u);
            }
            break;
        }
        case 'lemon': {
            g.fillStyle = '#ffe14a'; g.beginPath(); g.ellipse(50 * u, 52 * u, 34 * u, 26 * u, -0.25, 0, 7); g.fill(); g.stroke();
            g.fillStyle = '#ffe14a'; g.beginPath(); g.arc(83 * u, 43 * u, 6 * u, 0, 7); g.fill(); g.stroke();
            shine(g, 38 * u, 42 * u, 8 * u);
            break;
        }
        case 'grape': {
            const pts = [[40, 40], [60, 40], [50, 56], [30, 56], [70, 56], [40, 72], [60, 72], [50, 87]] as const;
            g.strokeStyle = '#2f7d32'; g.beginPath(); g.moveTo(50 * u, 30 * u); g.lineTo(54 * u, 12 * u); g.stroke();
            g.fillStyle = '#3fae44'; g.beginPath(); g.ellipse(66 * u, 20 * u, 13 * u, 7 * u, 0.3, 0, 7); g.fill();
            g.strokeStyle = '#1d2350';
            for (const [x, y] of pts) { g.fillStyle = '#8e3fe0'; g.beginPath(); g.arc(x * u, y * u, 11 * u, 0, 7); g.fill(); g.stroke(); shine(g, (x - 4) * u, (y - 4) * u, 3 * u); }
            break;
        }
        case 'bell': {
            g.fillStyle = '#ffc928';
            g.beginPath(); g.moveTo(50 * u, 14 * u); g.bezierCurveTo(24 * u, 16 * u, 26 * u, 50 * u, 18 * u, 72 * u); g.lineTo(82 * u, 72 * u); g.bezierCurveTo(74 * u, 50 * u, 76 * u, 16 * u, 50 * u, 14 * u); g.closePath(); g.fill(); g.stroke();
            g.fillStyle = '#f08a00'; g.beginPath(); g.ellipse(50 * u, 74 * u, 34 * u, 7 * u, 0, 0, 7); g.fill(); g.stroke();
            g.fillStyle = '#ffc928'; g.beginPath(); g.arc(50 * u, 84 * u, 8 * u, 0, 7); g.fill(); g.stroke();
            shine(g, 38 * u, 34 * u, 7 * u);
            break;
        }
        case 'bar': {
            for (const [y, col] of [[22, '#1d2350'], [50, '#1d2350'], [78, '#1d2350']] as const) {
                g.fillStyle = col; g.beginPath(); g.roundRect(14 * u, (y - 11) * u, 72 * u, 22 * u, 5 * u); g.fill();
                g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${18 * u}px ${FONT}`; g.fillText('BAR', 50 * u, (y + 1) * u);
            }
            break;
        }
        case 'diamond': {
            g.fillStyle = '#5fd0ff';
            g.beginPath(); g.moveTo(26 * u, 34 * u); g.lineTo(40 * u, 18 * u); g.lineTo(60 * u, 18 * u); g.lineTo(74 * u, 34 * u); g.lineTo(50 * u, 86 * u); g.closePath(); g.fill(); g.stroke();
            g.fillStyle = '#b8ecff'; g.beginPath(); g.moveTo(26 * u, 34 * u); g.lineTo(74 * u, 34 * u); g.lineTo(60 * u, 18 * u); g.lineTo(40 * u, 18 * u); g.closePath(); g.fill(); g.stroke();
            g.beginPath(); g.moveTo(40 * u, 34 * u); g.lineTo(50 * u, 86 * u); g.lineTo(60 * u, 34 * u); g.stroke();
            break;
        }
        case 'seven': {
            g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${92 * u}px ${FONT}`;
            g.lineWidth = 10 * u; g.strokeText('7', 50 * u, 56 * u);
            const gr = g.createLinearGradient(0, 14 * u, 0, 92 * u); gr.addColorStop(0, '#ff6b81'); gr.addColorStop(1, '#c8102e');
            g.fillStyle = gr; g.fillText('7', 50 * u, 56 * u);
            break;
        }
        case 'wobble': {
            // the Wobble jelly: a shiny green dome with a face
            g.fillStyle = '#0b7247'; g.beginPath(); g.ellipse(50 * u, 82 * u, 36 * u, 8 * u, 0, 0, 7); g.fill();
            const gr = g.createLinearGradient(0, 18 * u, 0, 84 * u); gr.addColorStop(0, '#9dffc6'); gr.addColorStop(1, '#16b873');
            g.fillStyle = gr; g.beginPath(); g.moveTo(16 * u, 80 * u); g.bezierCurveTo(10 * u, 30 * u, 30 * u, 16 * u, 50 * u, 16 * u); g.bezierCurveTo(70 * u, 16 * u, 90 * u, 30 * u, 84 * u, 80 * u); g.closePath(); g.fill(); g.stroke();
            g.fillStyle = '#1d2350'; for (const x of [38, 62]) { g.beginPath(); g.arc(x * u, 48 * u, 5 * u, 0, 7); g.fill(); }
            g.beginPath(); g.arc(50 * u, 58 * u, 9 * u, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
            shine(g, 34 * u, 30 * u, 7 * u);
            break;
        }
    }
    g.restore();
}

const urls = new Map<string, string>();
/** a symbol as a picture address (made once) */
export function symUrl(s: Sym, S = 128): string {
    const k = s + S;
    let u = urls.get(k);
    if (!u) { const [c, g] = canvas(S); drawSym(g, s, S); u = c.toDataURL(); urls.set(k, u); }
    return u;
}
