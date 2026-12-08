// What each mechanic (core/mechanics/) looks like: the view half of a mechanic. `build` adds its parts to a new
// unit model (box units get stand-ins, modelled units usually have their own in the file), and `sync` keeps them
// up with the unit every frame. Looping states and their clips are not here: the core mechanic declares them
// (`states`, `clips`) and unitView.ts plays them on any unit. A mechanic without a view needs no entry.
//
// Keep anything a hook makes in `m.mech[key]`.

import * as THREE from 'three';
import type { MaterialLib } from '../../../engine';
import type { UnitDef } from '../core/defs';
import { mechanicKeys } from '../core/units';
import type { Placed } from '../core/state';
import { BALL, BOX_GEO, EYE, part, type UnitModel } from './models';

export interface ViewMechanic {
    key: string;
    /** add its parts to a new model (`m.modelled`: drawn from the unit's file) */
    build?: (lib: MaterialLib, m: UnitModel, def: UnitDef) => void;
    /** every frame; `spec` is the unit's spec for it at its level (undefined before the level that adds it) */
    sync?: (lib: MaterialLib, m: UnitModel, u: Placed, spec: unknown, t: number) => void;
}

// ---------- stash: a tree whose fruit shows how full it is ----------

/** fruit colours for the stash tree */
export const FRUIT_COL: Record<string, string> = {
    Strawberry: '#ff3b4e', Blueberry: '#3b6bff', Tomato: '#ff5a36', Apple: '#e8262e', Coconut: '#8a5a3a',
    Mango: '#ffb02e', 'Dragon Fruit': '#ff4fa3', Cacao: '#6b3a22',
};
const FRUIT_SPOTS: [number, number, number][] = [[-0.9, 3.5, 0.7], [0.8, 3.7, 0.8], [0, 4.6, 0.9], [-1.1, 4.3, -0.6], [1.1, 4.4, -0.5], [0.2, 3.3, -1], [-0.3, 5.2, 0.2], [1.3, 3.2, 0.1], [-1.4, 3.4, 0.2]];
const FRUIT_SPOT = /_fruit(\d+)$/;

interface TreeView {
    /** the box tree's fruit, or, modelled, each `tree…` node's (made the first time it shows) */
    fruits: Map<THREE.Object3D | null, THREE.Mesh[]>;
    fruit: string;
}

/** the box tree: a trunk, a leafy ball and spots for fruit */
function boxTree(lib: MaterialLib, m: UnitModel): THREE.Mesh[] {
    const group = new THREE.Group();
    group.position.set(-2.6, 0, -0.6);
    part(lib, group, '#7a4e2c', 0.8, 2.8, 0.8, 0, 1.4, 0);
    const canopy = new THREE.Mesh(BALL, lib.get('#4caf50'));
    canopy.scale.set(2, 1.7, 2); canopy.position.y = 4; canopy.castShadow = true;
    group.add(canopy);
    m.root.add(group);
    return FRUIT_SPOTS.map(([x, y, z]) => {
        const f = new THREE.Mesh(BALL, lib.get('#ffffff'));
        f.scale.setScalar(0.34); f.position.set(x, y, z); f.visible = false;
        group.add(f);
        return f;
    });
}

/** blocky fruit with a stem on a modelled tree's `_fruit<i>` spots (each spot is scaled to its fruit) */
function fruitOn(lib: MaterialLib, tree: THREE.Object3D): THREE.Mesh[] {
    const spots: THREE.Object3D[] = [];
    tree.traverse((o) => { if (FRUIT_SPOT.test(o.name)) spots.push(o); });
    spots.sort((a, b) => Number(FRUIT_SPOT.exec(a.name)![1]) - Number(FRUIT_SPOT.exec(b.name)![1]));
    return spots.map((spot) => {
        const f = new THREE.Mesh(BOX_GEO, lib.get('#ffffff'));
        f.scale.set(1, 0.95, 1); f.castShadow = true; f.visible = false;
        const stem = new THREE.Mesh(BOX_GEO, lib.get('#5a3a1c'));
        stem.scale.set(0.16, 0.45, 0.16); stem.position.y = 0.65;
        f.add(stem);
        spot.add(f);
        return f;
    });
}

/** the tree node on show: a top-level `tree…` node that is visible (its level parts pick one) */
function shownTree(m: UnitModel): THREE.Object3D | null {
    for (const c of m.root.children) if (/^tree/.test(c.name) && c.visible) return c;
    return null;
}

/** show a stash tree's fruit: `fruit` names it (FRUIT_COL), `fill` 0..1 is how many spots have one */
export function setTree(lib: MaterialLib, m: UnitModel, fruit: string, fill: number): void {
    const t = m.mech.stash as TreeView | undefined;
    if (!t) return;
    const node = m.modelled ? shownTree(m) : null;
    let fruits = t.fruits.get(node);
    if (!fruits) {
        if (!node) return;
        fruits = fruitOn(lib, node);
        t.fruits.set(node, fruits);
        t.fruit = '';
    }
    if (t.fruit !== fruit) {
        t.fruit = fruit;
        const mat = lib.get(FRUIT_COL[fruit] ?? '#ff7043', { emissive: FRUIT_COL[fruit] ?? '#ff7043', ei: 0.25 });
        for (const list of t.fruits.values()) for (const f of list) f.material = mat;
    }
    const n = Math.ceil(Math.max(0, Math.min(1, fill)) * fruits.length);
    fruits.forEach((f, i) => { f.visible = i < n; });
}

const stash: ViewMechanic = {
    key: 'stash',
    build: (lib, m) => {
        const t: TreeView = { fruits: new Map(), fruit: '' };
        if (!m.modelled) t.fruits.set(null, boxTree(lib, m));
        m.mech.stash = t;
    },
    sync: (lib, m, u, spec) => {
        const st = spec as { waves: number } | undefined;
        if (!st) return;
        setTree(lib, m, u.def.fruit?.[u.level] ?? '', (u.vars.stash ?? 0) / Math.max(1, Math.round(u.stats.income) * st.waves));
    },
};

// ---------- summon: a fighter that comes out ----------

/** the box fighter: tall, pale, a dark coat and a rifle; hidden until called out */
function boxFighter(lib: MaterialLib): THREE.Group {
    const g = new THREE.Group();
    g.position.set(2.8, 0, 0.4); g.scale.setScalar(1.35); g.visible = false;
    g.userData.base = g.position.clone();
    part(lib, g, '#2a2d38', 0.4, 1.3, 0.45, -0.25, 0.65, 0);
    part(lib, g, '#2a2d38', 0.4, 1.3, 0.45, 0.25, 0.65, 0);
    part(lib, g, '#3b3f52', 1.1, 1.5, 0.65, 0, 2.05, 0);
    part(lib, g, '#f6efe6', 0.95, 0.95, 0.9, 0, 3.2, 0);
    part(lib, g, '#2b2118', 1.05, 0.35, 0.95, 0, 3.7, -0.05);
    part(lib, g, EYE, 0.14, 0.2, 0.05, -0.2, 3.22, 0.46);
    part(lib, g, EYE, 0.14, 0.2, 0.05, 0.2, 3.22, 0.46);
    part(lib, g, '#495057', 0.22, 0.28, 1.7, 0.55, 2.2, 0.7);
    part(lib, g, '#ffd43b', 0.26, 0.3, 0.2, 0.55, 2.2, 1.6, { emissive: '#ffd43b', ei: 0.8 });
    return g;
}

const summon: ViewMechanic = {
    key: 'summon',
    build: (lib, m) => {
        // a modelled file has its fighter as a companion (models.ts); boxes get a stand-in
        if (m.modelled || m.fighter) return;
        m.fighter = boxFighter(lib);
        m.root.add(m.fighter);
    },
    sync: (_lib, m, u) => {
        if (m.anims.size || !m.fighter) return;   // modelled: its `summoned` state moves it
        m.fighter.visible = (u.vars.summonOut ?? 0) > 0;
        m.fighter.position.z = (m.fighter.userData.base as THREE.Vector3).z - m.swing * 0.25;
    },
};

// ---------- sleep: Zs over the head ----------

let zzzMat: THREE.SpriteMaterial | null = null;

/** show or hide floating Zs over a unit's head; `t` (seconds) bobs them */
export function setZzz(m: UnitModel, asleep: boolean, t: number): void {
    let z = m.mech.zzz as THREE.Sprite | undefined;
    if (!asleep && !z) return;
    if (!z) {
        if (!zzzMat) {
            const c = document.createElement('canvas');
            c.width = 128; c.height = 128;
            const g = c.getContext('2d')!;
            g.lineWidth = 8; g.strokeStyle = '#1d2a4a'; g.fillStyle = '#dbe7ff';
            for (const [txt, x, y, sz] of [['Z', 62, 60, 54], ['z', 28, 92, 40], ['z', 96, 30, 32]] as const) {
                g.font = `bold ${sz}px sans-serif`; g.strokeText(txt, x - sz / 3, y + sz / 3); g.fillText(txt, x - sz / 3, y + sz / 3);
            }
            const tex = new THREE.CanvasTexture(c);
            tex.colorSpace = THREE.SRGBColorSpace;
            zzzMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
        }
        z = new THREE.Sprite(zzzMat);
        z.scale.setScalar(1.6);
        m.root.add(z);
        m.mech.zzz = z;
    }
    z.visible = asleep;
    if (asleep) z.position.set(0.6, m.pips.position.y + 0.5 + Math.sin(t * 2.2) * 0.2, 0);
}

const sleep: ViewMechanic = {
    key: 'sleep',
    sync: (_lib, m, u, spec, t) => {
        const asleep = !!spec && (u.vars.sleep ?? 0) > 0;
        if (!m.anims.size) m.body.rotation.x = asleep ? -0.35 : 0;   // boxes tip back; modelled ones play `doze`
        setZzz(m, asleep, t);
    },
};

/** every mechanic's view, by key */
export const VIEW_MECHANICS: ReadonlyMap<string, ViewMechanic> = new Map([stash, summon, sleep].map((v) => [v.key, v]));

/** run the `build` of every mechanic the unit has at any level */
export function buildMechanicViews(lib: MaterialLib, m: UnitModel, def: UnitDef): void {
    for (const k of mechanicKeys(def)) VIEW_MECHANICS.get(k)?.build?.(lib, m, def);
}
