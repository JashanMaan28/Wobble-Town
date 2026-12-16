// Name tags and chat bubbles: canvas textures on sprites that always face the camera. They use the game's own
// lettering (styles/fonts.css): Lilita One for names, Fredoka for what people say. A canvas can't wait for a font,
// so a sprite drawn before the fonts arrive is drawn again once they have.

import * as THREE from 'three';
import { makeCanvas } from './textures';

const NAME_FONT = '"Lilita One", "Fredoka Variable", "Trebuchet MS", Arial, sans-serif';
const TEXT_FONT = '"Fredoka Variable", "Fredoka", "Trebuchet MS", Arial, sans-serif';
const INK = '#1d2350';

/** the two typefaces, loaded (or given up on); null where there's no document (tests) */
let fontsReady: Promise<unknown> | null = null;
let fontsDone = false;
function loadFonts(): Promise<unknown> | null {
    if (fontsReady || typeof document === 'undefined' || !document.fonts) return fontsReady;
    fontsReady = Promise.all([document.fonts.load(`40px ${NAME_FONT}`), document.fonts.load(`600 34px ${TEXT_FONT}`)])
        .catch(() => undefined).then(() => { fontsDone = true; });
    return fontsReady;
}
loadFonts();

export function textSprite(draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, sw: number, sh: number): THREE.Sprite {
    const c = makeCanvas(w, h);
    const g = c.getContext('2d')!;
    draw(g, w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
    s.scale.set(sw, sh, 1);
    s.renderOrder = 5;
    // drawn with a stand-in font: draw it again in the real one when it arrives
    const wait = fontsDone ? null : loadFonts();
    if (wait) void wait.then(() => { if (s.material.map !== t) return; g.clearRect(0, 0, w, h); draw(g, w, h); t.needsUpdate = true; });
    return s;
}

export function disposeSprite(s: THREE.Sprite): void {
    s.removeFromParent();
    s.material.map?.dispose();
    s.material.dispose();
}

/** a supporter's rank on a name tag (shared/support.ts picks the colours): a little pill in front of the name */
export interface TagBadge {
    text: string;
    /** its fill (top to bottom), its lettering, and the glow round it */
    bg: string; bg2: string; ink: string; glow: string;
    /** how strongly it glows (0 = not at all) */
    glowAmt: number;
    /** a star in front of the word (Festival Star) */
    star?: boolean;
    /** a bright edge and a shine across it (Beacon and Festival Star) */
    shine?: boolean;
}

/** a five-pointed star, centred at (x, y) */
function starPath(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
        g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath();
}

/** a white name with a thick dark outline, 8 studs wide; with a badge, the rank's pill sits in front of it */
export function nameTag(name: string, col = '#ffffff', badge?: TagBadge): THREE.Sprite {
    if (!badge) {
        return textSprite((g, w, h) => {
            g.font = `400 42px ${NAME_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
            g.lineJoin = 'round'; g.lineWidth = 10; g.strokeStyle = INK; g.strokeText(name, w / 2, h / 2 + 2);
            g.fillStyle = col; g.fillText(name, w / 2, h / 2 + 2);
        }, 512, 64, 8, 1);
    }
    // wider, so the pill and a long name both fit; the name stays the same size on screen as anyone else's
    return textSprite((g, w, h) => {
        const cy = h / 2 + 2;
        g.font = `400 42px ${NAME_FONT}`;
        const nw = g.measureText(name).width;
        g.font = `400 26px ${NAME_FONT}`;
        const starW = badge.star ? 26 : 0, tw = g.measureText(badge.text).width, pw = tw + 30 + starW, ph = 40, gap = 12;
        const x0 = Math.max(8, (w - (pw + gap + nw)) / 2), py = cy - ph / 2;
        const pill = () => { g.beginPath(); if (g.roundRect) g.roundRect(x0, py, pw, ph, ph / 2); else g.rect(x0, py, pw, ph); };
        // the glow, then the pill and its dark edge
        g.save();
        if (badge.glowAmt > 0) { g.shadowColor = badge.glow; g.shadowBlur = 10 + badge.glowAmt * 10; }
        const grad = g.createLinearGradient(0, py, 0, py + ph);
        grad.addColorStop(0, badge.bg); grad.addColorStop(1, badge.bg2);
        pill(); g.fillStyle = grad; g.fill();
        g.restore();
        g.lineJoin = 'round';
        pill(); g.lineWidth = 5; g.strokeStyle = INK; g.stroke();
        if (badge.shine) {   // a bright inner edge and a gloss across the top half
            g.save(); pill(); g.clip();
            g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x0, py, pw, ph * 0.42);
            g.restore();
            g.beginPath(); if (g.roundRect) g.roundRect(x0 + 4, py + 4, pw - 8, ph - 8, (ph - 8) / 2); else g.rect(x0 + 4, py + 4, pw - 8, ph - 8);
            g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,0.8)'; g.stroke();
        }
        let tx = x0 + 15;
        if (badge.star) {
            starPath(g, tx + 10, cy - 1, 11);
            g.fillStyle = badge.ink; g.fill();
            tx += starW;
        }
        g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = badge.ink;
        g.fillText(badge.text, tx, cy + 1);
        // the name
        g.font = `400 42px ${NAME_FONT}`; g.textAlign = 'left';
        const nx = x0 + pw + gap;
        g.lineWidth = 10; g.strokeStyle = INK; g.strokeText(name, nx, cy);
        if (badge.glowAmt > 0) { g.save(); g.shadowColor = col; g.shadowBlur = 6 + badge.glowAmt * 4; g.fillStyle = col; g.fillText(name, nx, cy); g.restore(); }
        g.fillStyle = col; g.fillText(name, nx, cy);
    }, 768, 80, 12, 1.25);
}

let measure: CanvasRenderingContext2D | null = null;

/** a cream speech bubble with a dark edge and a tail, the text wrapped to fit */
export function bubbleSprite(text: string): THREE.Sprite {
    const meas = measure ??= makeCanvas(4, 4).getContext('2d')!;
    meas.font = `600 34px ${TEXT_FONT}`;
    const words = text.split(' '), lines: string[] = [];
    let cur = '';
    for (const w of words) { const tt = cur ? cur + ' ' + w : w; if (meas.measureText(tt).width > 410 && cur) { lines.push(cur); cur = w; } else cur = tt; }
    if (cur) lines.push(cur);
    if (lines.length > 4) { lines.length = 4; lines[3] = lines[3]!.slice(0, 40) + '…'; }
    const lh = 42, H = lines.length * lh + 40, W = 480;
    const widest = Math.max(...lines.map((l) => meas.measureText(l).width));
    return textSprite((g) => {
        g.font = `600 34px ${TEXT_FONT}`;
        const bw = Math.min(W - 12, Math.max(...lines.map((l) => g.measureText(l).width), widest) + 48), x0 = (W - bw) / 2, bh = H - 26;
        const shape = () => {
            g.beginPath();
            if (g.roundRect) g.roundRect(x0, 5, bw, bh, 22); else g.rect(x0, 5, bw, bh);
            g.moveTo(W / 2 - 14, 5 + bh); g.lineTo(W / 2, H - 5); g.lineTo(W / 2 + 14, 5 + bh);
        };
        g.lineJoin = 'round';
        shape(); g.lineWidth = 8; g.strokeStyle = INK; g.stroke();
        g.fillStyle = '#fff7e3'; shape(); g.fill();
        g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle';
        lines.forEach((l, i) => g.fillText(l, W / 2, 5 + 20 + i * lh + 4));
    }, W, H, W / 60, H / 60);
}
