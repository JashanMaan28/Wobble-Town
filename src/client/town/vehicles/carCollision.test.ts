import { describe, expect, it } from 'vitest';
import { Body } from '../../engine/body';
import { RAD } from '../../engine/constants';
import { orientedAt, pushOutOriented, spansY, circleHits } from '../../engine/oriented';
import { World, type Solid } from '../../engine/world';
import { CAR, stepCar, type CarBody } from './carPhysics';
import {
    addParkedCarSolids, boundsShape, carRoom, carry, findExit, makeColliders, placeColliders, removeColliders, standsOn, TOWN_CAR_SHAPE,
    type CarColliders,
} from './carCollision';
import { PARKED_PLANE_BOXES, PLANE_TAG, quarterTurnBox } from './plane';
import { AIRFIELD, parkedPlane, stepPlane } from './planePhysics';

const DT = 1 / 60;
const OWNER = { car: 1 };

/** a world with one town car's colliders at (x, z) turned yaw */
function withCar(x = 0, z = 0, yaw = 0, w = new World()): { w: World; cc: CarColliders } {
    return { w, cc: makeColliders(w, OWNER, TOWN_CAR_SHAPE, { x, y: 0, z, yaw }) };
}

/** no part of the body is inside a car (the bug: standing in the cabin with your head through the roof) */
function notInside(w: World, b: Body): void {
    for (const o of w.oriented) if (o.on && spansY(o, b.y) && circleHits(o, b.x, b.z, RAD - 0.05)) throw new Error(`inside a car at ${b.x.toFixed(2)},${b.y.toFixed(2)},${b.z.toFixed(2)}`);
}

/** walk (and maybe hold jump) toward a direction for `secs`, checking every step */
function walk(w: World, b: Body, secs: number, wx: number, wz: number, jump = false): void {
    for (let i = 0; i < Math.round(secs / DT); i++) { b.step(DT, wx, wz, jump); notInside(w, b); }
}

describe('cars are solid to people on foot', () => {
    it('stops you at the side and the nose, however the car is turned', () => {
        for (const yaw of [0, 0.7, Math.PI / 2, 2.4]) {
            const { w } = withCar(0, 0, yaw);
            // from the car's right side (its own +x), walking at it
            const rx = Math.cos(yaw), rz = -Math.sin(yaw), fx = Math.sin(yaw), fz = Math.cos(yaw);
            const b = new Body(w);
            b.set(rx * 10, 0, rz * 10);
            walk(w, b, 2, -rx, -rz);
            expect(b.x * rx + b.z * rz).toBeGreaterThan(3.3 + RAD - 0.05);
            expect(b.x * rx + b.z * rz).toBeLessThan(3.3 + RAD + 0.3);
            // at the nose
            b.set(fx * 14, 0, fz * 14);
            walk(w, b, 2, -fx, -fz);
            expect(b.x * fx + b.z * fz).toBeGreaterThan(6.6 + RAD - 0.05);
        }
    });

    it('lets you hop onto the hood, then onto the roof, and you stand on them', () => {
        const { w, cc } = withCar(0, 0, 0.4);
        const fx = Math.sin(0.4), fz = Math.cos(0.4);
        const b = new Body(w);
        // in front of the nose: one jump at it
        b.set(fx * 10, 0, fz * 10);
        walk(w, b, DT, -fx, -fz, true);
        walk(w, b, 0.5, -fx, -fz);
        walk(w, b, 0.4, 0, 0);
        expect(b.y).toBeCloseTo(3.2, 5);
        expect(b.grounded).toBe(true);
        expect(standsOn(cc, b.support)).toBe(true);
        // walking into the windscreen: the cabin stops you on the hood
        walk(w, b, 0.8, -fx, -fz);
        expect(b.y).toBeCloseTo(3.2, 5);
        // jump up onto the roof
        walk(w, b, DT, -fx, -fz, true);
        walk(w, b, 0.3, -fx, -fz);
        walk(w, b, 0.6, 0, 0);
        expect(b.y).toBeCloseTo(5.4, 5);
        expect(b.support).toBe(cc.parts[1]);
        // and off the back: down to the ground
        walk(w, b, 2, -fx, -fz);
        expect(b.y).toBe(0);
        expect(b.support).toBeNull();
    });

    it('can never stand at the height of the old box (y 4: inside the cabin) on a painted parked car', () => {
        const w = new World();
        addParkedCarSolids(w.solid.bind(w), 0, 0, 0, Math.PI);
        // the cabin is set back: turned round, it sits toward +z
        expect(w.solids.length).toBe(2);
        const cab = w.solids[1]!;
        [3.2, 5.4, -2.6, 3.8].forEach((v, i) => expect([cab.y0, cab.y1, cab.z0, cab.z1][i]).toBeCloseTo(v, 9));
        const b = new Body(w);
        for (const [sx, sz] of [[10, 0], [0, 12], [-10, 2], [0, -12]] as const) {
            b.set(sx, 0, sz);
            for (let i = 0; i < 200; i++) {
                b.step(DT, -Math.sign(sx), -Math.sign(sz), true);
                const overCab = b.x > cab.x0 && b.x < cab.x1 && b.z > cab.z0 && b.z < cab.z1;
                if (overCab && b.grounded) expect(b.y).toBeGreaterThanOrEqual(5.4 - 1e-6);
            }
        }
    });

    it('carries you along when the car you stand on drives off, and turns you with it', () => {
        const { w, cc } = withCar();
        const b = new Body(w);
        b.set(0.5, 5.4, -0.6);
        b.step(DT, 0, 0, false);
        expect(b.support).toBe(cc.parts[1]);
        const car = { x: 0, y: 0, z: 0, yaw: 0 }, p = { x: b.x, y: b.y, z: b.z };
        let turned = 0;
        for (let i = 0; i < 120; i++) {
            car.z += 0.5; car.yaw += 0.01;
            p.x = b.x; p.y = b.y; p.z = b.z;
            turned += carry(cc, car, p);
            b.x = p.x; b.y = p.y; b.z = p.z;
            placeColliders(cc, car);
            b.step(DT, 0, 0, false);
            expect(b.y).toBeCloseTo(5.4, 5);
        }
        expect(turned).toBeCloseTo(1.2, 5);
        expect(b.z).toBeGreaterThan(50);
        expect(standsOn(cc, b.support)).toBe(true);
    });

    it('pushes you out of a car that moves into you, the short way, and never into a wall', () => {
        const { w, cc } = withCar();
        const b = new Body(w);
        b.set(2, 0, 0);                                   // the car was put down on top of you
        expect(pushOutOriented(w, b, [])).toBe(true);
        expect(b.x).toBeCloseTo(3.3 + RAD + 0.02, 5);
        expect(b.y).toBe(0);
        // a wall right beside that side: out the other side instead
        w.solid(4, 0, -20, 6, 10, 20, null);
        b.set(2, 0, 0);
        pushOutOriented(w, b, []);
        expect(b.x).toBeLessThan(-4.29);
        // walls close on both sides and a car behind and in front: up on top
        w.solid(-6, 0, -20, -4, 10, 20, null);
        makeColliders(w, { other: 1 }, TOWN_CAR_SHAPE, { x: 0, y: 0, z: 13.5, yaw: 0 });
        makeColliders(w, { other: 2 }, TOWN_CAR_SHAPE, { x: 0, y: 0, z: -14.5, yaw: 0 });
        b.set(2, 0, 0);
        pushOutOriented(w, b, []);
        expect(b.y).toBeGreaterThanOrEqual(3.2);
        expect(orientedAt(w, b.x, b.y, b.z)).toBeNull();
        // and the body lands on it rather than falling through
        for (let i = 0; i < 30; i++) b.step(DT, 0, 0, false);
        expect(b.grounded).toBe(true);
        expect(standsOn(cc, b.support)).toBe(true);
    });

    it('a body moved by the engine depenetrates through Body as well', () => {
        const { w, cc } = withCar();
        const b = new Body(w);
        b.set(-1, 0, 5);
        expect(b.depenetrate()).toBe(true);
        notInside(w, b);
        removeColliders(w, cc);
        expect(w.oriented.length).toBe(0);
        b.set(0, 0, 0);
        expect(b.depenetrate()).toBe(false);   // no cars: nothing happens (scenes without them behave as before)
    });
});

describe('getting out', () => {
    it('steps out by the door when it is free', () => {
        const { w } = withCar(0, 0, 0);
        expect(findExit(w, 0, 0, 0, 0, 5, 0, [], OWNER)).toEqual({ x: 5, y: 0, z: 0 });
    });

    it('uses the other door, then behind or in front, when the door is blocked', () => {
        const { w } = withCar();
        w.solid(4, 0, -30, 8, 10, 30, null);                       // a wall along the driver's side
        expect(findExit(w, 0, 0, 0, 0, 5, 0, [], OWNER)!.x).toBe(-5);
        w.solid(-8, 0, -30, -4, 10, 30, null);                     // and the other side: a narrow alley
        const p = findExit(w, 0, 0, 0, 0, 5, 0, [], OWNER)!;
        expect(p.x).toBe(0);
        expect(Math.abs(p.z)).toBeGreaterThan(6.6 + RAD);
        // boxed in on every side: nowhere on the ground (Vehicles puts you on the roof)
        w.solid(-8, 0, 7, 8, 10, 12, null); w.solid(-8, 0, -12, 8, 10, -7, null);
        expect(findExit(w, 0, 0, 0, 0, 5, 0, [], OWNER)).toBeNull();
    });

    it('never steps you out through a thin fence, into another car, or onto a kill brick', () => {
        const { w } = withCar();
        w.solid(3.6, 0, -30, 3.9, 8, 30, null);                    // a fence just past the door
        expect(findExit(w, 0, 0, 0, 0, 5, 0, [], OWNER)!.x).toBe(-5);
        const w2 = withCar().w;
        makeColliders(w2, { other: 1 }, TOWN_CAR_SHAPE, { x: 8, y: 0, z: 0, yaw: 0 });
        expect(findExit(w2, 0, 0, 0, 0, 5, 0, [], OWNER)!.x).toBe(-5);
        const w3 = withCar().w;
        w3.solid(4, 0, -3, 8, 0.3, 3, null, { kill: true });
        expect(findExit(w3, 0, 0, 0, 0, 5, 0, [], OWNER)!.x).toBe(-5);
    });

    it('steps out onto a curb beside the car', () => {
        const { w } = withCar();
        w.solid(4, 0, -20, 12, 0.5, 20, null);
        expect(findExit(w, 0, 0, 0, 0, 5, 0, [], OWNER)).toEqual({ x: 5, y: 0.5, z: 0 });
    });
});

describe('driving', () => {
    const body = (x = 0, z = 0, yaw = 0, speed = 0): CarBody => ({ x, y: 0, z, yaw, speed, steer: 0 });

    it('the car I drive bumps into other cars, but never into itself', () => {
        const w = new World(), me = { me: 1 };
        const c = body();
        const mine = makeColliders(w, me, TOWN_CAR_SHAPE, c);
        makeColliders(w, { other: 1 }, TOWN_CAR_SHAPE, { x: 0, y: 0, z: 30, yaw: 0.3 });
        let hard = false;
        for (let i = 0; i < 180; i++) { hard = stepCar(c, DT, 1, 0, w, [], me) || hard; placeColliders(mine, c); }
        expect(hard).toBe(true);
        expect(c.z).toBeLessThan(30 - 6.6);
        expect(c.z).toBeGreaterThan(10);
        // alone with its own colliders it drives freely
        const w2 = new World(), c2 = body(), own = makeColliders(w2, me, TOWN_CAR_SHAPE, c2);
        for (let i = 0; i < 60; i++) { stepCar(c2, DT, 1, 0, w2, [], me); placeColliders(own, c2); }
        expect(c2.z).toBeGreaterThan(10);
    });

    it('cars left rolling ignore other cars (they roll on the same way on every computer)', () => {
        const w = new World();
        makeColliders(w, { other: 1 }, TOWN_CAR_SHAPE, { x: 0, y: 0, z: 20, yaw: 0 });
        const c = body(0, 0, 0, 40);
        for (let i = 0; i < 120; i++) stepCar(c, DT, 0, 0, w, []);
        expect(c.z).toBeGreaterThan(30);
    });

    it('finds room for a spawned car away from walls and other cars', () => {
        const w = new World();
        expect(carRoom(w, 0, 0, 0, [], CAR.circles, CAR.radius)).toBe(true);
        w.solid(-1, 0, -1, 1, 10, 1, null);
        expect(carRoom(w, 0, 0, 0, [], CAR.circles, CAR.radius)).toBe(false);
        makeColliders(w, { other: 1 }, TOWN_CAR_SHAPE, { x: 30, y: 0, z: 0, yaw: 0 });
        expect(carRoom(w, 33, 0, 0, [], CAR.circles, CAR.radius)).toBe(false);
        expect(carRoom(w, 50, 0, 0, [], CAR.circles, CAR.radius)).toBe(true);
    });

    it('sizes a kart from its model, no taller than a little over the seat', () => {
        const [k] = boundsShape(-2, 2, -6, 7, 9.8, 5.4);
        expect(k).toMatchObject({ cx: 0, cz: 0.5, hx: 2, hz: 6.5, y0: 0 });
        expect(k!.y1).toBeCloseTo(6.6, 9);
    });
});

describe('the parked plane', () => {
    const { parkX, parkZ, yaw } = AIRFIELD;
    function airfield(): World {
        const w = new World();
        for (const b of PARKED_PLANE_BOXES) { const [x0, z0, x1, z1] = quarterTurnBox(parkX, parkZ, yaw, b[0], b[1], b[2], b[3]); w.solid(x0, b[4], z0, x1, b[5], z1, null, { tag: PLANE_TAG }); }
        return w;
    }

    it('is solid where the plane is: the nose points up the runway (-z), the wings reach 9 to each side', () => {
        const w = airfield(), s: Solid[] = w.solids;
        const fus = s[0]!;
        expect([fus.x0, fus.x1, fus.z0, fus.z1, fus.y1]).toEqual([parkX - 1.75, parkX + 1.75, parkZ - 8.9, parkZ + 8.1, 3.8]);
        const b = new Body(w);
        b.set(parkX + 12, 0, parkZ - 3);                // walking at a wing tip: it's head height, so it stops you
        for (let i = 0; i < 120; i++) b.step(DT, -1, 0, false);
        expect(b.x).toBeGreaterThan(parkX + 9);
        expect(b.y).toBe(0);
        b.set(parkX + 6, 0, parkZ + 4);                 // behind the wing, by the fuselage
        for (let i = 0; i < 120; i++) b.step(DT, -1, 0, false);
        expect(b.x).toBeCloseTo(parkX + 1.75 + RAD, 2);
    });

    it('does not crash the plane you take out of that spot', () => {
        const w = airfield(), P = parkedPlane({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, thr: 0, ground: true, mx: 0, my: 0 });
        for (let i = 0; i < 240; i++) expect(stepPlane(P, DT, { thr: 1, turn: 0, climb: false, dive: false }, w, [])).not.toBe('crash');
        expect(P.speed).toBeGreaterThan(20);
    });
});
