// Unit and enemy models: blocky little figures in the Wobble style, built from boxes from their look data
// (UnitDef.look, EnemyDef.look), or, for a unit or enemy whose look names a model, drawn from its file (see
// "modelled units" and "modelled enemies" below). Geometry is shared; materials come from the scene's MaterialLib.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { MaterialLib } from '../../../engine';
import type { EnemyDef, Rarity, UnitDef } from '../core/defs';
import { Actor, clipsByActor, restPose, type ActorClips, type EnemyClip, type UnitClip, type UnitState } from './anim';

export const RARITY_COL: Record<Rarity, string> = { rare: '#4dabf7', epic: '#b06cff', legendary: '#ffc23d', mythic: '#ff4f8b' };
const SKIN = '#f3cba5';
const EYE = '#1f1a24';

/** one shared unit box, scaled per part */
const BOX = new THREE.BoxGeometry(1, 1, 1);
const DISC = new THREE.CylinderGeometry(1, 1, 0.2, 24);
const BALL = new THREE.SphereGeometry(1, 14, 10);
const RING = new THREE.RingGeometry(0.97, 1, 64);
const HALO = new THREE.TorusGeometry(0.6, 0.08, 6, 20);

function part(lib: MaterialLib, parent: THREE.Object3D, col: string, w: number, h: number, d: number, x: number, y: number, z: number, o?: { emissive?: string; ei?: number; opacity?: number }): THREE.Mesh {
    const m = new THREE.Mesh(BOX, lib.get(col, o ? { emissive: o.emissive, ei: o.ei, opacity: o.opacity } : undefined));
    m.scale.set(w, h, d); m.position.set(x, y, z);
    m.castShadow = !o?.opacity;
    parent.add(m);
    return m;
}

export interface UnitModel {
    root: THREE.Group;
    /** turns to face the target */
    body: THREE.Group;
    /** swung on attack */
    arm: THREE.Group;
    /** the range circle, shown when picked */
    range: THREE.Mesh;
    /** stars of level: pips over the head */
    pips: THREE.Group;
    swing: number;
    /** stash units: the tree beside the unit (its fruit is shown by `setTree`, its tier by `setTreeLevel`) */
    tree: StashTree | null;
    /** the unit's summoned fighter or other companion (boxes: its resting position in userData.base; modelled:
     *  turned by userData.turn) */
    fighter: THREE.Group | null;
    /** built from boxes while the unit's modelled art was still loading: rebuild it once `unitArtLoaded(id)` */
    pending: boolean;
    /** its animated characters, by actor name (modelled units only; see anim.ts and `playClip`) */
    anims: Map<string, Actor>;
    /** modelled parts shown only at some levels: a node named `<name>_lv<a>to<b>` shows at levels a..b */
    leveled?: { node: THREE.Object3D; from: number; to: number }[];
    /** dozers: the floating Zs shown while asleep (made the first time it naps) */
    zzz?: THREE.Sprite;
}

interface StashTree {
    group: THREE.Group;
    /** the fruit spots of the tier on show */
    fruits: THREE.Mesh[];
    fruit: string;
    /** modelled trees: one per tier (TREE_TIER picks it for a level), each with its own fruit spots */
    tiers?: { node: THREE.Object3D; fruits: THREE.Mesh[] }[];
    tier?: number;
}

// ---------- modelled units ----------
// A unit whose look names a model (UnitLook.model) is drawn from that file in public/defense/units/ instead of
// boxes; art/blender/units/ builds them (run.py, with rig.py's conventions). Files are Draco-compressed (the
// decoder is public/draco/). Nodes are in studs inside the unit's root (Y up, facing +Z) and found by name (see
// artUnit): the body is the node named after the unit, other top-level nodes with clips are companions, and
// `tree1`.. are a stash unit's tree tiers (their `tree<n>_fruit<i>` empties mark where fruit hangs, scaled to its
// size). Characters are rigged R6-style with clips "<actor>.<clip>" (anim.ts plays them). Every material is a
// flat colour, swapped for the scene's shared MaterialLib material of that colour.

/** the tree tier (1..6) each level shows: placed, upgrades 1..6, awakened */
export const TREE_TIER = [1, 2, 3, 4, 4, 5, 6, 6];

const art = new Map<string, { scene: THREE.Object3D; clips: ActorClips }>();
let loader: GLTFLoader | null = null;
const artLoads = new Map<string, Promise<void>>();
const artFailed = new Set<string>();

/** load one model file into `art` under `key` (once); resolves when it is in, or when it failed (it stays boxes) */
function loadArt(key: string, url: string, what: string): Promise<void> {
    let p = artLoads.get(key);
    if (!p) {
        loader ??= new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath(import.meta.env.BASE_URL + 'draco/'));
        p = loader.loadAsync(url)
            .then((g) => {
                restPose(g.scene);
                const rest = (a: string): THREE.Vector3 | null => g.scene.getObjectByName(a)?.position.clone() ?? null;
                art.set(key, { scene: g.scene, clips: clipsByActor(g.animations, rest) });
            })
            .catch((err: unknown) => {   // it stays boxes
                artFailed.add(key);
                console.warn(`defense: could not load ${url} for ${what}; drawing it from boxes`, err);
            });
        artLoads.set(key, p);
    }
    return p;
}

/** load a unit's modelled art (once, if its look names a model); resolves when it is in, or when it failed and
 *  the unit stays boxes */
export function loadUnitArt(def: UnitDef): Promise<void> {
    const file = def.look.model;
    return file ? loadArt(def.id, `${import.meta.env.BASE_URL}defense/units/${file}`, def.id) : Promise.resolve();
}

/** load the art of every unit that has some */
export function loadAllUnitArt(defs: Iterable<UnitDef>): Promise<void> {
    return Promise.all([...defs].map(loadUnitArt)).then(() => undefined);
}

/** true when the unit has art and it has loaded */
export const unitArtLoaded = (id: string): boolean => art.has(id);

/** a copy of a node of a unit's art, its materials swapped for the scene's shared ones */
function artNode(lib: MaterialLib, id: string, name: string): THREE.Object3D | null {
    const src = art.get(id)?.scene.getObjectByName(name);   // id: a unit's id, or ENEMY_KEY(an enemy's)
    if (!src) return null;
    const o = src.clone(true);
    o.traverse((x) => {
        const m = x as THREE.Mesh;
        if (!m.isMesh) return;
        const g = m.material as THREE.MeshStandardMaterial;
        const glow = g.emissive && g.emissive.getHex() !== 0;
        m.material = lib.get('#' + g.color.getHexString(), {
            rough: g.roughness, metal: g.metalness,
            ...(glow ? { emissive: '#' + g.emissive.getHexString(), ei: g.emissiveIntensity } : {}),
        });
        m.castShadow = true;
        m.receiveShadow = true;
    });
    return o;
}

/** the modelled tree: every tier, only one shown, each with fruit at its spots */
function artTree(lib: MaterialLib, id: string): StashTree | null {
    const group = new THREE.Group();
    const tiers: NonNullable<StashTree['tiers']> = [];
    for (let t = 1; t <= 6; t++) {
        const node = artNode(lib, id, `tree${t}`);
        if (!node) return null;
        node.visible = false;
        const fruits: THREE.Mesh[] = [];
        for (const spot of node.children.filter((c) => /_fruit\d+$/.test(c.name)).sort((a, b) => fruitNo(a) - fruitNo(b))) {
            // a blocky fruit with a stem, the spot's size (the spot is scaled to it)
            const f = new THREE.Mesh(BOX, lib.get('#ffffff'));
            f.scale.set(1, 0.95, 1); f.castShadow = true; f.visible = false;
            const stem = new THREE.Mesh(BOX, lib.get('#5a3a1c'));
            stem.scale.set(0.16, 0.45, 0.16); stem.position.y = 0.65;
            f.add(stem);
            spot.add(f);
            fruits.push(f);
        }
        group.add(node);
        tiers.push({ node, fruits });
    }
    return { group, fruits: [], fruit: '', tiers, tier: 0 };
}

const fruitNo = (o: THREE.Object3D): number => Number(/_fruit(\d+)$/.exec(o.name)?.[1] ?? 0);

/** show the tree tier for a stash unit's level (modelled trees only; the box tree is one size) */
export function setTreeLevel(m: UnitModel, level: number): void {
    const t = m.tree;
    if (!t?.tiers) return;
    const tier = TREE_TIER[Math.max(0, Math.min(TREE_TIER.length - 1, level))]!;
    if (t.tier === tier) return;
    t.tier = tier;
    t.tiers.forEach((x, i) => {
        x.node.visible = i === tier - 1;
        if (!x.node.visible) for (const f of x.fruits) f.visible = false;
    });
    t.fruits = t.tiers[tier - 1]!.fruits;
    t.fruit = '';   // setTree paints the new tier's fruit
}

const LEVELED = /_lv(\d+)to(\d+)$/;

/** show the parts of a modelled unit meant for its level (`<name>_lv<a>to<b>` nodes: an outfit that changes as it
 *  is upgraded) */
export function setLevelParts(m: UnitModel, level: number): void {
    if (!m.leveled) {
        m.leveled = [];
        m.root.traverse((o) => {
            const r = LEVELED.exec(o.name);
            if (r) m.leveled!.push({ node: o, from: Number(r[1]), to: Number(r[2]) });
        });
    }
    for (const p of m.leveled) p.node.visible = level >= p.from && level <= p.to;
}

let zzzMat: THREE.SpriteMaterial | null = null;

/** show or hide a dozer's floating Zs over its head; `t` (seconds) bobs them */
export function setZzz(m: UnitModel, asleep: boolean, t: number): void {
    if (!asleep && !m.zzz) return;
    if (!m.zzz) {
        if (!zzzMat) {
            const c = document.createElement('canvas');
            c.width = 128; c.height = 128;
            const g = c.getContext('2d')!;
            g.font = 'bold 54px sans-serif'; g.lineWidth = 8; g.strokeStyle = '#1d2a4a'; g.fillStyle = '#dbe7ff';
            for (const [txt, x, y, sz] of [['Z', 62, 60, 54], ['z', 28, 92, 40], ['z', 96, 30, 32]] as const) {
                g.font = `bold ${sz}px sans-serif`; g.strokeText(txt, x - sz / 3, y + sz / 3); g.fillText(txt, x - sz / 3, y + sz / 3);
            }
            const tex = new THREE.CanvasTexture(c);
            tex.colorSpace = THREE.SRGBColorSpace;
            zzzMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
        }
        m.zzz = new THREE.Sprite(zzzMat);
        m.zzz.scale.setScalar(1.6);
        m.root.add(m.zzz);
    }
    m.zzz.visible = asleep;
    if (asleep) m.zzz.position.set(0.6, 4.6 + Math.sin(t * 2.2) * 0.2, 0);
}

/** Grow a Garden fruit colours for the stash tree */
const FRUIT_COL: Record<string, string> = {
    Strawberry: '#ff3b4e', Blueberry: '#3b6bff', Tomato: '#ff5a36', Apple: '#e8262e', Coconut: '#8a5a3a',
    Mango: '#ffb02e', 'Dragon Fruit': '#ff4fa3', Cacao: '#6b3a22',
};
const FRUIT_SPOTS: [number, number, number][] = [[-0.9, 3.5, 0.7], [0.8, 3.7, 0.8], [0, 4.6, 0.9], [-1.1, 4.3, -0.6], [1.1, 4.4, -0.5], [0.2, 3.3, -1], [-0.3, 5.2, 0.2], [1.3, 3.2, 0.1], [-1.4, 3.4, 0.2]];

/** the tree: a trunk, a leafy ball and spots for fruit (hidden until the stash grows into them) */
function stashTree(lib: MaterialLib): NonNullable<UnitModel['tree']> {
    const group = new THREE.Group();
    group.position.set(-2.6, 0, -0.6);
    part(lib, group, '#7a4e2c', 0.8, 2.8, 0.8, 0, 1.4, 0);
    const canopy = new THREE.Mesh(BALL, lib.get('#4caf50'));
    canopy.scale.set(2, 1.7, 2); canopy.position.y = 4; canopy.castShadow = true;
    group.add(canopy);
    const fruits = FRUIT_SPOTS.map(([x, y, z]) => {
        const f = new THREE.Mesh(BALL, lib.get('#ffffff'));
        f.scale.setScalar(0.34); f.position.set(x, y, z); f.visible = false;
        group.add(f);
        return f;
    });
    return { group, fruits, fruit: '' };
}

/** AJ: tall, pale, a dark coat and a rifle; hidden until he is called out */
function summonedFighter(lib: MaterialLib): THREE.Group {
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

/** show a stash unit's tree: the fruit it grows now and how full it is */
export function setTree(lib: MaterialLib, m: UnitModel, fruit: string, fill: number): void {
    const t = m.tree;
    if (!t) return;
    if (t.fruit !== fruit) {
        t.fruit = fruit;
        const mat = lib.get(FRUIT_COL[fruit] ?? '#ff7043', { emissive: FRUIT_COL[fruit] ?? '#ff7043', ei: 0.25 });
        for (const f of t.fruits) f.material = mat;
    }
    const n = Math.ceil(Math.max(0, Math.min(1, fill)) * t.fruits.length);
    t.fruits.forEach((f, i) => { f.visible = i < n; });
}

/**
 * A unit drawn from its file, by node name: the node named after the unit is its body (it turns to the target);
 * any other top-level node with clips is a companion that stands at its own spot and turns where it stands
 * (the first is the unit's `fighter`); `tree1`.. are stash tree tiers; anything else is scenery. Null if the
 * file has no body node.
 */
function artUnit(lib: MaterialLib, def: UnitDef, root: THREE.Group, body: THREE.Group, arm: THREE.Group): Pick<UnitModel, 'tree' | 'fighter' | 'anims'> & { top: number } | null {
    const a = art.get(def.id)!;
    const me = artNode(lib, def.id, def.id);
    if (!me) return null;
    const anims = new Map<string, Actor>();
    const animate = (node: THREE.Object3D): void => {
        const clips = a.clips.get(node.name);
        if (clips) anims.set(node.name, new Actor(node, clips));
    };
    animate(me);
    body.add(standing(me));
    body.add(arm);   // empty: modelled units show their weapon swing through their attack clip
    const tree = a.scene.getObjectByName('tree1') ? artTree(lib, def.id) : null;
    if (tree) root.add(tree.group);
    let fighter: THREE.Group | null = null;
    for (const src of a.scene.children) {
        if (src.name === def.id || /^tree\d+$/.test(src.name)) continue;
        const node = artNode(lib, def.id, src.name)!;
        if (!a.clips.has(node.name)) { root.add(node); continue; }
        // a companion: its clips move its node about inside a group at its spot; `turn`, between the node and
        // its parts, is what the match turns to face the target, so it turns where it stands
        const g = standing(node);
        const turn = new THREE.Group();
        turn.name = `${node.name}_turn`;
        for (const c of [...node.children]) turn.add(c);
        node.add(turn);
        g.userData.turn = turn;
        root.add(g);
        animate(node);
        fighter ??= g;
    }
    const top = new THREE.Box3().setFromObject(me).max.y;
    return { tree, fighter, anims, top };
}

/** a group at a node's spot holding the node, which moves to the group's origin: its clips' moves are relative to
 *  that spot (clipsByActor), so they play wherever the file put it */
function standing(node: THREE.Object3D): THREE.Group {
    const g = new THREE.Group();
    g.position.copy(node.position);
    node.position.set(0, 0, 0);
    g.add(node);
    return g;
}

/** loop `state` on every actor of a unit (those without it loop idle) */
export function setUnitState(m: UnitModel, state: UnitState): void {
    for (const a of m.anims.values()) a.setState(state);
}

/** play a clip on every actor of a unit that has it, or only on `actor`; false if none had it */
export function playClip(m: UnitModel, clip: UnitClip, actor?: string): boolean {
    let any = false;
    for (const [name, a] of m.anims) if ((!actor || name === actor) && a.has(clip)) { a.play(clip); any = true; }
    return any;
}

/** a unit, about 3.4 studs tall, on a disc of its rarity's colour */
export function unitModel(lib: MaterialLib, def: UnitDef): UnitModel {
    const L = def.look, root = new THREE.Group(), body = new THREE.Group(), arm = new THREE.Group();
    root.add(body);
    const disc = new THREE.Mesh(DISC, lib.get(RARITY_COL[def.rarity], { emissive: RARITY_COL[def.rarity], ei: 0.35 }));
    disc.scale.set(1.3, 1, 1.3); disc.position.y = 0.1; disc.receiveShadow = true;
    root.add(disc);
    const range = new THREE.Mesh(RING, lib.get('#ffffff', { emissive: '#ffffff', ei: 0.6, opacity: 0.85, noShadow: true }));
    range.rotation.x = -Math.PI / 2; range.position.y = 0.25; range.visible = false;
    root.add(range);
    const pips = new THREE.Group(); pips.position.y = 4.1;
    root.add(pips);
    root.scale.setScalar(1.15);
    if (unitArtLoaded(def.id)) {
        const a = artUnit(lib, def, root, body, arm);
        if (a) {
            pips.position.y = a.top + 0.6;
            return { root, body, arm, range, pips, swing: 0, tree: a.tree, fighter: a.fighter, anims: a.anims, pending: false };
        }
    }
    // legs, body, head, hair, eyes
    part(lib, body, L.col2, 0.42, 0.9, 0.45, -0.25, 0.65, 0);
    part(lib, body, L.col2, 0.42, 0.9, 0.45, 0.25, 0.65, 0);
    part(lib, body, L.col, 1.15, 1.1, 0.7, 0, 1.65, 0);
    part(lib, body, L.col2, 1.2, 0.18, 0.75, 0, 1.2, 0);
    part(lib, body, SKIN, 1.05, 1, 0.95, 0, 2.7, 0).name = 'head';   // portraits frame it
    part(lib, body, L.hair, 1.15, 0.4, 1.05, 0, 3.25, -0.05).name = 'head_hair';
    part(lib, body, L.hair, 1.15, 0.75, 0.3, 0, 2.9, -0.45);
    part(lib, body, EYE, 0.16, 0.22, 0.05, -0.22, 2.72, 0.48);
    part(lib, body, EYE, 0.16, 0.22, 0.05, 0.22, 2.72, 0.48);
    part(lib, body, SKIN, 0.32, 0.8, 0.32, -0.75, 1.65, 0);
    // the weapon arm
    arm.position.set(0.75, 2.05, 0);
    body.add(arm);
    part(lib, arm, SKIN, 0.32, 0.8, 0.32, 0, -0.35, 0);
    weapon(lib, arm, L.weapon, L.col2, L.aura ?? L.col);
    if (L.aura) {
        const glow = new THREE.Mesh(BALL, lib.get(L.aura, { emissive: L.aura, ei: 1.2, opacity: 0.18, noShadow: true }));
        glow.scale.setScalar(2.1); glow.position.y = 1.9; glow.castShadow = false;
        root.add(glow);
    }
    const tree = def.kind === 'stash' ? stashTree(lib) : null;
    if (tree) root.add(tree.group);
    const fighter = def.kind === 'stash' ? summonedFighter(lib) : null;
    if (fighter) root.add(fighter);
    return { root, body, arm, range, pips, swing: 0, tree, fighter, anims: new Map(), pending: !!L.model && !unitArtLoaded(def.id) && !artFailed.has(def.id) };
}

/** pips over a unit for its upgrade level */
export function setPips(lib: MaterialLib, m: UnitModel, level: number, top: number): void {
    m.pips.clear();
    const col = level >= top ? '#ffd43b' : '#ffffff';
    for (let i = 0; i < level; i++) {
        const p = new THREE.Mesh(BOX, lib.get(col, { emissive: col, ei: 0.8, noShadow: true }));
        p.scale.set(0.26, 0.26, 0.26); p.position.set((i - (level - 1) / 2) * 0.36, 0, 0); p.rotation.z = Math.PI / 4;
        m.pips.add(p);
    }
}

function weapon(lib: MaterialLib, arm: THREE.Group, kind: UnitDef['look']['weapon'], col: string, glow: string): void {
    const metal = '#d8dee6', wood = '#8b5a3c';
    const g = (c: string, w: number, h: number, d: number, x: number, y: number, z: number, e = false) => part(lib, arm, c, w, h, d, x, y, z, e ? { emissive: c, ei: 0.8 } : undefined);
    switch (kind) {
        case 'katana': g(metal, 0.12, 2.2, 0.22, 0, -0.2, 0.9).rotation.x = Math.PI / 2.4; g(col, 0.2, 0.5, 0.2, 0, -0.7, 0.25); break;
        case 'sapling': g(wood, 0.1, 1, 0.1, 0, -0.6, 0.3); g('#4caf50', 0.5, 0.45, 0.5, 0, -0.1, 0.3); break;
        case 'bow': g(wood, 0.12, 2.4, 0.16, 0, -0.5, 0.35); g('#f8f9fa', 0.03, 2.2, 0.03, 0, -0.5, 0.1); break;
        case 'abacus': g(wood, 0.9, 0.7, 0.15, 0, -0.8, 0.35); g('#ffd43b', 0.8, 0.12, 0.2, 0, -0.75, 0.38, true); break;
        case 'staff': g(wood, 0.14, 2.6, 0.14, 0, 0, 0.3); g(glow, 0.4, 0.4, 0.4, 0, 1.35, 0.3, true); break;
        case 'fists': g(col, 0.45, 0.45, 0.45, 0, -0.8, 0.1); break;
        case 'kunai': g(metal, 0.1, 0.7, 0.18, 0, -0.9, 0.3); g(col, 0.12, 0.3, 0.12, 0, -0.6, 0.3); break;
        case 'orb': { const o = new THREE.Mesh(BALL, lib.get(glow, { emissive: glow, ei: 1.1 })); o.scale.setScalar(0.38); o.position.set(0, -0.9, 0.45); arm.add(o); break; }
        case 'gauntlets': g(col, 0.55, 0.6, 0.55, 0, -0.75, 0.05, true); break;
        case 'fan': g(col, 0.9, 0.7, 0.06, 0, -0.85, 0.35); break;
        case 'cannon': g('#495057', 0.4, 0.4, 1.6, 0, -0.7, 0.6); g(col, 0.46, 0.46, 0.3, 0, -0.7, 1.3); break;
        case 'lance': g(wood, 0.14, 0.14, 3.4, 0, -0.6, 1.1); g(metal, 0.3, 0.3, 0.7, 0, -0.6, 2.9); break;
        case 'parasol': g(wood, 0.1, 2, 0.1, 0, 0.3, 0.2); g(col, 1.6, 0.2, 1.6, 0, 1.3, 0.2); break;
        case 'hammer': g(wood, 0.16, 2, 0.16, 0, -0.2, 0.4); g('#868e96', 0.9, 0.6, 0.6, 0, 0.8, 0.4); break;
        case 'halo': { const h = new THREE.Mesh(HALO, lib.get(glow, { emissive: glow, ei: 1.4 })); h.rotation.x = Math.PI / 2; h.position.set(-0.75, 1.5, 0); arm.add(h); g(glow, 0.3, 0.3, 0.3, 0, -0.85, 0.3, true); break; }
        case 'chalk': g('#f2efe6', 0.1, 0.1, 1.5, 0, -0.7, 0.8); g(glow, 0.14, 0.14, 0.3, 0, -0.7, 1.6, true); break;
        case 'scythe': g('#343a40', 0.14, 2.8, 0.14, 0, 0, 0.3); g(glow, 0.12, 0.3, 1.6, 0, 1.3, 0.95, true); break;
    }
}

export interface EnemyModel {
    root: THREE.Group;
    /** turned along the path */
    body: THREE.Group;
    hp: THREE.Group;
    fill: THREE.Mesh;
    shield: THREE.Mesh;
    /** tinted when frozen or stunned */
    ice: THREE.Mesh;
    height: number;
    t: number;
    /** modelled enemies: the animated character (walk, fly, roar; see anim.ts) */
    actor: Actor | null;
}

const BAR_BG = new THREE.PlaneGeometry(1, 1);

// ---------- modelled enemies ----------
// An enemy whose look names a model (EnemyLook.model) is drawn from that file in public/defense/enemies/ instead of
// boxes; art/blender/enemies/ builds them (with the units' run.py and rig.py). The node named after the enemy is
// the character, modelled at the size its boxes are drawn before the look's scale (which still applies), facing
// +Z. Its clips: `walk` loops (paused while frozen or stunned), `fly` loops instead while a boss flies, and `roar`
// plays when a boss's phase changes.

const ENEMY_KEY = (id: string): string => `enemy:${id}`;

/** load an enemy's modelled art (once, if its look names a model) */
export function loadEnemyArt(def: EnemyDef): Promise<void> {
    const file = def.look.model;
    return file ? loadArt(ENEMY_KEY(def.id), `${import.meta.env.BASE_URL}defense/enemies/${file}`, def.id) : Promise.resolve();
}

/** load the art of every enemy that has some */
export function loadAllEnemyArt(defs: Iterable<EnemyDef>): Promise<void> {
    return Promise.all([...defs].map(loadEnemyArt)).then(() => undefined);
}

/** true when the enemy has art and it has loaded */
export const enemyArtLoaded = (id: string): boolean => art.has(ENEMY_KEY(id));

/** an enemy drawn from its file: the character, its actor walking, and its height (file units), or null */
function artEnemy(lib: MaterialLib, def: EnemyDef, body: THREE.Group): { actor: Actor | null; h: number } | null {
    const key = ENEMY_KEY(def.id);
    const me = artNode(lib, key, def.id);
    if (!me) return null;
    const clips = art.get(key)!.clips.get(def.id);
    const actor = clips ? new Actor(me, clips) : null;
    actor?.setState('walk', 0);
    body.add(standing(me));
    const h = new THREE.Box3().setFromObject(me).max.y;
    return { actor, h };
}

/** an enemy each frame: its walk plays (or, from boxes, it bobs), held still while frozen or stunned; a modelled
 *  boss that flies loops `fly` if it has one */
export function stepEnemy(m: EnemyModel, dt: number, held: boolean, flying: boolean): void {
    if (!m.actor) {
        m.body.position.y = held ? 0 : Math.abs(Math.sin(m.t * 8)) * 0.25;
        return;
    }
    const want = flying && m.actor.has('fly') ? 'fly' : 'walk';
    if (m.actor.looping !== want) m.actor.setState(want);
    if (!held) m.actor.update(dt);
}

/** play a one-shot on a modelled enemy (a boss's roar); false if it has none */
export function playEnemyClip(m: EnemyModel, clip: EnemyClip): boolean {
    if (!m.actor?.has(clip)) return false;
    m.actor.play(clip);
    return true;
}

/** an enemy, built by body kind (or drawn from its model) */
export function enemyModel(lib: MaterialLib, def: EnemyDef, boss: boolean): EnemyModel {
    const L = def.look, root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    const P = (c: string, w: number, h: number, d: number, x: number, y: number, z: number, e = false) => part(lib, body, c, w, h, d, x, y, z, e ? { emissive: c, ei: 0.7 } : undefined);
    const eyes = (y: number, z: number, gap = 0.22, col = '#ffffff') => { P(col, 0.18, 0.18, 0.05, -gap, y, z, true); P(col, 0.18, 0.18, 0.05, gap, y, z, true); };
    let h = 2.6;
    const modelled = enemyArtLoaded(def.id) ? artEnemy(lib, def, body) : null;
    if (modelled) h = modelled.h;
    else switch (L.body) {
        case 'grunt': P(L.col2, 0.9, 0.8, 0.6, 0, 0.4, 0); P(L.col, 1.2, 1.3, 0.9, 0, 1.45, 0); eyes(1.7, 0.46, 0.22, '#2b2b2b'); break;
        case 'runner': P(L.col2, 0.6, 0.9, 0.5, 0, 0.45, 0); P(L.col, 0.9, 1.1, 0.7, 0, 1.4, 0.1); P(L.col2, 0.3, 0.5, 0.3, 0, 2.1, -0.2); eyes(1.5, 0.46, 0.18, '#2b2b2b'); break;
        case 'brute': P(L.col2, 1.4, 1, 1.1, 0, 0.5, 0); P(L.col, 2, 1.9, 1.5, 0, 1.9, 0); P(L.col2, 0.6, 1.3, 0.6, -1.3, 1.6, 0); P(L.col2, 0.6, 1.3, 0.6, 1.3, 1.6, 0); eyes(2.3, 0.76, 0.4, '#ffd43b'); h = 3.2; break;
        case 'troll': P(L.col, 1.6, 1.6, 1.2, 0, 1, 0); P(L.col2, 1.7, 0.4, 1.3, 0, 1.9, 0); P(L.col2, 0.4, 0.4, 0.4, 0.4, 2.2, 0.3); eyes(1.4, 0.61, 0.35, '#ffffff'); h = 2.6; break;
        case 'imp': P(L.col, 1, 1, 0.8, 0, 0.8, 0); P(L.col2, 0.18, 0.5, 0.18, -0.35, 1.5, 0); P(L.col2, 0.18, 0.5, 0.18, 0.35, 1.5, 0); eyes(0.95, 0.41, 0.2, '#ffe066'); h = 2; break;
        case 'guard': P(L.col, 1.1, 2, 0.8, 0, 1, 0); P(L.col, 1, 0.8, 0.9, 0, 2.4, 0); P(L.col2, 0.8, 0.2, 0.05, 0, 2.45, 0.46, true); break;
        case 'mech': P('#495057', 0.5, 1.1, 0.6, -0.5, 0.55, 0); P('#495057', 0.5, 1.1, 0.6, 0.5, 0.55, 0); P(L.col, 1.8, 1.6, 1.3, 0, 1.9, 0); P(L.col2, 1.2, 0.25, 0.05, 0, 2.2, 0.66, true); h = 3.1; break;
        case 'biker': P('#212529', 0.4, 0.9, 2.2, 0, 0.45, 0); P(L.col, 0.9, 1, 0.7, 0, 1.4, -0.2); P(L.col2, 0.95, 0.7, 0.8, 0, 2.2, -0.1, true); break;
        case 'drone': P(L.col, 1.6, 0.4, 1.6, 0, 0.9, 0); P(L.col2, 0.6, 0.3, 0.6, 0, 0.6, 0, true); P('#343a40', 2.4, 0.08, 0.2, 0, 1.15, 0); P('#343a40', 0.2, 0.08, 2.4, 0, 1.15, 0); h = 1.6; break;
        case 'wisp': { const b = new THREE.Mesh(BALL, lib.get(L.col, { emissive: L.col2, ei: 0.6, opacity: 0.8 })); b.scale.setScalar(0.9); b.position.y = 1.3; body.add(b); eyes(1.4, 0.82, 0.25, '#1864ab'); h = 2.4; break; }
        case 'spirit': P(L.col, 2, 2.2, 1.6, 0, 1.3, 0); P(L.col2, 2.2, 0.6, 1.8, 0, 2.6, 0); eyes(1.9, 0.81, 0.45, '#1864ab'); h = 3.2; break;
        case 'monk': P(L.col, 1.1, 1.7, 0.9, 0, 0.85, 0); P(SKIN, 0.8, 0.7, 0.7, 0, 2.05, 0); P(L.col2, 1.5, 0.2, 1.5, 0, 2.5, 0); eyes(2.1, 0.36, 0.18, '#2b2b2b'); h = 2.9; break;
        case 'kite': P(L.col, 1.6, 0.1, 1.6, 0, 1, 0).rotation.y = Math.PI / 4; P(L.col2, 0.3, 0.1, 1.8, 0, 1.06, 0); h = 1.4; break;
        case 'oni': P(L.col2, 1.4, 1.2, 1, 0, 0.6, 0); P(L.col, 2, 2, 1.4, 0, 2.2, 0); P(L.col, 1.4, 1.2, 1.2, 0, 3.8, 0); P('#f8f9fa', 0.2, 0.7, 0.2, -0.5, 4.7, 0); P('#f8f9fa', 0.2, 0.7, 0.2, 0.5, 4.7, 0); eyes(3.9, 0.62, 0.3, '#ffd43b'); h = 5; break;
        case 'shogun': P('#343a40', 1.3, 1.2, 1, 0, 0.6, 0); P(L.col, 1.9, 1.9, 1.3, 0, 2.15, 0); P(L.col, 1.3, 1.1, 1.2, 0, 3.6, 0); P(L.col2, 1.8, 0.3, 0.3, 0, 4.3, 0.2, true); P(L.col2, 1, 0.2, 0.05, 0, 3.6, 0.62, true); h = 4.6; break;
        case 'dragon': P(L.col, 1.6, 1.4, 4, 0, 1.6, 0); P(L.col, 1.2, 1, 1.6, 0, 2.6, 2.4); P(L.col2, 3.4, 0.1, 1.6, -2.2, 2.3, 0, true); P(L.col2, 3.4, 0.1, 1.6, 2.2, 2.3, 0, true); P(L.col, 0.6, 0.6, 2.4, 0, 1.4, -2.8); eyes(2.8, 3.21, 0.3, '#ffb040'); h = 3.6; break;
    }
    // a little bigger than the chibi parts are drawn, so they read next to a 5-stud character
    const scale = (L.scale ?? 1) * (boss ? 1.5 : 1.4);
    body.scale.setScalar(scale);
    h *= scale;
    // HP bar over the head, turned to the camera each frame
    const hp = new THREE.Group(); hp.position.y = h + 0.8;
    const bg = new THREE.Mesh(BAR_BG, lib.get('#1b1b1b', { opacity: 0.7, noShadow: true }));
    bg.scale.set(boss ? 4 : 1.8, boss ? 0.36 : 0.24, 1); hp.add(bg);
    const fill = new THREE.Mesh(BAR_BG, lib.get(boss ? '#ff6b6b' : '#69db7c', { emissive: boss ? '#ff6b6b' : '#69db7c', ei: 0.6, noShadow: true }));
    fill.scale.set(bg.scale.x - 0.08, bg.scale.y - 0.08, 1); fill.position.z = 0.01; hp.add(fill);
    root.add(hp);
    const shield = new THREE.Mesh(BALL, lib.get('#4dd4ff', { emissive: '#4dd4ff', ei: 0.9, opacity: 0.25, noShadow: true }));
    shield.scale.setScalar(h * 0.6); shield.position.y = h * 0.5; shield.visible = false; shield.castShadow = false;
    root.add(shield);
    const ice = new THREE.Mesh(BOX, lib.get('#a5d8ff', { emissive: '#a5d8ff', ei: 0.5, opacity: 0.45, noShadow: true }));
    ice.scale.set(h * 0.6, h * 0.9, h * 0.6); ice.position.y = h * 0.45; ice.visible = false; ice.castShadow = false;
    root.add(ice);
    return { root, body, hp, fill, shield, ice, height: h, t: Math.random() * 6, actor: modelled?.actor ?? null };
}
