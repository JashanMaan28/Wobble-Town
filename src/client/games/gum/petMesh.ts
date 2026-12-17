// A pet in the world, floating along behind its owner. World 1's are small blocky creatures made of a few boxes;
// World 2's and 3's are modelled in Sculta (models.ts), drawn as boxes too until their models have loaded.
//
// Its variant shows on it, cheaply (its own copies of its materials, a ring, a few points of light; no post effects):
//   shiny    a warm golden glow and a golden halo
//   rainbow  its colours wash through the rainbow, a halo that does too, and sparkles circling it
//   cosmic   gone dark as the night sky and glowing violet, in a faint violet aura, two crossed rings, stars round it
// animatePet moves all that on; PetTrail calls it, and so does the hatch show.
import * as THREE from 'three';
import { canvasTex } from '../../engine/textures';
import { gumModelsVersion, placeModel } from './models';
import { petById, rank, readCode, type Pet, type Variant } from './pets';
import { animateCyber, cyberPet, cyberTrim, repaint } from './cyberMesh';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const RING = new THREE.TorusGeometry(1.1, 0.13, 6, 20);
const AURA = new THREE.SphereGeometry(1.75, 16, 12);
const hsl = new THREE.Color();

/** a soft round dot, for sparkles and stars (one for every pet; made the first time it's wanted) */
let dotTex: THREE.Texture | null = null;
const dot = (): THREE.Texture | null => {
    if (dotTex || typeof document === 'undefined') return dotTex;
    dotTex = canvasTex(32, 32, (g, w, h) => {
        const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,0.8)'); r.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = r; g.fillRect(0, 0, w, h);
    }, false);
    return dotTex;
};

/** a pet's own materials, each with the colours it started with (so a rainbow can wash over them, and back) */
interface Tinted { m: THREE.MeshStandardMaterial; col: THREE.Color; em: THREE.Color }
const tinted = (g: THREE.Group): Tinted[] => (g.userData.tint ??= []) as Tinted[];

/** the looks from cosmic up: what the body is washed toward and how far, its glow, its rings, aura and the lights round it */
interface High { wash: string; k: number; em: string; ei: number; metal: number; halo: string; halo2: string; aura: string; auraOp: number; sp: [string, string]; n: number; size: number }
const HIGH: Partial<Record<Variant, High>> = {
    3: { wash: '#140f3a', k: 0.72, em: '#7a4dff', ei: 0.45, metal: 0.35, halo: '#b197fc', halo2: '#5c3dff', aura: '#6a3cff', auraOp: 0.16, sp: ['#ffffff', '#b197fc'], n: 26, size: 0.38 },
    // void: near black, with a magenta glow that breathes, and red-violet embers
    4: { wash: '#12000b', k: 0.8, em: '#c2255c', ei: 0.55, metal: 0.4, halo: '#ff4d8d', halo2: '#862e9c', aura: '#c2255c', auraOp: 0.22, sp: ['#ff4d8d', '#be4bdb'], n: 30, size: 0.42 },
    // celestial: pale and icy, ringed twice in light blue, with white stars
    5: { wash: '#e7f5ff', k: 0.5, em: '#4dd4ff', ei: 0.6, metal: 0.5, halo: '#e3fafc', halo2: '#4dd4ff', aura: '#74c0fc', auraOp: 0.2, sp: ['#ffffff', '#4dd4ff'], n: 36, size: 0.42 },
    // divine: gold all over, a crown of light, and a golden shower round it
    6: { wash: '#ffd43b', k: 0.55, em: '#ffc300', ei: 0.75, metal: 0.65, halo: '#ffe066', halo2: '#fff3bf', aura: '#ffd43b', auraOp: 0.24, sp: ['#fff9db', '#ffd43b'], n: 44, size: 0.46 },
};

/** paint a pet's materials for its variant, once (the moving part is in animatePet) */
function paint(g: THREE.Group, v: Variant): void {
    const H = HIGH[v];
    for (const t of tinted(g)) {
        const m = t.m;
        if (v === 1) { m.emissive.copy(t.em).lerp(hsl.set('#fff3a8'), 0.6); m.emissiveIntensity = Math.max(m.emissiveIntensity, 0.55); }
        else if (H) { m.color.copy(t.col).lerp(hsl.set(H.wash), H.k); m.emissive.set(H.em); m.emissiveIntensity = H.ei; m.metalness = Math.max(m.metalness, H.metal); m.roughness = Math.min(m.roughness, 0.35); }
    }
}

/** a World 2 pet from its model: variants and the rarest glow (on their own copies of the materials) */
function modelled(p: Pet, v: Variant): THREE.Group | null {
    const g = placeModel(p.id);
    if (!g) return null;
    const glow = v ? 0.55 : rank(p.rarity) >= 5 ? 0.25 : 0, mats: THREE.Material[] = [];
    if (glow) {
        const copies = new Map<THREE.Material, THREE.Material>();
        g.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || Array.isArray(m.material)) return;
            let c = copies.get(m.material);
            if (!c) {
                c = m.material.clone();
                const sm = c as THREE.MeshStandardMaterial;
                if (sm.emissive) {
                    if (!v) { sm.emissive.lerp(sm.color, 0.6); sm.emissiveIntensity = Math.max(sm.emissiveIntensity, glow); }
                    else tinted(g).push({ m: sm, col: sm.color.clone(), em: sm.emissive.clone() });
                }
                copies.set(m.material, c); mats.push(c);
            }
            m.material = c;
        });
    }
    g.userData.mats = mats;
    return g;
}

/** build one pet (about 2 studs across) in its variant. Its materials are its own: dispose with freePet. */
export function makePet(p: Pet, v: Variant = 0): THREE.Group {
    // the premium eggs' own looks (cyberMesh.ts)
    const mats0: THREE.Material[] = [], geos0: THREE.BufferGeometry[] = [];
    const cy = cyberPet(p, mats0, geos0);
    if (cy) {
        cy.userData.mats = mats0; cy.userData.geos = geos0;
        if (v) for (const m of mats0) if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) { const sm = m as THREE.MeshStandardMaterial; tinted(cy).push({ m: sm, col: sm.color.clone(), em: sm.emissive.clone() }); }
        dressUp(cy, v);
        return cy;
    }
    // a premium pet that wears a World 2 pet's model, repainted
    if (p.base) {
        const m = placeModel(p.base);
        if (m) {
            const mats: THREE.Material[] = [];
            repaint(m, p, mats);
            if (v) for (const mm of mats) { const sm = mm as THREE.MeshStandardMaterial; if (sm.emissive) tinted(m).push({ m: sm, col: sm.color.clone(), em: sm.emissive.clone() }); }
            cyberTrim(m, mats);
            m.userData.mats = mats;
            dressUp(m, v);
            return m;
        }
    }
    const made = p.world >= 2 && !p.premium ? modelled(p, v) : null;
    if (made) { dressUp(made, v); return made; }
    const g = new THREE.Group(), glow = v === 1 ? 0.7 : rank(p.rarity) >= 4 ? 0.45 : rank(p.rarity) >= 3 ? 0.2 : 0;
    const m1 = new THREE.MeshStandardMaterial({ color: p.col, roughness: 0.45, emissive: p.col, emissiveIntensity: glow, metalness: p.rarity === 'secret' ? 0.7 : 0 });
    const m2 = new THREE.MeshStandardMaterial({ color: p.col2, roughness: 0.45, emissive: p.col2, emissiveIntensity: glow });
    const dark = new THREE.MeshStandardMaterial({ color: '#1d2350', roughness: 0.6 });
    const box = (m: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, rz = 0): THREE.Mesh => {
        const b = new THREE.Mesh(BOX, m); b.position.set(x, y, z); b.scale.set(w, h, d); b.rotation.z = rz; b.castShadow = true; g.add(b); return b;
    };
    // body, belly, eyes, feet
    box(m1, 0, 0, 0, 1.8, 1.5, 1.6);
    box(m2, 0, -0.25, 0.82, 1.1, 0.7, 0.1);
    for (const s of [-1, 1]) {
        box(dark, s * 0.42, 0.28, 0.82, 0.26, 0.34, 0.1);
        box(m2, s * 0.5, -0.85, 0.2, 0.5, 0.3, 0.6);
    }
    const L = p.look;
    for (const s of [-1, 1]) {
        if (L === 'floppy') box(m2, s * 1.0, 0.35, 0, 0.3, 0.9, 0.7, s * 0.25);
        else if (L === 'pointy') box(m2, s * 0.6, 1.05, 0, 0.5, 0.7, 0.4, s * -0.3);
        else if (L === 'long') box(m2, s * 0.45, 1.5, 0, 0.36, 1.5, 0.36, s * -0.12);
        else if (L === 'round') box(m2, s * 0.85, 0.9, 0, 0.6, 0.6, 0.3);
        else if (L === 'wings') box(m2, s * 1.35, 0.3, -0.3, 1.1, 0.9, 0.16, s * 0.5);
        else if (L === 'fins') box(m2, s * 1.1, -0.2, 0, 0.5, 0.3, 0.9, s * -0.4);
        else if (L === 'antlers') { box(m2, s * 0.5, 1.25, 0, 0.2, 1.0, 0.2, s * -0.35); box(m2, s * 0.95, 1.5, 0, 0.6, 0.2, 0.2); }
        else if (L === 'crown') box(m2, s * 0.55, 1.05, 0, 0.3, 0.7, 0.3);
    }
    if (L === 'horn' || L === 'wings' && p.rarity === 'legendary') box(m2, 0, 1.2, 0.4, 0.3, 0.95, 0.3);
    if (L === 'mane') { box(m2, 0, 0.15, -0.2, 2.3, 2.0, 0.9); }
    if (L === 'blob') { box(m2, 0, 0.95, 0, 1.2, 0.4, 1.1); box(m2, 0, 1.3, 0, 0.6, 0.35, 0.55); }
    if (L === 'crown') { box(m2, 0, 0.9, 0, 1.5, 0.3, 1.3); box(m2, 0, 1.25, 0, 0.3, 0.9, 0.3); }
    g.userData.mats = [m1, m2, dark];
    if (v) { for (const m of [m1, m2]) tinted(g).push({ m, col: m.color.clone(), em: m.emissive.clone() }); }
    if (p.premium) cyberTrim(g, g.userData.mats as THREE.Material[]);
    dressUp(g, v);
    return g;
}

/** a variant's look: its paint, its halo, and (rainbow, cosmic) the lights round it */
function dressUp(g: THREE.Group, v: Variant): void {
    g.userData.variant = v;
    if (!v) return;
    paint(g, v);
    const mats = g.userData.mats as THREE.Material[];
    const ring = (col: string, tilt: number, name: string): THREE.Mesh => {
        const hm = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85 });
        const halo = new THREE.Mesh(RING, hm); halo.position.y = 2.1; halo.rotation.x = Math.PI / 2 + tilt; halo.name = name;
        g.add(halo); mats.push(hm);
        return halo;
    };
    const H = HIGH[v];
    ring(v === 1 ? '#fff7c2' : v === 2 ? '#ff5fd2' : H!.halo, 0, 'halo');
    if (H) {
        const h2 = ring(H.halo2, 0, 'halo2'); h2.position.y = 0.2; h2.scale.setScalar(1.45); h2.rotation.x = Math.PI / 2 + 0.6;
        // celestial and divine: a third ring, standing up, and divine's crown of light is bigger
        if (v >= 5) { const h3 = ring(H.halo, 0, 'halo3'); h3.position.y = 0.4; h3.scale.setScalar(1.7); h3.rotation.x = 0.2; }
        if (v === 6) g.getObjectByName('halo')!.scale.setScalar(1.35);
        const am = new THREE.MeshBasicMaterial({ color: H.aura, transparent: true, opacity: H.auraOp, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending });
        const aura = new THREE.Mesh(AURA, am); aura.name = 'aura'; g.add(aura); mats.push(am);
    }
    if (v >= 2) {
        // sparkles (rainbow), or stars and embers (cosmic and up) on a shell round it, turning slowly
        const n = v === 2 ? 14 : H!.n, pos = new Float32Array(n * 3), cols = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
            const a = i * 2.39996, y = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(1 - y * y), d = 1.9 + (i % 3) * 0.35;
            pos.set([Math.cos(a) * r * d, y * d * 0.8 + 0.4, Math.sin(a) * r * d], i * 3);
            if (v === 2) hsl.setHSL(i / n, 1, 0.65); else hsl.set(i % 4 ? H!.sp[0] : H!.sp[1]);
            cols.set([hsl.r, hsl.g, hsl.b], i * 3);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        const pm = new THREE.PointsMaterial({ size: v === 2 ? 0.55 : H!.size, map: dot(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
        const pts = new THREE.Points(geo, pm); pts.name = 'sparkles';
        g.add(pts); mats.push(pm); g.userData.geos = [...((g.userData.geos ?? []) as THREE.BufferGeometry[]), geo];
    }
}

/** move a pet's variant look on (t in seconds) */
export function animatePet(g: THREE.Group, t: number): void {
    if (g.userData.cyber) animateCyber(g, t);
    const v = g.userData.variant as Variant | undefined;
    if (!v) return;
    const halo = g.getObjectByName('halo'); if (halo) halo.rotation.z = t * 2;
    if (v === 2) {
        // the colours wash through the rainbow, each part a little behind the last
        tinted(g).forEach((tn, i) => {
            hsl.setHSL((t * 0.25 + i * 0.13) % 1, 0.9, 0.6);
            tn.m.color.copy(tn.col).lerp(hsl, 0.45);
            tn.m.emissive.copy(hsl); tn.m.emissiveIntensity = 0.5;
        });
        if (halo) ((halo as THREE.Mesh).material as THREE.MeshBasicMaterial).color.setHSL((t * 0.25) % 1, 1, 0.65);
    } else if (v >= 3) {
        const H = HIGH[v]!;
        // cosmic glows softly; void breathes deep and slow; celestial shimmers; divine blazes
        const k = v === 4 ? H.ei * (0.55 + 0.45 * Math.sin(t * 1.4)) : v === 5 ? H.ei + 0.15 * Math.sin(t * 6.5) : v === 6 ? H.ei + 0.2 * Math.sin(t * 3) : 0.4 + 0.15 * Math.sin(t * 2.2);
        for (const tn of tinted(g)) tn.m.emissiveIntensity = k;
        const h2 = g.getObjectByName('halo2'); if (h2) h2.rotation.z = -t * (v === 4 ? 0.7 : 1.3);
        const h3 = g.getObjectByName('halo3'); if (h3) h3.rotation.y = t * 0.9;
        const aura = g.getObjectByName('aura'); if (aura) aura.scale.setScalar((v === 4 ? 1.08 : 1) + (v === 4 ? 0.1 : 0.05) * Math.sin(t * (v === 4 ? 1.4 : 3)));
    }
    const sp = g.getObjectByName('sparkles') as THREE.Points | undefined;
    if (sp) { sp.rotation.y = t * (v === 2 ? 0.9 : 0.35); (sp.material as THREE.PointsMaterial).opacity = 0.75 + 0.25 * Math.sin(t * 5); }
}

export function freePet(g: THREE.Group): void {
    g.removeFromParent();
    for (const m of g.userData.mats as THREE.Material[]) m.dispose();
    for (const geo of (g.userData.geos ?? []) as THREE.BufferGeometry[]) geo.dispose();
}

/** the pets following one character */
export class PetTrail {
    private pets: { id: string; g: THREE.Group; x: number; y: number; z: number }[] = [];
    private key = '';
    private ids: readonly string[] = [];
    /** the models there were when these were built (so the stand-ins are swapped when the models come) */
    private ver = gumModelsVersion();

    constructor(private parent: THREE.Object3D) {}

    /** which pets follow now, as codes (see petCode) */
    set(ids: readonly string[]): void {
        const key = ids.join(',');
        if (key === this.key) return;
        this.key = key; this.ids = ids.slice();
        const keep = this.pets;
        this.pets = [];
        for (const id of ids) {
            const c = readCode(id), p = c && petById(c.k); if (!c || !p) continue;
            const old = keep.findIndex((k) => k.id === id);
            if (old >= 0) { this.pets.push(keep.splice(old, 1)[0]!); continue; }
            const g = makePet(p, c.s); g.visible = false; this.parent.add(g);
            this.pets.push({ id, g, x: NaN, y: 0, z: 0 });
        }
        for (const k of keep) freePet(k.g);
    }

    /** float toward a spot behind the owner (who stands at x, y, z facing yaw) */
    update(dt: number, t: number, x: number, y: number, z: number, yaw: number): void {
        if (this.ver !== gumModelsVersion()) {
            this.ver = gumModelsVersion();
            for (const p of this.pets) freePet(p.g);
            this.pets = []; this.key = '';
            this.set(this.ids);
        }
        const n = this.pets.length, k = Math.min(1, dt * 5);
        this.pets.forEach((p, i) => {
            const side = (i - (n - 1) / 2) * 3.2, back = 4.2 + Math.abs(side) * 0.3;
            const tx = x - Math.sin(yaw) * back + Math.cos(yaw) * side, tz = z - Math.cos(yaw) * back - Math.sin(yaw) * side, ty = y + 2.6;
            if (isNaN(p.x) || Math.abs(tx - p.x) + Math.abs(ty - p.y) + Math.abs(tz - p.z) > 150) { p.x = tx; p.y = ty; p.z = tz; }
            else { p.x += (tx - p.x) * k; p.y += (ty - p.y) * Math.min(1, dt * 9); p.z += (tz - p.z) * k; }
            p.g.visible = true;
            p.g.position.set(p.x, p.y + Math.sin(t * 3 + i * 1.7) * 0.35, p.z);
            p.g.rotation.y = Math.atan2(x - p.x, z - p.z);
            p.g.rotation.z = Math.sin(t * 2.2 + i) * 0.08;
            animatePet(p.g, t + i * 0.7);
        });
    }

    dispose(): void { for (const p of this.pets) freePet(p.g); this.pets = []; this.key = ''; }
}
