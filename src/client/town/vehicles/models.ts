// What the vehicles look like: the old game's rounded-box car (body, glass cabin, roof, bumpers, head and tail
// lights, four wheels with the front two on steering pivots) and the chunky cartoon plane. Geometry is made once
// and shared by every car and plane; materials are shared by colour. VehicleParts owns them all.

import * as THREE from 'three';
import { clamp } from '../../engine/math';
import { carById, isCarId } from '../../games/kart/cars';
import { makeCar } from '../../games/kart/carModels';
import { CAR } from './carPhysics';

/** how much bigger a Wobble Kart car is drawn in town, where people are full size (it seats one: the driver) */
export function kartScale(id: string): number {
    const def = carById(id);
    return Math.min(1 / def.driverScale, 14 / def.length);
}

/** where the driver of a kart car sits in town, in the car's frame (forward fz, feet height y) */
export function kartSeat(id: string): { fz: number; y: number } {
    const def = carById(id), k = kartScale(id);
    return { fz: -def.seat[2] * k, y: def.seat[1] * k };
}

function roundedBox(w: number, h: number, d: number, r: number, seg: number): THREE.BufferGeometry {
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

export interface CarMesh {
    root: THREE.Group;
    /** the two headlights' material (they glow brighter while someone drives, and at night) */
    lights: THREE.MeshStandardMaterial;
    /** roll: how much the wheel turns for the town's wheel spin (a kart wheel is another size and faces the other way) */
    wheels: { piv: THREE.Object3D; w: THREE.Object3D; front: boolean; roll?: number }[];
    /** the meshes that cast shadows (switched with the quality) */
    casters: THREE.Mesh[];
    /** the Wobble Kart car it is (null: the town car) */
    model: string | null;
}

export interface PlaneMesh {
    root: THREE.Group;
    prop: THREE.Group;
    casters: THREE.Mesh[];
}

/** the shared geometry and materials for every car and plane in one town */
export class VehicleParts {
    private geos: THREE.BufferGeometry[] = [];
    private mats = new Map<string, THREE.Material>();
    private G: Record<string, THREE.BufferGeometry>;
    shadows = true;

    constructor() {
        const own = <T extends THREE.BufferGeometry>(g: T) => { this.geos.push(g); return g; };
        const wheel = own(new THREE.CylinderGeometry(1.15, 1.15, 0.9, 16)); wheel.rotateZ(Math.PI / 2);
        const plWheel = own(new THREE.CylinderGeometry(0.6, 0.6, 0.5, 14)); plWheel.rotateZ(Math.PI / 2);
        const hub = own(new THREE.ConeGeometry(0.6, 1.0, 12)); hub.rotateX(Math.PI / 2);
        this.G = {
            body: own(roundedBox(6.2, 2.2, 12.5, 0.25, 2)), cabin: own(roundedBox(5.6, 2.1, 6.4, 0.25, 2)), roof: own(roundedBox(5.7, 0.4, 6.2, 0.25, 2)),
            bumper: own(roundedBox(6.3, 0.7, 1.2, 0.25, 2)), head: own(new THREE.BoxGeometry(1.2, 0.6, 0.2)), tail: own(new THREE.BoxGeometry(1.2, 0.5, 0.2)),
            wheel, plWheel, hub, blade: own(new THREE.BoxGeometry(0.4, 3.6, 0.15)), unit: own(new THREE.BoxGeometry(1, 1, 1)),
        };
    }

    private mat(key: string, make: () => THREE.Material): THREE.Material {
        let m = this.mats.get(key);
        if (!m) { m = make(); this.mats.set(key, m); }
        return m;
    }

    car(color: string): CarMesh {
        const G = this.G, g = new THREE.Group(), casters: THREE.Mesh[] = [];
        const paint = this.mat('paint' + color, () => new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.35 }));
        const dark = this.mat('dark', () => new THREE.MeshStandardMaterial({ color: '#1c1d20', roughness: 0.55 }));
        const glass = this.mat('carGlass', () => new THREE.MeshStandardMaterial({ color: '#223344', roughness: 0.1, metalness: 0.5 }));
        const tail = this.mat('tail', () => new THREE.MeshStandardMaterial({ color: '#ff3030', emissive: '#ff0000', emissiveIntensity: 0.5 }));
        // each car's headlights brighten on their own, so they get their own material
        const lights = new THREE.MeshStandardMaterial({ color: '#fffbe0', emissive: '#fff2b0', emissiveIntensity: 0.3 });
        const box = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, shadow = true) => {
            const o = new THREE.Mesh(geo, m); o.position.set(x, y, z);
            if (shadow) { o.castShadow = this.shadows; o.receiveShadow = true; casters.push(o); }
            g.add(o); return o;
        };
        box(G.body!, paint, 0, 2.1, 0);
        box(G.cabin!, glass, 0, 4.1, -0.6);
        box(G.roof!, paint, 0, 5.2, -0.6);
        box(G.bumper!, dark, 0, 1.3, 6.1); box(G.bumper!, dark, 0, 1.3, -6.1);
        for (const sx of [-2.2, 2.2]) { box(G.head!, lights, sx, 2.4, 6.3, false); box(G.tail!, tail, sx, 2.4, -6.3, false); }
        const wheels: CarMesh['wheels'] = [];
        for (const [x, z] of [[-3.05, 3.8], [3.05, 3.8], [-3.05, -3.9], [3.05, -3.9]] as const) {
            const piv = new THREE.Group(); piv.position.set(x, 1.15, z);
            const w = new THREE.Mesh(G.wheel!, dark); w.castShadow = this.shadows; casters.push(w);
            piv.add(w); g.add(piv); wheels.push({ piv, w, front: z > 0 });
        }
        return { root: g, lights, wheels, casters, model: null };
    }

    /** a Wobble Kart car in `color`, grown to town size and facing +z like the town car (null until cars.glb has loaded) */
    kart(id: string, color: string): CarMesh | null {
        if (!isCarId(id)) return null;
        const o = makeCar(id, { color, shadows: this.shadows });
        if (!o) return null;
        const k = kartScale(id), g = new THREE.Group(), casters: THREE.Mesh[] = [];
        o.object.rotation.y = Math.PI; o.object.scale.setScalar(k);
        g.add(o.object);
        o.object.traverse((m) => { if ((m as THREE.Mesh).isMesh) casters.push(m as THREE.Mesh); });
        // its own headlight material (unused by the model, but the car's glow code wants one to set)
        const lights = new THREE.MeshStandardMaterial({ color: '#fffbe0', emissive: '#fff2b0', emissiveIntensity: 0.3 });
        // the model rolls with rotation.x -= distance / radius in its own (turned, scaled) frame
        const wheels: CarMesh['wheels'] = o.wheels.map((w) => ({ piv: w.pivot, w: w.spin, front: w.front, roll: -CAR.wheelR / (w.radius * k) }));
        return { root: g, lights, wheels, casters, model: id };
    }

    /** a chunky cartoon plane; the pilot's seat is at the origin, nose toward +z */
    plane(color: string): PlaneMesh {
        const G = this.G, g = new THREE.Group(), casters: THREE.Mesh[] = [];
        const M = (c: string) => this.mat('pl' + c, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 }));
        const body = M(color), white = M('#f5f6f8'), dark = M('#2b2e35');
        const glass = this.mat('plGlass', () => new THREE.MeshStandardMaterial({ color: '#9fd8ff', transparent: true, opacity: 0.45, roughness: 0.1 }));
        const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
            const o = new THREE.Mesh(G.unit!, m); o.scale.set(w, h, d); o.position.set(x, y, z);
            o.castShadow = this.shadows; casters.push(o); g.add(o); return o;
        };
        box(3.4, 2.6, 7, body, 0, -0.6, 3.6);            // front fuselage
        box(3.4, 1.4, 2.6, body, 0, -1.2, 0.2);          // under the seat
        box(0.35, 1.6, 2.6, body, 1.55, 0.3, 0.2); box(0.35, 1.6, 2.6, body, -1.55, 0.3, 0.2);   // cockpit sides
        box(2.8, 2.2, 7, body, 0, -0.4, -4.6);           // tail boom
        box(2.4, 1.6, 2, white, 0, -0.4, 7.6);           // nose
        box(18, 0.4, 3.6, white, 0, -0.9, 3.0);          // wings
        box(18.2, 0.5, 0.8, body, 0, -0.9, 4.5);         // wing stripe
        box(7, 0.3, 2.2, white, 0, 0.3, -7.6);           // tailplane
        box(0.3, 3.2, 2.4, body, 0, 1.9, -7.8);          // fin
        box(3.0, 1.3, 0.2, glass, 0, 1.15, 1.7).castShadow = false;   // windscreen
        const prop = new THREE.Group(); prop.position.set(0, -0.4, 8.75); g.add(prop);
        prop.add(new THREE.Mesh(G.hub!, dark));
        for (const a of [0, Math.PI]) { const b = new THREE.Mesh(G.blade!, dark); b.position.y = Math.cos(a) * 1.8; prop.add(b); }
        for (const [x, z] of [[-2.6, 3.6], [2.6, 3.6], [0, -7.2]] as const) {
            const w = new THREE.Mesh(G.plWheel!, dark); w.position.set(x, z < 0 ? -2.2 : -3.1 + 0.6, z); g.add(w);
            box(0.25, 1.6, 0.25, white, x, z < 0 ? -1.4 : -1.7, z);
        }
        return { root: g, prop, casters };
    }

    /** shadows on or off for everything made from here (the quality changed) */
    setShadows(on: boolean, meshes: Iterable<{ casters: THREE.Mesh[] }>): void {
        this.shadows = on;
        for (const m of meshes) for (const c of m.casters) c.castShadow = on;
    }

    disposeCar(m: CarMesh): void { m.root.removeFromParent(); m.lights.dispose(); }

    dispose(): void {
        for (const g of this.geos) g.dispose();
        for (const m of this.mats.values()) m.dispose();
        this.geos = []; this.mats.clear();
    }
}
