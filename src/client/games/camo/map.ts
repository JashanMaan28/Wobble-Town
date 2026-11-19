// The paint works: nine very colourful rooms in a 3 x 3 grid (the atrium in the middle, with the seekers' booth).
// Laid out in map units and built 1.35x bigger. Every coloured box goes into the World (to draw and collide
// with) and into ColorBoxes (so rays can tell its colour). Transcribed from the old game, numbers unchanged.

import * as THREE from 'three';
import { signTex, type World, type MaterialLib, type StdMat } from '../../engine';
import { ColorBoxes } from './boxes';
import { hsl, shade } from './colors';
import { CONF, DOORH, RB, S, WH, XS, ZS } from './constants';

export interface Face { ax: 'x' | 'z'; p: number; n: number; u0: number; u1: number; doors: [number, number][] }
export interface Quad { x0: number; x1: number; z0: number; z1: number }
export interface Room { i: number; c: number; r: number; x0: number; x1: number; z0: number; z1: number; cx: number; cz: number; F: { N: Face; S: Face; W: Face; E: Face }; q: Quad[]; name: string }

/** the old game's own seeded random numbers (the map comes out the same for everyone) */
export function caRng(seed: number): () => number {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** which room a world point is in (0..8, row by row) */
export function roomAt(x: number, z: number): number {
    x /= S; z /= S;
    const c = x < -32 ? 0 : x < 32 ? 1 : 2, r = z < -25 ? 0 : z < 30 ? 1 : 2;
    return r * 3 + c;
}

/** the nine rooms' outlines, faces and corners (no geometry: bots and tests use this) */
export function makeRooms(): Room[] {
    const rooms: Room[] = [];
    const names = ['Rainbow Hall', 'Checker Gallery', 'Paint Store', 'Confetti Room', 'Atrium', 'Toy Box', 'Mural Garden', 'Canvas Studio', 'Lounge'];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
        const x0 = XS[c]!, x1 = XS[c + 1]!, z0 = ZS[r]!, z1 = ZS[r + 1]!, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        const F = {
            N: { ax: 'z' as const, p: z0 + 0.5, n: 1, u0: x0 + 0.5, u1: x1 - 0.5, doors: r > 0 ? [[cx - 5, cx + 5] as [number, number]] : [] },
            S: { ax: 'z' as const, p: z1 - 0.5, n: -1, u0: x0 + 0.5, u1: x1 - 0.5, doors: r < 2 ? [[cx - 5, cx + 5] as [number, number]] : [] },
            W: { ax: 'x' as const, p: x0 + 0.5, n: 1, u0: z0 + 0.5, u1: z1 - 0.5, doors: c > 0 ? [[cz - 5, cz + 5] as [number, number]] : [] },
            E: { ax: 'x' as const, p: x1 - 0.5, n: -1, u0: z0 + 0.5, u1: z1 - 0.5, doors: c < 2 ? [[cz - 5, cz + 5] as [number, number]] : [] },
        };
        // the four corners of a room, around the clear cross that links its doors
        const q = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => ({ x0: sx! < 0 ? x0 + 0.5 : cx + 6.5, x1: sx! < 0 ? cx - 6.5 : x1 - 0.5, z0: sz! < 0 ? z0 + 0.5 : cz + 6.5, z1: sz! < 0 ? cz - 6.5 : z1 - 0.5 }));
        rooms.push({ i: r * 3 + c, c, r, x0, x1, z0, z1, cx, cz, F, q, name: names[r * 3 + c]! });
    }
    return rooms;
}

export interface BuiltMap {
    rooms: Room[];
    boxes: ColorBoxes;
    /** meshes that aren't world boxes (cylinders, ceilings, the booth sign) */
    meshes: THREE.Object3D[];
    dispose(): void;
}

/** build the whole map into `world` (and meshes under `parent`); `low` uses rounder-looking but cheaper cans */
export function buildMap(world: World, lib: MaterialLib, parent: THREE.Object3D, low: boolean): BuiltMap {
    const boxes = new ColorBoxes(), meshes: THREE.Object3D[] = [], own: { dispose(): void }[] = [];
    const R = caRng(9031), rp = <T>(a: readonly T[]): T => a[(R() * a.length) | 0]!, H = WH;
    const caMat = (hex: string): StdMat => lib.get(hex, { tile: 8.5 });
    const rec = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, hex: string) => boxes.add(x0, y0, z0, x1, y1, z1, hex);
    // a coloured box in map units; coll = it also blocks people
    const B = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, hex: string, coll = true) => {
        if (x1 < x0) [x0, x1] = [x1, x0]; if (y1 < y0) [y0, y1] = [y1, y0]; if (z1 < z0) [z0, z1] = [z1, z0];
        x0 *= S; x1 *= S; y0 *= S; y1 *= S; z0 *= S; z1 *= S;
        hex = hex.toLowerCase();
        const m = caMat(hex);
        if (coll) world.solid(x0, y0, z0, x1, y1, z1, m); else world.deco(x0, y0, z0, x1, y1, z1, m);
        rec(x0, y0, z0, x1, y1, z1, hex);
    };
    const block = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => world.solid(x0 * S, y0 * S, z0 * S, x1 * S, y1 * S, z1 * S, null);   // collision only
    const cylGeo = new Map<string, THREE.CylinderGeometry>();
    // a round thing (paint cans): a real cylinder to look at, boxes for collision and colour picking
    const cyl = (x: number, z: number, r: number, y0: number, y1: number, hex: string, coll = true) => {
        hex = hex.toLowerCase();
        const mx = x, mz = z, my0 = y0, my1 = y1, mr = r;
        x *= S; z *= S; r *= S; y0 *= S; y1 *= S;
        const key = `${r.toFixed(3)}|${(y1 - y0).toFixed(3)}`;
        let g = cylGeo.get(key);
        if (!g) { g = new THREE.CylinderGeometry(r, r, y1 - y0, low ? 16 : 28); cylGeo.set(key, g); own.push(g); }
        const m = new THREE.Mesh(g, caMat(hex));
        m.position.set(x, (y0 + y1) / 2, z); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); parent.add(m); meshes.push(m);
        const k = r * 0.86;
        if (coll) block(mx - mr * 0.86, my0, mz - mr * 0.86, mx + mr * 0.86, my1, mz + mr * 0.86);
        rec(x - k, y0, z - k, x + k, y1, z + k, hex);
        rec(x - r * 0.5, y0, z - r, x + r * 0.5, y1, z + r, hex);
        rec(x - r, y0, z - r * 0.5, x + r, y1, z + r * 0.5, hex);
    };
    // ---------- walls and floors ----------
    // paint a rectangle on a wall face (u runs along the wall, y up); layer 1 sits on the wall, 2 on top of 1...; doorways stay open
    const WD = (F: Face, ua: number, ub: number, ya: number, yb: number, hex: string, layer = 1): void => {
        ua = Math.max(ua, F.u0); ub = Math.min(ub, F.u1); if (ub - ua < 0.01 || yb - ya < 0.01) return;
        for (const [d0, d1] of F.doors) if (ua < d1 && ub > d0 && ya < DOORH) {
            if (d0 > ua) WD(F, ua, d0, ya, yb, hex, layer);
            if (ub > d1) WD(F, d1, ub, ya, yb, hex, layer);
            if (yb > DOORH) WD(F, Math.max(ua, d0), Math.min(ub, d1), DOORH, yb, hex, layer);
            return;
        }
        const a = F.p + F.n * 0.07 * (layer - 1), b = F.p + F.n * 0.07 * layer;
        if (F.ax === 'z') B(ua, ya, a, ub, yb, b, hex, false); else B(a, ya, ua, b, yb, ub, hex, false);
    };
    const base = (F: Face, hex: string) => WD(F, F.u0, F.u1, 0, WH, hex, 1);
    const FD = (x0: number, z0: number, x1: number, z1: number, hex: string, layer = 1) => B(x0, 0.03 * (layer - 1), z0, x1, 0.03 * layer, z1, hex, false);
    const flo = (m: Room, hex: string) => B(m.x0 + 0.5, -0.3, m.z0 + 0.5, m.x1 - 0.5, 0, m.z1 - 0.5, hex, false);
    const cut = (a: number, b: number, cs: number[]): [number, number][] => { const out: [number, number][] = []; let s = a; for (const c of cs) { out.push([s, c - 5]); s = c + 5; } out.push([s, b]); return out; };
    // a framed painting in the style of the old geometric masters: lines and a few primary blocks
    const painting = (F: Face, ua: number, ub: number, ya: number, yb: number) => {
        WD(F, ua, ub, ya, yb, '#e9b949', 2);
        const a0 = ua + 0.6, a1 = ub - 0.6, b0 = ya + 0.6, b1 = yb - 0.6;
        WD(F, a0, a1, b0, b1, '#f8f5ec', 3);
        const us = [a0, lerp(a0, a1, 0.22 + R() * 0.2), lerp(a0, a1, 0.58 + R() * 0.2), a1], ys = [b0, lerp(b0, b1, 0.28 + R() * 0.2), lerp(b0, b1, 0.64 + R() * 0.15), b1];
        const cols = ['#e63946', '#1d4ed8', '#ffd60a', '#1d1d22'];
        let n = 0;
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (R() < 0.42 || (i === 2 && j === 2 && !n)) { WD(F, us[i]!, us[i + 1]!, ys[j]!, ys[j + 1]!, cols[(R() * 4) | 0]!, 4); n++; }
        for (const u of us.slice(1, 3)) WD(F, u - 0.2, u + 0.2, b0, b1, '#1d1d22', 5);
        for (const y of ys.slice(1, 3)) WD(F, a0, a1, y - 0.2, y + 0.2, '#1d1d22', 5);
    };
    // a colour-field canvas: stacked soft blocks
    const field = (F: Face, ua: number, ub: number, ya: number, yb: number, cols: string[], frame = '#3d2b1f') => {
        WD(F, ua, ub, ya, yb, frame, 2);
        const a0 = ua + 0.5, a1 = ub - 0.5, b0 = ya + 0.5, b1 = yb - 0.5, h = (b1 - b0) / cols.length;
        WD(F, a0, a1, b0, b1, cols[0]!, 3);
        cols.forEach((c, i) => WD(F, a0 + 0.8, a1 - 0.8, b0 + i * h + 0.5, b0 + (i + 1) * h - 0.5, c, 4));
    };
    const nested = (F: Face, uc: number, yc: number, sizes: number[], cols: string[], layer0 = 2) => sizes.forEach((s, i) => WD(F, uc - s / 2, uc + s / 2, yc - s / 2, yc + s / 2, cols[i % cols.length]!, layer0 + i));
    // shelves full of paint cans; along = 'x' or 'z'; open = which side the cans face (+1/-1 along the other axis); both = cans on both sides
    const shelf = (x0: number, z0: number, x1: number, z1: number, h: number, along: 'x' | 'z', open: number, hues: number[], both = false) => {
        block(x0, 0, z0, x1, h, z1);
        const wood = '#8b5a2b', lv = Math.max(2, Math.round(h / 2.4)), lh = h / lv;
        const A = along === 'x', u0 = A ? x0 : z0, u1 = A ? x1 : z1, d0 = A ? z0 : x0, d1 = A ? z1 : x1, dm = (d0 + d1) / 2;
        const box = (ua: number, ub: number, ya: number, yb: number, da: number, db: number, hex: string) => A ? B(ua, ya, da, ub, yb, db, hex, false) : B(da, ya, ua, db, yb, ub, hex, false);
        box(u0, u1, 0, h, dm - 0.15, dm + 0.15, '#6b4423');
        box(u0, u0 + 0.4, 0, h, d0, d1, wood); box(u1 - 0.4, u1, 0, h, d0, d1, wood);
        for (let k = 0; k <= lv; k++) box(u0, u1, k * lh - (k ? 0.15 : 0), k * lh + 0.2, d0, d1, wood);
        const sides = both ? [1, -1] : [open];
        for (const sd of sides) for (let k = 0; k < lv; k++) {
            const hue = hues[(k + (sd > 0 ? 0 : 2)) % hues.length]!, y0 = k * lh + 0.2, ch = Math.min(1.7, lh - 0.6), n = Math.floor((u1 - u0 - 1) / 1.6);
            const da = sd > 0 ? dm + 0.25 : d0 + 0.1, db = sd > 0 ? d1 - 0.1 : dm - 0.25, face = sd > 0 ? db : da;
            for (let i = 0; i < n; i++) {
                const ua = u0 + 0.6 + i * 1.6, ub = ua + 1.25, c = hsl(hue, 0.78, 0.3 + 0.1 * ((i * 3 + k) % 5));   // 5 shades per hue keeps the number of batched meshes down
                box(ua, ub, y0, y0 + ch, da, db, c);
                box(ua, ub, y0 + ch, y0 + ch + 0.16, da + 0.05, db - 0.05, '#c9ccd1');
                box(ua + 0.08, ub - 0.08, y0 + ch * 0.35, y0 + ch * 0.7, sd > 0 ? face : face - 0.05, sd > 0 ? face + 0.05 : face, '#f5f5f5');
                box(ua + 0.4, ub - 0.4, y0 + ch * 0.42, y0 + ch * 0.62, sd > 0 ? face + 0.05 : face - 0.08, sd > 0 ? face + 0.08 : face - 0.05, c);
            }
        }
    };
    const ceilGeo = new THREE.BoxGeometry(1, 1, 1); own.push(ceilGeo);
    const ceil = (x0: number, z0: number, x1: number, z1: number, y: number, hex: string, solidToo: boolean) => {   // map units; y = the underside
        const X0 = x0 * S, X1 = x1 * S, Z0 = z0 * S, Z1 = z1 * S, Y = y * S, th = solidToo ? 0.6 : 0.05;
        const m = new THREE.Mesh(ceilGeo, caMat(hex.toLowerCase())); m.scale.set(X1 - X0, th, Z1 - Z0); m.position.set((X0 + X1) / 2, Y + th / 2, (Z0 + Z1) / 2);
        m.castShadow = false; m.receiveShadow = false; m.matrixAutoUpdate = false; m.updateMatrix(); parent.add(m); meshes.push(m);
        if (solidToo) world.solid(X0, Y, Z0, X1, Y + th, Z1, null);
        rec(X0, Y, Z0, X1, Y + th, Z1, hex.toLowerCase());
    };

    world.deco(-340, -0.7, -340, 340, -0.4, 340, caMat('#9cc77e'));     // lawn around the building (drawn only: rays never pick it)
    // walls: a plain core, every room covers its own side with paint
    const core = '#efe9df';
    for (let k = 0; k < 4; k++) {
        const x = XS[k]!, inner = k === 1 || k === 2;
        for (const [a, b] of inner ? cut(ZS[0] - 0.5, ZS[3] + 0.5, [-52.5, 2.5, 57.5]) : [[ZS[0] - 0.5, ZS[3] + 0.5] as [number, number]]) B(x - 0.5, 0, a, x + 0.5, H, b, core);
        if (inner) for (const zc of [-52.5, 2.5, 57.5]) { B(x - 0.5, DOORH, zc - 5, x + 0.5, H, zc + 5, core); B(x - 0.5, -0.3, zc - 5, x + 0.5, 0, zc + 5, '#d9d4ca', false); }
    }
    for (let k = 0; k < 4; k++) {
        const z = ZS[k]!, inner = k === 1 || k === 2;
        for (const [a, b] of inner ? cut(XS[0] - 0.5, XS[3] + 0.5, [-64, 0, 64]) : [[XS[0] - 0.5, XS[3] + 0.5] as [number, number]]) B(a, 0, z - 0.5, b, H, z + 0.5, core);
        if (inner) for (const xc of [-64, 0, 64]) { B(xc - 5, DOORH, z - 0.5, xc + 5, H, z + 0.5, core); B(xc - 5, -0.3, z - 0.5, xc + 5, 0, z + 0.5, '#d9d4ca', false); }
    }
    // coping along the tops of the walls
    for (const x of XS) B(x - 0.7, H, ZS[0] - 0.7, x + 0.7, H + 0.5, ZS[3] + 0.7, '#ffffff', false);
    for (const z of ZS) B(XS[0] - 0.7, H, z - 0.7, XS[3] + 0.7, H + 0.5, z + 0.7, '#ffffff', false);
    const rooms = makeRooms();
    // invisible barriers just outside the outer walls, far above the wall tops: no climbing out of the building
    block(-98, 0, -82, -97, 150, 87); block(97, 0, -82, 98, 150, 87); block(-98, 0, -82, 98, 150, -81); block(-98, 0, 86, 98, 150, 87);
    // ceilings over every room but the atrium: things to stick to (no shadows, so the rooms stay bright)
    {
        const R2 = caRng(4411);
        const looks: ([string, readonly string[]] | null)[] = [['#fff6e5', RB], ['#f1f1f1', ['#e63946', '#1b1b1b', '#ffffff']], ['#e9f5db', ['#ff9f1c', '#ffd60a', '#2ec4f1']], ['#fdf0ff', CONF], null,
            ['#e8f6ff', ['#3a86ff', '#ffbe0b', '#fb5607']], ['#eaf4e4', ['#40916c', '#52b788', '#ff5fb4']], ['#fbf3e4', ['#3d2b1f', '#e76f51', '#2a9d8f']], ['#f7efe6', ['#f4a261', '#e9c46a', '#264653']]];
        for (const m of rooms) {
            const L = looks[m.i]; if (!L) continue;
            ceil(m.x0, m.z0, m.x1, m.z1, H, L[0], true);
            // painted patches on the underside, so a hider up there has something to match
            for (let k = 0; k < 7; k++) {
                const w = 4 + R2() * 12, d = 4 + R2() * 12, x = lerp(m.x0 + 1, m.x1 - 1 - w, R2()), z = lerp(m.z0 + 1, m.z1 - 1 - d, R2());
                ceil(x, z, x + w, z + d, H - 0.04 - k * 0.002, L[1][k % L[1].length]!, false);
            }
        }
    }
    const [rA, rB, rC, rD, rE, rF, rG, rH, rI] = rooms as [Room, Room, Room, Room, Room, Room, Room, Room, Room];

    // ---------------- Rainbow Hall ----------------
    {
        const m = rA, F = m.F, q = m.q;
        flo(m, '#fff6e5');
        const fc = ['#ffe0ec', '#dff3ff', '#fff3c4']; let k = 0;
        for (let z = m.z0 + 0.5; z < m.z1 - 0.51; z += 4.5) FD(m.x0 + 0.5, z, m.x1 - 0.5, Math.min(z + 4.5, m.z1 - 0.5), fc[k++ % 3]!);
        for (const s of ['N', 'S', 'E', 'W'] as const) base(F[s], '#cdb8ff');
        const sw = (F.N.u1 - F.N.u0) / 16;
        for (let i = 0; i < 16; i++) WD(F.N, F.N.u0 + i * sw, F.N.u0 + (i + 1) * sw, 0, H, RB[i % 8]!, 2);
        for (let i = 0; i < 8; i++) WD(F.W, F.W.u0, F.W.u1, i * H / 8, (i + 1) * H / 8, RB[i]!, 2);
        const w = 1.25, d0 = m.cz - 5, d1 = m.cz + 5;
        for (let i = 0; i < 7; i++) { const c = RB[i]!; WD(F.E, d0 - (i + 1) * w, d0 - i * w, 0, 12 + (i + 1) * w, c, 2); WD(F.E, d1 + i * w, d1 + (i + 1) * w, 0, 12 + (i + 1) * w, c, 2); WD(F.E, d0 - (i + 1) * w, d1 + (i + 1) * w, 12 + i * w, 12 + (i + 1) * w, c, 2); }
        base(F.S, '#ffb3c6');
        for (let y = 2.5, r = 0; y < H - 2; y += 4.5, r++) for (let u = F.S.u0 + 1 + (r % 2) * 2.2; u < F.S.u1 - 1.6; u += 4.4) WD(F.S, u, u + 1.6, y, y + 1.6, '#ffffff', 2);
        { const Q = q[0]!; for (let i = 0; i < 7; i++) B(Q.x1 - (i + 1) * 2.8, 0, Q.z0, Q.x1 - i * 2.8, 1.1 * (i + 1), Q.z0 + 8, RB[i]!); B(Q.x0, 0, Q.z0, Q.x1 - 7 * 2.8, 7.7, Q.z0 + 8, '#ffffff'); }
        { const Q = q[1]!; for (const [px, pz, a, b] of [[Q.x0 + 5, Q.z0 + 6, '#ff4b4b', '#ffffff'], [Q.x0 + 13, Q.z1 - 5, '#2ec4f1', '#ffd60a'], [Q.x1 - 5, Q.z0 + 9, '#9b5de5', '#5bd75b']] as const) for (let i = 0; i < 10; i++) B(px - 1.5, i * 1.5, pz - 1.5, px + 1.5, (i + 1) * 1.5, pz + 1.5, i % 2 ? b : a); }
        {
            const Q = q[2]!, z1 = Q.z1, x = Q.x0 + 4;
            B(x, 0, z1 - 4.5, x + 14, 2, z1, '#3a6bff'); B(x, 2, z1 - 1.2, x + 14, 5.5, z1, '#ff5fb4');
            B(x - 1.2, 0, z1 - 4.5, x, 3.4, z1, '#ffd60a'); B(x + 14, 0, z1 - 4.5, x + 15.2, 3.4, z1, '#ffd60a');
            for (let i = 0; i < 3; i++) B(x + 0.4 + i * 4.6, 2, z1 - 4.3, x + 4.6 + i * 4.6, 2.7, z1 - 1.3, ['#ff4b4b', '#5bd75b', '#ff9f1c'][i]!);
            for (let i = 0; i < 7; i++) FD(x + i * 2, z1 - 13, x + (i + 1) * 2, z1 - 6, RB[i]!, 2);
        }
        {
            const Q = q[3]!;
            for (let i = 0; i < 6; i++) {
                const cx = Q.x1 - 2.4, cz = Q.z0 + 2 + i * 3.2, h = 7 + (i % 3) * 1.6, c = RB[(i * 3) % 8]!;
                B(cx - 0.8, 0, cz - 0.8, cx + 0.8, h, cz + 0.8, c); B(cx - 0.86, 0.8, cz - 0.86, cx + 0.86, 1.8, cz + 0.86, shade(c, 0.65), false); B(cx - 0.86, h - 1.6, cz - 0.86, cx + 0.86, h - 0.9, cz + 0.86, shade(c, 0.65), false);
                B(cx - 0.45, h, cz - 0.45, cx + 0.45, h + 1.1, cz + 0.45, c);
            }
            B(Q.x0 + 3, 0, Q.z0 + 8, Q.x0 + 13, 1.6, Q.z0 + 9.6, '#2ec4f1'); B(Q.x0 + 13, 0.4, Q.z0 + 8.4, Q.x0 + 14.2, 1.2, Q.z0 + 9.2, '#2ec4f1');
            B(Q.x0 + 4, 0, Q.z0 + 7.95, Q.x0 + 5.2, 1.65, Q.z0 + 9.65, '#1f84a6', false);
        }
    }
    // ---------------- Checker Gallery ----------------
    {
        const m = rB, F = m.F, q = m.q;
        flo(m, '#f4f4f4');
        for (let x = m.x0 + 0.5, i = 0; x < m.x1 - 0.51; x += 4, i++) for (let z = m.z0 + 0.5, j = 0; z < m.z1 - 0.51; z += 4, j++) if ((i + j) % 2) FD(x, z, Math.min(x + 4, m.x1 - 0.5), Math.min(z + 4, m.z1 - 0.5), '#1d1d22');
        base(F.N, '#ffd166');
        for (let r = 0; r < 5; r++) for (let c = 0; c < 14; c++) if ((r + c) % 2) WD(F.N, F.N.u0 + c * 4.5, F.N.u0 + (c + 1) * 4.5, r * 4.4, (r + 1) * 4.4, '#e63946', 2);
        base(F.W, '#118ab2'); base(F.E, '#118ab2');
        for (const f of [F.W, F.E]) { painting(f, f.u0 + 2.5, f.u0 + 16, 4, 14.5); painting(f, f.u1 - 16, f.u1 - 2.5, 4, 14.5); }
        base(F.S, '#5a189a');
        WD(F.S, F.S.u0, F.S.u1, 1.6, 2.2, '#e9b949', 2); WD(F.S, F.S.u0, F.S.u1, 18.4, 19, '#e9b949', 2);
        painting(F.S, -28, -11, 4.5, 15); painting(F.S, 11, 28, 4.5, 15);
        const SC = ['#ff006e', '#3a86ff', '#ffbe0b', '#8338ec', '#06d6a0', '#fb5607', '#1d1d22'];
        for (const Q of q) for (const [px, pz] of [[Q.x0 + 5, Q.z0 + 5.5], [Q.x1 - 6, Q.z1 - 5]] as const) {
            B(px - 1.6, 0, pz - 1.6, px + 1.6, 4, pz + 1.6, '#fafafa');
            let y = 4; for (const s of [2.4, 1.7, 1.1]) { if (y > 4 && R() < 0.2) break; B(px - s / 2, y, pz - s / 2, px + s / 2, y + s, pz + s / 2, rp(SC)); y += s; }
        }
        { const Q = q[2]!; B(Q.x1 - 12, 0, Q.z0 + 9, Q.x1 - 10.6, 7, Q.z0 + 10.4, '#e63946'); B(Q.x1 - 4.4, 0, Q.z0 + 9, Q.x1 - 3, 7, Q.z0 + 10.4, '#e63946'); B(Q.x1 - 12, 7, Q.z0 + 9, Q.x1 - 3, 8.4, Q.z0 + 10.4, '#e63946'); }
        { const Q = q[1]!; B(Q.x0 + 2, 0, Q.z1 - 12, Q.x0 + 10, 1.8, Q.z1 - 10, '#1d1d22'); B(Q.x0 + 2.2, 1.8, Q.z1 - 11.8, Q.x0 + 9.8, 2.2, Q.z1 - 10.2, '#e63946'); }
    }
    // ---------------- Paint Store ----------------
    {
        const m = rC, F = m.F, q = m.q;
        flo(m, '#a3a8ad');
        base(F.N, '#fff1b8'); base(F.E, '#fff1b8'); base(F.S, '#ffd8b1'); base(F.W, '#ffe8d6');
        WD(F.S, F.S.u0, F.S.u1, 9, 10.6, '#f77f00', 2);
        for (let u = F.W.u0 + 1.5, i = 0; u < F.W.u1 - 2; u += 3.2, i++) { const c = RB[i % 8]!, y = 8 + R() * 9; WD(F.W, u, u + 2, y, H, c, 2); WD(F.W, u + 0.4, u + 1.6, y - 1.2, y, c, 2); }
        for (const Q of q) for (let i = 0; i < 2; i++) { const x = lerp(Q.x0 + 3, Q.x1 - 6, R()), z = lerp(Q.z0 + 3, Q.z1 - 6, R()), c = rp(RB); FD(x, z, x + 3 + R() * 2, z + 2, c); FD(x + 0.8, z - 0.9, x + 2.6, z + 3, c); }
        const hs = [[0.0, 0.08], [0.55, 0.62], [0.3, 0.16], [0.75, 0.86], [0.45, 0.12], [0.92, 0.66]];
        shelf(34, -79.5, 52, -76.5, 9.6, 'x', 1, hs[0]!); shelf(55, -79.5, 73, -76.5, 9.6, 'x', 1, hs[1]!); shelf(76, -79.5, 94, -76.5, 9.6, 'x', 1, hs[2]!);
        shelf(92.5, -75, 95.5, -59, 9.6, 'z', -1, hs[3]!);
        shelf(37, -69.5, 53, -66.5, 7.2, 'x', 1, hs[4]!, true); shelf(73, -69.5, 89, -66.5, 7.2, 'x', 1, hs[5]!, true);
        for (const [x, z, r, h, c] of [[40, -38, 3, 7, '#e63946'], [49, -30.5, 2.6, 5.5, '#3a86ff'], [51, -41, 2.2, 8.5, '#ffbe0b']] as const) {
            cyl(x, z, r, 0, h, c); cyl(x, z, r + 0.06, h * 0.35, h * 0.62, '#f5f5f5', false); cyl(x, z, r + 0.1, h * 0.43, h * 0.54, c, false); cyl(x, z, r - 0.1, h, h + 0.35, '#c9ccd1', false);
            FD(x + r - 0.5, z - 1, x + r + 3.5, z + 1.2, c, 2);
        }
        {
            const Q = q[3]!;
            const crate = (x: number, z: number, y: number, s: number) => { B(x, y, z, x + s, y + s, z + s, '#c8a165'); B(x - 0.04, y + s * 0.42, z - 0.04, x + s + 0.04, y + s * 0.58, z + s + 0.04, '#a0703d', false); B(x + s * 0.42, y - 0.02, z - 0.04, x + s * 0.58, y + s + 0.04, z + s + 0.04, '#a0703d', false); };
            crate(Q.x0 + 3, Q.z0 + 3, 0, 4); crate(Q.x0 + 3, Q.z0 + 3, 4, 4); crate(Q.x0 + 8.5, Q.z0 + 3, 0, 4); crate(Q.x0 + 5, Q.z0 + 10, 0, 3);
            B(Q.x1 - 5.5, 0, Q.z0 + 5, Q.x1, 7, Q.z0 + 11, '#6c757d');
            for (let i = 0; i < 4; i++) B(Q.x1 - 5.57, 3.5 + (i % 2) * 1.4, Q.z0 + 6 + (i >> 1) * 2.6, Q.x1 - 5.5, 4.5 + (i % 2) * 1.4, Q.z0 + 7.2 + (i >> 1) * 2.6, ['#e63946', '#ffbe0b', '#06d6a0', '#3a86ff'][i]!, false);
            cyl(Q.x1 - 2.8, Q.z0 + 8, 1.3, 7, 9, '#06d6a0');
        }
    }
    // ---------------- Confetti Room ----------------
    {
        const m = rD, F = m.F, q = m.q;
        flo(m, '#ffe066');
        for (let x = m.x0 + 2; x < m.x1 - 2; x += 5) for (let z = m.z0 + 2; z < m.z1 - 2; z += 5) if (R() < 0.55) { const u = x + R() * 2.6, v = z + R() * 2.6; FD(u, v, u + 1.4, v + 1.4, rp(['#ffffff', '#ff8fab', '#7cc6fe'])); }
        for (const s of ['N', 'S', 'E', 'W'] as const) { const f = F[s]; base(f, '#a0d8ff'); for (let u = f.u0; u < f.u1 - 3; u += 4.2) for (let y = 0.6; y < H - 3; y += 4.4) if (R() < 0.6) { const sz = 1.2 + R() * 1.4, uu = u + R() * (4.2 - sz), yy = y + R() * (4.4 - sz); WD(f, uu, uu + sz, yy, yy + sz, rp(CONF), 2); } }
        {
            const Q = q[0]!, x0 = Q.x0 + 2.5, x1 = x0 + 14, z0 = Q.z0 + 2.5, z1 = z0 + 12;
            B(x0, 0, z0, x1, 1.4, z1, '#ffffff');
            B(x0 - 0.8, 0, z0 - 0.8, x1 + 0.8, 2.6, z0, '#ff006e'); B(x0 - 0.8, 0, z1, x1 + 0.8, 2.6, z1 + 0.8, '#ff006e'); B(x0 - 0.8, 0, z0, x0, 2.6, z1, '#ff006e'); B(x1, 0, z0, x1 + 0.8, 2.6, z1, '#ff006e');
            for (let x = x0 + 0.1; x < x1 - 0.9; x += 1.05) for (let z = z0 + 0.1; z < z1 - 0.9; z += 1.05) { const y = 1.4 + R() * 0.25; B(x, y, z, x + 0.95, y + 0.95, z + 0.95, rp(CONF.slice(0, 6)), false); }
        }
        { const Q = q[1]!; for (const [x, z, c] of [[Q.x0 + 5, Q.z0 + 5, '#8338ec'], [Q.x0 + 13, Q.z1 - 5, '#ff006e'], [Q.x1 - 5, Q.z0 + 6, '#06d6a0']] as const) { B(x - 2.2, 0, z - 2.2, x + 2.2, 1.6, z + 2.2, c); B(x - 1.7, 1.6, z - 1.7, x + 1.7, 2.4, z + 1.7, c); B(x - 1.9, 1.6, z + 0.7, x + 1.9, 3.4, z + 2.1, shade(c, 0.82)); } }
        {
            const Q = q[2]!, x = Q.x0 + 7, z = Q.z1 - 7;
            B(x - 3.5, 0, z - 3.5, x + 3.5, 7, z + 3.5, '#3a86ff');
            B(x - 3.56, 0, z - 0.6, x + 3.56, 7.06, z + 0.6, '#ffbe0b', false); B(x - 0.6, 0, z - 3.56, x + 0.6, 7.06, z + 3.56, '#ffbe0b', false);
            B(x - 1.8, 7, z - 0.5, x - 0.2, 8.4, z + 0.5, '#ff006e'); B(x + 0.2, 7, z - 0.5, x + 1.8, 8.4, z + 0.5, '#ff006e');
            const x2 = Q.x1 - 4, z2 = Q.z1 - 3.5;
            B(x2 - 2, 0, z2 - 2, x2 + 2, 4, z2 + 2, '#06d6a0'); B(x2 - 2.05, 0, z2 - 0.4, x2 + 2.05, 4.05, z2 + 0.4, '#ff006e', false); B(x2 - 0.4, 0, z2 - 2.05, x2 + 0.4, 4.05, z2 + 2.05, '#ff006e', false);
        }
        {
            const Q = q[3]!, x = Q.x0 + 4, z1 = Q.z1;
            B(x, 0, z1 - 4.5, x + 14, 2, z1, '#ff8fab'); B(x, 2, z1 - 1.3, x + 14, 5.5, z1, '#ff5c8a');
            B(x - 1.2, 0, z1 - 4.5, x, 3.4, z1, '#ffc2d1'); B(x + 14, 0, z1 - 4.5, x + 15.2, 3.4, z1, '#ffc2d1');
            for (let i = 0; i < 3; i++) B(x + 0.4 + i * 4.6, 2, z1 - 4.3, x + 4.6 + i * 4.6, 2.7, z1 - 1.4, ['#8338ec', '#ffbe0b', '#3a86ff'][i]!);
            FD(x + 2, z1 - 13, x + 12, z1 - 6, '#8338ec', 2); FD(x + 4, z1 - 11.5, x + 10, z1 - 7.5, '#ffbe0b', 3);
        }
    }
    // ---------------- Atrium (the seekers wait in the booth) ----------------
    {
        const m = rE, F = m.F, q = m.q;
        flo(m, '#e8f6f3');
        for (let x = m.x0 + 0.5, i = 0; x < m.x1 - 0.51; x += 8, i++) for (let z = m.z0 + 0.5, j = 0; z < m.z1 - 0.51; z += 8, j++) if ((i + j) % 2) FD(x, z, Math.min(x + 8, m.x1 - 0.5), Math.min(z + 8, m.z1 - 0.5), '#a8e6da');
        base(F.N, '#ff8c42'); base(F.S, '#2a9d8f'); base(F.W, '#4361ee'); base(F.E, '#9d4edd');
        for (const s of ['N', 'S', 'E', 'W'] as const) { WD(F[s], F[s].u0, F[s].u1, 0, 1, '#ffffff', 2); WD(F[s], F[s].u0, F[s].u1, 20.6, H, '#ffffff', 2); }
        for (let u = F.N.u0 + 1.7; u < F.N.u1 - 1; u += 4) WD(F.N, u, u + 0.6, 1, 20.6, '#ffffff', 2);
        for (let y = 10; y < 20; y += 2.4) WD(F.S, F.S.u0, F.S.u1, y, y + 1.2, '#e9f5db', 2);
        for (let u = F.W.u0 + 1.5; u < F.W.u1 - 2; u += 5) for (let y = 3; y < 19; y += 5) WD(F.W, u, u + 2, y, y + 2, '#ffd60a', 2);
        nested(F.E, m.cz, 16.5, [9, 6.6, 4.2, 1.8], ['#ffd60a', '#ff5fb4', '#ffffff', '#ff4b4b']);
        const red = '#d62828', bx0 = -7, bx1 = 7, bz0 = -3.5, bz1 = 8.5, bh = 9, t = 0.6;
        B(bx0, 0, bz0, bx1, bh, bz0 + t, red); B(bx0, 0, bz0, bx0 + t, bh, bz1, red); B(bx1 - t, 0, bz0, bx1, bh, bz1, red);
        B(bx0, 0, bz1 - t, -3, bh, bz1, red); B(3, 0, bz1 - t, bx1, bh, bz1, red); B(-3, 7, bz1 - t, 3, bh, bz1, red);
        B(bx0 - 0.4, bh, bz0 - 0.4, bx1 + 0.4, bh + 0.6, bz1 + 0.4, '#ffffff');
        B(-6, 4.5, bz0 - 0.07, 6, 7, bz0, '#1b263b', false); B(bx0 - 0.07, 4.5, bz0 + 1, bx0, 7, bz1 - 1, '#1b263b', false); B(bx1, 4.5, bz0 + 1, bx1 + 0.07, 7, bz1 - 1, '#1b263b', false);
        FD(bx0 + t, bz0 + t, bx1 - t, bz1 - t, '#2b2d42', 2);
        // the sign over the booth's door
        const tex = signTex('SEEKERS', 'wait here, eyes shut', red); own.push(tex);
        const sm = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }); own.push(sm);
        const sg = new THREE.PlaneGeometry(5.6 * S, 1.05 * S); own.push(sg);
        const sign = new THREE.Mesh(sg, sm); sign.position.set(0, 8 * S, bz1 * S + 0.03); parent.add(sign); meshes.push(sign);
        for (const [px, pz, c] of [[-24, -17, '#ffd60a'], [24, -17, '#ff5fb4'], [-24, 22, '#2ec4f1'], [24, 22, '#5bd75b']] as const) {
            B(px - 1.5, 0, pz - 1.5, px + 1.5, H, pz + 1.5, c);
            for (const y of [5, 11, 17]) B(px - 1.6, y, pz - 1.6, px + 1.6, y + 0.8, pz + 1.6, '#ffffff', false);
        }
        for (const [px, pz] of [[-28, -21], [28, -21], [-28, 26], [28, 26]] as const) {
            B(px - 2, 0, pz - 2, px + 2, 2.4, pz + 2, '#bc6c25'); B(px - 1.7, 2.4, pz - 1.7, px + 1.7, 4.8, pz + 1.7, '#40916c');
            for (let i = 0; i < 4; i++) { const fx = px - 1.2 + R() * 2, fz = pz - 1.2 + R() * 2; B(fx, 4.8, fz, fx + 0.5, 5.3, fz + 0.5, rp(['#ff006e', '#ffbe0b', '#ffffff']), false); }
        }
        { const Q = q[0]!; B(Q.x0 + 6, 0, Q.z0, Q.x0 + 16, 1.8, Q.z0 + 2.2, '#3a86ff'); B(Q.x0 + 6, 1.8, Q.z0, Q.x0 + 16, 4, Q.z0 + 0.6, '#3a86ff'); }
        { const Q = q[1]!; B(Q.x1 - 16, 0, Q.z0, Q.x1 - 6, 1.8, Q.z0 + 2.2, '#ffbe0b'); B(Q.x1 - 16, 1.8, Q.z0, Q.x1 - 6, 4, Q.z0 + 0.6, '#ffbe0b'); }
    }
    // ---------------- Toy Box ----------------
    {
        const m = rF, Fw = m.F, q = m.q;
        flo(m, '#3a86ff');
        const road = '#5c5f66';
        FD(40, -17, 88, -13, road); FD(40, 18, 88, 22, road); FD(40, -13, 44, 18, road); FD(84, -13, 88, 18, road);
        for (let x = 42; x < 86; x += 4) { FD(x, -15.2, x + 2, -14.8, '#ffffff', 2); FD(x, 19.8, x + 2, 20.2, '#ffffff', 2); }
        for (let z = -11; z < 16; z += 4) { FD(41.8, z, 42.2, z + 2, '#ffffff', 2); FD(85.8, z, 86.2, z + 2, '#ffffff', 2); }
        for (const s of ['N', 'E'] as const) { const f = Fw[s]; base(f, '#fefae0'); for (let u = f.u0, i = 0; u < f.u1; u += 2.2, i++) if (i % 2) WD(f, u, u + 2.2, 0, H, '#c7f9cc', 2); }
        for (const s of ['S', 'W'] as const) { const f = Fw[s]; base(f, '#ffcad4'); for (let u = f.u0, i = 0; u < f.u1; u += 2.2, i++) WD(f, u, u + 2.2, 9, 11.2, CONF[i % 6]!, 2); }
        {
            const Q = q[1]!;
            const brick = (x0: number, z0: number, x1: number, z1: number, y: number, c: string) => { B(x0, y, z0, x1, y + 2.4, z1, c); for (let x = x0 + 1; x < x1 - 0.5; x += 2) for (let z = z0 + 1; z < z1 - 0.5; z += 2) B(x - 0.55, y + 2.4, z - 0.55, x + 0.55, y + 2.9, z + 0.55, c, false); };
            brick(Q.x0 + 3, Q.z0 + 2, Q.x0 + 11, Q.z0 + 6, 0, '#e63946'); brick(Q.x0 + 7, Q.z0 + 2, Q.x0 + 15, Q.z0 + 6, 2.4, '#ffbe0b'); brick(Q.x0 + 5, Q.z0 + 2, Q.x0 + 13, Q.z0 + 6, 4.8, '#3a86ff');
            brick(Q.x1 - 6, Q.z0 + 10, Q.x1 - 2, Q.z0 + 18, 0, '#06d6a0'); brick(Q.x1 - 6, Q.z0 + 12, Q.x1 - 2, Q.z0 + 16, 2.4, '#e63946');
        }
        {
            const Q = q[0]!;
            const blk = (x: number, z: number, y: number, s: number, c: string, c2: string) => {
                B(x, y, z, x + s, y + s, z + s, c); const i = 0.7;
                B(x + i, y + i, z - 0.06, x + s - i, y + s - i, z, c2, false); B(x + i, y + i, z + s, x + s - i, y + s - i, z + s + 0.06, c2, false);
                B(x - 0.06, y + i, z + i, x, y + s - i, z + s - i, c2, false); B(x + s, y + i, z + i, x + s + 0.06, y + s - i, z + s - i, c2, false);
                B(x + i, y + s, z + i, x + s - i, y + s + 0.06, z + s - i, c2, false);
                B(x + s * 0.42, y + s * 0.3, z - 0.1, x + s * 0.58, y + s * 0.7, z - 0.06, c, false);
            };
            blk(Q.x0 + 3, Q.z0 + 3, 0, 4.2, '#e63946', '#ffd60a'); blk(Q.x0 + 7.6, Q.z0 + 3, 0, 4.2, '#3a86ff', '#ffffff'); blk(Q.x0 + 5.2, Q.z0 + 3, 4.2, 4.2, '#06d6a0', '#ff8fab');
            blk(Q.x1 - 7, Q.z1 - 7, 0, 4.2, '#fb5607', '#3a86ff'); blk(Q.x0 + 4, Q.z1 - 6, 0, 4.2, '#8338ec', '#ffd60a');
        }
        {
            const Q = q[2]!, x = Q.x0 + 1, z = Q.z0 + 8, br = '#a0522d', lt = '#deb887';
            B(x, 0, z, x + 5, 6, z + 6, br); B(x + 0.3, 6, z + 0.5, x + 4.7, 10.4, z + 5.5, br);
            B(x + 1.2, 10, z + 0.3, x + 2.6, 11.6, z + 1.7, br); B(x + 1.2, 10, z + 4.3, x + 2.6, 11.6, z + 5.7, br);
            B(x + 4.7, 7, z + 2, x + 5.6, 8.6, z + 4, lt); B(x + 5.6, 7.9, z + 2.7, x + 5.75, 8.5, z + 3.3, '#1d1d22', false);
            B(x + 4.71, 9, z + 1.4, x + 4.78, 9.6, z + 2, '#1d1d22', false); B(x + 4.71, 9, z + 4, x + 4.78, 9.6, z + 4.6, '#1d1d22', false);
            B(x + 5, 0.4, z + 1.2, x + 5.08, 4.8, z + 4.8, lt, false);
            B(x + 5, 0, z + 0.2, x + 9.5, 2, z + 2.4, br); B(x + 5, 0, z + 3.6, x + 9.5, 2, z + 5.8, br);
            B(x + 1, 3, z - 1.4, x + 4, 5, z, br); B(x + 1, 3, z + 6, x + 4, 5, z + 7.4, br);
        }
        {
            const Q = q[3]!, z1 = Q.z1 - 0.5;
            B(Q.x0 + 4, 0.8, z1 - 4.5, Q.x0 + 12, 5, z1, '#e63946'); B(Q.x0 + 4, 5, z1 - 4.5, Q.x0 + 7.5, 8.5, z1, '#ffd60a'); B(Q.x0 + 9.5, 5, z1 - 3, Q.x0 + 11, 7.5, z1 - 1.5, '#1d1d22');
            B(Q.x0 + 13, 0.8, z1 - 4.5, Q.x0 + 20, 3.5, z1, '#3a86ff'); B(Q.x0 + 13.5, 3.5, z1 - 4, Q.x0 + 16.5, 6, z1 - 0.5, '#06d6a0'); B(Q.x0 + 17, 3.5, z1 - 4, Q.x0 + 19.5, 5.2, z1 - 0.5, '#fb5607');
            for (const wx of [Q.x0 + 5.5, Q.x0 + 10.5, Q.x0 + 14.5, Q.x0 + 18.5]) { B(wx - 1, 0, z1 - 4.8, wx + 1, 2, z1 - 4.5, '#1d1d22', false); }
            for (let x = Q.x0 + 2; x < Q.x1 - 1; x += 1.5) FD(x, z1 - 4.6, x + 0.5, z1 + 0.1, '#8d6e63');
        }
    }
    // ---------------- Mural Garden ----------------
    {
        const m = rG, F = m.F, q = m.q;
        flo(m, '#7bc950');
        FD(m.cx - 5, m.z0 + 0.5, m.cx + 5, m.cz + 5, '#e9d8a6'); FD(m.cx - 5, m.cz - 5, m.x1 - 0.5, m.cz + 5, '#e9d8a6');
        for (let i = 0; i < 26; i++) { const Q = q[i % 4]!, x = lerp(Q.x0 + 1, Q.x1 - 2, R()), z = lerp(Q.z0 + 1, Q.z1 - 2, R()); FD(x, z, x + 1, z + 1, rp(['#ff006e', '#ffbe0b', '#ffffff', '#c77dff'])); }
        base(F.W, '#c9f0fb');
        WD(F.W, F.W.u0, F.W.u1, 8, 12, '#a0e3f8', 2); WD(F.W, F.W.u0, F.W.u1, 12, 16, '#72d5f5', 2); WD(F.W, F.W.u0, F.W.u1, 16, H, '#4cc9f0', 2);
        for (const [uc, wd, c] of [[46, 22, '#7b6fd6'], [62, 26, '#5e548e'], [77, 18, '#7b6fd6']] as const) { const n = Math.floor(wd / 2.4); for (let s = 0; s < n; s++) { const a = uc - wd / 2 + s * 1.2, b = uc + wd / 2 - s * 1.2; if (b - a < 0.8) break; WD(F.W, a, b, 3 + s * 1.2, 3 + (s + 1) * 1.2, s >= n - 2 ? '#ffffff' : c, 3); } }
        for (const [w, y0] of [[2, 14], [4, 15], [4.8, 16], [4, 18], [2, 19]] as const) WD(F.W, 36 - w / 2, 36 + w / 2, y0, y0 + (w === 4.8 ? 2 : 1), '#ffd60a', 3);
        WD(F.W, F.W.u0, F.W.u1, 0, 4, '#52b788', 4);
        for (let u = F.W.u0 + 2; u < F.W.u1 - 4; u += 7) WD(F.W, u, u + 4, 4, 5.2, '#2d6a4f', 4);
        base(F.N, '#0077b6');
        ([[4, 7, '#ff9e00'], [7, 10, '#ff6d00'], [10, 13, '#ff5c8a'], [13, 17, '#c77dff'], [17, H, '#7b2cbf']] as const).forEach(([a, b, c]) => WD(F.N, F.N.u0, F.N.u1, a, b, c, 2));
        for (const [w, y0] of [[7, 4], [5.6, 5.2], [3.6, 6.4], [1.6, 7.4]] as const) WD(F.N, -82 - w / 2, -82 + w / 2, y0, y0 + 1.2, '#ffe066', 3);
        base(F.S, '#bde0fe');
        for (const u of [-90, -80, -70, -46, -38]) { WD(F.S, u - 0.7, u + 0.7, 0, 7, '#7f5539', 2); WD(F.S, u - 3, u + 3, 6, 10, '#40916c', 3); WD(F.S, u - 2.2, u + 2.2, 10, 12.4, '#52b788', 3); WD(F.S, u - 1, u + 1, 12.4, 13.6, '#52b788', 3); }
        base(F.E, '#a0e3f8');
        WD(F.E, F.E.u0, F.E.u1, 0, 5, '#2d6a4f', 2);
        for (let u = F.E.u0 + 0.6; u < F.E.u1 - 1; u += 1.8) { const y = 1 + R() * 3.2; WD(F.E, u, u + 0.6, y, y + 0.6, rp(['#ff8fab', '#ffd60a', '#ffffff']), 3); }
        {
            const Q = q[0]!;
            B(Q.x0 + 9, 0, Q.z0 + 8, Q.x0 + 11.5, 9, Q.z0 + 10.5, '#7f5539'); B(Q.x0 + 5, 8, Q.z0 + 4, Q.x0 + 15.5, 13, Q.z0 + 14.5, '#40916c'); B(Q.x0 + 6.5, 13, Q.z0 + 5.5, Q.x0 + 14, 16, Q.z0 + 13, '#52b788');
            block(Q.x0, 0, Q.z1 - 1.2, Q.x1 - 3, 3, Q.z1 - 0.8);
            for (let x = Q.x0 + 0.2; x < Q.x1 - 3.4; x += 1.4) B(x, 0, Q.z1 - 1.2, x + 0.6, 3, Q.z1 - 0.8, '#ffffff', false);
            B(Q.x0, 1.6, Q.z1 - 1.25, Q.x1 - 3, 2.1, Q.z1 - 0.75, '#ffffff', false);
        }
        { const Q = q[1]!; for (let i = 0; i < 3; i++) { const z = Q.z0 + 3 + i * 6, x0 = Q.x0 + 4, x1 = Q.x1 - 4; B(x0, 0, z, x1, 1.6, z + 2.4, '#bc6c25'); for (let x = x0 + 0.4; x < x1 - 0.6; x += 1.1) { B(x + 0.2, 1.6, z + 1, x + 0.4, 2.6, z + 1.2, '#2d6a4f', false); B(x, 2.6, z + 0.8, x + 0.7, 3.2, z + 1.5, CONF[(i * 3 + Math.round(Math.abs(x))) % 4]!, false); } } }
        {
            const Q = q[2]!;
            B(Q.x0 + 3, 0, Q.z1 - 3, Q.x0 + 13, 1.8, Q.z1 - 0.5, '#386641'); B(Q.x0 + 3, 1.8, Q.z1 - 1.1, Q.x0 + 13, 4.2, Q.z1 - 0.5, '#386641');
            B(Q.x1 - 6, 0, Q.z0 + 4, Q.x1 - 4, 3, Q.z0 + 6, '#adb5bd'); B(Q.x1 - 7.5, 3, Q.z0 + 2.5, Q.x1 - 2.5, 3.8, Q.z0 + 7.5, '#ced4da'); FD(Q.x1 - 7, Q.z0 + 3, Q.x1 - 3, Q.z0 + 7, '#4cc9f0', 1);
            const gx = Q.x0 + 6, gz = Q.z0 + 6;
            B(gx - 0.8, 0, gz - 0.8, gx + 0.8, 1.8, gz + 0.8, '#3a86ff'); B(gx - 0.6, 1.8, gz - 0.6, gx + 0.6, 2.8, gz + 0.6, '#ffd6a5'); B(gx - 0.62, 1.6, gz + 0.1, gx + 0.62, 2.3, gz + 0.65, '#ffffff', false); B(gx - 0.7, 2.8, gz - 0.7, gx + 0.7, 3.4, gz + 0.7, '#d62828'); B(gx - 0.35, 3.4, gz - 0.35, gx + 0.35, 4.2, gz + 0.35, '#d62828');
        }
        {
            const Q = q[3]!;
            B(Q.x1 - 9, 0, Q.z1 - 8.5, Q.x1 - 0.5, 8, Q.z1, '#e76f51'); B(Q.x1 - 9.5, 8, Q.z1 - 9, Q.x1, 9, Q.z1, '#264653');
            B(Q.x1 - 6.5, 0, Q.z1 - 8.57, Q.x1 - 3, 5.5, Q.z1 - 8.5, '#f4a261', false); B(Q.x1 - 8.2, 4.5, Q.z1 - 8.57, Q.x1 - 7.2, 5.5, Q.z1 - 8.5, '#bde0fe', false);
            for (let i = 0; i < 3; i++) { const x = Q.x0 + 2 + i * 5; B(x, 0, Q.z0 + 3, x + 4, 0.6, Q.z0 + 9, '#6f4518'); for (let k = 0; k < 6; k++) B(x + 0.3 + (k % 3) * 1.2, 0.6, Q.z0 + 3.5 + (k >> 1) * 1.6, x + 1.1 + (k % 3) * 1.2, 1.4, Q.z0 + 4.3 + (k >> 1) * 1.6, ['#ff006e', '#ffbe0b', '#c77dff'][i]!, false); }
            B(Q.x0 + 3, 0, Q.z1 - 5, Q.x0 + 7, 1.6, Q.z1 - 2.5, '#d62828');
        }
    }
    // ---------------- Canvas Studio ----------------
    {
        const m = rH, F = m.F, q = m.q;
        flo(m, '#c68b59');
        for (let x = m.x0 + 0.5, i = 0; x < m.x1 - 0.51; x += 2, i++) if (i % 2) FD(x, m.z0 + 0.5, x + 2, m.z1 - 0.5, '#b5764a');
        for (let i = 0; i < 44; i++) { const x = lerp(m.x0 + 2, m.x1 - 3, R()), z = lerp(m.z0 + 2, m.z1 - 3, R()), s = 0.5 + R() * 1.2; FD(x, z, x + s, z + s, rp(CONF), 2); }
        for (const s of ['N', 'S', 'E', 'W'] as const) base(F[s], '#fbfbf8');
        field(F.N, -29, -8, 3, 17, ['#e76f51', '#f4a261', '#e9c46a']); field(F.N, 8, 29, 3, 17, ['#264653', '#2a9d8f', '#8ab17d']);
        WD(F.S, -26, 26, 2, 18, '#1d1d22', 2);
        for (let i = 0; i < 80; i++) { const u = lerp(-25.5, 24.5, R()), y = lerp(2.5, 16.8, R()), s = 0.4 + R() * 1.2; WD(F.S, u, u + s, y, y + s, rp(CONF), 3); }
        nested(F.W, 41, 9.5, [14, 10.5, 7, 3.5], ['#ffbe0b', '#fb5607', '#ff006e', '#8338ec']); nested(F.W, 74, 9.5, [14, 10.5, 7, 3.5], ['#06d6a0', '#118ab2', '#073b4c', '#ffd166']);
        nested(F.E, 41, 9.5, [14, 10.5, 7, 3.5], ['#ff8fab', '#ffffff', '#ff8fab', '#ffffff']); nested(F.E, 74, 9.5, [14, 10.5, 7, 3.5], ['#3a86ff', '#ffbe0b', '#3a86ff', '#ffbe0b']);
        const easel = (x: number, z: number, cols: string[]) => {
            block(x - 2.2, 0, z - 0.9, x + 2.2, 6.2, z + 0.9); B(x - 1.9, 0, z - 0.2, x - 1.6, 6.2, z + 0.1, '#8d5a2b', false); B(x + 1.6, 0, z - 0.2, x + 1.9, 6.2, z + 0.1, '#8d5a2b', false); B(x - 0.15, 0, z - 1.6, x + 0.15, 5.8, z - 1.3, '#8d5a2b', false);
            B(x - 2.2, 2.4, z + 0.1, x + 2.2, 2.7, z + 0.6, '#8d5a2b', false); B(x - 2, 2.7, z + 0.1, x + 2, 5.9, z + 0.35, cols[0]!, false); B(x - 1.6, 3.1, z + 0.35, x + 0.2, 4.6, z + 0.42, cols[1]!, false); B(x - 0.4, 4.2, z + 0.35, x + 1.6, 5.5, z + 0.42, cols[2]!, false);
        };
        { const Q = q[0]!; easel(Q.x0 + 4, Q.z0 + 9, ['#ffffff', '#ff006e', '#3a86ff']); easel(Q.x0 + 11, Q.z0 + 9, ['#ffbe0b', '#8338ec', '#06d6a0']); easel(Q.x0 + 18, Q.z0 + 9, ['#1d1d22', '#ffbe0b', '#ff006e']); easel(Q.x0 + 11, Q.z1 - 3, ['#a8dadc', '#e63946', '#1d3557']); }
        {
            const Q = q[1]!;
            FD(Q.x0 + 3, Q.z0 + 3, Q.x1 - 3, Q.z1 - 3, '#dee2e6', 2);
            for (let i = 0; i < 14; i++) { const x = lerp(Q.x0 + 3.5, Q.x1 - 4.5, R()), z = lerp(Q.z0 + 3.5, Q.z1 - 4.5, R()); FD(x, z, x + 0.8, z + 0.8, rp(CONF), 3); }
            B(Q.x0 + 6, 0, Q.z0 + 7, Q.x1 - 6, 3, Q.z0 + 11, '#f8f9fa');
            for (let i = 0; i < 9; i++) { const x = Q.x0 + 6.6 + i * 1.3; B(x, 3, Q.z0 + 8.3, x + 0.8, 4, Q.z0 + 9.1, CONF[i % 7]!); }
        }
        {
            const Q = q[2]!; for (let k = 0; k < 5; k++) { const x = Q.x0 + 2 + k * 3.4, c1 = rp(CONF), c2 = rp(RB); B(x, 0.3, Q.z1 - 11, x + 0.35, 2.6, Q.z1 - 4, c1); B(x, 2.6, Q.z1 - 11, x + 0.35, 5, Q.z1 - 4, c2); }
            B(Q.x0 + 1.5, 0, Q.z1 - 11.5, Q.x0 + 17.6, 0.3, Q.z1 - 3.5, '#6c584c'); B(Q.x0 + 1.5, 5, Q.z1 - 11.5, Q.x0 + 17.6, 5.3, Q.z1 - 11.2, '#6c584c', false); B(Q.x0 + 1.5, 5, Q.z1 - 3.8, Q.x0 + 17.6, 5.3, Q.z1 - 3.5, '#6c584c', false);
        }
        {
            const Q = q[3]!;
            for (let k = 0; k < 3; k++) B(Q.x1 - 0.5 - (k + 1) * 0.45, 0, Q.z0 + 2 + k * 1.2, Q.x1 - 0.5 - k * 0.45, 7 - k, Q.z0 + 9 + k * 1.2, ['#ffbe0b', '#06d6a0', '#ff006e'][k]!);
            B(Q.x0 + 4, 0, Q.z1 - 6, Q.x0 + 4.3, 8, Q.z1 - 5.7, '#adb5bd'); B(Q.x0 + 6.5, 0, Q.z1 - 6, Q.x0 + 6.8, 8, Q.z1 - 5.7, '#adb5bd'); block(Q.x0 + 4, 0, Q.z1 - 6.2, Q.x0 + 6.8, 8, Q.z1 - 5.5);
            for (let y = 1; y < 8; y += 1.5) B(Q.x0 + 4.3, y, Q.z1 - 5.95, Q.x0 + 6.5, y + 0.25, Q.z1 - 5.75, '#adb5bd', false);
            for (let i = 0; i < 5; i++) cyl(Q.x0 + 10 + (i % 3) * 2.2, Q.z1 - 4 - (i >> 1) * 2.4, 0.8, 0, 1.6, RB[i * 2 % 8]!);
        }
    }
    // ---------------- Lounge ----------------
    {
        const m = rI, F = m.F, q = m.q;
        flo(m, '#6f4e37');
        for (const s of ['N', 'S', 'E', 'W'] as const) { base(F[s], '#2a9d8f'); WD(F[s], F[s].u0, F[s].u1, 0, 9, '#e9c46a', 2); WD(F[s], F[s].u0, F[s].u1, 9, 9.6, '#ffffff', 3); }
        {
            const Q = q[2]!;
            const RS = ['#f4a261', '#e76f51', '#f6bd60', '#ff5d8f']; for (let i = 0; i < 9; i++) FD(Q.x0 + 2 + i * 2, Q.z0 + 1, Q.x0 + 4 + i * 2, Q.z1 - 5, RS[i % 4]!);
            const x = Q.x0 + 4, z1 = Q.z1;
            B(x, 0, z1 - 4.5, x + 15, 2, z1, '#f4a261'); B(x, 2, z1 - 1.2, x + 15, 5.5, z1, '#e76f51'); B(x - 1.2, 0, z1 - 4.5, x, 3.4, z1, '#e76f51'); B(x + 15, 0, z1 - 4.5, x + 16.2, 3.4, z1, '#e76f51');
            for (let i = 0; i < 3; i++) B(x + 0.5 + i * 4.8, 2, z1 - 4.2, x + 4.8 + i * 4.8, 2.7, z1 - 1.3, ['#2a9d8f', '#e9c46a', '#264653'][i]!);
            B(x + 4, 0, Q.z0 + 5, x + 11, 1.8, Q.z0 + 9, '#264653');
            B(Q.x0 + 1, 0, Q.z0 + 3, Q.x0 + 4.5, 2, Q.z0 + 7, '#7209b7'); B(Q.x0 + 1, 2, Q.z0 + 3, Q.x0 + 2, 4.6, Q.z0 + 7, '#7209b7');
        }
        {
            const Q = q[0]!;
            B(Q.x0 + 1.5, 0, Q.z0, Q.x0 + 19.5, 3.6, Q.z0 + 3, '#f8f9fa'); B(Q.x0 + 1.5, 3.6, Q.z0, Q.x0 + 19.5, 3.9, Q.z0 + 3.1, '#495057');
            B(Q.x0 + 19.5, 0, Q.z0, Q.x0 + 23.5, 8, Q.z0 + 3.4, '#e63946'); B(Q.x0 + 19.55, 4.6, Q.z0 + 3.4, Q.x0 + 23.45, 4.75, Q.z0 + 3.47, '#9d0208', false);
            B(Q.x0 + 1.5, 10, Q.z0, Q.x0 + 15.5, 13.5, Q.z0 + 2, '#ffffff');
            for (let i = 0; i < 15; i++) for (let j = 0; j < 3; j++) WD(F.N, Q.x0 + 1.5 + i * 1.2, Q.x0 + 2.7 + i * 1.2, 3.9 + j * 1.2, 5.1 + j * 1.2, (i + j) % 2 ? '#e63946' : '#ffffff', 4);
            B(Q.x0 + 8, 0, Q.z1 - 9, Q.x0 + 13, 3, Q.z1 - 5, '#8d6e63');
            B(Q.x0 + 5.5, 0, Q.z1 - 8, Q.x0 + 7.3, 1.8, Q.z1 - 6, '#3a86ff'); B(Q.x0 + 13.7, 0, Q.z1 - 8, Q.x0 + 15.5, 1.8, Q.z1 - 6, '#e63946');
        }
        {
            const Q = q[1]!;
            for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) FD(Q.x0 + 3 + i * 2, Q.z0 + 3 + j * 2, Q.x0 + 5 + i * 2, Q.z0 + 5 + j * 2, (i + j) % 2 ? '#ffffff' : '#2a9d8f');
            const bx0 = Q.x1 - 3, bx1 = Q.x1, bz0 = Q.z0 + 1, bz1 = Q.z1 - 1;
            block(bx0, 0, bz0, bx1, 12, bz1); B(bx0, 0, bz0, bx1, 12, bz0 + 0.4, '#6b4423', false); B(bx0, 0, bz1 - 0.4, bx1, 12, bz1, '#6b4423', false); B(bx1 - 0.3, 0, bz0, bx1, 12, bz1, '#6b4423', false);
            for (let k = 0; k <= 5; k++) B(bx0, k * 2.4, bz0, bx1, k * 2.4 + 0.25, bz1, '#6b4423', false);
            for (let k = 0; k < 5; k++) for (let z = bz0 + 0.5; z < bz1 - 1;) { const w = 0.45 + R() * 0.45, h = 1.5 + R() * 0.6; B(bx0 + 0.3, k * 2.4 + 0.25, z, bx1 - 0.35, k * 2.4 + 0.25 + h, z + w, hsl(Math.floor(R() * 12) / 12, 0.7, 0.35 + Math.floor(R() * 3) * 0.12), false); z += w + 0.05; }
            B(Q.x0 + 2, 0, Q.z0 + 2, Q.x0 + 2.6, 7, Q.z0 + 2.6, '#343a40'); B(Q.x0 + 1, 7, Q.z0 + 1, Q.x0 + 3.6, 9, Q.z0 + 3.6, '#ffd166');
        }
        {
            const Q = q[3]!;
            B(Q.x1 - 15, 0, Q.z1 - 2.5, Q.x1 - 3, 2.4, Q.z1, '#264653'); B(Q.x1 - 14, 2.4, Q.z1 - 1, Q.x1 - 4, 8, Q.z1 - 0.4, '#111111'); B(Q.x1 - 13.6, 2.8, Q.z1 - 1.07, Q.x1 - 4.4, 7.6, Q.z1 - 1, '#1b263b', false);
            B(Q.x0 + 4, 0, Q.z1 - 10, Q.x0 + 8, 2, Q.z1 - 6, '#ff5d8f'); B(Q.x0 + 4.4, 2, Q.z1 - 7.4, Q.x0 + 7.6, 3.4, Q.z1 - 6, '#ff5d8f');
            for (const [px, pz] of [[Q.x1 - 2, Q.z0 + 2], [Q.x0 + 2, Q.z1 - 2]] as const) { B(px - 1.2, 0, pz - 1.2, px + 1.2, 2, pz + 1.2, '#bc6c25'); B(px - 1.6, 2, pz - 1.6, px + 1.6, 4.5, pz + 1.6, '#2d6a4f'); B(px - 0.9, 4.5, pz - 0.9, px + 0.9, 6.4, pz + 0.9, '#40916c'); }
            B(Q.x0 + 12, 0, Q.z0 + 4, Q.x0 + 15, 1.6, Q.z0 + 7, '#e9c46a'); B(Q.x0 + 12, 0.5, Q.z0 + 3.94, Q.x0 + 15, 1.0, Q.z0 + 7.06, '#e76f51', false);
        }
    }
    world.flush(parent);
    return {
        rooms, boxes, meshes,
        dispose() { for (const m of meshes) m.removeFromParent(); meshes.length = 0; for (const o of own) o.dispose(); own.length = 0; boxes.clear(); },
    };
}
