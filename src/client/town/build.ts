// Building Wobble Town: the roads, the shop row with its interiors, the park, the obby, the parking lot, the houses
// on Park Avenue, street lights, trees and the hills. Ported box for box from the old game. Every number here was
// placed by hand; keep them.

import * as THREE from 'three';
import { mat, type MaterialLib, type MatOpts, type StdMat } from '../engine/materials';
import { pick, type Rng } from '../engine/math';
import { makeTownTextures, signTex, type TownTextures } from '../engine/textures';
import type { SeatLike } from '../engine/character';
import type { World } from '../engine/world';

export type Seat = SeatLike;

/** something you can press E (or tap) on in town */
export interface Interactable {
    x: number; y: number; z: number;
    /** how close you need to be */
    r: number;
    /** where the prompt floats, above the position */
    h?: number;
    /** the action ("Play") and what it's on ("Wobble Kart") */
    text: string;
    obj: string;
    act: () => void;
    /** hide it for now without removing it */
    enabled?: () => boolean;
}

export function makeTownMaterials(lib: MaterialLib, T: TownTextures) {
    const o = <M extends StdMat>(m: M) => lib.own(m);
    return {
        asphalt: o(mat('#ffffff', { map: T.asphalt, tile: 16, rough: 0.9 })),
        sidewalk: o(mat('#ffffff', { map: T.sidewalk, tile: 8, rough: 0.85 })),
        curb: o(mat('#b9bcc1', { rough: 0.85 })),
        white: o(mat('#f5f5f5', { rough: 0.6, noShadow: true })),
        yellow: o(mat('#f6c90e', { rough: 0.6, noShadow: true })),
        path: o(mat('#e4d6b4', { rough: 0.9, noShadow: true })),
        plaster: o(mat('#ffffff', { map: T.plaster, tile: 8 })),
        brick: o(mat('#ffffff', { map: T.brick, tile: 8 })),
        concrete: o(mat('#c8cbcf', { rough: 0.85 })),
        darkConcrete: o(mat('#7d8188', { rough: 0.85 })),
        roof: o(mat('#ffffff', { map: T.roof, tile: 12, rough: 0.9 })),
        glass: o(mat('#a8d8f0', { opacity: 0.32, rough: 0.05, metal: 0.2, noShadow: true })),
        window: o(mat('#9fc4dc', { rough: 0.15, metal: 0.3, emissive: '#ffcf6b', ei: 0 })),
        wood: o(mat('#ffffff', { map: T.wood, tile: 6 })),
        woodDark: o(mat('#6b4426', { rough: 0.8 })),
        tile: o(mat('#ffffff', { map: T.tile, tile: 8 })),
        checker: o(mat('#ffffff', { map: T.checker, tile: 8 })),
        carpet: o(mat('#ffffff', { map: T.carpet, tile: 8 })),
        metal: o(mat('#9aa1a9', { rough: 0.35, metal: 0.6 })),
        black: o(mat('#222326', { rough: 0.6 })),
        lamp: o(mat('#fff7d6', { emissive: '#ffe08a', ei: 0.2, noShadow: true })),
        trunk: o(mat('#7a5232', { rough: 0.9 })),
        lava: o(mat('#ffffff', { map: T.lava, tile: 10, emissive: '#ff5a00', ei: 0.8, rough: 1 })),
        water: o(mat('#3fa7e0', { opacity: 0.7, rough: 0.1, noShadow: true })),
        gold: o(mat('#ffcc33', { rough: 0.3, metal: 0.7, emissive: '#6b4a00', ei: 0.4 })),
        shingle: o(mat('#ffffff', { map: T.shingle, tile: 8, rough: 0.9 })),
    };
}
export type TownMaterials = ReturnType<typeof makeTownMaterials>;

/** what a builder (the town's own, or a minigame adding its spot) gets to work with */
export interface TownBuildContext {
    world: World;
    /** parent for meshes that aren't world boxes */
    root: THREE.Object3D;
    lib: MaterialLib;
    M: TownMaterials;
    tex: TownTextures;
    /** seeded, so the town is the same for everyone */
    rng: Rng;
    /** a shared material by colour */
    cmat(color: string, o?: MatOpts): StdMat;
    /** a flat sign facing +z (turn it with rotY); it glows a little at night */
    addSign(x: number, y: number, z: number, w: number, h: number, tex: THREE.Texture, rotY?: number): THREE.Mesh;
    signTex: typeof signTex;
    addSeat(x: number, y: number, z: number, yaw: number, label?: string): Seat;
    addInteractable(i: Interactable): () => void;
    /** a mesh owned by the town (freed with it) */
    addMesh<T extends THREE.Object3D>(m: T): T;
}

export interface TownLayout {
    spawn: THREE.Vector3;
    /** checkpoint name -> where you respawn */
    checkpoints: Record<string, THREE.Vector3>;
    hills: THREE.Mesh[];
}

/** the town's own minigame spots call this with the game's id */
export type GameSpot = (id: string) => void;

const STORES = [
    { name: 'SCOOPS', sub: 'ICE CREAM', wall: '#f8c8dc', accent: '#ff5fa2', floor: 'checker', kind: 'icecream' },
    { name: 'SNIP & STYLE', sub: 'HAIR SALON', wall: '#e6defa', accent: '#8e44ad', floor: 'tile', kind: 'salon' },
    { name: 'BEAN THERE', sub: 'CAFÉ', wall: '#e3cfb6', accent: '#6f4e37', floor: 'wood', kind: 'cafe' },
    { name: 'CORNER MARKET', sub: 'GROCERIES', wall: '#d6f5f0', accent: '#16a085', floor: 'tile', kind: 'market' },
    { name: 'PIXEL ARCADE', sub: 'GAMES', wall: '#35305c', accent: '#7b2ff7', floor: 'carpet', kind: 'arcade' },
    { name: 'SLICE', sub: 'PIZZA', wall: '#fbe3c4', accent: '#e74c3c', floor: 'checker', kind: 'pizza' },
    { name: 'BOOK NOOK', sub: 'BOOKS', wall: '#efe4d2', accent: '#2e7d32', floor: 'wood', kind: 'books' },
    { name: 'TOWN BANK', sub: 'SAVINGS & LOANS', wall: '#dfe4e8', accent: '#34495e', floor: 'tile', kind: 'bank' },
] as const;

export const SPAWN = new THREE.Vector3(-44, 0.4, 62);

export function buildTown(c: TownBuildContext, spot: GameSpot): TownLayout {
    const { world: W, M, rng, cmat, root } = c;
    const solid = W.solid.bind(W), deco = W.deco.bind(W);
    const rnd = rng;
    const layout: TownLayout = { spawn: SPAWN.clone(), checkpoints: {}, hills: [] };

    // ---------- ground ----------
    const gTex = c.lib.own(c.tex.grass.clone()); gTex.needsUpdate = true; gTex.repeat.set(70, 70);
    const ground = c.addMesh(new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), c.lib.own(new THREE.MeshStandardMaterial({ map: gTex, roughness: 0.95 }))));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    ground.matrixAutoUpdate = false; ground.updateMatrix();

    // ---------- roads ----------
    deco(-300, -0.2, -12, 300, 0.02, 12, M.asphalt);                     // Main Street
    deco(48, -0.2, 12, 72, 0.02, 240, M.asphalt);                        // Park Avenue
    for (let x = -296; x < 296; x += 10) deco(x, 0.02, -0.25, x + 5, 0.05, 0.25, M.yellow);
    deco(-300, 0.02, -11, 300, 0.05, -10.6, M.white); deco(-300, 0.02, 10.6, 300, 0.05, 11, M.white);
    for (let z = 22; z < 238; z += 10) deco(59.75, 0.02, z, 60.25, 0.05, z + 5, M.yellow);
    for (const cx of [-75, 15, 135]) for (let k = -4; k <= 4; k++) deco(cx + k * 2.2 - 0.7, 0.02, -10, cx + k * 2.2 + 0.7, 0.05, 10, M.white);   // crosswalks
    // ---------- sidewalks (0.5 stud curb) ----------
    const SW = 0.5;
    solid(-300, 0, -20, 300, SW, -12, M.sidewalk);
    solid(-300, 0, 12, 48, SW, 20, M.sidewalk); solid(72, 0, 12, 300, SW, 20, M.sidewalk);
    solid(40, 0, 20, 48, SW, 240, M.sidewalk); solid(72, 0, 20, 80, SW, 240, M.sidewalk);

    // ---------- the shop row (north side) ----------
    const X0 = -120, UW = 30, ZF = -20, ZB = -56;
    const tableAndChairs = (cx: number, cz: number, chairCol: string, tableMat = M.woodDark) => {
        solid(cx - 2, 0.5, cz - 2, cx + 2, 3.2, cz + 2, null);
        deco(cx - 2.2, 2.9, cz - 2.2, cx + 2.2, 3.2, cz + 2.2, tableMat); deco(cx - 0.3, 0.5, cz - 0.3, cx + 0.3, 2.9, cz + 0.3, M.black);
        for (const [dx, dz, yaw] of [[0, 3.3, Math.PI], [0, -3.3, 0]] as const) {
            solid(cx + dx - 0.9, 0.5, cz + dz - 0.9, cx + dx + 0.9, 2.2, cz + dz + 0.9, cmat(chairCol));
            deco(cx + dx - 0.9, 2.2, cz + dz + (dz > 0 ? 0.6 : -0.9), cx + dx + 0.9, 4.2, cz + dz + (dz > 0 ? 0.9 : -0.6), cmat(chairCol));
            c.addSeat(cx + dx, 2.2, cz + dz, yaw, 'Chair');
        }
    };
    STORES.forEach((st, k) => {
        const xs = X0 + k * UW, xc = xs + UW / 2;
        const wallM = cmat(st.wall, { map: c.tex.plaster, tile: 8 }), acc = cmat(st.accent);
        const floorM = st.floor === 'checker' ? M.checker : st.floor === 'wood' ? M.wood : st.floor === 'carpet' ? M.carpet : M.tile;
        solid(xs, 0, ZB, xs + UW, 0.5, ZF, floorM);
        solid(xs, 0.5, ZB, xs + UW, 29, ZB + 1, wallM);                                 // back
        solid(xs - 0.5, 0.5, ZB, xs + 0.5, 29, ZF, wallM);                               // side (shared)
        if (k === STORES.length - 1) solid(xs + UW - 0.5, 0.5, ZB, xs + UW + 0.5, 29, ZF, wallM);
        // storefront: piers, sills, glass, door
        const F0 = ZF - 1;
        solid(xs, 0.5, F0, xs + 3, 14, ZF, wallM); solid(xs + UW - 3, 0.5, F0, xs + UW, 14, ZF, wallM);
        for (const [a, b] of [[xs + 3, xc - 5], [xc + 5, xs + UW - 3]] as const) {
            solid(a, 0.5, F0, b, 2.5, ZF, acc);
            solid(a, 11, F0, b, 14, ZF, wallM);
            solid(a, 2.5, ZF - 0.7, b, 11, ZF - 0.3, M.glass, { cam: false });
        }
        solid(xc - 5, 0.5, F0, xc - 3, 14, ZF, acc); solid(xc + 3, 0.5, F0, xc + 5, 14, ZF, acc);
        solid(xc - 3, 9.5, F0, xc + 3, 14, ZF, wallM);
        deco(xc - 9, 10, ZF, xc + 9, 10.5, ZF + 4.5, acc);                                // awning
        c.addSign(xc, 12.4, ZF + 0.05, 17, 3.2, signTex(st.name, st.sub, st.accent));
        // upper floors, windows, roof, parapet
        solid(xs, 14, ZB, xs + UW, 15, ZF, M.concrete);
        solid(xs, 15, F0, xs + UW, 28, ZF, wallM);
        for (let wx = xs + 3; wx < xs + UW - 4; wx += 9) { deco(wx, 17, ZF - 0.02, wx + 6, 25, ZF + 0.12, M.window); deco(wx - 0.4, 16.6, ZF, wx + 6.4, 17, ZF + 0.4, M.white); }
        solid(xs, 28, ZB, xs + UW, 29, ZF, M.roof);
        solid(xs, 29, F0, xs + UW, 30.5, ZF, wallM); solid(xs, 29, ZB, xs + UW, 30.5, ZB + 1, wallM);
        // interior
        const IZ = ZB + 1;
        if (st.kind === 'icecream') {
            solid(xs + 4, 0.5, IZ + 3, xs + 26, 4, IZ + 6, acc);
            deco(xs + 4.5, 4, IZ + 3.3, xs + 25.5, 6, IZ + 5.7, M.glass);
            for (let i = 0; i < 7; i++) deco(xs + 6 + i * 2.8, 4, IZ + 4, xs + 7.6 + i * 2.8, 4.8, IZ + 5, cmat(pick(['#ffd1dc', '#fff3b0', '#a0522d', '#b8f2e6', '#ff8fab'], rnd)));
            tableAndChairs(xs + 8, -30, '#ff8fab'); tableAndChairs(xs + 22, -30, '#ff8fab');
        } else if (st.kind === 'salon') {
            for (let i = 0; i < 3; i++) { const cz = -28 - i * 8; solid(xs + 2, 0.5, cz - 1.5, xs + 5, 2.6, cz + 1.5, M.black); deco(xs + 2, 2.6, cz - 1.5, xs + 2.8, 6, cz + 1.5, M.black); c.addSeat(xs + 3.6, 2.6, cz, Math.PI / 2, 'Salon chair'); deco(xs + 0.5, 4, cz - 2.5, xs + 0.7, 11, cz + 2.5, M.glass); deco(xs + 0.6, 3.5, cz - 2.8, xs + 0.9, 11.5, cz + 2.8, acc); }
            solid(xs + 18, 0.5, -30, xs + 27, 4, -27, acc);
        } else if (st.kind === 'cafe') {
            solid(xs + 3, 0.5, IZ + 3, xs + 27, 4, IZ + 6, M.woodDark);
            deco(xs + 6, 4, IZ + 4, xs + 9, 6.5, IZ + 5.5, M.metal); deco(xs + 20, 4, IZ + 4, xs + 22, 5, IZ + 5, cmat('#ffffff'));
            tableAndChairs(xs + 8, -29, '#8d6e63'); tableAndChairs(xs + 22, -29, '#8d6e63'); tableAndChairs(xs + 15, -40, '#8d6e63');
        } else if (st.kind === 'market') {
            for (const sx of [xs + 6, xs + 15, xs + 24]) {
                solid(sx - 1.2, 0.5, -50, sx + 1.2, 7, -32, M.metal);
                for (let lv = 0; lv < 3; lv++) for (let i = 0; i < 8; i++) for (const side of [-1, 1]) deco(sx + side * 1.2 - (side > 0 ? 0 : 0.7), 1.2 + lv * 2.1, -49.5 + i * 2.2, sx + side * 1.2 + (side > 0 ? 0.7 : 0), 2.4 + lv * 2.1, -48 + i * 2.2, cmat(pick(['#e74c3c', '#f1c40f', '#2ecc71', '#3498db', '#e67e22', '#ffffff', '#9b59b6'], rnd), { noShadow: true }));
            }
            solid(xs + 20, 0.5, -26, xs + 27, 3.6, -23.5, acc);
        } else if (st.kind === 'arcade') {
            for (let i = 0; i < 4; i++) for (const side of [0, 1]) {
                const ax = side ? xs + UW - 4 : xs + 1, cz = -26 - i * 7;
                if (side === 1 && i === 0) {
                    // the Wobbly Soccer cabinet
                    solid(ax, 0.5, cz - 1.8, ax + 3, 9, cz + 1.8, cmat('#0f3d1f'));
                    deco(ax - 0.05, 4.2, cz - 1.5, ax, 7.4, cz + 1.5, cmat('#000000', { emissive: '#2ecc71', ei: 0.9 }));
                    deco(ax - 0.5, 9, cz - 1.9, ax + 3.1, 9.4, cz + 1.9, cmat('#f1c40f', { emissive: '#f1c40f', ei: 0.7 }));
                    deco(ax - 5, 0.5, cz - 1.5, ax, 0.56, cz + 1.5, cmat('#2ecc71', { emissive: '#2ecc71', ei: 0.5, noShadow: true }));
                    c.addSign(ax - 0.07, 5.8, cz, 2.8, 0.75, signTex('WOBBLY SOCCER', 'PRESS E', '#1e8449'), -Math.PI / 2);
                    c.addSign(ax - 0.07, 8.2, cz, 3.2, 0.6, signTex('PLAY ONLINE', '', '#0f3d1f', '#f1c40f'), -Math.PI / 2);
                    c.addInteractable({ x: ax - 3.5, y: 0.5, z: cz, r: 5.5, h: 6, text: 'Play', obj: 'Wobbly Soccer', act: () => spot('soccer') });
                    continue;
                }
                solid(ax, 0.5, cz - 1.5, ax + 3, 8, cz + 1.5, cmat(pick(['#e91e63', '#2196f3', '#ffeb3b', '#4caf50'], rnd)));
                deco(side ? ax - 0.05 : ax + 3, 4.5, cz - 1.2, side ? ax : ax + 3.05, 7, cz + 1.2, cmat('#111111', { emissive: pick(['#33e1ff', '#ff4fd8', '#7cff6b'], rnd), ei: 0.9 }));
            }
            solid(xc - 3, 0.5, -42, xc + 3, 3.4, -34, cmat('#1e88e5'));
            deco(xc - 2.6, 3.4, -41.6, xc + 2.6, 3.5, -34.4, cmat('#ffffff'));
            // the Wobble Strike cabinet against the back wall
            solid(xc - 4.5, 0.5, ZB + 1, xc + 4.5, 11, ZB + 4.5, cmat('#15151c'));
            deco(xc - 3.6, 3.6, ZB + 4.5, xc + 3.6, 9.4, ZB + 4.62, cmat('#000000', { emissive: '#ff4b2b', ei: 0.9 }));
            deco(xc - 4.7, 11, ZB + 0.9, xc + 4.7, 11.5, ZB + 4.7, cmat('#ff4b2b', { emissive: '#ff4b2b', ei: 0.7 }));
            deco(xc - 3.4, 0.5, ZB + 4.6, xc + 3.4, 0.56, ZB + 10, cmat('#ff4b2b', { emissive: '#ff4b2b', ei: 0.5, noShadow: true }));
            c.addSign(xc, 6.5, ZB + 4.66, 6.8, 1.4, signTex('WOBBLE STRIKE', 'PRESS E TO PLAY', '#ff4b2b'));
            c.addSign(xc, 12.6, ZB + 4.75, 9, 1.6, signTex('WOBBLE STRIKE', '', '#15151c', '#ff4b2b'));
            c.addInteractable({ x: xc, y: 0.5, z: ZB + 8.5, r: 7.5, h: 6.5, text: 'Play', obj: 'Wobble Strike', act: () => spot('strike') });
        } else if (st.kind === 'pizza') {
            solid(xs + 9, 0.5, IZ, xs + 21, 9, IZ + 5, M.brick);
            deco(xs + 12, 2.5, IZ + 5, xs + 18, 6, IZ + 5.05, cmat('#140800', { emissive: '#ff6a00', ei: 0.9 }));
            solid(xs + 3, 0.5, -44, xs + 8, 4, -36, acc);
            tableAndChairs(xs + 15, -30, '#c0392b'); tableAndChairs(xs + 24, -36, '#c0392b');
        } else if (st.kind === 'books') {
            for (const [a, b] of [[xs + 1, xs + 3], [xs + UW - 3, xs + UW - 1]] as const) {
                solid(a, 0.5, -52, b, 10, -24, M.woodDark);
                for (let lv = 0; lv < 4; lv++) for (let i = 0; i < 12; i++) deco(a < xc ? b : a - 0.05, 1 + lv * 2.3, -51.5 + i * 2.3, a < xc ? b + 0.05 : a, 2.6 + lv * 2.3, -50 + i * 2.3, cmat(pick(['#c0392b', '#2980b9', '#27ae60', '#f39c12', '#8e44ad', '#ecf0f1'], rnd), { noShadow: true }));
            }
            tableAndChairs(xc, -36, '#2e7d32');
        } else if (st.kind === 'bank') {
            solid(xs + 3, 0.5, -38, xs + 27, 4.5, -35, M.woodDark);
            deco(xs + 3, 4.5, -36.6, xs + 27, 10, -36.4, M.glass);
            const vault = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.CylinderGeometry(4, 4, 0.8, 24)), M.metal));
            vault.rotation.x = Math.PI / 2; vault.position.set(xc, 6, ZB + 1.4); vault.castShadow = true;
        }
    });
    // fire-escape stairs up to the roof at the east end of the row
    const SX0 = 120.5, SX1 = 125.5;
    for (let k = 0; k < 30; k++) {
        const top = 0.5 + (k + 1) * 0.95, z1 = -21 - k * 1.12, z0 = z1 - 1.12;
        solid(SX0, Math.max(0, top - 1.6), z0, SX1, top, z1, M.metal);
    }
    deco(SX1, 0, -55, SX1 + 0.3, 33, -21, M.metal);
    solid(SX1, 1, -56, SX1 + 0.4, 31, -21, null);
    // rooftop bits
    for (const [x, z] of [[-90, -40], [-30, -45], [40, -38], [95, -44]] as const) solid(x, 29, z, x + 6, 32.5, z + 5, M.metal);
    solid(0, 29, -50, 8, 30.5, -46, M.woodDark); c.addSeat(4, 30.5, -48, 0, 'Bench');

    // ---------- park (south of Main Street) ----------
    for (const [x0, z0, x1, z1] of [[-115, 58, 25, 66], [-48, 24, -40, 140], [-115, 112, 25, 118]] as const) deco(x0, 0.0, z0, x1, 0.03, z1, M.path);
    // spawn pad
    const sp = layout.spawn;
    const pad = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.CylinderGeometry(6, 6.4, 0.4, 32)), cmat('#f2f4f5')));
    pad.position.set(sp.x, 0.2, sp.z); pad.receiveShadow = true;
    const ring = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.TorusGeometry(5.2, 0.25, 8, 40)), cmat('#3b8cff', { emissive: '#3b8cff', ei: 0.5 })));
    ring.rotation.x = Math.PI / 2; ring.position.set(sp.x, 0.42, sp.z);
    solid(sp.x - 4.5, 0, sp.z - 4.5, sp.x + 4.5, 0.4, sp.z + 4.5, null, { checkpoint: 'spawn' });
    // fountain
    const FX = -44, FZ = 100;
    for (const [x0, z0, x1, z1] of [[-8, -8, 8, -7], [-8, 7, 8, 8], [-8, -7, -7, 7], [7, -7, 8, 7]] as const) solid(FX + x0, 0, FZ + z0, FX + x1, 1.6, FZ + z1, M.concrete);
    deco(FX - 7, 0, FZ - 7, FX + 7, 0.9, FZ + 7, M.water);
    solid(FX - 1, 0, FZ - 1, FX + 1, 5, FZ + 1, M.concrete);
    const bowl = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.CylinderGeometry(3, 1.4, 1, 20)), M.concrete)); bowl.position.set(FX, 5.4, FZ); bowl.castShadow = true;
    const jet = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.CylinderGeometry(0.25, 0.6, 3, 10)), M.water)); jet.position.set(FX, 7.2, FZ);
    const bench = (x: number, z: number, yaw: number) => {
        // yaw = which way you face when sitting (0 = +z)
        const cs = Math.cos(yaw), sn = Math.sin(yaw);
        const ax = Math.abs(cs) > 0.5;   // the bench runs along x when facing +-z
        const L = 3, D = 1.1, hw = ax ? L : D, hd = ax ? D : L;
        solid(x - hw, 0, z - hd, x + hw, 1.6, z + hd, M.woodDark);
        deco(x - hw + (ax ? 0 : -sn * 0.9), 1.6, z - hd + (ax ? -cs * 0.9 : 0), x + hw + (ax ? 0 : -sn * 0.9), 3.8, z + hd + (ax ? -cs * 0.9 : 0), M.woodDark);
        c.addSeat(x, 1.6, z, yaw, 'Bench');
    };
    for (const [dx, dz, yaw] of [[0, -12, 0], [0, 12, Math.PI], [-12, 0, Math.PI / 2], [12, 0, -Math.PI / 2]] as const) bench(FX + dx, FZ + dz, yaw);
    bench(-80, 70, Math.PI); bench(-10, 70, Math.PI); bench(-80, 54, 0); bench(-10, 54, 0);
    // playground
    const PX = 5, PZ = 85;
    for (const [dx, dz] of [[0, 0], [8, 0], [0, 8], [8, 8]] as const) solid(PX + dx - 0.4, 0, PZ + dz - 0.4, PX + dx + 0.4, 9, PZ + dz + 0.4, cmat('#e74c3c'));
    solid(PX - 0.4, 6, PZ - 0.4, PX + 8.4, 6.6, PZ + 8.4, cmat('#f1c40f'));
    deco(PX - 0.6, 9, PZ - 0.6, PX + 8.6, 9.6, PZ + 8.6, cmat('#3498db'));
    for (let k = 0; k < 6; k++) solid(PX + 8.4, 0, PZ + 2, PX + 9.6, 1 + k, PZ + 6, null);
    for (let k = 0; k < 6; k++) deco(PX + 8.4, 0.5 + k, PZ + 2, PX + 9.6, 0.8 + k, PZ + 6, cmat('#2ecc71'));
    const slide = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.BoxGeometry(3.4, 0.4, 13)), cmat('#2ecc71'))); slide.position.set(PX + 4, 3.1, PZ - 5.6); slide.rotation.x = -0.5; slide.castShadow = true;
    // swings (a decorative frame)
    for (const dx of [0, 12]) deco(PX + 18 + dx - 0.3, 0, PZ - 6, PX + 18 + dx + 0.3, 9, PZ - 5.4, M.metal);
    deco(PX + 17.7, 9, PZ - 6, PX + 30.3, 9.5, PZ - 5.4, M.metal);
    for (const sx of [PX + 21.5, PX + 26.5]) { deco(sx - 0.05, 2.4, PZ - 5.75, sx + 0.05, 9, PZ - 5.65, M.black); deco(sx + 1.95, 2.4, PZ - 5.75, sx + 2.05, 9, PZ - 5.65, M.black); deco(sx - 0.2, 2.2, PZ - 6.3, sx + 2.2, 2.5, PZ - 5.1, cmat('#e67e22')); }

    // ---------- the obby ----------
    const OX = -174;
    solid(OX - 8, 0, 30, OX + 8, 0.8, 46, cmat('#2ecc71'), { checkpoint: 'obby' });
    layout.checkpoints.obby = new THREE.Vector3(OX, 0.8, 38);
    c.addSign(OX, 6, 29.9, 14, 2.6, signTex('THE OBBY', 'DON\'T TOUCH THE LAVA!', '#e67e22'), Math.PI);
    deco(OX - 0.2, 0.8, 29.6, OX + 0.2, 4.7, 30.2, M.metal);
    solid(OX - 34, 0, 46, OX + 30, 0.35, 186, M.lava, { kill: true });
    const neon = ['#ff2d55', '#ffcc00', '#34c759', '#0a84ff', '#bf5af2', '#ff9f0a'];
    let lastTop = 0.8;
    for (let i = 0; i < 15; i++) {
        const z = 54 + i * 8, x = OX + [0, 7, 0, -7][i % 4]!, top = 1.6 + i * 0.95;
        const big = i === 7, size = big ? 9 : (i % 5 === 4 ? 3.6 : 5);
        solid(x - size / 2, top - 1, z - size / 2, x + size / 2, top, z + size / 2, cmat(big ? '#2ecc71' : neon[i % neon.length]!, { emissive: big ? '#000000' : neon[i % neon.length], ei: 0.15 }), big ? { checkpoint: 'obby2' } : {});
        if (big) layout.checkpoints.obby2 = new THREE.Vector3(x, top, z);
        if (!big) solid(x - 0.4, 0.35, z - 0.4, x + 0.4, top - 1, z + 0.4, M.metal);
        lastTop = top;
    }
    const FZ2 = 54 + 15 * 8 + 4;
    solid(OX - 7, lastTop - 1 + 0.9, FZ2 - 6, OX + 7, lastTop + 0.9, FZ2 + 6, M.gold, { finish: true });
    const trophy = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.CylinderGeometry(1.4, 0.6, 2.4, 16)), M.gold)); trophy.position.set(OX, lastTop + 2.8, FZ2 + 3); trophy.castShadow = true;

    // ---------- parking lot ----------
    deco(88, -0.1, 28, 172, 0.025, 104, M.asphalt);
    for (let i = 0; i <= 8; i++) { deco(90 + i * 10 - 0.2, 0.025, 30, 90 + i * 10 + 0.2, 0.05, 48, M.white); deco(90 + i * 10 - 0.2, 0.025, 84, 90 + i * 10 + 0.2, 0.05, 102, M.white); }
    c.addSign(130, 7, 27.9, 12, 2.4, signTex('PARKING', '', '#2e86de'), Math.PI);
    deco(129.8, 0, 27.7, 130.2, 5.8, 28.1, M.metal);

    // ---------- houses along Park Avenue ----------
    const HCOL = [['#f6e7c1', '#c0392b'], ['#cfe8ff', '#2c3e50'], ['#d4f1d4', '#7b3f2e'], ['#ffd8c2', '#34495e'], ['#efe3ff', '#7b3f2e'], ['#fff6b3', '#2c3e50']] as const;
    let roofGeo: THREE.ExtrudeGeometry | null = null;
    const house = (x0: number, z0: number, x1: number, z1: number, doorDir: 1 | -1, [wallC, roofC]: readonly [string, string]) => {
        // doorDir +1: the door is on the east wall (x1), -1: on the west wall (x0)
        const wm = cmat(wallC, { map: c.tex.plaster, tile: 8 }), H = 12, T = 1;
        const zc = (z0 + z1) / 2;
        solid(x0, 0, z0, x1, 0.5, z1, M.wood);
        solid(x0, 0.5, z0, x1, H, z0 + T, wm); solid(x0, 0.5, z1 - T, x1, H, z1, wm);
        const doorX = doorDir > 0 ? x1 - T : x0, backX = doorDir > 0 ? x0 : x1 - T;
        solid(backX, 0.5, z0, backX + T, H, z1, wm);
        // the front wall with a door and windows
        solid(doorX, 0.5, z0, doorX + T, H, zc - 3, wm); solid(doorX, 0.5, zc + 3, doorX + T, H, z1, wm);
        solid(doorX, 9, zc - 3, doorX + T, H, zc + 3, wm);
        for (const wz of [z0 + 4, z1 - 9]) deco(doorDir > 0 ? doorX + T : doorX - 0.05, 4, wz, doorDir > 0 ? doorX + T + 0.05 : doorX, 8, wz + 5, M.window);
        deco(doorDir > 0 ? doorX + T : doorX - 0.15, 0.5, zc - 3.6, doorDir > 0 ? doorX + T + 0.15 : doorX, 9.6, zc - 3, M.white);
        deco(doorDir > 0 ? doorX + T : doorX - 0.15, 0.5, zc + 3, doorDir > 0 ? doorX + T + 0.15 : doorX, 9.6, zc + 3.6, M.white);
        solid(x0, H, z0, x1, H + 1, z1, M.white);
        // a gable roof (a prism); every house is the same size, so they share one
        const w = x1 - x0 + 2, dz = z1 - z0 + 2, rh = 7;
        if (!roofGeo) {
            const shape = new THREE.Shape(); shape.moveTo(-dz / 2, 0); shape.lineTo(dz / 2, 0); shape.lineTo(0, rh); shape.closePath();
            roofGeo = c.lib.own(new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false }));
        }
        const roof = c.addMesh(new THREE.Mesh(roofGeo, cmat(roofC, { map: c.tex.shingle, tile: 8 })));
        roof.rotation.y = Math.PI / 2; roof.position.set(x0 - 1, H + 1, zc); roof.castShadow = true; roof.receiveShadow = true;
        // furniture
        const inX = doorDir > 0 ? x0 + T : x1 - T, sgn = doorDir;
        solid(inX + sgn * 1, 0.5, z0 + 2, inX + sgn * 4, 2.2, z0 + 10, cmat('#5b6cff'));
        deco(inX + sgn * 1, 2.2, z0 + 2, inX + sgn * 1.8, 4.6, z0 + 10, cmat('#5b6cff'));
        c.addSeat(inX + sgn * 2.8, 2.2, z0 + 6, doorDir > 0 ? Math.PI / 2 : -Math.PI / 2, 'Couch');
        deco(inX + sgn * 11, 0.5, z0 + 4.5, inX + sgn * 11.5, 5, z0 + 8, M.black);
        deco(inX + sgn * 11 - sgn * 0.1, 2, z0 + 4.6, inX + sgn * 11, 4.8, z0 + 7.9, cmat('#111111', { emissive: '#4fc3f7', ei: 0.6 }));
        solid(inX + sgn * 1, 0.5, z1 - 9, inX + sgn * 8, 2.6, z1 - 2, cmat('#ffffff'));
        deco(inX + sgn * 1, 2.6, z1 - 9, inX + sgn * 8, 3, z1 - 2, cmat(roofC));
        deco(inX + sgn * 6, 0.5, zc - 4, inX + sgn * 14, 0.56, zc + 4, cmat('#c0392b', { noShadow: true }));
        // a path and a mailbox
        const px = doorDir > 0 ? x1 : x0 - 4;
        deco(px, 0, zc - 2, px + 4, 0.04, zc + 2, M.path);
        solid(px + (doorDir > 0 ? 3.5 : 0), 0, zc + 4, px + (doorDir > 0 ? 4 : 0.5), 3.5, zc + 4.5, M.woodDark);
    };
    let hi = 0;
    for (const z0 of [140, 176, 212]) { house(14, z0, 36, z0 + 26, 1, HCOL[hi++ % 6]!); house(84, z0, 106, z0 + 26, -1, HCOL[hi++ % 6]!); }

    // ---------- street lights ----------
    const streetLight = (x: number, z: number, dir: 1 | -1 | 'x+' | 'x-') => {
        solid(x - 0.35, 0.5, z - 0.35, x + 0.35, 14, z + 0.35, M.black);
        const dx = dir === 'x+' ? 1 : dir === 'x-' ? -1 : 0, dz = dir === 1 ? 1 : dir === -1 ? -1 : 0;
        deco(x + Math.min(0, dx * 4), 13.4, z + Math.min(0, dz * 4), x + Math.max(0.4, dx * 4), 14, z + Math.max(0.4, dz * 4), M.black);
        deco(x + dx * 3.6 - 0.8, 12.6, z + dz * 3.6 - 0.8, x + dx * 3.6 + 0.8, 13.4, z + dz * 3.6 + 0.8, M.lamp);
    };
    for (let x = -280; x <= 280; x += 40) { streetLight(x, -13.6, 1); streetLight(x + 20, 13.6, -1); }
    for (let z = 50; z <= 230; z += 45) { streetLight(41.4, z, 'x+'); streetLight(78.6, z + 22, 'x-'); }

    // ---------- trees ----------
    const spots: [number, number, number][] = [];
    for (let x = -105; x <= 15; x += 26) for (let z = 36; z <= 136; z += 24) {
        const tx = x + 13 + (rnd() - 0.5) * 6, tz = z + 12 + (rnd() - 0.5) * 6;
        if (Math.hypot(tx - FX, tz - FZ) < 14 || (tx > -2 && tx < 40 && tz > 74 && tz < 100) || Math.hypot(tx - sp.x, tz - sp.z) < 10 || (tz > 54 && tz < 70) || (tz > 108 && tz < 122) || (tx > -52 && tx < -36)) continue;
        spots.push([tx, tz, 0.9 + rnd() * 0.5]);
    }
    for (let i = 0; i < 70; i++) { const a = rnd() * Math.PI * 2, r = 250 + rnd() * 40; spots.push([Math.cos(a) * r, Math.sin(a) * r, 1 + rnd() * 0.8]); }
    for (let x = -200; x < 280; x += 22) if (x < 30 || x > 180) spots.push([x, 205 + rnd() * 20, 1 + rnd() * 0.4]);
    for (let x = -260; x < 260; x += 30) spots.push([x + rnd() * 8, -75 - rnd() * 15, 1 + rnd() * 0.5]);
    const leafGeo = c.lib.own(new THREE.IcosahedronGeometry(1, 1));
    const leaves = c.addMesh(new THREE.InstancedMesh(leafGeo, cmat('#3f9b3a', { rough: 0.9 }), spots.length * 2));
    const d = new THREE.Object3D(), col = new THREE.Color();
    spots.forEach(([x, z, s], i) => {
        solid(x - 0.7 * s, 0, z - 0.7 * s, x + 0.7 * s, 9 * s, z + 0.7 * s, M.trunk);
        d.position.set(x, 10 * s, z); d.scale.set(5 * s, 4.4 * s, 5 * s); d.rotation.set(0, rnd() * 3, 0); d.updateMatrix(); leaves.setMatrixAt(i * 2, d.matrix);
        d.position.set(x + 0.8 * s, 13 * s, z - 0.5 * s); d.scale.set(3.6 * s, 3.4 * s, 3.6 * s); d.updateMatrix(); leaves.setMatrixAt(i * 2 + 1, d.matrix);
        col.setHSL(0.29 + rnd() * 0.05, 0.5, 0.36 + rnd() * 0.08); leaves.setColorAt(i * 2, col); col.offsetHSL(0, 0, 0.05); leaves.setColorAt(i * 2 + 1, col);
    });
    leaves.castShadow = true; leaves.receiveShadow = true;
    leaves.computeBoundingSphere();

    // ---------- the far hills and the edge of the world ----------
    for (let i = 0; i < 26; i++) {
        const a = i / 26 * Math.PI * 2, r = 520 + rnd() * 80, h = 80 + rnd() * 90;
        const m = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.ConeGeometry(110 + rnd() * 60, h, 7)), cmat(pick(['#6a9a5b', '#7aa86a', '#8fae7e'], rnd), { rough: 1 })));
        m.position.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r);
        m.matrixAutoUpdate = false; m.updateMatrix();
        layout.hills.push(m);
    }
    const E = 290;
    solid(-E - 2, 0, -E, -E, 200, E, null); solid(E, 0, -E, E + 2, 200, E, null); solid(-E, 0, -E - 2, E, 200, -E, null); solid(-E, 0, E, E, 200, E + 2, null);

    // ---------- the Wobble Kart start arch (south of the parking lot) ----------
    {
        const cx = 130, cz = 114;
        deco(cx - 15, 0, cz - 7, cx + 15, 0.05, cz + 9, M.checker);
        for (const dx of [-16, 16]) solid(cx + dx - 1, 0, cz - 1, cx + dx + 1, 13.5, cz + 1, cmat('#ff4b2b'));
        deco(cx - 17, 13, cz - 1.3, cx + 17, 15.6, cz + 1.3, cmat('#2b2e35'));
        const t = signTex('WOBBLE KART', 'PRESS E TO RACE', '#ff4b2b');
        c.addSign(cx, 14.3, cz - 1.35, 26, 2.3, t, Math.PI); c.addSign(cx, 14.3, cz + 1.35, 26, 2.3, t, 0);
        const cone = c.lib.own(new THREE.ConeGeometry(0.7, 1.8, 12));
        for (const [dx, dz] of [[-10, -4], [-7, -5], [7, -5], [10, -4]] as const) { const m = c.addMesh(new THREE.Mesh(cone, cmat('#ff7a00'))); m.position.set(cx + dx, 0.9, cz + dz); m.castShadow = true; }
        c.addInteractable({ x: cx, y: 0, z: cz - 3, r: 11, h: 6, text: 'Race', obj: 'Wobble Kart', act: () => spot('kart') });
    }
    void root;
    return layout;
}

export { makeTownTextures };
