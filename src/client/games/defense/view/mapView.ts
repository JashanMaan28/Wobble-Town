// A world's map in 3D, built from its MapDef and look: ground, the paths, the hill pads (low enough to walk
// up), blocked ground drawn as houses, the gate the enemies walk to, their portals, and scenery outside the
// playable area so it never hides a placement spot.

import * as THREE from 'three';
import type { MaterialLib, World } from '../../../engine';
import type { WorldDef } from '../core/defs';

/** the hill pads' height: under the engine's step, so you walk up onto them */
export const HILL_H = 1;
const WALL_H = 8;

export interface MapView {
    gate: { x: number; z: number };
    portals: { x: number; z: number }[];
    /** things that spin or glow, animated by the scene */
    spin: THREE.Object3D[];
}

export function buildMap(world: WorldDef, W: World, L: MaterialLib, scene: THREE.Object3D, low: boolean): MapView {
    const m = world.map, look = world.look, b = m.bounds;
    const ground = L.get(look.ground), ground2 = L.get(look.ground2), path = L.get(look.path), hill = L.get(look.hill);
    const accent = L.get(look.accent, { emissive: look.accent, ei: 0.6 });
    const pad = 40;
    // the ground, a checker of two greens (or greys) for a sense of scale
    W.deco(b.x0 - pad, -0.5, b.z0 - pad, b.x1 + pad, 0, b.z1 + pad, ground);
    for (let x = b.x0; x < b.x1; x += 10) for (let z = b.z0; z < b.z1; z += 10) {
        if (((x - b.x0) / 10 + (z - b.z0) / 10) % 2 === 0) W.deco(x, 0, z, Math.min(b.x1, x + 10), 0.02, Math.min(b.z1, z + 10), ground2);
    }
    // a low edge round the playable area, and walls you can't see past it
    const edge = L.get(look.hill);
    W.deco(b.x0 - 0.6, 0, b.z0 - 0.6, b.x1 + 0.6, 0.3, b.z0, edge);
    W.deco(b.x0 - 0.6, 0, b.z1, b.x1 + 0.6, 0.3, b.z1 + 0.6, edge);
    W.deco(b.x0 - 0.6, 0, b.z0, b.x0, 0.3, b.z1, edge);
    W.deco(b.x1, 0, b.z0, b.x1 + 0.6, 0.3, b.z1, edge);
    W.solid(b.x0 - 2, 0, b.z0 - 2, b.x1 + 2, WALL_H, b.z0, null);
    W.solid(b.x0 - 2, 0, b.z1, b.x1 + 2, WALL_H, b.z1 + 2, null);
    W.solid(b.x0 - 2, 0, b.z0, b.x0, WALL_H, b.z1, null);
    W.solid(b.x1, 0, b.z0, b.x1 + 2, WALL_H, b.z1, null);

    // the paths: a strip per segment and a square at each corner, with a darker kerb
    const kerb = L.get(new THREE.Color(look.path).multiplyScalar(0.78).getStyle());
    const hw = m.pathHalf;
    for (const p of m.paths) {
        for (let i = 0; i + 1 < p.length; i++) {
            const [x0, z0] = p[i]!, [x1, z1] = p[i + 1]!;
            const ax = Math.min(x0, x1), bx = Math.max(x0, x1), az = Math.min(z0, z1), bz = Math.max(z0, z1);
            W.deco(ax - hw - 0.3, 0.02, az - hw - 0.3, bx + hw + 0.3, 0.05, bz + hw + 0.3, kerb);
            W.deco(ax - hw, 0.05, az - hw, bx + hw, 0.08, bz + hw, path);
        }
    }
    // hill pads
    for (const h of m.hills) {
        W.solid(h.x0, 0, h.z0, h.x1, HILL_H, h.z1, hill);
        W.deco(h.x0 - 0.15, HILL_H - 0.2, h.z0 - 0.15, h.x1 + 0.15, HILL_H + 0.05, h.z1 + 0.15, accent);
    }
    // blocked ground: houses of this world's style
    for (const r of m.blocked) house(W, L, world, r.x0, r.z0, r.x1, r.z1);

    // the gate at the end of the paths: two posts, two beams, and the core enemies are after
    const [gx, gz] = m.paths[0]!.at(-1)!;
    const [px, pz] = m.paths[0]!.at(-2)!;
    const along = Math.abs(gx - px) > Math.abs(gz - pz);
    const red = L.get('#d9480f'), dark = L.get('#2b2b2b');
    const post = (dx: number, dz: number) => W.solid(gx + dx - 0.7, 0, gz + dz - 0.7, gx + dx + 0.7, 9, gz + dz + 0.7, red);
    if (along) { post(0, -4.6); post(0, 4.6); W.deco(gx - 1, 8.2, gz - 6.4, gx + 1, 9.2, gz + 6.4, dark); W.deco(gx - 0.6, 6.6, gz - 5.4, gx + 0.6, 7.3, gz + 5.4, red); }
    else { post(-4.6, 0); post(4.6, 0); W.deco(gx - 6.4, 8.2, gz - 1, gx + 6.4, 9.2, gz + 1, dark); W.deco(gx - 5.4, 6.6, gz - 0.6, gx + 5.4, 7.3, gz + 0.6, red); }
    const spin: THREE.Object3D[] = [];
    const core = new THREE.Mesh(L.own(new THREE.OctahedronGeometry(1.8, 0)), L.get(look.accent, { emissive: look.accent, ei: 1.4 }));
    core.position.set(gx + (along ? Math.sign(gx - px) * 3 : 0), 3.2, gz + (along ? 0 : Math.sign(gz - pz) * 3));
    scene.add(core); spin.push(core);

    // portals where enemies come in
    const portals: { x: number; z: number }[] = [];
    const portalG = L.own(new THREE.TorusGeometry(3.4, 0.45, 8, 28));
    const voidM = L.own(new THREE.MeshBasicMaterial({ color: '#2b0b3f', side: THREE.DoubleSide }));
    for (const p of m.paths) {
        const [sx, sz] = p[0]!, [nx, nz] = p[1]!;
        if (portals.some((q) => q.x === sx && q.z === sz)) continue;
        portals.push({ x: sx, z: sz });
        const ring = new THREE.Mesh(portalG, L.get('#9c36b5', { emissive: '#cc5de8', ei: 1.2 }));
        ring.position.set(sx, 3.6, sz); ring.rotation.y = Math.atan2(nx - sx, nz - sz);
        const disc = new THREE.Mesh(L.own(new THREE.CircleGeometry(3.1, 24)), voidM);
        ring.add(disc);
        scene.add(ring); spin.push(ring);
    }

    // scenery outside the playable area
    let seed = world.index * 7919 + 17;
    const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const count = low ? 22 : 48;
    for (let i = 0; i < count; i++) {
        const side = i % 4, t = rnd(), out = 6 + rnd() * (pad - 10);
        const x = side < 2 ? b.x0 + t * (b.x1 - b.x0) : side === 2 ? b.x0 - out : b.x1 + out;
        const z = side === 0 ? b.z0 - out : side === 1 ? b.z1 + out : b.z0 + t * (b.z1 - b.z0);
        scenery(W, L, scene, world, x, z, rnd);
    }
    return { gate: { x: gx, z: gz }, portals, spin };
}

function house(W: World, L: MaterialLib, world: WorldDef, x0: number, z0: number, x1: number, z1: number): void {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (world.id === 'neon') {
        W.solid(x0, 0, z0, x1, 14, z1, L.get('#3b3d52'));
        const win = L.get('#ff40c0', { emissive: '#ff40c0', ei: 1 }), win2 = L.get('#40e0ff', { emissive: '#40e0ff', ei: 1 });
        for (let y = 2; y < 13; y += 3) for (let x = x0 + 1.5; x < x1 - 1; x += 3) W.deco(x, y, z0 - 0.1, x + 1.4, y + 1.4, z0, (x + y) % 2 ? win : win2);
        W.deco(x0 - 0.4, 14, z0 - 0.4, x1 + 0.4, 14.6, z1 + 0.4, L.get('#22232f'));
        return;
    }
    if (world.id === 'skyfall') {
        W.solid(x0, 0, z0, x1, 3, z1, L.get('#d8c8a8'));
        return;
    }
    // a little blossom house with a tiled roof
    W.solid(x0 + 0.5, 0, z0 + 0.5, x1 - 0.5, 5, z1 - 0.5, L.get('#f1e3c8'));
    W.deco(x0 - 0.6, 5, z0 - 0.6, x1 + 0.6, 5.6, z1 + 0.6, L.get('#7a2e2e'));
    W.deco(x0 + 0.6, 5.6, z0 + 0.6, x1 - 0.6, 6.4, z1 - 0.6, L.get('#8f3535'));
    W.deco(cx - 1.2, 0, z0 + 0.4, cx + 1.2, 3.2, z0 + 0.5, L.get('#6b3f1f'));
    void cz;
}

function scenery(W: World, L: MaterialLib, scene: THREE.Object3D, world: WorldDef, x: number, z: number, rnd: () => number): void {
    if (world.id === 'blossom') {
        const h = 3 + rnd() * 3;
        W.solid(x - 0.5, 0, z - 0.5, x + 0.5, h, z + 0.5, L.get('#6b3f1f'));
        const col = rnd() < 0.7 ? '#ffb3cf' : '#ffd6e5';
        W.deco(x - 2.6, h, z - 2.6, x + 2.6, h + 2.4, z + 2.6, L.get(col));
        W.deco(x - 1.6, h + 2.4, z - 1.6, x + 1.6, h + 3.4, z + 1.6, L.get(col));
    } else if (world.id === 'neon') {
        const h = 10 + rnd() * 18, w = 4 + rnd() * 5;
        W.solid(x - w / 2, 0, z - w / 2, x + w / 2, h, z + w / 2, L.get(rnd() < 0.5 ? '#2d2f40' : '#383a4f'));
        const c = rnd() < 0.5 ? '#ff40c0' : '#40e0ff';
        W.deco(x - w / 2 - 0.05, h * 0.6, z - w / 2 - 0.05, x + w / 2 + 0.05, h * 0.6 + 0.5, z + w / 2 + 0.05, L.get(c, { emissive: c, ei: 1.2 }));
    } else {
        const w = 4 + rnd() * 6, y = -2 - rnd() * 6;
        W.deco(x - w, y, z - w * 0.6, x + w, y + 2, z + w * 0.6, L.get('#ffffff', { opacity: 0.85, noShadow: true }));
        if (rnd() < 0.4) {
            const lantern = new THREE.Mesh(L.own(new THREE.BoxGeometry(0.8, 1.2, 0.8)), L.get('#ffc040', { emissive: '#ffc040', ei: 1.2 }));
            lantern.position.set(x, 4 + rnd() * 6, z);
            scene.add(lantern);
        }
    }
}
