// The premium eggs' pets and eggs in the world (their tables: shared/premium.ts). Built from three.js shapes, with
// their own materials like every pet (petMesh.ts frees them with freePet):
//   hex      a many-sided core: dark faces, each ringed with a glowing triangle, little cubes drifting round it
//            (the mythic one is bigger, with a second wire shell and a faint aura)
//   window   four waving panes in a tilted flag, two eyes peeking between them, pixels drifting off
//   crab     a blocky pixel critter: wide body, stubby arms, four legs, square eyes
// The lower rarities are normal pets (World 1's boxes, or World 2's models repainted) with a few cubes round them.
// animateCyber moves the cubes, the panes and the cores; animatePet calls it.

import * as THREE from 'three';
import type { Pet } from './pets';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CUBE = new THREE.BoxGeometry(0.22, 0.22, 0.22);
const AURA = new THREE.SphereGeometry(1.6, 16, 12);

/** the green every cyber pet's cubes glow (the reference look), whatever its own colours */
export const CUBE_GREEN = '#40c057';

/** a ring of glowing triangles, one inside each face of an icosahedron of radius r (a triangle frame per face) */
function faceRings(r: number, outer = 0.84, inner = 0.6): THREE.BufferGeometry {
    const ico = new THREE.IcosahedronGeometry(r, 0), p = ico.getAttribute('position'), out: number[] = [];
    const v = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i);
    for (let f = 0; f < p.count; f += 3) {
        const a = v(f), b = v(f + 1), c = v(f + 2), mid = a.clone().add(b).add(c).divideScalar(3), n = mid.clone().normalize();
        const at = (q: THREE.Vector3, k: number) => q.clone().sub(mid).multiplyScalar(k).add(mid).addScaledVector(n, 0.02);
        const O = [at(a, outer), at(b, outer), at(c, outer)], I = [at(a, inner), at(b, inner), at(c, inner)];
        for (let e = 0; e < 3; e++) {
            const o0 = O[e]!, o1 = O[(e + 1) % 3]!, i0 = I[e]!, i1 = I[(e + 1) % 3]!;
            out.push(...o0.toArray(), ...o1.toArray(), ...i1.toArray(), ...o0.toArray(), ...i1.toArray(), ...i0.toArray());
        }
    }
    ico.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    g.computeVertexNormals();
    return g;
}

/** cubes drifting round a pet, `n` of them on a shell of radius `r` */
function addCubes(g: THREE.Group, mats: THREE.Material[], n: number, r: number, col = CUBE_GREEN): void {
    const m = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.3, roughness: 0.3 });
    mats.push(m);
    const ring = new THREE.Group(); ring.name = 'cubes';
    for (let i = 0; i < n; i++) {
        const c = new THREE.Mesh(CUBE, m), a = i * 2.39996, y = 1 - 2 * (i + 0.5) / n, rr = Math.sqrt(1 - y * y) * r;
        c.position.set(Math.cos(a) * rr, y * r * 0.7 + 0.2, Math.sin(a) * rr);
        c.scale.setScalar(0.8 + (i % 3) * 0.35);
        c.userData.y0 = c.position.y; c.userData.k = i;
        ring.add(c);
    }
    g.add(ring);
}

function hexCore(p: Pet, mythic: boolean, mats: THREE.Material[], geos: THREE.BufferGeometry[]): THREE.Group {
    const g = new THREE.Group(), core = new THREE.Group(); core.name = 'core';
    const r = mythic ? 1.15 : 1;
    const body = new THREE.MeshStandardMaterial({ color: p.col, roughness: 0.35, metalness: 0.55, flatShading: true });
    const glow = new THREE.MeshStandardMaterial({ color: p.col2, emissive: p.col2, emissiveIntensity: 1.2, roughness: 0.3, side: THREE.DoubleSide });
    mats.push(body, glow);
    const ico = new THREE.IcosahedronGeometry(r, 0), rings = faceRings(r);
    geos.push(ico, rings);
    const b = new THREE.Mesh(ico, body); b.castShadow = true; core.add(b);
    core.add(new THREE.Mesh(rings, glow));
    g.add(core);
    // two eyes on the front
    const eye = new THREE.MeshBasicMaterial({ color: '#ffffff' }); mats.push(eye);
    for (const s of [-1, 1]) { const e = new THREE.Mesh(BOX, eye); e.scale.set(0.2, 0.28, 0.06); e.position.set(s * 0.3, 0.12, r * 0.86); g.add(e); }
    if (mythic) {
        const shellG = faceRings(r * 1.45, 0.95, 0.86); geos.push(shellG);
        const shellM = new THREE.MeshBasicMaterial({ color: p.col2, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
        const aura = new THREE.MeshBasicMaterial({ color: CUBE_GREEN, transparent: true, opacity: 0.12, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending });
        mats.push(shellM, aura);
        const shell = new THREE.Mesh(shellG, shellM); shell.name = 'shell'; g.add(shell);
        const a = new THREE.Mesh(AURA, aura); a.name = 'aura'; g.add(a);
    }
    addCubes(g, mats, mythic ? 14 : 8, mythic ? 2.1 : 1.8);
    return g;
}

/** a pane of the flag: a flat strip bent into a wave as it flies */
function pane(w: number, h: number): THREE.PlaneGeometry { return new THREE.PlaneGeometry(w, h, 8, 1); }

function nullWindow(p: Pet, mats: THREE.Material[], geos: THREE.BufferGeometry[]): THREE.Group {
    const g = new THREE.Group(), flag = new THREE.Group(); flag.name = 'flag';
    // neon panes: two blues, a violet and the cubes' green
    const cols = ['#3bc9db', '#4dabf7', '#9775fa', CUBE_GREEN];
    const gap = 0.12, w = 0.95, h = 0.9;
    cols.forEach((c, i) => {
        const geo = pane(w, h); geos.push(geo);
        geo.userData.base = Float32Array.from(geo.getAttribute('position').array as Float32Array);
        const m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.85, roughness: 0.25, side: THREE.DoubleSide });
        mats.push(m);
        const mesh = new THREE.Mesh(geo, m), col = i % 2, row = Math.floor(i / 2);
        mesh.position.set((col - 0.5) * (w + gap), (0.5 - row) * (h + gap), 0);
        mesh.castShadow = true; mesh.name = 'pane';
        flag.add(mesh);
    });
    flag.rotation.z = 0.12; flag.rotation.y = -0.18;
    g.add(flag);
    // a dark visor across the middle, with two glowing eyes
    const dark = new THREE.MeshStandardMaterial({ color: p.col, roughness: 0.5, metalness: 0.4 }), eye = new THREE.MeshBasicMaterial({ color: '#e7f5ff' });
    mats.push(dark, eye);
    const visor = new THREE.Mesh(BOX, dark); visor.scale.set(1.3, 0.34, 0.16); visor.position.set(0, 0.02, 0.1); flag.add(visor);
    for (const s of [-1, 1]) { const e = new THREE.Mesh(BOX, eye); e.scale.set(0.24, 0.1, 0.05); e.position.set(s * 0.28, 0.04, 0.2); flag.add(e); }
    // a hood round the top of it
    const hood = new THREE.Mesh(BOX, dark); hood.scale.set(2.3, 0.16, 0.5); hood.position.set(0, 1.08, -0.05); hood.rotation.z = 0.12; g.add(hood);
    addCubes(g, mats, 10, 1.9);
    return g;
}

function clawbit(p: Pet, mats: THREE.Material[]): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: p.col, emissive: p.col, emissiveIntensity: 0.45, roughness: 0.55 });
    const ink = new THREE.MeshStandardMaterial({ color: p.col2, roughness: 0.6 });
    mats.push(body, ink);
    const box = (m: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number): THREE.Mesh => {
        const b = new THREE.Mesh(BOX, m); b.position.set(x, y, z); b.scale.set(w, h, d); b.castShadow = true; g.add(b); return b;
    };
    // a wide body, stubby arms out at the sides, four legs in two pairs, square eyes
    box(body, 0, 0.25, 0, 1.9, 1.05, 0.95);
    for (const s of [-1, 1]) {
        const arm = box(body, s * 1.15, 0.1, 0, 0.42, 0.4, 0.6); arm.name = 'arm';
        box(ink, s * 0.5, 0.48, 0.48, 0.2, 0.24, 0.04);
        box(body, s * 0.72, -0.55, 0, 0.2, 0.55, 0.5);
        box(body, s * 0.36, -0.55, 0, 0.2, 0.55, 0.5);
    }
    addCubes(g, mats, 8, 1.8);
    return g;
}

/** repaint a World 2 model in a cyber pet's colours (its own copies of the materials) */
export function repaint(g: THREE.Group, p: Pet, mats: THREE.Material[]): void {
    const copies = new Map<THREE.Material, THREE.MeshStandardMaterial>(), main = new THREE.Color(p.col), trim = new THREE.Color(p.col2), lum = new THREE.Color();
    g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || Array.isArray(m.material)) return;
        let c = copies.get(m.material);
        if (!c) {
            c = (m.material as THREE.MeshStandardMaterial).clone();
            if (c.color) {
                // light parts take the trim, the rest the main colour, so the model's own shading still reads
                const l = c.color.getHSL({ h: 0, s: 0, l: 0 }).l;
                lum.copy(l > 0.6 ? trim : main);
                c.color.lerp(lum, 0.8);
                if (c.emissive) { c.emissive.copy(lum); c.emissiveIntensity = 0.3; }
            }
            copies.set(m.material, c); mats.push(c);
        }
        m.material = c;
    });
}

/** a cyber pet's own build, for the looks only they have (null for the rest) */
export function cyberPet(p: Pet, mats: THREE.Material[], geos: THREE.BufferGeometry[]): THREE.Group | null {
    const g = p.look === 'hex' ? hexCore(p, p.rarity === 'mythic', mats, geos) : p.look === 'window' ? nullWindow(p, mats, geos) : p.look === 'crab' ? clawbit(p, mats) : null;
    if (g) g.userData.cyber = true;
    return g;
}

/** the few cubes round a premium pet built from a normal one */
export function cyberTrim(g: THREE.Group, mats: THREE.Material[]): void {
    addCubes(g, mats, 4, 1.7);
    g.userData.cyber = true;
}

/** move a cyber pet on (t in seconds) */
export function animateCyber(g: THREE.Group, t: number): void {
    const cubes = g.getObjectByName('cubes');
    if (cubes) {
        cubes.rotation.y = t * 0.8;
        for (const c of cubes.children) { const k = c.userData.k as number; c.position.y = (c.userData.y0 as number) + Math.sin(t * 2 + k) * 0.18; c.rotation.set(t * 1.5 + k, t * 1.1 + k, 0); }
    }
    const core = g.getObjectByName('core'); if (core) { core.rotation.y = t * 0.6; core.rotation.x = Math.sin(t * 0.7) * 0.25; }
    const shell = g.getObjectByName('shell'); if (shell) { shell.rotation.y = -t * 0.4; shell.rotation.z = t * 0.25; }
    const aura = g.getObjectByName('aura'); if (aura) aura.scale.setScalar(1 + 0.06 * Math.sin(t * 3));
    const flag = g.getObjectByName('flag');
    if (flag) for (const pn of flag.children) {
        if (pn.name !== 'pane') continue;
        // the flag waves along its width
        const geo = (pn as THREE.Mesh).geometry, pos = geo.getAttribute('position') as THREE.BufferAttribute, base = geo.userData.base as Float32Array;
        for (let i = 0; i < pos.count; i++) { const x = base[i * 3]! + pn.position.x; pos.setZ(i, Math.sin(x * 2.4 - t * 4) * 0.12); }
        pos.needsUpdate = true;
    }
    for (const c of g.children) if (c.name === 'arm') c.position.y = 0.1 + Math.abs(Math.sin(t * 4 + c.position.x)) * 0.12;
}

/** a premium egg: a dark shell with glowing bands in the egg's colours, and cubes drifting round it */
export function cyberEgg(col: string, col2: string, lib: { own<T extends { dispose(): void }>(x: T): T }): THREE.Group {
    const g = new THREE.Group();
    const shell = lib.own(new THREE.MeshStandardMaterial({ color: '#0b1220', roughness: 0.25, metalness: 0.6 }));
    const lit = lib.own(new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.3, roughness: 0.3 }));
    const lit2 = lib.own(new THREE.MeshStandardMaterial({ color: col2, emissive: col2, emissiveIntensity: 1.1, roughness: 0.3 }));
    const cube = lib.own(new THREE.MeshStandardMaterial({ color: CUBE_GREEN, emissive: CUBE_GREEN, emissiveIntensity: 1.4 }));
    const egg = new THREE.Mesh(lib.own(new THREE.SphereGeometry(1, 20, 16)), shell); egg.scale.set(1.7, 2.2, 1.7); egg.castShadow = true; g.add(egg);
    const band = lib.own(new THREE.TorusGeometry(1, 0.06, 6, 40));
    for (const [y, r, m] of [[-0.9, 1.5, lit], [0, 1.72, lit2], [0.9, 1.5, lit]] as const) {
        const b = new THREE.Mesh(band, m); b.rotation.x = Math.PI / 2; b.position.y = y; b.scale.setScalar(r); g.add(b);
    }
    // circuit traces up its sides
    for (let k = 0; k < 6; k++) {
        const a = k * Math.PI / 3, tr = new THREE.Mesh(BOX, k % 2 ? lit : lit2);
        tr.scale.set(0.08, 1.4, 0.08); tr.position.set(Math.cos(a) * 1.62, 0.45 * (k % 2 ? 1 : -1), Math.sin(a) * 1.62); tr.rotation.y = -a;
        g.add(tr);
    }
    const ring = new THREE.Group(); ring.name = 'cubes';
    for (let i = 0; i < 10; i++) {
        const c = new THREE.Mesh(BOX, cube), a = i * 0.628;
        c.scale.setScalar(0.32 + (i % 3) * 0.1); c.position.set(Math.cos(a) * 2.8, (i % 4) * 0.7 - 1, Math.sin(a) * 2.8);
        c.userData.y0 = c.position.y; c.userData.k = i;
        ring.add(c);
    }
    g.add(ring);
    return g;
}
