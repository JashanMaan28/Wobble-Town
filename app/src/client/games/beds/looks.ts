// How things look, as in the old game: the items you hold, the beds, the generators and their floating piles,
// the shopkeepers, armour over a character, name tags with a health bar, arrows, fireballs, pearls and TNT.
// Everything except characters is built in blocks (it goes in the world group, which is scaled by BS).

import * as THREE from 'three';
import { Character } from '../../engine/character';
import { World } from '../../engine/world';
import { fixAvatar, randomAvatar, type AvatarConfig, type AvatarMesh } from '../../engine/avatar';
import { ARMOR_COL, AXE_COL, B, BLOCKS, BS, HP, RES, TEAMS, TIER_COL, TOOL_COL, Y0, blockFor, isBlockItem, type Res } from './constants';
import { cellOf } from './grid';
import { cubeGeo } from './mesher';
import type { Ent, Gen, Proj, Team } from './game';
import type { Item } from './rules';

const L = (c: string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });

export function disposeGroup(g: THREE.Object3D | null, keep?: THREE.Texture): void {
    if (!g) return;
    g.removeFromParent();
    g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const ms = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
        for (const x of ms) { const mm = x as THREE.MeshBasicMaterial; if (mm.map && mm.map !== keep) mm.map.dispose(); x.dispose(); }
    });
}

/** a block the size of an item, in its atlas look */
export function blockMesh(atlas: THREE.Texture, id: number, size = 1): THREE.Mesh {
    const Bd = BLOCKS[id]!;
    return new THREE.Mesh(cubeGeo(Bd.tex[1], size), new THREE.MeshLambertMaterial({ map: atlas, color: Bd.tint || '#ffffff', transparent: !!Bd.glass }));
}

export interface ItemLook { key: Item; sword: number; pick: number; axe: number; team: number }
export const itemKey = (e: { held: Item; inv: { sword: number; pick: number; axe: number }; team: number }): string =>
    e.held + ':' + (e.held === 'sword' ? e.inv.sword : e.held === 'pick' ? e.inv.pick : e.held === 'axe' ? e.inv.axe : e.held === 'wool' ? e.team : '');

/** the item you hold, about one block long, handle at the origin pointing up (+y) */
export function itemMesh(atlas: THREE.Texture, k: Item, e: { inv: { sword: number; pick: number; axe: number }; team: number }): THREE.Group {
    const g = new THREE.Group();
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, rz = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.rotation.z = rz; g.add(b); return b; };
    const wood = L('#7a5530');
    switch (k) {
        case 'sword': { const c = TIER_COL[e.inv.sword]!; box(0.09, 0.28, 0.09, wood, 0, 0.1, 0); box(0.32, 0.07, 0.12, L('#3b3b44'), 0, 0.27, 0); box(0.12, 0.72, 0.05, L(c, { emissive: e.inv.sword === 3 ? '#0d5559' : '#000000' }), 0, 0.66, 0); box(0.06, 0.1, 0.05, L(c), 0, 1.06, 0); break; }
        case 'stick': box(0.09, 0.95, 0.09, L('#b5803f', { emissive: '#4a2a00' }), 0, 0.42, 0); box(0.16, 0.16, 0.16, L('#ff8a3d', { emissive: '#7a2800' }), 0, 0.95, 0); break;
        case 'pick': { const c = TOOL_COL[Math.max(1, e.inv.pick)]!; box(0.08, 0.95, 0.08, wood, 0, 0.42, 0); box(0.7, 0.12, 0.12, L(c), 0, 0.88, 0); box(0.12, 0.12, 0.12, L(c), -0.36, 0.8, 0); box(0.12, 0.12, 0.12, L(c), 0.36, 0.8, 0); break; }
        case 'axe': { const c = AXE_COL[Math.max(1, e.inv.axe)]!; box(0.08, 0.95, 0.08, wood, 0, 0.42, 0); box(0.36, 0.34, 0.08, L(c), 0.18, 0.78, 0); break; }
        case 'shears': box(0.08, 0.5, 0.06, L('#d9dde2'), -0.05, 0.4, 0, 0.18); box(0.08, 0.5, 0.06, L('#d9dde2'), 0.05, 0.4, 0, -0.18); box(0.22, 0.12, 0.08, L('#c0392b'), 0, 0.1, 0); break;
        case 'bow': {
            const t = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.045, 6, 16, Math.PI), wood); t.rotation.z = -Math.PI / 2; t.position.set(-0.05, 0.5, 0); g.add(t);
            g.userData.string = box(0.015, 1.0, 0.015, L('#eeeeee'), 0.0, 0.5, 0);
            break;
        }
        case 'fireball': { const s = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), L('#ff7b1a', { emissive: '#ff4d00', emissiveIntensity: 0.8 })); s.position.y = 0.25; g.add(s); break; }
        case 'tnt': box(0.42, 0.42, 0.42, L('#d63031'), 0, 0.25, 0); box(0.44, 0.14, 0.44, L('#f5f5f5'), 0, 0.25, 0); break;
        case 'apple': { const s = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), L('#ffd23f', { emissive: '#7a5a00', emissiveIntensity: 0.5 })); s.position.y = 0.22; g.add(s); box(0.03, 0.12, 0.03, wood, 0, 0.46, 0); break; }
        case 'pearl': { const s = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), L('#1abc9c', { emissive: '#0b4f43', emissiveIntensity: 0.8 })); s.position.y = 0.2; g.add(s); break; }
        default: if (isBlockItem(k)) { const b = blockMesh(atlas, blockFor(k, e.team), 0.42); b.position.y = 0.25; g.add(b); }
    }
    return g;
}

// ---------- beds ----------
export function bedMesh(T: Team): THREE.Group {
    const g = new THREE.Group();
    const [i1, , k1] = cellOf(T.bed[0]), [i2, , k2] = cellOf(T.bed[1]);
    const cx = (i1 + i2) / 2 + 0.5, cz = (k1 + k2) / 2 + 0.5, along = i1 !== i2;
    g.position.set(cx, Y0, cz); if (along) g.rotation.y = Math.PI / 2;
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; b.receiveShadow = true; g.add(b); return b; };
    const wood = L('#8a5a2b');
    for (const sx of [-0.42, 0.42]) for (const sz of [-0.92, 0.92]) box(0.14, 0.2, 0.14, wood, sx, 0.1, sz);
    box(0.98, 0.14, 1.98, wood, 0, 0.24, 0);
    box(0.96, 0.24, 1.96, L(T.col), 0, 0.42, 0);
    // the end nearest the spawn gets the pillow (the bed's second cell is further from the middle)
    const pz = (along ? (i2 - i1) : (k2 - k1)) > 0 ? 0.62 : -0.62;
    box(0.8, 0.12, 0.5, L('#ffffff'), 0, 0.58, pz);
    box(0.98, 0.04, 1.3, L(TEAMS[T.t]!.dark), 0, 0.555, -pz * 0.5);
    return g;
}

// ---------- labels ----------
export interface Label { spr: THREE.Sprite; redraw: (...a: (string | number)[]) => void }
export function label(w: number, h: number, sx: number, sy: number, draw: (g: CanvasRenderingContext2D, w: number, h: number, ...a: (string | number)[]) => void): Label {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    spr.scale.set(sx, sy, 1);
    const redraw = (...a: (string | number)[]) => { const g = cv.getContext('2d'); if (!g) return; g.clearRect(0, 0, w, h); draw(g, w, h, ...a); tex.needsUpdate = true; };
    redraw();
    return { spr, redraw };
}
const FONT = '"Fredoka", "Segoe UI", Arial, sans-serif';

/** a name over someone's head, in their team colour, with a health bar */
export function nameTag(): Label {
    return label(256, 72, 4.8, 1.35, (g, w, _h, name, hp, col) => {
        g.font = `800 30px ${FONT}`; g.textAlign = 'center'; g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.7)';
        g.strokeText(String(name ?? ''), w / 2, 30); g.fillStyle = String(col || '#fff'); g.fillText(String(name ?? ''), w / 2, 30);
        g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(w / 2 - 60, 46, 120, 14);
        const k = Math.max(0, Math.min(1, Number(hp || 0) / HP)); g.fillStyle = k > 0.5 ? '#5bd75b' : k > 0.25 ? '#ffd23f' : '#ff5a5a'; g.fillRect(w / 2 - 58, 48, 116 * k, 10);
    });
}

// ---------- generators: the pile of what they've made floats over the pad ----------
export interface GenLook { grp: THREE.Group; items: Partial<Record<Res, THREE.Mesh[]>>; big: THREE.Mesh | null; lab: Label | null; labKey: string }
export function genLook(G: Gen, atlas: THREE.Texture): GenLook {
    const grp = new THREE.Group(); grp.position.set(G.x, G.y, G.z);
    const V: GenLook = { grp, items: {}, big: null, lab: null, labKey: '' };
    for (const r of G.kinds) {
        const a: THREE.Mesh[] = [];
        const mat = new THREE.MeshLambertMaterial({ map: atlas, emissive: RES[r].col, emissiveIntensity: 0.25 }), geo = cubeGeo(RES[r].tile, 0.26);
        for (let n = 0; n < 6; n++) { const m = new THREE.Mesh(geo, mat); m.visible = false; grp.add(m); a.push(m); }
        V.items[r] = a;
    }
    if (G.kind === 'dia' || G.kind === 'em') {
        const big = new THREE.Mesh(cubeGeo(G.kind === 'dia' ? 15 : 16, 0.8), new THREE.MeshLambertMaterial({ map: atlas, emissive: RES[G.kind].col, emissiveIntensity: 0.35 }));
        big.position.y = 3.2; grp.add(big); V.big = big;
        const col = RES[G.kind].col;
        V.lab = label(256, 96, 2.6, 0.98, (g, w, _h, txt, sub) => {
            g.font = `800 34px ${FONT}`; g.textAlign = 'center'; g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.75)';
            g.fillStyle = col; g.strokeText(String(txt ?? ''), w / 2, 38); g.fillText(String(txt ?? ''), w / 2, 38);
            g.font = `700 28px ${FONT}`; g.fillStyle = '#ffffff'; g.strokeText(String(sub ?? ''), w / 2, 80); g.fillText(String(sub ?? ''), w / 2, 80);
        });
        V.lab.spr.position.y = 4.6; grp.add(V.lab.spr);
    }
    return V;
}
export function animGen(G: Gen, V: GenLook, t: number): void {
    G.kinds.forEach((r, ri) => {
        const n = G.r[r] || 0, a = V.items[r]!;
        for (let q = 0; q < a.length; q++) {
            const m = a[q]!; m.visible = q < n; if (!m.visible) continue;
            const ang = t * 1.6 + q * 1.05 + ri * 0.5, rr = q === 0 ? 0 : 0.28;
            m.position.set(Math.cos(ang) * rr + (ri ? 0.35 : 0) * (G.kinds.length > 1 ? 1 : 0), 0.35 + q * 0.05 + Math.sin(t * 3 + q) * 0.06, Math.sin(ang) * rr);
            m.rotation.set(t, t * 1.3 + q, 0);
        }
    });
    if (V.big) { V.big.rotation.y = t * 1.2; V.big.position.y = 3.2 + Math.sin(t * 1.5) * 0.15; }
}
export function disposeGen(V: GenLook): void {
    const seen = new Set<object>();
    V.grp.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry && !seen.has(m.geometry)) { seen.add(m.geometry); m.geometry.dispose(); } const mm = m.material as THREE.Material | undefined; if (mm && !seen.has(mm)) { seen.add(mm); if ((mm as THREE.SpriteMaterial).map && o instanceof THREE.Sprite) (mm as THREE.SpriteMaterial).map!.dispose(); mm.dispose(); } });
    V.grp.removeFromParent();
}

// ---------- shopkeepers ----------
const NO_WORLD = new World();
export function shopkeeper(parent: THREE.Object3D, pos: { x: number; y: number; z: number }, name: string, seed: string, T: Team): Character {
    const av = fixAvatar(randomAvatar(seed)); av.name = name; av.hat = name === 'ITEM SHOP' ? 'cap' : 'wizard'; av.hatColor = T.col;
    const ch = new Character({ parent, world: NO_WORLD, avatar: av, name, tagColor: '#ffd23f' });
    ch.place(pos.x * BS, pos.y * BS, pos.z * BS, Math.atan2(T.center.x - pos.x, T.center.z - pos.z));
    ch.snap();
    return ch;
}
export const charWorld = NO_WORLD;

// ---------- armour ----------
/** armour pieces over the torso and legs, coloured by tier (leather takes your team colour) */
export function dressArmor(av: AvatarMesh, armor: number, team: number): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    const col = armor ? ARMOR_COL[armor]! : TEAMS[team]!.col;
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, y: number) => {
        const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: col, emissive: armor === 3 ? '#0b4447' : '#000000' }));
        m.position.y = y; m.castShadow = true; parent.add(m); out.push(m);
    };
    const torso = av.torso; if (!torso.geometry.boundingBox) torso.geometry.computeBoundingBox();
    const ts = new THREE.Vector3(); torso.geometry.boundingBox!.getSize(ts);
    add(av.body, new THREE.BoxGeometry(ts.x * 1.08, ts.y * 0.9, ts.z * 1.18), torso.position.y + 0.08);
    for (const leg of [av.legL, av.legR]) {
        const lm = leg.children[0] as THREE.Mesh | undefined; if (!lm?.geometry) continue;
        if (!lm.geometry.boundingBox) lm.geometry.computeBoundingBox();
        const s = new THREE.Vector3(); lm.geometry.boundingBox!.getSize(s);
        add(leg, new THREE.BoxGeometry(s.x * 1.12, s.y * 0.42, s.z * 1.12), lm.position.y - s.y * 0.3);
    }
    return out;
}

// ---------- flying things ----------
export function projMesh(P: Proj): THREE.Mesh {
    if (P.kind === 'arrow') return new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.7), L('#d9c7a0'));
    if (P.kind === 'fire') return new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), L('#ff7b1a', { emissive: '#ff4d00', emissiveIntensity: 1 }));
    return new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), L('#1abc9c', { emissive: '#0b4f43', emissiveIntensity: 0.8 }));
}
export function tntMesh(): { g: THREE.Group; body: THREE.MeshLambertMaterial } {
    const g = new THREE.Group(), body = L('#d63031');
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.96, 0.96), body); a.position.y = 0.48; g.add(a);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.34, 0.98), L('#f5f5f5')); b.position.y = 0.48; g.add(b);
    return { g, body };
}

/** the avatar a character wears (people: theirs; bots: from the roster) */
export function avatarFor(cfg: AvatarConfig | null, name: string): AvatarConfig { const av = fixAvatar(cfg ?? randomAvatar(name)); av.name = name; return av; }
export type { Ent };
export { B };
