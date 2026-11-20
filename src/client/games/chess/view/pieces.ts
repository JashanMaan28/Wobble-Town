// Piece, perk, obstacle and marker models (CAG's Placeholders.cs, which by now loads the real models): team colours,
// the Gargoyle's stone and live looks, the hover outline and the rune tile markers.

import * as THREE from 'three';
import { Animations, godotify, godotOmni, instance, loadModel, loadTexture, playIdle, srgb, surfaces } from './assets';
import { OVERLAY } from './look';
import { matte } from './materials';
import { rotDeg } from './space';

export type SideName = 'White' | 'Black';
export type PerkName = 'ManaShrine' | 'HealingSpring' | 'Heartwood' | 'BountyNotice';

const IVORY = () => matte(0.86, 0.82, 0.72);
const OBSIDIAN = () => matte(0.14, 0.13, 0.16);

export const PIECE_IDS = ['acolyte', 'archer', 'bishop', 'dark_knight', 'dragon', 'executioner', 'gargoyle', 'iron_beast', 'king', 'knight',
    'pawn', 'queen', 'rook', 'shieldbearer', 'skeleton', 'warden', 'wraith'];

export const piecePath = (id: string) => `pieces/${id}/${id}.glb`;
export const perkId = (p: PerkName) => (p === 'ManaShrine' ? 'mana_shrine' : p === 'Heartwood' ? 'heartwood' : p === 'BountyNotice' ? 'bounty_notice' : 'healing_spring');

// ---------- tile markers: four emissive corner runes, one white mesh tinted per marker colour ----------

let runes: { geo: THREE.BufferGeometry; map: THREE.Texture | null } | null = null;

export async function loadRunes(): Promise<void> {
    if (runes) return;
    const g = await loadModel('props/tile_runes/tile_runes.glb');
    let mesh: THREE.Mesh | null = null;
    g?.scene.traverse((o) => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
    const m = mesh as THREE.Mesh | null;
    if (m) {
        const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
        geo.userData.cached = true;
        runes = { geo, map: (m.material as THREE.MeshStandardMaterial).map ?? (m.material as THREE.MeshStandardMaterial).emissiveMap };
    } else runes = { geo: new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2), map: null };
    runes.geo.userData.cached = true;
}

/** accent colours (docs/ART_STYLE.md): holy gold = selection, spectral blue = move, ember = capture */
export const MARKERS = {
    select: [1.0, 0.8, 0.3],
    move: [0.35, 0.65, 1.0],
    capture: [1.0, 0.35, 0.15],
    zoneFired: [0.9, 0.05, 0.05],
    mana: [0.35, 0.65, 1.0],
    heal: [1.0, 0.8, 0.3],
} as const;
export type MarkerKind = keyof typeof MARKERS;

const markerMats = new Map<MarkerKind, THREE.MeshBasicMaterial>();
/** runes: texture alpha carries the shape, and the colour is pushed past 1 so the stroke cores bloom */
export function markerMaterial(kind: MarkerKind, own = false): THREE.MeshBasicMaterial {
    if (!own) { const c = markerMats.get(kind); if (c) return c; }
    const [r, g, b] = MARKERS[kind];
    const m = new THREE.MeshBasicMaterial({
        color: runes?.map ? srgb(r * 1.5, g * 1.5, b * 1.5) : srgb(r, g, b), map: runes?.map ?? null,
        transparent: true, opacity: runes?.map ? 1 : 0.55, depthWrite: false, toneMapped: false,
    });
    if (!own) markerMats.set(kind, m);
    return m;
}

export function marker(material: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(runes!.geo, material);
    m.position.y = 0.01;
    m.layers.set(OVERLAY);
    m.renderOrder = 1;
    return m;
}

// ---------- pieces ----------

/** Base + model, turned so White faces the enemy (model front is +Z; White advances toward -Z). */
export function piece(id: string, side: SideName, g: THREE.Object3D | null, anims: Animations): THREE.Object3D {
    const root = new THREE.Group();
    root.rotation.y = side === 'White' ? Math.PI : 0;
    root.userData.id = id;
    if (g) {
        const team = side === 'White' ? IVORY() : OBSIDIAN();
        for (const s of surfaces(g)) if (s.name === 'team') s.mesh.material = team;
        playIdle(g, anims);
        root.add(g);
        if (surfaces(g).some((s) => s.name === 'live')) setStone(root, false);
    }
    return root;
}

/** load + build a piece view (models are cached after the first) */
export async function pieceView(id: string, side: SideName, anims: Animations): Promise<THREE.Object3D> {
    const g = await loadModel(piecePath(id));
    return piece(id, side, g ? instance(g, anims) : null, anims);
}

/** height of a piece view above its origin (its tallest point), cached */
export function topOf(view: THREE.Object3D): number {
    if (typeof view.userData.top === 'number') return view.userData.top;
    const saved = view.matrix.clone(), p = view.position.clone(), q = view.quaternion.clone(), s = view.scale.clone();
    view.position.set(0, 0, 0); view.scale.set(1, 1, 1);
    view.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(view, true);
    view.position.copy(p); view.quaternion.copy(q); view.scale.copy(s); view.matrix.copy(saved);
    view.updateMatrixWorld(true);
    const top = Math.max(0.5, box.isEmpty() ? 0.5 : box.max.y - (view.parent ? 0 : 0));
    view.userData.top = top;
    return top;
}

// ---------- overlays: Godot's MaterialOverlay (stone skin, hover outline), as a second mesh per mesh ----------

function setOverlay(view: THREE.Object3D, material: THREE.Material | null): void {
    const meshes: THREE.Mesh[] = [];
    view.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.userData.isOverlay) meshes.push(o as THREE.Mesh); });
    for (const m of meshes) {
        let ov = m.userData.overlay as THREE.Mesh | undefined;
        if (!material) { if (ov) { m.remove(ov); m.userData.overlay = undefined; } continue; }
        if (!ov) {
            ov = new THREE.Mesh(m.geometry, material);
            ov.userData.isOverlay = true;
            ov.castShadow = false;
            ov.receiveShadow = false;
            m.add(ov);
            m.userData.overlay = ov;
        }
        ov.material = material;
        ov.layers.set(material.transparent ? OVERLAY : 0);
    }
}

const STONE_SKIN = godotify(new THREE.MeshStandardMaterial({ color: srgb(0.45, 0.44, 0.42), opacity: 0.75, transparent: true, roughness: 1, depthWrite: false }));
const LIVE_ACCENT = () => matte(0.55, 0.72, 0.25);
const EYE_GLOW = new THREE.MeshBasicMaterial({ color: srgb(1, 0.85, 0.15) });
let liveAtlas: Promise<THREE.MeshStandardMaterial> | null = null;

/** Gargoyle's stone skin. Two-state models switch look (stone = their own materials); others get a grey overlay. */
export async function setStone(view: THREE.Object3D, stone: boolean): Promise<void> {
    const all = surfaces(view);
    if (!all.some((s) => s.name === 'live')) {
        view.userData.stoneOverlay = stone;
        if (view.userData.highlighted) return;
        setOverlay(view, stone ? STONE_SKIN : null);
        return;
    }
    const id = view.userData.id as string;
    liveAtlas ??= loadTexture(`pieces/${id}/${id}_live.png`).then((t) => {
        const tex = t.clone();
        tex.flipY = false; // glTF atlases are not flipped
        tex.needsUpdate = true;
        return godotify(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, metalness: 0 }));
    });
    const body = await liveAtlas;
    for (const s of all) {
        if ((s.mesh.userData.node as string).endsWith('_mesh')) continue; // the stone plinth never changes
        s.mesh.userData.stoneMat ??= s.mesh.material;
        const live = s.name === 'palette' ? body : s.name === 'live' ? LIVE_ACCENT() : s.name === 'eyes' ? EYE_GLOW : null;
        if (live) s.mesh.material = stone ? s.mesh.userData.stoneMat as THREE.Material : live;
    }
    const old = view.getObjectByName('LiveGlow');
    if (old) old.removeFromParent();
    if (!stone) {
        const l = godotOmni(srgb(1, 0.85, 0.2), 1.4, 0.7, 1);
        l.name = 'LiveGlow';
        l.position.set(0, 0.74, 0.36);
        view.add(l);
    }
}

// hover outline: a shell pushed out from the piece's middle by vertex position, back faces only, unshaded, a little HDR
const OUTLINE = new THREE.ShaderMaterial({
    uniforms: { center: { value: new THREE.Vector3() }, width: { value: 0.035 }, color: { value: srgb(1, 0.8, 0.35) }, energy: { value: 1.6 } },
    vertexShader: /* glsl */ `
        uniform vec3 center; uniform float width;
        #include <common>
        void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vec3 d = w.xyz - center; d.y *= 0.5;
            w.xyz += normalize(d) * width;
            gl_Position = projectionMatrix * viewMatrix * w;
        }`,
    fragmentShader: /* glsl */ `
        uniform vec3 color; uniform float energy;
        void main() { gl_FragColor = vec4(color * energy, 1.0); }`,
    side: THREE.BackSide,
});
const OWN_GLOW = srgb(1, 0.8, 0.35);
const ENEMY_GLOW = srgb(1, 0.4, 0.18);
let highlighted: THREE.Object3D | null = null;

/** outline one piece (null clears); the stone overlay comes back afterwards */
export function highlight(view: THREE.Object3D | null, own: boolean): void {
    if (highlighted && view !== highlighted) {
        highlighted.userData.highlighted = false;
        setOverlay(highlighted, highlighted.userData.stoneOverlay ? STONE_SKIN : null);
        highlighted = null;
    }
    if (!view) return;
    (OUTLINE.uniforms.color.value as THREE.Color).copy(own ? OWN_GLOW : ENEMY_GLOW);
    view.getWorldPosition(OUTLINE.uniforms.center.value as THREE.Vector3);
    (OUTLINE.uniforms.center.value as THREE.Vector3).y += topOf(view) * 0.5;
    if (view === highlighted) return;
    view.userData.highlighted = true;
    setOverlay(view, OUTLINE);
    highlighted = view;
}

// ---------- obstacles and perks ----------

export async function obstacle(id: string, seed: number, anims: Animations): Promise<THREE.Object3D> {
    const g = await loadModel(`obstacles/${id}/${id}.glb`);
    const model = g ? instance(g, anims) : new THREE.Group();
    rotDeg(model, 0, (seed * 67) % 360, 0);
    return model;
}

export async function perk(p: PerkName, anims: Animations): Promise<THREE.Object3D> {
    const id = perkId(p);
    const g = await loadModel(`perks/${id}/${id}.glb`);
    const model = g ? instance(g, anims) : new THREE.Group();
    playIdle(model, anims);
    return model;
}
