// World geometry: boxes batched into one mesh per material (per region), plus the box collision world
// that characters walk on. A scene owns one World; a minigame map can have its own.

import * as THREE from 'three';
import type { OrientedSolid } from './oriented';

/** a solid box characters collide with. `kill`, `checkpoint` and `finish` are read by the town (obby). */
export interface Solid {
    x0: number; y0: number; z0: number;
    x1: number; y1: number; z1: number;
    /** false: the camera sees through it (shop glass) */
    cam?: boolean;
    kill?: boolean;
    checkpoint?: string;
    finish?: boolean;
    /** anything a game wants to tag a box with */
    tag?: string;
    /** query stamp, so one query returns each box once */
    _q: number;
}

export type SolidOpts = Partial<Pick<Solid, 'cam' | 'kill' | 'checkpoint' | 'finish' | 'tag'>>;

/** a material that knows how many studs one texture repeat covers (for world-space UVs) */
export type TiledMaterial = THREE.Material & { userData: { tile?: number; noShadow?: boolean } };

interface Batch { pos: number[]; nor: number[]; uv: number[] }

// each face: normal, u axis, v axis
const BOX_FACES: readonly (readonly [readonly number[], readonly number[], readonly number[]])[] = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const;
/** grid cell size for the collision hash */
const CELL = 16;
/** static batches are split into regions this big (centred on the origin) so far-away maps get culled */
const REGION = 700;

export class World {
    readonly solids: Solid[] = [];
    /** solids that move (lifts, sliding platforms): kept out of the hash, and every query checks them */
    readonly movers: Solid[] = [];
    /** boxes turned about y that move (cars, see oriented.ts): only Body collides with them, and only while there are some */
    readonly oriented: OrientedSolid[] = [];
    /** meshes made by flush(), so dispose() can free them */
    readonly meshes: THREE.Mesh[] = [];
    /** the height of the ground everywhere (characters never fall below it); null = no ground (fall forever) */
    groundY: number | null = 0;
    private batches = new Map<TiledMaterial, Batch>();
    private grid = new Map<number, Solid[]>();
    private stamp = 1;
    private dirty = false;

    // ---------- geometry ----------
    /** add a box to the batch for its material (rot turns it about y) */
    pushBox(m: TiledMaterial, cx: number, cy: number, cz: number, w: number, h: number, d: number, rot = 0): void {
        let b = this.batches.get(m);
        if (!b) this.batches.set(m, b = { pos: [], nor: [], uv: [] });
        const hx = w / 2, hy = h / 2, hz = d / 2, c = Math.cos(rot), s = Math.sin(rot), tile = m.userData.tile || 8;
        for (const [n, u, v] of BOX_FACES) {
            const hn = Math.abs(n[0]!) * hx + Math.abs(n[1]!) * hy + Math.abs(n[2]!) * hz;
            const hu = Math.abs(u[0]!) * hx + Math.abs(u[1]!) * hy + Math.abs(u[2]!) * hz;
            const hv = Math.abs(v[0]!) * hx + Math.abs(v[1]!) * hy + Math.abs(v[2]!) * hz;
            const wnx = n[0]! * c + n[2]! * s, wnz = -n[0]! * s + n[2]! * c;
            const wux = u[0]! * c + u[2]! * s, wuz = -u[0]! * s + u[2]! * c;
            const wvx = v[0]! * c + v[2]! * s, wvz = -v[0]! * s + v[2]! * c;
            for (const [su, sv] of CORNERS) {
                const px = n[0]! * hn + u[0]! * hu * su + v[0]! * hv * sv, py = n[1]! * hn + u[1]! * hu * su + v[1]! * hv * sv, pz = n[2]! * hn + u[2]! * hu * su + v[2]! * hv * sv;
                const wx = cx + px * c + pz * s, wy = cy + py, wz = cz - px * s + pz * c;
                b.pos.push(wx, wy, wz); b.nor.push(wnx, n[1]!, wnz);
                b.uv.push((wx * wux + wy * u[1]! + wz * wuz) / tile, (wx * wvx + wy * v[1]! + wz * wvz) / tile);
            }
        }
    }

    /** a solid box; drawn with `m` (or invisible when m is null) */
    solid(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: TiledMaterial | null, opts?: SolidOpts): Solid {
        if (x1 < x0) [x0, x1] = [x1, x0];
        if (y1 < y0) [y0, y1] = [y1, y0];
        if (z1 < z0) [z0, z1] = [z1, z0];
        if (m) this.pushBox(m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0);
        const s: Solid = { x0, y0, z0, x1, y1, z1, _q: 0, ...opts };
        this.solids.push(s);
        this.dirty = true;
        return s;
    }

    /** a box you can walk through (trim, signs' backs, road paint) */
    deco(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: TiledMaterial): void {
        this.pushBox(m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    }

    /** a moving box, out of sight until its owner sets x0..z1 (each step, as it moves). Never drawn: its owner draws it. */
    mover(opts?: SolidOpts): Solid {
        const s: Solid = { x0: 0, y0: -1e6, z0: 0, x1: 0, y1: -1e6, z1: 0, _q: 0, ...opts };
        this.movers.push(s);
        return s;
    }

    /** add a turned, moving box (its owner sets x, z, yaw and the rest each step) */
    addOriented(o: OrientedSolid): OrientedSolid { this.oriented.push(o); return o; }

    removeOriented(o: OrientedSolid): void {
        const i = this.oriented.indexOf(o);
        if (i >= 0) this.oriented.splice(i, 1);
    }

    /** remove a solid (a door opening, a map going away) */
    removeSolid(s: Solid): void {
        const i = this.solids.indexOf(s);
        if (i >= 0) { this.solids.splice(i, 1); this.dirty = true; }
    }

    /** turn the boxes added since the last flush into meshes under `parent` (one per material per region) */
    flush(parent: THREE.Object3D): THREE.Mesh[] {
        const made: THREE.Mesh[] = [];
        for (const [m, b] of this.batches) {
            if (!b.pos.length) continue;
            const P = new Float32Array(b.pos), N = new Float32Array(b.nor), U = new Float32Array(b.uv), nv = P.length / 3;
            const cells = new Map<number, number[]>();
            for (let v = 0; v < nv; v += 36) {   // 36 vertices per box: bucket boxes by their centre
                let cx = 0, cz = 0;
                for (let i = v; i < v + 36; i++) { cx += P[i * 3]!; cz += P[i * 3 + 2]!; }
                const k = Math.floor((cx / 36 + REGION / 2) / REGION) * 65536 + Math.floor((cz / 36 + REGION / 2) / REGION);
                let c = cells.get(k);
                if (!c) cells.set(k, c = []);
                c.push(v);
            }
            for (const list of cells.values()) {
                const g = new THREE.BufferGeometry();
                if (cells.size === 1) {
                    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
                } else {
                    const n = list.length * 36, pp = new Float32Array(n * 3), nn = new Float32Array(n * 3), uu = new Float32Array(n * 2);
                    list.forEach((v, j) => { pp.set(P.subarray(v * 3, (v + 36) * 3), j * 108); nn.set(N.subarray(v * 3, (v + 36) * 3), j * 108); uu.set(U.subarray(v * 2, (v + 36) * 2), j * 72); });
                    g.setAttribute('position', new THREE.BufferAttribute(pp, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uu, 2));
                }
                g.computeBoundingSphere();
                const mesh = new THREE.Mesh(g, m);
                mesh.castShadow = !m.userData.noShadow && !m.transparent;
                mesh.receiveShadow = true;
                mesh.matrixAutoUpdate = false;
                mesh.updateMatrix();
                parent.add(mesh);
                made.push(mesh);
            }
        }
        this.batches.clear();
        this.meshes.push(...made);
        this.buildGrid();
        return made;
    }

    // ---------- collision ----------
    /** rebuild the spatial hash (flush() does this; call it after adding solids without geometry) */
    buildGrid(): void {
        this.grid.clear();
        for (const s of this.solids) {
            for (let i = Math.floor(s.x0 / CELL); i <= Math.floor(s.x1 / CELL); i++) for (let j = Math.floor(s.z0 / CELL); j <= Math.floor(s.z1 / CELL); j++) {
                const k = i * 4099 + j;
                let a = this.grid.get(k);
                if (!a) this.grid.set(k, a = []);
                a.push(s);
            }
        }
        this.dirty = false;
    }

    /** every solid whose footprint may touch the rectangle; fills and returns `out` */
    query(x0: number, z0: number, x1: number, z1: number, out: Solid[]): Solid[] {
        if (this.dirty) this.buildGrid();
        out.length = 0;
        const st = ++this.stamp;
        for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
            const a = this.grid.get(i * 4099 + j);
            if (!a) continue;
            for (const s of a) if (s._q !== st) { s._q = st; out.push(s); }
        }
        for (const s of this.movers) if (s._q !== st && s.x1 >= x0 && s.x0 <= x1 && s.z1 >= z0 && s.z0 <= z1) { s._q = st; out.push(s); }
        return out;
    }

    private rayList: Solid[] = [];
    /** distance along the (unit) direction d from o to the first solid or the ground, at most maxT (for the camera) */
    rayCast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): number {
        const ex = ox + dx * maxT, ez = oz + dz * maxT;
        const list = this.query(Math.min(ox, ex) - 1, Math.min(oz, ez) - 1, Math.max(ox, ex) + 1, Math.max(oz, ez) + 1, this.rayList);
        let best = maxT;
        for (const s of list) {
            if (s.cam === false) continue;
            const t = rayBox(ox, oy, oz, dx, dy, dz, s, best);
            if (t > 0.01 && t < best) best = t;
        }
        if (this.groundY !== null && dy < 0) { const tg = (this.groundY + 0.2 - oy) / dy; if (tg > 0 && tg < best) best = tg; }
        return best;
    }

    /** free the meshes' geometry (materials belong to whoever made them) */
    dispose(): void {
        for (const m of this.meshes) { m.removeFromParent(); m.geometry.dispose(); }
        this.meshes.length = 0;
        this.solids.length = 0;
        this.movers.length = 0;
        this.oriented.length = 0;
        this.grid.clear();
        this.batches.clear();
    }
}

/** slab test: entry distance into the box, or -1 */
const slab = { t0: 0, t1: 0 };
function slabAxis(o: number, d: number, lo: number, hi: number): boolean {
    if (Math.abs(d) < 1e-8) return o >= lo && o <= hi;
    let ta = (lo - o) / d, tb = (hi - o) / d;
    if (ta > tb) { const t = ta; ta = tb; tb = t; }
    if (ta > slab.t0) slab.t0 = ta;
    if (tb < slab.t1) slab.t1 = tb;
    return slab.t0 <= slab.t1;
}
function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, s: Solid, maxT: number): number {
    slab.t0 = 0; slab.t1 = maxT;
    if (!slabAxis(ox, dx, s.x0, s.x1) || !slabAxis(oy, dy, s.y0, s.y1) || !slabAxis(oz, dz, s.z0, s.z1)) return -1;
    return slab.t0;
}
