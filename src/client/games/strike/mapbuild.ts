// Builds a map into a World: walls, floors, crates, signs and the spawn barriers on Ridgepoint, and the whole of
// Sandstone (the old desert town). The same boxes in the same places on every screen, so collisions and shots agree.
// It needs materials (and, for signs and textures, a document); the tests pass plain colour materials.

import * as THREE from 'three';
import type { MatOpts } from '../../engine/materials';
import type { Solid, TiledMaterial, World } from '../../engine/world';
import type { MapId } from './info';
import { barrierSpecs, BOUNDS, cellInSite, TCS, TH, TMAP, TW, WALL_H } from './maps';

export interface MapTextures { plaster: THREE.Texture; sidewalk: THREE.Texture; tile: THREE.Texture; wood: THREE.Texture }

export interface MapKit {
    world: World;
    cmat(color: string, o?: MatOpts): TiledMaterial;
    /** null in tests: plain colours */
    tex: MapTextures | null;
    /** a sign facing +z turned by rotY (null in tests) */
    sign: ((x: number, y: number, z: number, w: number, h: number, text: string, sub: string, bg: string, rotY?: number) => void) | null;
    /** where loose meshes go (the barriers' glow) */
    parent: THREE.Object3D;
    /** build less (low quality): no window frames, beams or wires */
    low: boolean;
}

/** a glowing wall at a spawn exit; `up` puts it in the way, else it's moved far below the map */
export interface Barrier { s: Solid; mesh: THREE.Mesh; y0: number; y1: number; side: 'atk' | 'def' }

export function setBarrier(b: Barrier, up: boolean): void {
    b.s.y0 = up ? b.y0 : -200; b.s.y1 = up ? b.y1 : -199; b.mesh.visible = up;
}

export function buildMap(id: MapId, K: MapKit): Barrier[] {
    return id === 'ridge' ? buildRidge(K) : (buildSand(K), []);
}

function buildRidge(K: MapKit): Barrier[] {
    const { world } = K, T = K.tex;
    const P = (c: string) => K.cmat(c, { map: T?.plaster, tile: 10, rough: 0.9 });
    const wallA = P('#d9a066'), wallB = P('#7fa7c9'), wallM = P('#c9c2b4'), wallS = P('#a9b0b8'), trimA = K.cmat('#8e4b1f'), trimB = K.cmat('#2f5577'), trimM = K.cmat('#6e675c');
    const floor = K.cmat('#b8b2a6', { map: T?.sidewalk, tile: 8, rough: 0.9 });
    const siteA = K.cmat('#e8b27a', { map: T?.tile, tile: 8, rough: 0.8 }), siteB = K.cmat('#8fc3e6', { map: T?.tile, tile: 8, rough: 0.8 });
    const spawnA = K.cmat('#e57373', { rough: 0.85 }), spawnD = K.cmat('#64b5f6', { rough: 0.85 });
    const crate = K.cmat('#a87a45', { map: T?.wood, tile: 3 }), crate2 = K.cmat('#7a8a5a', { map: T?.wood, tile: 3 });
    const { x0, z0 } = BOUNDS.ridge, WH = WALL_H;
    const cx0 = (cx: number) => x0 + cx * TCS, cz0 = (cy: number) => z0 + cy * TCS;
    // which material a wall uses depends on where it is
    const zoneMat = (cx: number, cy: number): [TiledMaterial, TiledMaterial] => cx <= 10 && cy <= 10 ? [wallA, trimA] : cx >= 21 && cy <= 10 ? [wallB, trimB] : cy >= 20 ? [wallS, trimM] : [wallM, trimM];
    world.solid(x0 - 4, -1, z0 - 4, x0 + TW * TCS + 4, 0, z0 + TH * TCS + 4, floor);
    for (let cy = 0; cy < TH; cy++) {
        let cx = 0;
        while (cx < TW) {
            if (TMAP[cy]![cx] !== '#') { cx++; continue; }
            const [m, tm] = zoneMat(cx, cy); let e = cx;
            while (e + 1 < TW && TMAP[cy]![e + 1] === '#' && zoneMat(e + 1, cy)[0] === m) e++;
            world.solid(cx0(cx), 0, cz0(cy), cx0(e + 1), WH, cz0(cy + 1), m);
            world.deco(cx0(cx) - 0.15, WH, cz0(cy) - 0.15, cx0(e + 1) + 0.15, WH + 0.6, cz0(cy + 1) + 0.15, tm);
            cx = e + 1;
        }
    }
    // floors that tell you where you are
    for (let cy = 0; cy < TH; cy++) for (let cx = 0; cx < TW; cx++) {
        const c = TMAP[cy]![cx]!, fm = c === 'A' ? siteA : c === 'B' ? siteB : c === 'a' ? spawnA : c === 'd' ? spawnD : null;
        if (fm) world.deco(cx0(cx), -0.5, cz0(cy), cx0(cx + 1), 0.03, cz0(cy + 1), fm);
        if (c === 'c' || c === 'k') {
            const inS = cellInSite(cx, cy);
            if (inS) world.deco(cx0(cx), -0.5, cz0(cy), cx0(cx + 1), 0.03, cz0(cy + 1), inS === 'A' ? siteA : siteB);
            const mx = cx0(cx) + TCS / 2, mz = cz0(cy) + TCS / 2, s = 2.9, mm = (cx + cy) % 2 ? crate : crate2;
            world.solid(mx - s, 0, mz - s, mx + s, 3.7, mz + s, mm);
            if (c === 'k') world.solid(mx - s + 0.4, 3.7, mz - s + 0.4, mx + s - 0.4, 7.4, mz + s - 0.4, mm);
        }
    }
    // spawn barriers: glowing walls that drop when the buy phase ends
    const out: Barrier[] = [];
    for (const b of barrierSpecs()) {
        const s = world.solid(b.x0, 0, b.z - 0.5, b.x1, WH, b.z + 0.5, null);
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.x1 - b.x0, WH, 1), new THREE.MeshBasicMaterial({ color: b.side === 'atk' ? '#ff6b5a' : '#5fb8ff', transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }));
        mesh.position.set((b.x0 + b.x1) / 2, WH / 2, b.z); K.parent.add(mesh);
        const bar: Barrier = { s, mesh, y0: 0, y1: WH, side: b.side };
        setBarrier(bar, false);
        out.push(bar);
    }
    // big site letters on the walls (and the mid sign)
    if (K.sign) {
        K.sign(cx0(5), 9, cz0(0) + TCS + 0.06, 14, 2.6, 'A SITE', 'PLANT THE CORE HERE', '#c0602a');
        K.sign(cx0(26), 9, cz0(0) + TCS + 0.06, 14, 2.6, 'B SITE', 'PLANT THE CORE HERE', '#2f6f9f');
        K.sign(cx0(7) - 0.06, 8, cz0(14), 12, 2.4, 'A MAIN', 'SITE A AHEAD', '#c0602a', -Math.PI / 2);
        K.sign(cx0(25) + 0.06, 8, cz0(14), 12, 2.4, 'B MAIN', 'SITE B AHEAD', '#2f6f9f', Math.PI / 2);
        K.sign(cx0(12) + 0.06, 8, cz0(12) + 4, 10, 2.2, 'MID', '', '#555b63', Math.PI / 2);
    }
    return out;
}

/** Sandstone: the old Laser Arena map, a walled desert town (centred on the origin) */
function buildSand(K: MapKit): void {
    const { world, low } = K, T = K.tex;
    const P = (c: string) => K.cmat(c, { map: T?.plaster, tile: 10, rough: 0.9 });
    const sand = P('#ecd6a4'), adobe = P('#de8b45'), adobe2 = P('#c9733a'), adobe3 = P('#e6a660'), trim = K.cmat('#8e3b1f'), win = K.cmat('#4a2412'), viga = K.cmat('#6b4426');
    const crate = K.cmat('#a87a45', { map: T?.wood, tile: 3 }), cloth = ['#e74c3c', '#2e86de', '#27ae60', '#f1c40f'].map((c) => K.cmat(c));
    const fruit = ['#ff9f43', '#ee5253', '#feca57', '#10ac84', '#c8d6e5'];
    let fi = 0;
    const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: TiledMaterial) => world.solid(x0, y0, z0, x1, y1, z1, m);
    const dec = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: TiledMaterial) => world.deco(x0, y0, z0, x1, y1, z1, m);
    // windows + roof beams on every face of a block
    const dress = (x0: number, z0: number, x1: number, z1: number, h: number) => {
        dec(x0 - 0.3, h, z0 - 0.3, x1 + 0.3, h + 0.7, z1 + 0.3, trim);
        if (low) return;
        for (const [a, b, z, out] of [[x0, x1, z0, -1], [x0, x1, z1, 1]] as const) for (let x = a + 3; x < b - 3; x += 7) { if (h > 9) dec(x, 4, z + (out < 0 ? -0.2 : 0), x + 2.6, 7.2, z + (out < 0 ? 0 : 0.2), win); dec(x + 0.8, h - 1.4, z + (out < 0 ? -1 : 0), x + 1.5, h - 0.8, z + (out < 0 ? 0 : 1), viga); }
        for (const [a, b, x, out] of [[z0, z1, x0, -1], [z0, z1, x1, 1]] as const) for (let z = a + 3; z < b - 3; z += 7) { if (h > 9) dec(x + (out < 0 ? -0.2 : 0), 4, z, x + (out < 0 ? 0 : 0.2), 7.2, z + 2.6, win); dec(x + (out < 0 ? -1 : 0), h - 1.4, z + 0.8, x + (out < 0 ? 0 : 1), h - 0.8, z + 1.5, viga); }
    };
    const block = (x0: number, z0: number, x1: number, z1: number, h: number, m: TiledMaterial) => { box(x0, 0, z0, x1, h, z1, m); dress(x0, z0, x1, z1, h); };
    // a hollow building with doorways: doors = [[side, center]] where side is n/s/e/w
    const room = (x0: number, z0: number, x1: number, z1: number, h: number, m: TiledMaterial, doors: [string, number][]) => {
        const Tk = 1, DW = 3.2, DH = 8;
        const gaps = (side: string) => doors.filter((d) => d[0] === side).map((d) => d[1]);
        const wallX = (z: number, side: string) => { let a = x0; for (const c of [...gaps(side), x1 + 99].sort((p, q) => p - q)) { const b = Math.min(c - DW, x1); if (b > a) box(a, 0, z, b, h, z + Tk, m); if (c < x1) box(c - DW, DH, z, c + DW, h, z + Tk, m); a = c + DW; } };
        const wallZ = (x: number, side: string) => { let a = z0 + Tk; for (const c of [...gaps(side), z1 + 99].sort((p, q) => p - q)) { const b = Math.min(c - DW, z1 - Tk); if (b > a) box(x, 0, a, x + Tk, h, b, m); if (c < z1) box(x, DH, c - DW, x + Tk, h, c + DW, m); a = c + DW; } };
        wallX(z0, 'n'); wallX(z1 - Tk, 's'); wallZ(x0, 'w'); wallZ(x1 - Tk, 'e');
        box(x0, h, z0, x1, h + 1, z1, m);
        dress(x0, z0, x1, z1, h + 1);
        box(x0 + 3, 0, z0 + 3, x0 + 6, 3, z0 + 6, crate); box(x1 - 7, 0, z1 - 6, x1 - 4, 3, z1 - 3, crate);
    };
    const crateAt = (x: number, z: number, s = 2.6, stack = false) => { box(x - s / 2, 0, z - s / 2, x + s / 2, s, z + s / 2, crate); if (stack) box(x - s / 2 + 0.3, s, z - s / 2 + 0.3, x + s / 2 - 0.3, s * 1.85, z + s / 2 - 0.3, crate); };
    const stairs = (x0: number, x1: number, z0: number, z1: number, axis: 'x' | 'z', dir: number, top: number) => {   // a straight flight rising along axis in direction dir
        const n = Math.ceil(top / 0.95);
        for (let k = 0; k < n; k++) {
            const y = Math.min(top, (k + 1) * 0.95), a = k * 1.1, b = a + 1.1;
            if (axis === 'x') { const xa = dir > 0 ? x0 + a : x1 - b, xb = dir > 0 ? x0 + b : x1 - a; box(xa, Math.max(0, y - 1.6), z0, xb, y, z1, adobe2); }
            else { const za = dir > 0 ? z0 + a : z1 - b, zb = dir > 0 ? z0 + b : z1 - a; box(x0, Math.max(0, y - 1.6), za, x1, y, zb, adobe2); }
        }
    };
    const arch = (x: number, z0: number, z1: number, alongZ: boolean) => {   // two piers and a lintel spanning a street
        if (alongZ) { box(x - 1.5, 0, z0, x + 1.5, 12, z0 + 2.5, adobe2); box(x - 1.5, 0, z1 - 2.5, x + 1.5, 12, z1, adobe2); box(x - 1.5, 9, z0 + 2.5, x + 1.5, 12, z1 - 2.5, adobe2); dec(x - 1.8, 12, z0 - 0.3, x + 1.8, 12.7, z1 + 0.3, trim); dec(x - 1.6, 8.4, z0 + 2.5, x + 1.6, 9, z1 - 2.5, trim); }
        else { box(z0, 0, x - 1.5, z0 + 2.5, 12, x + 1.5, adobe2); box(z1 - 2.5, 0, x - 1.5, z1, 12, x + 1.5, adobe2); box(z0 + 2.5, 9, x - 1.5, z1 - 2.5, 12, x + 1.5, adobe2); dec(z0 - 0.3, 12, x - 1.8, z1 + 0.3, 12.7, x + 1.8, trim); dec(z0 + 2.5, 8.4, x - 1.6, z1 - 2.5, 9, x + 1.6, trim); }
    };
    const stall = (x: number, z: number, c: TiledMaterial) => {
        box(x - 3, 0, z - 1.5, x + 3, 2.6, z + 1.5, viga);
        for (const [dx, dz] of [[-3, -2], [3, -2], [-3, 2], [3, 2]] as const) box(x + dx - 0.2, 0, z + dz - 0.2, x + dx + 0.2, 6, z + dz + 0.2, viga);
        dec(x - 3.6, 6, z - 2.6, x + 3.6, 6.4, z + 2.6, c);
        if (!low) for (let i = 0; i < 5; i++) dec(x - 2.4 + i * 1.1, 2.6, z - 0.6, x - 1.6 + i * 1.1, 3.3, z + 0.4, K.cmat(fruit[(fi++) % fruit.length]!));
    };
    // ground + outer wall
    box(-86, -1, -86, 86, 0, 86, sand);
    box(-86, 0, -86, 86, 15, -80, adobe2); box(-86, 0, 80, 86, 15, 86, adobe2); box(-86, 0, -80, -80, 15, 80, adobe2); box(80, 0, -80, 86, 15, 80, adobe2);
    for (let x = -84; x < 84; x += 6) { dec(x, 15, -86, x + 3, 16.5, -80, adobe2); dec(x, 15, 80, x + 3, 16.5, 86, adobe2); dec(-86, 15, x, -80, 16.5, x + 3, adobe2); dec(80, 15, x, 86, 16.5, x + 3, adobe2); }
    // north-west
    block(-80, -80, -52, -56, 13, adobe);
    room(-46, -74, -18, -50, 10, adobe3, [['s', -32], ['e', -62]]);
    block(-80, -46, -58, -18, 10, adobe2);
    stall(-34, -30, cloth[0]!); crateAt(-24, -40, 2.6, true); crateAt(-48, -24); crateAt(-50, -38);
    // north-east: the tower (stairs to a sniper roof) and friends
    block(40, -62, 56, -46, 24, adobe);
    stairs(40, 62, -46, -42, 'x', -1, 24);
    for (const [x0, z0, x1, z1] of [[40, -62, 56, -61], [40, -62, 41, -46], [55, -62, 56, -46]] as const) box(x0, 24, z0, x1, 25.6, z1, adobe);
    block(16, -80, 34, -56, 10, adobe2);
    block(62, -80, 80, -64, 12, adobe3);
    box(18, 0, -40, 34, 3, -38.5, adobe2); crateAt(66, -30, 2.6, true); crateAt(28, -24); stall(28, -30, cloth[1]!);
    // south-west
    room(-74, 18, -46, 46, 10, adobe, [['n', -60], ['e', 32]]);
    block(-40, 52, -16, 80, 12, adobe2);
    block(-80, 52, -56, 80, 10, adobe3);
    crateAt(-30, 26, 2.6, true); crateAt(-22, 40); crateAt(-38, 44); stall(-28, 32, cloth[2]!);
    // south-east: two roofs joined by a bridge, stairs from the street
    block(18, 18, 40, 38, 9, adobe3);
    block(52, 16, 76, 40, 9, adobe);
    box(40, 8.2, 24, 52, 9, 30, viga);
    stairs(18, 40, 38, 42, 'x', -1, 9);
    block(16, 52, 44, 80, 11, adobe2);
    block(56, 56, 80, 80, 10, adobe3);
    stall(30, 46, cloth[3]!); crateAt(62, 48, 2.6, true); crateAt(48, 46);
    // arches over the main streets
    arch(-32, -10, 10, true); arch(32, -10, 10, true); arch(-34, -10, 10, false); arch(34, -10, 10, false);
    // the well in the middle
    box(-3, 0, -3, 3, 2.4, 3, adobe2);
    dec(-2.4, 2.39, -2.4, 2.4, 2.45, 2.4, K.cmat('#2f7fb5'));
    for (const [dx, dz] of [[-2.6, -2.6], [2.2, -2.6], [-2.6, 2.2], [2.2, 2.2]] as const) box(dx, 2.4, dz, dx + 0.4, 7, dz + 0.4, viga);
    dec(-3.4, 7, -3.4, 3.4, 7.5, 3.4, viga);
    // cover on the streets
    for (const [x, z, st] of [[-18, -5, 0], [18, 5, 1], [-60, 4, 0], [60, -4, 1], [-5, -24, 0], [5, 24, 0], [-5, 64, 1], [5, -66, 0], [-66, -6, 1], [66, 6, 0], [-50, 64, 0], [48, -70, 0]] as const) crateAt(x, z, 2.6, !!st);
    const post = K.cmat('#7a5a3a');
    for (const [x, z] of [[-14, 14], [14, -14], [-46, 6], [46, -6]] as const) box(x - 1, 0, z - 1, x + 1, 2.8, z + 1, post);
    // power poles and wires along the main street
    const wire = K.cmat('#222222');
    for (let x = -72; x <= 72; x += 24) for (const z of [-8.5, 8.5]) {
        box(x - 0.3, 0, z - 0.3, x + 0.3, 17, z + 0.3, viga);
        dec(x - 0.15, 15.6, z - 1.6, x + 0.15, 16, z + 1.6, viga);
        if (x < 72 && !low) for (const w of [-1.3, 1.3]) dec(x, 15.9, z + w - 0.04, x + 24, 15.98, z + w + 0.04, wire);
    }
}
