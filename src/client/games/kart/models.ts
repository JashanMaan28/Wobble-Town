// The kart: a rounded body in the racer's colour, wheels that spin and steer, exhaust flames for boosts
// and drift sparks, a shield bubble, a number plate, and the driver's own avatar sitting in it. The other cars
// (cars.ts) come from their Sculta models (carModels.ts) with the same flames, shield and driver; until those have
// loaded, a car is drawn as the kart.

import * as THREE from 'three';
import { animateAvatar, buildAvatar, disposeAvatar, type AvatarConfig, type AvatarMesh } from '../../engine/avatar';
import { canvasTex } from '../../engine/textures';
import { clamp } from '../../engine/math';
import { carById, type CarId } from './cars';
import { makeCar } from './carModels';

export function roundedBox(w: number, h: number, d: number, r: number, seg = 4): THREE.BufferGeometry {
    const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
    const p = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(), inner = new THREE.Vector3(), hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
    for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        inner.set(clamp(v.x, -hx, hx), clamp(v.y, -hy, hy), clamp(v.z, -hz, hz));
        v.sub(inner); if (v.lengthSq() > 1e-10) v.setLength(r); v.add(inner);
        p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
}

export function shade(hex: string, k: number): string { const c = new THREE.Color(hex); c.multiplyScalar(k); return '#' + c.getHexString(); }

export interface KartModel {
    root: THREE.Group;
    body: THREE.Group;
    /** dir: which way `spin` turns for forward (the car models face the other way inside the kart's frame) */
    wheels: { piv: THREE.Group; spin: THREE.Group; front: boolean; r: number; dir: number }[];
    flames: THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>[];
    shield: THREE.Mesh;
    av: AvatarMesh;
    geos: THREE.BufferGeometry[];
    mats: THREE.Material[];
    texs: THREE.Texture[];
    /** the car it shows (the kart while a car's model is still loading) */
    car: CarId;
}

// the body parts' geometry is the same for every kart: made once per page
let shared: { geo: Map<string, THREE.BufferGeometry> } | null = null;
function geoOf(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
    shared ??= { geo: new Map() };
    let g = shared.geo.get(key);
    if (!g) { g = make(); shared.geo.set(key, g); }
    return g;
}

export function buildKartModel(color: string, cfg: AvatarConfig, label: string, parent: THREE.Object3D, car: CarId = 'kart'): KartModel {
    if (car !== 'kart') { const m = buildCarModel(car, color, cfg, parent); if (m) return m; }
    const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.35 }), paint2 = new THREE.MeshStandardMaterial({ color: shade(color, 0.72), roughness: 0.32, metalness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: '#23252b', roughness: 0.55, metalness: 0.3 }), chrome = new THREE.MeshStandardMaterial({ color: '#dfe3e8', roughness: 0.15, metalness: 0.95 }), rubber = new THREE.MeshStandardMaterial({ color: '#15161a', roughness: 0.9 });
    const mats: THREE.Material[] = [paint, paint2, dark, chrome, rubber], geos: THREE.BufferGeometry[] = [], texs: THREE.Texture[] = [];
    const B = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, rx = 0, r = 0.25) => {
        const rr = Math.min(r, Math.min(w, h, d) * 0.45);
        const o = new THREE.Mesh(geoOf(`rb${w},${h},${d},${rr}`, () => roundedBox(w, h, d, rr, 2)), m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; body.add(o); return o;
    };
    B(4.2, 0.45, 6.6, dark, 0, 0.8, 0);
    B(3.4, 1.0, 4.4, paint, 0, 1.4, -0.3, 0, 0.4);
    B(2.8, 0.8, 2.2, paint, 0, 1.2, 2.8, -0.14, 0.35);
    B(4.6, 0.3, 1.0, paint2, 0, 0.85, 3.9);
    B(1.0, 0.75, 3.0, paint2, -2.15, 1.15, -0.3); B(1.0, 0.75, 3.0, paint2, 2.15, 1.15, -0.3);
    B(2.6, 1.15, 1.5, dark, 0, 1.55, -2.6);
    B(0.2, 1.0, 0.3, dark, -1.2, 2.3, -3.2); B(0.2, 1.0, 0.3, dark, 1.2, 2.3, -3.2); B(4.2, 0.2, 1.0, paint, 0, 2.85, -3.3, 0.12);
    B(1.8, 1.4, 0.4, dark, 0, 2.05, -1.35, -0.25);
    const wheelS = new THREE.Mesh(geoOf('wheelS', () => new THREE.TorusGeometry(0.45, 0.08, 8, 18)), dark); wheelS.position.set(0, 2.35, 1.0); wheelS.rotation.x = -1.0; body.add(wheelS);
    const flames: KartModel['flames'] = [];
    for (const sx of [-0.7, 0.7]) {
        const pipe = new THREE.Mesh(geoOf('pipe', () => new THREE.CylinderGeometry(0.22, 0.26, 1.1, 10)), chrome); pipe.rotation.x = Math.PI / 2; pipe.position.set(sx, 1.75, -3.55); body.add(pipe);
        const fl = new THREE.Mesh(geoOf('flame', () => new THREE.ConeGeometry(0.35, 2.2, 10)) as THREE.ConeGeometry, new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
        fl.rotation.x = -Math.PI / 2; fl.position.set(sx, 1.75, -5.0); fl.visible = false; body.add(fl); flames.push(fl); mats.push(fl.material);
    }
    if (label) {
        const t = canvasTex(64, 64, (g) => { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(32, 32, 30, 0, 7); g.fill(); g.fillStyle = '#111'; g.font = '900 40px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 32, 35); }, false);
        const pm = new THREE.MeshStandardMaterial({ map: t });
        const plate = new THREE.Mesh(geoOf('plate', () => new THREE.CircleGeometry(0.55, 20)), pm); plate.position.set(0, 1.68, 3.62); plate.rotation.x = -0.14; body.add(plate); mats.push(pm); texs.push(t);
    }
    const headM = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.8, 3.2) }), tailM = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.15, 0.2) }); mats.push(headM, tailM);
    for (const sx of [-1.55, 1.55]) {
        const hl = new THREE.Mesh(geoOf('head', () => new THREE.BoxGeometry(0.9, 0.32, 0.12)), headM); hl.position.set(sx, 0.95, 4.42); body.add(hl);
        const tl = new THREE.Mesh(geoOf('tail', () => new THREE.BoxGeometry(0.7, 0.28, 0.12)), tailM); tl.position.set(sx * 0.62, 1.25, -3.38); body.add(tl);
    }
    const wheels: KartModel['wheels'] = [];
    for (const [x, z, rr, front] of [[-2.35, 2.45, 0.85, 1], [2.35, 2.45, 0.85, 1], [-2.45, -2.3, 1.0, 0], [2.45, -2.3, 1.0, 0]] as const) {
        const piv = new THREE.Group(); piv.position.set(x, rr, z); root.add(piv);
        const spin = new THREE.Group(); piv.add(spin);
        const tire = new THREE.Mesh(geoOf('tire' + rr, () => new THREE.CylinderGeometry(rr, rr, 0.85, 18)), rubber); tire.rotation.z = Math.PI / 2; tire.castShadow = true; spin.add(tire);
        const rim = new THREE.Mesh(geoOf('rim' + rr, () => new THREE.CylinderGeometry(rr * 0.55, rr * 0.55, 0.9, 12)), chrome); rim.rotation.z = Math.PI / 2; spin.add(rim);
        const hub = new THREE.Mesh(geoOf('hub' + rr, () => new THREE.BoxGeometry(0.95, rr * 0.25, rr * 0.9)), paint); spin.add(hub);
        wheels.push({ piv, spin, front: !!front, r: rr, dir: 1 });
    }
    const shM = new THREE.MeshBasicMaterial({ color: '#7fe3ff', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
    const shield = new THREE.Mesh(geoOf('shield', () => new THREE.SphereGeometry(4.6, 24, 16)), shM); shield.position.y = 2; shield.visible = false; root.add(shield); mats.push(shM);
    const av = buildAvatar(cfg); av.root.scale.setScalar(0.62); av.root.position.set(0, 1.45, -0.95); body.add(av.root);
    for (let i = 0; i < 12; i++) animateAvatar(av, 'drive', 0.1, 0, 0, 0);
    av.parts.forEach((p) => { p.castShadow = true; });
    parent.add(root);
    return { root, body, wheels, flames, shield, av, geos, mats, texs, car: 'kart' };
}

/** one of the modelled cars (null until cars.glb has loaded): the same parts as the kart, so the match drives both alike */
function buildCarModel(id: CarId, color: string, cfg: AvatarConfig, parent: THREE.Object3D): KartModel | null {
    const c = makeCar(id, { color });
    if (!c) return null;
    const def = carById(id), root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    // car space faces -Z, the kart's frame +Z: turn the car round, and its wheels (kept out of the body so it can lean)
    const shell = c.object; shell.rotation.y = Math.PI; body.add(shell);
    const axles = new THREE.Group(); axles.rotation.y = Math.PI; root.add(axles);
    const wheels: KartModel['wheels'] = c.wheels.map((w) => { axles.add(w.pivot); return { piv: w.pivot, spin: w.spin, front: w.front, r: w.radius, dir: -1 }; });
    const mats: THREE.Material[] = [];
    const flames: KartModel['flames'] = [];
    const [ex, ey, ez] = def.exhaust;
    for (const sx of [ex, -ex]) {
        const fl = new THREE.Mesh(geoOf('flame', () => new THREE.ConeGeometry(0.35, 2.2, 10)) as THREE.ConeGeometry, new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
        fl.rotation.x = -Math.PI / 2; fl.position.set(-sx, ey, -ez - 1.1); fl.visible = false; body.add(fl); flames.push(fl); mats.push(fl.material);
    }
    const shM = new THREE.MeshBasicMaterial({ color: '#7fe3ff', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
    const shield = new THREE.Mesh(geoOf('shield', () => new THREE.SphereGeometry(4.6, 24, 16)), shM);
    shield.scale.setScalar(Math.max(1, def.length / 8.8)); shield.position.y = 2 + Math.max(0, def.seat[1] - 1.45) * 0.6; shield.visible = false; root.add(shield); mats.push(shM);
    const av = buildAvatar(cfg); av.root.scale.setScalar(def.driverScale); av.root.position.set(-def.seat[0], def.seat[1], -def.seat[2]); body.add(av.root);
    for (let i = 0; i < 12; i++) animateAvatar(av, 'drive', 0.1, 0, 0, 0);
    av.parts.forEach((p) => { p.castShadow = true; });
    parent.add(root);
    return { root, body, wheels, flames, shield, av, geos: [], mats, texs: [], car: id };
}

export function disposeKartModel(m: KartModel): void {
    m.root.removeFromParent();
    for (const x of m.mats) x.dispose();
    for (const t of m.texs) t.dispose();
    disposeAvatar(m.av);
}
