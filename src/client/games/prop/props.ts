// The props: every kind of thing a hider can turn into. Each one is a single merged mesh with vertex colours,
// standing on the floor and centred. The first ones (PROP_DEFS, the Knick-Knack Depot's) are built from boxes,
// cylinders and spheres exactly as in the old game; the rest are modelled in Sculta (catalog.ts), drawn as a
// stand-in until their model arrives (models.ts swaps it in). Its size gives its health (bigger props take more
// hits). Built once and shared by the maps, the hiders and the stall in town.
//
// A match only uses its map's props: their order in the map's list is the number the netcode sends.

import * as THREE from 'three';
import { clamp } from '../../engine/math';
import { modelProp, type ModelProp } from './catalog';
// each prop's icon: raw SVG text for the HUD (drawn with the kit's .wk-ico), never emoji
import p_crate from '@phosphor-icons/core/fill/package-fill.svg?raw';
import p_box from '@phosphor-icons/core/fill/archive-fill.svg?raw';
import p_barrel from '@phosphor-icons/core/fill/cylinder-fill.svg?raw';
import p_chair from '@phosphor-icons/core/fill/chair-fill.svg?raw';
import p_table from '@phosphor-icons/core/fill/desk-fill.svg?raw';
import p_lamp from '@phosphor-icons/core/fill/lamp-fill.svg?raw';
import p_plant from '@phosphor-icons/core/fill/potted-plant-fill.svg?raw';
import p_cone from '@phosphor-icons/core/fill/traffic-cone-fill.svg?raw';
import p_tyre from '@phosphor-icons/core/fill/tire-fill.svg?raw';
import p_bin from '@phosphor-icons/core/fill/trash-simple-fill.svg?raw';
import p_mug from '@phosphor-icons/core/fill/coffee-fill.svg?raw';
import p_books from '@phosphor-icons/core/fill/books-fill.svg?raw';
import p_teddy from '@phosphor-icons/core/fill/paw-print-fill.svg?raw';
import p_ball from '@phosphor-icons/core/fill/beach-ball-fill.svg?raw';
import p_tv from '@phosphor-icons/core/fill/television-fill.svg?raw';
import p_sofa from '@phosphor-icons/core/fill/couch-fill.svg?raw';
import p_duck from '@phosphor-icons/core/fill/bird-fill.svg?raw';
import p_drum from '@phosphor-icons/core/fill/music-notes-fill.svg?raw';
import p_cactus from '@phosphor-icons/core/fill/cactus-fill.svg?raw';

export interface PropType {
    id: string;
    name: string;
    /** raw SVG text of its icon */
    icon: string;
    g: THREE.BufferGeometry;
    /** size of the box around it */
    w: number; h: number; d: number;
    /** a hider's health as this prop */
    hp: number;
    /** modelled in Sculta (null for the old game's props, built here) */
    model: ModelProp | null;
}

type Parts = {
    L: [THREE.BufferGeometry, string, THREE.Matrix4][];
    box(w: number, h: number, d: number, c: string, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number): void;
    cyl(rt: number, rb: number, h: number, c: string, x: number, y: number, z: number, seg?: number, rx?: number, ry?: number, rz?: number): void;
    sph(r: number, c: string, x: number, y: number, z: number, sx?: number, sy?: number, sz?: number): void;
    tor(R: number, r: number, c: string, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number): void;
    cone(r: number, h: number, c: string, x: number, y: number, z: number, seg?: number): void;
    raw(g: THREE.BufferGeometry, c: string, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number): void;
};

function parts(): Parts {
    const L: Parts['L'] = [];
    const E = (rx = 0, ry = 0, rz = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
    const mk = (g: THREE.BufferGeometry, c: string, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number, sx = 1, sy = 1, sz = 1) =>
        L.push([g, c, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), E(rx, ry, rz), new THREE.Vector3(sx, sy, sz))]);
    return {
        L,
        box: (w, h, d, c, x, y, z, rx, ry, rz) => mk(new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz),
        cyl: (rt, rb, h, c, x, y, z, seg = 16, rx, ry, rz) => mk(new THREE.CylinderGeometry(rt, rb, h, seg), c, x, y, z, rx, ry, rz),
        sph: (r, c, x, y, z, sx = 1, sy = 1, sz = 1) => mk(new THREE.SphereGeometry(r, 16, 12), c, x, y, z, 0, 0, 0, sx, sy, sz),
        tor: (R, r, c, x, y, z, rx, ry, rz) => mk(new THREE.TorusGeometry(R, r, 10, 22), c, x, y, z, rx, ry, rz),
        cone: (r, h, c, x, y, z, seg = 16) => mk(new THREE.ConeGeometry(r, h, seg), c, x, y, z),
        raw: (g, c, x, y, z, rx, ry, rz) => mk(g, c, x, y, z, rx, ry, rz),
    };
}

function merge(L: Parts['L']): THREE.BufferGeometry {
    const pos: number[] = [], nor: number[] = [], col: number[] = [];
    for (const [g0, c, m] of L) {
        const g = g0.index ? g0.toNonIndexed() : g0.clone(); g.applyMatrix4(m);
        const P = g.attributes.position!.array, N = g.attributes.normal!.array, cc = new THREE.Color(c);
        for (let i = 0; i < P.length; i++) { pos.push(P[i]!); nor.push(N[i]!); }
        for (let i = 0; i < P.length / 3; i++) col.push(cc.r, cc.g, cc.b);
        g.dispose(); g0.dispose();
    }
    const G = new THREE.BufferGeometry();
    G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    G.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    G.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return G;
}

/** id, name, icon, how to build it (numbers from the old game) */
export const PROP_DEFS: readonly [string, string, string, (P: Parts) => void][] = [
    ['crate', 'Crate', p_crate, (P) => {
        const dk = '#8b5a2b';
        P.box(3.7, 3.7, 3.7, '#c58c52', 0, 2, 0);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.box(0.45, 4, 0.45, dk, sx * 1.8, 2, sz * 1.8);
        for (const sy of [0.22, 3.78]) { for (const s of [-1, 1]) { P.box(4, 0.45, 0.45, dk, 0, sy, s * 1.8); P.box(0.45, 0.45, 4, dk, s * 1.8, sy, 0); } }
        for (const s of [-1, 1]) { P.box(0.42, 4.9, 0.2, '#9c6a3a', 0, 2, s * 1.86, 0, 0, Math.PI / 4); P.box(0.2, 4.9, 0.42, '#9c6a3a', s * 1.86, 2, 0, Math.PI / 4, 0, 0); }
    }],
    ['box', 'Cardboard Box', p_box, (P) => {
        P.box(3.2, 2.2, 2.6, '#c99a5e', 0, 1.1, 0);
        P.box(0.7, 0.05, 2.64, '#eadcae', 0, 2.21, 0); for (const s of [-1, 1]) P.box(0.7, 0.7, 0.05, '#eadcae', 0, 1.85, s * 1.31);
        P.box(0.95, 0.6, 0.05, '#ffffff', 0.95, 1.05, 1.31); P.box(0.5, 0.08, 0.06, '#d64545', 0.95, 1.12, 1.33);
    }],
    ['barrel', 'Barrel', p_barrel, (P) => {
        P.cyl(1.22, 1.22, 3.6, '#2f7fd8', 0, 1.8, 0, 18);
        for (const y of [0.45, 1.8, 3.15]) P.cyl(1.3, 1.3, 0.2, '#1f5aa0', 0, y, 0, 18);
        P.cyl(1.1, 1.1, 0.06, '#3d8fe8', 0, 3.62, 0, 18); P.cyl(0.18, 0.18, 0.14, '#dddddd', 0.55, 3.68, 0.25, 8);
    }],
    ['chair', 'Chair', p_chair, (P) => {
        P.box(2.2, 0.3, 2.2, '#d8504a', 0, 1.85, 0);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.box(0.24, 1.7, 0.24, '#7a4b2a', sx * 0.9, 0.85, sz * 0.9);
        P.box(2.2, 1.8, 0.26, '#d8504a', 0, 3.05, -0.97); for (const sx of [-1, 1]) P.box(0.26, 2.0, 0.28, '#7a4b2a', sx * 0.97, 2.95, -0.97);
    }],
    ['table', 'Table', p_table, (P) => {
        P.box(5, 0.32, 3.4, '#c98d4e', 0, 2.74, 0); P.box(4.6, 0.4, 3.0, '#a8703a', 0, 2.4, 0);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.box(0.36, 2.4, 0.36, '#7a4b2a', sx * 2.15, 1.2, sz * 1.38);
    }],
    ['lamp', 'Floor Lamp', p_lamp, (P) => {
        P.cyl(0.8, 0.9, 0.22, '#3a3d44', 0, 0.11, 0); P.cyl(0.1, 0.1, 4.9, '#c8ccd2', 0, 2.6, 0, 8);
        P.cyl(0.65, 1.15, 1.4, '#fff1b8', 0, 5.6, 0, 18); P.sph(0.14, '#c8ccd2', 0, 6.38, 0);
    }],
    ['plant', 'Potted Plant', p_plant, (P) => {
        P.cyl(1.0, 0.75, 1.5, '#c8643c', 0, 0.75, 0); P.cyl(1.08, 1.08, 0.22, '#b0532f', 0, 1.45, 0); P.cyl(0.92, 0.92, 0.06, '#5a3a22', 0, 1.5, 0);
        P.cyl(0.12, 0.12, 1.2, '#4c7a2e', 0, 2.0, 0, 6);
        P.sph(0.95, '#3e9b4f', 0, 2.6, 0); P.sph(0.75, '#4fb560', 0.55, 3.15, 0.25); P.sph(0.7, '#3a8c48', -0.5, 3.3, -0.2); P.sph(0.55, '#56c068', 0.05, 3.9, 0.1);
    }],
    ['cone', 'Traffic Cone', p_cone, (P) => {
        P.box(1.7, 0.18, 1.7, '#e8641a', 0, 0.09, 0); P.cone(0.72, 2.3, '#ff7a1a', 0, 1.33, 0); P.cyl(0.37, 0.47, 0.32, '#f4f4f4', 0, 1.2, 0);
    }],
    ['tyre', 'Tyre', p_tyre, (P) => { P.tor(1.0, 0.48, '#26272b', 0, 0.48, 0, Math.PI / 2); P.cyl(0.6, 0.6, 0.46, '#a7adb4', 0, 0.48, 0, 14); }],
    ['bin', 'Trash Bin', p_bin, (P) => {
        P.cyl(1.0, 0.85, 2.7, '#3f9b5a', 0, 1.35, 0); P.cyl(1.1, 1.1, 0.25, '#2f7a45', 0, 2.82, 0); P.box(0.6, 0.2, 0.25, '#2f7a45', 0, 3.02, 0);
        for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; P.box(0.1, 2.2, 0.1, '#348a4e', Math.cos(a) * 0.95, 1.35, Math.sin(a) * 0.95); }
    }],
    ['mug', 'Mug', p_mug, (P) => { P.cyl(0.42, 0.38, 0.9, '#e85d75', 0, 0.45, 0, 14); P.cyl(0.36, 0.36, 0.04, '#4a2e1a', 0, 0.88, 0, 14); P.tor(0.24, 0.07, '#e85d75', 0.44, 0.48, 0); }],
    ['books', 'Books', p_books, (P) => {
        P.box(1.7, 0.34, 1.2, '#c0392b', 0, 0.17, 0); P.box(1.55, 0.32, 1.1, '#2e86de', 0.05, 0.5, 0.02, 0, 0.12, 0); P.box(1.6, 0.3, 1.15, '#27ae60', -0.04, 0.81, 0, 0, -0.08, 0);
        P.box(1.5, 0.26, 0.04, '#f5f0e1', 0, 0.17, 0.6); P.box(1.4, 0.24, 0.04, '#f5f0e1', 0.1, 0.5, 0.58);
    }],
    ['teddy', 'Teddy Bear', p_teddy, (P) => {
        const b = '#b9804f', l = '#ead2b0';
        P.sph(0.72, b, 0, 0.85, 0, 1, 1.1, 0.9); P.sph(0.45, l, 0, 0.85, 0.32, 1, 1.1, 0.5); P.sph(0.55, b, 0, 1.8, 0.05);
        for (const s of [-1, 1]) { P.sph(0.2, '#a06c40', s * 0.42, 2.22, 0); P.sph(0.07, '#111111', s * 0.2, 1.92, 0.5); P.sph(0.28, b, s * 0.72, 1.0, 0.15, 1, 1.4, 1); P.sph(0.3, b, s * 0.38, 0.28, 0.38, 1, 1, 1.4); }
        P.sph(0.22, l, 0, 1.72, 0.5); P.sph(0.08, '#222222', 0, 1.78, 0.7);
    }],
    ['ball', 'Beach Ball', p_ball, (P) => {
        const cs = ['#e74c3c', '#ffffff', '#3498db', '#f1c40f'];
        for (let k = 0; k < 4; k++) P.raw(new THREE.SphereGeometry(1, 16, 12, k * Math.PI / 2, Math.PI / 2), cs[k]!, 0, 1, 0);
    }],
    ['tv', 'TV', p_tv, (P) => {
        P.box(3.2, 2.3, 2.0, '#3b3f47', 0, 1.45, 0); P.box(2.6, 1.7, 0.06, '#7fdcff', 0, 1.5, 1.0); P.box(0.3, 0.3, 0.06, '#ff6b6b', 1.35, 0.55, 1.0);
        for (const s of [-1, 1]) { P.box(0.4, 0.3, 1.2, '#2a2d33', s * 1.2, 0.15, 0); P.box(0.08, 1.4, 0.08, '#9aa1a9', s * 0.4, 3.1, 0, 0, 0, -s * 0.45); }
    }],
    ['sofa', 'Sofa', p_sofa, (P) => {
        P.box(6.4, 1.0, 3.0, '#5b6fd6', 0, 0.8, 0);
        for (const s of [-1, 1]) { P.box(2.5, 0.5, 2.2, '#7184ea', s * 1.32, 1.55, 0.3); P.box(0.7, 1.6, 3.0, '#5068c8', s * 2.85, 1.6, 0); P.box(0.3, 0.3, 0.3, '#3a2a1a', s * 2.9, 0.15, 1.25); P.box(0.3, 0.3, 0.3, '#3a2a1a', s * 2.9, 0.15, -1.25); }
        P.box(6.4, 1.9, 0.7, '#5b6fd6', 0, 2.15, -1.15);
    }],
    ['duck', 'Rubber Duck', p_duck, (P) => {
        P.sph(0.8, '#ffd23f', 0, 0.7, -0.1, 1, 0.78, 1.25); P.sph(0.3, '#ffd23f', 0, 1.0, -1.05, 1, 1.2, 0.8); P.sph(0.5, '#ffd23f', 0, 1.45, 0.55);
        P.box(0.42, 0.16, 0.42, '#ff8a1a', 0, 1.38, 1.0);
        for (const s of [-1, 1]) { P.sph(0.08, '#111111', s * 0.22, 1.58, 0.95); P.sph(0.32, '#f2c22e', s * 0.72, 0.8, -0.15, 0.5, 0.8, 1.2); }
    }],
    ['drum', 'Toy Drum', p_drum, (P) => {
        P.cyl(1.2, 1.2, 1.3, '#e23b3b', 0, 0.75, 0, 20); P.cyl(1.26, 1.26, 0.14, '#ffd23f', 0, 0.12, 0, 20); P.cyl(1.26, 1.26, 0.14, '#ffd23f', 0, 1.38, 0, 20);
        P.cyl(1.15, 1.15, 0.04, '#f3efe6', 0, 1.47, 0, 20);
        for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; P.box(0.1, 1.1, 0.1, '#ffffff', Math.cos(a) * 1.2, 0.75, Math.sin(a) * 1.2); }
    }],
    ['cactus', 'Cactus', p_cactus, (P) => {
        P.cyl(0.62, 0.46, 0.8, '#d4733d', 0, 0.4, 0); P.cyl(0.32, 0.36, 1.6, '#4caf50', 0, 1.5, 0, 12); P.sph(0.32, '#4caf50', 0, 2.3, 0);
        P.cyl(0.16, 0.16, 0.5, '#4caf50', 0.42, 1.45, 0, 10, 0, 0, Math.PI / 2); P.cyl(0.16, 0.16, 0.6, '#4caf50', 0.62, 1.72, 0, 10); P.sph(0.16, '#4caf50', 0.62, 2.02, 0);
        P.sph(0.13, '#ff6fae', 0, 2.62, 0);
    }],
];

/** a prop's health from its size (the old game's formula) */
export const hpFor = (w: number, h: number, d: number): number => Math.round(clamp(16 + Math.cbrt(w * h * d) * 21, 25, 140));

const BUILT = new Map<string, PropType>();
let TYPES: PropType[] | null = null;
let MAT: THREE.MeshStandardMaterial | null = null;

/** one of the old game's props, built from its parts */
function buildDef(i: number): PropType {
    const [id, name, icon, fn] = PROP_DEFS[i]!;
    const P = parts(); fn(P);
    const g = merge(P.L); g.computeBoundingBox();
    const b = g.boundingBox!; g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
    g.computeBoundingBox(); g.computeBoundingSphere();
    const s = new THREE.Vector3(); g.boundingBox!.getSize(s);
    return { id, name, icon, g, w: s.x, h: s.y, d: s.z, hp: hpFor(s.x, s.y, s.z), model: null };
}

/** a modelled prop's stand-in: its shape at its size, with a band of the second colour on top */
export function standIn(m: ModelProp): THREE.BufferGeometry {
    const P = parts(), [w, h, d] = m.size, [shape, a, b] = m.look, band = Math.min(0.3, h * 0.12);
    if (shape === 'box') { P.box(w, h - band, d, a, 0, (h - band) / 2, 0); P.box(w * 0.94, band, d * 0.94, b, 0, h - band / 2, 0); }
    // the rest are made about one stud big, then stretched to the prop's size
    else if (shape === 'cyl') { P.cyl(0.5, 0.5, 0.88, a, 0, 0.44, 0, 12); P.cyl(0.47, 0.47, 0.12, b, 0, 0.94, 0, 12); }
    else if (shape === 'ball') { P.sph(0.5, a, 0, 0.5, 0); P.cyl(0.12, 0.12, 0.14, b, 0, 1.0, 0, 8); }
    else { P.cone(0.5, 1, a, 0, 0.5, 0, 4); P.cyl(0.5, 0.5, 0.06, b, 0, 0.03, 0, 4); }
    const g = merge(P.L);
    return fitTo(g, w, h, d);
}

/** move and stretch g so it stands on y = 0, centred, exactly w by h by d */
export function fitTo(g: THREE.BufferGeometry, w: number, h: number, d: number): THREE.BufferGeometry {
    g.computeBoundingBox();
    const b = g.boundingBox!, s = new THREE.Vector3(); b.getSize(s);
    g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
    g.scale(w / Math.max(1e-4, s.x), h / Math.max(1e-4, s.y), d / Math.max(1e-4, s.z));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
}

/** a prop type by id (built the first time it's asked for, then kept); throws for an unknown id */
export function propType(id: string): PropType {
    let T = BUILT.get(id);
    if (T) return T;
    const i = PROP_DEFS.findIndex((d) => d[0] === id);
    if (i >= 0) T = buildDef(i);
    else {
        const m = modelProp(id);
        if (!m) throw new Error('prop hunt: no prop ' + id);
        const [w, h, d] = m.size;
        T = { id, name: m.name, icon: m.icon, g: standIn(m), w, h, d, hp: hpFor(w, h, d), model: m };
    }
    BUILT.set(id, T);
    return T;
}

/** the types for a list of ids, in that order (a map's props) */
export const typesFor = (ids: readonly string[]): PropType[] => ids.map(propType);

/** is this a prop id (the old game's or a modelled one)? */
export const isPropId = (id: string): boolean => PROP_DEFS.some((d) => d[0] === id) || !!modelProp(id);

/** every one of the old game's prop types, in PROP_DEFS order (the depot's list, and the stall's) */
export function propTypes(): PropType[] {
    return TYPES ??= PROP_DEFS.map((d) => propType(d[0]));
}

/** the material every prop shares (vertex colours) */
export function propMaterial(): THREE.MeshStandardMaterial {
    return MAT ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.02 });
}

/** a type's index by id in the old game's list (propTypes()) */
export const typeIndex = (id: string): number => PROP_DEFS.findIndex((d) => d[0] === id);

/** one prop as its own mesh: t is an index into `types` (the old game's list by default) */
export function propMesh(t: number, types: readonly PropType[] = propTypes()): THREE.Mesh {
    const m = new THREE.Mesh(types[t]!.g, propMaterial());
    m.castShadow = true; m.receiveShadow = true;
    return m;
}
