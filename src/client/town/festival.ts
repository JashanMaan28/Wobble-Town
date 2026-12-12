// The plaza's seaside festival dressing, modelled in Sculta (art/sculta/festival.sculta -> public/town/festival.glb):
// striped garland posts with a paper lantern on an arm, bunting strings of pennants and warm festoon bulbs slung
// between them, barrel planters and swallowtail banners on the lamp posts. The file also holds the clipped hedge
// block the Kit swaps in for its plain hedge boxes (festivalHedge).
//
// festival.glb loads with the town's other files (models.ts). The builder records where everything goes while
// it builds; when the file arrives each part becomes one InstancedMesh for the whole plaza (a dozen draw calls in all),
// and the strings themselves are one merged mesh drawn at once. All of it is looks only: the builder adds the posts'
// and planters' collision boxes itself. Simple posts and planters stand in until their models arrive.
//
// The lanterns and bulbs follow the town's lamps: the bulbs use the lamp material itself, and the lanterns' warm glow
// is turned up and down with it (dim coloured paper by day, glowing at night).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TownBuildContext } from './build';
import { townMaterial, townModelsLoaded, townPiece, whenTownModels } from './models';

/** the bunting's colours: tangerine, seafoam, sunflower, coral, sky and cream */
export const BUNTING = ['#ff8a2b', '#5fd3b0', '#ffd23f', '#ff5a6e', '#3fb6e8', '#fbeedd'] as const;

/** each model's nodes, and how far from the camera it is still drawn */
const SETS = {
    post: { nodes: ['post_base', 'post_pole', 'post_stripe', 'post_rope', 'post_gold', 'post_arm', 'lantern_ink', 'lantern_paper'], far: 300 },
    pennant: { nodes: ['pennant'], far: 260 },
    bulb: { nodes: ['bulb_glass', 'bulb_socket'], far: 240 },
    planter: { nodes: ['planter_body', 'planter_band', 'planter_rim', 'planter_soil'], far: 240 },
    banner: { nodes: ['banner_arm', 'banner_cloth', 'banner_emblem'], far: 300 },
} as const;
type SetName = keyof typeof SETS;

interface Placed { m: THREE.Matrix4; col: THREE.Color | null }

/** the strings' sag and spacing */
const PENNANT_STEP = 1.45;

export class Festival {
    private placed: Record<SetName, Placed[]> = { post: [], pennant: [], bulb: [], planter: [], banner: [] };
    private ropes: THREE.BufferGeometry[] = [];
    private d = new THREE.Object3D();
    private flushed = false;

    constructor(private c: TownBuildContext, private lamp: THREE.Material) {}

    private put(set: SetName, x: number, y: number, z: number, yaw: number, s = 1, col: string | null = null): void {
        const d = this.d;
        d.position.set(x, y, z); d.rotation.set(0, yaw, 0); d.scale.setScalar(s); d.updateMatrix();
        this.placed[set].push({ m: d.matrix.clone(), col: col ? new THREE.Color(col) : null });
    }

    /** where a post's string is tied on (the gold ring under its finial) */
    static readonly TIE_Y = 7.45;

    /** a garland post at (x, z); its lantern arm points along yaw (0 = +x, turning as rotation.y does) */
    post(x: number, z: number, yaw: number, y = 0): void { this.put('post', x, y, z, yaw); }

    /** a barrel planter (flowers go on top at y + 1.2 * s) */
    planter(x: number, z: number, yaw: number, s = 1, y = 0): void { this.put('planter', x, y, z, yaw, s); }

    /** a banner hung on a lamp post at (x, z), flying out along yaw */
    banner(x: number, z: number, yaw: number, color: string, y = 0): void { this.put('banner', x, y, z, yaw, 1, color); }

    /**
     * A bunting string from a to b (each a tie point), sagging `sag` in the middle: pennants in turn with festoon
     * bulbs, the colours running on from `first` (so neighbouring strings don't start alike).
     */
    string(ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag: number, first = 0): void {
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        const yaw = Math.atan2(-dz, dx);
        const at = (t: number) => new THREE.Vector3(ax + dx * t, ay + (by - ay) * t - 4 * sag * t * (1 - t), az + dz * t);
        // the cord: a thin tube along the curve
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 16; i++) pts.push(at(i / 16));
        const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.05, 4, false);
        tube.deleteAttribute('uv');
        this.ropes.push(tube);
        // pennants with a bulb between each pair (keep clear of the posts at either end)
        const n = Math.max(2, Math.floor((len - 1.6) / PENNANT_STEP));
        for (let i = 0; i < n; i++) {
            const t = (0.8 + (i + 0.5) * (len - 1.6) / n) / len, p = at(t);
            this.put('pennant', p.x, p.y + 0.02, p.z, yaw, 1, BUNTING[(first + i) % BUNTING.length]!);
            if (i < n - 1) { const q = at((0.8 + (i + 1) * (len - 1.6) / n) / len); this.put('bulb', q.x, q.y, q.z, yaw); }
        }
    }

    /** make the meshes: the strings now, the models when festival.glb is here (call once, after everything is placed) */
    flush(): void {
        if (this.flushed) return;
        this.flushed = true;
        const { c } = this;
        if (this.ropes.length) {
            const geo = mergeGeometries(this.ropes, false);
            for (const g of this.ropes) g.dispose();
            this.ropes = [];
            if (geo) {
                const rope = c.addMesh(new THREE.Mesh(c.lib.own(geo), c.lib.own(new THREE.MeshStandardMaterial({ color: '#7a5a3c', roughness: 0.9 }))));
                rope.castShadow = false; rope.receiveShadow = false;
                rope.matrixAutoUpdate = false; rope.updateMatrix();
            }
        }
        this.standIn('post', 'post_pole', 0.27, 8);
        this.standIn('planter', 'planter_body', 1.1, 1.25);
        whenTownModels(() => this.build());
    }

    private standIn(set: 'post' | 'planter', node: string, radius: number, height: number): void {
        const placements = this.placed[set];
        if (!placements.length || (townModelsLoaded() && townPiece('festival', node))) return;
        const geometry = this.c.lib.own(new THREE.CylinderGeometry(radius, radius, height, 8).translate(0, height / 2, 0));
        const mesh = this.c.addMesh(new THREE.InstancedMesh(geometry, this.material(set === 'post' ? 'cream' : 'inkteal'), placements.length));
        placements.forEach((placement, index) => mesh.setMatrixAt(index, placement.m));
        whenTownModels(() => { if (townPiece('festival', node)) mesh.removeFromParent(); });
    }

    /** the look for a material name in festival.glb (models.ts: the fountain's glazes and the festival's own) */
    private material(name: string): THREE.Material {
        return townMaterial(name, <T extends { dispose(): void }>(x: T) => this.c.lib.own(x), this.lamp);
    }

    private build(): void {
        const { c } = this;
        const lampM = this.lamp as THREE.MeshStandardMaterial;
        for (const name of Object.keys(SETS) as SetName[]) {
            const list = this.placed[name];
            if (!list.length) continue;
            // the set's nodes by material: one mesh each
            const byMat = new Map<string, THREE.BufferGeometry[]>();
            for (const node of SETS[name].nodes) {
                const p = townPiece('festival', node);
                if (!p) continue;
                const l = byMat.get(p.mat) ?? []; l.push(p.geo); byMat.set(p.mat, l);
            }
            for (const [matName, geos] of byMat) {
                const parts = geos.map((g) => { const k = geos.length > 1 && g.index ? g.toNonIndexed() : g.clone(); for (const a of Object.keys(k.attributes)) if (a !== 'position' && a !== 'normal') k.deleteAttribute(a); return k; });
                const geo = parts.length === 1 ? parts[0]! : mergeGeometries(parts, false);
                if (parts.length > 1) for (const g of parts) g.dispose();
                if (!geo) continue;
                const mat = this.material(matName);
                const im = new THREE.InstancedMesh(c.lib.own(geo), mat, list.length);
                const tinted = matName === 'pennant' || matName === 'banner';
                list.forEach((p, i) => { im.setMatrixAt(i, p.m); if (tinted) im.setColorAt(i, p.col ?? new THREE.Color('#ffffff')); });
                // the small bright bits cast no shadow (they'd only speckle the paving)
                im.castShadow = !(matName === 'glow' || matName === 'lantern' || name === 'bulb' || name === 'pennant');
                im.receiveShadow = matName !== 'glow' && matName !== 'lantern';
                if (matName === 'lantern') {
                    // dim paper by day, a warm glow when the town's lamps come on
                    const lm = mat as THREE.MeshStandardMaterial;
                    im.onBeforeRender = () => { lm.emissiveIntensity = 0.18 + Math.max(0, lampM.emissiveIntensity - 0.2) * 0.6; };
                }
                im.computeBoundingSphere();
                c.addMesh(im);
                c.cull?.(im, SETS[name].far);
            }
        }
    }
}

/** the hedge block from festival.glb, fitted to a 1 x 1 x 1 box round the origin (the Kit scales it per piece); null if missing */
export function festivalHedge(): THREE.BufferGeometry | null {
    const p = townPiece('festival', 'hedge');
    if (!p) return null;
    const g = p.geo.clone();
    g.computeBoundingBox();
    const b = g.boundingBox!, size = b.getSize(new THREE.Vector3()), mid = b.getCenter(new THREE.Vector3());
    g.translate(-mid.x, -mid.y, -mid.z);
    g.scale(1 / size.x, 1 / size.y, 1 / size.z);
    g.computeBoundingSphere();
    return g;
}
