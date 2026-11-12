// The map: the Knick-Knack Depot, a cluttered toy shop and warehouse with a loading dock, ported box for box from the
// old game (which built it far from town at (-1200, 0, 3000); here it sits at the origin of its own scene).
// Rooms: the front hall with the checkouts, the toy aisles, the open shop floor with the ball pit, the office up on
// the mezzanine, the storage room, the showroom, the staff room where the seekers wait behind a shutter, and the
// loading dock outside. Invisible walls keep everyone in the building and the dock.
//
// The props are placed from a fixed seed, so every screen has the same map. Each real prop is also a box in the
// collision world (tagged 'prop'), and is drawn with one instanced mesh per type.

import * as THREE from 'three';
import { canvasTex, signTex } from '../../engine/textures';
import { seededRng, type Rng } from '../../engine/math';
import type { MaterialLib, MatOpts, StdMat } from '../../engine/materials';
import type { Solid, World } from '../../engine/world';
import { makeTownMaterials, makeTownTextures } from '../../town/build';
import { ext } from './geom';
import { propMaterial, typeIndex, type PropType } from './props';

/** one real prop on the map */
export interface MapProp {
    t: number;
    x: number; y: number; z: number;
    yaw: number;
    /** its collision box */
    s: Solid;
    /** instance number in its type's mesh */
    k: number;
    /** wobble after a hit (fades out) */
    wob: number;
}

export interface DepotMap {
    group: THREE.Group;
    props: MapProp[];
    inst: (THREE.InstancedMesh | null)[];
    /** where the seeker bots like to look: [x, z, floor height] */
    poi: [number, number, number][];
    /** props on the floor (or the mezzanine floor) by type: what hider bots copy */
    floorTypes: { t: number; l: number[] }[];
    /** the staff room's shutter (a collision box) and its mesh */
    shutter: Solid;
    shutterMesh: THREE.Mesh;
    /** the map's own boxes (not the invisible walls), for placing things */
    solids: Solid[];
    dispose(): void;
}

/** the map's edges: nobody is ever outside these */
export const BOUNDS = { x0: -89.5, x1: 151, z0: -69.5, z1: 70 } as const;
/** the staff room (seekers wait here; hider bots never hide here) */
export const inStaffRoom = (x: number, z: number): boolean => x < -62 && z > 43;

/** hider spawns in the front hall, seeker spawns in the staff room */
export const hiderSpawn = (k: number): [number, number, number] => [-44 + (k % 6) * 6, 0, 50 + Math.floor(k / 6) * 6 + (k % 2) * 1.5];
export const seekerSpawn = (k: number): [number, number, number] => [-82 + (k % 3) * 6.5, 0, 52 + Math.floor(k / 3) * 5.5];

/** build the depot into `world` (boxes) and a group of meshes; `lite` (low quality) skips the trees outside */
export function buildDepot(world: World, lib: MaterialLib, types: PropType[], lite: boolean): DepotMap {
    const group = new THREE.Group();
    const tex = makeTownTextures(seededRng(77));
    for (const t of Object.values(tex)) lib.own(t);
    const M = makeTownMaterials(lib, tex);
    const cmat = (c: string, o?: MatOpts): StdMat => lib.get(c, o);
    const solids: Solid[] = [];
    const S = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: StdMat | null): Solid => { const s = world.solid(x0, y0, z0, x1, y1, z1, m); solids.push(s); return s; };
    const D = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: StdMat) => world.deco(x0, y0, z0, x1, y1, z1, m);
    const rng = seededRng(20261109), R = (a: number, b: number) => a + rng() * (b - a), RI = (n: number) => (rng() * n) | 0;
    const PK = <T>(a: readonly T[]): T => a[RI(a.length)]!;
    const Q = () => RI(4) * Math.PI / 2, QY = () => (rng() < 0.7 ? Q() : R(0, Math.PI * 2));
    const mOut = cmat('#e3a07a', { map: tex.brick, tile: 9, noShadow: true }), mPart = cmat('#d9eaf6', { map: tex.plaster, tile: 8, noShadow: true });
    const mRoof = cmat('#7d848e', { rough: 0.9, noShadow: true }), mLight = cmat('#fffbea', { emissive: '#fff1c4', ei: 1.1, noShadow: true });
    const mShelf = cmat('#3d7fd1', { metal: 0.3, rough: 0.5 }), mBeam = cmat('#ff9a3c', { rough: 0.5 }), mRack = cmat('#2f4f7a', { metal: 0.3, rough: 0.5 }), mRackB = cmat('#f2c230', { rough: 0.5 });
    const mCount = cmat('#ff5f7e'), mTop = cmat('#f7f2ea'), mMezz = cmat('#c49467', { map: tex.wood, tile: 6 }), mRail = cmat('#9fd6f2', { opacity: 0.35, rough: 0.1, noShadow: true });
    const mRailT = cmat('#59606b', { metal: 0.5, rough: 0.4 }), mStair = cmat('#d2a676', { map: tex.wood, tile: 4 }), mFence = cmat('#9aa3ad', { metal: 0.4, rough: 0.5 });
    const mPallet = cmat('#b98a55', { rough: 0.85 }), mPit = cmat('#7b2ff7'), mTruck = cmat('#f4f4f4', { rough: 0.5 }), mCab = cmat('#e74c3c', { rough: 0.45 });
    const T = (id: string) => types[typeIndex(id)]!;

    // ground + floors (each room has its own floor)
    D(-350, -0.45, -350, 350, -0.08, 350, cmat('#ffffff', { map: tex.grass, tile: 18 }));
    D(-90, -0.2, 30, 30, 0, 70, cmat('#ffffff', { map: tex.checker, tile: 8 }));
    D(-90, -0.2, -70, 30, 0, 30, cmat('#f2ead8', { map: tex.tile, tile: 6 }));
    D(30, -0.2, -70, 90, 0, 0, cmat('#d6d8db', { map: tex.sidewalk, tile: 10 }));
    D(30, -0.2, 0, 90, 0, 70, cmat('#ffffff', { map: tex.wood, tile: 7 }));
    D(90, -0.2, -70, 150, 0, 10, M.asphalt);
    for (let z = -64; z <= 4; z += 12) D(120, 0, z, 121, 0.04, z + 6, M.yellow);
    // the shell: brick walls, a roof that lets the light in, a roller door to the loading dock
    S(-91, 0, -71, 91, 28, -70, mOut); S(-91, 0, 70, -20, 28, 71, mOut); S(0, 0, 70, 91, 28, 71, mOut); S(-20, 11, 70, 0, 28, 71, mOut); S(-20, 0, 70.2, 0, 11, 70.6, M.glass); S(-91, 0, -70, -90, 28, 70, mOut);
    S(90, 0, -70, 91, 28, -50, mOut); S(90, 0, -30, 91, 28, 70, mOut); S(90, 14, -50, 91, 28, -30, mOut);
    D(89.6, 14, -50.6, 91.6, 15.4, -29.4, mRailT); D(90.2, 15.4, -50, 91.8, 17, -30, cmat('#c0c6cc', { metal: 0.4 }));
    S(-91, 28, -71, 91, 29.5, 71, mRoof);
    // invisible barriers: the building and the loading dock are the whole map
    world.solid(-92, 0, -72, -91, 200, 72, null); world.solid(152, 0, -72, 153, 200, 72, null);
    world.solid(-92, 0, -73, 153, 200, -71, null); world.solid(-92, 0, 71, 153, 200, 73, null);
    for (let x = -80; x <= 80; x += 20) for (let z = -60; z <= 60; z += 20) D(x - 3, 27.4, z - 0.8, x + 3, 28, z + 0.8, mLight);
    D(-20.5, 10.6, 69.9, 0.5, 11.4, 71.1, mRailT); D(-10.3, 0, 70, -9.7, 11, 70.8, mRailT); D(-20.5, 0, 69.9, -19.9, 11, 71.1, mRailT); D(-0.1, 0, 69.9, 0.5, 11, 71.1, mRailT);
    // inside walls (with doorways), the staff room where the seekers wait
    for (const [a, b] of [[-70, -40], [-32, 20], [28, 50], [58, 70]] as const) S(29.5, 0, a, 30.5, 16, b, mPart);
    for (const [a, b] of [[-40, -32], [20, 28], [50, 58]] as const) S(29.5, 12, a, 30.5, 16, b, mPart);
    S(30, 0, -0.5, 52, 16, 0.5, mPart); S(62, 0, -0.5, 90, 16, 0.5, mPart); S(52, 12, -0.5, 62, 16, 0.5, mPart);
    S(-90, 0, 43.5, -62, 16, 44.5, mPart); S(-62.5, 0, 44, -61.5, 16, 52, mPart); S(-62.5, 0, 62, -61.5, 16, 70, mPart); S(-62.5, 12, 52, -61.5, 16, 62, mPart);
    const mLocker = cmat('#5d8aa8', { metal: 0.3 });
    for (let z = 47; z <= 66; z += 3.2) { S(-90, 0, z, -88, 8, z + 3, mLocker); D(-88.05, 5, z + 1.2, -87.9, 5.6, z + 1.8, mRailT); }
    S(-84, 0, 66, -70, 1.8, 68.5, mMezz);
    const shutter = S(-62.4, 0, 52, -61.6, 12, 62, null);
    const shTex = lib.own(canvasTex(64, 256, (g, w) => { for (let i = 0; i < 32; i++) { g.fillStyle = i % 2 ? '#b8c0c8' : '#9aa3ad'; g.fillRect(0, i * 8, w, 8); } }));
    const shutterMesh = new THREE.Mesh(lib.own(new THREE.BoxGeometry(0.6, 12, 10)), lib.own(new THREE.MeshStandardMaterial({ map: shTex, roughness: 0.5, metalness: 0.4 })));
    shutterMesh.position.set(-62, 6, 57); shutterMesh.castShadow = true; group.add(shutterMesh);
    // signs
    const signGeo = new Map<string, THREE.PlaneGeometry>();
    const sg = (x: number, y: number, z: number, w: number, h: number, t: string, s: string, bg: string, r: number) => {
        const k = w + 'x' + h; let g = signGeo.get(k); if (!g) { g = lib.own(new THREE.PlaneGeometry(w, h)); signGeo.set(k, g); }
        const tx = lib.own(signTex(t, s, bg));
        const m = new THREE.Mesh(g, lib.own(new THREE.MeshStandardMaterial({ map: tx, roughness: 0.6, emissive: '#ffffff', emissiveMap: tx, emissiveIntensity: 0.15 })));
        m.position.set(x, y, z); m.rotation.y = r; m.matrixAutoUpdate = false; m.updateMatrix(); group.add(m);
    };
    sg(-61.35, 13.9, 57, 9, 1.8, 'STAFF ONLY', 'SEEKERS START HERE', '#c0392b', Math.PI / 2);
    sg(-54, 22, -69.4, 34, 5, 'KNICK-KNACK DEPOT', 'TOYS · HOME · EVERYTHING', '#7b2ff7', 0);
    sg(-10, 15, 70.2, 28, 4, 'KNICK-KNACK DEPOT', 'OPEN EVERY DAY', '#7b2ff7', 0);
    sg(29.35, 14, -36, 8, 1.6, 'STORAGE', '', '#2f4f7a', -Math.PI / 2); sg(29.35, 14, 24, 8, 1.6, 'SHOWROOM', '', '#16a085', -Math.PI / 2);
    sg(30.7, 14, -36, 8, 1.6, 'TOYS', '', '#ff5f7e', Math.PI / 2); sg(89.35, 18.5, -40, 12, 2, 'LOADING DOCK', '', '#e67e22', -Math.PI / 2);
    sg(-49, 17, -47.6, 14, 2.4, 'OFFICE', 'UP THE STAIRS', '#2e86de', 0);
    for (const [x, t, c] of [[-78, 'TEDDY TOWN', '#e67e22'], [-62, 'HOME & KITCHEN', '#16a085'], [-46, 'FUN & GAMES', '#e74c3c'], [-30, 'BITS & BOBS', '#8e44ad']] as const) sg(x, 11.2, 14.45, 7, 1.4, t, '', c, 0);

    // ---------- prop placement (seeded, so every player's map is the same) ----------
    const props: MapProp[] = [];
    const addProp = (id: string, x: number, y: number, z: number, yaw = 0): MapProp => {
        const t = typeIndex(id), Ty = types[t]!, [hx, hz] = ext(Ty, yaw, 1);
        const s = world.solid(x - hx, y, z - hz, x + hx, y + Ty.h, z + hz, null, { cam: false, tag: 'prop' });
        solids.push(s);
        const p: MapProp = { t, x, y, z, yaw, s, k: -1, wob: 0 };
        props.push(p); return p;
    };
    const free = (id: string, x: number, y: number, z: number, yaw: number, pad = 0.4) => {
        const Ty = T(id), [hx, hz] = ext(Ty, yaw, 1);
        for (const s of solids) if (x + hx + pad > s.x0 && x - hx - pad < s.x1 && z + hz + pad > s.z0 && z - hz - pad < s.z1 && s.y0 < y + Ty.h && s.y1 > y + 0.05) return false;
        return true;
    };
    const keepOut = [[-48, 46, -10, 66], [-16, -50, -8, -26], [86, -52, 96, -28], [-63, 50, -56, 64]] as const;
    const scatter = (ids: readonly string[], n: number, x0: number, z0: number, x1: number, z1: number, y = 0) => {
        for (let k = 0; k < n; k++) for (let tr = 0; tr < 30; tr++) {
            const id = PK(ids), x = R(x0, x1), z = R(z0, z1), yaw = QY();
            if (keepOut.some(([a, b, c, d]) => x > a && x < c && z > b && z < d)) continue;
            if (free(id, x, y, z, yaw)) { addProp(id, x, y, z, yaw); break; }
        }
    };
    const stack = (id: string, x: number, z: number, n: number, yaw = 0) => { let y = 0; const Ty = T(id); for (let i = 0; i < n; i++) { addProp(id, x, y, z, yaw + (i % 2 ? R(-0.12, 0.12) : 0)); y += Ty.h; } };
    const onTop = (base: MapProp, ids: readonly string[], n: number) => {   // a few small things on a table / counter top
        const Ty = types[base.t]!, top = base.y + Ty.h, c = Math.cos(base.yaw), s = Math.sin(base.yaw);
        for (let k = 0; k < n; k++) for (let tr = 0; tr < 12; tr++) {
            const id = PK(ids), lx = R(-Ty.w / 2 + 0.7, Ty.w / 2 - 0.7), lz = R(-Ty.d / 2 + 0.6, Ty.d / 2 - 0.6);
            const x = base.x + lx * c + lz * s, z = base.z - lx * s + lz * c, yaw = R(0, Math.PI * 2);
            if (free(id, x, top, z, yaw, 0.15)) { addProp(id, x, top, z, yaw); break; }
        }
    };
    // a shelf unit along z: base, 3 shelves + top, end panels. Small things on every level.
    const shelf = (cx: number, z0: number, z1: number, depth: number, theme: readonly string[], fills: readonly number[]) => {
        const x0 = cx - depth / 2, x1 = cx + depth / 2, zm = (z0 + z1) / 2;
        S(x0, 0, z0, x1, 0.6, z1, mShelf);
        for (const y of [3.1, 5.9, 8.7]) { S(x0, y, z0, x1, y + 0.3, z1, mShelf); D(x0 - 0.05, y, z0, x1 + 0.05, y + 0.3, z0 + 0.05, mBeam); }
        for (const z of [z0 - 0.4, z1]) S(x0, 0, z, x1, 9.3, z + 0.4, mBeam);
        S(cx - 0.2, 0.6, zm - 0.2, cx + 0.2, 8.7, zm + 0.2, mShelf);
        [0.6, 3.4, 6.2, 9.0].forEach((y, lv) => {
            let z = z0 + 0.6;
            while (z < z1 - 1) {
                const id = PK(theme), Ty = T(id), yaw = Q() + (rng() < 0.3 ? R(-0.2, 0.2) : 0), [hx, hz] = ext(Ty, yaw, 1);
                if ((lv < 3 && Ty.h > 2.3) || hx > depth / 2 - 0.1) { z += 0.5; continue; }
                const zz = z + hz;
                if (zz + hz > z1 - 0.2) break;
                if (rng() < fills[lv]! && Math.abs(zz - zm) > hz + 0.25) addProp(id, cx + R(-(depth / 2 - hx - 0.1), depth / 2 - hx - 0.1), y, zz, yaw);
                z = zz + hz + R(0.4, 2.2);
            }
        });
    };
    const TOYS = ['teddy', 'duck', 'ball', 'drum'], HOME = ['mug', 'books', 'cactus', 'mug', 'books'], FUN = ['duck', 'drum', 'books', 'teddy', 'ball'], BITS = ['box', 'books', 'mug', 'cactus', 'duck'];
    ([[-78, TOYS], [-62, HOME], [-46, FUN], [-30, BITS]] as const).forEach(([cx, th]) => { shelf(cx, -42, -18, 3.4, th, [0.75, 0.7, 0.6, 0.35]); shelf(cx, -10, 14, 3.4, th, [0.75, 0.7, 0.6, 0.35]); });
    // the toy aisles' floors
    scatter(['teddy', 'duck', 'ball', 'drum', 'box'], 22, -88, -46, -26, 26);
    scatter(['cone', 'bin', 'box', 'plant'], 6, -88, -46, -26, 26);
    // the open shop floor: a ball pit, display tables, big toys
    S(4, 0, -8.6, 18, 1.8, -8, mPit); S(4, 0, 8, 18, 1.8, 8.6, mPit); S(4, 0, -8, 4.6, 1.8, 8, mPit); S(17.4, 0, -8, 18, 1.8, 8, mPit);
    D(4.6, 0, -8, 17.4, 0.05, 8, cmat('#3bd9b0'));
    for (let k = 0; k < 18; k++) for (let tr = 0; tr < 30; tr++) { const x = R(5.8, 16.2), z = R(-6.8, 6.8); if (free('ball', x, 0, z, 0, 0.05)) { addProp('ball', x, 0, z, R(0, 6)); break; } }
    for (const [x, z, yaw] of [[-18, 20, 0], [10, 22, Math.PI / 2], [20, -32, 0], [-2, -40, Math.PI / 2]] as const) { const tb = addProp('table', x, 0, z, yaw); onTop(tb, ['mug', 'books', 'cactus', 'duck'], 3); }
    stack('box', -20, -6, 3, 0.2); stack('box', -16, -2, 2, -0.3); stack('crate', 24, -16, 2, 0); stack('crate', 24, 14, 1, 0.4);
    for (const [x, z] of [[-26, 27], [27, 27], [27, -46], [-4, 27]] as const) addProp('plant', x, 0, z, R(0, 6));
    for (const [x, z] of [[-24, 8], [26, 4], [-6, -22]] as const) addProp('lamp', x, 0, z, 0);
    for (const [x, z] of [[26, -6], [24, -2]] as const) addProp('barrel', x, 0, z, 0);
    scatter(['teddy', 'ball', 'drum', 'duck', 'box', 'barrel', 'bin', 'cone', 'chair'], 18, -24, -46, 28, 28);
    // under the mezzanine: storage cages
    for (const [x, z, n] of [[-84, -64, 2], [-76, -64, 1], [-56, -65, 2], [-34, -64, 2], [-20, -64, 1]] as const) stack('crate', x, z, n, 0);
    for (const [x, z] of [[-70, -56], [-67, -58.5], [-46, -54], [-44, -57]] as const) addProp('barrel', x, 0, z, 0);
    for (const [x, z] of [[-88, -52], [-26, -56]] as const) { addProp('tyre', x, 0, z, 0); addProp('tyre', x, 0.96, z, 0.4); }
    scatter(['box', 'box', 'bin', 'crate', 'tyre', 'drum'], 12, -88, -69, -8, -50);
    // the mezzanine (an office up the stairs)
    S(-90, 11.4, -70, -8, 12, -48, mMezz);
    for (const x of [-80, -60, -40, -24]) S(x - 0.5, 0, -48.6, x + 0.5, 11.4, -47.6, mRailT);
    S(-90, 12, -48.4, -16, 15, -48, mRail); S(-10, 12, -48.4, -8, 15, -48, mRail); S(-8.4, 12, -70, -8, 15, -48, mRail);
    D(-90, 15, -48.5, -16, 15.3, -47.9, mRailT); D(-10, 15, -48.5, -8, 15.3, -47.9, mRailT); D(-8.5, 15, -70, -7.9, 15.3, -48, mRailT);
    for (let i = 0; i < 15; i++) { const za = -48 + (14 - i) * 4 / 3; S(-16, 0, za, -10, (i + 1) * 0.8, za + 4 / 3, mStair); }
    for (let i = 0; i < 15; i += 2) { const za = -48 + (14 - i) * 4 / 3 + 0.5, top = (i + 1) * 0.8; for (const x of [-16.3, -9.9]) D(x - 0.15, top, za - 0.15, x + 0.15, top + 3.2, za + 0.15, mRailT); }
    for (const [x, z, yaw] of [[-80, -62, 0], [-66, -62, 0], [-38, -56, Math.PI / 2]] as const) { const tb = addProp('table', x, 12, z, yaw); onTop(tb, ['mug', 'books', 'cactus'], 3); addProp('chair', x + (yaw ? -3 : 0), 12, z + (yaw ? 0 : 3), yaw ? Math.PI / 2 * 3 : Math.PI); }
    addProp('sofa', -52, 12, -66, 0); addProp('tv', -52, 12, -55, Math.PI); addProp('lamp', -58, 12, -66, 0); addProp('lamp', -88, 12, -68, 0);
    for (const [x, z] of [[-88, -50], [-46, -50], [-24, -68]] as const) addProp('plant', x, 12, z, R(0, 6));
    stack('crate', -28, -66, 2, 0); stack('box', -22, -60, 2, 0.1); addProp('bin', -72, 12, -52, 0);
    scatter(['box', 'books', 'bin', 'chair', 'cactus', 'crate'], 8, -88, -69, -20, -50, 12);
    // the front hall: checkouts, a snack corner, plants by the door
    for (const x0 of [-50, -30, -10]) { S(x0, 0, 36, x0 + 8, 3.4, 40, mCount); D(x0 - 0.2, 3.4, 35.8, x0 + 8.2, 3.6, 40.2, mTop); }
    for (const x0 of [-50, -30, -10]) { if (rng() < 0.8) addProp('mug', x0 + R(1, 7), 3.6, R(36.8, 39.2), R(0, 6)); if (rng() < 0.7) addProp('books', x0 + R(1, 7), 3.6, R(36.8, 39.2), R(0, 6)); }
    for (const [x, z] of [[-24, 66], [4, 66], [-56, 32], [27, 34]] as const) addProp('plant', x, 0, z, R(0, 6));
    for (const [x, z] of [[-28, 67], [8, 67], [-58, 67]] as const) addProp('bin', x, 0, z, 0);
    for (const [x, z] of [[-4, 46], [-1, 48.5]] as const) addProp('cone', x, 0, z, R(0, 6));
    for (const [x, z] of [[12, 52], [22, 61]] as const) { const tb = addProp('table', x, 0, z, 0); onTop(tb, ['mug', 'mug', 'books'], 2); for (const dz of [-2.8, 2.8]) addProp('chair', x + R(-1, 1), 0, z + dz, dz > 0 ? Math.PI : 0); }
    addProp('lamp', 27, 0, 46, 0); stack('box', -58, 47, 2, 0.15); addProp('box', -54, 0, 47, 1.4);
    scatter(['box', 'cone', 'bin', 'plant', 'chair', 'teddy', 'ball'], 8, -60, 42, 28, 68);
    // the storage room: pallet racks, crate stacks, barrels, tyres
    for (const cx of [39, 55]) for (const [z0, z1] of [[-66, -46], [-26, -6]] as const) {
        const x0 = cx - 3, x1 = cx + 3;
        for (const z of [z0, (z0 + z1) / 2, z1]) for (const x of [x0, x1 - 0.5]) S(x, 0, z - 0.25, x + 0.5, 11, z + 0.25, mRack);
        for (const y of [5, 10.5]) { S(x0, y, z0, x1, y + 0.5, z1, mRack); D(x0 - 0.05, y, z0, x0, y + 0.5, z1, mRackB); D(x1, y, z0, x1 + 0.05, y + 0.5, z1, mRackB); }
        for (const [y, lv] of [[0, 0], [5.5, 1], [11, 2]] as const) for (let z = z0 + 2.6; z < z1 - 2; z += 5) {
            if (Math.abs(z - (z0 + z1) / 2) < 2.4 || rng() < 0.25) continue;
            addProp(lv === 2 ? PK(['box', 'box', 'tyre']) : lv === 1 ? PK(['crate', 'box', 'barrel']) : PK(['crate', 'crate', 'barrel', 'box']), cx + R(-0.4, 0.4), y, z, Q());
        }
    }
    for (const [x, z, n] of [[68, -64, 2], [74, -64, 3], [82, -62, 1], [70, -20, 2], [84, -6, 2]] as const) stack('crate', x, z, n, rng() < 0.5 ? 0 : 0.3);
    for (const [x, z] of [[68, -44], [71, -46], [68, -48], [80, -34], [83, -36]] as const) addProp('barrel', x, 0, z, 0);
    for (const [x, z, n] of [[84, -54, 3], [76, -10, 2], [46, -38, 3]] as const) for (let i = 0; i < n; i++) addProp('tyre', x, i * T('tyre').h, z, R(0, 6));
    for (const [x0, z0] of [[62, -30], [74, -26]] as const) { S(x0, 0, z0, x0 + 6, 0.6, z0 + 5, mPallet); addProp('box', x0 + 3, 0.6, z0 + 2.5, 0); }
    scatter(['box', 'box', 'barrel', 'crate', 'bin', 'cone', 'tyre'], 14, 32, -69, 89, -2);
    // the showroom: living rooms, a dining area, an office corner
    D(36, 0, 6, 60, 0.04, 32, cmat('#e8b4c8')); D(64, 0, 6, 88, 0.04, 32, cmat('#b4d8e8'));
    for (const cx of [48, 76]) {
        S(cx - 5, 0, 8.6, cx + 5, 2, 11.4, M.woodDark); addProp('tv', cx, 2, 10, 0);
        addProp('sofa', cx, 0, 28, Math.PI); const tb = addProp('table', cx, 0, 20, 0); onTop(tb, ['mug', 'books', 'mug'], 3);
        addProp('lamp', cx - 9, 0, 29, 0); addProp('lamp', cx + 9, 0, 29, 0); addProp('chair', cx - 8, 0, 18, Math.PI / 2); addProp('plant', cx + 9, 0, 9, R(0, 6));
    }
    for (const [x, z] of [[42, 46], [54, 46], [42, 60], [54, 60]] as const) { const tb = addProp('table', x, 0, z, 0); onTop(tb, ['mug', 'mug', 'books', 'cactus'], 2); addProp('chair', x, 0, z - 2.9, 0); addProp('chair', x, 0, z + 2.9, Math.PI); }
    for (const [x, z] of [[68, 46], [78, 46], [68, 60]] as const) { const tb = addProp('table', x, 0, z, 0); onTop(tb, ['books', 'mug', 'cactus', 'books'], 3); addProp('chair', x, 0, z + 3, Math.PI); }
    shelf(88.2, 38, 66, 2.6, ['books', 'books', 'mug', 'cactus', 'duck'], [0.7, 0.7, 0.6, 0.3]);
    for (const [x, z] of [[33, 3], [33, 67], [62, 67], [86, 3]] as const) addProp('plant', x, 0, z, R(0, 6));
    addProp('lamp', 84, 0, 54, 0); addProp('bin', 74, 0, 66, 0); addProp('bin', 36, 0, 36, 0);
    scatter(['box', 'chair', 'plant', 'books', 'teddy', 'lamp', 'bin'], 10, 32, 2, 88, 68);
    // the loading dock: a lorry, pallets, tyres, cones, barrels
    S(90, 0, -71, 151, 8, -70, mFence); S(90, 0, 10, 151, 8, 11, mFence); S(150, 0, -70, 151, 8, 10, mFence);
    for (let x = 92; x < 150; x += 6) D(x, 8, -70.6, x + 0.4, 9, -70.2, mRailT);
    S(122, 1.4, -66, 142, 12, -52, mTruck); S(142, 0, -65, 148, 8.5, -53, mCab); D(147.9, 4.5, -64, 148.1, 7.5, -54, M.glass);
    const wheelGeo = lib.own(new THREE.CylinderGeometry(1.4, 1.4, 1.2, 16)), wheelMat = cmat('#26272b');
    for (const [x, z] of [[126, -66.6], [138, -66.6], [126, -51.4], [138, -51.4], [145, -65.6], [145, -52.4]] as const) { const w = new THREE.Mesh(wheelGeo, wheelMat); w.rotation.x = Math.PI / 2; w.position.set(x, 1.4, z); w.castShadow = true; group.add(w); }
    sg(132, 7.5, -51.9, 17, 3.2, 'KNICK-KNACK', 'DELIVERIES', '#7b2ff7', 0); sg(132, 7.5, -66.1, 17, 3.2, 'KNICK-KNACK', 'DELIVERIES', '#7b2ff7', Math.PI);
    S(134, 0, -14, 148, 6, -4, cmat('#2f7a45')); D(133.8, 6, -14.2, 148.2, 6.4, -3.8, cmat('#255f37'));
    for (const [x0, z0] of [[98, -44], [106, -44], [98, -36]] as const) { S(x0, 0, z0, x0 + 6, 0.6, z0 + 5, mPallet); if (rng() < 0.8) addProp(rng() < 0.5 ? 'box' : 'crate', x0 + 3, 0.6, z0 + 2.5, Q()); }
    for (const [x, z, n] of [[98, -64, 3], [104, -64, 2], [112, 4, 3], [144, -30, 2], [118, -10, 1]] as const) for (let i = 0; i < n; i++) addProp('tyre', x, i * T('tyre').h, z, R(0, 6));
    for (let x = 96; x < 146; x += 7) if (rng() < 0.75) addProp('cone', x + R(-1, 1), 0, R(4, 7), R(0, 6));
    for (const [x, z] of [[104, -18], [107, -20], [104, -22], [130, -40], [132, -43]] as const) addProp('barrel', x, 0, z, 0);
    for (const [x, z, n] of [[116, -30, 2], [140, -40, 1], [96, -8, 2]] as const) stack('crate', x, z, n, R(0, 0.4));
    addProp('bin', 120, 0, -68, 0); addProp('bin', 148, 0, 6, 0);
    scatter(['cone', 'tyre', 'box', 'barrel', 'crate', 'bin'], 12, 92, -68, 148, 8);
    if (!lite) trees(world, lib, group, seededRng(4242), [[162, -84, 1.1], [172, -40, 1.25], [165, 2, 1.0], [120, 26, 1.15], [150, 30, 1.0], [100, -86, 1.2]]);

    // where the seeker bots like to look (x, z, floor)
    const poi: [number, number, number][] = ([[-84, -30], [-70, -2], [-54, -30], [-38, 2], [-54, 6], [-84, 6], [-20, -20], [0, 20], [-8, -10], [10, -30], [-40, 52], [0, 58], [18, 56], [-30, 32],
        [46, -55], [48, -15], [76, -40], [76, -12], [62, -36], [48, 20], [76, 20], [48, 52], [76, 52], [62, 40], [110, -30], [130, -25], [100, -58], [112, 0], [138, -2],
        [-70, -58], [-40, -60], [-80, -58], [-50, -58, 12], [-80, -56, 12], [-30, -58, 12], [-66, -54, 12]] as const).map(([x, z, y]) => [x, z, y ?? 0]);

    // one instanced mesh per type: the whole map's props in ~20 draw calls
    const inst = types.map((Ty, t) => {
        const list = props.filter((p) => p.t === t); if (!list.length) return null;
        const im = new THREE.InstancedMesh(Ty.g, propMaterial(), list.length); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
        list.forEach((p, k) => { p.k = k; setPropMatrix(p, im, 0); });
        im.instanceMatrix.needsUpdate = true; group.add(im); return im;
    });
    // floor-level props by type (what hider bots copy)
    const by: Record<number, number[]> = {};
    props.forEach((p, i) => { if (p.y < 0.5 || Math.abs(p.y - 12) < 0.3) (by[p.t] ??= []).push(i); });
    const floorTypes = Object.entries(by).map(([t, l]) => ({ t: +t, l })).filter((o) => types[o.t]!.h < 6.6);
    world.flush(group);
    return {
        group, props, inst, poi, floorTypes, shutter, shutterMesh, solids,
        dispose() { for (const im of inst) im?.dispose(); group.removeFromParent(); },
    };
}

const _o = new THREE.Object3D();
/** place a map prop's instance (wobbling a little after a hit) */
export function setPropMatrix(p: MapProp, im: THREE.InstancedMesh, t: number): void {
    _o.position.set(p.x, p.y, p.z); _o.rotation.set(Math.cos(t * 31) * 0.05 * p.wob, p.yaw, Math.sin(t * 38) * 0.09 * p.wob); _o.updateMatrix();
    im.setMatrixAt(p.k, _o.matrix); im.instanceMatrix.needsUpdate = true;
}

/** the town's trees: a trunk box and two leafy blobs each */
function trees(world: World, lib: MaterialLib, group: THREE.Group, rnd: Rng, spots: [number, number, number][]): void {
    const leaves = new THREE.InstancedMesh(lib.own(new THREE.IcosahedronGeometry(1, 1)), lib.get('#3f9b3a', { rough: 0.9 }), spots.length * 2);
    const trunk = lib.get('#7a5232', { rough: 0.9 });
    const d = new THREE.Object3D(), col = new THREE.Color();
    spots.forEach(([x, z, s], i) => {
        world.solid(x - 0.7 * s, 0, z - 0.7 * s, x + 0.7 * s, 9 * s, z + 0.7 * s, trunk);
        d.position.set(x, 10 * s, z); d.scale.set(5 * s, 4.4 * s, 5 * s); d.rotation.set(0, rnd() * 3, 0); d.updateMatrix(); leaves.setMatrixAt(i * 2, d.matrix);
        d.position.set(x + 0.8 * s, 13 * s, z - 0.5 * s); d.scale.set(3.6 * s, 3.4 * s, 3.6 * s); d.updateMatrix(); leaves.setMatrixAt(i * 2 + 1, d.matrix);
        col.setHSL(0.29 + rnd() * 0.05, 0.5, 0.36 + rnd() * 0.08); leaves.setColorAt(i * 2, col); col.offsetHSL(0, 0, 0.05); leaves.setColorAt(i * 2 + 1, col);
    });
    leaves.castShadow = true; leaves.receiveShadow = true; leaves.computeBoundingSphere();
    group.add(leaves);
}
