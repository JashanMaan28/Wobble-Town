// Dresses a stadium in its realm's look (CAG's RealmView.cs): lighting, textured tiles, the ground beyond the board,
// instanced ground cover (foliage.ts), scenery around the board and a pool of light so the surroundings fall into
// darkness. Visual only. The layout comes from a SeededRandom seeded by the stadium, consumed in the same order as the
// Godot game, so the same stadium is dressed the same way.

import * as THREE from 'three';
import { Animations, energy, godotify, godotOmni, godotSpot, instance, loadModel, loadTexture, playIdle, srgb, findNode } from './assets';
import { groundMaterial, waterMaterial } from './materials';
import { propPath, type RealmStyle } from './realms';
import { center, rotDeg, toWorld, type BoardShape, type Rng } from './space';

export const GROUND_Y = -0.12;      // the board stands a little proud of the meadow so the dirt sides show
export const GROUND_REACH = 14;     // tiles of ground beyond the board edge
export const WATER_Y = GROUND_Y + 0.006;
const ROAD_WIDTH = 2.4;

/** what a built realm needs each frame (lamp flicker) */
export interface RealmRuntime {
    flickers: Flicker[];
    background: THREE.Color;
}

/** Godot's looping light-energy tween: uneven steps, sine in-out, de-synced per light */
export class Flicker {
    private i = 0;
    private t = 0;
    private from: number;
    constructor(private light: THREE.PointLight, private steps: [number, number][]) { this.from = light.intensity; }
    update(dt: number): void {
        this.t += dt;
        for (;;) {
            const [target, seconds] = this.steps[this.i];
            if (this.t < seconds) {
                const x = this.t / seconds, e = -(Math.cos(Math.PI * x) - 1) / 2;
                this.light.intensity = this.from + (target - this.from) * e;
                return;
            }
            this.t -= seconds;
            this.from = target;
            this.light.intensity = target;
            this.i = (this.i + 1) % this.steps.length;
        }
    }
}

export async function buildRealm(board: THREE.Object3D, s: BoardShape, realm: RealmStyle, rng: Rng, anims: Animations, scene: THREE.Scene, highShadows: boolean): Promise<RealmRuntime> {
    const rt: RealmRuntime = { flickers: [], background: srgb(...realm.sky) };
    light(board, s, realm, scene, highShadows);
    await buildTiles(board, s, realm.id, rng);
    await buildGround(board, s, realm.id);
    if (realm.water) await buildWater(board, s, realm.id);
    if (realm.roads) await buildRoads(board, s, realm, rng, anims);
    await buildScenery(board, s, realm, rng, anims, rt);
    return rt;
}

/** sky, ambient, key + rim lights and the overhead stage light */
function light(board: THREE.Object3D, s: BoardShape, realm: RealmStyle, scene: THREE.Scene, highShadows: boolean): void {
    scene.background = null;
    board.add(new THREE.AmbientLight(srgb(...realm.ambient), energy(realm.ambientEnergy)));
    const c = center(s);
    const size = Math.max(s.width, s.height);

    const key = new THREE.DirectionalLight(srgb(...realm.key), energy(realm.keyEnergy));
    const dir = lightDir(realm.keyAngles[0], realm.keyAngles[1]);
    key.position.copy(c).addScaledVector(dir, -40);
    key.target.position.copy(c);
    key.castShadow = true;
    const reach = size / 2 + 12;
    const cam = key.shadow.camera;
    cam.left = -reach; cam.right = reach; cam.top = reach; cam.bottom = -reach; cam.near = 1; cam.far = 90;
    key.shadow.mapSize.set(highShadows ? 4096 : 2048, highShadows ? 4096 : 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    board.add(key, key.target);

    const rim = new THREE.DirectionalLight(srgb(...realm.rim), energy(realm.rimEnergy));
    rim.position.copy(c).addScaledVector(lightDir(-20, realm.keyAngles[1] + 180), -40);
    rim.target.position.copy(c);
    rim.userData.specular = 0; // RealmView.cs: LightSpecular = 0 (see home/specular.ts)
    board.add(rim, rim.target);

    const stage = godotSpot(srgb(...realm.stage), realm.stageEnergy, size * 2.5, 31);
    stage.position.copy(c).add(new THREE.Vector3(0, size * 1.6, 0));
    stage.target.position.copy(c);
    stage.castShadow = false;
    board.add(stage, stage.target);
}

/** the way a Godot light with rotation_degrees (x, y, 0) shines: its -Z axis */
function lightDir(xDeg: number, yDeg: number): THREE.Vector3 {
    const e = new THREE.Euler(THREE.MathUtils.degToRad(xDeg), THREE.MathUtils.degToRad(yDeg), 0, 'YXZ');
    return new THREE.Vector3(0, 0, -1).applyEuler(e);
}

/** tiles: dirt body + textured top, merged per material (world-space mapping, so merging changes nothing) */
export async function buildTiles(board: THREE.Object3D, s: BoardShape, realm: string, rng: Rng): Promise<void> {
    const dirt = await groundMaterial(realm, 'dirt', 1);
    const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const add = (m: THREE.Material, g: THREE.BufferGeometry) => { const l = parts.get(m); if (l) l.push(g); else parts.set(m, [g]); };
    const p = new THREE.Vector3();
    for (let x = 0; x < s.width; x++) {
        for (let y = 0; y < s.height; y++) {
            const c = { x, y };
            if (!s.contains(c)) continue;
            const light = (x + y) % 2 === 1;
            const tint = 0.93 + 0.07 * rng.next(0, 3);
            toWorld(c, p);
            p.y += rng.next(-1, 2) * 0.008;
            const body = new THREE.BoxGeometry(1, 0.3, 1).translate(p.x, p.y - 0.15, p.z);
            add(dirt, body);
            const top = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(p.x, p.y + 0.001, p.z);
            add(await groundMaterial(realm, light ? 'grass_light' : 'grass_dark', tint), top);
        }
    }
    for (const [m, gs] of parts) {
        const mesh = new THREE.Mesh(merge(gs), m);
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        board.add(mesh);
    }
}

/** merge non-indexed-compatible geometries (position, normal, uv) into one */
export function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const parts = gs.map((g) => (g.index ? g.toNonIndexed() : g));
    let n = 0;
    for (const g of parts) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    let o = 0;
    for (const g of parts) {
        pos.set(g.attributes.position.array as Float32Array, o * 3);
        nor.set(g.attributes.normal.array as Float32Array, o * 3);
        uv.set(g.attributes.uv.array as Float32Array, o * 2);
        o += g.attributes.position.count;
        g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.computeBoundingSphere();
    return out;
}

/** four slabs around the board's bounding box, so voids inside the board stay real holes */
async function buildGround(board: THREE.Object3D, s: BoardShape, realm: string): Promise<void> {
    const w = s.width, h = s.height, r = GROUND_REACH;
    const ground = await groundMaterial(realm, 'ground', 1);
    const slabs: [number, number, number, number][] = [[-r, -h - r, w + r, -h], [-r, 0, w + r, r], [-r, -h, 0, 0], [w, -h, w + r, 0]];
    const gs = slabs.map(([x0, z0, x1, z1]) => new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, GROUND_Y, (z0 + z1) / 2));
    const mesh = new THREE.Mesh(merge(gs), ground);
    mesh.receiveShadow = true;
    board.add(mesh);
}

/** is this ground point (world x, z) on one of the four roads leaving the board's edge midpoints? */
export function onRoad(realm: RealmStyle, s: { width: number; height: number }, px: number, pz: number, margin = 0): boolean {
    if (!realm.roads) return false;
    const w = s.width, h = s.height, half = ROAD_WIDTH / 2 + margin;
    const northSouth = Math.abs(px - w / 2) < half && (pz > 0 || pz < -h);
    const eastWest = Math.abs(pz + h / 2) < half && (px < 0 || px > w);
    return northSouth || eastWest;
}

async function buildWater(board: THREE.Object3D, s: BoardShape, realm: string): Promise<void> {
    const m = await waterMaterial(realm);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s.width + 2 * GROUND_REACH, s.height + 2 * GROUND_REACH).rotateX(-Math.PI / 2), m);
    mesh.position.set(s.width / 2, WATER_Y, -s.height / 2);
    mesh.receiveShadow = true;
    board.add(mesh);
}

async function buildRoads(board: THREE.Object3D, s: BoardShape, realm: RealmStyle, rng: Rng, anims: Animations): Promise<void> {
    const w = s.width, h = s.height, r = GROUND_REACH;
    if (realm.roadProp) {
        const lines: [THREE.Vector3, THREE.Vector3, number][] = [
            [new THREE.Vector3(w / 2, 0, 0), new THREE.Vector3(0, 0, 1), 0], [new THREE.Vector3(w / 2, 0, -h), new THREE.Vector3(0, 0, -1), 0],
            [new THREE.Vector3(0, 0, -h / 2), new THREE.Vector3(-1, 0, 0), 90], [new THREE.Vector3(w, 0, -h / 2), new THREE.Vector3(1, 0, 0), 90],
        ];
        for (const [start, dir, yaw] of lines) {
            for (let i = 0; i < Math.trunc(r * 0.7 / 2); i++) {
                if (i > 0 && rng.next(0, 8) === 0) continue;
                const at = start.clone().addScaledVector(dir, 1 + 2 * i);
                at.y += GROUND_Y - rng.next(0, 6) / 100;
                const node = await prop(realm.id, realm.roadProp, at, rng, 1, anims);
                node.scale.setScalar(1);
                rotDeg(node, rng.next(-2, 3), yaw + rng.next(-3, 4), rng.next(-3, 4));
                board.add(node);
            }
        }
        return;
    }
    const map = (await loadTexture(`realms/${realm.id}/textures/road.png`)).clone();
    map.needsUpdate = true;
    map.repeat.set(1, r / 2);
    const material = godotify(new THREE.MeshStandardMaterial({ map, roughness: 1, metalness: 0 }));
    const roads: [number, number, number][] = [[w / 2, r / 2, 0], [w / 2, -h - r / 2, 0], [-r / 2, -h / 2, 90], [w + r / 2, -h / 2, 90]];
    for (const [x, z, yaw] of roads) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_WIDTH, r).rotateX(-Math.PI / 2), material);
        mesh.position.set(x, GROUND_Y + 0.004, z);
        mesh.rotation.y = THREE.MathUtils.degToRad(yaw);
        mesh.receiveShadow = true;
        board.add(mesh);
    }
}

async function buildScenery(board: THREE.Object3D, s: BoardShape, realm: RealmStyle, rng: Rng, anims: Animations, rt: RealmRuntime): Promise<void> {
    const count = Math.trunc((s.width + s.height) * 3 * realm.sceneryDensity);
    for (let i = 0; i < count; i++) {
        const near = i % 3 !== 0;
        const dist = near ? rng.next(60, 300) / 100 : rng.next(400, 900) / 100 + realm.tallSetback;
        const along = rng.next(-100, 1100) / 1000;
        let pos: THREE.Vector3;
        switch (rng.next(0, 4)) {
            case 0: pos = new THREE.Vector3(along * s.width, 0, dist); break;
            case 1: pos = new THREE.Vector3(along * s.width, 0, -s.height - dist); break;
            case 2: pos = new THREE.Vector3(-dist, 0, -along * s.height); break;
            default: pos = new THREE.Vector3(s.width + dist, 0, -along * s.height);
        }
        const id = rng.pick(near ? realm.lowScenery : realm.tallScenery);
        const road = onRoad(realm, s, pos.x, pos.z, near ? 0.3 : 0.9);
        const scale = sceneryScale(id, near, rng);
        if (road) continue;
        pos.y += GROUND_Y;
        board.add(await prop(realm.id, id, pos, rng, scale, anims));
    }
    if (realm.landmarks) await landmarks(board, s, realm, rng, anims, rt);
    if (realm.edgeProp) await edgeProps(board, s, realm, realm.edgeProp, rng, anims, rt);
    if (realm.ringProp) await rings(board, s, realm.id, realm.ringProp, rng, anims);
}

function sceneryScale(id: string, near: boolean, rng: Rng): number {
    switch (id) {
        case 'boulder': return rng.next(25, 71) / 100;
        case 'sharp_rock': return rng.next(110, 191) / 100;
        case 'tree': return 1 + rng.next(0, 40) / 100;
        case 'hollow_tree': return 0.95 + rng.next(0, 40) / 100;
        case 'stump': return near ? 0.8 + rng.next(0, 40) / 100 : 1.3 + rng.next(0, 50) / 100;
        case 'root_arch': return 0.8 + rng.next(0, 60) / 100;
        case 'toadstool': return 0.7 + rng.next(0, 60) / 100;
        case 'gibbet': return 0.9 + rng.next(0, 25) / 100;
        case 'dead_tree': return 0.9 + rng.next(0, 40) / 100;
        case 'crate_heap': return 0.6 + rng.next(0, 30) / 100;
        case 'drowned_tree': return 0.9 + rng.next(0, 40) / 100;
        case 'snag': return near ? 0.7 + rng.next(0, 30) / 100 : 1.1 + rng.next(0, 40) / 100;
        default: return 1;
    }
}

async function edgeProps(board: THREE.Object3D, s: BoardShape, realm: RealmStyle, id: string, rng: Rng, anims: Animations, rt: RealmRuntime): Promise<void> {
    const w = s.width, h = s.height;
    const perimeter = 2 * (w + h);
    const count = Math.max(4, Math.trunc(perimeter / 6.5));
    const c = center(s);
    for (let i = 0; i < count; i++) {
        const t = (i + 0.5 + rng.next(-20, 21) / 100) / count * perimeter;
        const gap = 0.75 + rng.next(0, 30) / 100;
        const at = (t: number) => t < w ? new THREE.Vector3(t, 0, gap)
            : t < w + h ? new THREE.Vector3(w + gap, 0, -(t - w))
                : t < 2 * w + h ? new THREE.Vector3(w - (t - w - h), 0, -h - gap)
                    : new THREE.Vector3(-gap, 0, -(t - 2 * w - h));
        let pos = at(t);
        if (onRoad(realm, s, pos.x, pos.z, 0.4)) pos = at((t + ROAD_WIDTH + 1) % perimeter);
        const node = await prop(realm.id, id, pos.clone().setY(GROUND_Y), rng, 1, anims);
        const to = c.clone().sub(pos);
        node.rotation.set(0, Math.atan2(to.x, to.z) + rng.next(-25, 26) * Math.PI / 180, 0, 'YXZ');
        glow(node, 1.6, 3.2, rt, realm.edgeLight);
        board.add(node);
    }
}

/** a gently flickering light on the model's `*_light` empty (lantern, brazier, candles, captive wisp) */
function glow(node: THREE.Object3D, godotEnergy: number, range: number, rt: RealmRuntime, color?: readonly [number, number, number]): void {
    const anchor = findNode(node, '_light');
    if (!anchor) return;
    const light = godotOmni(color ? srgb(...color) : srgb(1, 0.7, 0.36), godotEnergy, range, 1.4);
    anchor.add(light);
    // Godot reads the node's position before it's placed in the board (the node's own position)
    const t = Math.abs(node.position.x * 0.37 + node.position.z * 0.23) % 0.2;
    const e = energy(godotEnergy);
    rt.flickers.push(new Flicker(light, [[e * 1.1, 0.18 + t], [e * 0.82, 0.11], [e * 1.04, 0.22], [e * 0.9, 0.09 + t / 2], [e, 0.16]]));
}

async function landmarks(board: THREE.Object3D, s: BoardShape, realm: RealmStyle, rng: Rng, anims: Animations, rt: RealmRuntime): Promise<void> {
    const w = s.width, h = s.height;
    let road = rng.next(0, 4);
    for (const { id, near, far, verge } of realm.landmarks ?? []) {
        const dist = near + (far - near) * rng.next(0, 100) / 100;
        const side = (rng.next(0, 2) * 2 - 1) * (ROAD_WIDTH / 2 + verge);
        let pos: THREE.Vector3, toRoad: THREE.Vector3;
        switch (road) {
            case 0: pos = new THREE.Vector3(w / 2 + side, 0, dist); toRoad = new THREE.Vector3(-side, 0, 0); break;
            case 1: pos = new THREE.Vector3(w / 2 + side, 0, -h - dist); toRoad = new THREE.Vector3(-side, 0, 0); break;
            case 2: pos = new THREE.Vector3(-dist, 0, -h / 2 + side); toRoad = new THREE.Vector3(0, 0, -side); break;
            default: pos = new THREE.Vector3(w + dist, 0, -h / 2 + side); toRoad = new THREE.Vector3(0, 0, -side);
        }
        road = (road + 1) % 4;
        const node = await prop(realm.id, id, pos.setY(GROUND_Y), rng, 1, anims);
        node.rotation.set(0, Math.atan2(toRoad.x, toRoad.z) + rng.next(-15, 16) * Math.PI / 180, 0, 'YXZ');
        glow(node, 0.9, 2, rt);
        board.add(node);
    }
}

async function rings(board: THREE.Object3D, s: BoardShape, realm: string, id: string, rng: Rng, anims: Animations): Promise<void> {
    const n = 2 + Math.trunc((s.width + s.height) / 8);
    for (let r = 0; r < n; r++) {
        const dist = rng.next(150, 450) / 100;
        const along = rng.next(0, 1000) / 1000;
        let c: THREE.Vector3;
        switch (rng.next(0, 4)) {
            case 0: c = new THREE.Vector3(along * s.width, 0, dist); break;
            case 1: c = new THREE.Vector3(along * s.width, 0, -s.height - dist); break;
            case 2: c = new THREE.Vector3(-dist, 0, -along * s.height); break;
            default: c = new THREE.Vector3(s.width + dist, 0, -along * s.height);
        }
        const radius = rng.next(55, 95) / 100;
        const k = rng.next(6, 10);
        for (let i = 0; i < k; i++) {
            if (rng.next(0, 10) === 0) continue;
            const a = i * Math.PI * 2 / k + rng.next(-15, 16) / 100;
            const at = c.clone().add(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(radius * (0.9 + rng.next(0, 20) / 100)));
            at.y += GROUND_Y;
            const scale = 0.75 + rng.next(0, 45) / 100;
            board.add(await prop(realm, id, at, rng, scale, anims));
        }
        const l = godotOmni(srgb(0.55, 1, 0.4), 1.1, 2.2, 1);
        l.position.copy(c).setY(0.35);
        board.add(l);
    }
}

/** one scenery prop: random yaw (rocks lean), random size, its idle started at a point derived from where it stands */
export async function prop(realm: string, id: string, position: THREE.Vector3, rng: Rng, scale: number, anims: Animations): Promise<THREE.Object3D> {
    const g = await loadModel(propPath(realm, id));
    const node = g ? instance(g, anims) : new THREE.Group();
    playIdle(node, anims, Math.abs(position.x * 7.3 + position.z * 3.1) % 1);
    node.position.copy(position);
    const tilt = id === 'boulder' || id === 'sharp_rock' ? 10 : 0;
    const rx = rng.next(-tilt, tilt + 1), ry = rng.next(0, 360), rz = rng.next(-tilt, tilt + 1);
    rotDeg(node, rx, ry, rz);
    node.scale.setScalar(scale * (0.85 + rng.next(0, 30) / 100));
    return node;
}

export { center };
