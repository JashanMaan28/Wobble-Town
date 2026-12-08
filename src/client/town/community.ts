// The Community Center in the plaza's north-west garden: a hall with its door to the south (toward the path), the
// suggestion box out front, the idea board to vote on at the back, the town news board on the west wall and posters
// of the newest games on the east wall. Pressing E at each opens that part of the Community Center screen; a poster
// opens its game's lobby. The town only builds it: what each part does is passed in.

import * as THREE from 'three';
import { makeCanvas } from '../engine';
import { SPOTS } from './layout';
import { Kit } from './kit';
import type { TownBuildContext } from './build';
import type { TownScene } from './town';

/** the parts of the Community Center screen */
export type CommunitySection = 'news' | 'vote' | 'suggest';

/** a game on the New Games wall */
export interface Poster { id: string; name: string; art: string; color: string }

export interface CommunityHooks {
    /** open the Community Center screen at a section */
    open(section: CommunitySection): void;
    /** play the game on a poster */
    play(id: string): void;
    /** the newest games, newest first (the wall has room for three) */
    posters: readonly Poster[];
}

/** the hall's footprint: its middle, half its width (x) and half its depth (z) */
export const COMMUNITY_HALL = { x: SPOTS.community.x, z: SPOTS.community.z, hw: 12, hd: 10 } as const;

const added = new WeakSet<TownScene>();

/** add the Community Center to the town (once per town) */
export function addCommunityCenter(town: TownScene, hooks: CommunityHooks): void {
    if (added.has(town)) return;
    added.add(town);
    town.addBuilder((c) => buildCommunityCenter(c, hooks));
}

// ---------- the pictures on the walls ----------
type G = CanvasRenderingContext2D;
const FONT = '"Segoe UI", Arial, sans-serif';

function rr(g: G, x: number, y: number, w: number, h: number, r: number): void {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function tex(w: number, h: number, draw: (g: G) => void): THREE.CanvasTexture {
    const cv = makeCanvas(w, h);
    draw(cv.getContext('2d')!);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
}
/** a cork board with a header, and things pinned to it */
function cork(g: G, w: number, h: number, head: string, sub: string, color: string): void {
    g.fillStyle = '#c8955c'; g.fillRect(0, 0, w, h);
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 2200; i++) { g.fillStyle = rnd() < 0.5 ? '#b5824b' : '#d9a86f'; g.fillRect(rnd() * w, rnd() * h, 3, 3); }
    g.fillStyle = color; rr(g, 24, 16, w - 48, 74, 18); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(42, 80, w - 84, 6);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 46px ${FONT}`; g.fillText(head, w / 2, 46);
    g.font = `700 20px ${FONT}`; g.globalAlpha = 0.9; g.fillText(sub, w / 2, 76); g.globalAlpha = 1;
}
/** a pinned note: coloured paper, a few lines of "writing" and a pin */
function note(g: G, x: number, y: number, w: number, h: number, paper: string, tilt: number, lines: number, thumbs = false): void {
    g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(tilt);
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(-w / 2 + 5, -h / 2 + 7, w, h);
    g.fillStyle = paper; g.fillRect(-w / 2, -h / 2, w, h);
    g.fillStyle = 'rgba(29,35,80,0.5)';
    for (let i = 0; i < lines; i++) g.fillRect(-w / 2 + 14, -h / 2 + 28 + i * 18, (w - 28) * (i === lines - 1 ? 0.55 : 0.9 - (i % 2) * 0.12), 6);
    if (thumbs) {
        g.fillStyle = '#1d2350'; g.font = `900 22px ${FONT}`; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
        g.fillText('▲', w / 2 - 12, h / 2 - 12);
    }
    g.fillStyle = '#e03131'; g.beginPath(); g.arc(0, -h / 2 + 10, 7, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(-2, -h / 2 + 8, 2.5, 0, Math.PI * 2); g.fill();
    g.restore();
}
/** a game's poster: its card picture, its name and a NEW! burst; drawn plain, then again once the picture loads */
function posterTex(p: Poster): THREE.CanvasTexture {
    const W = 400, H = 500;
    const draw = (g: G, img: HTMLImageElement | null) => {
        g.fillStyle = '#1d2350'; g.fillRect(0, 0, W, H);
        g.fillStyle = p.color; rr(g, 10, 10, W - 20, H - 20, 26); g.fill();
        g.save(); rr(g, 30, 30, W - 60, 255, 16); g.clip();
        if (img) {
            const k = Math.max((W - 60) / img.width, 255 / img.height), iw = img.width * k, ih = img.height * k;
            g.drawImage(img, 30 + (W - 60 - iw) / 2, 30 + (255 - ih) / 2, iw, ih);
        } else {
            g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(30, 30, W - 60, 255);
            g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 120px ${FONT}`; g.fillText('★', W / 2, 160);
        }
        g.restore();
        g.strokeStyle = '#1d2350'; g.lineWidth = 6; rr(g, 30, 30, W - 60, 255, 16); g.stroke();
        g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
        const name = p.name.toUpperCase();
        let fs = 54; g.font = `900 ${fs}px ${FONT}`;
        while (fs > 26 && g.measureText(name).width > W - 60) { fs -= 2; g.font = `900 ${fs}px ${FONT}`; }
        g.lineWidth = 10; g.strokeStyle = '#1d2350'; g.lineJoin = 'round'; g.strokeText(name, W / 2, 345); g.fillText(name, W / 2, 345);
        g.fillStyle = '#ffffff'; rr(g, 70, 400, W - 140, 64, 32); g.fill();
        g.fillStyle = '#1d2350'; g.font = `900 34px ${FONT}`; g.fillText('PRESS E · PLAY', W / 2, 434);
        // the NEW! burst
        g.save(); g.translate(W - 58, 52); g.rotate(0.25);
        g.fillStyle = '#ffd43b'; g.strokeStyle = '#1d2350'; g.lineWidth = 5; g.beginPath();
        for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, r = i % 2 ? 40 : 54; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        g.closePath(); g.fill(); g.stroke();
        g.fillStyle = '#d81f5f'; g.font = `900 26px ${FONT}`; g.fillText('NEW!', 0, 2);
        g.restore();
    };
    const t = tex(W, H, (g) => draw(g, null));
    const img = new Image();
    img.onload = () => { draw((t.image as HTMLCanvasElement).getContext('2d')!, img); t.needsUpdate = true; };
    img.src = p.art;
    return t;
}

// ---------- the hall ----------
export function buildCommunityCenter(c: TownBuildContext, hooks: CommunityHooks): void {
    const W = c.world, { x: cx, z: cz, hw, hd } = COMMUNITY_HALL;
    const x0 = cx - hw, x1 = cx + hw, z0 = cz - hd, z1 = cz + hd;
    const F = 0.4, T = 8.4, t = 0.6, DOOR = 3.2, DH = 5.4;
    const wall = c.cmat('#fff1d9'), trim = c.cmat('#35b4ff'), trimD = c.cmat('#1272e0'), base = c.cmat('#c9bda9', { rough: 0.9 });
    const roofM = c.cmat('#ff5d8f', { rough: 0.7 }), roofL = c.cmat('#ff8fb1', { rough: 0.7 }), ink = c.cmat('#1d2350');
    const sun = c.cmat('#ffc928'), wood = c.cmat('#a0683a'), white = c.cmat('#ffffff');
    const kit = new Kit(c, c.M.lamp);
    let s = 91;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);

    // the platform, the porch and two steps down to a paved walk out to the plaza path
    W.solid(x0 - 1, 0, z0 - 1, x1 + 1, F, z1 + 1, base);
    W.solid(cx - 7, 0, z1 + 1, cx + 7, F, z1 + 4, base);
    W.solid(cx - 5, 0, z1 + 4, cx + 5, 0.2, z1 + 5, base);
    // (the walk is paint: it reaches the edge of the garden, where the paving of the path takes over)
    const reach = c.M.path;
    W.deco(cx - 2.6, 0, z1 + 5, cx + 2.6, 0.34, cz + 31.6, reach);
    W.deco(cx - 7, F, z1 + 2.6, cx + 7, F + 0.04, z1 + 2.8, trim);
    W.deco(cx - 2.2, F, z1 + 0.2, cx + 2.2, F + 0.06, z1 + 2.2, c.cmat('#d81f5f'));    // the welcome mat

    // the floor: wood, with a rug down the middle
    W.deco(x0 + t, F, z0 + t, x1 - t, F + 0.03, z1 - t, c.M.wood);
    W.deco(cx - 4, F + 0.03, z0 + 4, cx + 4, F + 0.06, z1 - 2, c.cmat('#6a2fd6'));
    W.deco(cx - 3.4, F + 0.06, z0 + 4.6, cx + 3.4, F + 0.08, z1 - 2.6, c.cmat('#a45cff'));

    // the walls (the front has a wide doorway), a blue skirting band inside and out, and windows
    W.solid(x0, F, z0, x1, T, z0 + t, wall);
    W.solid(x0, F, z0, x0 + t, T, z1, wall);
    W.solid(x1 - t, F, z0, x1, T, z1, wall);
    W.solid(x0, F, z1 - t, cx - DOOR, T, z1, wall);
    W.solid(cx + DOOR, F, z1 - t, x1, T, z1, wall);
    W.solid(cx - DOOR, DH, z1 - t, cx + DOOR, T, z1, wall);
    // (outside: a strip on each wall, the bottom one broken by the doorway)
    for (const [a, b] of [[F, F + 1.2], [T - 0.5, T]] as const) {
        W.deco(x0 - 0.06, a, z0 - 0.06, x1 + 0.06, b, z0, trim);
        W.deco(x0 - 0.06, a, z0, x0, b, z1, trim);
        W.deco(x1, a, z0, x1 + 0.06, b, z1, trim);
        if (a === F) { W.deco(x0 - 0.06, a, z1, cx - DOOR, b, z1 + 0.06, trim); W.deco(cx + DOOR, a, z1, x1 + 0.06, b, z1 + 0.06, trim); }
        else W.deco(x0 - 0.06, a, z1, x1 + 0.06, b, z1 + 0.06, trim);
    }
    // (inside: the skirting on the back and side walls)
    W.deco(x0 + t - 0.04, F, z0 + t - 0.04, x1 - t + 0.04, F + 1.2, z0 + t, trim);
    W.deco(x0 + t - 0.04, F, z0 + t, x0 + t, F + 1.2, z1 - t, trim);
    W.deco(x1 - t, F, z0 + t, x1 - t + 0.04, F + 1.2, z1 - t, trim);
    // the ceiling: a light panel under the roof, so the room isn't dark inside
    W.deco(x0 + t, T - 0.06, z0 + t, x1 - t, T, z1 - t, c.cmat('#fff4e2', { emissive: '#fff1d9', ei: 0.35, noShadow: true }));
    // the door frame
    for (const sx of [-1, 1]) W.deco(cx + sx * DOOR - 0.35, F, z1 - t - 0.06, cx + sx * DOOR + 0.35, DH + 0.35, z1 + 0.12, trimD);
    W.deco(cx - DOOR - 0.35, DH, z1 - t - 0.06, cx + DOOR + 0.35, DH + 0.45, z1 + 0.12, trimD);
    // windows: glowing panes in a dark frame, on the outside of the side walls and either side of the door
    const win = (ax: 'x' | 'z', at: number, side: number, u0: number, u1: number) => {
        const a = at + side * 0.06, f = at + side * 0.1;
        if (ax === 'x') { W.deco(Math.min(at, f), 2.4, u0 - 0.2, Math.max(at, f), 6.4, u1 + 0.2, ink); W.deco(Math.min(at, a) - 0.05, 2.6, u0, Math.max(at, a) + 0.05, 6.2, u1, c.M.window); }
        else { W.deco(u0 - 0.2, 2.4, Math.min(at, f), u1 + 0.2, 6.4, Math.max(at, f), ink); W.deco(u0, 2.6, Math.min(at, a) - 0.05, u1, 6.2, Math.max(at, a) + 0.05, c.M.window); }
    };
    for (const u of [-5.5, 4.5]) { win('x', x0, -1, cz + u - 1.6, cz + u + 1.6); win('x', x1, 1, cz + u - 1.6, cz + u + 1.6); }
    for (const u of [-8, 8]) win('z', z1, 1, cx + u - 1.5, cx + u + 1.5);
    for (const u of [-6, 6]) win('z', z0, -1, cx + u - 1.6, cx + u + 1.6);

    // the roof: a pink slab with a lighter step on top, a lantern in the middle and a flag on it
    W.solid(x0 - 0.9, T, z0 - 0.9, x1 + 0.9, T + 0.8, z1 + 0.9, roofM);
    W.deco(x0 - 1, T + 0.8, z0 - 1, x1 + 1, T + 1.0, z1 + 1, white);
    W.solid(x0 + 1.5, T + 1.0, z0 + 1.5, x1 - 1.5, T + 1.9, z1 - 1.5, roofL);
    W.solid(cx - 2.4, T + 1.9, cz - 2.4, cx + 2.4, T + 4.4, cz + 2.4, wall);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) W.deco(cx + sx * 2.4 - 0.3, T + 1.9, cz + sz * 2.4 - 0.3, cx + sx * 2.4 + 0.3, T + 4.4, cz + sz * 2.4 + 0.3, trimD);
    W.deco(cx - 1.4, T + 2.5, cz + 2.4, cx + 1.4, T + 3.9, cz + 2.46, c.M.window);
    W.solid(cx - 3, T + 4.4, cz - 3, cx + 3, T + 5.1, cz + 3, roofM);
    W.solid(cx - 1.8, T + 5.1, cz - 1.8, cx + 1.8, T + 5.7, cz + 1.8, roofL);
    kit.flag(cx, cz, '#ffc928', 5, T + 5.7);

    // the porch roof on two posts, and the big sign over it
    for (const sx of [-1, 1]) {
        W.solid(cx + sx * 6 - 0.45, F, z1 + 3 - 0.45, cx + sx * 6 + 0.45, 5.9, z1 + 3 + 0.45, white);
        W.deco(cx + sx * 6 - 0.6, F, z1 + 3 - 0.6, cx + sx * 6 + 0.6, F + 0.8, z1 + 3 + 0.6, trimD);
    }
    W.solid(cx - 7, 5.9, z1, cx + 7, 6.5, z1 + 3.8, roofM);
    W.deco(cx - 7.1, 6.5, z1, cx + 7.1, 6.7, z1 + 3.9, white);
    W.deco(cx - 5.4, 6.7, z1 - 0.02, cx + 5.4, 8.3, z1 + 0.04, ink);
    c.addSign(cx, 7.5, z1 + 0.1, 8.6, 1.6, c.signTex('COMMUNITY CENTER', 'IDEAS · VOTES · TOWN NEWS', '#1272e0'), 0);
    // lights under the porch roof
    for (const sx of [-1, 1]) W.deco(cx + sx * 3.6 - 0.5, 5.6, z1 + 1.6, cx + sx * 3.6 + 0.5, 5.9, z1 + 2.6, c.M.lamp);

    // ---------- the suggestion box, out front by the door ----------
    {
        const bx = cx - 4.9, bz = z1 + 1.7;
        W.solid(bx - 0.3, F, bz - 0.3, bx + 0.3, 1.8, bz + 0.3, ink);
        W.solid(bx - 1, 1.8, bz - 0.8, bx + 1, 3.4, bz + 0.8, sun);
        W.deco(bx - 1.15, 3.4, bz - 0.95, bx + 1.15, 3.7, bz + 0.95, c.cmat('#f08a00'));
        W.deco(bx - 0.6, 2.85, bz + 0.8, bx + 0.6, 3.0, bz + 0.86, ink);       // the slot
        W.deco(bx - 0.75, 2.0, bz + 0.8, bx + 0.75, 2.6, bz + 0.84, white);     // the label
        const card = tex(256, 96, (g) => {
            g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 96);
            g.fillStyle = '#1d2350'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 34px ${FONT}`; g.fillText('IDEAS', 128, 40);
            g.font = `700 20px ${FONT}`; g.fillText('drop them in!', 128, 74);
        });
        c.addSign(bx, 2.3, bz + 0.88, 1.5, 0.56, card, 0);
        c.addSign(bx, 4.5, bz, 3.2, 0.6, c.signTex('SUGGESTION BOX', 'PRESS E', '#f08a00'), 0);
        W.deco(bx - 0.08, 3.7, bz - 0.08, bx + 0.08, 4.2, bz + 0.08, ink);
        c.addInteractable({ x: bx, y: F, z: bz + 1, r: 3.6, h: 3.4, text: 'Drop an idea', obj: 'Suggestion Box', act: () => hooks.open('suggest') });
    }

    // ---------- inside: the idea board at the back ----------
    {
        const bw = 13, bh = 5.2, by = 4.2, bz = z0 + t + 0.12;
        W.deco(cx - bw / 2 - 0.4, by - bh / 2 - 0.4, z0 + t, cx + bw / 2 + 0.4, by + bh / 2 + 0.4, bz - 0.02, wood);
        const board = tex(1024, 410, (g) => {
            cork(g, 1024, 410, 'VOTE ON IDEAS', 'PRESS E · THE TOWN\'S FAVOURITES RISE TO THE TOP', '#a45cff');
            const papers = ['#fff3a8', '#bdf0ff', '#ffd1e3', '#d4ffc2', '#ffe0b8', '#e6d4ff'];
            for (let i = 0; i < 6; i++) note(g, 40 + i * 162, 120 + (i % 2) * 22, 136, 128 + (i % 3) * 14, papers[i]!, (i % 2 ? 1 : -1) * (0.03 + (i % 3) * 0.02), 4, true);
            for (let i = 0; i < 4; i++) note(g, 120 + i * 220, 290, 120, 96, papers[(i + 3) % 6]!, (i % 2 ? -1 : 1) * 0.04, 3);
        });
        c.addSign(cx, by, bz, bw, bh, board, 0);
        c.addInteractable({ x: cx, y: F, z: z0 + 4.2, r: 5, h: 3, text: 'Vote on ideas', obj: 'Idea Board', act: () => hooks.open('vote') });
    }

    // ---------- the town news board on the west wall ----------
    {
        const bw = 11, bh = 4.6, by = 4, bx = x0 + t + 0.12;
        W.deco(x0 + t, by - bh / 2 - 0.4, cz - bw / 2 - 0.4, bx - 0.02, by + bh / 2 + 0.4, cz + bw / 2 + 0.4, wood);
        const board = tex(1024, 428, (g) => {
            cork(g, 1024, 428, 'TOWN NEWS', 'PRESS E · EVENTS, NEWS AND ADS', '#ff8a2b');
            const cols = ['#35b4ff', '#ff4f8b', '#58d93f', '#ffc928'];
            for (let i = 0; i < 4; i++) {
                g.save(); g.translate(60 + i * 240 + 100, 265); g.rotate((i % 2 ? 1 : -1) * 0.035);
                g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(-95, -125, 200, 260);
                g.fillStyle = '#ffffff'; g.fillRect(-100, -130, 200, 260);
                g.fillStyle = cols[i]!; g.fillRect(-88, -118, 176, 96);
                g.fillStyle = 'rgba(255,255,255,0.7)'; g.font = `900 64px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
                g.fillText(['★', '♥', '✿', '!'][i]!, 0, -70);
                g.fillStyle = 'rgba(29,35,80,0.55)';
                for (let l = 0; l < 5; l++) g.fillRect(-84, -4 + l * 22, l === 4 ? 90 : 168 - (l % 2) * 24, 8);
                g.fillStyle = '#e03131'; g.beginPath(); g.arc(0, -120, 8, 0, Math.PI * 2); g.fill();
                g.restore();
            }
        });
        c.addSign(bx, by, cz, bw, bh, board, Math.PI / 2);
        c.addInteractable({ x: x0 + 4, y: F, z: cz, r: 4.6, h: 3, text: 'Read the news', obj: 'Town News', act: () => hooks.open('news') });
    }

    // ---------- the newest games on the east wall ----------
    {
        const px = x1 - t - 0.12, py = 3.9, pw = 3.6, ph = 4.5;
        c.addSign(px, 7.25, cz, 8, 1.5, c.signTex('NEW GAMES', 'FRESH IN WOBBLE TOWN', '#d81f5f'), -Math.PI / 2);
        const list = hooks.posters.slice(0, 3);
        list.forEach((p, i) => {
            const pz = cz + (i - (list.length - 1) / 2) * 5.6;
            W.deco(px - 0.02, py - ph / 2 - 0.25, pz - pw / 2 - 0.25, x1 - t, py + ph / 2 + 0.25, pz + pw / 2 + 0.25, ink);
            c.addSign(px - 0.07, py, pz, pw, ph, posterTex(p), -Math.PI / 2);
            c.addInteractable({ x: x1 - 3.4, y: F, z: pz, r: 2.7, h: 3, text: 'Play', obj: p.name, act: () => hooks.play(p.id) });
        });
    }

    // ---------- lamps, benches and plants inside; flowers and a tree or two outside ----------
    for (const [lx, lz] of [[-6, -4], [6, -4], [-6, 4], [6, 4]] as const) {
        W.deco(cx + lx - 0.05, T - 1.2, cz + lz - 0.05, cx + lx + 0.05, T, cz + lz + 0.05, ink);
        W.deco(cx + lx - 0.7, T - 1.6, cz + lz - 0.7, cx + lx + 0.7, T - 1.2, cz + lz + 0.7, c.M.lamp);
    }
    for (const lx of [-4.6, 4.6]) {
        kit.bench(cx + lx, z0 + 9.2, Math.PI, F);
        W.solid(cx + lx - 3, F, z0 + 9.2 - 1.1, cx + lx + 3, F + 1.6, z0 + 9.2 + 1.1, null);
        c.addSeat(cx + lx, F + 1.6, z0 + 9.2, Math.PI, 'Bench');
    }
    for (const [px, pz] of [[x0 + 1.6, z0 + 1.6], [x1 - 1.6, z0 + 1.6], [x0 + 1.6, z1 - 1.6], [x1 - 1.6, z1 - 1.6]] as const) {
        W.solid(px - 0.7, F, pz - 0.7, px + 0.7, F + 1.2, pz + 0.7, c.cmat('#d95a00'));
        kit.bush(px, pz, 0.9, null, rnd, F + 0.9);
    }
    for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) kit.bush(cx + sx * (9 + i * 1.6), z1 + 1.6 + (i % 2) * 0.6, 0.85, ['#ff6fa5', '#ffd84a', '#b06cff', '#ffffff'][i]!, rnd, 0.25);
    for (const [tx, tz] of [[x0 - 4, z1 + 5], [x1 + 4, z0 + 2]] as const) {
        kit.tree(tx, tz, 1, rnd, true, 0.25);
        W.solid(tx - 0.6, 0, tz - 0.6, tx + 0.6, 7, tz + 0.6, null);
    }
    kit.flush();
}
