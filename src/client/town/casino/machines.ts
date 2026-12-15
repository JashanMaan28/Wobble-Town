// The casino's machines in 3D: two islands of slot machines (back to back, each with a lit screen showing its reels,
// a topper sign with a dome light, a spin button and a lever), and the two Plinko cabinets by the cashier with balls
// bouncing down their pegs, and the two Mines cabinets by the doors, their 5 by 5 screens turning up gems. E in front of one opens its screen (state/casino.ts; the UI draws it). Every machine's
// screen idles through spins on its own; the one you play shows your reels.

import * as THREE from 'three';
import type { TownBuildContext } from '../build';
import type { TownScene } from '../town';
import type { StdMat } from '../../engine/materials';
import { casinoStore, openCasino } from '../../state/casino';
import { drawSym } from '../../casino/art';
import { SLOT_THEMES, STRIP_LEN, symAt } from '../../../shared/casino/slots';
import { BINS, ROWS } from '../../../shared/casino/plinko';
import { SIDE as MSIDE, TILES as MTILES } from '../../../shared/casino/mines';
import { CASINO, MINES_AT, PLINKO_AT, SLOT_D, SLOT_ISLANDS, SLOT_STAND, SLOT_XS, SLOTS, ZONES } from './layout';

export interface MachineKit {
    mesh(g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, shadow?: boolean): THREE.Mesh;
    bulbs(pts: THREE.Vector3[], col?: string, r?: number, gap?: number): void;
    basic(col: THREE.Color | string, o?: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial;
    gold: StdMat; wood: StdMat; marble: StdMat;
    own<T extends { dispose(): void }>(x: T): T;
}

interface Screen {
    ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture;
    /** where each reel shows now (fractional while spinning) */
    pos: number[];
    /** where each reel stops, and when (s from now) */
    to: number[]; left: number[];
    idle: number;
    /** its dome light: which instance of the domes, and its colour */
    dome: number; domeCol: THREE.Color;
    /** how bright the dome is drawn now */
    lit?: number;
}

interface Ball { m: THREE.Mesh; path: number[]; t: number }

export interface MachinesLive {
    update(dt: number, t: number, near: boolean): void;
}

const THEMES = SLOT_THEMES;

const SCREEN_W = 256, SCREEN_H = 192, SYM = 64;
let symSheet: HTMLCanvasElement | null = null;
/** every symbol drawn once, side by side, to copy onto the screens */
function sheet(): HTMLCanvasElement {
    if (symSheet) return symSheet;
    const c = document.createElement('canvas'); c.width = SYM * STRIP_LEN; c.height = SYM;
    const g = c.getContext('2d')!;
    for (let i = 0; i < STRIP_LEN; i++) { g.save(); g.translate(i * SYM, 0); drawSym(g, symAt(i, 0), SYM); g.restore(); }
    return symSheet = c;
}

function drawScreen(s: Screen, title: string, col: string): void {
    const g = s.ctx, W = SCREEN_W, H = SCREEN_H, rw = 74, x0 = (W - rw * 3) / 2 - 4, sh = sheet();
    g.fillStyle = '#14081c'; g.fillRect(0, 0, W, H);
    g.fillStyle = col; g.font = '22px "Lilita One", "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(title, W / 2, 16);
    for (let r = 0; r < 3; r++) {
        const x = x0 + r * (rw + 4);
        g.fillStyle = '#fffaf0'; g.fillRect(x, 30, rw, H - 40);
        g.save(); g.beginPath(); g.rect(x, 30, rw, H - 40); g.clip();
        const p = s.pos[r]!, base = Math.floor(p), frac = p - base, cy = 30 + (H - 40) / 2;
        for (let k = -2; k <= 2; k++) {
            const idx = ((base + k) % STRIP_LEN + STRIP_LEN) % STRIP_LEN, y = cy + (k - frac) * 50 - 25;
            g.drawImage(sh, idx * SYM, 0, SYM, SYM, x + (rw - 50) / 2, y, 50, 50);
        }
        g.restore();
    }
    // the pay line
    g.strokeStyle = 'rgba(255, 60, 80, 0.85)'; g.lineWidth = 3; g.beginPath(); g.moveTo(x0 - 4, 30 + (H - 40) / 2); g.lineTo(x0 + rw * 3 + 12, 30 + (H - 40) / 2); g.stroke();
    s.tex.needsUpdate = true;
}

export function buildMachines(c: TownBuildContext, _town: TownScene, k: MachineKit): MachinesLive {
    const W = c.world, solid = W.solid.bind(W), deco = W.deco.bind(W), cmat = c.cmat, F = CASINO.floor;
    const lacquer = cmat('#2a0a14', { rough: 0.35, metal: 0.2, noShadow: true }), chrome = cmat('#d9dde6', { rough: 0.2, metal: 0.85, noShadow: true });
    const screens: Screen[] = [];

    // ---------- the slot islands ----------
    for (const zc of SLOT_ISLANDS) {
        const xa = SLOT_XS[0] - 2.2, xb = SLOT_XS[SLOT_XS.length - 1] + 2.2;
        // the spine between the two rows, a gold rail on top, and a sign each way
        solid(xa, F, zc - 0.25, xb, F + 9.6, zc + 0.25, lacquer);
        deco(xa - 0.1, F + 9.6, zc - 0.45, xb + 0.1, F + 10, zc + 0.45, k.gold);
        k.bulbs([...Array.from({ length: Math.round((xb - xa) / 1.1) }, (_, i) => new THREE.Vector3(xa + 0.5 + i * 1.1, F + 10.25, zc))], '#fff1c4', 0.9, 3);
        // end caps
        for (const x of [xa - 0.6, xb + 0.6]) { solid(x - 0.6, F, zc - SLOT_D - 0.2, x + 0.6, F + 8, zc + SLOT_D + 0.2, lacquer); deco(x - 0.7, F + 8, zc - SLOT_D - 0.3, x + 0.7, F + 8.4, zc + SLOT_D + 0.3, k.gold); }
    }
    // the parts every machine has (buttons, dome, lever, stool, the topper sign) are one instanced mesh each, so 28
    // machines cost a handful of draw calls; only the screens, which each show their own reels, are a mesh apiece
    type Part = { geo: THREE.BufferGeometry; mat: THREE.Material; m: THREE.Matrix4[]; c?: THREE.Color[] };
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material): Part => ({ geo: k.own(geo), mat, m: [] });
    const at = (P: Part, x: number, y: number, z: number, rotY = 0, col?: THREE.Color) => {
        P.m.push(new THREE.Matrix4().makeRotationY(rotY).setPosition(x, y, z));
        if (col) (P.c ??= []).push(col);
    };
    const white = () => k.basic('#ffffff');
    const spinBtn = part(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 14), k.basic(new THREE.Color('#ff2848').multiplyScalar(2)));
    const smallBtn = part(new THREE.BoxGeometry(0.42, 0.1, 0.3), white());
    const domeP = part(new THREE.SphereGeometry(0.45, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), white());
    const leverP = part(new THREE.CylinderGeometry(0.07, 0.07, 1.6, 6), chrome);
    const knobP = part(new THREE.SphereGeometry(0.22, 10, 8), k.basic(new THREE.Color('#ff2848').multiplyScalar(1.8)));
    const poleP = part(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6), chrome);
    const seatP = part(new THREE.CylinderGeometry(0.62, 0.55, 0.32, 14), cmat('#a3132f', { rough: 0.6, noShadow: true }));
    // one topper sign per theme, drawn once
    const toppers = THEMES.map((th) => {
        const top = document.createElement('canvas'); top.width = 256; top.height = 64;
        const tg = top.getContext('2d')!;
        tg.fillStyle = '#14081c'; tg.fillRect(0, 0, 256, 64); tg.strokeStyle = th.col; tg.lineWidth = 6; tg.strokeRect(4, 4, 248, 56);
        tg.fillStyle = th.col; tg.font = '30px "Lilita One", "Segoe UI", Arial, sans-serif'; tg.textAlign = 'center'; tg.textBaseline = 'middle'; tg.fillText(th.name, 128, 34);
        const ttex = k.own(new THREE.CanvasTexture(top)); ttex.colorSpace = THREE.SRGBColorSpace;
        return part(new THREE.PlaneGeometry(2.8, 0.7), k.basic(new THREE.Color('#ffffff').multiplyScalar(1.5), { map: ttex }));
    });
    const screenGeo = k.own(new THREE.PlaneGeometry(2.5, 1.875));
    for (const S of SLOTS) {
        const { x, face, i } = S, zb = S.z - face * SLOT_D, zf = S.z, th = THEMES[i % THEMES.length]!;
        const z = (a: number) => zb + face * a;   // a = distance from the spine toward the front
        const lo = (a: number, b: number) => Math.min(z(a), z(b)), hi = (a: number, b: number) => Math.max(z(a), z(b));
        const rot = face > 0 ? 0 : Math.PI;
        // the base and the body
        solid(x - 1.45, F, lo(0, 1.5), x + 1.45, F + 2.7, hi(0, 1.5), lacquer);
        solid(x - 1.45, F + 2.7, lo(0, 1.0), x + 1.45, F + 8, hi(0, 1.0), lacquer);
        deco(x - 1.5, F, lo(1.45, 1.55), x + 1.5, F + 0.35, hi(1.45, 1.55), k.gold);
        deco(x - 1.55, F + 2.7, lo(0, 1.6), x + 1.55, F + 2.95, hi(0, 1.6), chrome);
        // side trims
        for (const sx of [-1.5, 1.5]) deco(x + sx - 0.06, F + 2.95, lo(0, 1.05), x + sx + 0.06, F + 8, hi(0, 1.05), k.gold);
        // the screen
        const cv = document.createElement('canvas'); cv.width = SCREEN_W; cv.height = SCREEN_H;
        const tex = k.own(new THREE.CanvasTexture(cv)); tex.colorSpace = THREE.SRGBColorSpace;
        const scr = k.mesh(screenGeo, k.basic(new THREE.Color('#ffffff').multiplyScalar(1.05), { map: tex }), x, F + 5.2, z(1.03));
        scr.rotation.y = rot;
        // buttons on the ledge: a big spin button and two small ones in the machine's colour
        at(spinBtn, x + 0.7 * face, F + 3.0, z(1.3));
        for (const dx of [-0.8, -0.2]) at(smallBtn, x + dx * face, F + 3.0, z(1.3), 0, new THREE.Color(th.col).multiplyScalar(1.6));
        // the topper and a dome light on top
        at(toppers[i % THEMES.length]!, x, F + 7.4, z(1.04), rot);
        const domeCol = new THREE.Color(th.col).multiplyScalar(2.2), dome = domeP.m.length;
        at(domeP, x, F + 8, z(0.5), 0, domeCol.clone());
        // a lever on the right-hand side (as you face it)
        const lx = x + face * 1.62;
        at(leverP, lx, F + 4.6, z(0.6)); at(knobP, lx, F + 5.45, z(0.6));
        // a stool in front (you can walk through it)
        const sz = z(1.5 + SLOT_STAND * 0.55);
        at(poleP, x, F + 0.8, sz); at(seatP, x, F + 1.75, sz);
        const s: Screen = {
            ctx: cv.getContext('2d')!, tex, pos: [0, 1, 2].map(() => Math.floor(Math.random() * STRIP_LEN)), to: [0, 0, 0], left: [0, 0, 0],
            idle: 2 + Math.random() * 14, dome, domeCol,
        };
        s.to = s.pos.slice();
        drawScreen(s, th.name, th.col);
        screens.push(s);
        c.addInteractable({ x, y: F, z: zf + face * SLOT_STAND, r: 2.1, h: 4, text: 'Play slots', obj: `${th.name} · Wobble Slots`, act: () => openCasino({ k: 'slots', i }) });
    }
    const inst = (P: Part): THREE.InstancedMesh | null => {
        if (!P.m.length) return null;
        const im = new THREE.InstancedMesh(P.geo, P.mat, P.m.length);
        P.m.forEach((m, n) => im.setMatrixAt(n, m));
        P.c?.forEach((col, n) => im.setColorAt(n, col));
        im.computeBoundingSphere(); im.receiveShadow = true;
        c.addMesh(im);
        return im;
    };
    for (const P of [spinBtn, smallBtn, leverP, knobP, poleP, seatP, ...toppers]) inst(P);
    const domes = inst(domeP)!;

    // ---------- the Plinko cabinets ----------
    const balls: Ball[] = [];
    const pegGeo = k.own(new THREE.SphereGeometry(0.13, 8, 6)), ballGeo = k.own(new THREE.SphereGeometry(0.24, 12, 8));
    const ballMat = k.basic(new THREE.Color('#ff4fd8').multiplyScalar(2));
    const boards: { x: number; z: number }[] = [];
    PLINKO_AT.forEach((P, i) => {
        const { x, z } = P, bw = 7.6, y0 = F + 3, y1 = F + 15;
        solid(x - bw / 2 - 0.5, F, z - 1.2, x + bw / 2 + 0.5, F + 3, z + 1.4, lacquer);
        solid(x - bw / 2 - 0.5, F + 3, z - 1.2, x + bw / 2 + 0.5, y1 + 1, z + 0.2, null);
        deco(x - bw / 2 - 0.5, F + 3, z - 1.2, x + bw / 2 + 0.5, y1 + 1, z - 0.1, cmat('#101a4a', { rough: 0.6, noShadow: true }));
        // the gold posts stand a little proud of the cabinet's sides and back, so their faces aren't on its faces
        for (const sx of [-1, 1]) deco(x + sx * (bw / 2 + 0.3) - 0.3, F, z - 1.3, x + sx * (bw / 2 + 0.3) + 0.3, y1 + 1.2, z + 0.45, k.gold);
        deco(x - bw / 2 - 0.5, y1 + 1, z - 1.2, x + bw / 2 + 0.5, y1 + 1.4, z + 0.45, k.gold);
        // pegs: a triangle, ROWS rows
        const pts: THREE.Vector3[] = [], dx = bw / (ROWS + 2), dy = (y1 - y0 - 2.4) / ROWS;
        for (let r = 0; r < ROWS; r++) for (let j = 0; j <= r + 2; j++) pts.push(new THREE.Vector3(x + (j - (r + 2) / 2) * dx, y1 - 0.6 - r * dy, z + 0.1));
        const pegs = new THREE.InstancedMesh(pegGeo, k.basic(new THREE.Color('#ffffff').multiplyScalar(1.6)), pts.length), mx = new THREE.Matrix4();
        pts.forEach((p, n) => { mx.makeTranslation(p.x, p.y, p.z); pegs.setMatrixAt(n, mx); });
        c.addMesh(pegs);
        // the bins along the bottom with what they pay (Spicy)
        const bc = document.createElement('canvas'); bc.width = 512; bc.height = 48;
        const bg = bc.getContext('2d')!, mults = BINS.mid, n = mults.length;
        for (let b = 0; b < n; b++) {
            const m = mults[b]!, hot = m >= 10 ? '#ff3b5c' : m >= 2 ? '#ff9a3c' : m >= 1 ? '#ffd24a' : '#5fd0ff';
            bg.fillStyle = hot; bg.fillRect(b * 512 / n + 2, 2, 512 / n - 4, 44);
            bg.fillStyle = '#1d2350'; bg.font = '17px "Lilita One", "Segoe UI", Arial, sans-serif'; bg.textAlign = 'center'; bg.textBaseline = 'middle'; bg.fillText(`${m}x`, (b + 0.5) * 512 / n, 25);
        }
        const btex = k.own(new THREE.CanvasTexture(bc)); btex.colorSpace = THREE.SRGBColorSpace;
        k.mesh(new THREE.PlaneGeometry(dx * n, 0.9), k.basic(new THREE.Color('#ffffff').multiplyScalar(1.4), { map: btex }), x, y0 + 0.9, z + 0.1);
        // the name on top
        const nc = document.createElement('canvas'); nc.width = 512; nc.height = 96;
        const ng = nc.getContext('2d')!;
        ng.fillStyle = '#ff4fd8'; ng.shadowColor = '#ff4fd8'; ng.shadowBlur = 18; ng.font = '64px "Lilita One", "Segoe UI", Arial, sans-serif'; ng.textAlign = 'center'; ng.textBaseline = 'middle'; ng.fillText('PLINKO', 256, 50);
        const ntex = k.own(new THREE.CanvasTexture(nc)); ntex.colorSpace = THREE.SRGBColorSpace;
        k.mesh(new THREE.PlaneGeometry(6.4, 1.2), k.basic(new THREE.Color('#ffffff').multiplyScalar(1.6), { map: ntex, transparent: true, depthWrite: false }), x, y1 + 2.2, z + 0.3);
        k.bulbs([new THREE.Vector3(x - bw / 2 - 0.25, y1 + 1.5, z + 0.5), ...Array.from({ length: 12 }, (_, j) => new THREE.Vector3(x - bw / 2 + j * bw / 11, y1 + 1.55, z + 0.5))], '#ff9ce6', 0.9, 2);
        boards.push({ x, z });
        c.addInteractable({ x, y: F, z: z + 4, r: 3.2, h: 4, text: 'Play Plinko', obj: 'Wobble Plinko · CR 0.01+', act: () => openCasino({ k: 'plinko', i }) });
        // two balls per board, dropping over and over
        for (let b = 0; b < 2; b++) {
            const m = k.mesh(ballGeo, ballMat, x, y1, z + 0.35);
            balls.push({ m, path: [], t: -b * 1.7 - i * 0.6 });
        }
    });

    // ---------- the Mines cabinets ----------
    // an upright cabinet against the front wall, its screen a 5 by 5 field that turns up gems (and now and then a mine)
    const mineScreens: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; shown: number[]; t: number }[] = [];
    const MS = 256, drawMines = (m: (typeof mineScreens)[number]) => {
        const g = m.ctx, pad = 14, cell = (MS - pad * 2) / MSIDE;
        g.fillStyle = '#0f1229'; g.fillRect(0, 0, MS, MS);
        for (let t = 0; t < MTILES; t++) {
            const x = pad + (t % MSIDE) * cell, y = pad + Math.floor(t / MSIDE) * cell, s = m.shown[t]!;
            g.fillStyle = s ? '#151935' : '#262c58'; g.beginPath(); g.roundRect(x + 3, y + 3, cell - 6, cell - 6, 6); g.fill();
            g.save(); g.translate(x + cell / 2, y + cell / 2); g.scale(1.45, 1.45);
            if (s === 1) {
                g.fillStyle = '#75f6c3'; g.beginPath();
                g.moveTo(-13, -4); g.lineTo(-7, -12); g.lineTo(7, -12); g.lineTo(13, -4); g.lineTo(0, 14); g.closePath(); g.fill();
                g.fillStyle = '#d4fff0'; g.beginPath(); g.moveTo(-7, -12); g.lineTo(0, -4); g.lineTo(7, -12); g.closePath(); g.fill();
            } else if (s === 2) {
                g.fillStyle = '#ff6485'; g.beginPath(); g.arc(0, 2, 12, 0, Math.PI * 2); g.fill();
                g.fillStyle = '#ffcd6b'; g.beginPath(); g.arc(10, -11, 4, 0, Math.PI * 2); g.fill();
            }
            g.restore();
        }
        m.tex.needsUpdate = true;
    };
    MINES_AT.forEach((P, i) => {
        const { x, z } = P, hw = 2.3, zf = z - 1.5;   // the front face (it faces -z)
        solid(x - hw, F, zf, x + hw, F + 8.4, z, lacquer);
        // the trim stands a little proud of the cabinet's back too (zb), so its faces aren't on the cabinet's
        const zb = z + 0.1;
        deco(x - hw - 0.1, F, zf - 0.1, x + hw + 0.1, F + 0.35, zb, k.gold);
        deco(x - hw - 0.15, F + 2.6, zf - 0.9, x + hw + 0.15, F + 2.85, zb, chrome);
        for (const sx of [-hw, hw]) deco(x + sx - 0.08, F + 2.85, zf - 0.08, x + sx + 0.08, F + 8.4, zb, k.gold);
        deco(x - hw - 0.15, F + 8.4, zf - 0.2, x + hw + 0.15, F + 8.8, z, k.gold);
        const cv = document.createElement('canvas'); cv.width = MS; cv.height = MS;
        const tex = k.own(new THREE.CanvasTexture(cv)); tex.colorSpace = THREE.SRGBColorSpace;
        const scr = k.mesh(new THREE.PlaneGeometry(3.6, 3.6), k.basic(new THREE.Color('#ffffff').multiplyScalar(1.1), { map: tex }), x, F + 5.2, zf - 0.03);
        scr.rotation.y = Math.PI;
        const m = { ctx: cv.getContext('2d')!, tex, shown: new Array<number>(MTILES).fill(0), t: Math.random() * 2 + i };
        drawMines(m); mineScreens.push(m);
        // the name on top
        const nc = document.createElement('canvas'); nc.width = 512; nc.height = 96;
        const ng = nc.getContext('2d')!;
        ng.fillStyle = '#75f6c3'; ng.shadowColor = '#75f6c3'; ng.shadowBlur = 18; ng.font = '64px "Lilita One", "Segoe UI", Arial, sans-serif'; ng.textAlign = 'center'; ng.textBaseline = 'middle'; ng.fillText('MINES', 256, 50);
        const ntex = k.own(new THREE.CanvasTexture(nc)); ntex.colorSpace = THREE.SRGBColorSpace;
        const sign = k.mesh(new THREE.PlaneGeometry(4.6, 0.86), k.basic(new THREE.Color('#ffffff').multiplyScalar(1.6), { map: ntex, transparent: true, depthWrite: false }), x, F + 9.6, zf + 0.6);
        sign.rotation.y = Math.PI;
        k.bulbs(Array.from({ length: 8 }, (_, j) => new THREE.Vector3(x - hw + 0.3 + j * (hw * 2 - 0.6) / 7, F + 8.95, zf - 0.15)), '#bafce2', 0.9, 2);
        c.addInteractable({ x, y: F, z: zf - 2.6, r: 2.6, h: 4, text: 'Play Mines', obj: 'Wobble Mines · CR 0.01+', act: () => openCasino({ k: 'mines', i }) });
    });

    // ---------- the cashier ----------
    c.addInteractable({ x: ZONES.cashier.x, y: F, z: ZONES.cashier.z1 + 2.5, r: 5.5, h: 4, text: 'Cashier', obj: 'Penny · Wobux ⇄ credits', act: () => openCasino({ k: 'cashier' }) });

    const plinkoPos = (bx: number, bz: number, path: number[], t: number, out: THREE.Vector3) => {
        // t in rows: row r is at y1 - 0.6 - r*dy, between pegs; x moves by half a gap per row
        const bw = 7.6, y0 = F + 3, y1 = F + 15, dx = bw / (ROWS + 2), dy = (y1 - y0 - 2.4) / ROWS;
        const r = Math.max(0, Math.min(ROWS, t)), i = Math.floor(r), f = r - i;
        let off = 0;
        for (let j = 0; j < i; j++) off += path[j]! ? 0.5 : -0.5;
        const nxt = i < ROWS ? (path[i]! ? 0.5 : -0.5) : 0;
        out.set(bx + (off + nxt * f) * dx, y1 - 0.3 - r * dy + Math.sin(f * Math.PI) * 0.35, bz + 0.35);
        return out;
    };

    const tmpCol = new THREE.Color();
    return {
        update(dt, _t, near) {
            if (!near) return;
            const now = performance.now(), st = casinoStore.getState();
            let domesDirty = false;
            screens.forEach((s, i) => {
                const mine = st.stops[i];
                if (mine && (mine[0] !== s.to[0] || mine[1] !== s.to[1] || mine[2] !== s.to[2])) {
                    // the player spun this machine: run its reels to the same stops
                    s.to = mine.slice(); s.left = [0.7, 1.1, 1.5];
                } else if (!(st.busy[String(i)]! > Date.now())) {
                    s.idle -= dt;
                    if (s.idle <= 0) { s.idle = 6 + Math.random() * 22; s.to = s.to.map(() => Math.floor(Math.random() * STRIP_LEN)); s.left = [0.8, 1.2, 1.6]; }
                }
                let moving = false;
                for (let r = 0; r < 3; r++) {
                    if (s.left[r]! > 0) {
                        s.left[r]! -= dt; moving = true;
                        s.pos[r] = (s.pos[r]! + dt * 18) % STRIP_LEN;
                        if (s.left[r]! <= 0) s.pos[r] = s.to[r]!;
                    }
                }
                if (moving || s.left.some((l) => l > -0.05)) { const th = THEMES[i % THEMES.length]!; drawScreen(s, th.name, th.col); for (let r = 0; r < 3; r++) if (s.left[r]! <= 0) s.left[r] = -1; }
                // the dome light blinks while the reels turn, glows steady otherwise
                const k2 = moving ? (Math.sin(now / 70) > 0 ? 1.4 : 0.4) : 1;
                if (k2 !== s.lit) { s.lit = k2; domes.setColorAt(s.dome, tmpCol.copy(s.domeCol).multiplyScalar(k2)); domesDirty = true; }
            });
            if (domesDirty && domes.instanceColor) domes.instanceColor.needsUpdate = true;
            for (const m of mineScreens) {
                // turn a tile over every so often; a mine (or a full board) wipes it and starts again
                m.t -= dt;
                if (m.t > 0) continue;
                m.t = 0.45 + Math.random() * 0.5;
                const left = m.shown.flatMap((s, t) => (s ? [] : [t]));
                if (!left.length || m.shown.includes(2)) { m.shown.fill(0); m.t = 1.2; }
                else m.shown[left[Math.floor(Math.random() * left.length)]!] = Math.random() < 0.12 ? 2 : 1;
                drawMines(m);
            }
            for (const b of balls) {
                b.t += dt * 4.2;
                if (b.t < 0) { b.m.visible = false; continue; }
                if (!b.path.length || b.t > ROWS + 3) { b.path = Array.from({ length: ROWS }, () => (Math.random() < 0.5 ? 0 : 1)); b.t = 0; }
                const bd = boards[balls.indexOf(b) >> 1]!;
                b.m.visible = b.t <= ROWS + 0.4;
                plinkoPos(bd.x, bd.z, b.path, b.t, b.m.position);
            }
        },
    };
}
