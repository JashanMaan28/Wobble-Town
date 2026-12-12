// The Community Center: the town's civic hall, in the middle of the shop row on the pink promenade. A pillared
// portico under a pediment leads in from the promenade, and a dome on a ring of columns rises over everything else
// in the row. Inside is one great hall:
//   at the back, the idea board to vote on; on the west wall, the town news board; on the east wall, posters of the
//   newest games; and by the door, the suggestion box.
// Pressing E at each opens that part of the Community Center screen; a poster opens its game's lobby. The town only
// builds it: what each part does is passed in.

import * as THREE from 'three';
import { makeCanvas } from '../engine';
import { SPOTS } from './layout';
import { Kit, benchLayout } from './kit';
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
 * The hall's plan: its middle (x, z), half its width (x) and its back and front (z). It fills the shop row's two
 * middle slots (the shops either side end inside its side walls) and stands a little proud of the row at both ends.
 */
export const COMMUNITY_HALL = {
    x: SPOTS.community.x, z: SPOTS.community.z,
    half: 30.5, back: SPOTS.community.z - 19, front: SPOTS.community.z + 19,
    /** the top of the hall's floor and its portico, three steps up from the promenade (0.5) */
    floor: 1.7,
} as const;

/**
 * Where a hop to the Community Center should land: just inside the doors, on the floor, facing the idea board. The
 * floor is a solid box from the ground up, and a body put down inside a box never climbs out of it (it walks about
 * waist-deep in the floor), so anything that teleports here must use this height, not the promenade's.
 */
export const COMMUNITY_ARRIVAL = { x: COMMUNITY_HALL.x, y: COMMUNITY_HALL.floor, z: COMMUNITY_HALL.front - 5, yaw: Math.PI } as const;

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
/** the crest on the pediment: a gold ring and a star on stone */
function crestTex(): THREE.CanvasTexture {
    return tex(256, 256, (g) => {
        g.fillStyle = '#efeae1'; g.fillRect(0, 0, 256, 256);
        g.fillStyle = '#4a4641'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#d6b25e'; g.beginPath(); g.arc(128, 128, 114, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#efeae1'; g.beginPath(); g.arc(128, 128, 100, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#4a4641'; g.beginPath();
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 26 : 60; g.lineTo(128 + Math.cos(a) * r, 116 + Math.sin(a) * r); }
        g.closePath(); g.fill();
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 20px ${FONT}`; g.fillText('WOBBLE TOWN', 128, 190);
    });
}

export function buildCommunityCenter(c: TownBuildContext, hooks: CommunityHooks): void {
    const W = c.world, L = COMMUNITY_HALL, cx = L.x, cz = L.z, x0 = cx - L.half, x1 = cx + L.half, zb = L.back, zf = L.front;
    // the promenade's top; the hall's floor; its ceiling inside; the top of its walls
    const G = 0.5, P = L.floor, CEIL = P + 20, H = 34;
    const t = 0.8, ix0 = x0 + t, ix1 = x1 - t, izb = zb + t, izf = zf - t;   // the inside faces of the walls
    const DOOR = 4, DH = P + 11;                                             // half the front door, and its top
    // neutral stone: limestone walls, white columns and trim, grey stone at the foot, slate roofs, a pale dome
    const wallM = c.cmat('#ebe6dc', { map: c.tex.plaster, tile: 8 }), white = c.cmat('#f8f6f1'), stone = c.cmat('#cfc7b8', { rough: 0.9 });
    const stoneD = c.cmat('#a39b8e', { rough: 0.9 }), slate = c.cmat('#5f656c', { rough: 0.8 }), frame = c.cmat('#4a4641');
    const domeM = c.cmat('#f1eee8', { rough: 0.6 }), wood = c.cmat('#6b5440'), door = c.cmat('#3f342b');
    const glowM = c.cmat('#fff8ec', { emissive: '#fff4e2', ei: 0.35, noShadow: true });
    const kit = new Kit(c, c.M.lamp);
    let s = 91;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    /** a mesh at (x, y, z), turned ry about y then rz about its own z (meshes keep the matrix they are given) */
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0, rz = 0) => {
        const o = c.addMesh(new THREE.Mesh(c.lib.own(g), m));
        o.position.set(x, y, z); o.rotation.set(0, ry, rz, 'YXZ'); o.castShadow = true; o.receiveShadow = true;
        o.updateMatrix(); return o;
    };
    /** a round column from y0 to y1 with a square base and cap; solid if it is in reach */
    const column = (x: number, z: number, r: number, y0: number, y1: number, solid = true) => {
        mesh(new THREE.CylinderGeometry(r, r * 1.08, y1 - y0 - 1.6, 16), white, x, (y0 + y1) / 2, z);
        W.deco(x - r * 1.35, y0, z - r * 1.35, x + r * 1.35, y0 + 0.8, z + r * 1.35, stone);
        W.deco(x - r * 1.35, y1 - 0.8, z - r * 1.35, x + r * 1.35, y1, z + r * 1.35, white);
        if (solid) W.solid(x - r, y0, z - r, x + r, y1, z + r, null);
    };
    /** a tall window on a wall facing +z or -z (side), framed */
    const winZ = (z: number, side: number, xa: number, xb: number, y0: number, y1: number) => {
        const a = Math.min(z, z + side * 0.12), b = Math.max(z, z + side * 0.12), g0 = Math.min(z, z + side * 0.18), g1 = Math.max(z, z + side * 0.18);
        W.deco(xa - 0.35, y0 - 0.35, a, xb + 0.35, y1 + 0.35, b, frame);
        W.deco(xa, y0, g0, xb, y1, g1, c.M.window);
        W.deco(xa - 0.6, y0 - 0.9, Math.min(z, z + side * 0.4), xb + 0.6, y0 - 0.35, Math.max(z, z + side * 0.4), white);
    };

    // ---------- the floor, the walls and the front door ----------
    W.solid(x0, 0, zb, x1, P, zf, stone);
    W.solid(x0, P, zb, x1, H, izb, wallM);                     // back
    W.solid(x0, P, zb, ix0, H, zf, wallM);                     // west (the café is on the other side)
    W.solid(ix1, P, zb, x1, H, zf, wallM);                     // east (the arcade)
    W.solid(x0, P, izf, cx - DOOR, H, zf, wallM);              // front, either side of the door and over it
    W.solid(cx + DOOR, P, izf, x1, H, zf, wallM);
    W.solid(cx - DOOR, DH, izf, cx + DOOR, H, zf, wallM);
    // the doorway: a stone surround, its doors folded open, and a fanlight
    for (const sx of [-1, 1]) {
        W.deco(cx + sx * DOOR - 0.6, P, zf, cx + sx * DOOR + 0.6, DH + 0.6, zf + 0.25, stoneD);
        W.solid(cx + sx * (DOOR - 0.3) - 0.15, P, izf - 3.6, cx + sx * (DOOR - 0.3) + 0.15, DH - 0.4, izf, door);
    }
    W.deco(cx - DOOR - 0.6, DH, zf, cx + DOOR + 0.6, DH + 0.8, zf + 0.25, stoneD);
    W.deco(cx - DOOR + 0.6, DH - 2.4, izf - 0.06, cx + DOOR - 0.6, DH - 0.3, zf + 0.06, c.M.window);
    // outside: a grey plinth, pilasters, tall windows, a white cornice, a slate roof and a parapet
    W.deco(x0 - 0.1, G, zf, x1 + 0.1, P + 1.2, zf + 0.15, stoneD);
    W.deco(x0 - 0.1, G, zb - 0.15, x1 + 0.1, P + 1.2, zb, stoneD);
    for (const px of [x0 + 0.6, x1 - 0.6, cx - 19.6, cx + 19.6]) W.deco(px - 0.9, P + 1.2, zf, px + 0.9, H - 2, zf + 0.35, white);
    for (const sx of [-1, 1]) {
        const wx = cx + sx * 25;
        winZ(zf, 1, wx - 2, wx + 2, P + 4, P + 16);
        winZ(zf, 1, wx - 2, wx + 2, P + 21, P + 28);
        winZ(izf, -1, wx - 2, wx + 2, P + 4, P + 16);
        for (const bx of [cx + sx * 9, cx + sx * 22]) { winZ(zb, -1, bx - 2, bx + 2, P + 4, P + 16); winZ(zb, -1, bx - 2, bx + 2, P + 21, P + 28); }
    }
    for (const bx of [cx - 22, cx + 22]) winZ(izb, 1, bx - 2, bx + 2, P + 4, P + 16);
    W.deco(x0 - 0.6, H - 1.6, zf, x1 + 0.6, H, zf + 0.7, white);
    W.deco(x0 - 0.6, H - 1.6, zb - 0.7, x1 + 0.6, H, zb, white);
    W.deco(x0 - 0.6, H - 1.6, zb - 0.7, x0, H, zf + 0.7, white);
    W.deco(x1, H - 1.6, zb - 0.7, x1 + 0.6, H, zf + 0.7, white);
    W.deco(x0 - 0.6, H - 2.4, zf, x1 + 0.6, H - 2.1, zf + 0.5, stoneD);
    W.solid(x0, H, zb, x1, H + 0.5, zf, slate);
    W.solid(x0 - 0.3, H + 0.5, zf - 0.8, x1 + 0.3, H + 2, zf + 0.3, white);
    W.solid(x0 - 0.3, H + 0.5, zb - 0.3, x1 + 0.3, H + 2, zb + 0.8, white);
    W.solid(x0 - 0.3, H + 0.5, zb, x0 + 0.8, H + 2, zf, white);
    W.solid(x1 - 0.8, H + 0.5, zb, x1 + 0.3, H + 2, zf, white);

    // ---------- the portico: steps up from the promenade, six columns, a named beam and a pediment ----------
    const PW = 19, PZ = zf + 9, ENT = P + 18;
    W.solid(cx - PW, 0, zf, cx + PW, P, PZ, stone);
    W.solid(cx - PW - 2, 0, PZ, cx + PW + 2, P - 0.4, PZ + 1.2, stone);
    W.solid(cx - PW - 2, 0, PZ + 1.2, cx + PW + 2, P - 0.8, PZ + 2.4, stone);
    for (const [y, z] of [[P, PZ], [P - 0.4, PZ + 1.2], [P - 0.8, PZ + 2.4]] as const) W.deco(cx - (z === PZ ? PW : PW + 2) - 0.04, y - 0.1, z - 0.04, cx + (z === PZ ? PW : PW + 2) + 0.04, y + 0.02, z + 0.04, white);
    for (const u of [-16.5, -10.5, -4.5, 4.5, 10.5, 16.5]) column(cx + u, PZ - 2.2, 1.1, P, ENT);
    for (const u of [-16.5, 16.5]) column(cx + u, zf + 1.6, 1.1, P, ENT);
    W.solid(cx - PW + 0.4, ENT, zf, cx + PW - 0.4, ENT + 3, PZ - 0.6, white);
    W.deco(cx - PW + 0.2, ENT + 2.6, zf, cx + PW - 0.2, ENT + 3.2, PZ - 0.4, white);
    W.deco(cx - PW + 0.4, ENT - 0.06, zf, cx + PW - 0.4, ENT, PZ - 0.6, glowM);
    c.addSign(cx, ENT + 1.45, PZ - 0.55, 26, 2.4, c.signTex('COMMUNITY CENTER', 'IDEAS · VOTES · TOWN NEWS · NEW GAMES', '#efeae1', '#3b3a36'), 0);
    {
        const tri = (w: number, h: number) => { const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(0, h); sh.closePath(); return sh; };
        mesh(new THREE.ExtrudeGeometry(tri(2 * PW + 1.6, 9.2), { depth: PZ - zf + 0.2, bevelEnabled: false }), slate, cx, ENT + 3.2, zf - 0.2);
        mesh(new THREE.ExtrudeGeometry(tri(2 * PW - 1, 7.6), { depth: PZ - zf - 0.1, bevelEnabled: false }), white, cx, ENT + 3.2, zf - 0.4);
        c.addSign(cx, ENT + 6.1, PZ - 0.42, 5, 5, crestTex(), 0);
        W.solid(cx - PW, ENT + 3.2, zf, cx + PW, ENT + 8, PZ - 0.6, null);
    }
    // lamps either side of the steps
    for (const sx of [-1, 1]) { const lx = cx + sx * (PW + 4); W.solid(lx - 0.4, G, PZ + 1 - 0.4, lx + 0.4, G + 9, PZ + 1 + 0.4, null); kit.lampPost(lx, PZ + 1, G); }

    // ---------- the dome: a drum ringed with columns, a pale dome, a lantern and a gold finial ----------
    {
        const dz = cz - 2, R = 10, D0 = H + 0.5, D1 = D0 + 8;
        mesh(new THREE.CylinderGeometry(R + 1.4, R + 1.6, 1.2, 40), stone, cx, D0 + 0.6, dz);
        mesh(new THREE.CylinderGeometry(R, R, D1 - D0, 40), wallM, cx, (D0 + D1) / 2, dz);
        for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2, px = cx + Math.cos(a) * (R + 0.7), pz = dz + Math.sin(a) * (R + 0.7);
            mesh(new THREE.CylinderGeometry(0.45, 0.5, D1 - D0 - 1.2, 10), white, px, (D0 + 1.2 + D1) / 2, pz);
            const wa = a + Math.PI / 16, wx = cx + Math.cos(wa) * (R + 0.02), wz = dz + Math.sin(wa) * (R + 0.02);
            mesh(new THREE.BoxGeometry(0.1, 4.4, 2), frame, wx, D0 + 4.4, wz, -wa);
        }
        mesh(new THREE.CylinderGeometry(R + 1.6, R + 1.4, 1.2, 40), white, cx, D1 + 0.6, dz);
        mesh(new THREE.SphereGeometry(R, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), domeM, cx, D1 + 1.2, dz);
        // ribs: quarter rings from the rim to the top (a torus arc lies in its xy plane, from +x up to +y)
        for (let i = 0; i < 12; i++) mesh(new THREE.TorusGeometry(R + 0.05, 0.16, 6, 24, Math.PI / 2), white, cx, D1 + 1.2, dz, (i / 12) * Math.PI * 2);
        const LT = D1 + 1.2 + R - 0.4;
        mesh(new THREE.CylinderGeometry(2.2, 2.2, 3.4, 16), white, cx, LT + 1.7, dz);
        for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; mesh(new THREE.BoxGeometry(0.5, 2.4, 0.5), frame, cx + Math.cos(a) * 2.25, LT + 1.7, dz + Math.sin(a) * 2.25); }
        mesh(new THREE.SphereGeometry(2.4, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), domeM, cx, LT + 3.4, dz);
        mesh(new THREE.ConeGeometry(0.45, 4, 10), c.M.gold, cx, LT + 3.4 + 2.4 + 1.8, dz);
        mesh(new THREE.SphereGeometry(0.6, 12, 8), c.M.gold, cx, LT + 3.4 + 2.2, dz);
        W.solid(cx - R - 1.6, D0, dz - R - 1.6, cx + R + 1.6, D1 + 1.2, dz + R + 1.6, null);
        W.solid(cx - R * 0.7, D1 + 1.2, dz - R * 0.7, cx + R * 0.7, D1 + 1.2 + R * 0.75, dz + R * 0.7, null);
    }

    // ---------- inside: a pale tiled floor, a runner, columns, a lit ceiling, chandeliers ----------
    W.deco(ix0, P, izb, ix1, P + 0.03, izf, c.M.tile);
    W.deco(cx - 3, P + 0.03, izb + 5, cx + 3, P + 0.06, izf, c.cmat('#7d6f62'));
    W.deco(cx - 2.4, P + 0.06, izb + 5.4, cx + 2.4, P + 0.08, izf, c.cmat('#9b8b7a'));
    for (const [y0, y1] of [[P, P + 1.4], [CEIL - 1.8, CEIL - 1.3]] as const) {
        W.deco(ix0, y0, izb, ix1, y1, izb + 0.05, stone);
        W.deco(ix0, y0, izf - 0.05, ix1, y1, izf, stone);
        W.deco(ix0, y0, izb, ix0 + 0.05, y1, izf, stone);
        W.deco(ix1 - 0.05, y0, izb, ix1, y1, izf, stone);
    }
    W.solid(ix0, CEIL, izb, ix1, CEIL + 0.6, izf, wallM);
    W.deco(ix0, CEIL - 0.06, izb, ix1, CEIL, izf, glowM);
    for (const u of [-13, 13]) for (const z of [cz - 10, cz, cz + 10]) column(cx + u, z, 0.9, P, CEIL);
    for (const [lx, lz] of [[cx, cz - 9], [cx, cz + 5], [cx - 21, cz - 2], [cx + 21, cz - 2]] as const) {
        W.deco(lx - 0.06, CEIL - 5, lz - 0.06, lx + 0.06, CEIL, lz + 0.06, frame);
        W.deco(lx - 1.8, CEIL - 5.6, lz - 1.8, lx + 1.8, CEIL - 5, lz + 1.8, c.M.gold);
        W.deco(lx - 1.3, CEIL - 6.1, lz - 1.3, lx + 1.3, CEIL - 5.6, lz + 1.3, c.M.lamp);
    }
    // benches in two blocks facing the idea board, and potted plants in the corners
    function placeBench(left: number, depth: number, floor: number) {
        const { boxes, seat } = benchLayout(left, depth, Math.PI, floor);
        for (const box of boxes) W.solid(box.x0, box.y0, box.z0, box.x1, box.y1, box.z1, null, box.cam === false ? { cam: false } : undefined);
        kit.bench(left, depth, seat.yaw, floor);
        c.addSeat(seat.x, seat.y, seat.z, seat.yaw, 'Bench');
    }
    for (const u of [-7.5, 7.5]) for (const lz of [cz - 6, cz - 1, cz + 4]) {
        placeBench(cx + u, lz, P);
    }
    for (const [px, pz] of [[ix0 + 1.4, izb + 1.4], [ix1 - 1.4, izb + 1.4], [ix0 + 1.4, izf - 1.4], [ix1 - 1.4, izf - 1.4]] as const) {
        W.solid(px - 0.8, P, pz - 0.8, px + 0.8, P + 1.2, pz + 0.8, stoneD);
        // the bush over it is solid too, or the pot (one step high) would be a step up into the leaves
        W.solid(px - 0.8, P + 1.2, pz - 0.8, px + 0.8, P + 3.2, pz + 0.8, null);
        kit.bush(px, pz, 1.1, null, rnd, P + 0.9);
    }

    // ---------- the idea board, at the back ----------
    {
        const bw = 16, bh = 7.5, by = P + 7, bz = izb + 0.14;
        W.deco(cx - bw / 2 - 0.6, by - bh / 2 - 0.6, izb, cx + bw / 2 + 0.6, by + bh / 2 + 0.6, bz - 0.04, wood);
        W.deco(cx - bw / 2 - 0.8, by + bh / 2 + 0.6, izb, cx + bw / 2 + 0.8, by + bh / 2 + 0.9, bz + 0.12, c.M.gold);
        const board = tex(1024, 480, (g) => {
            cork(g, 1024, 480, 'VOTE ON IDEAS', 'PRESS E · THE TOWN\'S FAVOURITES RISE TO THE TOP', '#6a5d50');
            const papers = ['#fff3a8', '#bdf0ff', '#ffd1e3', '#d4ffc2', '#ffe0b8', '#e6d4ff'];
            for (let i = 0; i < 6; i++) note(g, 40 + i * 162, 124 + (i % 2) * 22, 136, 136 + (i % 3) * 14, papers[i]!, (i % 2 ? 1 : -1) * (0.03 + (i % 3) * 0.02), 4, true);
            for (let i = 0; i < 4; i++) note(g, 120 + i * 220, 320, 120, 110, papers[(i + 3) % 6]!, (i % 2 ? -1 : 1) * 0.04, 3);
        });
        c.addSign(cx, by, bz, bw, bh, board, 0);
        c.addInteractable({ x: cx, y: P, z: izb + 6, r: 6, h: 3, text: 'Vote on ideas', obj: 'Idea Board', act: () => hooks.open('vote') });
    }

    // ---------- the town news board, on the west wall ----------
    {
        const bw = 12, bh = 5.6, by = P + 6.4, bx = ix0 + 0.14, bzc = cz - 2;
        W.deco(ix0, by - bh / 2 - 0.5, bzc - bw / 2 - 0.5, bx - 0.04, by + bh / 2 + 0.5, bzc + bw / 2 + 0.5, wood);
        W.deco(ix0, by + bh / 2 + 0.5, bzc - bw / 2 - 0.7, bx + 0.12, by + bh / 2 + 0.8, bzc + bw / 2 + 0.7, c.M.gold);
        const board = tex(1024, 478, (g) => {
            cork(g, 1024, 478, 'TOWN NEWS', 'PRESS E · EVENTS, NEWS AND ADS', '#6a5d50');
            const cols = ['#35b4ff', '#ff4f8b', '#58d93f', '#ffc928'];
            for (let i = 0; i < 4; i++) {
                g.save(); g.translate(60 + i * 240 + 100, 290); g.rotate((i % 2 ? 1 : -1) * 0.035);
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
        c.addSign(bx, by, bzc, bw, bh, board, Math.PI / 2);
        c.addInteractable({ x: ix0 + 4.2, y: P, z: bzc, r: 5.4, h: 3, text: 'Read the news', obj: 'Town News', act: () => hooks.open('news') });
    }

    // ---------- the newest games, on the east wall ----------
    {
        const px = ix1 - 0.14, py = P + 4, pw = 3.8, ph = 4.75, list = hooks.posters.slice(0, 3);
        c.addSign(px, P + 9.4, cz - 2, 9, 1.7, c.signTex('NEW GAMES', 'FRESH IN WOBBLE TOWN', '#4a4641'), -Math.PI / 2);
        list.forEach((p, i) => {
            const pz = cz - 2 + (i - (list.length - 1) / 2) * 6;
            W.deco(px + 0.02, py - ph / 2 - 0.3, pz - pw / 2 - 0.3, ix1, py + ph / 2 + 0.3, pz + pw / 2 + 0.3, frame);
            c.addSign(px - 0.05, py, pz, pw, ph, posterTex(p), -Math.PI / 2);
            c.addInteractable({ x: ix1 - 3.4, y: P, z: pz, r: 2.8, h: 3, text: 'Play', obj: p.name, act: () => hooks.play(p.id) });
        });
    }

    // ---------- the suggestion box, just inside the door on the left ----------
    {
        const bx1 = cx - 8, bx0 = bx1 - 2, bz = izf - 5;   // its front faces the aisle (+x)
        W.solid(bx0 + 0.7, P, bz - 0.3, bx0 + 1.3, P + 1.4, bz + 0.3, frame);
        W.solid(bx0, P + 1.4, bz - 1.1, bx1, P + 3.2, bz + 1.1, wood);
        W.deco(bx0 - 0.1, P + 3.2, bz - 1.25, bx1 + 0.15, P + 3.55, bz + 1.25, c.M.gold);
        W.deco(bx1, P + 2.75, bz - 0.7, bx1 + 0.06, P + 2.92, bz + 0.7, frame);          // the slot
        const card = tex(256, 96, (g) => {
            g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 96);
            g.fillStyle = '#3b3a36'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 34px ${FONT}`; g.fillText('IDEAS', 128, 40);
            g.font = `700 20px ${FONT}`; g.fillText('drop them in!', 128, 74);
        });
        c.addSign(bx1 + 0.08, P + 2.05, bz, 1.7, 0.64, card, Math.PI / 2);
        c.addSign(bx0 + 1, P + 4.8, bz, 4.2, 0.8, c.signTex('SUGGESTION BOX', 'PRESS E · DROP IN AN IDEA', '#6a5d50'), Math.PI / 2);
        c.addInteractable({ x: bx1 + 1.4, y: P, z: bz, r: 3.4, h: 3.6, text: 'Drop an idea', obj: 'Suggestion Box', act: () => hooks.open('suggest') });
    }

    // ---------- the forecourt on the promenade: benches and planters either side of the steps (the row's lamps stand by them) ----------
    for (const sx of [-1, 1]) {
        const bx = cx + sx * 14;
        placeBench(bx, 5, G);
        const px = cx + sx * 26;
        W.solid(px - 2.5, G, 6, px + 2.5, G + 1.5, 11, stone);
        kit.bush(px, 8.5, 1.4, null, rnd, G + 1.2);
    }
    kit.flush();
}
