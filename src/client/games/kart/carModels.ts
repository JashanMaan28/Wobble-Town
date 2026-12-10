// The cars' 3D models, from public/kart/cars.glb (made in Sculta: art/sculta/kart/cars, built with
// art/sculta/kart/build.mjs). For the kart game and for anyone else who wants a car (the town). Imports only three.js
// and cars.ts.
//
// A car comes back as a THREE.Group in car space:
//   - the front faces -Z, +Y is up, the wheels stand on y = 0, 1 unit = 1 stud; it's CarDef.length studs nose to tail
//     (7.4 to 10.1) and about 5 wide, centred on x = 0 with the middle of the wheelbase near z = 0.
//   - each wheel is a Group named 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr' (front/rear, left/right) sitting on its
//     axle, with one child Group, the part that turns. To drive forward a distance d:
//         wheel.children[0].rotation.x -= d / radius        (CarWheel.spin, CarWheel.radius)
//     and steer the front ones with wheel.rotation.y (+ = left). The Star Rocket hovers: it has no wheels.
//   - meshes named 'paint' take the colour you ask for; the rest keep their own materials.
// Geometry and materials are shared between copies (paint materials are shared per colour): never dispose them.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CARS, carById, type CarDef, type CarId } from './cars';

export const WHEEL_NAMES = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] as const;
export type WheelName = typeof WHEEL_NAMES[number];

export interface CarWheel {
    name: WheelName;
    /** sits on the axle: turn it about y to steer */
    pivot: THREE.Group;
    /** the tyre and hub: turn it about x to roll (rotation.x -= distance / radius going forward) */
    spin: THREE.Group;
    front: boolean;
    radius: number;
}

export interface CarObject {
    def: CarDef;
    /** the whole car, front facing -Z */
    object: THREE.Group;
    wheels: CarWheel[];
    /** the names of its wheel groups (empty for the hover car) */
    wheelNames: WheelName[];
    /** the meshes that took the paint colour */
    paint: THREE.Mesh[];
}

interface Part { name: string; geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[] }

const protos = new Map<CarId, Part[]>();
const paints = new Map<string, THREE.Material>();
let loading: Promise<void> | null = null;
let loaded = false;

/** true once cars.glb has arrived (makeCar works from then on) */
export const carsLoaded = (): boolean => loaded;

/**
 * Load cars.glb (once; later calls share the same promise). Never rejects: if it fails, carsLoaded() stays false and
 * makeCar returns null, so callers keep their stand-ins.
 */
export function loadCarModels(base = import.meta.env.BASE_URL + 'kart/'): Promise<void> {
    if (loading) return loading;
    loading = new GLTFLoader().loadAsync(base + 'cars.glb').then((g) => {
        g.scene.updateMatrixWorld(true);
        // the file is Sculta's front (+Z in glTF); car space faces -Z, so everything turns half round
        const turn = new THREE.Matrix4().makeRotationY(Math.PI);
        const found: THREE.Mesh[] = [];
        g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) found.push(o as THREE.Mesh); });
        for (const m of found) {
            // a node with one material is the mesh itself; with several, its parent carries the name
            const name = m.name.includes('__') ? m.name : m.parent?.name ?? '';
            const cut = name.indexOf('__');
            if (cut <= 0) continue;
            const id = name.slice(0, cut) as CarId, part = name.slice(cut + 2);
            if (!CARS.some((c) => c.id === id)) continue;
            const geo = m.geometry.clone();
            geo.applyMatrix4(m.matrixWorld).applyMatrix4(turn);
            geo.computeBoundingBox(); geo.computeBoundingSphere();
            let list = protos.get(id);
            if (!list) protos.set(id, list = []);
            list.push({ name: part, geo, mat: m.material });
        }
        loaded = protos.size > 0;
    }).catch((e: unknown) => { console.warn('kart cars', e); });
    return loading;
}

function paintMat(base: THREE.Material, color: string): THREE.Material {
    const key = base.uuid + color;
    let m = paints.get(key);
    if (!m) { m = base.clone(); (m as THREE.MeshStandardMaterial).color?.set(color); paints.set(key, m); }
    return m;
}

/** a new copy of a car, if cars.glb has loaded (else null). `color` repaints its body. */
export function makeCar(id: CarId, opts: { color?: string; shadows?: boolean } = {}): CarObject | null {
    const parts = protos.get(id);
    if (!parts) return null;
    const def = carById(id), object = new THREE.Group(), paint: THREE.Mesh[] = [];
    object.name = 'car_' + id;
    const wheels = new Map<WheelName, CarWheel>();
    const shadows = opts.shadows !== false;
    for (const p of parts) {
        const wn = WHEEL_NAMES.find((w) => p.name === w || p.name.startsWith(w + '_'));
        const mat = p.name === 'paint' && opts.color && !Array.isArray(p.mat) ? paintMat(p.mat, opts.color) : p.mat;
        const mesh = new THREE.Mesh(p.geo, mat);
        mesh.name = p.name; mesh.castShadow = shadows; mesh.receiveShadow = shadows;
        if (p.name === 'paint') paint.push(mesh);
        if (!wn) { object.add(mesh); continue; }
        let w = wheels.get(wn);
        if (!w) {
            // the wheel's axle is the middle of its tyre
            const tyre = parts.find((q) => q.name === wn) ?? p, bb = tyre.geo.boundingBox!;
            const c = bb.getCenter(new THREE.Vector3());
            const pivot = new THREE.Group(), spin = new THREE.Group();
            pivot.name = wn; spin.name = wn + '_spin';
            pivot.position.copy(c); pivot.add(spin); object.add(pivot);
            w = { name: wn, pivot, spin, front: wn.startsWith('wheel_f'), radius: Math.max(0.1, (bb.max.y - bb.min.y) / 2) };
            wheels.set(wn, w);
        }
        mesh.position.copy(w.pivot.position).negate();
        w.spin.add(mesh);
    }
    const list = WHEEL_NAMES.map((n) => wheels.get(n)).filter((w): w is CarWheel => !!w);
    return { def, object, wheels: list, wheelNames: list.map((w) => w.name), paint };
}

/** load cars.glb if needed, then a copy of the car (null if the file couldn't be loaded) */
export async function loadCar(id: CarId, opts: { color?: string; shadows?: boolean } = {}): Promise<CarObject | null> {
    await loadCarModels();
    return makeCar(id, opts);
}
