// The town's vehicles: the three parked cars, cars people spawn, riding along in someone else's car, and the plane.
// TownScene owns one Vehicles and calls it at fixed points of its step and frame (see town.ts).
//
// Online, nothing here is sent per frame. While I drive, my normal batched movement carries the car's position
// with the vehicle tail (veh, seat 0, speed); a passenger's carries veh and seat; a pilot's veh 50, speed, pitch and
// roll (vehicleNet.ts has the numbers). Everyone else draws the car from the driver's samples, in the past, with the
// same interpolation as characters. One-off things (a car spawned, a car left somewhere) go through net.townEvent,
// and a newcomer is told where the cars are by one player already in town (the smallest id) with net.dm.
// Who drives a car, and who sits in which seat, is worked out the same way on every computer from what each
// player's newest movement claims: the smallest player id wins.

import type * as THREE from 'three';
import type { CameraRig } from '../../engine/camera';
import type { Character } from '../../engine/character';
import type { Engine } from '../../engine/engine';
import type { Input } from '../../engine/input';
import type { TouchButton } from '../../engine/touch';
import type { QualitySpec } from '../../engine/quality';
import { angLerp } from '../../engine/math';
import type { Solid, World } from '../../engine/world';
import type { NetClient, Off } from '../../net/types';
import type { Json, PlayerId } from '../../../shared/protocol';
import type { MoveState } from '../../../shared/townMove';
import { TOWN_RENDER_DELAY_MS } from '../../../shared/games';
import { setHud, toast, type HudVehicle } from '../../state/hud';
import type { TownBuildContext } from '../build';
import type { Pose } from '../move';
import type { LocalState, Remote, Remotes, RemoteVehicles } from '../remotes';
import { Car, type VPrompt } from './car';
import { CAR } from './carPhysics';
import { carRoom, carry, findExit, makeColliders, placeColliders, removeColliders, setShape, standsOn } from './carCollision';
import { spotFree } from '../../engine/oriented';
import { VehicleParts } from './models';
import { isCarId } from '../../games/kart/cars';
import { carsLoaded, loadCarModels } from '../../games/kart/carModels';
import { svgIcon } from '../../icons/svg';
import hornIcon from '@phosphor-icons/core/fill/megaphone-fill.svg?raw';
import exitIcon from '@phosphor-icons/core/fill/door-open-fill.svg?raw';
import diveIcon from '@phosphor-icons/core/fill/arrow-fat-down-fill.svg?raw';
import { levelOut, orientPlane, Planes } from './plane';
import { PL_WHEEL } from './planePhysics';
import { assignSeats, carToWorld, exitLocal, freeSeat, pickDriver } from './seats';
import {
    CAR_COLORS, TOWN_CAR_SPOTS, VEH_NONE, VEH_OWN, VEH_PLANE, VEH_SPAWNED, carsMessages, parkEvent, parseVeh, readCarsMessage, readVehEvent,
    spawnEvent, stateSender, type CarPose, type CarsState,
} from './vehicleNet';

export { CAR_COLORS };
export type { Car };

export interface VehicleHost {
    root: THREE.Object3D;
    world: World;
    rig: CameraRig;
    remotes: Remotes;
    me(): Character;
    engine(): Engine | null;
    /** 1 = day, 0 = night (headlights) */
    dayK(): number;
    confetti(x: number, y: number, z: number): void;
}

export type VehicleKind = 'car' | 'ride' | 'plane';

const CAR_HINT = 'W/S drive · A/D steer · H horn · E get out';
const RIDE_HINT = 'Riding along · E or Space to get out';

export class Vehicles {
    readonly parts = new VehicleParts();
    /** every car in town: the three parked ones first, then spawned ones */
    readonly cars: Car[] = [];
    readonly townCars: Car[] = [];
    /** cars other players spawned, by owner */
    readonly spawned = new Map<PlayerId, Car>();
    /** the car I spawned */
    ownCar: Car | null = null;
    readonly planes: Planes;

    /** the car I'm driving, the car I'm riding in (and my seat), or the plane */
    myCar: Car | null = null;
    myRide: Car | null = null;
    mySeat = 0;
    private net: NetClient | null = null;
    private offs: Off[] = [];
    private scratch: Solid[] = [];
    private pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, st: 'idle', speed: 0, teleported: false };
    private carPose: CarPose = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, steer: 0 };
    private seatV = { x: 0, y: 0, z: 0 };
    private sideV = { x: 0, z: 0 };
    /** my stick this step, for my car */
    private th = 0;
    private st = 0;
    /** the same, kept past the fixed step for the engine sound */
    private drive = { th: 0, st: 0 };
    /** where my movement says I am while I ride along (where I got in: others draw me in my seat anyway) */
    private rideAt = { x: 0, y: 0, z: 0, yaw: 0 };
    private claimKey = '';
    private camSnap = false;
    private edgeT = -99;
    private buttons: { horn: TouchButton; exit: TouchButton; dive: TouchButton } | null = null;
    private shownKind: VehicleKind | null = null;
    private built = false;

    constructor(private host: VehicleHost) {
        this.planes = new Planes(this.parts, host.root);
    }

    // ---------- building ----------
    /** the airfield and the parked plane (a town builder) */
    buildTown(c: TownBuildContext): void { this.planes.build(c, () => this.boardPlane()); }

    /** the town's three parked cars */
    build(): void {
        if (this.built) return;
        this.built = true;
        TOWN_CAR_SPOTS.forEach(([col, x, z, yaw], i) => {
            const c = this.makeCar(i, null, col, null, x, 0, z, yaw);
            this.townCars.push(c);
        });
    }

    private makeCar(townIndex: number, owner: string | null, color: string, model: string | null | undefined, x: number, y: number, z: number, yaw: number): Car {
        const kart = model && isCarId(model) ? model : null;
        if (kart && !carsLoaded()) void loadCarModels().then(() => {
            for (const car of this.cars) { car.refit(this.parts); if (car.cc) setShape(this.host.world, car.cc, car.shape()); }
        });
        const c = new Car(this.parts, this.host.root, townIndex, owner, color, kart, x, y, z, yaw, {
            drive: (car) => this.enterCar(car), ride: (car) => this.rideCar(car), out: () => this.freeMe(),
        });
        c.cc = makeColliders(this.host.world, c, c.shape(), c.body);
        this.cars.push(c);
        this.shoveMe();
        return c;
    }

    /** put a car somewhere at once (a park event, a newcomer's list of cars): its colliders go with it, and it pushes me out of its way now */
    put(c: Car, p: CarPose): void {
        c.place(p);
        this.shoveMe();
    }

    /** on foot and a car appeared on me: out to the nearest free spot (or onto it) */
    private shoveMe(): void {
        const me = this.host.me();
        if (!this.active && !me.dead && !me.seat) me.body.depenetrate();
    }

    private dropCar(c: Car): void {
        if (this.myCar === c) this.exitCar(false, false);
        if (this.myRide === c) this.exitRide(false);
        const i = this.cars.indexOf(c);
        if (i >= 0) this.cars.splice(i, 1);
        if (c.cc) { removeColliders(this.host.world, c.cc); c.cc = null; }
        c.dispose(this.parts);
    }

    // ---------- who am I ----------
    private get myId(): string { return this.net?.id ?? 'me'; }

    get kind(): VehicleKind | null { return this.myCar ? 'car' : this.myRide ? 'ride' : this.planes.on ? 'plane' : null; }
    get active(): boolean { return !!(this.myCar || this.myRide || this.planes.on); }

    /** the car a vehicle number means, coming from player `from` */
    carFor(veh: number, from: string): Car | null {
        const ref = parseVeh(veh < VEH_SPAWNED ? veh : VEH_SPAWNED);   // (no object made for someone's car: n is veh - 100)
        if (ref.kind === 'town') return this.townCars[ref.i] ?? null;
        if (ref.kind === 'own') return from === this.myId ? this.ownCar : this.spawned.get(from) ?? null;
        if (ref.kind === 'spawned') {
            const n = veh - VEH_SPAWNED, net = this.net;
            if (net) for (const p of net.players.values()) if (p.n === n) return this.spawned.get(p.id) ?? null;
            // nobody else has that number: it's mine
            return this.ownCar;
        }
        return null;
    }

    /** the number others know a car by, from me */
    private codeOf(c: Car): number {
        if (c.townIndex >= 0) return c.townIndex;
        if (c === this.ownCar) return VEH_OWN;
        for (const [id, car] of this.spawned) if (car === c) { const p = this.net?.players.get(id); return p ? VEH_SPAWNED + p.n : VEH_NONE; }
        return VEH_NONE;
    }

    private nameOf(id: string | null): string {
        if (!id) return '';
        if (id === this.myId) return this.host.me().name;
        const r = this.host.remotes.list.get(id);
        return r ? r.ch.name : this.net?.players.get(id)?.name ?? '';
    }

    // ---------- getting in and out ----------
    private enterCar(c: Car): void {
        const me = this.host.me();
        if (c.busy || me.dead || (c.owner && c.owner !== 'me' && c.owner !== this.myId)) return;
        this.freeMe();
        this.myCar = c;
        me.emote = null; me.body.vx = me.body.vy = me.body.vz = 0;
        c.settled = false;
        this.host.engine()?.sound.door();
        this.camSnap = true;
        this.claimChanged();
    }

    private rideCar(c: Car): void {
        const me = this.host.me();
        if (me.dead) return;
        const seat = freeSeat(c.seatOf.values());
        if (!seat) return;
        this.freeMe();
        this.myRide = c; this.mySeat = seat;
        this.rideAt.x = me.x; this.rideAt.y = me.y; this.rideAt.z = me.z; this.rideAt.yaw = me.yaw;
        me.emote = null; me.body.vx = me.body.vy = me.body.vz = 0;
        c.seatOf.set(this.myId, seat);
        this.host.engine()?.sound.door();
        this.camSnap = true;
        this.claimChanged();
    }

    /** step out of my car: on the driver's side (or nowhere when I fell apart); tells everyone where it was left */
    private exitCar(dead: boolean, tell = true): void {
        const c = this.myCar;
        if (!c) return;
        this.myCar = null;
        const me = this.host.me();
        me.netState = null;
        stowBackItem(me, false);
        if (!dead) { this.stepOut(c, 0); this.host.engine()?.sound.door(); }
        this.host.engine()?.sound.engine(false, 0);
        c.settled = false;
        if (tell && this.net?.status === 'on') { const code = this.codeOf(c); if (code !== VEH_NONE) this.net.townEvent(parkEvent(code, c.pose(this.carPose))); }
        this.claimChanged();
    }

    private exitRide(quiet: boolean): void {
        const c = this.myRide;
        if (!c) return;
        this.myRide = null;
        const seat = this.mySeat;
        this.mySeat = 0;
        c.seatOf.delete(this.myId);
        this.host.me().netState = null;
        stowBackItem(this.host.me(), false);
        if (!quiet) { this.stepOut(c, seat); this.host.engine()?.sound.door(); }
        this.claimChanged();
    }

    /**
     * put me on the ground next to the car, by seat i's door; when that's blocked (a wall, another car, a kill brick)
     * the other door, the side further along, behind or in front; boxed in on every side, up on its roof
     */
    private stepOut(c: Car, i: number): void {
        const me = this.host.me(), b = c.body, { sx, fz } = exitLocal(i), world = this.host.world;
        const shape = c.cc?.shape ?? c.shape();
        let halfLen = 0, top = 0;
        for (const s of shape) { halfLen = Math.max(halfLen, Math.abs(s.cz) + s.hz); top = Math.max(top, s.y1); }
        const spot = findExit(world, b.x, b.y, b.z, b.yaw, sx, fz, this.scratch, c, halfLen);
        if (spot) me.place(spot.x, spot.y, spot.z, b.yaw);
        else me.place(b.x, b.y + top, b.z, b.yaw);
        me.body.vx = me.body.vy = me.body.vz = 0;
        this.host.rig.snap();
    }

    boardPlane(): void {
        const me = this.host.me();
        if (this.planes.on || me.dead) return;
        this.freeMe();
        this.planes.start(me.cfg.user || me.name);
        me.emote = null; me.netState = 'sit'; me.body.vx = me.body.vy = me.body.vz = 0;
        this.camSnap = true;
        const eng = this.host.engine();
        eng?.sound.engine(true, 0);
        toast('W throttle up · A/D turn · Space climb once you\'re fast enough', 3200);
        if (eng && !eng.input.touch.visible) eng.input.lockPointer();
        this.claimChanged();
    }

    /** out of the plane: beside it on the ground, or dropped from where it was (bailing out) */
    private exitPlane(crashed: boolean): void {
        const P = this.planes;
        if (!P.on) return;
        const b = P.body, me = this.host.me(), ground = b.ground;
        P.stop();
        levelOut(me.av.root);
        me.netState = null;
        // beside it (where the wing isn't in the way once it's gone); a free spot round it when that's taken
        const y = Math.max(0, b.y - PL_WHEEL);
        const spot = findExit(this.host.world, b.x, y, b.z, b.yaw, 5, 0, this.scratch, undefined, 9);
        const p = spot ?? carToWorld(b.x, b.z, b.yaw, 5, 0, this.sideV);
        me.place(p.x, spot ? spot.y : y, p.z, b.yaw);
        me.body.vx = me.body.vy = me.body.vz = 0; me.body.grounded = me.y <= 0.01;
        const eng = this.host.engine();
        eng?.sound.engine(false, 0);
        const rig = this.host.rig;
        rig.distT = rig.dist = 16; rig.yaw = b.yaw + Math.PI; rig.snap();
        if (crashed) { toast('Crashed! The plane is back at the airfield', 2600); eng?.sound.die(); this.host.confetti(me.x, me.y + 3, me.z); }
        else toast(ground ? 'Parked · the plane is back at the airfield' : 'Bailed out!', 1800);
        this.claimChanged();
    }

    /** out of any car or plane at once (a minigame takes you, you fell apart, a teleport); dead = no stepping out */
    freeMe(dead = false): void {
        if (this.myCar) this.exitCar(dead);
        if (this.myRide) this.exitRide(dead);
        if (this.planes.on) this.exitPlane(false);
    }

    /** spawn a car in front of me (it replaces the one I spawned before); everyone sees it */
    spawnCar(color: string = CAR_COLORS[0]![1], model: string | null = null): Car | null {
        const me = this.host.me();
        if (me.dead || !/^#[0-9a-f]{6}$/i.test(color) || (model !== null && !isCarId(model))) return null;
        this.freeMe();
        if (this.ownCar) { this.dropCar(this.ownCar); this.ownCar = null; }
        // in front of me, crosswise; a little further, nearer or to one side when something's there (a wall, a car)
        const fx = Math.sin(me.yaw), fz = Math.cos(me.yaw), yaw = me.yaw + Math.PI / 2;
        let at = { x: me.x + fx * 9, z: me.z + fz * 9 };
        for (const [f, s] of [[9, 0], [13, 0], [9, 8], [9, -8], [17, 0], [-9, 0]] as const) {
            const x = me.x + fx * f + fz * s, z = me.z + fz * f - fx * s;
            if (carRoom(this.host.world, x, z, yaw, this.scratch, CAR.circles, CAR.radius)) { at = { x, z }; break; }
        }
        const c = this.ownCar = this.makeCar(-1, 'me', color, model, at.x, 0, at.z, yaw);
        this.host.engine()?.sound.pop();
        toast('Car spawned · walk up and press E');
        if (this.net?.status === 'on') this.net.townEvent(spawnEvent(color, c.body.x, c.body.y, c.body.z, c.body.yaw, c.model));
        return c;
    }

    /** my seat or car changed: send my movement at once (a seat change alone wouldn't) */
    private claimChanged(): void {
        const key = this.myCar ? 'd' + this.codeOf(this.myCar) : this.myRide ? 'r' + this.codeOf(this.myRide) + ':' + this.mySeat : this.planes.on ? 'p' : '';
        if (key !== this.claimKey) { this.claimKey = key; this.host.remotes.resend(); }
    }

    // ---------- the fixed step ----------
    /** my turn in the fixed step while I'm in a vehicle (returns false on foot) */
    stepMe(dt: number, input: Input, mv: { x: number; y: number }): boolean {
        if (!this.active) return false;
        const sound = this.host.engine()?.sound;
        const exit = input.pressed('vehExit');
        if (this.myCar) {
            let x = mv.x;
            if (input.held('turnLeft')) x -= 1;
            if (input.held('turnRight')) x += 1;
            this.th = mv.y; this.st = -Math.max(-1, Math.min(1, x));
            this.drive.th = this.th; this.drive.st = this.st;
            if (input.pressed('horn')) sound?.horn();
            if (exit) this.freeMe();
        } else if (this.myRide) {
            if (input.held('jump') || input.pressed('jump') || exit) this.exitRide(false);
        } else if (this.planes.on) {
            if (exit || input.pressed('use')) { this.exitPlane(false); return true; }
            const ev = this.planes.step(dt, { thr: mv.y, turn: mv.x, climb: input.held('jump'), dive: input.held('sprint') || input.held('planeDive') }, this.host.world, this.scratch);
            if (ev === 'crash') { this.exitPlane(true); return true; }
            if (ev === 'landed') sound?.land();
            if (ev === 'edge') { const t = this.host.engine()?.time ?? 0; if (t - this.edgeT > 4) { this.edgeT = t; toast('Turning back · that\'s the edge of town', 1500); } }
            const me = this.host.me(), b = this.planes.body;
            me.body.set(b.x, b.y, b.z); me.yaw = b.yaw; me.body.vx = me.body.vy = me.body.vz = 0;
        }
        return true;
    }

    /**
     * every fixed step: drive my car, let the others roll on and settle (the ones others drive were placed in the
     * frame), then move every car's colliders to it: carrying me along if I'm standing on one, and pushing me out of
     * any that moved into me
     */
    fixedUpdate(dt: number): void {
        const me = this.host.me(), world = this.host.world, mb = me.body;
        for (const c of this.cars) {
            if (c.netDriver) { c.prevX = c.body.x; c.prevY = c.body.y; c.prevZ = c.body.z; c.prevYaw = c.body.yaw; }
            else if (c === this.myCar) {
                if (c.step(dt, this.th, this.st, world, this.scratch, true) && this.host.engine()) { this.host.engine()!.sound.land(); this.host.rig.shake = Math.max(this.host.rig.shake, 0.4); }
                mb.x = c.body.x; mb.y = c.body.y; mb.z = c.body.z; me.yaw = c.body.yaw;
            } else c.step(dt, 0, 0, world, this.scratch);
        }
        this.follow(false);
        this.th = this.st = 0;
    }

    /** move the cars' colliders to them (only the ones others drive: `remoteOnly`), carrying me if I stand on one; then out of any that came into me */
    private follow(remoteOnly: boolean): void {
        const me = this.host.me(), mb = me.body;
        const onFoot = !this.active && !me.dead && !me.seat, sup = onFoot && mb.grounded ? mb.support : null;
        let moved = false;
        for (const c of this.cars) {
            const cc = c.cc, b = c.body;
            if (!cc || (remoteOnly && !c.netDriver)) continue;
            const at = cc.at;
            if (at.x === b.x && at.z === b.z && at.yaw === b.yaw && at.y === b.y) continue;
            if (sup && standsOn(cc, sup)) this.carryMe(cc, c);
            placeColliders(cc, b);
            moved = true;
        }
        if (onFoot && (moved || !remoteOnly)) mb.depenetrate();
    }

    private carryV = { x: 0, y: 0, z: 0 };
    /** I'm standing on car c and it moved: move me with it, unless that would put me in a wall (then it slides out from under me) */
    private carryMe(cc: NonNullable<Car['cc']>, c: Car): void {
        const mb = this.host.me().body, p = this.carryV;
        p.x = mb.x; p.y = mb.y; p.z = mb.z;
        const dyaw = carry(cc, c.body, p);
        if (p.x === mb.x && p.z === mb.z && p.y === mb.y) return;
        if (spotFree(this.host.world, p.x, p.y, p.z, this.scratch, c)) { mb.x = p.x; mb.z = p.z; this.host.me().yaw += dyaw; }
        mb.y = p.y;
    }

    // ---------- every frame ----------
    /**
     * Before the remote players are placed: settle who drives what, place the cars other people drive (from their
     * samples, in the past), draw every car and plane, and put me in my seat.
     */
    frame(now: number, dt: number, alpha: number): void {
        const myId = this.myId, remotes = this.host.remotes;
        // who claims what (my own state, and the newest movement of everyone in town)
        for (const c of this.cars) { c.nDriver = 0; c.nRider = 0; }
        if (this.myCar) this.claimDriver(this.myCar, myId);
        if (this.myRide) this.claimRider(this.myRide, myId, this.mySeat);
        for (const r of remotes.list.values()) {
            if (r.p.zone !== 'town') continue;
            const L = r.buf.latest;
            if (L.st !== 'drive' && L.st !== 'ride') continue;
            const c = this.carFor(L.veh, r.id);
            if (!c) continue;
            if (L.st === 'drive') { if (!c.owner || c.owner === r.id) this.claimDriver(c, r.id); }
            else this.claimRider(c, r.id, L.seat);
        }
        for (const c of this.cars) this.settle(c, myId, now);
        // place and draw them
        const day = this.host.dayK();
        for (const c of this.cars) {
            const r = c.netDriver;
            if (r && r.p.zone !== 'town') { c.netDriver = null; c.body.speed = 0; c.body.steer = 0; }
            else if (r) {
                const p = r.buf.sample(now, this.pose);
                if (p && p.st === 'drive' && this.carFor(p.veh ?? -1, r.id) === c) {
                    const b = c.body;
                    b.x = p.x; b.y = p.y; b.z = p.z; b.yaw = p.yaw; b.speed = p.spd ?? 0; b.steer = 0;
                    c.snap();
                } else if (r.buf.latest.st !== 'drive' || this.carFor(r.buf.latest.veh, r.id) !== c) {
                    // they've got out and we've drawn them out: it stays here (until their park event says where it rolls)
                    c.netDriver = null; c.body.speed = 0; c.body.steer = 0; c.settled = false;
                }
            }
            if (c.pendingPark && now >= c.parkAt) {
                if (!c.netDriver && c !== this.myCar && !c.nDriver) this.put(c, c.pendingPark);
                c.pendingPark = null;
            }
            const driven = !!(c.netDriver || c === this.myCar);
            c.draw(c.netDriver ? 1 : alpha, dt, driven ? 0.6 + (1 - day) * 1.5 : 0.15);
        }
        // the cars others drive were just placed from their samples: their colliders go with them now (not a step later)
        this.follow(true);
        // me in my seat (placed every frame, so I'm drawn exactly where the car is)
        const me = this.host.me();
        if (this.myCar) this.sitMe(this.myCar, 0, 'drive');
        else if (this.myRide) this.sitMe(this.myRide, this.mySeat, 'ride');
        else if (this.planes.on) {
            this.planes.draw(alpha, dt);
            const d = this.planes.drawn;
            me.body.set(d.x, d.y, d.z); me.yaw = d.yaw; me.snap();
            me.netState = 'sit';
        }
        this.updateHud();
        this.updateTouch();
    }

    private claimDriver(c: Car, id: string): void { c.driverClaims[c.nDriver++] = id; }
    private claimRider(c: Car, id: string, seat: number): void {
        let cl = c.riderClaims[c.nRider];
        if (!cl) c.riderClaims[c.nRider] = cl = { id, seat };
        else { cl.id = id; cl.seat = seat; }
        c.nRider++;
    }

    /** the claims for one car: who drives (the smallest id), who sits where; bumps me if I lost */
    private settle(c: Car, myId: string, now: number): void {
        const win = c.winner = pickDriver(c.driverClaims, c.nDriver);
        if (this.myCar === c && win !== myId) {
            this.exitCar(false, false);
            toast(`${this.nameOf(win) || 'Someone'} got in first`);
        }
        if (win && win !== myId) {
            const r = this.host.remotes.list.get(win) ?? null;
            if (r && r !== c.netDriver) { c.netDriver = r; c.pendingPark = null; }
        }
        assignSeatsInto(c);
        if (this.myRide === c) {
            const s = c.seatOf.get(myId) ?? 0;
            if (!s) { this.exitRide(false); toast('That car is full'); }
            else if (s !== this.mySeat) { this.mySeat = s; this.claimChanged(); }
        }
        void now;
    }

    private sitMe(c: Car, seat: number, st: 'drive' | 'ride'): void {
        const me = this.host.me(), p = c.seatFeet(seat, this.seatV);
        me.body.set(p.x, p.y, p.z); me.yaw = c.drawn.yaw; me.snap();
        me.body.vx = me.body.vy = me.body.vz = 0;
        me.netState = st; me.emote = null;
        stowBackItem(me, true);
    }

    /** after I'm animated: tilt me with my plane */
    afterMe(): void {
        if (this.planes.on) { const d = this.planes.drawn; orientPlane(this.host.me().av.root, d.yaw, d.pitch, d.roll); }
        const sound = this.host.engine()?.sound;
        if (this.myCar) {
            // on the gas means pushing the way you're rolling (pulling back while rolling forward is braking)
            const sp = this.myCar.body.speed, th = this.drive.th;
            const throttle = Math.abs(sp) < 2 || Math.sign(th) === Math.sign(sp) ? Math.abs(th) : 0;
            sound?.engine(true, sp, { throttle, steer: this.drive.st });
        } else if (this.planes.on) sound?.engine(true, this.planes.body.speed, { kind: 'plane', throttle: this.planes.body.thr });
    }

    /** the camera while I'm in a vehicle (false on foot) */
    camera(dt: number, camera: THREE.PerspectiveCamera, input: Input, focus: THREE.Vector3): boolean {
        if (!this.active) return false;
        const snap = this.camSnap;
        this.camSnap = false;
        if (this.planes.on) { this.planes.camera(dt, camera, snap); return true; }
        const c = (this.myCar ?? this.myRide)!, rig = this.host.rig;
        rig.applyInput(input);
        // the car camera swings behind the car unless you're turning it yourself
        if (this.myCar && rig.user <= 0 && Math.abs(c.body.speed) > 3) rig.yaw = angLerp(rig.yaw, c.drawn.yaw + Math.PI + (c.body.speed < 0 ? Math.PI : 0), 1 - Math.pow(0.15, dt));
        if (snap) rig.snap();
        focus.set(c.drawn.x, c.drawn.y + 5, c.drawn.z);
        const sl = rig.shiftLock;
        rig.shiftLock = false;
        rig.update(dt, camera, focus, focus, this.host.world, 16, true);
        rig.shiftLock = sl;
        return true;
    }

    /** the mouse stays locked while flying (it steers the plane) */
    get wantLock(): boolean { return this.planes.on; }

    /** turn the mouse into plane steering (call before the frame's look is used) */
    planeMouse(input: Input): void {
        if (!this.planes.on || !input.locked) return;
        const b = this.planes.body;
        b.mx += -input.look.x / 0.0045 * 0.15;
        b.my += input.look.y / 0.0035 * 0.15;
    }

    // ---------- prompts ----------
    /** the prompt while I'm in a car (null in the plane: E gets out) */
    prompt(): VPrompt | null {
        if (this.myCar) return this.myCar.outPrompt;
        if (this.myRide) {
            const c = this.myRide, p = c.outPrompt, who = c.netDriver ? c.netDriver.ch.name : '';
            p.obj = who ? `${who}'s ride` : 'Car';
            return p;
        }
        return null;
    }

    /** the closest car I can drive or ride in within 9 studs, closer than `bd` */
    nearPrompt(me: Character, bd: number): { p: VPrompt; d: number } | null {
        let best: VPrompt | null = null;
        for (const c of this.cars) {
            const d = me.distanceTo(c.body.x, c.body.y, c.body.z);
            if (d >= 9 || d >= bd) continue;
            // someone else's car (being driven, or their own spawned car): hop in as a passenger
            const theirs = c.busy || (c.owner !== null && c.owner !== 'me' && c.owner !== this.myId);
            if (theirs) {
                if (!c.freeSeats()) continue;
                const who = c.netDriver ? c.netDriver.ch.name : c.winner ? this.nameOf(c.winner) : c.owner ? this.nameOf(c.owner) : '';
                c.ridePrompt.obj = who ? `${who}'s car` : 'Car';
                best = c.ridePrompt;
            } else best = c.drivePrompt;
            bd = d;
        }
        return best ? { p: best, d: bd } : null;
    }

    // ---------- what I send ----------
    /** my movement while I'm in a vehicle (false on foot) */
    localState(out: LocalState): boolean {
        if (this.myCar) {
            const b = this.myCar.body;
            out.x = b.x; out.y = b.y; out.z = b.z; out.yaw = b.yaw; out.st = 'drive';
            out.veh = this.codeOf(this.myCar); out.seat = 0; out.spd = Math.round(b.speed); out.pitch = 0; out.roll = 0;
            return true;
        }
        if (this.myRide) {
            const a = this.rideAt;
            out.x = a.x; out.y = a.y; out.z = a.z; out.yaw = a.yaw; out.st = 'ride';
            out.veh = this.codeOf(this.myRide); out.seat = this.mySeat; out.spd = 0; out.pitch = 0; out.roll = 0;
            return true;
        }
        if (this.planes.on) {
            const b = this.planes.body;
            out.x = b.x; out.y = b.y; out.z = b.z; out.yaw = b.yaw; out.st = 'fly';
            out.veh = VEH_PLANE; out.seat = 0; out.spd = Math.round(b.speed); out.pitch = b.pitch; out.roll = b.roll;
            return true;
        }
        return false;
    }

    // ---------- other players ----------
    readonly remoteHook: RemoteVehicles = {
        place: (r, pose, inTown, dt) => this.placeRemote(r, pose, inTown, dt),
        after: (r) => this.planes.tiltRemote(r),
        gone: (r) => this.remoteGone(r),
    };

    private placeRemote(r: Remote, pose: Pose, inTown: boolean, dt: number): boolean {
        const st: MoveState = pose.st, ch = r.ch;
        if (inTown && st === 'fly' && pose.veh === VEH_PLANE) {
            this.planes.placeRemote(r, pose, dt);
            ch.body.set(pose.x, pose.y, pose.z); ch.yaw = pose.yaw; ch.snap();
            ch.netState = 'sit'; ch.emote = null;
            return true;
        }
        this.planes.hideRemote(r);
        if (ch.data.stowed) stowBackItem(ch, false);
        if (!inTown || (st !== 'drive' && st !== 'ride')) return false;
        const c = this.carFor(pose.veh ?? -1, r.id);
        if (!c) return false;
        let seat: number;
        if (st === 'drive') {
            // drawn in the driver's seat if they're the one who has it (or nobody else does: they're just getting out)
            if (c.netDriver !== r && (c.netDriver || c === this.myCar)) return false;
            seat = 0;
        } else {
            seat = c.seatOf.get(r.id) ?? 0;
            if (!seat && !c.seatOf.has(r.id)) seat = pose.seat ?? 0;
            if (!seat) return false;
        }
        const p = c.seatFeet(seat, this.seatV);
        ch.body.set(p.x, p.y, p.z); ch.yaw = c.drawn.yaw; ch.snap();
        ch.netState = st; ch.netSpeed = 0; ch.emote = null;
        stowBackItem(ch, true);
        return true;
    }

    private remoteGone(r: Remote): void {
        for (const c of this.cars) if (c.netDriver === r) { c.netDriver = null; c.body.speed = 0; c.body.steer = 0; }
        this.planes.dropRemote(r.id);
    }

    attach(net: NetClient): Off {
        this.detach();
        this.net = net;
        const o = this.offs;
        o.push(net.on('townEvent', (from, d) => this.onEvent(from, d)));
        o.push(net.on('dm', (from, d) => this.onDm(from, d)));
        o.push(net.on('join', (p) => {
            const id = net.id;
            if (!id) return;
            const how = stateSender({ id, guest: net.you?.guest ?? true }, net.players.values(), p.id);
            if (how === 'dm') for (const m of carsMessages(this.state())) net.dm(p.id, m);
            else if (how === 'tev') for (const m of carsMessages(this.state(), 1900, p.id)) net.townEvent(m);
        }));
        o.push(net.on('leave', (p) => this.ownerGone(p.id)));
        o.push(net.on('welcome', () => {
            // a fresh connection: drop cars whose owners aren't here, and show everyone my own car again
            for (const id of [...this.spawned.keys()]) if (!net.players.has(id)) this.ownerGone(id);
            const c = this.ownCar;
            if (c) net.townEvent(spawnEvent(c.color, c.body.x, c.body.y, c.body.z, c.body.yaw, c.model));
            this.claimKey = '';
            this.claimChanged();
        }));
        return () => this.detach();
    }

    detach(): void {
        for (const off of this.offs) off();
        this.offs = [];
        this.net = null;
    }

    private ownerGone(id: string): void {
        const c = this.spawned.get(id);
        if (c) { this.spawned.delete(id); this.dropCar(c); }
    }

    private onEvent(from: PlayerId, d: Json): void {
        if (d && typeof d === 'object' && !Array.isArray(d) && d.k === 'cars') { this.onDm(from, d); return; }
        const e = readVehEvent(d);
        if (!e || from === this.myId) return;
        if (e.a === 'spawn') {
            const old = this.spawned.get(from);
            if (old) this.dropCar(old);
            this.spawned.set(from, this.makeCar(-1, from, e.color, e.model, e.x, e.y, e.z, e.yaw));
        } else {
            const c = this.carFor(e.veh, from);
            if (!c) return;
            // roll on from there once we've drawn them that far
            c.pendingPark = e.pose; c.parkAt = performance.now() + TOWN_RENDER_DELAY_MS;
        }
    }

    private onDm(_from: PlayerId, d: Json): void {
        const s = readCarsMessage(d, this.myId);
        if (!s) return;
        s.town.forEach((p, i) => { const c = this.townCars[i]; if (c && !c.busy && c !== this.myCar) this.put(c, p); });
        for (const sc of s.spawned) {
            if (sc.owner === this.myId) continue;
            let c = this.spawned.get(sc.owner);
            if (c && (c.color !== sc.color || c.model !== (sc.model && isCarId(sc.model) ? sc.model : null))) { this.dropCar(c); this.spawned.delete(sc.owner); c = undefined; }
            if (!c) this.spawned.set(sc.owner, c = this.makeCar(-1, sc.owner, sc.color, sc.model, sc.x, sc.y, sc.z, sc.yaw));
            else if (!c.busy) this.put(c, { x: sc.x, y: sc.y, z: sc.z, yaw: sc.yaw, speed: 0, steer: 0 });
        }
    }

    /** where every car is, for a newcomer */
    state(): CarsState {
        const spawned = [];
        for (const [owner, c] of this.spawned) spawned.push({ owner, color: c.color, model: c.model, x: c.body.x, y: c.body.y, z: c.body.z, yaw: c.body.yaw });
        const own = this.ownCar;
        if (own && this.net?.id) spawned.push({ owner: this.net.id, color: own.color, model: own.model, x: own.body.x, y: own.body.y, z: own.body.z, yaw: own.body.yaw });
        return { town: this.townCars.map((c) => c.pose({ x: 0, y: 0, z: 0, yaw: 0, speed: 0, steer: 0 })), spawned };
    }

    // ---------- HUD and touch ----------
    private hud: HudVehicle = { kind: 'car', hint: '', speed: 0, alt: 0, thr: 0 };
    private hudShown: HudVehicle | null = null;
    private updateHud(): void {
        const k = this.kind;
        if (!k) { if (this.hudShown) { this.hudShown = null; setHud({ vehicle: null }); } return; }
        const h = this.hud;
        h.kind = k; h.alt = 0; h.thr = 0; h.speed = 0;
        if (k === 'car') { h.hint = CAR_HINT; h.speed = Math.round(Math.abs(this.myCar!.body.speed) * 1.4); }
        else if (k === 'ride') h.hint = RIDE_HINT;
        else {
            const P = this.planes.body;
            h.speed = Math.round(P.speed * 1.4); h.alt = Math.round(Math.max(0, P.y - PL_WHEEL)); h.thr = Math.round(P.thr * 100) / 100;
            h.hint = P.ground ? (P.speed > 48 ? 'Space to lift off!' : 'W to speed up · take off at 70 mph') : P.speed < 42 ? 'STALL! W for more speed' : 'A/D turn · Space climb · Shift dive · E get out';
        }
        const o = this.hudShown;
        if (!o || o.kind !== h.kind || o.hint !== h.hint || o.speed !== h.speed || o.alt !== h.alt || o.thr !== h.thr) { this.hudShown = { ...h }; setHud({ vehicle: this.hudShown }); }
    }

    /** on a phone: horn, get out and dive buttons while in a vehicle (the stick steers and works the throttle) */
    private updateTouch(): void {
        const eng = this.host.engine();
        if (!eng) return;
        const k = this.kind;
        if (k === this.shownKind) return;
        this.shownKind = k;
        const touch = eng.input.touch;
        if (k && !this.buttons) this.buttons = {
            horn: touch.addButton({ action: 'horn', svg: svgIcon(hornIcon) }),
            exit: touch.addButton({ action: 'vehExit', svg: svgIcon(exitIcon) }),
            dive: touch.addButton({ action: 'planeDive', svg: svgIcon(diveIcon) }),
        };
        const B = this.buttons;
        if (B) { B.horn.show(k === 'car'); B.exit.show(!!k); B.dive.show(k === 'plane'); }
        touch.showBuiltIn('sprint', !k);
        touch.showBuiltIn('jump', k !== 'car');
        // the arrow keys steer the car (and don't turn the camera)
        eng.input.arrowsTurnCamera = k !== 'car';
    }

    onQuality(spec: QualitySpec): void {
        this.parts.setShadows(spec.shadows, this.cars.map((c) => c.mesh));
        this.parts.setShadows(spec.shadows, this.planes.meshes());
    }

    /** the town scene is going away (another scene took over): leave whatever I'm in */
    leaveScene(): void {
        this.freeMe();
        this.updateHud();
        this.updateTouch();
    }

    dispose(): void {
        this.freeMe();
        this.detach();
        for (const c of this.cars) { if (c.cc) removeColliders(this.host.world, c.cc); c.cc = null; c.dispose(this.parts); }
        this.cars.length = 0; this.townCars.length = 0; this.spawned.clear(); this.ownCar = null;
        this.planes.dispose();
        if (this.buttons) { this.buttons.horn.remove(); this.buttons.exit.remove(); this.buttons.dive.remove(); this.buttons = null; }
        this.parts.dispose();
    }
}

/**
 * Someone sitting in a car: their back item (backpack, cape, wings, guitar) would poke out through the cabin,
 * so it's hidden until they get out. The back item is what hangs behind the torso on the avatar's body.
 */
export function stowBackItem(ch: Character, on: boolean): void {
    if (!!ch.data.stowed === on && ch.data.stowedAv === ch.av) return;
    ch.data.stowed = on; ch.data.stowedAv = ch.av;
    for (const o of ch.av.body.children) if ((o as THREE.Mesh).isMesh && o.position.z < -0.55) o.visible = !on;
}

/** seats for one car's rider claims (the shared rule in seats.ts) */
function assignSeatsInto(c: Car): void { assignSeats(c.riderClaims, c.nRider, c.seatOf, c.order); }
