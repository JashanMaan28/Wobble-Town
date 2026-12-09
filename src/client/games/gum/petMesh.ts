// A pet in the world, floating along behind its owner. World 1's are small blocky creatures made of a few boxes;
// World 2's are modelled in Sculta (models.ts), drawn as boxes too until their models have loaded.
import * as THREE from 'three';
import { gumModelsVersion, placeModel } from './models';
import { petById, rank, readCode, type Pet } from './pets';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const RING = new THREE.TorusGeometry(1.1, 0.13, 6, 20);

/** a World 2 pet from its model: shinies and the rarest glow (on their own copies of the materials) */
function modelled(p: Pet, shiny: boolean): THREE.Group | null {
    const g = placeModel(p.id);
    if (!g) return null;
    const glow = shiny ? 0.55 : rank(p.rarity) >= 5 ? 0.25 : 0, mats: THREE.Material[] = [];
    if (glow) {
        const copies = new Map<THREE.Material, THREE.Material>();
        g.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || Array.isArray(m.material)) return;
            let c = copies.get(m.material);
            if (!c) {
                c = m.material.clone();
                const sm = c as THREE.MeshStandardMaterial;
                if (sm.emissive) { sm.emissive.lerp(shiny ? new THREE.Color('#fff3a8') : sm.color, 0.6); sm.emissiveIntensity = Math.max(sm.emissiveIntensity, glow); }
                copies.set(m.material, c); mats.push(c);
            }
            m.material = c;
        });
    }
    g.userData.mats = mats;
    return g;
}

/** build one pet (about 2 studs across). Its materials are its own: dispose with freePet. */
export function makePet(p: Pet, shiny = false): THREE.Group {
    const made = p.world === 2 ? modelled(p, shiny) : null;
    if (made) { if (shiny) addHalo(made); return made; }
    const g = new THREE.Group(), glow = shiny ? 0.7 : rank(p.rarity) >= 4 ? 0.45 : rank(p.rarity) >= 3 ? 0.2 : 0;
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
    if (shiny) addHalo(g);
    return g;
}

/** a shiny wears a spinning ring of light */
function addHalo(g: THREE.Group): void {
    const hm = new THREE.MeshBasicMaterial({ color: '#fff7c2', transparent: true, opacity: 0.85 });
    const halo = new THREE.Mesh(RING, hm); halo.position.y = 2.1; halo.rotation.x = Math.PI / 2; halo.name = 'halo';
    g.add(halo); (g.userData.mats as THREE.Material[]).push(hm);
}

export function freePet(g: THREE.Group): void {
    g.removeFromParent();
    for (const m of g.userData.mats as THREE.Material[]) m.dispose();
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
            const g = makePet(p, !!c.s); g.visible = false; this.parent.add(g);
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
            const halo = p.g.getObjectByName('halo'); if (halo) halo.rotation.z = t * 2;
        });
    }

    dispose(): void { for (const p of this.pets) freePet(p.g); this.pets = []; this.key = ''; }
}
