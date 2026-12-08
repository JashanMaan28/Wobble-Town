// The Community Center: a grand civic hall at the head of the plaza, on its north path, facing the fountain. Two
// wings stand either side of a great arch that the path runs through, under a bell tower with a gold dome:
//   the Idea Hall (west wing): the idea board to vote on, with the suggestion box out in the arch;
//   the News & Games Hall (east wing): the town news board, and posters of the newest games.
// Pressing E at each opens that part of the Community Center screen; a poster opens its game's lobby. The town only
// builds it: what each part does is passed in.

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

/**
 * The hall's plan. x is the plaza's north axis; z runs from the back (north) to the front (south, the fountain side).
 * The wings are x0..x1 each side; the arch between them is ±arch, inside piers out to ±pier. The podium, its steps and
 * the front of the middle block reach further south than the wings.
 */
export const COMMUNITY_HALL = {
    x: SPOTS.community.x, z: SPOTS.community.z,
    back: SPOTS.community.z - 15, front: SPOTS.community.z + 15,
    /** half the arch's width, and to the outside of its piers */
    arch: 6, pier: 8,
    /** half the whole width (the wings' outer walls), and of the podium */
    half: 23, podium: 25,
    /** how far the podium and its steps reach in front of the wings */
    steps: 8.4,
} as const;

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
/** the crest on the bell tower: a gold ring, a star and the town's name */
function crestTex(): THREE.CanvasTexture {
    return tex(256, 256, (g) => {
        g.fillStyle = '#fff1d9'; g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#1d2350'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ffcc33'; g.beginPath(); g.arc(128, 128, 114, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#1272e0'; g.beginPath(); g.arc(128, 128, 94, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ffffff'; g.beginPath();
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 26 : 58; g.lineTo(128 + Math.cos(a) * r, 112 + Math.sin(a) * r); }
        g.closePath(); g.fill();
        g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 22px ${FONT}`;
        g.fillText('WOBBLE TOWN', 128, 190);
    });
}

export function buildCommunityCenter(c: TownBuildContext, hooks: CommunityHooks): void {
    const W = c.world, L = COMMUNITY_HALL, cx = L.x, cz = L.z, zb = L.back, zf = L.front;
    // heights: the podium, the wings' roof, the arch, the middle block's roof, the bell tower's top
    const P = 1.2, H = P + 11, PH = P + 9, CH = P + 17, TT = CH + 9;
    const t = 0.8, DOOR = 2.6, DH = P + 6.5, FB = zf + 4.5;   // wall thickness, half a door, door top, the middle block's front
    const wallM = c.cmat('#fff1d9'), stone = c.cmat('#ddd3c3', { rough: 0.9 }), white = c.cmat('#ffffff');
    const trim = c.cmat('#35b4ff'), trimD = c.cmat('#1272e0'), ink = c.cmat('#1d2350');
    const roofM = c.cmat('#ff5d8f', { rough: 0.7 }), roofL = c.cmat('#ff8fb1', { rough: 0.7 }), wood = c.cmat('#a0683a');
    const glowM = c.cmat('#fff4e2', { emissive: '#fff1d9', ei: 0.35, noShadow: true });
    const kit = new Kit(c, c.M.lamp);
    let s = 91;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);

    // ---------- the podium, the grand steps down to the fountain, and steps down to the path at the back ----------
    W.solid(cx - L.podium, 0, zb - 1, cx + L.podium, P, zf + 6, stone);
    W.solid(cx - L.podium, 0, zf + 6, cx + L.podium, 0.8, zf + 7.2, stone);
    W.solid(cx - L.podium, 0, zf + 7.2, cx + L.podium, 0.4, zf + L.steps, stone);
    W.solid(cx - L.pier, 0, zb - 2.2, cx + L.pier, 0.8, zb - 1, stone);
    W.solid(cx - L.pier, 0, zb - 3.4, cx + L.pier, 0.4, zb - 2.2, stone);
    for (const [y, z] of [[P, zf + 6], [0.8, zf + 7.2], [0.4, zf + L.steps]] as const) W.deco(cx - L.podium - 0.04, y - 0.12, z - 0.04, cx + L.podium + 0.04, y + 0.02, z + 0.04, white);

    // ---------- the wings ----------
    const wings = [
        { a: cx - L.half + t, b: cx - L.pier, wall: [cx - L.half, cx - L.half + t] as const, name: 'IDEA HALL', sub: 'VOTE ON THE TOWN\'S IDEAS' },
        { a: cx + L.pier, b: cx + L.half - t, wall: [cx + L.half - t, cx + L.half] as const, name: 'NEWS & GAMES', sub: 'TOWN NEWS · NEW GAMES' },
    ];
    const win = (ax: 'x' | 'z', at: number, side: number, u0: number, u1: number, y0: number, y1: number) => {
        const f = at + side * 0.1, a = at + side * 0.06;
        if (ax === 'x') { W.deco(Math.min(at, f), y0 - 0.25, u0 - 0.25, Math.max(at, f), y1 + 0.25, u1 + 0.25, ink); W.deco(Math.min(at, a) - 0.05, y0, u0, Math.max(at, a) + 0.05, y1, u1, c.M.window); }
        else { W.deco(u0 - 0.25, y0 - 0.25, Math.min(at, f), u1 + 0.25, y1 + 0.25, Math.max(at, f), ink); W.deco(u0, y0, Math.min(at, a) - 0.05, u1, y1, Math.max(at, a) + 0.05, c.M.window); }
    };
    for (const [k, w] of wings.entries()) {
        const mx = (w.a + w.b) / 2, x0 = Math.min(w.wall[0], w.a), x1 = Math.max(w.wall[1], w.b), side = k ? 1 : -1;
        // walls: the outer side, the back, and the front with its door
        W.solid(w.wall[0], P, zb, w.wall[1], H, zf, wallM);
        W.solid(x0, P, zb, x1, H, zb + t, wallM);
        W.solid(x0, P, zf - t, mx - DOOR, H, zf, wallM);
        W.solid(mx + DOOR, P, zf - t, x1, H, zf, wallM);
        W.solid(mx - DOOR, DH, zf - t, mx + DOOR, H, zf, wallM);
        for (const sx of [-1, 1]) W.deco(mx + sx * DOOR - 0.4, P, zf - 0.06, mx + sx * DOOR + 0.4, DH + 0.4, zf + 0.14, trimD);
        W.deco(mx - DOOR - 0.4, DH, zf - 0.06, mx + DOOR + 0.4, DH + 0.5, zf + 0.14, trimD);
        // outside: a blue base band and a white cornice; tall windows
        const ox = side < 0 ? w.wall[0] : w.wall[1];
        W.deco(Math.min(ox, ox + side * 0.06), P, zb - 0.06, Math.max(ox, ox + side * 0.06), P + 1, zf, trim);
        W.deco(x0 - 0.06, P, zb - 0.06, x1 + 0.06, P + 1, zb, trim);
        W.deco(Math.min(ox, ox + side * 0.3), H - 0.7, zb - 0.3, Math.max(ox, ox + side * 0.3), H, zf, white);
        W.deco(x0 - 0.3, H - 0.7, zb - 0.3, x1 + 0.3, H, zb, white);
        for (const u of [-8, 0, 8]) win('x', ox, side, cz + u - 1.6, cz + u + 1.6, P + 2.2, P + 9);
        for (const u of [-4.2, 4.2]) win('z', zb, -1, mx + u - 1.5, mx + u + 1.5, P + 2.2, P + 9);
        for (const u of [-5.2, 5.2]) win('z', zf, 1, mx + u - 1.2, mx + u + 1.2, P + 2.2, P + 7.5);
        // the roof: a pink slab behind a white parapet
        W.solid(x0 - 0.5, H, zb - 0.5, x1 + (k ? 0.5 : 0), H + 0.6, zf, roofM);
        W.solid(x0 - 0.5, H + 0.6, zb - 0.5, x1 + (k ? 0.5 : 0), H + 1.4, zb + 0.1, white);
        W.solid(k ? x1 - 0.1 : x0 - 0.5, H + 0.6, zb - 0.5, k ? x1 + 0.5 : x0 + 0.1, H + 1.4, zf, white);
        // the portico: four columns on a beam, a stepped pediment over it, the hall's name on the beam
        const zc = zf + 3;
        W.solid(x0 - 0.4, H - 1.3, zf, x1 + (k ? 0.4 : 0), H, zf + 4, white);
        W.deco(x0 - 0.44, H - 1.3, zf + 4, x1 + (k ? 0.44 : 0), H - 1.1, zf + 4.04, trim);
        for (const u of [-6.4, -3.2, 3.2, 6.4]) {
            const px = mx + u;
            W.solid(px - 0.55, P, zc - 0.55, px + 0.55, H - 1.3, zc + 0.55, white);
            W.deco(px - 0.8, P, zc - 0.8, px + 0.8, P + 0.5, zc + 0.8, stone);
            W.deco(px - 0.8, H - 1.75, zc - 0.8, px + 0.8, H - 1.3, zc + 0.8, stone);
        }
        W.solid(mx - 7.4, H, zf, mx + 7.4, H + 1, zf + 4, white);
        W.solid(mx - 5, H + 1, zf, mx + 5, H + 2, zf + 4, roofM);
        W.solid(mx - 2.6, H + 2, zf, mx + 2.6, H + 2.8, zf + 4, white);
        W.deco(mx - 7.5, H + 0.9, zf, mx + 7.5, H + 1.02, zf + 4.1, trim);
        c.addSign(mx, H - 0.65, zf + 4.07, 6.6, 1.2, c.signTex(w.name, w.sub, '#1272e0'), 0);
        kit.flag(k ? x1 : x0, zf + 0.6, k ? '#ff5d8f' : '#a45cff', 5, H + 1.4);
        // inside: a checked floor, a runner from the door, a blue band round the walls, a lit ceiling, two chandeliers
        W.deco(w.a, P, zb + t, w.b, P + 0.03, zf - t, c.M.checker);
        W.deco(mx - 2.2, P + 0.03, zb + 4, mx + 2.2, P + 0.06, zf - t, c.cmat('#d81f5f'));
        W.deco(mx - 1.8, P + 0.06, zb + 4.4, mx + 1.8, P + 0.08, zf - t, c.cmat('#ff4f8b'));
        for (const [y0, y1] of [[P, P + 1.2], [H - 1.6, H - 1.2]] as const) {
            W.deco(w.a, y0, zb + t, w.b, y1, zb + t + 0.04, trim);
            W.deco(w.a, y0, zf - t - 0.04, w.b, y1, zf - t, trim);
            if (k) W.deco(w.b - 0.04, y0, zb + t, w.b, y1, zf - t, trim); else W.deco(w.a, y0, zb + t, w.a + 0.04, y1, zf - t, trim);
        }
        W.deco(w.a, H - 0.06, zb + t, w.b, H, zf - t, glowM);
        for (const lz of [zb + 9, zb + 20]) {
            W.deco(mx - 0.06, H - 2.6, lz - 0.06, mx + 0.06, H, lz + 0.06, ink);
            W.deco(mx - 1.4, H - 3.2, lz - 1.4, mx + 1.4, H - 2.6, lz + 1.4, c.M.gold);
            W.deco(mx - 1, H - 3.6, lz - 1, mx + 1, H - 3.2, lz + 1, c.M.lamp);
        }
        // two benches facing the board at the back, and plants in the corners
        for (const lz of [zb + 11, zb + 16]) {
            kit.bench(mx, lz, Math.PI, P);
            W.solid(mx - 3, P, lz - 1.1, mx + 3, P + 1.6, lz + 1.1, null);
            c.addSeat(mx, P + 1.6, lz, Math.PI, 'Bench');
        }
        for (const [px, pz] of [[w.a + 1.2, zb + t + 1.2], [w.b - 1.2, zb + t + 1.2], [w.a + 1.2, zf - t - 1.2], [w.b - 1.2, zf - t - 1.2]] as const) {
            W.solid(px - 0.7, P, pz - 0.7, px + 0.7, P + 1.1, pz + 0.7, c.cmat('#d95a00'));
            kit.bush(px, pz, 1, null, rnd, P + 0.8);
        }
        // a lamp post at each front corner of the podium
        kit.lampPost(cx + side * (L.podium - 1.2), zf + 4.8, P);
        W.solid(cx + side * (L.podium - 1.2) - 0.4, P, zf + 4.4, cx + side * (L.podium - 1.2) + 0.4, P + 9, zf + 5.2, null);
    }

    // ---------- the middle: two piers, the arch between them, and the block over it ----------
    for (const side of [-1, 1]) {
        const p0 = side < 0 ? cx - L.pier : cx + L.arch, p1 = side < 0 ? cx - L.arch : cx + L.pier;
        // (a doorway through each pier, into its wing)
        W.solid(p0, P, zb, p1, CH, cz - 2.5, wallM);
        W.solid(p0, P, cz + 2.5, p1, CH, FB, wallM);
        W.solid(p0, P + 6.5, cz - 2.5, p1, CH, cz + 2.5, wallM);
        const inner = side < 0 ? p1 : p0;
        W.deco(inner - 0.12, P, cz - 2.9, inner + 0.12, P + 6.9, cz - 2.5, trimD);
        W.deco(inner - 0.12, P, cz + 2.5, inner + 0.12, P + 6.9, cz + 2.9, trimD);
        W.deco(inner - 0.12, P + 6.5, cz - 2.9, inner + 0.12, P + 6.9, cz + 2.9, trimD);
        c.addSign(inner - side * 0.14, P + 8, cz, 5.4, 1, c.signTex(side < 0 ? 'IDEA HALL' : 'NEWS & GAMES', side < 0 ? 'VOTE ON IDEAS' : 'NEWS · NEW GAMES', side < 0 ? '#6a2fd6' : '#d95a00'), side < 0 ? Math.PI / 2 : -Math.PI / 2);
        // banners down the front of each pier
        const bx = (p0 + p1) / 2;
        W.deco(bx - 0.9, P + 9.6, FB, bx + 0.9, P + 9.9, FB + 0.2, c.M.gold);
        W.deco(bx - 0.8, P + 2.6, FB, bx + 0.8, P + 9.6, FB + 0.1, c.cmat(side < 0 ? '#a45cff' : '#ff4f8b'));
        W.deco(bx - 0.5, P + 6.4, FB + 0.1, bx + 0.5, P + 7.4, FB + 0.14, c.M.gold);
        // a blue band at the foot of the piers, inside the arch
        W.deco(Math.min(inner, inner - side * 0.06), P, zb, Math.max(inner, inner - side * 0.06), P + 1, cz - 2.9, trim);
        W.deco(Math.min(inner, inner - side * 0.06), P, cz + 2.9, Math.max(inner, inner - side * 0.06), P + 1, FB, trim);
    }
    W.solid(cx - L.arch, PH, zb, cx + L.arch, CH, FB, wallM);
    W.deco(cx - L.arch, PH - 0.06, zb, cx + L.arch, PH, FB, glowM);
    for (const lz of [zb + 8, cz, zf - 2]) W.deco(cx - 0.7, PH - 1.4, lz - 0.7, cx + 0.7, PH - 0.06, lz + 0.7, c.M.lamp);
    // the arch's frame, a keystone, the big sign, a cornice and a pink roof
    for (const z of [FB, zb] as const) {
        const d = z === FB ? 1 : -1, z0 = Math.min(z, z + d * 0.2), z1 = Math.max(z, z + d * 0.2);
        for (const sx of [-1, 1]) W.deco(cx + sx * L.arch - 0.5, P, z0, cx + sx * L.arch + 0.5, PH, z1, trimD);
        W.deco(cx - L.arch - 0.5, PH - 0.2, z0, cx + L.arch + 0.5, PH + 0.8, z1, trimD);
        W.deco(cx - 0.8, PH - 0.4, Math.min(z, z + d * 0.3), cx + 0.8, PH + 1.2, Math.max(z, z + d * 0.3), c.M.gold);
    }
    W.deco(cx - L.pier, PH + 1.4, FB, cx + L.pier, PH + 4.6, FB + 0.04, ink);
    c.addSign(cx, PH + 3, FB + 0.1, 14.6, 2.7, c.signTex('COMMUNITY CENTER', 'IDEAS · VOTES · TOWN NEWS · NEW GAMES', '#1272e0'), 0);
    W.deco(cx - L.pier - 0.4, CH - 0.8, zb - 0.4, cx + L.pier + 0.4, CH, FB + 0.4, white);
    W.solid(cx - L.pier - 0.6, CH, zb - 0.6, cx + L.pier + 0.6, CH + 0.7, FB + 0.6, roofM);

    // ---------- the bell tower: a crest, open arches, a gold dome and a spire with a flag ----------
    {
        const r = 5, tz = cz + 2;
        W.solid(cx - r, CH + 0.7, tz - r, cx + r, TT, tz + r, wallM);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) W.deco(cx + sx * r - 0.4, CH + 0.7, tz + sz * r - 0.4, cx + sx * r + 0.4, TT, tz + sz * r + 0.4, trimD);
        W.deco(cx - r - 0.1, TT - 1, tz - r - 0.1, cx + r + 0.1, TT - 0.6, tz + r + 0.1, trim);
        // open-looking arches on the sides and the back, the crest on the front
        for (const sx of [-1, 1]) W.deco(Math.min(cx + sx * r, cx + sx * (r + 0.06)), CH + 2.6, tz - 1.6, Math.max(cx + sx * r, cx + sx * (r + 0.06)), CH + 7.4, tz + 1.6, ink);
        W.deco(cx - 1.6, CH + 2.6, tz - r - 0.06, cx + 1.6, CH + 7.4, tz - r, ink);
        c.addSign(cx, CH + 4.9, tz + r + 0.08, 6, 6, crestTex(), 0);
        W.solid(cx - r - 0.7, TT, tz - r - 0.7, cx + r + 0.7, TT + 0.7, tz + r + 0.7, white);
        const dome = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.SphereGeometry(r - 0.4, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)), c.M.gold));
        dome.position.set(cx, TT + 0.7, tz); dome.castShadow = true; dome.updateMatrix();
        const spire = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.ConeGeometry(0.7, 4, 10)), c.M.gold));
        spire.position.set(cx, TT + 0.7 + (r - 0.4) + 1.6, tz); spire.castShadow = true; spire.updateMatrix();
        W.solid(cx - 2, TT + 0.7, tz - 2, cx + 2, TT + 0.7 + (r - 0.4), tz + 2, null);
        kit.flag(cx, tz, '#ffc928', 4, TT + 0.7 + (r - 0.4) + 3);
    }

    // ---------- the suggestion box, in the arch by the Idea Hall's door ----------
    {
        const x0 = cx - L.arch, bz = zf - 3.5, f = x0 + 2;   // against the west pier, facing into the arch (+x)
        W.solid(x0 + 0.7, P, bz - 0.3, x0 + 1.3, P + 1.4, bz + 0.3, ink);
        W.solid(x0, P + 1.4, bz - 1.1, f, P + 3.2, bz + 1.1, c.cmat('#ffc928'));
        W.deco(x0 - 0.1, P + 3.2, bz - 1.25, f + 0.15, P + 3.55, bz + 1.25, c.cmat('#f08a00'));
        W.deco(f, P + 2.75, bz - 0.7, f + 0.06, P + 2.92, bz + 0.7, ink);           // the slot
        const card = tex(256, 96, (g) => {
            g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 96);
            g.fillStyle = '#1d2350'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 34px ${FONT}`; g.fillText('IDEAS', 128, 40);
            g.font = `700 20px ${FONT}`; g.fillText('drop them in!', 128, 74);
        });
        c.addSign(f + 0.08, P + 2.05, bz, 1.7, 0.64, card, Math.PI / 2);
        c.addSign(x0 + 0.14, P + 4.7, bz, 4.2, 0.8, c.signTex('SUGGESTION BOX', 'PRESS E · DROP IN AN IDEA', '#f08a00'), Math.PI / 2);
        c.addInteractable({ x: f + 1.2, y: P, z: bz, r: 3.6, h: 3.6, text: 'Drop an idea', obj: 'Suggestion Box', act: () => hooks.open('suggest') });
    }

    // ---------- the Idea Hall's board, at its back ----------
    {
        const w = wings[0]!, mx = (w.a + w.b) / 2, bw = 12, bh = 5.6, by = P + 5.4, bz = zb + t + 0.14;
        W.deco(mx - bw / 2 - 0.5, by - bh / 2 - 0.5, zb + t, mx + bw / 2 + 0.5, by + bh / 2 + 0.5, bz - 0.04, wood);
        W.deco(mx - bw / 2 - 0.7, by + bh / 2 + 0.5, zb + t, mx + bw / 2 + 0.7, by + bh / 2 + 0.8, bz + 0.1, c.M.gold);
        const board = tex(1024, 478, (g) => {
            cork(g, 1024, 478, 'VOTE ON IDEAS', 'PRESS E · THE TOWN\'S FAVOURITES RISE TO THE TOP', '#a45cff');
            const papers = ['#fff3a8', '#bdf0ff', '#ffd1e3', '#d4ffc2', '#ffe0b8', '#e6d4ff'];
            for (let i = 0; i < 6; i++) note(g, 40 + i * 162, 124 + (i % 2) * 22, 136, 136 + (i % 3) * 14, papers[i]!, (i % 2 ? 1 : -1) * (0.03 + (i % 3) * 0.02), 4, true);
            for (let i = 0; i < 4; i++) note(g, 120 + i * 220, 320, 120, 110, papers[(i + 3) % 6]!, (i % 2 ? -1 : 1) * 0.04, 3);
        });
        c.addSign(mx, by, bz, bw, bh, board, 0);
        c.addInteractable({ x: mx, y: P, z: zb + 5, r: 5.4, h: 3, text: 'Vote on ideas', obj: 'Idea Board', act: () => hooks.open('vote') });
    }

    // ---------- the News & Games Hall: the news board at its back, the newest games down its east wall ----------
    {
        const w = wings[1]!, mx = (w.a + w.b) / 2, bw = 12, bh = 5, by = P + 5.2, bz = zb + t + 0.14;
        W.deco(mx - bw / 2 - 0.5, by - bh / 2 - 0.5, zb + t, mx + bw / 2 + 0.5, by + bh / 2 + 0.5, bz - 0.04, wood);
        W.deco(mx - bw / 2 - 0.7, by + bh / 2 + 0.5, zb + t, mx + bw / 2 + 0.7, by + bh / 2 + 0.8, bz + 0.1, c.M.gold);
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
        c.addSign(mx, by, bz, bw, bh, board, 0);
        c.addInteractable({ x: mx, y: P, z: zb + 5, r: 5.4, h: 3, text: 'Read the news', obj: 'Town News', act: () => hooks.open('news') });
        const px = w.b - 0.14, py = P + 3.8, pw = 3.6, ph = 4.5;
        c.addSign(px, P + 8, cz, 8, 1.5, c.signTex('NEW GAMES', 'FRESH IN WOBBLE TOWN', '#d81f5f'), -Math.PI / 2);
        const list = hooks.posters.slice(0, 3);
        list.forEach((p, i) => {
            const pz = cz + (i - (list.length - 1) / 2) * 6;
            W.deco(px - 0.02, py - ph / 2 - 0.25, pz - pw / 2 - 0.25, w.b, py + ph / 2 + 0.25, pz + pw / 2 + 0.25, ink);
            c.addSign(px - 0.07, py, pz, pw, ph, posterTex(p), -Math.PI / 2);
            c.addInteractable({ x: w.b - 3.2, y: P, z: pz, r: 2.8, h: 3, text: 'Play', obj: p.name, act: () => hooks.play(p.id) });
        });
    }

    // ---------- flowers along the foot of the podium ----------
    const flowers = ['#ff6fa5', '#ffd84a', '#b06cff', '#ffffff'];
    for (const side of [-1, 1]) for (let i = 0; i < 6; i++) kit.bush(cx + side * (L.podium + 1.4), zb + 3 + i * 5.4, 0.9, flowers[i % 4]!, rnd, 0.25);
    kit.flush();
}
