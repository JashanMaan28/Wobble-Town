// Building Wobble Town, after art/refs/town-layout-topdown.png (layout.ts says where everything is): an island with
// cliffs in the sea; the shop row with its interiors on a pink promenade (north); the round plaza with the fountain
// and the spawn pad inside a ring road with a parking bay at each corner; the obby over its lava pit, the pond and
// waterfall and the Brawl Dome (west); the race track (south-west); the sports park with the Soccer Arcade (south);
// the airfield (east). Lamps, gardens, trees, rocks in the water and far islands round it off. The shop row was
// ported box for box from the old game; keep its numbers. Its middle two slots hold the Community Center (built in
// community.ts), with three shops either side.

import * as THREE from 'three';
import { mat, type MaterialLib, type MatOpts, type StdMat } from '../engine/materials';
import { pick, type Rng } from '../engine/math';
import { canvasTex, makeTownTextures, signTex, type TownTextures } from '../engine/textures';
import type { SeatLike } from '../engine/character';
import type { World } from '../engine/world';
import { COAST, ISLAND_BOX, PLAZA, RING, SPAWN_AT, SPOTS } from './layout';
import { Kit } from './kit';
import { BUNTING, Festival } from './festival';
import { VehicleParts } from './vehicles/models';
import { townMaterial, townPiece, townSet, whenTownModels, type TownFile } from './models';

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
        rock: o(mat('#9a8f80', { rough: 0.95 })),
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
    /** draw only the instances in view (and near you); maxDist: not past this far from the camera */
    cull?(im: THREE.InstancedMesh, maxDist?: number): void;
    /** stop culling a mesh that was taken out */
    uncull?(im: THREE.InstancedMesh): void;
}

export interface TownLayout {
    spawn: THREE.Vector3;
    /** checkpoint name -> where you respawn */
    checkpoints: Record<string, THREE.Vector3>;
    hills: THREE.Mesh[];
}

/** the town's own minigame spots call this with the game's id */
export type GameSpot = (id: string) => void;

/**
 * The same builder context, with everything it builds turned `turns` quarter turns about (px, pz) (counter-clockwise
 * seen from above, as rotation.y turns things). Boxes stay boxes, signs, seats and prompts turn with them, and meshes
 * go into a turned group (so a mesh placed after addMesh still lands right). Meshes added straight to `root` don't turn.
 */
export function turned(c: TownBuildContext, px: number, pz: number, turns: number): TownBuildContext {
    const k = ((turns % 4) + 4) % 4;
    if (!k) return c;
    const th = k * Math.PI / 2, cs = Math.round(Math.cos(th)), sn = Math.round(Math.sin(th));
    const tx = (x: number, z: number) => px + (x - px) * cs + (z - pz) * sn;
    const tz = (x: number, z: number) => pz - (x - px) * sn + (z - pz) * cs;
    const W = c.world;
    const world = {
        solid: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: Parameters<World['solid']>[6], o?: Parameters<World['solid']>[7]) =>
            W.solid(tx(x0, z0), y0, tz(x0, z0), tx(x1, z1), y1, tz(x1, z1), m, o),
        deco: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: Parameters<World['deco']>[6]) => {
            const ax = tx(x0, z0), az = tz(x0, z0), bx = tx(x1, z1), bz = tz(x1, z1);
            W.deco(Math.min(ax, bx), y0, Math.min(az, bz), Math.max(ax, bx), y1, Math.max(az, bz), m);
        },
    } as unknown as World;
    let group: THREE.Group | null = null;
    const holder = () => {
        if (!group) {
            group = new THREE.Group();
            group.rotation.y = th;
            group.position.set(px - (px * cs + pz * sn), 0, pz - (-px * sn + pz * cs));
            c.addMesh(group);
        }
        return group;
    };
    return {
        ...c,
        world,
        addSign: (x, y, z, w, h, t, rotY = 0) => c.addSign(tx(x, z), y, tz(x, z), w, h, t, rotY + th),
        addSeat: (x, y, z, yaw, label) => c.addSeat(tx(x, z), y, tz(x, z), yaw + th, label),
        addInteractable: (i) => c.addInteractable({ ...i, x: tx(i.x, i.z), z: tz(i.x, i.z) }),
        addMesh: (m) => { holder().add(m); return m; },
    };
}

/** the shop row: eight slots of 30 from x = -120; slots 3 and 4 (x -30..30) are the Community Center */
const STORES = [
    { slot: 0, name: 'SCOOPS', sub: 'ICE CREAM', wall: '#f8c8dc', accent: '#ff5fa2', floor: 'checker', kind: 'icecream' },
    { slot: 1, name: 'SNIP & STYLE', sub: 'HAIR SALON', wall: '#e6defa', accent: '#8e44ad', floor: 'tile', kind: 'salon' },
    { slot: 2, name: 'BEAN THERE', sub: 'CAFÉ', wall: '#e3cfb6', accent: '#6f4e37', floor: 'wood', kind: 'cafe' },
    { slot: 5, name: 'PIXEL ARCADE', sub: 'GAMES', wall: '#35305c', accent: '#7b2ff7', floor: 'carpet', kind: 'arcade' },
    { slot: 6, name: 'SLICE', sub: 'PIZZA', wall: '#fbe3c4', accent: '#e74c3c', floor: 'checker', kind: 'pizza' },
    { slot: 7, name: 'BOOK NOOK', sub: 'BOOKS', wall: '#efe4d2', accent: '#2e7d32', floor: 'wood', kind: 'books' },
] as const;
/** the shop row's slots the Community Center stands in */
const HALL_SLOTS: readonly number[] = [3, 4];

export const SPAWN = new THREE.Vector3(SPAWN_AT.x, SPAWN_AT.y, SPAWN_AT.z);

/** the coast as a closed, evenly spaced line of points (with the outward normal at each) */
function coastLine(n: number): { x: number; z: number; nx: number; nz: number }[] {
    const curve = new THREE.CatmullRomCurve3(COAST.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
    const P = curve.getSpacedPoints(n).slice(0, n);
    return P.map((p, i) => {
        const a = P[(i + n - 1) % n]!, b = P[(i + 1) % n]!;
        let nx = b.z - a.z, nz = -(b.x - a.x);
        const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
        if (nx * (p.x - ISLAND_BOX.cx) + nz * (p.z - ISLAND_BOX.cz) < 0) { nx = -nx; nz = -nz; }
        return { x: p.x, z: p.z, nx, nz };
    });
}

function inside(poly: readonly { x: number; z: number }[], x: number, z: number): boolean {
    let r = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i]!, b = poly[j]!;
        if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) r = !r;
    }
    return r;
}

/** a flat band along a closed curve through `pts`, from offset o0 to o1 across it (a track, its kerbs) */
function band(pts: readonly (readonly [number, number])[], n: number, o0: number, o1: number, y: number, color?: (i: number) => THREE.Color): THREE.BufferGeometry {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
    const P = curve.getSpacedPoints(n).slice(0, n);
    const N = P.map((p, i) => { const a = P[(i + n - 1) % n]!, b = P[(i + 1) % n]!; const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l] as const; });
    const pos: number[] = [], col: number[] = [];
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, p = P[i]!, q = P[j]!, [ax, az] = N[i]!, [bx, bz] = N[j]!;
        const A = [p.x + ax * o0, y, p.z + az * o0], B = [p.x + ax * o1, y, p.z + az * o1], C = [q.x + bx * o0, y, q.z + bz * o0], D = [q.x + bx * o1, y, q.z + bz * o1];
        pos.push(...A, ...C, ...B, ...B, ...C, ...D);
        if (color) { const k = color(i); for (let v = 0; v < 6; v++) col.push(k.r, k.g, k.b); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
}

/** water falling over a lip: bright streaks that run down while the mesh is on screen */
function fallingWater(lib: MaterialLib): THREE.MeshStandardMaterial {
    const t = lib.own(canvasTex(64, 256, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        for (let i = 0; i < 46; i++) {
            const x = (i * 37) % w, y = (i * 91) % h, len = 40 + (i * 53) % 120, a = 0.25 + ((i * 29) % 10) / 16;
            const grd = g.createLinearGradient(0, y, 0, y + len);
            grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(0.5, `rgba(255,255,255,${a})`); grd.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = grd;
            for (const dy of [0, -h]) g.fillRect(x, y + dy, 2 + (i % 3), len);
        }
    }));
    t.repeat.set(7, 1);
    const m = lib.own(new THREE.MeshStandardMaterial({ color: '#bfeeff', map: t, transparent: true, opacity: 0.9, roughness: 0.05, emissive: '#53c6ff', emissiveIntensity: 0.3, side: THREE.DoubleSide, depthWrite: false }));
    m.userData.tick = () => { t.offset.y = (performance.now() / 1000 * 0.8) % 1; };
    return m;
}

/** the sea's ripples: a tiling normal map made from a few sine waves */
function seaNormals(lib: MaterialLib): THREE.CanvasTexture {
    const N = 256, hgt = new Float32Array(N * N), TAU = Math.PI * 2;
    const waves = [[1, 2, 0.9, 0.3], [3, 1, 0.55, 1.7], [-2, 5, 0.35, 2.4], [6, -3, 0.25, 0.9], [-7, -6, 0.16, 4.1], [11, 4, 0.1, 5.3]] as const;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        let v = 0;
        for (const [fx, fy, a, ph] of waves) v += a * Math.sin(TAU * (fx * x + fy * y) / N + ph);
        hgt[y * N + x] = v;
    }
    const t = canvasTex(N, N, (g) => {
        const img = g.createImageData(N, N);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
            const dx = hgt[y * N + (x + 1) % N]! - hgt[y * N + (x + N - 1) % N]!, dy = hgt[((y + 1) % N) * N + x]! - hgt[((y + N - 1) % N) * N + x]!;
            const nx = -dx * 3, ny = -dy * 3, l = Math.hypot(nx, ny, 1), i = (y * N + x) * 4;
            img.data[i] = (nx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
        }
        g.putImageData(img, 0, 0);
    });
    t.colorSpace = THREE.NoColorSpace;
    return lib.own(t);
}

export function buildTown(c: TownBuildContext, spot: GameSpot): TownLayout {
    const { world: W, M, rng, cmat, root } = c;
    const solid = W.solid.bind(W), deco = W.deco.bind(W);
    const rnd = rng;
    const lib = c.lib;
    const layout: TownLayout = { spawn: SPAWN.clone(), checkpoints: {}, hills: [] };
    const flat = (g: THREE.BufferGeometry, m: THREE.Material, y: number, shadow = true, x = 0, z = 0) => {
        const mesh = c.addMesh(new THREE.Mesh(lib.own(g), m));
        // a constant depth nudge, more the higher the layer (no slope factor: at a low angle that let a layer beat
        // the paint and kerbs boxed on top of it)
        if (y > -0.1) { m.polygonOffset = true; m.polygonOffsetFactor = 0; m.polygonOffsetUnits = -Math.round(4 + y * 200); }
        mesh.rotation.x = -Math.PI / 2; mesh.position.set(x, y, z); mesh.receiveShadow = shadow;
        mesh.matrixAutoUpdate = false; mesh.updateMatrix();
        return mesh;
    };
    const texMat = (t: THREE.Texture, color: string, rep: number, o: THREE.MeshStandardMaterialParameters = {}) => {
        const tx = lib.own(t.clone()); tx.needsUpdate = true; tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(rep, rep);
        return lib.own(new THREE.MeshStandardMaterial({ color, map: tx, roughness: 0.9, ...o }));
    };
    const plainMat = (color: string, o: THREE.MeshStandardMaterialParameters = {}) => lib.own(new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o }));
    const CX = PLAZA.x, CZ = PLAZA.z;
    /** a whole modelled piece (models.ts) at (x, y, z) turned yaw, in place of the simple shapes standing in for it */
    const hero = (file: TownFile, x: number, y: number, z: number, yaw: number, simple: readonly THREE.Object3D[]) => whenTownModels(() => {
        const set = townSet(file);
        if (!set.length) return;
        const g = new THREE.Group();
        g.position.set(x, y, z); g.rotation.y = yaw;
        const own = <T extends { dispose(): void }>(t: T) => lib.own(t);
        for (const { mat, geo } of set) {
            const m = new THREE.Mesh(lib.own(geo), townMaterial(mat, own, M.lamp));
            m.castShadow = mat !== 'water' && mat !== 'padglow'; m.receiveShadow = true;
            if (mat === 'water') m.renderOrder = 1;
            g.add(m);
        }
        c.addMesh(g);
        for (const o of simple) o.removeFromParent();
    });

    // ---------- the island, its cliffs and the sea ----------
    // The grass sits a little below y = 0 (where you walk) and everything flat on it is layered well clear of the
    // next thing down, so nothing flickers through anything else from far away.
    const GRASS_Y = -0.15, SEA_Y = -6;
    const coast = coastLine(480);
    const kit = new Kit(c, M.lamp);
    {
        const shape = new THREE.Shape(coast.map((p) => new THREE.Vector2(p.x, -p.z)));
        const gTex = lib.own(c.tex.grass.clone()); gTex.needsUpdate = true; gTex.wrapS = gTex.wrapT = THREE.RepeatWrapping; gTex.repeat.set(1 / 80, 1 / 80);
        flat(new THREE.ShapeGeometry(shape, 1), lib.own(new THREE.MeshStandardMaterial({ map: gTex, color: '#c0d99c', roughness: 0.95 })), GRASS_Y);
        // the cliffs: rows of jagged rock bands going down to the sea, in layers of brown
        const n = coast.length, rows = [[0, 0.3], [-2.6, 1.0], [-5.4, 1.8], [SEA_Y - 3 - GRASS_Y, 2.6]] as const;
        const jag = coast.map(() => rows.map(() => (rnd() - 0.5) * 1.6));
        const bands = ['#6a9b3f', '#c69d6e', '#a97f58', '#8a6447'].map((h) => new THREE.Color(h));
        const pos: number[] = [], col: number[] = [];
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n, a = coast[i]!, b = coast[j]!;
            const v = (p: typeof a, k: number, r: number) => { const [dy, out] = rows[r]!; const o = out + Math.max(0, jag[k]![r]!); return [p.x + p.nx * o, GRASS_Y + dy + (r ? jag[k]![r]! * 0.4 : 0), p.z + p.nz * o]; };
            for (let r = 0; r < rows.length - 1; r++) {
                const A = v(a, i, r), B = v(b, j, r), C = v(a, i, r + 1), D = v(b, j, r + 1);
                pos.push(...A, ...C, ...B, ...B, ...C, ...D);
                const k = bands[r + 1]!.clone().offsetHSL(0, 0, ((i * 7 + r * 3) % 5 - 2) * 0.015);
                if (r === 0 && i % 3 === 0) k.copy(bands[0]!);   // tufts of grass hanging over the edge
                for (let q = 0; q < 6; q++) col.push(k.r, k.g, k.b);
            }
        }
        const cg = new THREE.BufferGeometry();
        cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        cg.computeVertexNormals();
        const cliff = c.addMesh(new THREE.Mesh(lib.own(cg), lib.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true, side: THREE.DoubleSide }))));
        cliff.receiveShadow = true; cliff.matrixAutoUpdate = false; cliff.updateMatrix();
        // the sea, a lighter band of shallows and a ring of foam round the island
        // the sea: deep blue with rippling normals that drift, so the sky and the sun glint off it
        const ripples = seaNormals(lib);
        ripples.repeat.set(90, 90); ripples.anisotropy = 8;
        const sea = flat(new THREE.PlaneGeometry(6000, 6000), plainMat('#1385c9', { roughness: 0.16, metalness: 0, normalMap: ripples, normalScale: new THREE.Vector2(0.22, 0.22) }), SEA_Y, false);
        sea.onBeforeRender = () => { const k = performance.now() / 1000; ripples.offset.set(k * 0.011 % 1, k * 0.007 % 1); };
        // a band round the coast from o0 to o1 out, fading from alpha a0 at its inner edge to a1 at its outer one
        const ring = (o0: number, o1: number, a0 = 1, a1 = 1) => {
            const p2: number[] = [], col: number[] = [];
            for (let i = 0; i < n; i++) {
                const a = coast[i]!, b = coast[(i + 1) % n]!;
                const A = [a.x + a.nx * o0, 0, a.z + a.nz * o0], B = [b.x + b.nx * o0, 0, b.z + b.nz * o0], C = [a.x + a.nx * o1, 0, a.z + a.nz * o1], D = [b.x + b.nx * o1, 0, b.z + b.nz * o1];
                p2.push(...A, ...B, ...C, ...C, ...B, ...D);
                for (const k of [a0, a0, a1, a1, a0, a1]) col.push(1, 1, 1, k);
            }
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p2, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.computeVertexNormals();
            return lib.own(g);
        };
        const shallow = c.addMesh(new THREE.Mesh(ring(2, 42, 0.85, 0), plainMat('#58d6e8', { transparent: true, vertexColors: true, roughness: 0.2, side: THREE.DoubleSide, depthWrite: false })));
        shallow.position.y = SEA_Y + 0.05;
        const foam = c.addMesh(new THREE.Mesh(ring(1.5, 7, 0.9, 0), plainMat('#ffffff', { transparent: true, vertexColors: true, roughness: 0.6, side: THREE.DoubleSide, depthWrite: false })));
        foam.position.y = SEA_Y + 0.1;
        for (let i = 0; i < 90; i++) {
            const p = coast[(i * 53 + ((rnd() * 7) | 0)) % n]!, out = 4 + rnd() * 18, s = 2 + rnd() * 5;
            kit.rock(p.x + p.nx * out, SEA_Y + s * 0.2, p.z + p.nz * out, s, rnd);
        }
        // you can't walk off the island: a ring of invisible boxes just past the edge (the plane flies over them)
        for (const p of coast) { const x = p.x + p.nx * 3.6, z = p.z + p.nz * 3.6; solid(x - 3.6, 0, z - 3.6, x + 3.6, 30, z + 3.6, null, { cam: false, tag: 'edge' }); }
    }

    // ---------- the shop row (north) ----------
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
    // a big 3D sign on the roof of each shop, as in the picture: what the shop sells
    const roofIcon = (kind: string, xc: number) => {
        const y = 30.5, z = ZF - 6, mesh = (g: THREE.BufferGeometry, col: string, x: number, yy: number, zz: number, rx = 0, ry = 0, rz = 0) => {
            const m = c.addMesh(new THREE.Mesh(lib.own(g), cmat(col))); m.position.set(x, yy, zz); m.rotation.set(rx, ry, rz); m.castShadow = true; return m;
        };
        if (kind === 'icecream') {
            mesh(new THREE.ConeGeometry(2.4, 6, 12), '#e0a35c', xc, y + 3.2, z, Math.PI);
            mesh(new THREE.SphereGeometry(2.6, 16, 12), '#ff9ec7', xc, y + 7, z); mesh(new THREE.SphereGeometry(2.1, 16, 12), '#fff3d6', xc, y + 9.8, z);
            mesh(new THREE.SphereGeometry(0.6, 10, 8), '#e53935', xc, y + 12, z);
        } else if (kind === 'salon') {
            for (const s of [-1, 1]) {
                mesh(new THREE.BoxGeometry(0.8, 8, 0.6), '#d9dde3', xc + s * 0.4, y + 6, z, 0, 0, s * 0.45);
                mesh(new THREE.TorusGeometry(1.5, 0.45, 8, 16), '#ff5fa2', xc + s * 2.4, y + 2, z);
            }
        } else if (kind === 'cafe') {
            mesh(new THREE.CylinderGeometry(3, 2.4, 4.6, 16), '#ffffff', xc, y + 2.6, z);
            mesh(new THREE.CylinderGeometry(2.7, 2.7, 0.2, 16), '#6f4e37', xc, y + 4.85, z);
            mesh(new THREE.TorusGeometry(1.3, 0.4, 8, 16), '#ffffff', xc + 3.1, y + 2.8, z);
            mesh(new THREE.CylinderGeometry(4, 4, 0.4, 16), '#f3e3d0', xc, y + 0.4, z);
        } else if (kind === 'pizza') {
            const s = new THREE.Shape(); s.moveTo(-4, 0); s.lineTo(4, 0); s.lineTo(0, 7); s.closePath();
            mesh(new THREE.ExtrudeGeometry(s, { depth: 0.8, bevelEnabled: false }), '#f7c548', xc, y + 1, z);
            mesh(new THREE.BoxGeometry(8.4, 1.2, 1), '#c8803a', xc, y + 0.8, z + 0.4);
            for (const [dx, dy] of [[-1.4, 2.4], [1.3, 2.6], [0, 4.6]] as const) mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.3, 12), '#d63a2f', xc + dx, y + dy, z + 0.95, Math.PI / 2);
        } else if (kind === 'books') {
            for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(4, 0.6, s < 0 ? 5.5 : 5.62), s < 0 ? '#2e7d32' : '#1e88e5', xc + s * 1.9, y + 2.4, z, 0, 0, s * -0.35);
            for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(3.6, 0.3, 5.1), '#fffbe8', xc + s * 1.8, y + 2.85, z, 0, 0, s * -0.35);
        }
    };
    STORES.forEach((st) => {
        const k = st.slot, xs = X0 + k * UW, xc = xs + UW / 2;
        const wallM = cmat(st.wall, { map: c.tex.plaster, tile: 8 }), acc = cmat(st.accent);
        const F0 = ZF - 1;
        const floorM = st.floor === 'checker' ? M.checker : st.floor === 'wood' ? M.wood : st.floor === 'carpet' ? M.carpet : M.tile;
        // the floor sits inside the walls (its tiled edge would show along the bottom of the back wall)
        solid(xs, 0, ZB + 1, xs + UW, 0.5, ZF, floorM);
        solid(xs, 0, ZB, xs + UW, 29, ZB + 1, wallM);                                   // back
        // the side walls: a shared one stays inside (behind the front, in front of the back wall, under the roof) so
        // none of its faces lies in the plane of a neighbour's; the two end walls stand a little proud of everything
        // (the Community Center's own walls stand next to it)
        if (k === 0) solid(xs - 0.6, 0, ZB - 0.1, xs + 0.5, 30.6, ZF + 0.1, wallM);
        else if (!HALL_SLOTS.includes(k - 1)) solid(xs - 0.5, 0.5, ZB + 1, xs + 0.5, 28, F0, wallM);
        if (k === 7) solid(xs + UW - 0.5, 0, ZB - 0.1, xs + UW + 0.6, 30.6, ZF + 0.1, wallM);
        // storefront: piers, sills, glass, door
        solid(xs, 0.5, F0, xs + 3, 14, ZF, wallM); solid(xs + UW - 3, 0.5, F0, xs + UW, 14, ZF, wallM);
        for (const [a, b] of [[xs + 3, xc - 5], [xc + 5, xs + UW - 3]] as const) {
            solid(a, 0.5, F0, b, 2.5, ZF, acc);
            solid(a, 11, F0, b, 14, ZF, wallM);
            solid(a, 2.5, ZF - 0.7, b, 11, ZF - 0.3, M.glass, { cam: false });
        }
        solid(xc - 5, 0.5, F0, xc - 3, 14, ZF, acc); solid(xc + 3, 0.5, F0, xc + 5, 14, ZF, acc);
        solid(xc - 3, 9.5, F0, xc + 3, 14, ZF, wallM);
        // a striped awning with a scalloped valance
        for (let i = 0; i < 9; i++) {
            const m = i % 2 ? M.white : acc, x0 = xc - 9 + i * 2;
            deco(x0, 10 + 0.0, ZF, x0 + 2, 10.5, ZF + 1.5, m); deco(x0, 9.6, ZF + 1.5, x0 + 2, 10.1, ZF + 3, m); deco(x0, 9.2, ZF + 3, x0 + 2, 9.7, ZF + 4.6, m);
            deco(x0, 8.2 + (i % 2) * 0.4, ZF + 4.5, x0 + 2, 9.2, ZF + 4.7, m);
        }
        roofIcon(st.kind, xc);
        c.addSign(xc, 12.4, ZF + 0.05, 17, 3.2, signTex(st.name, st.sub, st.accent));
        // upper floors, windows, roof, parapet
        solid(xs, 14, ZB + 1, xs + UW, 15, ZF, M.concrete);
        solid(xs, 15, F0, xs + UW, 28, ZF, wallM);
        for (let wx = xs + 3; wx < xs + UW - 4; wx += 9) { deco(wx, 17, ZF - 0.02, wx + 6, 25, ZF + 0.12, M.window); deco(wx - 0.4, 16.6, ZF, wx + 6.4, 17, ZF + 0.4, M.white); }
        solid(xs, 28, ZB + 1, xs + UW, 29, ZF, M.roof);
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
        } else if (st.kind === 'arcade') {
            // (Wobbly Soccer moved to its own arcade in the sports park; this is just another cabinet now)
            for (let i = 0; i < 4; i++) for (const side of [0, 1]) {
                const ax = side ? xs + UW - 4 : xs + 1, cz = -26 - i * 7;
                solid(ax, 0.5, cz - 1.5, ax + 3, 8, cz + 1.5, cmat(pick(['#e91e63', '#2196f3', '#ffeb3b', '#4caf50'], rnd)));
                deco(side ? ax - 0.05 : ax + 3, 4.5, cz - 1.2, side ? ax : ax + 3.05, 7, cz + 1.2, cmat('#111111', { emissive: pick(['#33e1ff', '#ff4fd8', '#7cff6b'], rnd), ei: 0.9 }));
            }
            solid(xc - 3, 0.5, -42, xc + 3, 3.4, -34, cmat('#1e88e5'));
            deco(xc - 2.6, 3.4, -41.6, xc + 2.6, 3.5, -34.4, cmat('#ffffff'));
            // the big high-score cabinet against the back wall (it opened Wobble Strike, which is shelved: see shared/games.ts)
            solid(xc - 4.5, 0.5, ZB + 1, xc + 4.5, 11, ZB + 4.5, cmat('#15151c'));
            deco(xc - 3.6, 3.6, ZB + 4.5, xc + 3.6, 9.4, ZB + 4.62, cmat('#000000', { emissive: '#ff4b2b', ei: 0.9 }));
            deco(xc - 4.7, 11, ZB + 0.9, xc + 4.7, 11.5, ZB + 4.7, cmat('#ff4b2b', { emissive: '#ff4b2b', ei: 0.7 }));
            deco(xc - 3.4, 0.5, ZB + 4.6, xc + 3.4, 0.56, ZB + 10, cmat('#ff4b2b', { emissive: '#ff4b2b', ei: 0.5, noShadow: true }));
            c.addSign(xc, 6.5, ZB + 4.66, 6.8, 1.4, signTex('HIGH SCORES', 'INSERT COIN', '#ff4b2b'));
            c.addSign(xc, 12.6, ZB + 4.75, 9, 1.6, signTex('PIXEL ARCADE', '', '#15151c', '#ff4b2b'));
            // a big gamepad on the roof, as in the picture
            const pad = cmat('#f4f1ff'), btn = (col: string) => cmat(col, { emissive: col, ei: 0.6 });
            solid(xc - 8, 30.5, ZF - 6, xc + 8, 36, ZF - 3, pad);
            solid(xc - 11, 30.5, ZF - 6, xc - 6, 34, ZF - 3, pad); solid(xc + 6, 30.5, ZF - 6, xc + 11, 34, ZF - 3, pad);
            deco(xc - 7.5, 32.6, ZF - 3.05, xc - 3.5, 33.6, ZF - 2.9, cmat('#3a3550')); deco(xc - 6, 31.1, ZF - 3.05, xc - 5, 35.1, ZF - 2.9, cmat('#3a3550'));
            for (const [dx, dy, col] of [[4.5, 34, '#ff4fd8'], [6.3, 32.8, '#33e1ff'], [4.5, 31.6, '#7cff6b'], [2.7, 32.8, '#ffd23f']] as const) deco(xc + dx - 0.6, dy - 0.6, ZF - 3.05, xc + dx + 0.6, dy + 0.6, ZF - 2.85, btn(col));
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
    for (const [x, z] of [[-90, -40], [-52, -45], [40, -38], [95, -44]] as const) solid(x, 29, z, x + 6, 32.5, z + 5, M.metal);
    solid(64, 29, -50, 72, 30.5, -46, M.woodDark); c.addSeat(68, 30.5, -48, 0, 'Bench');

    // ---------- the pink promenade in front of the shops (it was Main Street) ----------
    const pink = cmat('#f6c9d2', { map: c.tex.tile, tile: 8 });
    solid(-128, 0, -20, 236, 0.5, 14, pink);
    solid(230, 0, -30, 236, 0.5, -20, pink);
    solid(236, 0, -24, 262, 0.5, -20, pink);   // on past the casino's corner to the paint pavilion
    deco(-127.9, 0, 13.6, 235.9, 0.62, 14.2, M.curb);
    const bench = (x: number, z: number, yaw: number, y = 0) => {
        // yaw = which way you face when sitting (0 = +z)
        const ax = Math.abs(Math.cos(yaw)) > 0.5, hw = ax ? 3 : 1.1, hd = ax ? 1.1 : 3;
        solid(x - hw, y, z - hd, x + hw, y + 1.6, z + hd, null);
        kit.bench(x, z, yaw, y);
        c.addSeat(x, y + 1.6, z, yaw, 'Bench');
    };
    const lamp = (x: number, z: number, y = 0) => { solid(x - 0.4, y, z - 0.4, x + 0.4, y + 9, z + 0.4, null); kit.lampPost(x, z, y); };
    const umbrella = (x: number, z: number, y = 0, col = '#e53935') => { solid(x - 1.6, y, z - 1.6, x + 1.6, y + 3, z + 1.6, null); kit.umbrella(x, z, y, col); };
    const tree = (x: number, z: number, s: number, kind: 'round' | 'pine' | 'cherry' = 'round', y = 0) => {
        solid(x - 0.6 * s, y, z - 0.6 * s, x + 0.6 * s, y + 7 * s, z + 0.6 * s, null);
        if (kind === 'pine') kit.pine(x, z, s, rnd, y); else kit.tree(x, z, s, rnd, kind === 'cherry', y);
    };
    const flowers = ['#ff6fa5', '#ffd84a', '#ffffff', '#b06cff', '#ff8a3d'];
    for (let k = 0; k <= 8; k++) {
        const x = X0 + k * UW;
        // (the Community Center lays out its own forecourt)
        if (!(HALL_SLOTS.includes(k) && HALL_SLOTS.includes(k - 1))) lamp(x, 10, 0.5);
        if (k < 8 && !HALL_SLOTS.includes(k)) {
            const pxc = x + 15;
            solid(pxc + 7, 0.5, 8, pxc + 12, 2, 12, M.wood);
            for (let f = 0; f < 3; f++) kit.bush(pxc + 8 + f * 1.6, 10 + (f % 2) * 0.6, 0.9, flowers[(k + f) % 5]!, rnd, 2);
            bench(pxc - 9, 5, Math.PI, 0.5);
        }
    }
    lamp(190, 10, 0.5); lamp(232, 10, 0.5);
    // café tables out front of the ice cream shop, the café and the pizza place
    for (const [xc, col] of [[-105, '#ff5fa2'], [-45, '#e53935'], [75, '#e53935']] as const) for (const dx of [-8, 8]) umbrella(xc + dx, -8, 0.5, col);

    // ---------- the plaza and the ring road ----------
    flat(new THREE.CircleGeometry(RING.inner, 72), texMat(c.tex.paving, '#ffffff', 22), 0.05, true, CX, CZ);
    for (const [r0, r1] of [[13, 14.6], [33, 34.6], [RING.plaza - 1.6, RING.plaza]] as const) flat(new THREE.RingGeometry(r0, r1, 72, 1), plainMat('#d8b39d'), 0.09, true, CX, CZ);
    flat(new THREE.RingGeometry(RING.inner, RING.outer, 96, 1), texMat(c.tex.asphalt, '#ffffff', 14), 0.04, true, CX, CZ);
    flat(new THREE.RingGeometry(RING.outer, RING.walk, 96, 1), texMat(c.tex.sidewalk, '#d9d5cf', 16), 0.1, true, CX, CZ);
    const lineM = plainMat('#f5f5f5', { roughness: 0.6 });
    for (const r of [RING.inner + 1, RING.outer - 1.5]) flat(new THREE.RingGeometry(r, r + 0.5, 128, 1), lineM, 0.08, false, CX, CZ);
    flat(new THREE.RingGeometry(RING.inner - 0.6, RING.inner, 96, 1), plainMat('#b9bcc1'), 0.2, true, CX, CZ);
    {
        const dashes = c.addMesh(new THREE.InstancedMesh(lib.own(new THREE.BoxGeometry(0.5, 0.04, 5)), plainMat('#f6c90e', { roughness: 0.6, polygonOffset: true, polygonOffsetUnits: -20 }), 64));
        const d = new THREE.Object3D(), R = (RING.inner + RING.outer) / 2;
        let n = 0;
        for (let i = 0; i < 64; i++) {
            const a = (i + 0.5) / 64 * Math.PI * 2;
            if (Math.abs(Math.sin(2 * a)) < 0.22) continue;   // not across the crosswalks
            d.position.set(CX + Math.cos(a) * R, 0.08, CZ + Math.sin(a) * R); d.rotation.set(0, -a, 0); d.updateMatrix();
            dashes.setMatrixAt(n++, d.matrix);
        }
        dashes.count = n; dashes.computeBoundingSphere();
    }
    // the crosswalks where the four paths cross the ring
    // (flat paint, a layer above the road and its edge lines, each stripe cut to the curve of the road)
    {
        const stripe = plainMat('#f2f2f2', { roughness: 0.6 });
        for (const s of [-1, 1]) for (let k = -4; k <= 4; k++) {
            const u = k * 2.2, a = Math.sqrt(RING.inner ** 2 - u * u) + 0.6, b = Math.sqrt(RING.outer ** 2 - u * u) - 0.6, mid = s * (a + b) / 2;
            flat(new THREE.PlaneGeometry(1.4, b - a), stripe, 0.12, false, CX + u, CZ + mid);
            flat(new THREE.PlaneGeometry(b - a, 1.4), stripe, 0.12, false, CX + mid, CZ + u);
        }
    }
    // the gardens: four quarters between the paths, edged with hedges, full of flowering bushes and trees
    const gardenM = texMat(c.tex.lawn, '#ffffff', 10);
    const chess = SPOTS.chess, gate = SPOTS.defense;
    for (let q = 0; q < 4; q++) {
        const t0 = q * Math.PI / 2 + 0.2, tl = Math.PI / 2 - 0.4;
        flat(new THREE.RingGeometry(34, 76, 24, 1, t0, tl), gardenM, 0.25, true, CX, CZ);
        // (a ring in the xy plane laid flat: angle t lands at x = cos t, z = -sin t)
        const at = (t: number, r: number) => [CX + Math.cos(t) * r, CZ - Math.sin(t) * r] as const;
        for (const [r, h] of [[75.5, 1.5], [35, 1]] as const) {
            const steps = Math.ceil(r * tl / 4);
            for (let i = 0; i < steps; i++) { const t = t0 + (i + 0.5) / steps * tl, [x, z] = at(t, r); kit.hedge(x, z, r * tl / steps + 0.6, t - Math.PI / 2, h, 0.25); }
        }
        for (let f = 0; f < 16; f++) {
            const [x, z] = at(t0 + 0.08 + rnd() * (tl - 0.16), 42 + rnd() * 28);
            if (Math.hypot(x - chess.x, z - chess.z) < 11 || Math.hypot(x - gate.x, z - gate.z) < 16) continue;
            kit.bush(x, z, 1 + rnd() * 0.5, flowers[f % 5]!, rnd, 0.25);
        }
        for (const [u, r] of [[0.2, 58], [0.5, 66], [0.8, 56]] as const) {
            const [x, z] = at(t0 + tl * u, r);
            if (Math.hypot(x - chess.x, z - chess.z) < 13 || Math.hypot(x - gate.x, z - gate.z) < 18) continue;
            tree(x, z, 0.85 + rnd() * 0.3, 'round', 0.25);
        }
    }
    // benches round the fountain, facing it
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) for (const s of [-1, 1]) {
        const x = CX + dx * 25 + dz * s * 11, z = CZ + dz * 25 + dx * s * 11;
        bench(x, z, Math.atan2(-dx, -dz));
    }
    // lamps round the plaza and round the outside of the ring
    for (let i = 0; i < 12; i++) {
        const a = (i / 12 + 1 / 48) * Math.PI * 2;
        lamp(CX + Math.cos(a) * (RING.plaza + 1), CZ + Math.sin(a) * (RING.plaza + 1));
        lamp(CX + Math.cos(a) * (RING.walk - 3), CZ + Math.sin(a) * (RING.walk - 3));
    }
    const fest = new Festival(c, M.lamp);
    // ---------- the seaside festival on the plaza (festival.ts, festival.glb) ----------
    // Garland posts stand just inside the lawn along both edges of all four paths, with bunting and festoon bulbs
    // slung between them, so from the spawn pad two strings of flags run either side of you down to the fountain.
    // Every string hangs over the lawn, never the paving. Then: a stone kerb on each lawn edge with a strip of
    // flowers behind it, barrel planters where each path meets the bench ring and on the diagonals, a band of
    // festival tiles round the fountain, and swallowtail banners on the plaza's lamps. Its randomness has its own
    // seed, so the rest of the town comes out as it always did.
    {
        let seed = 0x5eaf00d;
        const frnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const at = (t: number, r: number) => [CX + Math.cos(t) * r, CZ - Math.sin(t) * r] as const;
        const EDGE = 0.2, POST_IN = 1.3, POSTS = [37.5, 50, 62.5, 74.5];
        const kerb: THREE.Matrix4[] = [], d = new THREE.Object3D();
        let colour = 0;
        for (let q = 0; q < 4; q++) for (const s of [-1, 1]) {
            const A = q * Math.PI / 2, te = A + s * EDGE;
            // the kerb along the lawn's edge, between the inner and outer hedges
            const [kx, kz] = at(te, 55.4);
            d.position.set(kx, 0.2, kz); d.rotation.set(0, te, 0); d.scale.set(38.6, 0.44, 0.7); d.updateMatrix();
            kerb.push(d.matrix.clone());
            // the posts, their lantern arms reaching toward the path, and the strings between them
            const yaw = Math.atan2(-s * Math.cos(A), s * Math.sin(A));
            const tops: [number, number][] = [];
            for (const r of POSTS) {
                const [x, z] = at(A + s * (EDGE + POST_IN / r), r);
                solid(x - 0.45, 0, z - 0.45, x + 0.45, 8.6, z + 0.45, null);
                fest.post(x, z, yaw, 0.25);
                tops.push([x, z]);
            }
            for (let i = 0; i + 1 < tops.length; i++) {
                const [ax, az] = tops[i]!, [bx, bz] = tops[i + 1]!, y = 0.25 + Festival.TIE_Y;
                fest.string(ax, y, az, bx, y, bz, 1.05, colour); colour += 2;
            }
            // flowers behind the kerb, between the posts
            for (let r = 39.5; r < 73; r += 2.6 + frnd() * 0.8) {
                if (POSTS.some((p) => Math.abs(p - r) < 1.6)) continue;
                const [x, z] = at(A + s * (EDGE + 2.5 / r), r);
                kit.bush(x, z, 0.5 + frnd() * 0.15, frnd() < 0.85 ? BUNTING[Math.floor(frnd() * 5)]! : null, frnd, 0.25);
            }
        }
        {
            const im = c.addMesh(new THREE.InstancedMesh(lib.own(new THREE.BoxGeometry(1, 1, 1)), plainMat('#efe2cc', { roughness: 0.8 }), kerb.length));
            kerb.forEach((m, i) => im.setMatrixAt(i, m));
            im.castShadow = false; im.receiveShadow = true; im.computeBoundingSphere();
        }
        // barrel planters full of flowers: a pair where each path meets the bench ring, one on each diagonal
        const planter = (x: number, z: number, s: number) => {
            solid(x - 1.1 * s, 0, z - 1.1 * s, x + 1.1 * s, 1.45 * s, z + 1.1 * s, null);
            fest.planter(x, z, frnd() * 6.28, s);
            const top = 1.22 * s;
            kit.bush(x, z, 0.72 * s, BUNTING[Math.floor(frnd() * 5)]!, frnd, top);
            for (let k = 0; k < 2; k++) { const a = frnd() * 6.28; kit.bush(x + Math.cos(a) * 0.45 * s, z + Math.sin(a) * 0.45 * s, 0.45 * s, BUNTING[Math.floor(frnd() * 5)]!, frnd, top); }
        };
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) for (const s of [-1, 1]) planter(CX + dx * 30.5 + dz * s * 9.2, CZ + dz * 30.5 + dx * s * 9.2, 1);
        for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; planter(CX + Math.cos(a) * 27, CZ + Math.sin(a) * 27, 1.25); }
        // a band of festival tiles round the fountain, edged in ink
        {
            const g = new THREE.RingGeometry(17.4, 18.8, 120, 1).toNonIndexed();
            const tiles = ['#ff8a2b', '#f5e4c8', '#2f8fa0', '#f5e4c8', '#5fd3b0', '#f5e4c8', '#ffd23f', '#f5e4c8'].map((h) => new THREE.Color(h));
            const n = g.getAttribute('position').count, col = new Float32Array(n * 3);
            for (let v = 0; v < n; v++) { const k = tiles[Math.floor(v / 6) % tiles.length]!; col.set([k.r, k.g, k.b], v * 3); }
            g.setAttribute('color', new THREE.BufferAttribute(col, 3));
            flat(g, plainMat('#ffffff', { vertexColors: true, roughness: 0.6 }), 0.09, true, CX, CZ);
            for (const r of [17.4, 18.8]) flat(new THREE.RingGeometry(r - 0.14, r + 0.14, 120, 1), plainMat('#13586a', { roughness: 0.5 }), 0.1, true, CX, CZ);
        }
        // swallowtail banners on the plaza's lamps, flying round the ring so you see their faces from the fountain
        const flags = ['#ff8a2b', '#13586a', '#ff5a6e', '#2f8fa0'];
        for (let i = 0; i < 12; i++) {
            const a = (i / 12 + 1 / 48) * Math.PI * 2;
            fest.banner(CX + Math.cos(a) * (RING.plaza + 1), CZ + Math.sin(a) * (RING.plaza + 1), Math.atan2(-Math.cos(a), -Math.sin(a)), flags[i % flags.length]!);
        }
    }
    // the fountain: a carved basin, two scalloped bowls with gold trim and water falling from each (fountain.glb);
    // simple cylinders stand in until the model has loaded
    {
        const stone = cmat('#e3ddd5'), water = cmat('#5cc8ff', { opacity: 0.85, rough: 0.05, emissive: '#2aa8ff', ei: 0.35, noShadow: true });
        const simple: THREE.Object3D[] = [];
        const cyl = (r0: number, r1: number, h: number, m: THREE.Material, y: number, seg = 24) => {
            const mesh = c.addMesh(new THREE.Mesh(lib.own(new THREE.CylinderGeometry(r0, r1, h, seg)), m)); mesh.position.set(CX, y, CZ); mesh.castShadow = true; mesh.receiveShadow = true; simple.push(mesh); return mesh;
        };
        cyl(10.2, 10.8, 1.8, stone, 0.9); cyl(9.4, 9.4, 1.3, water, 1.0, 32); cyl(11.4, 11.4, 0.3, cmat('#c9b6a6'), 0.15, 32);
        cyl(1.2, 1.6, 6, stone, 3.8); cyl(4.4, 1.6, 1.2, stone, 6.6); cyl(3.8, 3.8, 0.5, water, 7.0);
        cyl(0.7, 0.9, 3, stone, 8.6); cyl(2.4, 0.9, 0.8, stone, 10.2); cyl(1.9, 1.9, 0.3, water, 10.6);
        const rimRadius = 11.35;
        for (let band = 0; band < 9; band++) {
            const halfWidth = rimRadius * Math.cos((band + 0.25) * Math.PI / 18);
            const halfDepth = rimRadius * Math.sin((band + 0.75) * Math.PI / 18);
            solid(CX - halfWidth, 0, CZ - halfDepth, CX + halfWidth, 2.1, CZ + halfDepth, null);
        }
        solid(CX - 1.6, 0, CZ - 1.6, CX + 1.6, 12, CZ + 1.6, null);
        hero('fountain', CX, 0, CZ, 0, simple);
        // falling water: open curtains from each bowl's lip and a jet from the crown, the streaks running down
        const fall = fallingWater(lib);
        const curtain = (r0: number, r1: number, y0: number, y1: number, seg: number) => {
            const m = c.addMesh(new THREE.Mesh(lib.own(new THREE.CylinderGeometry(r0, r1, y1 - y0, seg, 1, true)), fall));
            m.position.set(CX, (y0 + y1) / 2, CZ); m.renderOrder = 2; m.onBeforeRender = fall.userData.tick as () => void;
            return m;
        };
        curtain(2.98, 4.7, 7.15, 10.85, 48); curtain(5.52, 7.4, 1.5, 7.25, 64);
        const jet = curtain(0.08, 0.32, 12.3, 15.2, 12); jet.rotation.x = Math.PI;
        // a little water channel out to the spawn pad
        deco(CX + 11.4, 0, CZ - 1.6, SPAWN_AT.x - 7, 0.4, CZ + 1.6, stone);
        deco(CX + 11.4, 0.4, CZ - 1, SPAWN_AT.x - 7, 0.45, CZ + 1, water);
    }
    // the spawn pad: a white stone disc inlaid with gold and a glowing ring, eight little pylons topped with crystals
    // (spawn.glb); a plain disc and ring until the model has loaded
    const sp = layout.spawn;
    {
        const simple: THREE.Object3D[] = [];
        const padM = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.CylinderGeometry(6, 6.6, 0.4, 32)), cmat('#eef1f4')));
        padM.position.set(sp.x, 0.2, sp.z); padM.receiveShadow = true; simple.push(padM);
        const glow = cmat('#3bc4ff', { emissive: '#3bc4ff', ei: 0.8 });
        const ring = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.TorusGeometry(4.6, 0.3, 8, 40)), glow));
        ring.rotation.x = Math.PI / 2; ring.position.set(sp.x, 0.42, sp.z); simple.push(ring);
        hero('spawn', sp.x, 0, sp.z, Math.PI / 8, simple);
    }
    solid(sp.x - 4.5, 0, sp.z - 4.5, sp.x + 4.5, 0.4, sp.z + 4.5, null, { checkpoint: 'spawn' });

    // ---------- a parking bay at each corner of the ring, with parked cars ----------
    const BAYS = [[1, -1], [-1, -1], [-1, 1], [1, 1]] as const;
    const parts = lib.own(new VehicleParts());
    const parked: Record<string, readonly number[]> = { '1,-1': [-12, 12], '-1,-1': [-12, -4, 12], '-1,1': [-12, 12], '1,1': [-12, -4] };
    const carCols = ['#f4c430', '#e53935', '#1e88e5', '#ff7eb6', '#43a047', '#f5f5f5'];
    let ci = 0;
    for (const [sx, sz] of BAYS) {
        const bx = CX + sx * 95, bz = CZ + sz * 95;
        deco(bx - 16, -0.1, bz - 10, bx + 16, 0.035, bz + 10, M.asphalt);
        deco(bx - sx * 12, -0.1, bz - sz * 5, bx - sx * 26, 0.0, bz - sz * 19, M.asphalt);
        for (let j = 0; j <= 4; j++) deco(bx - 16 + j * 8 - 0.2, 0, bz - 9, bx - 16 + j * 8 + 0.2, 0.07, bz + 9, M.white);
        for (const dx of parked[`${sx},${sz}`]!) {
            const car = parts.car(carCols[ci++ % carCols.length]!), x = bx + dx;
            car.root.position.set(x, 0, bz); car.root.rotation.y = sz < 0 ? Math.PI : 0;
            for (const m of car.casters) m.castShadow = true;
            c.addMesh(car.root);
            solid(x - 3.1, 0, bz - 6.3, x + 3.1, 4, bz + 6.3, null);
        }
    }

    // ---------- paths out to everything (none of them overlap, so none flicker) ----------
    const PATHS: readonly (readonly [number, number, number, number])[] = [
        [-118, 124, CX - RING.walk, 136], [-118, 136, -106, 242], [-144, 230, -118, 242],   // west, to the obby
        [CX + RING.walk, 124, 165, 136],                                                     // east, to the airfield
        [CX - 6, CZ + RING.walk, CX + 6, 256],                                                // south, to the sports park
        [-76, 235, -64, 256], [-104, 256, -64, 262],                                          // the race track
        [-156, 28, -83, 40], [-156, -10, -144, 28], [-192, -10, -156, -2], [-196, -58, -184, -10],   // the dome and the Beds islet
        [-144, -4, -128, 6],                                                                  // the promenade's west end
    ];
    for (const [x0, z0, x1, z1] of PATHS) deco(x0, -0.1, z0, x1, 0.03, z1, M.path);

    // ---------- the obby (west), over a lava pit in front of a cliff ----------
    const OX = -152, PZ0 = 228, PZ1 = 244;
    solid(OX - 8, 0, PZ0, OX + 8, 0.8, PZ1, cmat('#2ecc71'), { checkpoint: 'obby' });
    layout.checkpoints.obby = new THREE.Vector3(OX, 0.8, (PZ0 + PZ1) / 2);
    for (const z of [PZ0 + 1.5, PZ1 - 1.5]) deco(OX + 8.6, 0, z - 0.2, OX + 9, 7.6, z + 0.2, M.metal);
    c.addSign(OX + 9.05, 6, (PZ0 + PZ1) / 2, 14, 2.6, signTex('THE OBBY', 'DON\'T TOUCH THE LAVA!', '#e67e22'), Math.PI / 2);
    for (const [dx, dz, col] of [[-7, PZ0 + 1, '#ff2d55'], [7, PZ0 + 1, '#ffcc00'], [-7, PZ1 - 1, '#0a84ff'], [7, PZ1 - 1, '#34c759']] as const) kit.flag(OX + dx, dz, col, 9, 0.8);
    solid(OX - 34, 0, 88, OX + 30, 0.35, PZ0, M.lava, { kill: true });
    deco(OX - 35, 0, 87, OX + 31, 0.6, 88, M.rock); deco(OX - 35, 0, 88, OX - 34, 0.6, PZ0, M.rock); deco(OX + 30, 0, 88, OX + 31, 0.6, PZ0, M.rock);
    const neon = ['#ff2d55', '#ffcc00', '#34c759', '#0a84ff', '#bf5af2', '#ff9f0a'];
    const hoopG = lib.own(new THREE.TorusGeometry(2.6, 0.32, 8, 24));
    let lastTop = 0.8;
    for (let i = 0; i < 15; i++) {
        const z = PZ0 - 8 - i * 8, x = OX + [0, 7, 0, -7][i % 4]!, top = 1.6 + i * 0.95;
        const big = i === 7, size = big ? 9 : (i % 5 === 4 ? 3.6 : 5);
        solid(x - size / 2, top - 1, z - size / 2, x + size / 2, top, z + size / 2, cmat(big ? '#2ecc71' : neon[i % neon.length]!, { emissive: big ? '#000000' : neon[i % neon.length], ei: 0.15 }), big ? { checkpoint: 'obby2' } : {});
        if (big) layout.checkpoints.obby2 = new THREE.Vector3(x, top, z);
        if (!big) solid(x - 0.4, 0.35, z - 0.4, x + 0.4, top - 1, z + 0.4, M.metal);
        if (i % 4 === 2) { const h = c.addMesh(new THREE.Mesh(hoopG, M.gold)); h.position.set(x, top + 4.2, z - 4); h.castShadow = true; }
        lastTop = top;
    }
    const FZ2 = PZ0 - 8 - 15 * 8 + 4;
    solid(OX - 7, lastTop - 1 + 0.9, FZ2 - 6, OX + 7, lastTop + 0.9, FZ2 + 6, M.gold, { finish: true });
    const trophy = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.CylinderGeometry(1.4, 0.6, 2.4, 16)), M.gold)); trophy.position.set(OX, lastTop + 2.8, FZ2 - 3); trophy.castShadow = true;
    for (const dx of [-6, 6]) kit.flag(OX + dx, FZ2 - 5, '#ffcc00', 7, lastTop + 0.9);
    // the cliff behind the pit: stepped rock with grass on top
    const grassTop = cmat('#6aaa3a');
    for (let z = 84; z < 236; z += 7) {
        const h = 9 + rnd() * 10, x0 = -206 + rnd() * 3;
        solid(x0, 0, z, -188, h, z + 7.4, M.rock);
        deco(x0 - 0.3, h, z - 0.2, -187.7, h + 0.8, z + 7.6, grassTop);
        if (rnd() < 0.5) tree(x0 + 6, z + 3.7, 0.7, 'cherry', h + 0.8);
    }

    // ---------- the pond and the waterfall ----------
    {
        const px = -168, pz = 60;
        flat(new THREE.CircleGeometry(15, 40), plainMat('#46b4ea', { roughness: 0.1, metalness: 0.1 }), 0.12, false, px, pz);
        flat(new THREE.RingGeometry(15, 17.5, 40, 1), plainMat('#a59f96'), 0.3, true, px, pz);
        for (const [dx, dz, fl] of [[-4, 5, true], [5, -3, false], [2, 8, true], [-7, -6, false], [8, 4, true]] as const) {
            const lily = c.addMesh(new THREE.Mesh(lib.own(new THREE.CylinderGeometry(1.5, 1.5, 0.1, 10)), plainMat('#4caf50', { flatShading: true })));
            lily.position.set(px + dx, 0.2, pz + dz);
            if (fl) kit.bush(px + dx, pz + dz, 0.5, '#ff8fc8', rnd, -0.1);
        }
        for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2 + rnd() * 0.3; kit.rock(px + Math.cos(a) * 17.5, 0.5, pz + Math.sin(a) * 17.5, 1.2 + rnd() * 1.4, rnd); }
        solid(-206, 0, 40, -186, 22, 80, M.rock);
        solid(-200, 22, 46, -188, 26, 74, M.rock);
        deco(-206.3, 22, 39.7, -185.7, 22.8, 80.3, grassTop); deco(-200.3, 26, 45.7, -187.7, 26.8, 74.3, grassTop);
        deco(-186.4, 0.2, 54, -185.6, 22, 66, cmat('#bfe8ff', { opacity: 0.85, rough: 0.1, emissive: '#7fd4ff', ei: 0.2, noShadow: true }));
        deco(-187, 0.12, 52, -180, 0.6, 68, cmat('#ffffff', { noShadow: true }));
        tree(-196, 34, 0.9, 'cherry'); tree(-178, 84, 0.8, 'cherry');
    }

    // ---------- the race track (south-west) and the Wobble Kart start arch ----------
    {
        const T: readonly (readonly [number, number])[] = [[-66, 280], [-110, 272], [-160, 274], [-200, 288], [-212, 318], [-195, 345], [-165, 348], [-145, 328], [-120, 322], [-100, 342], [-110, 366], [-80, 375], [-62, 352], [-60, 318]];
        const track = c.addMesh(new THREE.Mesh(lib.own(band(T, 260, -6.5, 6.5, 0.05)), plainMat('#55585e', { side: THREE.DoubleSide })));
        track.receiveShadow = true;
        const red = new THREE.Color('#e53935'), white = new THREE.Color('#f5f5f5');
        const kerbM = lib.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }));
        for (const [a, b] of [[-8.2, -6.5], [6.5, 8.2]] as const) { const k = c.addMesh(new THREE.Mesh(lib.own(band(T, 260, a, b, 0.12, (i) => ((i >> 1) % 2 ? red : white))), kerbM)); k.receiveShadow = true; }
        const { x: ax, z: az } = SPOTS.kart;
        deco(ax - 1.6, 0, az - 6.5, ax + 1.6, 0.16, az + 6.5, M.checker);
        for (const dz of [-10, 10]) solid(ax - 1, 0, az + dz - 1, ax + 1, 13, az + dz + 1, cmat('#ff4b2b'));
        for (let k = 0; k < 10; k++) deco(ax - 1.3, 13, az - 11 + k * 2.2, ax + 1.3, 15.6, az - 8.8 + k * 2.2, k % 2 ? M.white : M.black);
        const t = signTex('WOBBLE KART', 'PRESS E TO RACE', '#ff4b2b');
        c.addSign(ax - 1.35, 14.3, az, 18, 2, t, -Math.PI / 2); c.addSign(ax + 1.35, 14.3, az, 18, 2, t, Math.PI / 2);
        for (const dz of [-10, 10]) kit.flag(ax, az + dz, dz < 0 ? '#ffd23f' : '#3d8bff', 6, 13.5);
        const cone = c.lib.own(new THREE.ConeGeometry(0.7, 1.8, 12));
        for (const [dx, dz] of [[4, -9], [5, -7], [4, 9], [5, 7]] as const) { const m = c.addMesh(new THREE.Mesh(cone, cmat('#ff7a00'))); m.position.set(ax + dx, 0.9, az + dz); m.castShadow = true; }
        c.addInteractable({ x: ax, y: 0, z: az, r: 15, h: 6, text: 'Race', obj: 'Wobble Kart', act: () => spot('kart') });
        // the pit garage with three karts, its roof in red and white stripes
        const gx = -200, gz = 252;
        deco(gx - 14.9, -0.1, gz - 7.9, gx + 14.9, 0.05, gz + 7.9, M.concrete);
        solid(gx - 15, 0, gz - 8, gx + 15, 9, gz - 7, cmat('#f2f2f2'));
        for (const s of [-1, 1]) solid(gx + s * 15 - 0.5, 0, gz - 8, gx + s * 15 + 0.5, 9, gz + 8, cmat('#f2f2f2'));
        for (let k = 0; k < 8; k++) solid(gx - 16 + k * 4, 9, gz - 9, gx - 12 + k * 4, 10, gz + 9, k % 2 ? M.white : cmat('#e53935'));
        c.addSign(gx, 11.6, gz + 9.05, 14, 2.4, signTex('PIT GARAGE', 'WOBBLE KART', '#e53935'));
        deco(gx - 7, 10, gz + 8.9, gx + 7, 13, gz + 9, cmat('#e53935'));
        for (const [i, col] of [[-1, '#ff4b2b'], [0, '#3d8bff'], [1, '#ffd23f']] as const) {
            const kx = gx + i * 8;
            deco(kx - 1.6, 0.6, gz - 3, kx + 1.6, 1.6, gz + 2, cmat(col));
            deco(kx - 0.8, 1.6, gz - 1.2, kx + 0.8, 2.4, gz + 0.6, cmat('#222326'));
            for (const [wx, wz] of [[-1.9, -2.2], [1.9, -2.2], [-1.9, 1.2], [1.9, 1.2]] as const) deco(kx + wx - 0.4, 0, gz + wz - 0.6, kx + wx + 0.4, 1.2, gz + wz + 0.6, M.black);
        }
        for (const [x, z, col] of [[-56, 262, '#ff4b2b'], [-222, 300, '#ffd23f'], [-205, 362, '#3d8bff'], [-78, 330, '#ff4b2b'], [-130, 300, '#7cff6b'], [-170, 262, '#ffd23f']] as const) kit.flag(x, z, col);
        const tyre = lib.own(new THREE.TorusGeometry(1.1, 0.5, 6, 12)); tyre.rotateX(Math.PI / 2);
        const tyreM = plainMat('#222326', { flatShading: true });
        for (const [x, z] of [[-218, 330], [-216, 336], [-70, 330], [-150, 360], [-90, 300], [-220, 310]] as const) for (let k = 0; k < 3; k++) { const m = c.addMesh(new THREE.Mesh(tyre, tyreM)); m.position.set(x, 0.5 + k * 0.95, z); m.castShadow = true; }
    }

    // ---------- the sports park (south): blue tiles, the Soccer Arcade and a little pitch ----------
    deco(-45, -0.1, 256, 135, 0.0, 356, cmat('#bfe0f5', { map: c.tex.tile, tile: 8 }));
    {
        const { x: sx, z: sz } = SPOTS.soccer;
        const x0 = sx - 22, x1 = sx + 22, z0 = sz - 13, z1 = sz + 13;
        const wallM = cmat('#1f5f3a', { map: c.tex.plaster, tile: 8 }), green = cmat('#3dff7a', { emissive: '#3dff7a', ei: 0.9 });
        solid(x0, 0, z0, x1, 0.5, z1, M.carpet);
        solid(x0, 0.5, z1 - 1, x1, 14, z1, wallM);
        solid(x0, 0.5, z0, x0 + 1, 14, z1, wallM); solid(x1 - 1, 0.5, z0, x1, 14, z1, wallM);
        for (const [a, b] of [[x0 + 1, sx - 5], [sx + 5, x1 - 1]] as const) {
            solid(a, 0.5, z0, b, 2.5, z0 + 1, green);
            solid(a, 2.5, z0 + 0.3, b, 11, z0 + 0.7, M.glass, { cam: false });
        }
        solid(x0, 11, z0, x1, 14, z0 + 1, wallM);
        solid(x0, 14, z0, x1, 15, z1, M.roof);
        deco(x0 - 0.2, 14, z0 - 0.3, x1 + 0.2, 14.6, z0 + 0.2, green);
        deco(x0 - 0.2, 14, z0 + 0.2, x0 + 0.3, 14.6, z1 + 0.2, green); deco(x1 - 0.3, 14, z0 + 0.2, x1 + 0.2, 14.6, z1 + 0.2, green);
        c.addSign(sx, 12.5, z0 - 0.05, 16, 2.6, signTex('WOBBLY SOCCER', 'ARCADE · PLAY AT THE CABINET', '#1e8449'), Math.PI);
        // the ball on the roof
        solid(sx - 2, 15, sz - 2, sx + 2, 16.5, sz + 2, M.metal);
        const ball = new THREE.Group(), ballG = lib.own(new THREE.SphereGeometry(4.2, 28, 18)), patchG = lib.own(new THREE.SphereGeometry(1.45, 12, 8));
        ball.add(new THREE.Mesh(ballG, cmat('#ffffff')));
        const icoG = new THREE.IcosahedronGeometry(1, 0), ico = icoG.getAttribute('position'), seen = new Set<string>(), dark = cmat('#1d1f24');
        for (let i = 0; i < ico.count; i++) {
            const v = new THREE.Vector3().fromBufferAttribute(ico, i).normalize(), key = v.toArray().map((n) => n.toFixed(2)).join();
            if (seen.has(key)) continue; seen.add(key);
            const p = new THREE.Mesh(patchG, dark); p.position.copy(v.multiplyScalar(3.35)); ball.add(p);
        }
        icoG.dispose();
        ball.position.set(sx, 20.7, sz); ball.rotation.set(0.4, 0.3, 0); ball.traverse((o) => { o.castShadow = true; });
        c.addMesh(ball);
        // cabinets along the back wall; the one in the middle is Wobbly Soccer
        for (const dx of [-16, -10, 10, 16]) {
            const ax = sx + dx;
            solid(ax - 1.5, 0.5, z1 - 4, ax + 1.5, 8, z1 - 1, cmat(pick(['#e91e63', '#2196f3', '#ffeb3b', '#4caf50'], rnd)));
            deco(ax - 1.2, 4.5, z1 - 4.05, ax + 1.2, 7, z1 - 4, cmat('#111111', { emissive: pick(['#33e1ff', '#ff4fd8', '#7cff6b'], rnd), ei: 0.9 }));
        }
        const ax = sx, cz = z1 - 1;
        solid(ax - 1.8, 0.5, cz - 3.6, ax + 1.8, 9, cz, cmat('#0f3d1f'));
        deco(ax - 1.5, 4.2, cz - 3.65, ax + 1.5, 7.4, cz - 3.6, cmat('#000000', { emissive: '#2ecc71', ei: 0.9 }));
        deco(ax - 1.9, 9, cz - 3.7, ax + 1.9, 9.4, cz + 0.1, cmat('#f1c40f', { emissive: '#f1c40f', ei: 0.7 }));
        deco(ax - 1.5, 0.5, cz - 8.6, ax + 1.5, 0.56, cz - 3.6, cmat('#2ecc71', { emissive: '#2ecc71', ei: 0.5, noShadow: true }));
        c.addSign(ax, 5.8, cz - 3.72, 2.8, 0.75, signTex('WOBBLY SOCCER', 'PRESS E', '#1e8449'), Math.PI);
        c.addSign(ax, 8.2, cz - 3.75, 3.2, 0.6, signTex('PLAY ONLINE', '', '#0f3d1f', '#f1c40f'), Math.PI);
        c.addInteractable({ x: ax, y: 0.5, z: cz - 7, r: 6.5, h: 6, text: 'Play', obj: 'Wobbly Soccer', act: () => spot('soccer') });
        // a five-a-side pitch in the corner
        const fx0 = 58, fx1 = 128, fz0 = 314, fz1 = 350, fcx = (fx0 + fx1) / 2, fcz = (fz0 + fz1) / 2;
        deco(fx0 - 2, 0, fz0 - 2, fx1 + 2, 0.06, fz1 + 2, cmat('#4fae4a'));
        for (const [a, b, cc, d] of [[fx0, fz0, fx1, fz0 + 0.4], [fx0, fz1 - 0.4, fx1, fz1], [fx0, fz0 + 0.4, fx0 + 0.4, fz1 - 0.4], [fx1 - 0.4, fz0 + 0.4, fx1, fz1 - 0.4], [fcx - 0.2, fz0 + 0.4, fcx + 0.2, fz1 - 0.4]] as const) deco(a, 0.06, b, cc, 0.1, d, M.white);
        for (const [gx, s] of [[fx0, -1], [fx1, 1]] as const) {
            for (const dz of [-5, 5]) solid(gx - 0.25, 0, fcz + dz - 0.25, gx + 0.25, 4.5, fcz + dz + 0.25, M.white);
            deco(gx - 0.25, 4.3, fcz - 4.75, gx + 0.25, 4.8, fcz + 4.75, M.white);
            deco(gx + s * 2.2 - 0.1, 0.06, fcz - 5, gx + s * 2.2 + 0.1, 4.3, fcz + 5, cmat('#e8eef5', { opacity: 0.5 }));
        }
        const fb = c.addMesh(new THREE.Mesh(ballG, cmat('#ffffff'))); fb.scale.setScalar(0.28); fb.position.set(fcx + 6, 1.2, fcz - 3); fb.castShadow = true;
        // benches, lamps, bushes round the park
        for (const x of [40, 60, 115]) bench(x, 262, Math.PI);
        for (const [x, z] of [[-40, 260], [130, 260], [-40, 352], [130, 352], [48, 300], [48, 340]] as const) lamp(x, z);
        for (let i = 0; i < 10; i++) kit.bush(-42 + i * 19, 354, 1.3, flowers[i % 5]!, rnd);
    }

    // ---------- the airfield (east): the apron and the control tower ----------
    {
        deco(165, -0.1, -5, 226, 0.0, 275, cmat('#cfd2d6', { map: c.tex.sidewalk, tile: 10 }));
        for (let z = 46; z < 270; z += 10) deco(179.8, 0, z, 180.2, 0.06, z + 6, M.yellow);
        const tx = 200, tz = 32, white = cmat('#eef1f5'), blue = cmat('#34495e'), sky = cmat('#2f80ed');
        solid(tx - 7, 0, tz - 7, tx + 7, 8, tz + 7, white);
        deco(tx - 7.05, 7, tz - 7.05, tx + 7.05, 7.9, tz + 7.05, sky);
        const shaft = c.addMesh(new THREE.Mesh(lib.own(new THREE.CylinderGeometry(3.4, 4, 13, 12)), white)); shaft.position.set(tx, 14.5, tz); shaft.castShadow = true;
        solid(tx - 3.4, 8, tz - 3.4, tx + 3.4, 21, tz + 3.4, null);
        const cab = c.addMesh(new THREE.Mesh(lib.own(new THREE.CylinderGeometry(6.4, 5.2, 5, 8)), cmat('#9fd4ff', { opacity: 0.75, rough: 0.05, metal: 0.3, emissive: '#5ab0ff', ei: 0.15 }))); cab.position.set(tx, 24, tz);
        const deck = c.addMesh(new THREE.Mesh(lib.own(new THREE.CylinderGeometry(6.6, 6.6, 1, 8)), blue)); deck.position.set(tx, 21, tz); deck.castShadow = true;
        const roofC = c.addMesh(new THREE.Mesh(lib.own(new THREE.CylinderGeometry(4, 7, 1.6, 8)), blue)); roofC.position.set(tx, 27.3, tz); roofC.castShadow = true;
        solid(tx - 6.4, 20.5, tz - 6.4, tx + 6.4, 28, tz + 6.4, null);
        solid(tx - 0.3, 28, tz - 0.3, tx + 0.3, 30, tz + 0.3, M.metal);
        const dish = c.addMesh(new THREE.Mesh(lib.own(new THREE.SphereGeometry(2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 3)), cmat('#ffffff')));
        dish.position.set(tx, 31.2, tz); dish.rotation.x = Math.PI * 0.75;
        solid(tx - 19, 0, tz - 6, tx - 7, 7.5, tz + 6, cmat('#b9cbe0', { map: c.tex.plaster, tile: 8 }));
        solid(tx - 19.5, 7.5, tz - 6.5, tx - 6.5, 8.3, tz + 6.5, sky);
        for (const z of [tz - 4, tz + 1]) deco(tx - 19.05, 3, z, tx - 19, 6, z + 3, M.window);
        // a fuel truck, crates and cones
        deco(214, 0.8, 70, 220, 4.4, 82, cmat('#ffd23f')); deco(214.5, 0.8, 82, 219.5, 5.4, 87, cmat('#ffd23f')); deco(214.6, 3, 87, 219.4, 4.8, 87.1, M.window);
        for (const [x, z] of [[214, 66], [214, 89], [220, 66], [220, 89]] as const) deco(x - 0.6, 0, z - 0.8, x + 0.6, 1.4, z + 0.8, M.black);
        solid(213.5, 0, 66, 220.5, 5.4, 87, null);
        for (const [x, z, h] of [[174, 205, 0], [177.5, 205, 0], [174, 205, 3], [174, 209, 0]] as const) solid(x - 1.5, h, z - 1.5, x + 1.5, h + 3, z + 1.5, M.wood);
        const cone = c.lib.own(new THREE.ConeGeometry(0.6, 1.6, 10));
        for (let z = 20; z < 270; z += 25) { const m = c.addMesh(new THREE.Mesh(cone, cmat('#ff7a00'))); m.position.set(226.5, 0.8, z); }
        for (const z of [60, 150, 255]) lamp(167, z);
    }

    // ---------- trees: round ones inland, more pines toward the coast ----------
    const keep: readonly (readonly [number, number, number, number])[] = [
        [-135, -92, 266, 22],                                   // the shops, the promenade, the casino and the paint pavilion
        [-210, 80, -100, 252], [-212, 30, -140, 90],            // the obby, the pond
        [-228, -82, -126, 2], [-162, -14, -74, 46],             // the dome, the Beds islet and their paths
        [-232, 238, -36, 386],                                  // the race track
        [-50, 250, 140, 360],                                   // the sports park
        [156, -36, 306, 282],                                   // the airfield
        [-122, 116, -80, 146], [136, 116, 172, 146], [16, 238, 40, 262], [-80, 226, -60, 268],   // paths
    ];
    const blocked = (x: number, z: number) => {
        if (Math.hypot(x - CX, z - CZ) < RING.walk + 9) return true;
        for (const [sx, sz] of BAYS) { const bx = CX + sx * 95, bz = CZ + sz * 95; if (Math.abs(x - bx) < 32 && Math.abs(z - bz) < 26) return true; }
        for (const [x0, z0, x1, z1] of keep) if (x > x0 && x < x1 && z > z0 && z < z1) return true;
        return false;
    };
    const coastDist = (x: number, z: number) => { let best = 1e9; for (let i = 0; i < coast.length; i += 2) { const p = coast[i]!; const d = Math.hypot(p.x - x, p.z - z); if (d < best) best = d; } return best; };
    const placed: [number, number][] = [];
    for (let tries = 0, made = 0; tries < 3000 && made < 210; tries++) {
        const x = ISLAND_BOX.x0 + rnd() * (ISLAND_BOX.x1 - ISLAND_BOX.x0), z = ISLAND_BOX.z0 + rnd() * (ISLAND_BOX.z1 - ISLAND_BOX.z0);
        if (!inside(coast, x, z) || blocked(x, z)) continue;
        const cd = coastDist(x, z);
        if (cd < 9) continue;
        if (placed.some(([tx, tz]) => Math.abs(tx - x) < 12 && Math.abs(tz - z) < 12)) continue;
        placed.push([x, z]); made++;
        tree(x, z, 0.8 + rnd() * 0.5, rnd() < (cd < 40 ? 0.6 : 0.25) ? 'pine' : 'round');
    }
    // a few flowering bushes round the outside of the ring
    for (let i = 0; i < 40; i++) {
        const a = rnd() * Math.PI * 2, r = RING.walk + 3 + rnd() * 5, x = CX + Math.cos(a) * r, z = CZ + Math.sin(a) * r;
        if (Math.abs(Math.sin(2 * a)) < 0.25 || Math.abs(Math.cos(2 * a)) < 0.3) continue;   // not on the paths or in the bays
        kit.bush(x, z, 1.1 + rnd() * 0.5, rnd() < 0.6 ? flowers[i % 5]! : null, rnd);
    }

    // ---------- the sky: clouds, a floating island, and far islands on the horizon ----------
    for (let i = 0; i < 14; i++) {
        const a = i / 14 * Math.PI * 2 + rnd() * 0.4, r = 180 + rnd() * 260;
        kit.cloud(ISLAND_BOX.cx + Math.cos(a) * r, 120 + rnd() * 80, ISLAND_BOX.cz + Math.sin(a) * r, 9 + rnd() * 8, rnd);
    }
    {
        const fx = -285, fy = 70, fz = -135, rockM = plainMat('#9a7652', { flatShading: true, roughness: 1 });
        const top = c.addMesh(new THREE.Mesh(lib.own(new THREE.CylinderGeometry(17, 15, 3, 9)), plainMat('#6fbf4a', { flatShading: true }))); top.position.set(fx, fy, fz);
        const under = c.addMesh(new THREE.Mesh(lib.own(new THREE.ConeGeometry(15, 24, 9)), rockM)); under.position.set(fx, fy - 13.5, fz); under.rotation.x = Math.PI;
        for (const m of [top, under]) { m.castShadow = true; m.receiveShadow = true; }
        // a bed on it (the Wobble Beds islet is just below)
        deco(fx - 3, fy + 1.5, fz - 6, fx + 3, fy + 2.4, fz + 6, cmat('#8a5a2b')); deco(fx - 2.8, fy + 2.4, fz - 5.8, fx + 2.8, fy + 3.4, fz + 5.8, cmat('#ff4d4d')); deco(fx - 2.4, fy + 3.4, fz + 2.4, fx + 2.4, fy + 4, fz + 5.4, M.white);
        kit.tree(fx + 9, fz - 6, 0.7, rnd, true, fy + 1.5); kit.tree(fx - 9, fz + 5, 0.6, rnd, false, fy + 1.5);
    }
    // far islands: green peaks on the horizon (the mountain in nature.glb; cones until it loads)
    const far: { m: THREE.Mesh; x: number; z: number; w: number; h: number; yaw: number; tint: THREE.Color }[] = [];
    for (let i = 0; i < 10; i++) {
        const a = i / 10 * Math.PI * 2 + rnd() * 0.3, r = 520 + rnd() * 120, h = 25 + rnd() * 35, w = 40 + rnd() * 40;
        const col = pick(['#6a9a5b', '#7aa86a', '#5f8f52'], rnd);
        const m = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.ConeGeometry(w, h, 7)), lib.own(new THREE.MeshStandardMaterial({ color: col, roughness: 1, flatShading: true }))));
        const x = ISLAND_BOX.cx + Math.cos(a) * r, z = ISLAND_BOX.cz + Math.sin(a) * r;
        m.position.set(x, SEA_Y + h / 2 - 2, z); m.scale.z = 0.7;
        m.matrixAutoUpdate = false; m.updateMatrix();
        layout.hills.push(m);
        far.push({ m, x, z, w, h, yaw: a + Math.PI / 2 + (i % 3 - 1) * 0.5, tint: new THREE.Color(col).lerp(new THREE.Color('#ffffff'), 0.55) });
    }
    whenTownModels(() => {
        const mt = townPiece('nature', 'mountain');
        if (!mt) return;
        const mm = lib.own(new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 1, flatShading: true }));
        for (const f of far) {
            const sx = f.w / 40, sy = f.h / 38;
            f.m.geometry = mt.geo;
            f.m.material = mm.clone(); (f.m.material as THREE.MeshStandardMaterial).color.copy(f.tint); lib.own(f.m.material as THREE.Material);
            f.m.position.set(f.x, SEA_Y - 0.5, f.z); f.m.rotation.set(0, f.yaw, 0); f.m.scale.set(sx, sy, sx * 0.85);
            f.m.updateMatrix();
        }
    });
    kit.flush();
    fest.flush();
    void root;
    return layout;
}

export { makeTownTextures };
