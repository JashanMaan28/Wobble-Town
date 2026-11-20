// A realm as a tabletop model for the main page and medal road (CAG's RealmDiorama.cs): an 8×8 board with a strip of
// its ground on a chamfered stone plinth, lit by its own stage light, with the realm's name on a plaque at the front
// corner. Built realms reuse the match's own pieces: realmView tiles and props, foliage (short reach), the realm's
// obstacle and the piece models with their idle animations. Realms not reached yet get flat tiles in their theme
// colours and a padlock. Full size (1 unit = 1 tile); the main-page camera zooms out instead, so the world-space
// ground textures keep their scale. Origin = board centre on the tile tops.

import * as THREE from 'three';
import { SeededRandom } from '../core/seededRandom';
import { godotSpot, type Animations } from '../view/assets';
import { buildFoliage } from '../view/foliage';
import { groundMaterial, waterMaterial } from '../view/materials';
import { obstacle, perk, pieceView, type SideName } from '../view/pieces';
import { GROUND_Y, WATER_Y, buildTiles, prop } from '../view/realmView';
import { ALL_REALMS, realmById } from '../view/realms';
import { toWorld, type BoardShape, type XY } from '../view/space';
import type { RealmTheme } from './realmTheme';
import { BONE, BONE_DIM, GOLD, approach, darkened, hex, linear, matte, rot } from './style';
import { Text3D } from './text3d';
import { bounds, loadUi, standIn } from './uiAssets';

export const TILES = 8;
export const HALF = 5.6;     // plinth half-width: board half (4) + apron
export const CHAMFER = 0.8;  // corner cut; keeps the foliage's rounded corners on the plinth
const FOLIAGE_REACH = 1.25;

const FRONT = new THREE.Vector3(1, 0, 1).normalize(); // toward the main-page camera
const PLAQUE = new THREE.Vector3(5.28, -0.5, 5.28);

/** realms whose art exists (ground textures and props) */
export function isBuilt(realm: string): boolean {
    return ALL_REALMS.some((r) => r.id === realm);
}

/** the diorama's 8×8 stadium: one obstacle, one mana shrine */
const STADIUM: BoardShape = {
    width: TILES, height: TILES, voidCount: 0, obstacleCount: 1,
    contains: (c: XY) => c.x >= 0 && c.y >= 0 && c.x < TILES && c.y < TILES,
    isObstacle: (c: XY) => c.x === 1 && c.y === 4,
};

// scenery on the plinth edges, in board space (x 0..8, z -8..0): low props in front, an oak on each side corner.
// Laid out for the meadow's own props; another realm swaps in its tall and low scenery slot by slot, its tall props
// sized to the oak's height (2.5 m at 1x), so every realm's model keeps the same composition.
const PROPS: [string, number, number, number][] = [
    ['tree', 8.85, -8.85, 0.72],
    ['tree', -0.95, -0.2, 0.58],
    ['bush', -1.05, -5.4, 0.8],
    ['sharp_rock', -1.0, -2.6, 1.2],
    ['bush', 3.1, -9.05, 0.85],
    ['boulder', 0.6, -9.0, 0.5],
    ['sharp_rock', 6.2, -9.05, 1.1],
    ['bush', 9.05, -3.4, 0.65],
    ['boulder', 9.0, -1.0, 0.4],
    ['sharp_rock', 1.4, 1.0, 0.9],
];

// a game in progress: White near the camera, Black's Dragon rearing at the back
const PIECES: [string, SideName, number, number][] = [
    ['king', 'White', 4, 0], ['bishop', 'White', 5, 1], ['knight', 'White', 2, 2],
    ['pawn', 'White', 3, 3], ['pawn', 'White', 4, 2], ['archer', 'White', 6, 2],
    ['king', 'Black', 4, 7], ['dragon', 'Black', 3, 6], ['wraith', 'Black', 5, 5],
    ['skeleton', 'Black', 2, 5], ['pawn', 'Black', 4, 5],
];

export class RealmDiorama {
    readonly root = new THREE.Group();
    /** everything; lifted a little on hover */
    private content = new THREE.Group();
    private hint!: Text3D;
    private hover = 0;
    private hoverTarget = 0;
    /** show "View medal road" under the plaque while hovered (main page only) */
    hintOnHover = false;

    private constructor(readonly theme: RealmTheme, readonly locked: boolean) {
        this.root.name = `Diorama_${theme.id}`;
        this.content.name = 'Content';
        this.root.add(this.content);
    }

    static async build(theme: RealmTheme, name: string, locked: boolean, seed: number, anims: Animations): Promise<RealmDiorama> {
        const d = new RealmDiorama(theme, locked);
        const built = isBuilt(theme.id) && !locked;
        const rng = new SeededRandom(seed);

        await d.buildPlinth(built, anims);
        const board = new THREE.Group(); // board space → centred
        board.name = 'Board';
        board.position.set(-TILES / 2, 0, TILES / 2);
        d.content.add(board);
        if (built) await buildRealm(board, theme.id, rng, anims);
        else await buildPlaceholder(board, theme, locked, rng, anims);

        // the match's "stage light", sized for one board
        const stage = godotSpot(linear(theme.stageLight), locked ? 1.9 : 3.2, TILES * 2.5, 31);
        stage.position.set(0, TILES * 1.6, 0);
        stage.target.position.set(0, 0, 0);
        stage.castShadow = false;
        d.content.add(stage, stage.target);

        const plaque = new Text3D(name.toUpperCase(), 0.46, locked ? BONE_DIM : BONE);
        plaque.position.copy(PLAQUE).addScaledVector(FRONT, 0.13).add(new THREE.Vector3(0, 0.02, 0));
        rot(plaque, 0, 45);
        d.content.add(plaque);
        d.hint = new Text3D('VIEW MEDAL ROAD', 0.3, GOLD);
        d.hint.alpha = 0;
        d.hint.position.copy(PLAQUE).addScaledVector(FRONT, 0.4).add(new THREE.Vector3(0, -0.62, 0));
        rot(d.hint, 0, 45);
        d.content.add(d.hint);
        return d;
    }

    /** is a world point (on the board plane) over this model's plinth? */
    contains(world: THREE.Vector3): boolean {
        const x = Math.abs(world.x - this.root.position.x), z = Math.abs(world.z - this.root.position.z);
        return x <= HALF && z <= HALF && x + z <= 2 * HALF - CHAMFER;
    }

    setHover(on: boolean): void { this.hoverTarget = on ? 1 : 0; }

    update(dt: number): void {
        this.hover = approach(this.hover, this.hoverTarget, 14, dt);
        this.content.position.set(0, 0.16 * this.hover, 0);
        this.hint.alpha = this.hintOnHover ? this.hover : 0;
    }

    private async buildPlinth(built: boolean, anims: Animations): Promise<void> {
        const model = await loadUi('diorama_plinth', false, anims);
        if (model) this.content.add(model);
        else {
            const stone = matte(hex('#4a4a52'));
            this.content.add(prism(octagon(HALF, CHAMFER), -0.95 + 0.2, GROUND_Y - 0.01, stone));
            this.content.add(prism(octagon(HALF + 0.18, CHAMFER + 0.1), -0.95, -0.95 + 0.2, matte(hex('#3a3a42'))));
            const plate = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.62, 0.22), matte(hex('#5c5c63')));
            plate.position.copy(PLAQUE);
            rot(plate, 0, 45);
            this.content.add(plate);
        }

        // the ground strip around the board: the realm's own floor texture, or its theme colour
        const top = octagon(HALF - 0.2, CHAMFER - 0.08);
        const material = built ? await groundMaterial(this.theme.id, 'ground', 1) : matte(this.locked ? darkened(this.theme.ground, 0.35) : this.theme.ground);
        this.content.add(cap(top, GROUND_Y, material));
        if (built && realmById(this.theme.id).water) this.content.add(cap(top, WATER_Y, await waterMaterial(this.theme.id))); // bog pools
    }
}

async function buildRealm(board: THREE.Object3D, realm: string, rng: SeededRandom, anims: Animations): Promise<void> {
    const style = realmById(realm);
    await buildTiles(board, STADIUM, realm, rng);
    await buildFoliage(board, STADIUM, style, rng, FOLIAGE_REACH);

    let low = 0;
    for (const [id, x, z, scale] of PROPS) {
        const tall = id === 'tree';
        const own = style.lowScenery.includes(id) || style.tallScenery.includes(id);
        const pick = own ? id : tall ? style.tallScenery[0] : style.lowScenery[low++ % style.lowScenery.length];
        const node = await prop(realm, pick, new THREE.Vector3(x, GROUND_Y, z), rng, scale, anims);
        if (tall && !own) node.scale.multiplyScalar(2.5 / Math.max(heightOf(node), 0.5));
        board.add(node);
    }

    const ob = await obstacle(style.obstacle, 9, anims);
    ob.position.add(toWorld({ x: 1, y: 4 }));
    board.add(ob);
    const shrine = await perk('ManaShrine', anims);
    shrine.position.add(toWorld({ x: 6, y: 4 }));
    board.add(shrine);

    for (const [id, side, x, y] of PIECES) {
        const view = await pieceView(id, side, anims);
        view.position.copy(toWorld({ x, y }));
        board.add(view);
    }
}

/** height of a freshly loaded model at scale 1 (its meshes' bounds through their local transforms) */
function heightOf(model: THREE.Object3D): number {
    const saved = model.matrix.clone();
    const p = model.position.clone(), q = model.quaternion.clone(), s = model.scale.clone();
    model.position.set(0, 0, 0); model.quaternion.identity(); model.scale.set(1, 1, 1);
    model.updateMatrixWorld(true);
    const top = Math.max(0, bounds(model, model).max.y);
    model.position.copy(p); model.quaternion.copy(q); model.scale.copy(s); model.matrix.copy(saved);
    model.updateMatrixWorld(true);
    return top;
}

/** a realm without art yet: its theme's two tile shades, dimmed when locked, and a padlock on top */
async function buildPlaceholder(board: THREE.Object3D, theme: RealmTheme, locked: boolean, rng: SeededRandom, anims: Animations): Promise<void> {
    const dim = locked ? 0.72 : 1;
    const light = matte(darkened(theme.tileLight, 1 - dim));
    const dark = matte(darkened(theme.tileDark, 1 - dim));
    const body = new THREE.BoxGeometry(1, 0.3, 1);
    for (let x = 0; x < TILES; x++) {
        for (let y = 0; y < TILES; y++) {
            const tile = new THREE.Mesh(body, (x + y) % 2 === 1 ? light : dark);
            tile.position.copy(toWorld({ x, y })).add(new THREE.Vector3(0, -(0.15 - rng.next(-1, 2) * 0.008), 0));
            tile.castShadow = tile.receiveShadow = true;
            board.add(tile);
        }
    }
    if (!locked) return;

    const padlock = (await loadUi('lock', false, anims)) ?? standIn(new THREE.Vector3(1.1, 1.3, 0.35), hex('#42464d'), 'LOCKED', false);
    padlock.position.copy(toWorld({ x: 4, y: 4 })).add(new THREE.Vector3(-0.5, 0, 0.5)); // board centre
    rot(padlock, 0, 45);
    board.add(padlock);
}

/** chamfered square outline in XZ (8 corners) */
export function octagon(half: number, chamfer: number): [number, number][] {
    return [
        [half, -half + chamfer], [half, half - chamfer], [half - chamfer, half], [-half + chamfer, half],
        [-half, half - chamfer], [-half, -half + chamfer], [-half + chamfer, -half], [half - chamfer, -half],
    ];
}

/** a flat polygon at height y (convex outline, fan-triangulated), facing up */
export function cap(outline: [number, number][], y: number, material: THREE.Material): THREE.Mesh {
    const pos: number[] = [];
    const [a, b] = outline[0];
    for (let i = 1; i < outline.length - 1; i++) {
        const [c, d] = outline[i], [e, f] = outline[i + 1];
        pos.push(a, y, b, e, y, f, c, y, d); // the outline runs clockwise seen from above: reversed for three's winding
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    return mesh;
}

/** a closed vertical prism from a convex outline, flat-shaded with outward normals (the plinth's stand-in) */
function prism(outline: [number, number][], y0: number, y1: number, material: THREE.MeshStandardMaterial): THREE.Mesh {
    const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, y1, 0);
    material.side = THREE.DoubleSide; // winding-proof
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
}
