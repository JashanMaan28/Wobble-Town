// The plane: the airfield north of the shops with its parked plane, flying your own (planePhysics.ts), the chase
// camera, and everyone else's planes drawn around them from their movement (st 'fly', veh 50, pitch and roll).

import * as THREE from 'three';
import { lerp, angLerp } from '../../engine/math';
import type { Solid, World } from '../../engine/world';
import type { TownBuildContext } from '../build';
import type { Remote } from '../remotes';
import type { Pose } from '../move';
import type { PlaneMesh, VehicleParts } from './models';
import { AIRFIELD, PL_WHEEL, parkedPlane, planeColor, stepPlane, type PlaneBody, type PlaneEvent, type PlaneInput } from './planePhysics';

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
        const { x0: X0, x1: X1, z: Z, parkX, parkZ } = AIRFIELD;
        // runway with centre dashes and edge lights, a windsock and a sign
        deco(X0 - 10, -0.1, Z - 12, X1 + 10, 0.03, Z + 12, M.asphalt);
        for (let x = X0; x < X1; x += 16) deco(x, 0.03, Z - 0.4, x + 8, 0.06, Z + 0.4, M.white);
        const edge = cmat('#ffd23f', { emissive: '#ffb000', ei: 0.6 });
        for (const s of [-1, 1]) {
            deco(X0 - 10, 0.03, Z + s * 11.4, X1 + 10, 0.06, Z + s * 11.8, M.white);
            for (let x = X0; x <= X1; x += 24) deco(x - 0.3, 0, Z + s * 12.6 - 0.3, x + 0.3, 0.7, Z + s * 12.6 + 0.3, edge);
        }
        for (let k = 0; k < 6; k++) deco(X0 - 6, 0.03, Z - 9 + k * 3.4, X0 + 2, 0.06, Z - 7.6 + k * 3.4, M.white);   // threshold bars
        solid(X0 + 18, 0, Z - 22, X0 + 18.6, 9, Z - 21.4, M.metal);
        const sock = c.addMesh(new THREE.Mesh(c.lib.own(new THREE.ConeGeometry(0.9, 4, 12, 1, true)), cmat('#ff7a1a')));
        sock.rotation.z = -Math.PI / 2; sock.position.set(X0 + 20.6, 8.4, Z - 21.7);
        for (const dx of [-7, 7]) solid(parkX + dx - 0.4, 0, Z - 20.4, parkX + dx + 0.4, 9, Z - 19.6, cmat('#3a4a7a'));
        deco(parkX - 8, 6, Z - 20.2, parkX + 8, 10, Z - 19.8, cmat('#1d3fa8'));
        c.addSign(parkX, 8, Z - 19.75, 15, 3.6, c.signTex('AIRFIELD', 'PRESS E BY THE PLANE TO FLY', '#1d3fa8'), 0);
        c.addSign(parkX, 8, Z - 20.25, 15, 3.6, c.signTex('AIRFIELD', 'W/S THROTTLE · A/D TURN', '#1d3fa8'), Math.PI);
        // the parked plane
        const park = this.park = this.parts.plane('#e63946');
        park.root.position.set(parkX, PL_WHEEL, parkZ); park.root.rotation.y = Math.PI / 2;
        this.parent.add(park.root);
        solid(parkX - 4, 0, parkZ - 2, parkX + 9, 3.2, parkZ + 2, null);
        c.addInteractable({ x: parkX, y: 0, z: parkZ + 5, r: 9, h: 6, text: 'Fly', obj: 'Plane', act: board, enabled: () => !this.on });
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
