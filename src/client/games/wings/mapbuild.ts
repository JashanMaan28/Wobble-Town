// The map in 3D: the floor (sea or desert or snow), the cones and mesas as instanced meshes (one draw per shape and
// colour, so weak devices cope), drifting clouds, and the glowing rings. Low quality draws fewer clouds and no trees
// or rocks; the shapes you can crash into are always there.

import * as THREE from 'three';
import { WG_R } from './constants';
import type { MapData, Piece } from './terrain';

export interface MapView {
    group: THREE.Group;
    rings: THREE.Mesh[];
    /** move the clouds on (they drift and wrap round) */
    update(dt: number): void;
    dispose(): void;
}

export function buildMapView(map: MapData, lite: boolean): MapView {
    const G = new THREE.Group(), geos: THREE.BufferGeometry[] = [], mats: THREE.Material[] = [];
    const own = <T extends THREE.BufferGeometry>(g: T) => { geos.push(g); return g; };
    const matOf = new Map<string, THREE.MeshStandardMaterial>();
    const mat = (c: string) => { let m = matOf.get(c); if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true }); matOf.set(c, m); mats.push(m); } return m; };
    const isles = map.id === 'isles';
    const floorM = new THREE.MeshStandardMaterial({ color: map.ground, roughness: isles ? 0.35 : 0.95, metalness: isles ? 0.1 : 0 }); mats.push(floorM);
    const floor = new THREE.Mesh(own(new THREE.PlaneGeometry(WG_R * 6, WG_R * 6)), floorM);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; G.add(floor);
    // the shapes, batched by geometry and colour
    const unit = new Map<string, THREE.BufferGeometry>();
    const geoOf = (p: Piece): THREE.BufferGeometry => {
        const k = p.g + p.seg;
        let g = unit.get(k);
        if (!g) {
            g = own(p.g === 'cone' ? new THREE.ConeGeometry(1, 1, p.seg) : p.g === 'mesa' ? new THREE.CylinderGeometry(0.92, 1, 1, p.seg) : p.g === 'rock' ? new THREE.DodecahedronGeometry(1) : new THREE.CylinderGeometry(1, 1, 1, p.seg));
            unit.set(k, g);
        }
        return g;
    };
    const batches = new Map<string, Piece[]>();
    for (const p of map.pieces) {
        if (p.lava) continue;
        if (lite && p.deco) continue;
        const k = p.g + p.seg + p.color; const l = batches.get(k) ?? []; l.push(p); batches.set(k, l);
    }
    const O = new THREE.Object3D();
    for (const list of batches.values()) {
        const p0 = list[0]!, im = new THREE.InstancedMesh(geoOf(p0), mat(p0.color), list.length);
        list.forEach((p, i) => {
            O.position.set(p.x, p.y, p.z); O.rotation.set(0, p.rot, 0);
            if (p.g === 'rock') O.scale.setScalar(p.r); else O.scale.set(p.r, p.h, p.r);
            O.updateMatrix(); im.setMatrixAt(i, O.matrix);
        });
        im.receiveShadow = true; im.computeBoundingSphere();
        G.add(im);
    }
    for (const p of map.pieces) if (p.lava) {
        const lm = new THREE.MeshStandardMaterial({ color: '#ff5a1a', emissive: '#ff3300', emissiveIntensity: 1.2 }); mats.push(lm);
        const lava = new THREE.Mesh(own(new THREE.CylinderGeometry(p.r, p.r, p.h, p.seg)), lm); lava.position.set(p.x, p.y, p.z); G.add(lava);
    }
    // clouds: every blob of every cloud in one instanced mesh, moved each frame
    const clouds = lite ? map.clouds.slice(0, 24) : map.clouds;
    const cm = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.92 }); mats.push(cm);
    const nBlobs = clouds.reduce((s, c) => s + c.blobs.length, 0);
    const cim = new THREE.InstancedMesh(own(new THREE.SphereGeometry(1, 9, 7)), cm, Math.max(1, nBlobs));
    cim.frustumCulled = false; G.add(cim);
    const cx = clouds.map((c) => c.x);
    const placeClouds = () => {
        let n = 0;
        clouds.forEach((c, i) => { for (const b of c.blobs) { O.position.set(cx[i]! + b.x, c.y + b.y, c.z + b.z); O.rotation.set(0, 0, 0); O.scale.setScalar(b.r); O.updateMatrix(); cim.setMatrixAt(n++, O.matrix); } });
        cim.count = n; cim.instanceMatrix.needsUpdate = true;
    };
    placeClouds();
    // rings: boost (blue) and repair (green)
    const ringGeo = own(new THREE.TorusGeometry(26, 2.6, 8, 32));
    const ringMat = {
        fix: new THREE.MeshStandardMaterial({ color: '#5bd75b', emissive: '#2a8a2a', emissiveIntensity: 1.1 }),
        boost: new THREE.MeshStandardMaterial({ color: '#4cc9ff', emissive: '#1a7acc', emissiveIntensity: 1.1 }),
    };
    mats.push(ringMat.fix, ringMat.boost);
    const rings = map.rings.map((r) => { const m = new THREE.Mesh(ringGeo, ringMat[r.kind]); m.position.set(r.x, r.y, r.z); m.rotation.y = r.rot; G.add(m); return m; });
    return {
        group: G, rings,
        update(dt) {
            clouds.forEach((c, i) => { cx[i]! += c.v * dt; if (cx[i]! > WG_R) cx[i] = -WG_R; });
            placeClouds();
        },
        dispose() {
            G.removeFromParent();
            G.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
            for (const g of geos) g.dispose();
            for (const m of mats) m.dispose();
        },
    };
}
