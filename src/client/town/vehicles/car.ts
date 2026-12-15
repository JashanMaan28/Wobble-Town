// One car in town: its body (carPhysics.ts), its mesh, the step before (for drawing in between), and who's in it.
// The Vehicles hub (index.ts) decides who drives and who sits where; a Car just keeps the answer.

import * as THREE from 'three';
import { lerp, angLerp } from '../../engine/math';
import type { Solid, World } from '../../engine/world';
import type { Remote } from '../remotes';
import { CAR, carSettled, stepCar, type CarBody } from './carPhysics';
import { boundsShape, placeColliders, TOWN_CAR_SHAPE, type CarBox, type CarColliders } from './carCollision';
import { kartSeat, type CarMesh, type VehicleParts } from './models';
import { PASSENGER_SEATS, seatWorld, SIT_DROP, type SeatClaim } from './seats';
import type { CarPose } from './vehicleNet';

export interface VPrompt { text: string; obj: string; act: () => void; x: number; y: number; z: number }

export class Car {
    readonly body: CarBody;
    prevX = 0; prevY = 0; prevZ = 0; prevYaw = 0;
    /** where it's drawn this frame */
    readonly drawn = { x: 0, y: 0, z: 0, yaw: 0 };
    mesh: CarMesh;
    /** spinning the wheels */
    private spin = 0;
    /** parked and still: no physics until something moves it */
    settled = false;
    /** what makes it solid to people on foot (the Vehicles hub makes and moves them) */
    cc: CarColliders | null = null;

    /** another player who drives it right now: it goes where their movement says */
    netDriver: Remote | null = null;
    /** who claims the driver's seat this frame (player ids); the smallest wins */
    readonly driverClaims: string[] = [];
    nDriver = 0;
    readonly riderClaims: SeatClaim[] = [];
    nRider = 0;
    /** passengers: player id -> seat 1..3 (0 = no room), worked out from the claims every frame */
    readonly seatOf = new Map<string, number>();
    readonly order: SeatClaim[] = [];
    /** the winner of the driver's seat this frame (a player id), or null */
    winner: string | null = null;
    /** a driver got out on their screen: where it rolls on from, applied once we've drawn them that far */
    pendingPark: CarPose | null = null;
    parkAt = 0;

    readonly drivePrompt: VPrompt;
    readonly ridePrompt: VPrompt;
    readonly outPrompt: VPrompt;

    constructor(
        parts: VehicleParts, parent: THREE.Object3D,
        /** 0..2 for the town's parked cars, -1 for a spawned one */
        readonly townIndex: number,
        /** a spawned car's owner (a player id, or 'me'), null for a town car */
        public owner: string | null,
        readonly color: string,
        /** a Wobble Kart car's id (drawn as the town car until its model loads), or null for the town car */
        readonly model: string | null,
        x: number, y: number, z: number, yaw: number,
        acts: { drive: (c: Car) => void; ride: (c: Car) => void; out: (c: Car) => void },
    ) {
        this.body = { x, y, z, yaw, speed: 0, steer: 0 };
        this.mesh = (model && parts.kart(model, color)) || parts.car(color);
        parent.add(this.mesh.root);
        this.drivePrompt = { text: 'Drive', obj: 'Car', act: () => acts.drive(this), x, y: y + 7, z };
        this.ridePrompt = { text: 'Ride', obj: 'Car', act: () => acts.ride(this), x, y: y + 7, z };
        this.outPrompt = { text: 'Get out', obj: 'Car', act: () => acts.out(this), x, y: y + 7, z };
        this.snap();
        this.draw(1, 0, 1);
    }

    /** forget the step before (it was placed, not driven) */
    snap(): void { const b = this.body; this.prevX = b.x; this.prevY = b.y; this.prevZ = b.z; this.prevYaw = b.yaw; }

    /** put it somewhere, rolling at `speed` */
    place(p: CarPose): void {
        const b = this.body;
        b.x = p.x; b.y = p.y; b.z = p.z; b.yaw = p.yaw; b.speed = p.speed; b.steer = p.steer; b.gy = undefined;
        this.settled = false;
        this.snap();
        // a jump, not a drive: its colliders go straight there (nobody standing on it is carried)
        if (this.cc) placeColliders(this.cc, b);
    }

    pose(out: CarPose): CarPose {
        const b = this.body;
        out.x = b.x; out.y = b.y; out.z = b.z; out.yaw = b.yaw; out.speed = b.speed; out.steer = b.steer;
        return out;
    }

    /** someone drives (or claims to) */
    get busy(): boolean { return this.nDriver > 0 || !!this.netDriver; }

    /** the kart model has arrived since it was made: swap the stand-in for it */
    refit(parts: VehicleParts): void {
        if (!this.model || this.mesh.model) return;
        const m = parts.kart(this.model, this.color);
        if (!m) return;
        const parent = this.mesh.root.parent;
        parts.disposeCar(this.mesh);
        this.mesh = m;
        parent?.add(m.root);
        this.draw(1, 0, this.mesh.lights.emissiveIntensity);
    }

    freeSeats(): number {
        if (this.model) return 0;   // a kart seats the driver only
        let n = PASSENGER_SEATS;
        for (const s of this.seatOf.values()) if (s) n--;
        return n;
    }

    /** its collision boxes: the town car's, or a kart model's size once it has loaded */
    shape(): readonly CarBox[] {
        const id = this.mesh.model;
        if (!id) return TOWN_CAR_SHAPE;
        const r = this.mesh.root, p = r.position.clone(), q = r.quaternion.clone();
        r.position.set(0, 0, 0); r.quaternion.identity(); r.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(r);
        r.position.copy(p); r.quaternion.copy(q); r.updateMatrixWorld(true);
        if (b.isEmpty()) return TOWN_CAR_SHAPE;
        return boundsShape(b.min.x, b.max.x, b.min.z, b.max.z, b.max.y, kartSeat(id).y);
    }

    /** one fixed step: th/st are the driver's stick (0 when nobody drives here); true = a hard hit. hitCars: bump into the other cars (for the car I drive) */
    step(dt: number, th: number, st: number, world: World, scratch: Solid[], hitCars = false): boolean {
        const b = this.body;
        this.prevX = b.x; this.prevY = b.y; this.prevZ = b.z; this.prevYaw = b.yaw;
        if (this.settled && !th && !st) return false;
        const hard = stepCar(b, dt, th, st, world, scratch, hitCars ? this : undefined);
        this.settled = !th && !st && carSettled(b);
        return hard;
    }

    /** draw it `alpha` of the way from the last step to this one; spins the wheels by `dt` of driving */
    draw(alpha: number, dt: number, lightK: number): void {
        const b = this.body, d = this.drawn;
        d.x = lerp(this.prevX, b.x, alpha); d.y = lerp(this.prevY, b.y, alpha); d.z = lerp(this.prevZ, b.z, alpha); d.yaw = angLerp(this.prevYaw, b.yaw, alpha);
        const r = this.mesh.root;
        r.position.set(d.x, d.y, d.z); r.rotation.y = d.yaw;
        this.spin += b.speed * dt / CAR.wheelR;
        for (const wh of this.mesh.wheels) { wh.w.rotation.x = this.spin * (wh.roll ?? 1); if (wh.front) wh.piv.rotation.y = b.steer * 0.45; }
        if (this.mesh.lights.emissiveIntensity !== lightK) this.mesh.lights.emissiveIntensity = lightK;
        const a = this.drivePrompt, b2 = this.ridePrompt, c = this.outPrompt;
        a.x = b2.x = c.x = d.x; a.y = b2.y = c.y = d.y + 7; a.z = b2.z = c.z = d.z;
    }

    /** where someone in seat i sits (their feet), as drawn this frame */
    seatFeet(i: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
        const d = this.drawn;
        if (this.model) {
            // a kart: the driver sits in the middle, where the model's seat is
            const s = kartSeat(this.model);
            out.x = d.x + Math.sin(d.yaw) * s.fz; out.y = d.y + s.y; out.z = d.z + Math.cos(d.yaw) * s.fz;
            return out;
        }
        seatWorld(d.x, d.y, d.z, d.yaw, i, out);
        out.y -= SIT_DROP;
        return out;
    }

    dispose(parts: VehicleParts): void { parts.disposeCar(this.mesh); }
}
