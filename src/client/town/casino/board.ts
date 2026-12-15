// The board above the cashier's cage: today's biggest wins in the casino, and what everyone has won and lost today.
// The server keeps it (casino_today and casino_wins in server/casino.ts); index.ts reads it while you're inside and
// hands it to `draw`, which paints the canvas again.

import * as THREE from 'three';
import { makeCanvas } from '../../engine/textures';
import type { BoardGame, CasinoBoard } from '../../../shared/casino/bank';
import { fmtC } from '../../state/credits';

const FONT = '"Lilita One", "Segoe UI", Arial, sans-serif';
const W = 1024, H = 512;

const GAME: Record<BoardGame, { name: string; col: string }> = {
    slots: { name: 'SLOTS', col: '#ffd24a' },
    plinko: { name: 'PLINKO', col: '#5ee0ff' },
    mines: { name: 'MINES', col: '#75f6c3' },
    blackjack: { name: 'BLACKJACK', col: '#3dffa0' },
    poker: { name: "HOLD'EM", col: '#4fc3ff' },
    roulette: { name: 'ROULETTE', col: '#ff4f8b' },
};

export interface WinsBoard {
    tex: THREE.CanvasTexture;
    /** paint the board for what the server said (null: not read yet) */
    draw(b: CasinoBoard | null): void;
}

/** text that fits in `max` pixels: shrinks the font, then cuts it short */
function fit(g: CanvasRenderingContext2D, text: string, size: number, max: number): string {
    let s = size;
    g.font = `${s}px ${FONT}`;
    while (g.measureText(text).width > max && s > size * 0.7) { s -= 2; g.font = `${s}px ${FONT}`; }
    let t = text;
    while (g.measureText(t).width > max && t.length > 2) t = t.slice(0, -2) + '…';
    return t;
}

export function winsBoard(): WinsBoard {
    const cv = makeCanvas(W, H), g = cv.getContext('2d')!;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;

    const draw = (b: CasinoBoard | null): void => {
        // felt green with a gold border
        const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0f4a34'); bg.addColorStop(1, '#072519');
        g.fillStyle = bg; g.fillRect(0, 0, W, H);
        g.strokeStyle = '#ffd24a'; g.lineWidth = 8; g.strokeRect(10, 10, W - 20, H - 20);
        g.strokeStyle = 'rgba(255, 210, 74, 0.35)'; g.lineWidth = 2; g.strokeRect(24, 24, W - 48, H - 48);
        g.textBaseline = 'middle';

        // the title
        g.textAlign = 'center'; g.font = `58px ${FONT}`;
        g.lineWidth = 10; g.strokeStyle = '#04140d'; g.strokeText("TODAY'S BIG WINS", W / 2, 66);
        const gold = g.createLinearGradient(0, 40, 0, 92); gold.addColorStop(0, '#fff6c8'); gold.addColorStop(0.55, '#ffd24a'); gold.addColorStop(1, '#d48a00');
        g.fillStyle = gold; g.fillText("TODAY'S BIG WINS", W / 2, 66);

        // the list, on the left
        const lx = 48, lw = 600, top = 122, row = 54;
        g.fillStyle = 'rgba(0, 0, 0, 0.25)'; g.fillRect(lx - 8, top - 18, lw + 16, row * 6 + 10);
        const wins = b?.wins ?? [];
        if (!wins.length) {
            g.textAlign = 'center'; g.fillStyle = 'rgba(255, 246, 200, 0.75)'; g.font = `36px ${FONT}`;
            g.fillText(b ? 'No big wins yet today' : 'Loading…', lx + lw / 2, top + row * 2.3);
            g.font = `26px ${FONT}`; g.fillStyle = 'rgba(255, 246, 200, 0.5)';
            if (b) g.fillText('Could the first one be yours?', lx + lw / 2, top + row * 3.2);
        }
        wins.forEach((w, i) => {
            const y = top + 12 + i * row, gm = GAME[w.g] ?? { name: w.g.toUpperCase(), col: '#ffffff' };
            if (i % 2 === 0) { g.fillStyle = 'rgba(255, 255, 255, 0.05)'; g.fillRect(lx - 4, y - row / 2 + 4, lw + 8, row - 4); }
            g.textAlign = 'left';
            g.fillStyle = i === 0 ? '#ffd24a' : i < 3 ? '#fff1c4' : 'rgba(255, 246, 200, 0.7)';
            g.font = `34px ${FONT}`; g.fillText(`${i + 1}.`, lx + 4, y);
            g.fillStyle = '#ffffff';
            g.fillText(fit(g, w.u ?? 'A Wobbler', 34, 250), lx + 54, y);
            g.fillStyle = gm.col; g.fillText(fit(g, gm.name, 22, 120), lx + 314, y + 2);
            g.textAlign = 'right'; g.fillStyle = '#7dff9c';
            g.fillText(fit(g, fmtC(w.amt, { sign: true, short: true }), 34, 160), lx + lw - 4, y);
        });

        // the day's totals, on the right
        const rx = 688, rw = 288;
        const stat = (label: string, value: string, col: string, y: number) => {
            g.fillStyle = 'rgba(0, 0, 0, 0.3)'; g.fillRect(rx, y - 40, rw, 80);
            g.strokeStyle = col; g.globalAlpha = 0.6; g.lineWidth = 2; g.strokeRect(rx, y - 40, rw, 80); g.globalAlpha = 1;
            g.textAlign = 'center'; g.fillStyle = 'rgba(255, 246, 200, 0.75)'; g.font = `22px ${FONT}`; g.fillText(label, rx + rw / 2, y - 20);
            g.fillStyle = col; g.fillText(fit(g, value, 38, rw - 24), rx + rw / 2, y + 14);
        };
        const won = b?.won ?? 0, lost = b?.lost ?? 0, net = won - lost;
        stat('PLAYERS WON TODAY', fmtC(won, { short: true }), '#7dff9c', 146);
        stat('PLAYERS LOST TODAY', fmtC(lost, { short: true }), '#ff7a8a', 240);
        stat(net >= 0 ? 'PLAYERS ARE UP' : 'THE HOUSE IS UP', fmtC(Math.abs(net), { short: true }), net >= 0 ? '#7dff9c' : '#ffd24a', 334);

        // the foot
        g.textAlign = 'center'; g.fillStyle = 'rgba(255, 246, 200, 0.55)'; g.font = `22px ${FONT}`;
        const plays = b ? `${b.plays.toLocaleString('en-US')} PLAYS TODAY  ·  ` : '';
        g.fillText(`${plays}RESETS AT MIDNIGHT UTC`, W / 2, H - 50);
        tex.needsUpdate = true;
    };
    draw(null);
    return { tex, draw };
}
