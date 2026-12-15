// The plane: the airfield on the east of the island with its parked plane, flying your own (planePhysics.ts), the chase
// camera, and everyone else's planes drawn around them from their movement (st 'fly', veh 50, pitch and roll).

import * as THREE from 'three';
import { lerp, angLerp } from '../../engine/math';
import type { Solid, World } from '../../engine/world';
import type { TownBuildContext } from '../build';
import type { Remote } from '../remotes';
import type { Pose } from '../move';
import type { PlaneMesh, VehicleParts } from './models';
import { RUNWAY } from '../layout';
import { AIRFIELD, PL_WHEEL, PLANE_TAG, parkedPlane, planeColor, stepPlane, type PlaneBody, type PlaneEvent, type PlaneInput } from './planePhysics';

/** turn an object the way a plane points: yaw, then pitch (nose up = +), then roll */
export function orientPlane(o: THREE.Object3D, yaw: number, pitch: number, roll: number): void {
    o.rotation.order = 'YXZ';
    o.rotation.set(-pitch, yaw, roll);
}

/** undo orientPlane on a character's root (it only turns about y again) */
export function levelOut(o: THREE.Object3D): void {
    o.rotation.order = 'XYZ';
    o.rotation.x = 0; o.rotation.z = 0;
}

interface RemotePlane { mesh: PlaneMesh; pitch: number; roll: number; on: boolean }

/**
 * The parked plane's solid parts in its own frame (x across, z toward the nose: lx0, lz0, lx1, lz1, then the bottom and
 * top above the ground), from the mesh in models.ts: the fuselage from the tail to the propeller (nobody fits under
 * it), the wings you can hop up onto, the tailplane and the fin.
 */
export const PARKED_PLANE_BOXES: readonly (readonly [number, number, number, number, number, number])[] = [
    [-1.75, -8.1, 1.75, 8.9, 0, 3.8],
    [1.75, 1.2, 9, 4.8, 2.0, 2.4], [-9, 1.2, -1.75, 4.8, 2.0, 2.4],
    [-3.5, -8.7, 3.5, -6.5, 3.25, 3.55],
    [-0.3, -9, 0.3, -6.6, 3.8, 6.6],
];

/** the parked plane's boxes carry this tag (the plane you fly out of its spot doesn't crash into them) */
export { PLANE_TAG } from './planePhysics';

/** a box in the frame of something at (x, z) turned yaw (a quarter turn at a time) in world x0, z0, x1, z1 */
export function quarterTurnBox(x: number, z: number, yaw: number, lx0: number, lz0: number, lx1: number, lz1: number): [number, number, number, number] {
    const q = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2), c = Math.round(Math.cos(q)), s = Math.round(Math.sin(q));
    const ax = x + c * lx0 + s * lz0, az = z - s * lx0 + c * lz0, bx = x + c * lx1 + s * lz1, bz = z - s * lx1 + c * lz1;
    return [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
}

export class Planes {
    /** my plane while I fly it */
    readonly body: PlaneBody = parkedPlane({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, thr: 0, ground: true, mx: 0, my: 0 });
    private prev = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
    readonly drawn = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
    on = false;
    private mesh: PlaneMesh | null = null;
    private meshColor = '';
    park: PlaneMesh | null = null;
    private remote = new Map<string, RemotePlane>();
    private camV = new THREE.Vector3();
    private lookV = new THREE.Vector3();

    constructor(private parts: VehicleParts, private parent: THREE.Object3D) {}

    /** the runway, the windsock, the sign, the parked plane and its Fly prompt (the old plBuildTown) */
    build(c: TownBuildContext, board: () => void): void {
        const { world: W, M, cmat } = c, deco = W.deco.bind(W), solid = W.solid.bind(W);
        const { x: X, z0: Z0, z1: Z1, half: H } = RUNWAY, { parkX, parkZ, yaw } = AIRFIELD;
        // a grass runway (as in the picture) with centre dashes, edge lights, threshold bars, a windsock and a sign
        deco(X - H, 0, Z0, X + H, 0.05, Z1, cmat('#78c454', { rough: 1 }));
        for (let z = Z0 + 26; z < Z1 - 26; z += 16) deco(X - 0.5, 0.05, z, X + 0.5, 0.08, z + 8, M.white);
        const edge = cmat('#ffd23f', { emissive: '#ffb000', ei: 0.6 });
        for (const s of [-1, 1]) {
            deco(X + s * (H - 1.2) - 0.2, 0.05, Z0 + 4, X + s * (H - 1.2) + 0.2, 0.08, Z1 - 4, M.white);
            for (let z = Z0; z <= Z1; z += 24) deco(X + s * (H + 0.8) - 0.3, 0, z - 0.3, X + s * (H + 0.8) + 0.3, 0.7, z + 0.3, edge);
        }
        for (const zc of [Z0 + 8, Z1 - 8]) for (let k = 0; k < 6; k++) deco(X - 9 + k * 3.4, 0.05, zc - 4, X - 7.6 + k * 3.4, 0.08, zc + 4, M.white);
        solid(X - H - 6, 0, Z0 + 12, X - H - 5.4, 9, Z0 + 12.6, M.metal);
        const sock = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.ConeGeometry(0.9, 4, 12, 1, true)), c.lib.own(new THREE.MeshStandardMaterial({ color: '#ff7a1a', roughness: 0.8, side: THREE.DoubleSide }))));
        sock.rotation.x = Math.PI / 2; sock.position.set(X - H - 5.7, 8.4, Z0 + 14.6);
        const SX = X - H - 4, SZ = parkZ + 12;
        for (const dz of [-7, 7]) solid(SX - 0.4, 0, SZ + dz - 0.4, SX + 0.4, 9, SZ + dz + 0.4, cmat('#3a4a7a'));
        deco(SX - 0.2, 6, SZ - 8, SX + 0.2, 10, SZ + 8, cmat('#1d3fa8'));
        c.addSign(SX - 0.25, 8, SZ, 15, 3.6, c.signTex('AIRFIELD', 'PRESS E BY THE PLANE TO FLY', '#1d3fa8'), -Math.PI / 2);
        c.addSign(SX + 0.25, 8, SZ, 15, 3.6, c.signTex('AIRFIELD', 'W/S THROTTLE · A/D TURN', '#1d3fa8'), Math.PI / 2);
        // the parked plane, nose up the runway
        const park = this.park = this.parts.plane('#e63946');
        park.root.position.set(parkX, PL_WHEEL, parkZ); park.root.rotation.y = yaw;
        this.parent.add(park.root);
        for (const b of PARKED_PLANE_BOXES) {
            const [x0, z0, x1, z1] = quarterTurnBox(parkX, parkZ, yaw, b[0], b[1], b[2], b[3]);
            solid(x0, b[4], z0, x1, b[5], z1, null, { tag: PLANE_TAG });
        }
        c.addInteractable({ x: parkX - 6, y: 0, z: parkZ, r: 9, h: 6, text: 'Fly', obj: 'Plane', act: board, enabled: () => !this.on });
    }

    /** climb in at the airfield; `who` picks the colour */
    start(who: string): void {
        this.on = true;
        parkedPlane(this.body);
        this.snap();
        const col = planeColor(who);
        if (!this.mesh || this.meshColor !== col) {
            if (this.mesh) this.mesh.root.removeFromParent();
            this.mesh = this.parts.plane(col); this.meshColor = col;
        }
        this.parent.add(this.mesh.root);
        if (this.park) this.park.root.visible = false;
        this.draw(1, 0);
    }

    stop(): void {
        this.on = false;
        this.mesh?.root.removeFromParent();
        if (this.park) this.park.root.visible = true;
    }

    private snap(): void { const b = this.body, p = this.prev; p.x = b.x; p.y = b.y; p.z = b.z; p.yaw = b.yaw; p.pitch = b.pitch; p.roll = b.roll; }

    step(dt: number, inp: PlaneInput, world: World, scratch: Solid[]): PlaneEvent {
        this.snap();
        return stepPlane(this.body, dt, inp, world, scratch);
    }

    /** draw my plane between the last two steps */
    draw(alpha: number, dt: number): void {
        const b = this.body, p = this.prev, d = this.drawn;
        d.x = lerp(p.x, b.x, alpha); d.y = lerp(p.y, b.y, alpha); d.z = lerp(p.z, b.z, alpha);
        d.yaw = angLerp(p.yaw, b.yaw, alpha); d.pitch = lerp(p.pitch, b.pitch, alpha); d.roll = lerp(p.roll, b.roll, alpha);
        const m = this.mesh;
        if (!m) return;
        m.root.position.set(d.x, d.y, d.z);
        orientPlane(m.root, d.yaw, d.pitch, d.roll);
        m.prop.rotation.z += dt * (6 + b.speed * 0.6);
    }

    /** the chase camera: behind and above, looking a little ahead */
    camera(dt: number, camera: THREE.PerspectiveCamera, snap: boolean): void {
        const d = this.drawn, fx = Math.sin(d.yaw), fz = Math.cos(d.yaw);
        const want = this.camV.set(d.x - fx * 30, d.y + 10 - d.pitch * 8, d.z - fz * 30);
        if (snap) camera.position.copy(want); else camera.position.lerp(want, 1 - Math.pow(0.002, dt));
        if (camera.position.y < 1) camera.position.y = 1;
        camera.lookAt(this.lookV.set(d.x + fx * 14, d.y + 2 + Math.sin(d.pitch) * 10, d.z + fz * 14));
    }

    /** someone else flying: their plane goes where they are (pitch and roll smoothed a little) */
    placeRemote(r: Remote, pose: Pose, dt: number): void {
        let P = this.remote.get(r.id);
        if (!P) { P = { mesh: this.parts.plane(planeColor(r.p.user || r.p.name)), pitch: 0, roll: 0, on: false }; this.remote.set(r.id, P); }
        if (!P.on) { this.parent.add(P.mesh.root); P.on = true; P.pitch = pose.pitch ?? 0; P.roll = pose.roll ?? 0; }
        P.pitch = lerp(P.pitch, pose.pitch ?? 0, 0.3); P.roll = lerp(P.roll, pose.roll ?? 0, 0.3);
        const m = P.mesh.root;
        m.position.set(pose.x, pose.y, pose.z);
        orientPlane(m, pose.yaw, P.pitch, P.roll);
        P.mesh.prop.rotation.z += dt * 30;
    }

    /** tilt a remote pilot with their plane (after they're animated) */
    tiltRemote(r: Remote): void {
        const P = this.remote.get(r.id);
        if (P?.on) orientPlane(r.ch.av.root, r.ch.yaw, P.pitch, P.roll);
    }

    /** they're not flying (any more) */
    hideRemote(r: Remote): void {
        const P = this.remote.get(r.id);
        if (!P || !P.on) return;
        P.on = false; P.mesh.root.removeFromParent();
        levelOut(r.ch.av.root);
    }

    flyingRemote(id: string): boolean { return !!this.remote.get(id)?.on; }

    dropRemote(id: string): void {
        const P = this.remote.get(id);
        if (P) { P.mesh.root.removeFromParent(); this.remote.delete(id); }
    }

    /** every plane mesh (for the shadow switch) */
    *meshes(): Iterable<PlaneMesh> {
        if (this.park) yield this.park;
        if (this.mesh) yield this.mesh;
        for (const P of this.remote.values()) yield P.mesh;
    }

    dispose(): void {
        this.stop();
        this.mesh = null;
        for (const P of this.remote.values()) P.mesh.root.removeFromParent();
        this.remote.clear();
        this.park?.root.removeFromParent();
    }
}
