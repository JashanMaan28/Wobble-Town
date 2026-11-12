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

/** a white name with a thick dark outline, 8 studs wide */
export function nameTag(name: string, col = '#ffffff'): THREE.Sprite {
    return textSprite((g, w, h) => {
        g.font = `400 42px ${NAME_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.lineJoin = 'round'; g.lineWidth = 10; g.strokeStyle = INK; g.strokeText(name, w / 2, h / 2 + 2);
        g.fillStyle = col; g.fillText(name, w / 2, h / 2 + 2);
    }, 512, 64, 8, 1);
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
