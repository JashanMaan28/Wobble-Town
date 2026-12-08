// Unit and enemy models: blocky little figures in the Wobble style, built from boxes from their look data
// (UnitDef.look, EnemyDef.look), or, for a unit whose look names a model, drawn from its file (see "modelled
// units" below). Geometry is shared; materials come from the scene's MaterialLib.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { MaterialLib } from '../../../engine';
import type { EnemyDef, Rarity, UnitDef } from '../core/defs';
import { Actor, clipsByActor, restPose, type ActorClips, type UnitClip, type UnitState } from './anim';
import { buildMechanicViews } from './mechanics';

export const RARITY_COL: Record<Rarity, string> = { rare: '#4dabf7', epic: '#b06cff', legendary: '#ffc23d', mythic: '#ff4f8b' };
const SKIN = '#f3cba5';
export const EYE = '#1f1a24';

/** one shared unit box, scaled per part */
const BOX = new THREE.BoxGeometry(1, 1, 1);
const DISC = new THREE.CylinderGeometry(1, 1, 0.2, 24);
export const BOX_GEO = BOX;
export const BALL = new THREE.SphereGeometry(1, 14, 10);
const RING = new THREE.RingGeometry(0.97, 1, 64);
const HALO = new THREE.TorusGeometry(0.6, 0.08, 6, 20);

export function part(lib: MaterialLib, parent: THREE.Object3D, col: string, w: number, h: number, d: number, x: number, y: number, z: number, o?: { emissive?: string; ei?: number; opacity?: number }): THREE.Mesh {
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
    /** the unit's first companion (a modelled file's other character, or a box fighter a mechanic built; boxes keep
     *  their resting position in userData.base; modelled ones are turned by userData.turn) */
    fighter: THREE.Group | null;
    /** what each mechanic's view (view/mechanics.ts) keeps on the model, by mechanic key */
    mech: Record<string, unknown>;
    /** the looping state it is in (unitView.ts) */
    state: string;
    /** the level it was last drawn at */
    level: number;
    /** built from boxes while the unit's modelled art was still loading: rebuild it once `unitArtLoaded(id)` */
    pending: boolean;
    /** its animated characters, by actor name (modelled units only; see anim.ts and `playClip`) */
    anims: Map<string, Actor>;
    /** modelled parts shown only at some levels: a node named `<name>_lv<a>to<b>` shows at levels a..b */
    leveled?: { node: THREE.Object3D; name: string; from: number; to: number }[];
    /** the unit was built from its file */
    modelled: boolean;
}

// ---------- modelled units ----------
// A unit whose look names a model (UnitLook.model) is drawn from that file in public/defense/units/ instead of
// boxes; art/blender/units/ builds them (run.py, with rig.py's conventions). Files are Draco-compressed (the
// decoder is public/draco/). Nodes are in studs inside the unit's root (Y up, facing +Z) and found by name (see
// artUnit): the body is the node named after the unit, other top-level nodes with clips are companions, , `<name>_lv<a>to<b>` nodes show
// only at those levels (setLevelParts), and mechanics' views find their own nodes (a stash tree's `_fruit<i>`
// empties: view/mechanics.ts). Characters are rigged R6-style with clips "<actor>.<clip>" (anim.ts plays them). Every material is a
// flat colour, swapped for the scene's shared MaterialLib material of that colour.

const art = new Map<string, { scene: THREE.Object3D; clips: ActorClips }>();
let loader: GLTFLoader | null = null;
const artLoads = new Map<string, Promise<void>>();
const artFailed = new Set<string>();

/** load a unit's modelled art (once, if its look names a model); resolves when it is in, or when it failed and
 *  the unit stays boxes */
export function loadUnitArt(def: UnitDef): Promise<void> {
    const id = def.id, file = def.look.model;
    if (!file) return Promise.resolve();
    let p = artLoads.get(id);
    if (!p) {
        loader ??= new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath(import.meta.env.BASE_URL + 'draco/'));
        p = loader.loadAsync(`${import.meta.env.BASE_URL}defense/units/${file}`)
            .then((g) => {
                restPose(g.scene);
                const rest = (a: string): THREE.Vector3 | null => g.scene.getObjectByName(a)?.position.clone() ?? null;
                art.set(id, { scene: g.scene, clips: clipsByActor(g.animations, rest) });
            })
            .catch((err: unknown) => {   // it stays boxes
                artFailed.add(id);
                console.warn(`defense: could not load ${file} for ${id}; drawing it from boxes`, err);
            });
        artLoads.set(id, p);
    }
    return p;
}

/** load the art of every unit that has some */
export function loadAllUnitArt(defs: Iterable<UnitDef>): Promise<void> {
    return Promise.all([...defs].map(loadUnitArt)).then(() => undefined);
}

/** true when the unit has art and it has loaded */
export const unitArtLoaded = (id: string): boolean => art.has(id);

/** a copy of a node of a unit's art, its materials swapped for the scene's shared ones */
function artNode(lib: MaterialLib, id: string, name: string): THREE.Object3D | null {
    const src = art.get(id)?.scene.getObjectByName(name);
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

/** a level part: a node named `<name>_lv<from>to<to>` */
export interface LevelPart { name: string; from: number; to: number }

/**
 * Which level parts show at `level`: those whose range covers it. Past `top`, the unit's last regular level (an
 * awakened unit at 7, in a file made for 0..6), a name with no part for the level keeps the part that covers `top`
 * on, so the unit keeps its top look. Otherwise a part shows only in its own range: `x_lv0to2` is gone from 3.
 */
export function levelPartsShown(parts: readonly LevelPart[], level: number, top = 6): boolean[] {
    const covered = new Set(parts.filter((p) => level >= p.from && level <= p.to).map((p) => p.name));
    return parts.map((p) => {
        if (level >= p.from && level <= p.to) return true;
        return level > top && !covered.has(p.name) && top >= p.from && top <= p.to;
    });
}

/** `<name>_lv<a>to<b>`, levels 0..7. A name that ends like one but isn't is warned about: Blender's `.001` comes
 *  through the loader glued to the number (`_lv3to6001`) */
const LEVELED_STRICT = /^(.+)_lv([0-7])to([0-7])$/;

/** Show the parts of a modelled unit meant for its level (`levelPartsShown`): an outfit that changes as it is
 *  upgraded, a tree that grows. */
export function setLevelParts(m: UnitModel, level: number, top = 6): void {
    if (!m.leveled) {
        m.leveled = [];
        m.root.traverse((o) => {
            const r = LEVELED_STRICT.exec(o.name);
            if (r && Number(r[2]) <= Number(r[3])) m.leveled!.push({ node: o, name: r[1]!, from: Number(r[2]), to: Number(r[3]) });
            else if (/_lv\d+to\d+$/.test(o.name)) console.warn(`defense: "${o.name}" looks like a level part but isn't <name>_lv<a>to<b> (levels 0..7); it shows at every level`);
        });
    }
    const shown = levelPartsShown(m.leveled, level, top);
    m.leveled.forEach((p, i) => { p.node.visible = shown[i]!; });
}

/**
 * A unit drawn from its file, by node name: the node named after the unit is its body (it turns to the target);
 * any other top-level node with clips is a companion that stands at its own spot and turns where it stands
 * (the first is the unit's `fighter`); anything else is scenery (a stash tree), shown by level if its name says
 * (`_lv<a>to<b>`). Null if the file has no body node.
 */
function artUnit(lib: MaterialLib, def: UnitDef, root: THREE.Group, body: THREE.Group, arm: THREE.Group): Pick<UnitModel, 'fighter' | 'anims'> & { top: number } | null {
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
    let fighter: THREE.Group | null = null;
    for (const src of a.scene.children) {
        if (src.name === def.id) continue;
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
    return { fighter, anims, top };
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
            const m: UnitModel = { root, body, arm, range, pips, swing: 0, fighter: a.fighter, anims: a.anims, pending: false, mech: {}, state: 'idle', level: -1, modelled: true };
            buildMechanicViews(lib, m, def);
            return m;
        }
    }
    // legs, body, head, hair, eyes
    part(lib, body, L.col2, 0.42, 0.9, 0.45, -0.25, 0.65, 0);
    part(lib, body, L.col2, 0.42, 0.9, 0.45, 0.25, 0.65, 0);
    part(lib, body, L.col, 1.15, 1.1, 0.7, 0, 1.65, 0);
    part(lib, body, L.col2, 1.2, 0.18, 0.75, 0, 1.2, 0);
    part(lib, body, SKIN, 1.05, 1, 0.95, 0, 2.7, 0);
    part(lib, body, L.hair, 1.15, 0.4, 1.05, 0, 3.25, -0.05);
    part(lib, body, L.hair, 1.15, 0.75, 0.3, 0, 2.9, -0.45);
    part(lib, body, EYE, 0.16, 0.22, 0.05, -0.22, 2.72, 0.48);
    part(lib, body, EYE, 0.16, 0.22, 0.05, 0.22, 2.72, 0.48);
    part(lib, body, SKIN, 0.32, 0.8, 0.32, -0.75, 1.65, 0);
    // the weapon arm
    arm.position.set(0.75, 2.05, 0);
    body.add(arm);
    part(lib, arm, SKIN, 0.32, 0.8, 0.32, 0, -0.35, 0);
    weapon(lib, arm, L.weapon ?? 'fists', L.col2, L.aura ?? L.col);
    if (L.aura) {
        const glow = new THREE.Mesh(BALL, lib.get(L.aura, { emissive: L.aura, ei: 1.2, opacity: 0.18, noShadow: true }));
        glow.scale.setScalar(2.1); glow.position.y = 1.9; glow.castShadow = false;
        root.add(glow);
    }
    const m: UnitModel = {
        root, body, arm, range, pips, swing: 0, fighter: null, anims: new Map(), mech: {}, state: 'idle', level: -1, modelled: false,
        pending: !!L.model && !unitArtLoaded(def.id) && !artFailed.has(def.id),
    };
    buildMechanicViews(lib, m, def);
    return m;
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

function weapon(lib: MaterialLib, arm: THREE.Group, kind: NonNullable<UnitDef['look']['weapon']>, col: string, glow: string): void {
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
        case 'scythe': g('#343a40', 0.14, 2.8, 0.14, 0, 0, 0.3); g(glow, 0.12, 0.3, 1.6, 0, 1.3, 0.95, true); break;
    }
}

export interface EnemyModel {
    root: THREE.Group;
    body: THREE.Group;
    hp: THREE.Group;
    fill: THREE.Mesh;
    shield: THREE.Mesh;
    /** tinted when frozen or stunned */
    ice: THREE.Mesh;
    height: number;
    t: number;
}

const BAR_BG = new THREE.PlaneGeometry(1, 1);

/** an enemy, built by body kind */
export function enemyModel(lib: MaterialLib, def: EnemyDef, boss: boolean): EnemyModel {
    const L = def.look, root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    const P = (c: string, w: number, h: number, d: number, x: number, y: number, z: number, e = false) => part(lib, body, c, w, h, d, x, y, z, e ? { emissive: c, ei: 0.7 } : undefined);
    const eyes = (y: number, z: number, gap = 0.22, col = '#ffffff') => { P(col, 0.18, 0.18, 0.05, -gap, y, z, true); P(col, 0.18, 0.18, 0.05, gap, y, z, true); };
    let h = 2.6;
    switch (L.body) {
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
    return { root, body, hp, fill, shield, ice, height: h, t: Math.random() * 6 };
}
