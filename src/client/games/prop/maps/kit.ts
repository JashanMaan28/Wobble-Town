// What every Prop Hunt map is built with: walls with doorways, floors, stairs, shelves, signs, the seekers' shutter,
// trees, and placing the props (seeded, so every screen builds the same map). A map file calls these and hands
// `finish` the rest of what the match needs to know about it (spawns, the seekers' room, where bots look).

import * as THREE from 'three';
import { canvasTex, makeTownTextures, signTex } from '../../../engine/textures';
import { seededRng, type Rng } from '../../../engine/math';
import type { MaterialLib, MatOpts, StdMat } from '../../../engine/materials';
import type { Solid, World } from '../../../engine/world';
import { makeTownMaterials } from '../../../town/build';
import { ext } from '../geom';
import type { MapId } from '../mapinfo';
import { propMaterial, type PropType } from '../props';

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

/** how a map is lit (the depot's light is the default) */
export interface MapLight {
    top: string; bot: string; gnd: string; fog: string; near: number; far: number;
    sun: string; sunInt: number; elev: number; az: number;
    hemiSky: string; hemiGnd: string; hemi: number; env: number; exposure: number; bloom: readonly [number, number];
}

export type P3t = [number, number, number];

/** a built map: everything the match, the bots and the netcode need of it */
export interface PropMap {
    id: MapId;
    group: THREE.Group;
    props: MapProp[];
    inst: (THREE.InstancedMesh | null)[];
    /** where the seeker bots like to look: [x, z, floor height] */
    poi: P3t[];
    /** props on a floor by type: what hider bots copy */
    floorTypes: { t: number; l: number[] }[];
    /** the seekers' shutter (a collision box), its mesh, and its height when shut */
    shutter: Solid;
    shutterMesh: THREE.Mesh;
    shutterSpan: [number, number];
    /** draw the shutter k of the way open (0 shut, 1 open) */
    setShutter(k: number): void;
    /** the map's own boxes (not the invisible walls), for placing things */
    solids: Solid[];
    /** nobody is ever outside these */
    bounds: { x0: number; x1: number; z0: number; z1: number };
    /** the floors people walk on (heights): bots hide on these */
    floors: number[];
    /** the highest floor the bots' grid looks at */
    navTop: number;
    /** the seekers' waiting room (hider bots never hide there) */
    inStart(x: number, z: number): boolean;
    hiderSpawn(k: number): P3t;
    seekerSpawn(k: number): P3t;
    /** which way hiders and seekers face at the start */
    hiderYaw: number;
    seekerYaw: number;
    /** where a watcher's free camera starts */
    view: P3t;
    /** a small prop anyone can turn into when time runs out with nothing near (an index in the map's types) */
    fallback: number;
    light?: Partial<MapLight>;
    dispose(): void;
}

/** what a map file gives `finish` */
export interface MapSpec {
    id: MapId;
    bounds: PropMap['bounds'];
    floors: number[];
    navTop?: number;
    poi: ([number, number] | P3t)[];
    inStart(x: number, z: number): boolean;
    hiderSpawn(k: number): P3t;
    seekerSpawn(k: number): P3t;
    hiderYaw: number;
    seekerYaw: number;
    view: P3t;
    fallback: string;
    light?: Partial<MapLight>;
}

export type Kit = ReturnType<typeof makeKit>;

/** start building a map: `types` are its props (their order is what the netcode sends), `seed` places them */
export function makeKit(world: World, lib: MaterialLib, types: PropType[], seed: number) {
    const group = new THREE.Group();
    const tex = makeTownTextures(seededRng(77));
    for (const t of Object.values(tex)) lib.own(t);
    const M = makeTownMaterials(lib, tex);
    const cmat = (c: string, o?: MatOpts): StdMat => lib.get(c, o);
    const solids: Solid[] = [];
    const S = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: StdMat | null): Solid => { const s = world.solid(x0, y0, z0, x1, y1, z1, m); solids.push(s); return s; };
    const D = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: StdMat) => world.deco(x0, y0, z0, x1, y1, z1, m);
    /** an invisible wall (not one of the map's own boxes) */
    const block = (x0: number, z0: number, x1: number, z1: number, y0 = 0): Solid => { const s = world.solid(x0, y0, z0, x1, 200, z1, null); solids.push(s); return s; };
    const rng: Rng = seededRng(seed), R = (a: number, b: number) => a + rng() * (b - a), RI = (n: number) => (rng() * n) | 0;
    const PK = <T>(a: readonly T[]): T => a[RI(a.length)]!;
    const Q = () => RI(4) * Math.PI / 2, QY = () => (rng() < 0.7 ? Q() : R(0, Math.PI * 2));
    const idx = (id: string): number => { const i = types.findIndex((T) => T.id === id); if (i < 0) throw new Error('prop hunt map: no prop ' + id); return i; };
    const T = (id: string): PropType => types[idx(id)]!;

    // ---------- props ----------
    const props: MapProp[] = [];
    /** places no scattered prop may go (doorways, spawns): [x0, z0, x1, z1] */
    const keepOut: [number, number, number, number][] = [];
    const addProp = (id: string, x: number, y: number, z: number, yaw = 0): MapProp => {
        const t = idx(id), Ty = types[t]!, [hx, hz] = ext(Ty, yaw, 1);
        const s = world.solid(x - hx, y, z - hz, x + hx, y + Ty.h, z + hz, null, { cam: false, tag: 'prop' });
        solids.push(s);
        const p: MapProp = { t, x, y, z, yaw, s, k: -1, wob: 0 };
        props.push(p); return p;
    };
    /** is there room for prop id here (pad = space to keep round it)? */
    const free = (id: string, x: number, y: number, z: number, yaw: number, pad = 0.4) => {
        const Ty = T(id), [hx, hz] = ext(Ty, yaw, 1);
        for (const s of solids) if (x + hx + pad > s.x0 && x - hx - pad < s.x1 && z + hz + pad > s.z0 && z - hz - pad < s.z1 && s.y0 < y + Ty.h && s.y1 > y + 0.05) return false;
        return true;
    };
    const kept = (x: number, z: number) => keepOut.some(([a, b, c, d]) => x > a && x < c && z > b && z < d);
    /** n props picked from ids, dropped where there's room in the rectangle */
    const scatter = (ids: readonly string[], n: number, x0: number, z0: number, x1: number, z1: number, y = 0, pad = 0.4) => {
        for (let k = 0; k < n; k++) for (let tr = 0; tr < 30; tr++) {
            const id = PK(ids), x = R(x0, x1), z = R(z0, z1), yaw = QY();
            if (kept(x, z)) continue;
            if (free(id, x, y, z, yaw, pad)) { addProp(id, x, y, z, yaw); break; }
        }
    };
    /** add a prop only if there's room (for hand-placed things next to walls and each other) */
    const tryProp = (id: string, x: number, y: number, z: number, yaw = 0): MapProp | null => free(id, x, y, z, yaw, 0.05) ? addProp(id, x, y, z, yaw) : null;
    const stack = (id: string, x: number, z: number, n: number, yaw = 0, y0 = 0) => { let y = y0; const Ty = T(id); for (let i = 0; i < n; i++) { addProp(id, x, y, z, yaw + (i % 2 ? R(-0.12, 0.12) : 0)); y += Ty.h; } };
    /** a few small things on top of a table or counter prop */
    const onTop = (base: MapProp, ids: readonly string[], n: number) => {
        const Ty = types[base.t]!, top = base.y + Ty.h, c = Math.cos(base.yaw), s = Math.sin(base.yaw);
        for (let k = 0; k < n; k++) for (let tr = 0; tr < 12; tr++) {
            const id = PK(ids), lx = R(-Ty.w / 2 + 0.6, Ty.w / 2 - 0.6), lz = R(-Ty.d / 2 + 0.5, Ty.d / 2 - 0.5);
            const x = base.x + lx * c + lz * s, z = base.z - lx * s + lz * c, yaw = R(0, Math.PI * 2);
            if (free(id, x, top, z, yaw, 0.15)) { addProp(id, x, top, z, yaw); break; }
        }
    };
    /** a few small things on a box that isn't a prop (a counter, a desk), top at y */
    const onBox = (x0: number, z0: number, x1: number, z1: number, y: number, ids: readonly string[], n: number) => {
        for (let k = 0; k < n; k++) for (let tr = 0; tr < 14; tr++) {
            const id = PK(ids), Ty = T(id), x = R(x0 + Ty.w / 2 + 0.2, x1 - Ty.w / 2 - 0.2), z = R(z0 + Ty.d / 2 + 0.2, z1 - Ty.d / 2 - 0.2), yaw = rng() < 0.6 ? Q() : R(0, 6.28);
            const [hx, hz] = ext(Ty, yaw, 1);
            if (x - hx < x0 || x + hx > x1 || z - hz < z0 || z + hz > z1) continue;
            if (free(id, x, y, z, yaw, 0.15)) { addProp(id, x, y, z, yaw); break; }
        }
    };

    // ---------- building ----------
    /** a wall along x at z (thickness t) from x0 to x1, y0 up h, with doorways [a, b] (dh high) */
    const wallX = (z: number, x0: number, x1: number, m: StdMat, h: number, doors: readonly (readonly [number, number])[] = [], dh = 11, y0 = 0, t = 1) => {
        let a = x0;
        for (const [d0, d1] of [...doors].sort((p, q) => p[0] - q[0])) {
            if (d0 > a) S(a, y0, z - t / 2, d0, y0 + h, z + t / 2, m);
            if (dh < h) S(d0, y0 + dh, z - t / 2, d1, y0 + h, z + t / 2, m);
            a = d1;
        }
        if (x1 > a) S(a, y0, z - t / 2, x1, y0 + h, z + t / 2, m);
    };
    /** a wall along z at x */
    const wallZ = (x: number, z0: number, z1: number, m: StdMat, h: number, doors: readonly (readonly [number, number])[] = [], dh = 11, y0 = 0, t = 1) => {
        let a = z0;
        for (const [d0, d1] of [...doors].sort((p, q) => p[0] - q[0])) {
            if (d0 > a) S(x - t / 2, y0, a, x + t / 2, y0 + h, d0, m);
            if (dh < h) S(x - t / 2, y0 + dh, d0, x + t / 2, y0 + h, d1, m);
            a = d1;
        }
        if (z1 > a) S(x - t / 2, y0, a, x + t / 2, y0 + h, z1, m);
    };
    /** a floor (a thin box just under y) */
    const floor = (x0: number, z0: number, x1: number, z1: number, m: StdMat, y = 0) => D(x0, y - 0.2, z0, x1, y, z1, m);
    /** a walkable slab (an upper floor, a deck): top at y */
    const slab = (x0: number, z0: number, x1: number, z1: number, y: number, m: StdMat, t = 0.6) => S(x0, y - t, z0, x1, y, z1, m);
    /**
     * stairs of n steps, each `rise` up and `run` deep, from (x0..x1 across) starting at `at` going `dir`
     * along `axis` ('z' or 'x'), from floor y0; returns where the top step ends
     */
    const stairs = (axis: 'x' | 'z', a0: number, a1: number, at: number, dir: 1 | -1, n: number, rise: number, run: number, m: StdMat, y0 = 0): number => {
        for (let i = 0; i < n; i++) {
            const p0 = at + dir * i * run, p1 = at + dir * (i + 1) * run, top = y0 + (i + 1) * rise;
            if (axis === 'z') S(a0, y0, Math.min(p0, p1), a1, top, Math.max(p0, p1), m); else S(Math.min(p0, p1), y0, a0, Math.max(p0, p1), top, a1, m);
        }
        return at + dir * n * run;
    };
    /** ceiling lights every `step` over a rectangle */
    const lamps = (x0: number, z0: number, x1: number, z1: number, y: number, step = 20, m: StdMat = cmat('#fffbea', { emissive: '#fff1c4', ei: 1.1, noShadow: true })) => {
        for (let x = x0 + step / 2; x < x1; x += step) for (let z = z0 + step / 2; z < z1; z += step) D(x - 2.5, y - 0.5, z - 0.7, x + 2.5, y, z + 0.7, m);
    };
    const signGeo = new Map<string, THREE.PlaneGeometry>();
    /** a sign facing +z, turned by r */
    const sign = (x: number, y: number, z: number, w: number, h: number, t: string, s: string, bg: string, r: number) => {
        const k = w + 'x' + h; let g = signGeo.get(k); if (!g) { g = lib.own(new THREE.PlaneGeometry(w, h)); signGeo.set(k, g); }
        const tx = lib.own(signTex(t, s, bg));
        const m = new THREE.Mesh(g, lib.own(new THREE.MeshStandardMaterial({ map: tx, roughness: 0.6, emissive: '#ffffff', emissiveMap: tx, emissiveIntensity: 0.15 })));
        m.position.set(x, y, z); m.rotation.y = r; m.matrixAutoUpdate = false; m.updateMatrix(); group.add(m);
    };
    /** a shelf unit along z (cx across, z0..z1) standing on y0, with small props on its levels; levels = shelf heights above y0 */
    const shelfZ = (cx: number, z0: number, z1: number, depth: number, theme: readonly string[], fills: readonly number[], mShelf: StdMat, mTrim: StdMat, lv0: readonly number[] = [3.1, 5.9, 8.7], y0 = 0) => {
        const x0 = cx - depth / 2, x1 = cx + depth / 2, levels = lv0.map((y) => y + y0), top = levels[levels.length - 1]! + 0.6;
        S(x0, y0, z0, x1, y0 + 0.6, z1, mShelf);
        for (const y of levels) { S(x0, y, z0, x1, y + 0.3, z1, mShelf); D(x0 - 0.05, y, z0, x1 + 0.05, y + 0.3, z0 + 0.05, mTrim); }
        for (const z of [z0 - 0.4, z1]) S(x0, y0, z, x1, top, z + 0.4, mTrim);
        S(cx - 0.2, y0 + 0.6, (z0 + z1) / 2 - 0.2, cx + 0.2, levels[levels.length - 1]!, (z0 + z1) / 2 + 0.2, mShelf);
        const ys = [y0 + 0.6, ...levels.map((y) => y + 0.3)];
        ys.forEach((y, lv) => {
            const room = lv < levels.length ? levels[lv]! - y - 0.15 : 99;
            let z = z0 + 0.6;
            while (z < z1 - 1) {
                const id = PK(theme), Ty = T(id), yaw = Q() + (rng() < 0.3 ? R(-0.2, 0.2) : 0), [hx, hz] = ext(Ty, yaw, 1);
                if (Ty.h > room || hx > depth / 2 - 0.1) { z += 0.5; continue; }
                const zz = z + hz;
                if (zz + hz > z1 - 0.2) break;
                if (rng() < (fills[lv] ?? 0.4) && Math.abs(zz - (z0 + z1) / 2) > hz + 0.25) addProp(id, cx + R(-(depth / 2 - hx - 0.1), depth / 2 - hx - 0.1), y, zz, yaw);
                z = zz + hz + R(0.4, 2.0);
            }
        });
    };
    /** a shelf unit along x (cz across, x0..x1) standing on y0 */
    const shelfX = (cz: number, x0: number, x1: number, depth: number, theme: readonly string[], fills: readonly number[], mShelf: StdMat, mTrim: StdMat, lv0: readonly number[] = [3.1, 5.9, 8.7], y0 = 0) => {
        const z0 = cz - depth / 2, z1 = cz + depth / 2, levels = lv0.map((y) => y + y0), top = levels[levels.length - 1]! + 0.6;
        S(x0, y0, z0, x1, y0 + 0.6, z1, mShelf);
        for (const y of levels) { S(x0, y, z0, x1, y + 0.3, z1, mShelf); D(x0, y, z1 - 0.05, x1, y + 0.3, z1 + 0.05, mTrim); }
        for (const x of [x0 - 0.4, x1]) S(x, y0, z0, x + 0.4, top, z1, mTrim);
        S((x0 + x1) / 2 - 0.2, y0 + 0.6, cz - 0.2, (x0 + x1) / 2 + 0.2, levels[levels.length - 1]!, cz + 0.2, mShelf);
        const ys = [y0 + 0.6, ...levels.map((y) => y + 0.3)];
        ys.forEach((y, lv) => {
            const room = lv < levels.length ? levels[lv]! - y - 0.15 : 99;
            let x = x0 + 0.6;
            while (x < x1 - 1) {
                const id = PK(theme), Ty = T(id), yaw = Q() + (rng() < 0.3 ? R(-0.2, 0.2) : 0), [hx, hz] = ext(Ty, yaw, 1);
                if (Ty.h > room || hz > depth / 2 - 0.1) { x += 0.5; continue; }
                const xx = x + hx;
                if (xx + hx > x1 - 0.2) break;
                if (rng() < (fills[lv] ?? 0.4) && Math.abs(xx - (x0 + x1) / 2) > hx + 0.25) addProp(id, xx, y, cz + R(-(depth / 2 - hz - 0.1), depth / 2 - hz - 0.1), yaw);
                x = xx + hx + R(0.4, 2.0);
            }
        });
    };
    /**
     * the seekers' shutter: a door-sized box (invisible solid, drawn as a striped metal shutter) that rolls up when the
     * hunt starts
     */
    const shutterAt = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, colors: readonly [string, string] = ['#b8c0c8', '#9aa3ad']) => {
        const s = S(x0, y0, z0, x1, y1, z1, null);
        const shTex = lib.own(canvasTex(64, 256, (g, w) => { for (let i = 0; i < 32; i++) { g.fillStyle = colors[i % 2]!; g.fillRect(0, i * 8, w, 8); } }));
        const h = y1 - y0;
        const mesh = new THREE.Mesh(lib.own(new THREE.BoxGeometry(Math.max(0.5, x1 - x0), h, Math.max(0.5, z1 - z0))), lib.own(new THREE.MeshStandardMaterial({ map: shTex, roughness: 0.5, metalness: 0.4 })));
        mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); mesh.castShadow = true; group.add(mesh);
        // rolled up into the top of the doorway
        const set = (k: number) => { const sc = 1 - 0.9 * Math.min(1, Math.max(0, k)); mesh.scale.y = sc; mesh.position.y = y1 - h * sc / 2; };
        return { s, mesh, set };
    };
    /** trees: a trunk (solid) and two leafy blobs each; spots are [x, z, size] */
    const trees = (spots: readonly (readonly [number, number, number])[], leaf = '#3f9b3a', hue = 0.29) => {
        if (!spots.length) return;
        const leaves = new THREE.InstancedMesh(lib.own(new THREE.IcosahedronGeometry(1, 1)), cmat(leaf, { rough: 0.9 }), spots.length * 2);
        const trunk = cmat('#7a5232', { rough: 0.9 }), rnd = seededRng(seed ^ 0x51ed);
        const d = new THREE.Object3D(), col = new THREE.Color();
        spots.forEach(([x, z, s], i) => {
            S(x - 0.7 * s, 0, z - 0.7 * s, x + 0.7 * s, 9 * s, z + 0.7 * s, trunk);
            d.position.set(x, 10 * s, z); d.scale.set(5 * s, 4.4 * s, 5 * s); d.rotation.set(0, rnd() * 3, 0); d.updateMatrix(); leaves.setMatrixAt(i * 2, d.matrix);
            d.position.set(x + 0.8 * s, 13 * s, z - 0.5 * s); d.scale.set(3.6 * s, 3.4 * s, 3.6 * s); d.updateMatrix(); leaves.setMatrixAt(i * 2 + 1, d.matrix);
            col.setHSL(hue + rnd() * 0.05, 0.5, 0.36 + rnd() * 0.08); leaves.setColorAt(i * 2, col); col.offsetHSL(0, 0, 0.05); leaves.setColorAt(i * 2 + 1, col);
        });
        leaves.castShadow = true; leaves.receiveShadow = true; leaves.computeBoundingSphere();
        group.add(leaves);
    };
    /** pine trees: a trunk (solid) and three stacked cones each */
    const pines = (spots: readonly (readonly [number, number, number])[]) => {
        if (!spots.length) return;
        const cone = lib.own(new THREE.ConeGeometry(1, 1, 7));
        const crowns = new THREE.InstancedMesh(cone, cmat('#ffffff', { rough: 0.9 }), spots.length * 3);
        const trunk = cmat('#6b4426', { rough: 0.9 }), rnd = seededRng(seed ^ 0x9e37);
        const d = new THREE.Object3D(), col = new THREE.Color();
        spots.forEach(([x, z, s], i) => {
            S(x - 0.6 * s, 0, z - 0.6 * s, x + 0.6 * s, 6 * s, z + 0.6 * s, trunk);
            for (let k = 0; k < 3; k++) {
                d.position.set(x, (6.5 + k * 3.6) * s, z); d.scale.set((5.2 - k * 1.4) * s, 5.6 * s, (5.2 - k * 1.4) * s); d.rotation.set(0, rnd() * 3, 0); d.updateMatrix();
                crowns.setMatrixAt(i * 3 + k, d.matrix);
                col.setHSL(0.36 + rnd() * 0.04, 0.45, 0.26 + k * 0.04 + rnd() * 0.05); crowns.setColorAt(i * 3 + k, col);
            }
        });
        crowns.castShadow = true; crowns.receiveShadow = true; crowns.computeBoundingSphere();
        group.add(crowns);
    };
    /** a mesh owned by the map */
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, shadow = true): THREE.Mesh => {
        const o = new THREE.Mesh(lib.own(g), m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = shadow; o.receiveShadow = true;
        o.matrixAutoUpdate = false; o.updateMatrix(); group.add(o); return o;
    };

    /** finish: one instanced mesh per prop type, the boxes into meshes, and the map as the match sees it */
    const finish = (spec: MapSpec, door: { s: Solid; mesh: THREE.Mesh; set(k: number): void }): PropMap => {
        const inst = types.map((Ty, t) => {
            const list = props.filter((p) => p.t === t); if (!list.length) return null;
            const im = new THREE.InstancedMesh(Ty.g, propMaterial(), list.length); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
            list.forEach((p, k) => { p.k = k; setPropMatrix(p, im, 0); });
            im.instanceMatrix.needsUpdate = true; group.add(im); return im;
        });
        const by: Record<number, number[]> = {};
        props.forEach((p, i) => { if (spec.floors.some((f) => Math.abs(p.y - f) < 0.3) && !spec.inStart(p.x, p.z)) (by[p.t] ??= []).push(i); });
        const floorTypes = Object.entries(by).map(([t, l]) => ({ t: +t, l })).filter((o) => types[o.t]!.h < 6.6);
        world.flush(group);
        return {
            id: spec.id, group, props, inst, floorTypes, solids,
            poi: spec.poi.map(([x, z, y]) => [x, z, y ?? spec.floors[0] ?? 0]),
            shutter: door.s, shutterMesh: door.mesh, shutterSpan: [door.s.y0, door.s.y1], setShutter: door.set,
            bounds: spec.bounds, floors: spec.floors, navTop: spec.navTop ?? Math.max(13, ...spec.floors) + 1,
            inStart: spec.inStart, hiderSpawn: spec.hiderSpawn, seekerSpawn: spec.seekerSpawn, hiderYaw: spec.hiderYaw, seekerYaw: spec.seekerYaw,
            view: spec.view, fallback: idx(spec.fallback), light: spec.light,
            dispose() { for (const im of inst) im?.dispose(); group.removeFromParent(); },
        };
    };

    return {
        group, tex, M, cmat, solids, S, D, block, rng, R, RI, PK, Q, QY, idx, T, props, keepOut, addProp, free, scatter, tryProp, stack, onTop, onBox,
        wallX, wallZ, floor, slab, stairs, lamps, sign, shelfZ, shelfX, shutterAt, trees, pines, mesh, finish,
    };
}

const _o = new THREE.Object3D();
/** place a map prop's instance (wobbling a little after a hit) */
export function setPropMatrix(p: MapProp, im: THREE.InstancedMesh, t: number): void {
    _o.position.set(p.x, p.y, p.z); _o.rotation.set(Math.cos(t * 31) * 0.05 * p.wob, p.yaw, Math.sin(t * 38) * 0.09 * p.wob); _o.updateMatrix();
    im.setMatrixAt(p.k, _o.matrix); im.instanceMatrix.needsUpdate = true;
}

/** a ring of spawn spots: k-th of a grid of `cols` columns, `gap` apart, from (x, z), going +x then +z */
export const grid = (x: number, y: number, z: number, cols: number, gap: number, dz = gap) => (k: number): P3t => [x + (k % cols) * gap, y, z + Math.floor(k / cols) * dz];
